// The real Claude client with a fake network: what it would send, and how it reads answers.
// Nothing here reaches api.anthropic.com.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { claudeClient } from 'src/ai/client';

const message = (more: object = {}) => ({
  id: 'msg_test',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  content: [
    { type: 'thinking', thinking: '', signature: 'x' },
    { type: 'text', text: '{"ok":true}' },
  ],
  stop_reason: 'end_turn',
  usage: { input_tokens: 10, output_tokens: 20 },
  ...more,
});

const network = (status: number, body: unknown) => {
  const calls: { url: string; headers: Headers; body: any }[] = [];
  const fetch = (async (url: any, init: any) => {
    calls.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) });

    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof globalThis.fetch;

  return { calls, fetch };
};

const REQUEST = { system: 'rules', user: '{}', schema: { type: 'object' }, maxTokens: 16_000 };

afterEach(() => vi.unstubAllEnvs());

describe('Claude client', () => {
  it('sends the documented request: current model, structured output, fallback, no tools or sampling', async () => {
    // Settings a server might carry must not change where the key goes or which key is used.
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://elsewhere.example');
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'another-token');
    vi.stubEnv('ANTHROPIC_API_KEY', 'another-key');

    const { calls, fetch } = network(200, message());
    const response = await claudeClient({ apiKey: 'test-key-not-real', fetch }).complete(REQUEST);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    // On this API version the SDK sends the key as a bearer header.
    expect(calls[0].headers.get('authorization')).toBe('Bearer test-key-not-real');
    expect(calls[0].headers.get('x-api-key')).toBeNull();
    expect(calls[0].headers.get('anthropic-version')).toBe('2026-10-21');
    expect(calls[0].headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    expect(calls[0].body).toEqual({
      model: 'claude-opus-5-5',
      max_tokens: 16_000,
      fallbacks: 'default',
      system: 'rules',
      messages: [{ role: 'user', content: '{}' }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: { type: 'object' } } },
    });
    expect(response).toEqual({
      stopReason: 'end_turn',
      text: '{"ok":true}',
      model: 'claude-opus-5-5',
      attempts: [{ model: 'claude-opus-5-5', inputTokens: 10, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 }],
    });
  });

  it('asks the ranking model without a fallback, at low effort', async () => {
    const { calls, fetch } = network(200, message({ model: 'claude-haiku-5-5' }));

    await claudeClient({ apiKey: 'test-key-not-real', fetch }).complete({ ...REQUEST, model: 'claude-haiku-5-5' });

    expect(calls[0].body.model).toBe('claude-haiku-5-5');
    expect(calls[0].body.fallbacks).toBeUndefined();
    expect(calls[0].headers.get('anthropic-beta') ?? '').not.toContain('fallback');
    expect(calls[0].body.output_config.effort).toBe('low');
    expect(calls[0].body.tools).toBeUndefined();
  });

  it('reads the text after a fallback and counts both attempts', async () => {
    const { fetch } = network(
      200,
      message({
        model: 'claude-opus-4-8',
        content: [
          { type: 'text', text: 'half an ans' },
          { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-4-8' } },
          { type: 'text', text: '{"ok":true}' },
        ],
        usage: {
          input_tokens: 11,
          output_tokens: 22,
          iterations: [
            { type: 'message', model: 'claude-opus-5-5', input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
            { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 11, output_tokens: 22, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          ],
        },
      }),
    );
    const response = await claudeClient({ apiKey: 'test-key-not-real', fetch }).complete(REQUEST);

    expect(response.text).toBe('{"ok":true}');
    expect(response.attempts.map((attempt) => [attempt.model, attempt.outputTokens])).toEqual([
      ['claude-opus-5-5', 5],
      ['claude-opus-4-8', 22],
    ]);
  });

  it.each([
    [401, 'authentication_error', 'no', 'refused the API key'],
    [400, 'invalid_request_error', 'no', 'did not accept'],
    [429, 'rate_limit_error', 'no', 'limiting requests'],
    [500, 'api_error', 'maybe', 'may still have been charged'],
    [529, 'overloaded_error', 'maybe', 'may still have been charged'],
  ])('maps HTTP %s and does not retry', async (status, type, billed, words) => {
    const { calls, fetch } = network(status, { type: 'error', error: { type, message: 'nope' } });
    const failure = await claudeClient({ apiKey: 'test-key-not-real', fetch })
      .complete(REQUEST)
      .catch((error) => error);

    expect(failure.billed).toBe(billed);
    expect(failure.message).toContain(words);
    expect(failure.message).not.toContain('test-key-not-real');
    expect(calls).toHaveLength(1);
  });

  it('refuses to start without a key', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'another-key');

    expect(() => claudeClient({ apiKey: '' })).toThrow('key is needed');
  });
});
