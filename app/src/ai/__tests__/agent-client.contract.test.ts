// Plan step A3: a contract test for the real tool-use client (src/ai/agent/agent-client.ts)
// against the SHAPES of the installed Anthropic SDK. The request that leaves the client and the
// answers it reads are typed with the SDK's own types, so an SDK upgrade that changes a shape
// fails the typecheck here, and a client change that sends something else fails the test. The
// network is a fake `fetch`: nothing here reaches api.anthropic.com. The live counterpart is
// agent-client.live.test.ts, which runs only when KNITTING_LIVE_AI=1.
import Anthropic from '@anthropic-ai/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type AgentMessage, type AgentRequest, claudeAgentClient } from 'src/ai/agent/agent-client';
import { runAgent } from 'src/ai/agent/loop';
import { AGENT_PROMPT_VERSION, AGENT_SYSTEM } from 'src/ai/agent/prompts';
import { AGENT_TOOLS } from 'src/ai/agent/tool-definitions';
import { AiCallError } from 'src/ai/client';
import { AI_MODEL } from 'src/ai/cost';
import { guardAiClient } from 'src/ai/crm';
import { readAiSettings } from 'src/ai/settings';
import { KEY, NOW, setUp } from 'src/ai/__tests__/fake';

const API_KEY = 'test-key-not-real';

// A complete answer as the API documents it. Every field the SDK type requires is here.
const usage = (more: Partial<Anthropic.Beta.BetaUsage> = {}): Anthropic.Beta.BetaUsage => ({
  cache_creation: null,
  cache_creation_input_tokens: null,
  cache_read_input_tokens: null,
  fallback_credit: null,
  inference_geo: null,
  input_tokens: 1200,
  iterations: null,
  output_tokens: 340,
  output_tokens_details: null,
  server_tool_use: null,
  service_tier: null,
  speed: null,
  ...more,
});

const message = (more: Partial<Anthropic.Beta.BetaMessage> = {}): Anthropic.Beta.BetaMessage => ({
  id: 'msg_01Contract',
  container: null,
  content: [{ type: 'text', text: 'Done.', citations: null }],
  context_management: null,
  diagnostics: null,
  model: AI_MODEL,
  role: 'assistant',
  stop_details: null,
  stop_reason: 'end_turn',
  stop_sequence: null,
  type: 'message',
  usage: usage(),
  ...more,
});

const toolUse = (id = 'toolu_01A', name = 'get_company', input: unknown = { companyId: 'company-1' }): Anthropic.Beta.BetaToolUseBlock => ({
  type: 'tool_use',
  id,
  name,
  input,
  caller: { type: 'direct' },
});

// Recorded from a tool-use turn with thinking on: the signature must travel back unchanged.
const thinking: Anthropic.Beta.BetaThinkingBlock = { type: 'thinking', thinking: 'Look at the company first.', signature: 'EqQBCkYIARgCKkD…signature' };

const REFUSAL: Anthropic.Beta.BetaRefusalStopDetails = {
  type: 'refusal',
  category: 'general_harms',
  explanation: null,
  fallback_credit_token: null,
  fallback_has_prefill_claim: null,
  recommended_model: null,
};

const network = (...replies: (Response | Error | ((init: RequestInit, url: string) => Response | Promise<Response>))[]) => {
  const calls: { url: string; headers: Headers; body: any; signal?: AbortSignal | null }[] = [];
  const fetch = (async (url: any, init: RequestInit) => {
    calls.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(String(init.body)), signal: init.signal });

    const next = replies[Math.min(calls.length, replies.length) - 1];

    if (next instanceof Error) throw next;

    return typeof next === 'function' ? next(init, String(url)) : next.clone();
  }) as typeof globalThis.fetch;

  return { calls, fetch };
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ok = (body: Anthropic.Beta.BetaMessage) => json(200, body);
const failure = (status: number, type: string, text: string) => json(status, { type: 'error', error: { type, message: text } });

const tools: AgentRequest['tools'] = AGENT_TOOLS.map((tool) => ({ name: tool.name, description: tool.description, input_schema: tool.inputSchema as Record<string, unknown> }));
const userGoal = { role: 'user', content: 'Goal: research company-1.' } as const satisfies Anthropic.Beta.BetaMessageParam;
const REQUEST: AgentRequest = { system: 'rules', messages: [userGoal], tools, maxTokens: 8000 };

afterEach(() => vi.unstubAllEnvs());

describe('the request the client sends', () => {
  it('is the documented tool-use request: model, tools, one tool at a time, fallback, effort, no sampling, no streaming', async () => {
    // Settings a server might carry must not change where the key goes or which key is used.
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://elsewhere.example');
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'another-token');
    vi.stubEnv('ANTHROPIC_API_KEY', 'another-key');

    const { calls, fetch } = network(ok(message()));

    await claudeAgentClient({ apiKey: API_KEY, fetch }).turn(REQUEST);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    expect(calls[0].headers.get('authorization')).toBe(`Bearer ${API_KEY}`);
    expect(calls[0].headers.get('x-api-key')).toBeNull();
    expect(calls[0].headers.get('anthropic-version')).toBe('2026-10-21');
    expect(calls[0].headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');

    // Typed against the SDK, so a renamed or removed parameter breaks the build.
    const expected = {
      model: AI_MODEL,
      max_tokens: 8000,
      fallbacks: 'default',
      system: 'rules',
      messages: [userGoal],
      tools,
      tool_choice: { type: 'auto', disable_parallel_tool_use: true },
      output_config: { effort: 'medium' },
    } satisfies Omit<Anthropic.Beta.MessageCreateParamsNonStreaming, 'tools'> & { tools: unknown };

    expect(calls[0].body).toEqual(expected);
    // Nothing that would let a page or a model change how it answers or what it may use.
    for (const field of ['temperature', 'top_p', 'top_k', 'stream', 'thinking', 'mcp_servers', 'container', 'metadata', 'stop_sequences']) {
      expect(calls[0].body).not.toHaveProperty(field);
    }
  });

  it('asks for a given model, and never forces a tool', async () => {
    const { calls, fetch } = network(ok(message({ model: 'claude-opus-4-8' })));

    await claudeAgentClient({ apiKey: API_KEY, fetch }).turn({ ...REQUEST, model: 'claude-opus-4-8' });

    expect(calls[0].body.model).toBe('claude-opus-4-8');
    expect(calls[0].body.tool_choice).toEqual({ type: 'auto', disable_parallel_tool_use: true });
  });

  it('sends every agent tool in the shape the API takes, and only those', async () => {
    const { calls, fetch } = network(ok(message()));

    await claudeAgentClient({ apiKey: API_KEY, fetch }).turn(REQUEST);

    const sent = calls[0].body.tools as Anthropic.Beta.BetaTool[];

    expect(sent.map((tool) => tool.name)).toEqual(AGENT_TOOLS.map((tool) => tool.name));

    for (const tool of sent) {
      expect(tool.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
      expect(tool.description?.length).toBeGreaterThan(20);
      expect(tool.input_schema.type).toBe('object');
      expect(tool.input_schema).toMatchObject({ additionalProperties: false });
      expect(Object.keys(tool).sort()).toEqual(['description', 'input_schema', 'name']);
    }
  });

  it('uses only schema keywords the API accepts, and every pattern compiles', () => {
    const KEYWORDS = new Set(['type', 'description', 'properties', 'required', 'additionalProperties', 'items', 'minItems', 'maxItems', 'minLength', 'maxLength', 'minimum', 'maximum', 'pattern', 'enum']);
    const walk = (schema: any, path: string) => {
      for (const key of Object.keys(schema)) expect(KEYWORDS.has(key), `${path}.${key}`).toBe(true);

      if (schema.pattern) expect(() => new RegExp(schema.pattern)).not.toThrow();

      Object.entries(schema.properties ?? {}).forEach(([name, inner]) => walk(inner, `${path}.${name}`));

      if (schema.items) walk(schema.items, `${path}[]`);

      for (const name of schema.required ?? []) expect(Object.keys(schema.properties ?? {}), `${path} requires ${name}`).toContain(name);
    };

    for (const tool of AGENT_TOOLS) walk(tool.inputSchema, tool.name);

    expect(new Set(AGENT_TOOLS.map((tool) => tool.name)).size).toBe(AGENT_TOOLS.length);
  });

  it('sends the next turn with the assistant blocks unchanged, thinking signature included, then the tool result', async () => {
    const assistant: Anthropic.Beta.BetaContentBlockParam[] = [
      thinking,
      { type: 'text', text: 'Next step.' },
      { type: 'tool_use', id: 'toolu_01A', name: 'get_company', input: { companyId: 'company-1' } },
    ];
    const result: Anthropic.Beta.BetaContentBlockParam[] = [
      { type: 'tool_result', tool_use_id: 'toolu_01A', content: 'Result of tool "get_company"...' },
      { type: 'tool_result', tool_use_id: 'toolu_01B', content: 'Not run: one tool at a time.', is_error: true },
    ];
    const history = [userGoal, { role: 'assistant', content: assistant }, { role: 'user', content: result }] satisfies Anthropic.Beta.BetaMessageParam[];
    const { calls, fetch } = network(ok(message()));

    await claudeAgentClient({ apiKey: API_KEY, fetch }).turn({ ...REQUEST, messages: history as AgentMessage[] });

    expect(calls[0].body.messages).toEqual(history);
    expect(calls[0].body.messages[1].content[0]).toEqual(thinking);
  });

  it('gives the request no more time than it was given, and never more than the client limit', async () => {
    const hang = (init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    const { calls, fetch } = network(hang);
    const started = Date.now();

    await expect(claudeAgentClient({ apiKey: API_KEY, fetch }).turn({ ...REQUEST, timeoutMs: 40 })).rejects.toBeInstanceOf(AiCallError);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(calls).toHaveLength(1);
  });

  it('refuses to be built without a key, instead of finding one by itself', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'another-key');

    expect(() => claudeAgentClient({ apiKey: '' })).toThrow('A Claude API key is needed.');
  });
});

describe('what the client makes of an answer', () => {
  const turn = async (body: Anthropic.Beta.BetaMessage) => {
    const { fetch } = network(ok(body));

    return claudeAgentClient({ apiKey: API_KEY, fetch }).turn(REQUEST);
  };

  it('a tool call: blocks come back whole, with the stop reason and one attempt of usage', async () => {
    const content: Anthropic.Beta.BetaContentBlock[] = [thinking, { type: 'text', text: 'Next step.', citations: null }, toolUse()];
    const response = await turn(message({ content, stop_reason: 'tool_use', usage: usage({ input_tokens: 2100, output_tokens: 90 }) }));

    expect(response.stopReason).toBe('tool_use');
    expect(response.content).toEqual(content);
    expect(response.model).toBe(AI_MODEL);
    expect(response.attempts).toEqual([{ model: AI_MODEL, inputTokens: 2100, outputTokens: 90, cacheReadTokens: 0, cacheWriteTokens: 0 }]);
  });

  it('cache tokens are read from their own fields, and null counts as none', async () => {
    const response = await turn(message({ usage: usage({ cache_read_input_tokens: 700, cache_creation_input_tokens: 300 }) }));

    expect(response.attempts[0]).toMatchObject({ cacheReadTokens: 700, cacheWriteTokens: 300 });
  });

  it('a final answer, a cut-off answer and a refusal keep their stop reasons', async () => {
    expect((await turn(message())).stopReason).toBe('end_turn');
    expect((await turn(message({ stop_reason: 'max_tokens' }))).stopReason).toBe('max_tokens');

    const refused = await turn(message({ content: [], stop_reason: 'refusal', stop_details: REFUSAL }));

    expect(refused.stopReason).toBe('refusal');
    expect(refused.content).toEqual([]);
  });

  it('a missing stop reason is "unknown", which the loop treats as a failure', async () => {
    expect((await turn(message({ stop_reason: null }))).stopReason).toBe('unknown');
  });

  it('after a server-side fallback only what follows the last switch is the answer, and both attempts are counted', async () => {
    const fallback: Anthropic.Beta.BetaFallbackBlock = {
      type: 'fallback',
      from: { model: AI_MODEL },
      to: { model: 'claude-opus-4-8' },
      trigger: { type: 'refusal', category: 'general_harms' },
    };
    const response = await turn(
      message({
        model: 'claude-opus-4-8',
        content: [{ type: 'text', text: 'I cannot help with that.', citations: null }, fallback, thinking, { type: 'text', text: 'Here it is.', citations: null }, toolUse('toolu_02')],
        stop_reason: 'tool_use',
        usage: usage({
          iterations: [
            { type: 'message', model: AI_MODEL, input_tokens: 1000, output_tokens: 20, cache_creation: null, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
            { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 1000, output_tokens: 60, cache_creation: null, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
          ],
        }),
      }),
    );

    expect(response.content.map((block) => block.type)).toEqual(['thinking', 'text', 'tool_use']);
    expect(response.model).toBe('claude-opus-4-8');
    expect(response.attempts.map((attempt) => [attempt.model, attempt.outputTokens])).toEqual([
      [AI_MODEL, 20],
      ['claude-opus-4-8', 60],
    ]);
  });

  it('a tool_use block with an input the model made up is passed as it came, for the loop to check', async () => {
    const response = await turn(message({ content: [toolUse('toolu_09', 'approve_message', { messageId: 'draft-1', extra: [1, { deep: true }] })], stop_reason: 'tool_use' }));

    expect(response.content[0]).toMatchObject({ type: 'tool_use', name: 'approve_message', input: { messageId: 'draft-1', extra: [1, { deep: true }] } });
  });
});

describe('what the client makes of a failure', () => {
  const FAILURES: [label: string, reply: () => Response | Error, billed: 'no' | 'maybe', says: RegExp][] = [
    ['401', () => failure(401, 'authentication_error', `invalid x-api-key ${API_KEY}`), 'no', /refused the API key/],
    ['403', () => failure(403, 'permission_error', 'not allowed'), 'no', /may not use that model/],
    ['404', () => failure(404, 'not_found_error', 'model: nope'), 'no', /did not accept/],
    ['400', () => failure(400, 'invalid_request_error', `bad tools for ${API_KEY}`), 'no', /did not accept/],
    ['429', () => failure(429, 'rate_limit_error', 'slow down'), 'no', /limiting requests/],
    ['500', () => failure(500, 'api_error', `server error ${API_KEY}`), 'maybe', /may still have been charged/],
    ['529', () => failure(529, 'overloaded_error', 'overloaded'), 'maybe', /may still have been charged/],
    ['a dropped connection', () => new TypeError(`fetch failed ${API_KEY}`), 'maybe', /did not answer in time/],
    ['a body that is not JSON', () => new Response('<html>gateway</html>', { status: 200, headers: { 'content-type': 'text/html' } }), 'maybe', /may still have been charged/],
  ];

  it.each(FAILURES)('%s becomes an AiCallError that says whether it may have been charged, without the key', async (_label, reply, billed, says) => {
    const { calls, fetch } = network(reply());
    const error = await claudeAgentClient({ apiKey: API_KEY, fetch }).turn(REQUEST).then(
      () => undefined,
      (caught) => caught,
    );

    expect(error).toBeInstanceOf(AiCallError);
    expect(error.billed).toBe(billed);
    expect(error.message).toMatch(says);
    expect(error.message).not.toContain(API_KEY);
    // No automatic retry: a repeat could be charged without being counted.
    expect(calls).toHaveLength(1);
  });

  it('an answer whose usage is missing is a failure that may have been charged', async () => {
    const { fetch } = network(json(200, { ...message(), usage: undefined }));
    const error = await claudeAgentClient({ apiKey: API_KEY, fetch }).turn(REQUEST).then(
      () => undefined,
      (caught) => caught,
    );

    expect(error).toBeInstanceOf(AiCallError);
    expect(error.billed).toBe('maybe');
  });
});

describe('the whole loop over the real client with a fake network', () => {
  it('a tool call and a final answer: the second request carries the wrapped result for the right tool call, and the run is done', async () => {
    const set = setUp();
    const { calls, fetch } = network(
      ok(message({ content: [thinking, { type: 'text', text: 'Looking.', citations: null }, toolUse('toolu_01A')], stop_reason: 'tool_use' })),
      ok(message({ content: [{ type: 'text', text: 'Nothing to save. Funding is unknown.', citations: null }] })),
    );
    const result = await runAgent(
      {
        client: guardAiClient(set.client),
        settings: readAiSettings(set.dependencies.settings),
        ai: set.claude.ai,
        agentAi: claudeAgentClient({ apiKey: KEY, fetch }),
        now: () => NOW,
        log: (line) => set.logs.push(line),
      },
      { goal: 'Look at company-1.' },
    );

    expect(result.state).toBe('DONE');
    expect(result.note).toBe('Nothing to save. Funding is unknown.');
    expect(calls).toHaveLength(2);
    expect(calls[0].body.system).toBe(AGENT_SYSTEM);
    expect(calls[0].body.tools.map((tool: any) => tool.name)).toEqual(AGENT_TOOLS.map((tool) => tool.name));

    const [assistant, user] = calls[1].body.messages.slice(1);

    expect(assistant.role).toBe('assistant');
    expect(assistant.content[0]).toEqual(thinking);
    expect(user.role).toBe('user');
    expect(user.content).toHaveLength(1);
    expect(user.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'toolu_01A' });
    expect(user.content[0].content).toContain('<<<DATA ');
    expect(user.content[0].content).toContain('Northwind Labs');
    expect(set.tables.aiUsages.every((entry) => entry.promptVersion === AGENT_PROMPT_VERSION && entry.taskType === 'AGENT')).toBe(true);
    expect(JSON.stringify(calls.map((call) => call.body))).not.toContain('asha@northwind.example');
  });

  it('a refusal from the API ends the run as failed with nothing saved, over the real client too', async () => {
    const set = setUp();
    const { fetch } = network(ok(message({ content: [], stop_reason: 'refusal', stop_details: REFUSAL })));
    const result = await runAgent(
      {
        client: guardAiClient(set.client),
        settings: readAiSettings(set.dependencies.settings),
        ai: set.claude.ai,
        agentAi: claudeAgentClient({ apiKey: KEY, fetch }),
        now: () => NOW,
      },
      { goal: 'Look at company-1.' },
    );

    expect(result.state).toBe('FAILED');
    expect(set.tables.outreachMessages).toEqual([]);
    expect(set.tables.companyResearches).toEqual([]);
  });

  it('a server error that may have been charged is counted at its worst case, and the key is not in the record', async () => {
    const set = setUp();
    const { fetch } = network(failure(500, 'api_error', `oops ${KEY}`));
    const result = await runAgent(
      {
        client: guardAiClient(set.client),
        settings: readAiSettings(set.dependencies.settings),
        ai: set.claude.ai,
        agentAi: claudeAgentClient({ apiKey: KEY, fetch }),
        now: () => NOW,
      },
      { goal: 'Look at company-1.' },
    );

    expect(result.state).toBe('FAILED');
    expect(set.tables.aiUsages[0].state).toBe('UNKNOWN');
    expect(result.costUsd).toBeGreaterThan(0);
    expect(JSON.stringify([set.tables, result])).not.toContain(KEY);
  });
});
