// The monthly AI budget. A task is written down at the most it could cost before Claude is
// called, and the total is read back after writing, so two tasks started together see each
// other and cannot both slip under the limit.
import { estimateCostUsd, type TokenUsage } from 'src/ai/cost';
import { readAll } from 'src/ai/crm';
import { type AiSettings } from 'src/ai/settings';
import { createRecord, type CrmClient, updateRecord } from 'src/discovery/crm';

export type TaskType = 'RESEARCH' | 'DRAFT' | 'CHECK' | 'TRIAGE' | 'REPLY' | 'INTERVIEW';

// Refused before anything was sent to Claude.
export class BudgetStopError extends Error {}

// Calendar month in India, like the sending limit.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export const monthStart = (now: Date): Date => {
  const local = new Date(now.getTime() + IST_OFFSET_MS);

  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - IST_OFFSET_MS);
};

const money = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

export const monthSpendUsd = async (client: CrmClient, now: Date): Promise<number> => {
  const records = await readAll(client, 'aiUsages', { estimatedCostUsd: true }, {
    and: [
      { startedAt: { gte: monthStart(now).toISOString() } },
      // Deleted records still count: deleting one must not free up budget.
      { or: [{ deletedAt: { is: 'NULL' } }, { deletedAt: { is: 'NOT_NULL' } }] },
    ],
  });

  return money(records.reduce((total, record) => total + (Number(record.estimatedCostUsd) || 0), 0));
};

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
  task: { type: TaskType; name: string; model: string; promptVersion: string; worstCaseUsd: number },
  now: Date,
): Promise<Reservation> => {
  const estimate = money(task.worstCaseUsd);
  const id = await createRecord(client, 'aiUsage', {
    name: task.name,
    taskType: task.type,
    state: 'RUNNING',
    model: task.model,
    promptVersion: task.promptVersion,
    estimatedCostUsd: estimate,
    startedAt: now.toISOString(),
  });
  const total = await monthSpendUsd(client, now);

  if (total > settings.hardStopUsd) {
    await updateRecord(client, 'aiUsage', id, { state: 'REFUSED', estimatedCostUsd: 0 });

    throw new BudgetStopError(
      `The AI budget stop is reached: $${money(total - estimate).toFixed(2)} spent this month (estimate), and this task could cost up to $${estimate.toFixed(2)}. The stop is $${settings.hardStopUsd}. Nothing was sent to Claude.`,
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
