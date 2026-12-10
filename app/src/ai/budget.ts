// The monthly AI budget. A task is written down at the most it could cost before Claude is
// called, and the total is read back after writing, so two tasks started together see each
// other and cannot both slip under the limit. When only such holds are in the way, one task
// waits for the others to let go and the rest give up, so the one that fits still runs.
import { estimateCostUsd, type TokenUsage } from 'src/ai/cost';
import { readAll } from 'src/ai/crm';
import { type AiSettings } from 'src/ai/settings';
import { createRecord, type CrmClient, updateRecord } from 'src/discovery/crm';

export type TaskType = 'RESEARCH' | 'DRAFT' | 'CHECK' | 'TRIAGE' | 'REPLY' | 'INTERVIEW' | 'AGENT';

// Refused before anything was sent to Claude.
export class BudgetStopError extends Error {}

// A task with a fixed reservation id was already reserved, so this one must not run. The CRM
// refuses a second record with the same id, which makes "once only" hold even for two requests at
// the same moment, and for a repeat of a request that crashed after it had paid.
export class AlreadyReservedError extends Error {}

// Calendar month in India, like the sending limit.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export const monthStart = (now: Date): Date => {
  const local = new Date(now.getTime() + IST_OFFSET_MS);

  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - IST_OFFSET_MS);
};

const money = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

const monthUsage = (client: CrmClient, now: Date) =>
  readAll(client, 'aiUsages', { estimatedCostUsd: true, state: true }, {
    and: [
      { startedAt: { gte: monthStart(now).toISOString() } },
      // Deleted records still count: deleting one must not free up budget.
      { or: [{ deletedAt: { is: 'NULL' } }, { deletedAt: { is: 'NOT_NULL' } }] },
    ],
  });

const costOf = (records: { estimatedCostUsd?: unknown }[]) =>
  money(records.reduce((total, record) => total + (Number(record.estimatedCostUsd) || 0), 0));

export const monthSpendUsd = async (client: CrmClient, now: Date): Promise<number> => costOf(await monthUsage(client, now));

const HOLD_CHECKS = 5;
const HOLD_WAIT_MS = 300;

export const budgetStatus = async (client: CrmClient, settings: AiSettings, now: Date) => {
  const spentUsd = await monthSpendUsd(client, now);

  return {
    spentUsd,
    softAlertUsd: settings.softAlertUsd,
    hardStopUsd: settings.hardStopUsd,
    alert: spentUsd >= settings.softAlertUsd,
    stopped: spentUsd >= settings.hardStopUsd,
  };
};

export type BudgetStatus = Awaited<ReturnType<typeof budgetStatus>>;

export type Reservation = {
  done: (model: string, attempts: TokenUsage[], note?: string) => Promise<number>;
  notCharged: (note: string) => Promise<void>;
  // The full estimate stays counted.
  unknown: (note: string) => Promise<void>;
};

export const reserveBudget = async (
  client: CrmClient,
  settings: AiSettings,
  task: { type: TaskType; name: string; model: string; promptVersion: string; worstCaseUsd: number; id?: string },
  now: Date,
): Promise<Reservation> => {
  const estimate = money(task.worstCaseUsd);
  const fixedId = task.id;
  let id: string;

  try {
    id = await createRecord(client, 'aiUsage', {
      ...(fixedId ? { id: fixedId } : {}),
      name: task.name,
      taskType: task.type,
      state: 'RUNNING',
      model: task.model,
      promptVersion: task.promptVersion,
      estimatedCostUsd: estimate,
      startedAt: now.toISOString(),
    });
  } catch (error) {
    // Only an id that is already taken means "reserved before"; any other failure is the CRM's own.
    if (fixedId && (await readAll(client, 'aiUsages', { state: true }, { id: { eq: fixedId } })).length > 0) {
      throw new AlreadyReservedError('This task was already reserved, so it was not run a second time.');
    }

    throw error;
  }

  // A task goes ahead only on a reading, taken after its own hold was written, that is under the stop.
  for (let check = 1; ; check += 1) {
    const records = await monthUsage(client, now);

    if (costOf(records) <= settings.hardStopUsd) break;

    const others = records.filter((record) => record.id !== id);
    const holds = others.filter((record) => record.state === 'RUNNING');
    const spent = costOf(others.filter((record) => record.state !== 'RUNNING'));
    const held = costOf(holds);
    // Among holds that block each other, the lowest id waits and the others give way.
    const mayWait =
      check < HOLD_CHECKS && money(spent + estimate) <= settings.hardStopUsd && !holds.some((record) => record.id < id);

    if (mayWait) {
      await new Promise((resolve) => setTimeout(resolve, HOLD_WAIT_MS));
      continue;
    }

    await updateRecord(client, 'aiUsage', id, { state: 'REFUSED', estimatedCostUsd: 0 });

    throw new BudgetStopError(
      `The AI budget stop is reached: $${spent.toFixed(2)} spent this month (estimate)${held > 0 ? ` and $${held.toFixed(2)} is held for tasks still running,` : ','} and this task could cost up to $${estimate.toFixed(2)}. The stop is $${settings.hardStopUsd}. Nothing was sent to Claude.`,
    );
  }

  return {
    done: async (model, attempts, note) => {
      const cost = money(estimateCostUsd(attempts));
      const sum = (key: keyof Omit<TokenUsage, 'model'>) => attempts.reduce((all, one) => all + one[key], 0);

      await updateRecord(client, 'aiUsage', id, {
        state: 'DONE',
        model,
        inputTokens: sum('inputTokens'),
        outputTokens: sum('outputTokens'),
        cacheReadTokens: sum('cacheReadTokens'),
        cacheWriteTokens: sum('cacheWriteTokens'),
        estimatedCostUsd: cost,
        ...(note ? { note } : {}),
      });

      return cost;
    },
    notCharged: async (note) => {
      await updateRecord(client, 'aiUsage', id, { state: 'FAILED', estimatedCostUsd: 0, note: note.slice(0, 300) });
    },
    unknown: async (note) => {
      await updateRecord(client, 'aiUsage', id, { state: 'UNKNOWN', note: note.slice(0, 300) });
    },
  };
};
