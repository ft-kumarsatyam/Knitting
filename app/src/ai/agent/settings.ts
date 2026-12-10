// The agent setting. No imports: the app config uses this too.
export const DEFAULT_MAX_CONCURRENT = 2;
export const HARD_MAX_CONCURRENT = 5;
export const MAX_CONCURRENT_VARIABLE = 'KNITTING_AGENT_MAX_CONCURRENT';

export const readMaxConcurrent = (values: Record<string, string | undefined>): number => {
  const raw = values[MAX_CONCURRENT_VARIABLE]?.trim();
  const value = raw ? Number(raw) : DEFAULT_MAX_CONCURRENT;

  return Number.isInteger(value) && value >= 1 ? Math.min(value, HARD_MAX_CONCURRENT) : DEFAULT_MAX_CONCURRENT;
};
