// Estimated cost from token counts. The Anthropic Console is the record of what was billed.
// Prices per million tokens, from Anthropic's published first-party rates (checked 2026-12).

export const AI_MODEL = 'claude-opus-5-5';

type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };

const PRICES: Record<string, Price> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  // Where the server-side fallback may send a declined request.
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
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
    const price = PRICES[usage.model] ?? UNLISTED;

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
// and a declined request may be run a second time on a fallback model.
export const worstCaseCostUsd = (requestBytes: number, maxTokens: number): number => {
  const inputTokens = requestBytes + 2000;
  const attempt = (model: string): TokenUsage => ({
    model,
    inputTokens,
    outputTokens: maxTokens,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  });

  return estimateCostUsd([attempt(AI_MODEL), attempt('claude-opus-4-8')]);
};
