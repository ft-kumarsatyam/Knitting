// A draft proposed over MCP (docs/AGENT_CONTRACT.md sections 5 and 6, plan B1).
//
// The MCP server holds no Claude key, cannot see an address and spends no money, so it cannot save
// a draft. It writes an agentProposal. The app's own function (agent-proposal.logic-function.ts)
// calls processProposal when one is created, and this file decides, with the app's own key and
// budget, by calling the very same code as the in-app agent's create_draft tool (tool-handlers.ts):
// the company binding, the refusal of text that holds a key or an address, the Do-not-contact,
// opt-out, bounce and verification rules, the sentence-by-sentence fact gate and the budget
// reservation. There is no second copy of any of them here.
//
// What holds here, and what does not:
// - Fails closed: "Stop all agents" on or unreadable, no key, a limit that cannot be read, or a
//   budget stop all end in REJECTED with a plain reason. Nothing is retried.
// - The content is read once. What was read is hashed (contentHash) and only that is checked and
//   saved. The CRM has one permission for creating and editing, so the MCP key can still edit the
//   subject and body of its own proposal after it was claimed; the edit is ignored, and noted.
// - A paid check happens once per proposal, ever: its usage record has an id made from the
//   proposal's id, and the CRM refuses a second record with the same id (budget.ts). A repeated
//   or simultaneous event, or a crash after the money was reserved, therefore cannot pay twice.
//   The CRM has no compare-and-set, so the claim itself (PENDING_CHECK to CHECKING) is a read and
//   a write, and two events at the same moment can both pass it; the one reservation is what stops
//   the second, and a state is only ever written after reading it again.
// - A claim that never finishes (the function died) is closed as REJECTED by closeStaleProposals,
//   which the scheduled agent-stale-cleanup runs. Nothing resumes it.
// - Caps: at most MAX_PROPOSALS_PER_RUN per MCP run id and MAX_PROPOSALS_PER_DAY per day in India
//   (the day of the monthly spend). Each proposal's place is its rank by creation time and id among
//   the proposals of that run or day, which does not change while others are being decided, so
//   two proposals at the same moment cannot both take the last place.
import { createHash } from 'node:crypto';

import { readStopAll } from 'src/ai/agent/control';
import { AlreadyReservedError, budgetStatus, BudgetStopError } from 'src/ai/budget';
import { type AiClient } from 'src/ai/client';
import { guardAiClient, guardToolClient, readAll } from 'src/ai/crm';
import { recordId } from 'src/ai/draft';
import { redactKeys } from 'src/ai/redact';
import { type AiContext, requireAi } from 'src/ai/run-task';
import { type AiSettings } from 'src/ai/settings';
import { DEFAULT_HANDLERS, FatalToolError, MCP_READABLE_KINDS, type RefusalKind, type ToolEnv, ToolRefusal } from 'src/ai/agent/tool-handlers';
import { TOOL_SET_VERSION, validateToolArguments } from 'src/ai/agent/tool-definitions';
import { type CrmClient, updateRecord } from 'src/discovery/crm';
import { cleanBlock, cleanLine } from 'src/discovery/text';

export const MAX_PROPOSALS_PER_RUN = 3;
// A day is the calendar day in India, as the month is for the budget. Ten checks a day cost at most
// ten times the worst case of one (about a dollar each), which the monthly stop still bounds.
export const MAX_PROPOSALS_PER_DAY = 10;
// A check that has not ended by then died. The function's own limit is 2 minutes.
export const CHECK_TIMEOUT_MS = 10 * 60_000;
// A proposal nobody picked up (the event was lost). Closed, not run late.
export const PENDING_TIMEOUT_MS = 60 * 60_000;
// What one proposal's check may cost, as a run's cap does: its worst case must fit.
export const PROPOSAL_MAX_USD = 2;

// What the MCP key is told when Knitting refuses for a reason about the person, the address or
// anything not yet classified (Part B review M1). The detail goes to ownerReasons, which the role of
// the key cannot read. Chosen by the lead; the owner sees the real reason on the proposal.
export const OWNER_ONLY_REASON = 'Knitting cannot write to this person right now. The owner can see why in Knitting.';

// How far a proposal's createdAt may be from now (M2). The key can write createdAt, so a date outside
// this is not believed, and the proposal is not checked.
export const WINDOW_MS = 5 * 60_000;

// What a draft made from a proposal says wrote it. The model of the person's Claude is not known.
export const MCP_ORIGIN = { model: 'Claude through MCP (model not reported)', promptVersion: TOOL_SET_VERSION } as const;

export type ProposalState = 'PENDING_CHECK' | 'CHECKING' | 'PROMOTED' | 'REJECTED';

export type ProposalOutcome =
  | { result: 'promoted'; draftId: string }
  | { result: 'rejected'; reason: string }
  // Nothing was done: a repeat of an event, or a proposal that is not waiting.
  | { result: 'skipped'; why: string };

export type ProposalContext = AiContext & { log?: (line: Record<string, unknown>) => void };

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const dayStart = (now: Date): Date => {
  const local = new Date(now.getTime() + IST_OFFSET_MS);

  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - IST_OFFSET_MS);
};

const FIELDS = {
  state: true,
  subject: true,
  body: true,
  evidenceIds: true,
  jobOpeningId: true,
  source: true,
  runId: true,
  personId: true,
  companyId: true,
  contentHash: true,
  checkingAt: true,
  createdAt: true,
};

type Proposal = {
  id: string;
  state: unknown;
  subject: unknown;
  body: unknown;
  evidenceIds: unknown;
  jobOpeningId: unknown;
  source: unknown;
  runId: unknown;
  personId: unknown;
  companyId: unknown;
  contentHash: unknown;
  checkingAt: unknown;
  createdAt: unknown;
};

const readProposal = async (client: CrmClient, id: string): Promise<Proposal | undefined> =>
  (await readAll(client, 'agentProposals', FIELDS, { id: { eq: id } }))[0];

const text = (value: unknown) => (typeof value === 'string' ? value : '');

// What was proposed, as read at one moment.
type Content = {
  personId: string;
  companyId: string;
  jobOpeningId: string;
  subject: string;
  body: string;
  factIds: string[];
};

const contentOf = (proposal: Proposal): Content => ({
  personId: text(proposal.personId).trim(),
  companyId: text(proposal.companyId).trim(),
  jobOpeningId: text(proposal.jobOpeningId).trim(),
  subject: text(proposal.subject),
  body: text(proposal.body),
  factIds: text(proposal.evidenceIds).split(/[,\s]+/).filter(Boolean),
});

// SHA-256 of canonical JSON of exactly what is checked and saved.
export const contentHashOf = (content: Content): string =>
  createHash('sha256')
    .update(
      JSON.stringify([
        'knitting-proposal-v1',
        content.personId,
        content.companyId,
        content.jobOpeningId,
        content.subject,
        content.body,
        [...content.factIds].sort(),
      ]),
    )
    .digest('hex');

const ahead = (a: Proposal, b: Proposal) =>
  String(a.createdAt ?? '') < String(b.createdAt ?? '') || (String(a.createdAt ?? '') === String(b.createdAt ?? '') && a.id < b.id);

const tidy = (reason: string, key?: string) => cleanBlock(redactKeys(reason, key), 1500);

export const processProposal = async (context: ProposalContext, rawId: unknown): Promise<ProposalOutcome> => {
  const proposalId = typeof rawId === 'string' ? rawId.trim() : '';
  const log = (event: string, more: Record<string, unknown> = {}) =>
    context.log?.({ component: 'knitting-agent', event, proposalId: proposalId || undefined, ...more });

  if (!/^[A-Za-z0-9_:.-]{1,64}$/.test(proposalId)) {
    log('proposal-skipped', { why: 'no-id' });

    return { result: 'skipped', why: 'No proposal id.' };
  }

  // Every write is one the write guard allows; the paid check gets the narrower tool client.
  const client = guardAiClient(context.client);
  const key = context.settings.apiKey;
  const first = await readProposal(client, proposalId);

  if (!first) {
    log('proposal-skipped', { why: 'not-found' });

    return { result: 'skipped', why: 'That proposal was not found.' };
  }

  // A repeat of the event, or a proposal that was already decided or is being checked.
  if (first.state !== 'PENDING_CHECK') {
    log('proposal-skipped', { why: 'not-waiting', state: text(first.state) || 'none' });

    return { result: 'skipped', why: 'That proposal is not waiting for a check.' };
  }

  // Written only after the state is read again: whoever decided first stands.
  const settle = async (allowed: ProposalState[], data: Record<string, unknown>): Promise<boolean> => {
    const now = await readProposal(client, proposalId);

    if (!now || !allowed.includes(now.state as ProposalState)) return false;

    await updateRecord(client, 'agentProposal', proposalId, data);

    return true;
  };

  // The kind decides what the MCP key may read (M1): only a kind on MCP_READABLE_KINDS goes into
  // `reasons`; the rest are written to `ownerReasons` and `reasons` holds the generic text. The
  // words of the reason are never looked at.
  // `publicText` is a sentence made of constants, for a refusal the key may be told about only in outline.
  const reject = async (allowed: ProposalState[], kind: RefusalKind, reason: string, publicText?: string): Promise<ProposalOutcome> => {
    const detail = tidy(reason, key);
    const reasons = MCP_READABLE_KINDS.includes(kind) ? detail : (publicText ?? OWNER_ONLY_REASON);
    const written = await settle(allowed, { state: 'REJECTED', reasons, ownerReasons: detail });

    log('proposal-rejected', { written, kind });

    return written ? { result: 'rejected', reason: reasons } : { result: 'skipped', why: 'It was already decided.' };
  };

  // Fails closed: on, unreadable, or not a clear no.
  const stop = await readStopAll(client);

  if (stop.stopped) {
    return reject(
      ['PENDING_CHECK'],
      'state',
      stop.unreadable
        ? 'Not checked. All agents are held because the "Stop all agents" setting could not be read. Nothing was saved. Propose it again later.'
        : 'Not checked. "Stop all agents" is on. Nothing was saved. Propose it again when the owner has turned agents back on.',
    );
  }

  try {
    requireAi(context);
  } catch (error) {
    return reject(['PENDING_CHECK'], 'state', `Not checked. ${error instanceof Error ? error.message : 'Claude is not set up.'} Nothing was saved and nothing was spent.`);
  }

  if (first.source !== 'MCP') return reject(['PENDING_CHECK'], 'state', 'Not checked. This proposal does not say where it came from.');

  const content = contentOf(first);
  const runId = text(first.runId).trim();

  if (!content.personId || !content.companyId || !content.subject.trim() || !content.body.trim() || !runId) {
    return reject(['PENDING_CHECK'], 'content', 'Not checked. The proposal is incomplete: it needs a person, a company, a run, a subject and a body.');
  }

  // The same arguments and the same checks of them as for the in-app agent's create_draft.
  const args = {
    personId: content.personId,
    ...(content.jobOpeningId ? { jobOpeningId: content.jobOpeningId } : {}),
    subject: content.subject,
    body: content.body,
    factIds: content.factIds,
  };
  const checked = validateToolArguments('create_draft', args);

  if (!checked.ok) return reject(['PENDING_CHECK'], 'content', `Not checked. ${checked.error}`);

  // The creation time is written by the key as well as by the CRM, so it is not believed when it is
  // far from now (M2): a date moved back would hide a proposal from the day's count, a date moved on
  // would put it behind the others. Rejected before anything is counted or paid for.
  const now = context.now();
  const created = Date.parse(String(first.createdAt ?? ''));

  if (!Number.isFinite(created) || Math.abs(created - now.getTime()) > WINDOW_MS) {
    return reject(
      ['PENDING_CHECK'],
      'state',
      `Not checked. The time this proposal says it was created is not within ${WINDOW_MS / 60_000} minutes of now, so Knitting does not trust it. Nothing was saved and nothing was spent. Propose it again.`,
    );
  }

  // The caps. A proposal's place is its rank by creation time and then id, which does not change
  // while the others are decided, so two at the same moment cannot both take the last place. What
  // was already taken is counted by a time the key cannot write: checkingAt belongs to the app (M2).
  const sameRun = await readAll(client, 'agentProposals', { createdAt: true, state: true }, { runId: { eq: runId } });
  const today = await readAll(client, 'agentProposals', { createdAt: true }, { createdAt: { gte: dayStart(now).toISOString() } });
  const claimedToday = await readAll(client, 'agentProposals', { checkingAt: true }, { checkingAt: { gte: dayStart(now).toISOString() } });
  const mine = first;
  const runRank = sameRun.filter((other) => other.id !== proposalId && ahead(other as Proposal, mine)).length;
  const runDone = sameRun.filter((other) => other.id !== proposalId && (other.state === 'CHECKING' || other.state === 'PROMOTED')).length;
  const dayRank = today.filter((other) => other.id !== proposalId && ahead(other as Proposal, mine)).length;
  const dayDone = claimedToday.filter((other) => other.id !== proposalId).length;

  if (runRank >= MAX_PROPOSALS_PER_RUN || runDone >= MAX_PROPOSALS_PER_RUN) {
    return reject(['PENDING_CHECK'], 'cap', `Not checked. At most ${MAX_PROPOSALS_PER_RUN} proposals are taken from one MCP run, and this run has used them. Start a new MCP session.`);
  }

  if (dayRank >= MAX_PROPOSALS_PER_DAY || dayDone >= MAX_PROPOSALS_PER_DAY) {
    return reject(['PENDING_CHECK'], 'cap', `Not checked. At most ${MAX_PROPOSALS_PER_DAY} proposals are taken a day (India time). Try again tomorrow.`);
  }

  // The claim: read once, hash what was read, and write both. Everything below uses `content`.
  const contentHash = contentHashOf(content);
  const waiting = await readProposal(client, proposalId);

  if (!waiting || waiting.state !== 'PENDING_CHECK') {
    log('proposal-skipped', { why: 'taken' });

    return { result: 'skipped', why: 'Another check has taken this proposal.' };
  }

  await updateRecord(client, 'agentProposal', proposalId, { state: 'CHECKING', contentHash, checkingAt: now.toISOString() });
  log('proposal-claimed', { contentHash });

  let spentUsd = 0;
  const tracked: AiContext = {
    ...context,
    client: guardToolClient(client),
    onCost: (usd) => {
      spentUsd += usd;
      context.onCost?.(usd);
    },
  };
  const env: ToolEnv = {
    context: tracked,
    runId,
    // The company binding of the in-app agent: the person, and a job if one is named, must belong to it.
    companyKey: content.companyId.toLowerCase(),
    limits: { maxSteps: 1, maxUsd: PROPOSAL_MAX_USD },
    progress: () => ({ steps: 0, spentUsd }),
    model: () => MCP_ORIGIN.model,
    seen: new Map(),
    drafts: { saved: 0 },
    // One paid check per proposal, ever.
    reservationId: recordId(`proposal-check:${proposalId}`),
    origin: MCP_ORIGIN,
    beforeSave: async () => {
      const current = await readProposal(client, proposalId);

      if (!current || current.state !== 'CHECKING') throw new ToolRefusal('Not saved. This proposal was closed while it was being checked.', 'state');

      // The hash stored at the claim must still be the one the paid check used (L11). Nothing the key
      // can write is meant to change it, but what is saved is what was hashed, so this is checked.
      if (current.contentHash !== contentHash) {
        throw new ToolRefusal('Not saved. The hash stored for this proposal no longer matches the one the check used, so nothing was saved. The check was paid for.', 'state');
      }

      // "Stop all agents" may have been turned on while Claude was answering: then nothing is saved. The check was paid for.
      if ((await readStopAll(client)).stopped) throw new ToolRefusal('Not saved. "Stop all agents" was turned on while this was being checked.', 'state');
    },
  };

  let draftId: string;
  let warnings: string[] = [];

  try {
    const made = (await DEFAULT_HANDLERS.create_draft(checked.value, env)) as { draftId: string; warnings?: string[] };

    draftId = made.draftId;
    warnings = made.warnings ?? [];
  } catch (error) {
    if (error instanceof AlreadyReservedError) {
      // This proposal's one check was already taken, by another event or by an attempt that died.
      log('proposal-skipped', { why: 'already-checked' });

      return { result: 'skipped', why: 'This proposal was already checked once. It is not checked again.' };
    }

    const message = error instanceof Error ? error.message : '';
    // Whether the one paid check was reserved: then Claude may have been called, and it is not run again.
    const reserved = (await readAll(client, 'aiUsages', { state: true }, { id: { eq: env.reservationId } })).find((entry) => entry.state !== 'REFUSED');
    const notAgain = reserved
      ? ' The check may already have been paid for. It is not tried again by itself; propose it again if you still want it.'
      : '';

    // By type, never by the words of the message (M1).
    if (error instanceof ToolRefusal) {
      return reject(
        ['CHECKING'],
        error.kind,
        error.kind === 'elsewhere' ? `Not saved. The person or the job in this proposal does not belong to the company it names.${notAgain}` : `${message}${notAgain}`,
        // A refusal nobody classified: the key hears only that the check did not complete (constants only).
        error.kind === 'unclassified' ? `Not saved. The check could not be completed.${notAgain || ' It is not tried again by itself; propose it again if you still want it.'}` : undefined,
      );
    }

    if (error instanceof BudgetStopError) return reject(['CHECKING'], 'budget', `Not saved. ${message}`);

    // Anything else: the check did not complete and Claude may have been called. It is not retried.
    // Its words are for the owner only: an unknown error is never classified as readable.
    return reject(
      ['CHECKING'],
      'unclassified',
      `Not saved. The check could not be completed${error instanceof FatalToolError ? ' (a step that is not allowed was attempted)' : ''}: ${cleanLine(message || 'unknown error', 300)}.${notAgain || ' It is not tried again by itself; propose it again if you still want it.'}`,
      // Only constants: the words of the error are not shown to the key.
      `Not saved. The check could not be completed.${notAgain || ' It is not tried again by itself; propose it again if you still want it.'}`,
    );
  }

  // The draft holds what was hashed. Say so when the proposal was edited since.
  const after = await readProposal(client, proposalId);
  const edited = after ? contentHashOf(contentOf(after)) !== contentHash : false;
  const month = await budgetStatus(client, context.settings, now).catch(() => undefined);
  const reasons = tidy(
    [
      'Saved as an ordinary draft for you to review in the sender. It is not approved and cannot be sent without you.',
      edited ? 'The proposal was edited after the check started. The draft holds the text that was checked, not the edit.' : '',
      ...warnings.slice(0, 5),
      month?.alert ? `This month's AI spend is at $${month.spentUsd.toFixed(2)}, past the alert of $${month.softAlertUsd}.` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    key,
  );

  // The draft exists, so this is written whatever the state now is: the truth is a draft.
  await updateRecord(client, 'agentProposal', proposalId, { state: 'PROMOTED', draftId, reasons });
  log('proposal-promoted', { draftId, edited });

  return { result: 'promoted', draftId };
};

// A check that died, or a proposal nobody picked up. Closed, never resumed, never retried.
export const closeStaleProposals = async (client: CrmClient, now: Date): Promise<string[]> => {
  const open = await readAll(client, 'agentProposals', { state: true, checkingAt: true, createdAt: true }, { state: { in: ['CHECKING', 'PENDING_CHECK'] } });
  const closed: string[] = [];

  for (const proposal of open) {
    const since = Date.parse(String(proposal.state === 'CHECKING' ? (proposal.checkingAt ?? proposal.createdAt) : proposal.createdAt));
    const limit = proposal.state === 'CHECKING' ? CHECK_TIMEOUT_MS : PENDING_TIMEOUT_MS;

    // A date that cannot be read counts as old: such a proposal cannot be left open for ever.
    if (Number.isFinite(since) && now.getTime() - since <= limit) continue;

    // Read again just before writing: it may have been decided meanwhile.
    const current = await readProposal(client, proposal.id);

    if (!current || (current.state !== 'CHECKING' && current.state !== 'PENDING_CHECK') || current.state !== proposal.state) continue;

    await updateRecord(client, 'agentProposal', proposal.id, {
      state: 'REJECTED',
      reasons:
        proposal.state === 'CHECKING'
          ? 'The check did not finish (it stopped part way, so Knitting closed it). Nothing was saved. The AI cost may have been counted. It is not tried again by itself; propose it again if you still want it.'
          : 'This proposal was not picked up for a check, so Knitting closed it. Nothing was saved and nothing was spent. Propose it again if you still want it.',
    });
    closed.push(proposal.id);
  }

  return closed;
};

// The scheduled function's part: closes what died or was never picked up. Starts nothing, spends nothing.
export const runScheduledProposalCleanup = async (dependencies: {
  client: CrmClient;
  now: () => Date;
  log?: (line: Record<string, unknown>) => void;
}): Promise<{ closed: number }> => {
  const closed = await closeStaleProposals(guardAiClient(dependencies.client), dependencies.now());

  if (closed.length > 0) dependencies.log?.({ event: 'proposal-stale-closed', source: 'schedule', closed: closed.length, proposalIds: closed });

  return { closed: closed.length };
};

export type ProposalEventDependencies = {
  client: CrmClient;
  // Called only when a key is set.
  createAi: (apiKey: string) => AiClient;
  settings: AiSettings;
  now: () => Date;
  log?: (line: Record<string, unknown>) => void;
};

// What the logic function calls. It never throws: a failed function would be run again by the
// platform, and a check that may have been paid for is not run twice.
export const handleProposalCreated = async (event: { recordId?: unknown } | undefined, dependencies: ProposalEventDependencies) => {
  try {
    return await processProposal(
      {
        client: dependencies.client,
        settings: dependencies.settings,
        ai: dependencies.settings.apiKey ? dependencies.createAi(dependencies.settings.apiKey) : undefined,
        now: dependencies.now,
        log: dependencies.log,
      },
      event?.recordId,
    );
  } catch (error) {
    const message = redactKeys(error instanceof Error ? error.message : 'unknown error', dependencies.settings.apiKey);

    dependencies.log?.({ component: 'knitting-agent', event: 'proposal-failed', error: cleanLine(message, 200) });

    return { result: 'failed' as const };
  }
};
