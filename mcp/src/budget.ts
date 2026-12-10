// The monthly AI budget, read the same way as app/src/ai/budget.ts: every aiUsage record started
// this calendar month in India, deleted ones included (deleting one must not free up budget).
// Tool calls over MCP spend no Knitting AI money (the model runs in the owner's Claude app), so this
// server only reads the budget and, like the app, writes nothing once the stop is reached.
import { type Config } from './config.ts';
import { type Crm, readAll } from './crm.ts';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export const monthStart = (now: Date): Date => {
  const local = new Date(now.getTime() + IST_OFFSET_MS);

  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - IST_OFFSET_MS);
};

export const monthKey = (now: Date): string => new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 7);

const money = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

export type BudgetStatus = {
  month: string;
  spentUsd: number;
  softAlertUsd: number;
  hardStopUsd: number;
  alert: boolean;
  stopped: boolean;
  problem?: string;
};

export const budgetStatus = async (crm: Crm, config: Config, now: Date): Promise<BudgetStatus> => {
  const records = await readAll(
    crm,
    'aiUsages',
    'AiUsageFilterInput',
    {
      and: [
        { startedAt: { gte: monthStart(now).toISOString() } },
        { or: [{ deletedAt: { is: 'NULL' } }, { deletedAt: { is: 'NOT_NULL' } }] },
      ],
    },
    'estimatedCostUsd state',
    20,
  );
  const spentUsd = money(records.reduce((total, record) => total + (Number(record.estimatedCostUsd) || 0), 0));

  return {
    month: monthKey(now),
    spentUsd,
    softAlertUsd: config.softAlertUsd,
    hardStopUsd: config.hardStopUsd,
    alert: spentUsd >= config.softAlertUsd,
    // A limit that cannot be read counts as reached.
    stopped: Boolean(config.budgetProblem) || spentUsd >= config.hardStopUsd,
    ...(config.budgetProblem ? { problem: config.budgetProblem } : {}),
  };
};
