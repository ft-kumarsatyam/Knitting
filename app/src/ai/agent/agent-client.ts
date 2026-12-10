// The one door to Claude for the agent loop. Like AiClient, but it carries tools and a whole
// conversation. The loop depends only on AgentAiClient, so tests pass a scripted fake and no
// test can reach the real API.
import Anthropic from '@anthropic-ai/sdk';

import { AiCallError, describeError, REQUEST_TIMEOUT_MS, tokens } from 'src/ai/client';
import { AI_MODEL, type TokenUsage } from 'src/ai/cost';

export type AgentBlock = { type: string; [key: string]: unknown };

export type AgentMessage = { role: 'user' | 'assistant'; content: string | AgentBlock[] };

export type AgentToolSpec = { name: string; description: string; input_schema: Record<string, unknown> };

export type AgentRequest = {
  system: string;
  messages: AgentMessage[];
  tools: AgentToolSpec[];
  maxTokens: number;
  // Absent for the main model.
  model?: string;
  // Shorter than the default when the run is near its time limit.
  timeoutMs?: number;
};

export type AgentResponse = {
  stopReason: string;
  // Passed back unchanged as the assistant message of the next request.
  content: AgentBlock[];
  model: string;
  attempts: TokenUsage[];
};

export type AgentAiClient = { turn: (request: AgentRequest) => Promise<AgentResponse> };

export const claudeAgentClient = ({ apiKey, fetch }: { apiKey: string; fetch?: typeof globalThis.fetch }): AgentAiClient => {
  // An empty key must not fall through to credentials the SDK finds by itself.
  if (!apiKey) throw new Error('A Claude API key is needed.');

  const anthropic = new Anthropic({
    apiKey,
    authToken: null,
    baseURL: 'https://api.anthropic.com',
    // No automatic retry: a repeated attempt can be charged without being counted.
    maxRetries: 0,
    timeout: REQUEST_TIMEOUT_MS,
    logLevel: 'off',
    ...(fetch ? { fetch } : {}),
  });

  return {
    turn: async ({ system, messages, tools, maxTokens, model = AI_MODEL, timeoutMs }) => {
      let message: Anthropic.Beta.BetaMessage;

      try {
        message = await anthropic.beta.messages.create(
          {
            model,
            max_tokens: maxTokens,
            // If a safety classifier declines, the API retries once on its recommended model.
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            system,
            messages: messages as Anthropic.Beta.BetaMessageParam[],
            tools: tools as Anthropic.Beta.BetaToolUnion[],
            // One tool call per turn, so a step is one call. Forced tool use is not used.
            tool_choice: { type: 'auto', disable_parallel_tool_use: true },
            // Thinking is always on for this model; effort is the only control.
            output_config: { effort: 'medium' },
          },
          { timeout: Math.min(timeoutMs ?? REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS) },
        );
      } catch (error) {
        throw describeError(error, apiKey);
      }

      // An answer that is not a message (a gateway page, a body with no usage) must not escape as a
      // bare TypeError: it may have been charged, and the loop counts it so.
      try {
        // After a fallback, only what follows the last switch is the answer.
        const switched = message.content.map((block) => block.type as string).lastIndexOf('fallback');
        const content = message.content.slice(switched + 1) as unknown as AgentBlock[];
        const iterations = (message.usage.iterations ?? []).filter(
          (entry) => entry.type === 'message' || entry.type === 'fallback_message',
        );
        const attempts = iterations.length
          ? iterations.map((entry: any) => tokens(entry, entry.model ?? message.model))
          : [tokens(message.usage, message.model)];

        return { stopReason: message.stop_reason ?? 'unknown', content, model: message.model, attempts };
      } catch {
        throw new AiCallError('Claude’s answer could not be read. It may still have been charged.', 'maybe');
      }
    },
  };
};
