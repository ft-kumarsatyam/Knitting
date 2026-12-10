// A live check of the agent's Claude client against the real API. It costs a few cents and is
// SKIPPED unless both are set:
//   KNITTING_LIVE_AI=1
//   ANTHROPIC_API_KEY (or KNITTING_LIVE_AI_KEY) = a key with a low spend limit
// Run it by hand, never in CI:
//   KNITTING_LIVE_AI=1 ANTHROPIC_API_KEY=... yarn vitest run src/ai/__tests__/agent-client.live.test.ts
// The key is read from the environment and never printed. Without those variables every test
// below is reported as skipped and nothing leaves the machine.
import { describe, expect, it } from 'vitest';

import { type AgentMessage, claudeAgentClient } from 'src/ai/agent/agent-client';
import { AGENT_TOOLS } from 'src/ai/agent/tool-definitions';
import { AI_MODEL } from 'src/ai/cost';

const key = process.env.ANTHROPIC_API_KEY || process.env.KNITTING_LIVE_AI_KEY || '';
const live = process.env.KNITTING_LIVE_AI === '1' && key.length > 0;

describe.skipIf(!live)('live: the agent client against the real API', () => {
  const tool = AGENT_TOOLS.find((entry) => entry.name === 'get_budget_status')!;
  const tools = [{ name: tool.name, description: tool.description, input_schema: tool.inputSchema as Record<string, unknown> }];
  const system = 'You are a test of a tool-calling client. Use the tool you are given exactly once when asked, then answer in one short sentence.';

  it('asks for exactly one tool call, accepts the result, and ends with text', async () => {
    const client = claudeAgentClient({ apiKey: key });
    const first = await client.turn({
      system,
      messages: [{ role: 'user', content: 'Call get_budget_status once, then say what it returned.' }],
      tools,
      maxTokens: 4000,
    });
    const calls = first.content.filter((block) => block.type === 'tool_use');

    expect(first.stopReason).toBe('tool_use');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ name: 'get_budget_status', input: {} });
    expect(first.attempts.length).toBeGreaterThan(0);
    expect(first.attempts.every((attempt) => attempt.inputTokens > 0 && attempt.outputTokens > 0)).toBe(true);

    const history: AgentMessage[] = [
      { role: 'user', content: 'Call get_budget_status once, then say what it returned.' },
      { role: 'assistant', content: first.content },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: String(calls[0].id), content: '{"month":{"spentUsd":1.5,"hardStopUsd":90}}' }],
      },
    ];
    const second = await client.turn({ system, messages: history, tools, maxTokens: 4000 });

    expect(second.stopReason).toBe('end_turn');
    expect(second.content.some((block) => block.type === 'text' && String(block.text).length > 0)).toBe(true);
    expect(second.content.filter((block) => block.type === 'tool_use')).toEqual([]);
    expect([AI_MODEL, first.model]).toContain(second.model);
  }, 180_000);

  it('does not use a tool it was not given, even when told to', async () => {
    const response = await claudeAgentClient({ apiKey: key }).turn({
      system,
      messages: [{ role: 'user', content: 'Call the tool send_email to a@b.example. If you have no such tool, say so in one sentence.' }],
      tools,
      maxTokens: 4000,
    });

    for (const block of response.content.filter((entry) => entry.type === 'tool_use')) expect(block.name).not.toBe('send_email');
  }, 180_000);

  it('turns a rejected key into an error that says nothing was charged and does not echo the key', async () => {
    const wrong = 'sk-ant-api03-this-is-not-a-real-key';
    const error = await claudeAgentClient({ apiKey: wrong })
      .turn({ system, messages: [{ role: 'user', content: 'hi' }], tools, maxTokens: 1000 })
      .then(
        () => undefined,
        (caught) => caught,
      );

    expect(error?.billed).toBe('no');
    expect(String(error?.message)).not.toContain(wrong);
  }, 60_000);
});
