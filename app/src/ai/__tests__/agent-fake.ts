// A scripted stand-in for the agent's Claude client, and the helpers the agent tests share.
// Nothing here can reach the real API.
import { type AgentAiClient, type AgentBlock, type AgentRequest, type AgentResponse } from 'src/ai/agent/agent-client';
import { type AgentContext } from 'src/ai/agent/loop';
import { type AiResponse } from 'src/ai/client';
import { guardAiClient } from 'src/ai/crm';
import { readAiSettings } from 'src/ai/settings';
import { answer, fakeAi, NOW, setUp } from 'src/ai/__tests__/fake';

export const usageOf = (outputTokens = 800, inputTokens = 3000) => ({
  model: 'claude-opus-5-5',
  inputTokens,
  outputTokens,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});

export const modelTurn = (content: AgentBlock[], stopReason: string, outputTokens = 800): AgentResponse => ({
  stopReason,
  content,
  model: 'claude-opus-5-5',
  attempts: [usageOf(outputTokens)],
});

// The model asks for one tool.
export const useTool = (name: string, input: Record<string, unknown> = {}, id = 'tu_1', outputTokens = 800) =>
  modelTurn([{ type: 'text', text: 'Next step.' }, { type: 'tool_use', id, name, input }], 'tool_use', outputTokens);

export const finish = (text = 'Saved a note. The funding is unknown.') => modelTurn([{ type: 'text', text }], 'end_turn');

type Scripted = AgentResponse | Error | ((request: AgentRequest, turn: number) => AgentResponse);

// The last scripted answer is not repeated: running out is a test mistake and says so.
export const fakeAgent = (...script: Scripted[]) => {
  const requests: AgentRequest[] = [];
  const ai: AgentAiClient = {
    turn: async (request) => {
      requests.push(structuredClone(request));

      const next = script[requests.length - 1];

      if (!next) throw new Error('the test scripted no answer');
      if (next instanceof Error) throw next;

      return typeof next === 'function' ? next(request, requests.length) : next;
    },
  };

  return { ai, requests };
};

export const contextOf = (set: ReturnType<typeof setUp>, agent: ReturnType<typeof fakeAgent>, now: () => Date = () => NOW): AgentContext => ({
  client: guardAiClient(set.client),
  settings: readAiSettings(set.dependencies.settings),
  ai: set.claude.ai,
  agentAi: agent.ai,
  now,
  log: (line) => set.logs.push(line),
});

// The fact checker's answer for whatever sentences it is given: every sentence backed, except
// those a test names as not backed.
export const checkerAnswer = (notBacked: string[] = [], skip: string[] = []) => (request: { user: string }): AiResponse => {
  const { draft_sentences: sentences } = JSON.parse(request.user) as { draft_sentences: { id: string; text: string }[] };

  return answer({
    sentences: sentences
      .filter((sentence) => !skip.some((word) => sentence.text.includes(word)))
      .map((sentence) => {
        const bad = notBacked.some((word) => sentence.text.includes(word));
        const background = /TypeScript/.test(sentence.text);

        return {
          id: sentence.id,
          verdict: bad ? 'not_backed' : background ? 'backed' : 'no_claim',
          about: background ? 'your_background' : 'other',
          fact_ids: background && !bad ? ['F1'] : [],
          evidence_ids: [],
          reason: bad ? 'Nothing supplied states this.' : '',
        };
      }),
  });
};

export const checkingAi = (notBacked: string[] = [], skip: string[] = []) => fakeAi(checkerAnswer(notBacked, skip));

export const DRAFT_TEXT = {
  subject: 'Backend role at Northwind Labs',
  body: 'Hi Asha,\n\nI saw your Backend Engineer posting. I work with TypeScript.\n\nCould we talk for 15 minutes?\n\nThank you',
};

export const crmWritesOf = (set: ReturnType<typeof setUp>) => set.writes.map((write) => write.name);
