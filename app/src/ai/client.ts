// The one door to Claude. Everything else depends on AiClient, so tests pass a fake and
// no test can reach the real API.
import Anthropic from '@anthropic-ai/sdk';

import { AI_MODEL, type TokenUsage } from 'src/ai/cost';
import { redactKeys } from 'src/ai/redact';

export type AiRequest = {
  system: string;
  user: string;
  schema: { [key: string]: unknown };
  maxTokens: number;
  // Absent for the main model.
  model?: string;
  // A shorter wait than REQUEST_TIMEOUT_MS, for a call that is made inside a run with little time left.
  timeoutMs?: number;
};

export type AiResponse = {
  stopReason: string;
  text: string;
  // The model that answered, which differs from AI_MODEL after a fallback.
  model: string;
  attempts: TokenUsage[];
};

export type AiClient = { complete: (request: AiRequest) => Promise<AiResponse> };

// billed: 'no' when the API certainly did no work; 'maybe' keeps the full estimate counted.
export class AiCallError extends Error {
  constructor(
    message: string,
    readonly billed: 'no' | 'maybe',
  ) {
    super(message);
  }
}

const API_URL = 'https://api.anthropic.com';
export const REQUEST_TIMEOUT_MS = 150_000;

export const describeError = (error: unknown, apiKey: string): AiCallError => {
  if (error instanceof Anthropic.AuthenticationError) {
    return new AiCallError('Claude refused the API key. Check it in the Knitting app settings.', 'no');
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return new AiCallError('This API key may not use that model. Check it in the Anthropic Console.', 'no');
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new AiCallError('Claude is limiting requests, or the spend cap is reached. Try again later.', 'no');
  }
  if (error instanceof Anthropic.BadRequestError || error instanceof Anthropic.NotFoundError) {
    return new AiCallError(`Claude did not accept the request: ${redactKeys(error.message, apiKey).slice(0, 200)}`, 'no');
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new AiCallError('Claude did not answer in time. It may still have been charged.', 'maybe');
  }

  return new AiCallError('Claude could not finish the request. It may still have been charged.', 'maybe');
};

export const tokens = (usage: any, model: string): TokenUsage => ({
  model,
  inputTokens: usage.input_tokens ?? 0,
  outputTokens: usage.output_tokens ?? 0,
  cacheReadTokens: usage.cache_read_input_tokens ?? 0,
  cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
});

export const claudeClient = ({ apiKey, fetch }: { apiKey: string; fetch?: typeof globalThis.fetch }): AiClient => {
  // An empty key must not fall through to credentials the SDK finds by itself.
  if (!apiKey) throw new Error('A Claude API key is needed.');

  const anthropic = new Anthropic({
    apiKey,
    authToken: null,
    baseURL: API_URL,
    // No automatic retry: a repeated attempt can be charged without being counted.
    maxRetries: 0,
    timeout: REQUEST_TIMEOUT_MS,
    logLevel: 'off',
    ...(fetch ? { fetch } : {}),
  });

  return {
    complete: async ({ system, user, schema, maxTokens, model = AI_MODEL, timeoutMs }) => {
      let message: Anthropic.Beta.BetaMessage;

      try {
        message = await anthropic.beta.messages.create({
          model,
          max_tokens: maxTokens,
          // If a safety classifier declines, the API retries once on its recommended model.
          // The ranking model has no server-side fallback, so it is not asked for one.
          ...(model === AI_MODEL ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
          system,
          messages: [{ role: 'user', content: user }],
          // No tools: whatever the supplied text says, the model can only answer in this shape.
          output_config: { effort: model === AI_MODEL ? 'medium' : 'low', format: { type: 'json_schema', schema } },
        }, { timeout: Math.min(timeoutMs ?? REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS) });
      } catch (error) {
        throw describeError(error, apiKey);
      }

      // After a fallback, only the text that follows the last switch is the answer.
      const switched = message.content.map((block) => block.type as string).lastIndexOf('fallback');
      const text = message.content
        .slice(switched + 1)
        .map((block) => (block.type === 'text' ? block.text : ''))
        .join('');
      const iterations = (message.usage.iterations ?? []).filter(
        (entry) => entry.type === 'message' || entry.type === 'fallback_message',
      );
      const attempts = iterations.length
        ? iterations.map((entry: any) => tokens(entry, entry.model ?? message.model))
        : [tokens(message.usage, message.model)];

      return { stopReason: message.stop_reason ?? 'unknown', text, model: message.model, attempts };
    },
  };
};
