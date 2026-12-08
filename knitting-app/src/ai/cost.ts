// Estimated cost from token counts. The Anthropic Console is the record of what was billed.
// Prices per million tokens, from Anthropic's published first-party rates (checked 2026-12).

export const AI_MODEL = 'claude-opus-5-5';
// Only for putting new jobs in order before the shortlist spends on research.
export const TRIAGE_MODEL = 'claude-haiku-5-5';

type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };

const PRICES: Record<string, Price> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  // Where the server-side fallback may send a declined request.
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
};

// The ranking model has a second, higher rate card for prompts over 100,000 tokens.
const SHORT_PROMPT: Price = { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 };
const LONG_PROMPT: Price = { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 };

const priceOf = (usage: TokenUsage): Price => {
  if (usage.model !== TRIAGE_MODEL) return PRICES[usage.model] ?? UNLISTED;

  return usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens > 100_000 ? LONG_PROMPT : SHORT_PROMPT;
};

// A model without a known price is counted high, never low.
const UNLISTED: Price = { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5 };

export type TokenUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
};

export const estimateCostUsd = (attempts: TokenUsage[]): number =>
  attempts.reduce((total, usage) => {
    const price = priceOf(usage);

    return (
      total +
      (usage.inputTokens * price.input +
        usage.outputTokens * price.output +
        usage.cacheReadTokens * price.cacheRead +
        usage.cacheWriteTokens * price.cacheWrite) /
        1_000_000
    );
  }, 0);

// The most one task can cost: a token is at least one byte, the answer cannot pass maxTokens,
// and a declined request may be run a second time on a fallback model (not the ranking model).
export const worstCaseCostUsd = (requestBytes: number, maxTokens: number, model = AI_MODEL): number => {
  const inputTokens = requestBytes + 2000;
  const attempt = (model: string): TokenUsage => ({
    model,
    inputTokens,
    outputTokens: maxTokens,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  });

  return estimateCostUsd(model === AI_MODEL ? [attempt(AI_MODEL), attempt('claude-opus-4-8')] : [attempt(model)]);
};
