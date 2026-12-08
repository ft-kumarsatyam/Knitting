// AI adapters. Claude goes through Anthropic's SDK; OpenAI, Gemini and other
// OpenAI-compatible services share one adapter. Models and prices are the owner's settings.
import Anthropic from '@anthropic-ai/sdk';

import { requestJson } from './http-json.ts';
import { ProviderError, type Adapter, type Config, type Field } from './types.ts';

export type AiInput = { system: string; user: string; schema: Record<string, unknown>; maxTokens: number; tier?: 'main' | 'light' };

const readInput = (value: unknown): AiInput => {
  const input = value as AiInput;

  if (
    typeof input?.system !== 'string' ||
    typeof input.user !== 'string' ||
    typeof input.schema !== 'object' ||
    input.schema === null ||
    !Number.isInteger(input.maxTokens) ||
    input.maxTokens < 1 ||
    input.maxTokens > 64_000
  ) {
    throw new ProviderError('bad_request', 'An AI request needs system, user, schema and maxTokens.');
  }

  return input;
};

/** The model and prices for a tier. Without a light model, the main one does both. */
const tierOf = (config: Config, input: AiInput) => {
  const light = input.tier === 'light' && Boolean(config.lightModel);

  return {
    light,
    model: (light ? config.lightModel : config.model)!,
    input: Number((light ? config.lightPriceInput : config.priceInput) || config.priceInput),
    output: Number((light ? config.lightPriceOutput : config.priceOutput) || config.priceOutput),
  };
};

const cost = (price: { input: number; output: number }, inputTokens: number, outputTokens: number) =>
  (inputTokens * price.input + outputTokens * price.output) / 1_000_000;

// A token is at least one byte and the answer cannot pass maxTokens.
const worstCase = (config: Config, value: unknown) => {
  const input = readInput(value);
  const bytes = new TextEncoder().encode(input.system + input.user + JSON.stringify(input.schema)).length;

  return cost(tierOf(config, input), bytes + 2000, input.maxTokens);
};

const modelFields = (initial: Partial<Record<string, string>>): Field[] => [
  { name: 'model', label: 'Model', type: 'text', required: true, initial: initial.model },
  { name: 'priceInput', label: 'Input price (USD per million tokens)', type: 'number', required: true, initial: initial.priceInput },
  { name: 'priceOutput', label: 'Output price (USD per million tokens)', type: 'number', required: true, initial: initial.priceOutput },
  { name: 'lightModel', label: 'Cheaper model for sorting jobs (optional)', type: 'text', initial: initial.lightModel },
  { name: 'lightPriceInput', label: 'Its input price', type: 'number', initial: initial.lightPriceInput },
  { name: 'lightPriceOutput', label: 'Its output price', type: 'number', initial: initial.lightPriceOutput },
];

const ANTHROPIC_URL = 'https://api.anthropic.com';
// A declined request may be run once more on a fallback model priced a little higher.
const FALLBACK_PRICE = 1.25;

const claude = (secret: string, fetch: typeof globalThis.fetch) =>
  new Anthropic({ apiKey: secret, authToken: null, baseURL: ANTHROPIC_URL, maxRetries: 0, timeout: 150_000, logLevel: 'off', fetch });

const claudeError = (error: unknown): ProviderError => {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new ProviderError('auth', 'Claude refused the API key or this model.');
  }
  if (error instanceof Anthropic.RateLimitError) return new ProviderError('rate_limit', 'Claude is limiting requests, or its spend cap is reached.');
  if (error instanceof Anthropic.BadRequestError || error instanceof Anthropic.NotFoundError) {
    return new ProviderError('bad_request', 'Claude did not accept the request. Check the model name.');
  }

  return new ProviderError('unclear', 'Claude did not finish. It may still have been charged.');
};

export const anthropicAdapter: Adapter = {
  key: 'anthropic',
  label: 'Anthropic Claude',
  section: 'AI',
  capabilities: ['ai.generate'],
  paid: true,
  // Starting values only (Anthropic list prices); edit them in the form when they change.
  fields: modelFields({
    model: 'claude-opus-5-5', priceInput: '4', priceOutput: '20',
    lightModel: 'claude-haiku-5-5', lightPriceInput: '0.1', lightPriceOutput: '0.5',
  }),
  secret: { label: 'API key', required: true },

  async test({ config, secret, fetch }) {
    try {
      await claude(secret, fetch).models.retrieve(config.model!);
    } catch (error) {
      throw claudeError(error);
    }

    return `Key accepted and ${config.model} is available.`;
  },

  estimateUsd(_capability, input, config) {
    const first = worstCase(config, input);

    return tierOf(config, readInput(input)).light ? first : first * (1 + FALLBACK_PRICE);
  },

  async invoke(_capability, value, { config, secret, fetch }) {
    const input = readInput(value);
    const tier = tierOf(config, input);
    let message: Anthropic.Beta.BetaMessage;

    try {
      message = await claude(secret, fetch).beta.messages.create({
        model: tier.model,
        max_tokens: input.maxTokens,
        ...(tier.light ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
        system: input.system,
        messages: [{ role: 'user', content: input.user }],
        output_config: { effort: tier.light ? 'low' : 'medium', format: { type: 'json_schema', schema: input.schema } },
      });
    } catch (error) {
      throw claudeError(error);
    }

    // After a fallback, only the text that follows the last switch is the answer.
    const switched = message.content.map((block) => block.type as string).lastIndexOf('fallback');
    const text = message.content.slice(switched + 1).map((block) => (block.type === 'text' ? block.text : '')).join('');
    const iterations = (message.usage.iterations ?? []).filter((entry: any) => entry.type === 'message' || entry.type === 'fallback_message');
    const attempts: any[] = iterations.length ? iterations : [{ ...message.usage, model: message.model }];
    let usd = 0;
    let inputTokens = 0;
    let outputTokens = 0;

    for (const attempt of attempts) {
      const used = (attempt.input_tokens ?? 0) + (attempt.cache_creation_input_tokens ?? 0) + (attempt.cache_read_input_tokens ?? 0);
      const factor = (attempt.model ?? message.model) === tier.model ? 1 : FALLBACK_PRICE;
      // Cache writes cost up to 1.25 times input; counting all input at that rate never undercounts.
      usd += cost(tier, used * 1.25, attempt.output_tokens ?? 0) * factor;
      inputTokens += used;
      outputTokens += attempt.output_tokens ?? 0;
    }

    return { output: { text, stopReason: message.stop_reason ?? 'unknown', model: message.model }, usd, model: message.model, inputTokens, outputTokens };
  },
};

const openAiCompatible = (options: {
  key: string;
  label: string;
  baseUrl?: string;
  maxTokensField: 'max_tokens' | 'max_completion_tokens';
}): Adapter => {
  const endpoint = (config: Config, path: string) => `${config.baseUrl!.replace(/\/+$/, '')}${path}`;
  const headers = (secret: string) => ({ authorization: `Bearer ${secret}`, 'content-type': 'application/json' });

  return {
    key: options.key,
    label: options.label,
    section: 'AI',
    capabilities: ['ai.generate'],
    paid: true,
    fields: [{ name: 'baseUrl', label: 'API address', type: 'url', required: true, initial: options.baseUrl }, ...modelFields({})],
    secret: { label: 'API key', required: true },

    async test({ config, secret, fetch }) {
      await requestJson(fetch, endpoint(config, '/models'), { headers: headers(secret) });

      return 'Key accepted. The model name is checked on first use.';
    },

    estimateUsd: (_capability, input, config) => worstCase(config, input),

    async invoke(_capability, value, { config, secret, fetch }) {
      const input = readInput(value);
      const tier = tierOf(config, input);
      const body = await requestJson(
        fetch,
        endpoint(config, '/chat/completions'),
        {
          method: 'POST',
          headers: headers(secret),
          body: JSON.stringify({
            model: tier.model,
            [options.maxTokensField]: input.maxTokens,
            messages: [{ role: 'system', content: input.system }, { role: 'user', content: input.user }],
            response_format: { type: 'json_schema', json_schema: { name: 'answer', schema: input.schema } },
          }),
        },
        150_000,
      );
      const choice = body?.choices?.[0];

      if (!choice) throw new ProviderError('unclear', 'The provider sent no answer.');

      // Without a usage report, count the most it could have been.
      const inputTokens: number | undefined = body.usage?.prompt_tokens;
      const outputTokens: number | undefined = body.usage?.completion_tokens;
      const usd = inputTokens === undefined || outputTokens === undefined ? worstCase(config, input) : cost(tier, inputTokens, outputTokens);
      const stopReason =
        choice.finish_reason === 'length' ? 'max_tokens' : choice.message?.refusal ? 'refusal' : choice.finish_reason === 'stop' ? 'end_turn' : String(choice.finish_reason);

      return { output: { text: String(choice.message?.content ?? ''), stopReason, model: tier.model }, usd, model: tier.model, inputTokens, outputTokens };
    },
  };
};

export const AI_ADAPTERS: Adapter[] = [
  anthropicAdapter,
  openAiCompatible({ key: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', maxTokensField: 'max_completion_tokens' }),
  openAiCompatible({ key: 'gemini', label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', maxTokensField: 'max_tokens' }),
  openAiCompatible({ key: 'openai-compatible', label: 'Other OpenAI-compatible service', maxTokensField: 'max_tokens' }),
];
