// One request for a capability: pick the provider, hold its worst-case cost against the caps in
// one transaction, call it, record what happened. A fallback runs only when the first provider
// certainly did no work.
import type { Clock } from '../core/clock.ts';
import { kolkataMonthKey } from '../core/clock.ts';
import type { SecretBox } from '../crypto/secret-box.ts';
import type { Db } from '../db/pool.ts';
import { adapterFor } from './registry.ts';
import { getChoices, getProvider, getSettings, InputError, openSecret, type Provider, type Settings } from './store.ts';
import { ProviderError, type Adapter, type Capability } from './types.ts';

export type RouterDeps = { db: Db; box: SecretBox; clock: Clock; fetch?: typeof globalThis.fetch };

export class InvokeError extends Error {
  readonly code: 'not_configured' | 'cap_reached' | 'provider_failed';
  /** True when money or allowance may have been used although nothing came back. */
  readonly maybeCharged: boolean;

  constructor(code: InvokeError['code'], message: string, maybeCharged = false) {
    super(message);
    this.code = code;
    this.maybeCharged = maybeCharged;
  }
}

/** The start of the calendar month in India, like the sending limit. */
export const monthStart = (now: Date): Date => new Date(`${kolkataMonthKey(now)}-01T00:00:00+05:30`);

export const toPaise = (usd: number, settings: Settings): number =>
  Math.ceil(Math.round(usd * settings.inrPerUsd * (1 + settings.taxPercent / 100) * 100 * 1000) / 1000);

export const redact = (text: string, secret: string): string => (secret ? text.split(secret).join('[key]') : text).slice(0, 300);

const rupees = (paise: number) => `₹${(paise / 100).toFixed(2)}`;

const reserve = async (deps: RouterDeps, provider: Provider, capability: Capability, estimateUsd: number): Promise<{ id: string; paise: number }> => {
  const tx = await deps.db.connect();

  try {
    await tx.query('BEGIN');
    // The lock makes two requests for the last of a cap queue here.
    const settings = await getSettings(tx, true);
    const now = deps.clock();
    const paise = toPaise(estimateUsd, settings);
    const { rows } = await tx.query(
      `SELECT COALESCE(sum(cost_paise), 0) AS total,
              COALESCE(sum(cost_paise) FILTER (WHERE provider_id = $2), 0) AS own,
              count(*) FILTER (WHERE provider_id = $2 AND state NOT IN ('failed', 'refused')) AS calls
         FROM usage WHERE created_at >= $1`,
      [monthStart(now), provider.id],
    );
    const total = Number(rows[0].total);
    const own = Number(rows[0].own);
    let refusal: string | null = null;

    if (paise > 0 && total + paise > settings.capPaise) {
      refusal = `The monthly spending cap of ${rupees(settings.capPaise)} would be passed (${rupees(total)} used, this could cost ${rupees(paise)}).`;
    } else if (paise > 0 && provider.monthlyCapPaise !== null && own + paise > provider.monthlyCapPaise) {
      refusal = `${provider.name}'s monthly cap of ${rupees(provider.monthlyCapPaise)} would be passed.`;
    } else if (provider.monthlyCalls !== null && Number(rows[0].calls) >= provider.monthlyCalls) {
      refusal = `${provider.name} has used its ${provider.monthlyCalls} calls for this month.`;
    }

    const inserted = await tx.query(
      `INSERT INTO usage (provider_id, provider_name, capability, state, cost_paise, error_kind, message, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [provider.id, provider.name, capability, refusal ? 'refused' : 'running', refusal ? 0 : paise, refusal ? 'budget' : null, refusal, now],
    );
    await tx.query('COMMIT');

    if (refusal) throw new InvokeError('cap_reached', refusal);

    return { id: inserted.rows[0].id, paise };
  } catch (error) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    tx.release();
  }
};

const callOne = async (deps: RouterDeps, provider: Provider, adapter: Adapter, capability: Capability, input: unknown) => {
  const secret = openSecret(deps.box, provider);
  const hold = await reserve(deps, provider, capability, adapter.estimateUsd(capability, input, provider.config));

  try {
    const result = await adapter.invoke(capability, input, { config: provider.config, secret, fetch: deps.fetch ?? globalThis.fetch, now: deps.clock });
    const settings = await getSettings(deps.db);
    const paise = toPaise(result.usd, settings);

    await deps.db.query(`UPDATE usage SET state = 'done', cost_paise = $2, input_tokens = $3, output_tokens = $4, model = $5 WHERE id = $1`, [
      hold.id, paise, result.inputTokens ?? null, result.outputTokens ?? null, result.model ?? null,
    ]);

    return { output: result.output, provider: provider.name, adapter: provider.adapter, costPaise: paise };
  } catch (error) {
    const known = error instanceof ProviderError ? error : new ProviderError('unclear', 'The call did not finish.');
    const message = redact(known.message, secret);
    const free = known.billed === 'no';

    await deps.db.query('UPDATE usage SET state = $2, cost_paise = $3, error_kind = $4, message = $5 WHERE id = $1', [
      hold.id, free ? 'failed' : 'unknown', free ? 0 : hold.paise, known.kind, message,
    ]);

    throw new InvokeError('provider_failed', `${provider.name}: ${message}`, !free);
  }
};

export const invoke = async (deps: RouterDeps, capability: Capability, input: unknown) => {
  const choice = (await getChoices(deps.db))[capability];
  let failure: InvokeError | null = null;

  for (const id of [choice?.primaryId, choice?.fallbackId]) {
    if (!id) continue;

    const provider = await getProvider(deps.db, id);
    const adapter = provider && adapterFor(provider.adapter);

    if (!provider?.enabled || !adapter) continue;

    try {
      return await callOne(deps, provider, adapter, capability, input);
    } catch (error) {
      if (error instanceof InputError || error instanceof ProviderError) failure = new InvokeError('provider_failed', `${provider.name}: ${error.message}`);
      else if (error instanceof InvokeError) failure = error;
      else throw error;

      if (failure.maybeCharged) throw failure;
    }
  }

  throw failure ?? new InvokeError('not_configured', 'No provider is switched on for this. Choose one in Settings.');
};

export const testProvider = async (deps: RouterDeps, id: string): Promise<boolean> => {
  const provider = await getProvider(deps.db, id);
  const adapter = provider && adapterFor(provider.adapter);

  if (!provider || !adapter) throw new InputError('That provider no longer exists.');

  let ok = false;
  let secret = '';
  let message: string;

  try {
    secret = openSecret(deps.box, provider);
    message = await adapter.test({ config: provider.config, secret, fetch: deps.fetch ?? globalThis.fetch, now: deps.clock });
    ok = true;
  } catch (error) {
    message = error instanceof ProviderError || error instanceof InputError ? error.message : 'The test did not finish.';
  }

  await deps.db.query('UPDATE provider SET tested_at = $2, test_ok = $3, test_message = $4 WHERE id = $1', [id, deps.clock(), ok, redact(message, secret)]);

  return ok;
};

export const monthReport = async (db: Db, now: Date) => {
  const settings = await getSettings(db);
  const since = monthStart(now);
  const { rows: perProvider } = await db.query(
    `SELECT provider_id, COALESCE(sum(cost_paise), 0) AS paise, count(*) FILTER (WHERE state NOT IN ('failed', 'refused')) AS calls
       FROM usage WHERE created_at >= $1 GROUP BY provider_id`,
    [since],
  );
  const { rows: problems } = await db.query(
    `SELECT provider_name, capability, error_kind, message, created_at FROM usage
      WHERE created_at >= $1 AND error_kind IS NOT NULL ORDER BY created_at DESC LIMIT 20`,
    [since],
  );
  const usage = new Map(perProvider.map((row) => [row.provider_id as string, { paise: Number(row.paise), calls: Number(row.calls) }]));
  const spentPaise = perProvider.reduce((total, row) => total + Number(row.paise), 0);

  return {
    settings,
    since,
    spentPaise,
    usage,
    alert: spentPaise * 100 >= settings.capPaise * settings.alertPercent,
    problems: problems.map((row) => ({ provider: row.provider_name as string, capability: row.capability as string, kind: row.error_kind as string, message: row.message as string, at: row.created_at as Date })),
  };
};
