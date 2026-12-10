// What the screens call. Nothing here needs Node.
import { type BudgetStatus } from 'src/ai/budget';
import { type ChainCheck } from 'src/ai/agent/chain';
import { type StopAllState } from 'src/ai/agent/control';
import { type AgentRunResult } from 'src/ai/agent/loop';
import { type AgentResearchInput } from 'src/ai/agent/research-run';
import { type AgentRunList } from 'src/ai/agent/run-list';
import { type DraftInput, type DraftResult, type DraftText, type PreparedDraft } from 'src/ai/draft';
import { type FactCheckResult } from 'src/ai/fact-check';
import { type QuietThread } from 'src/ai/followup';
import { type ReplyResult } from 'src/ai/reply';
import { type ResearchInput, type ResearchResult } from 'src/ai/research';
import { type ShortlistRun } from 'src/ai/shortlist';
import { type ShortlistSettings } from 'src/ai/shortlist-settings';

export const AI_ROUTE_PATH = '/knitting/ai';

export type AiStatus = BudgetStatus & { hasKey: boolean; model: string; problem?: string };

export type CompanyContext = {
  contacts: { contactMethodId: string; personId: string; name: string; jobTitle: string; address: string; verificationState: string }[];
  people: { id: string; name: string }[];
  jobs: { id: string; name: string }[];
};

export type AiRouteRequest =
  | { action: 'status' }
  | { action: 'companyContext'; companyId: string }
  | ({ action: 'research' } & ResearchInput)
  | { action: 'overrideScore'; researchId: string; score: number; reason: string }
  | ({ action: 'prepareDraft' } & DraftInput)
  | ({ action: 'draft'; excludedFactIds: string[] } & DraftInput)
  | ({ action: 'saveDraft'; draftId: string; base: DraftText } & DraftText)
  | { action: 'checkFacts'; draftId: string }
  | { action: 'assessReply'; draftId: string; replyText: string }
  | { action: 'quietThreads' }
  | { action: 'followUp'; contactMethodId: string }
  | { action: 'interviewBrief'; companyId: string }
  | { action: 'shortlistStatus' }
  | { action: 'shortlistStart'; count?: number }
  | { action: 'shortlistStep'; runId: string }
  | { action: 'shortlistStop'; runId: string }
  | ({ action: 'agentResearch' } & AgentResearchInput)
  | { action: 'agentRunList' }
  | { action: 'agentRunGet'; runId: string }
  | { action: 'agentCancel'; runId: string }
  | { action: 'agentStopAllStatus' }
  | { action: 'agentStopAllSet'; stopped: boolean };

// A run as the screens read it: its record, its steps in order, and whether the steps still match their hashes.
export type AgentRunView = {
  run: Record<string, unknown>;
  steps: Record<string, unknown>[];
  chain: ChainCheck;
};

export type AiRouteResponse<TData> = { ok: true; data: TData } | { ok: false; error: string };

export type RestPoster = { post: <TResponse>(path: string, body?: unknown) => Promise<TResponse> };

export const createAiApi = (rest: RestPoster) => {
  const call = async <TData>(request: AiRouteRequest): Promise<TData> => {
    const response = await rest.post<AiRouteResponse<TData>>(`/s${AI_ROUTE_PATH}`, request);

    if (!response?.ok) throw new Error(response?.error ?? 'Knitting did not answer.');

    return response.data;
  };

  return {
    status: () => call<AiStatus>({ action: 'status' }),
    companyContext: (companyId: string) => call<CompanyContext>({ action: 'companyContext', companyId }),
    research: (input: ResearchInput) => call<ResearchResult>({ action: 'research', ...input }),
    overrideScore: (researchId: string, score: number, reason: string) =>
      call<{ researchId: string }>({ action: 'overrideScore', researchId, score, reason }),
    prepareDraft: (input: DraftInput) => call<PreparedDraft>({ action: 'prepareDraft', ...input }),
    draft: (input: DraftInput, excludedFactIds: string[]) =>
      call<DraftResult>({ action: 'draft', ...input, excludedFactIds }),
    saveDraft: (draftId: string, text: DraftText, base: DraftText) =>
      call<DraftText & { draftVersion: number }>({ action: 'saveDraft', draftId, base, ...text }),
    checkFacts: (draftId: string) => call<FactCheckResult>({ action: 'checkFacts', draftId }),
    assessReply: (draftId: string, replyText: string) => call<ReplyResult>({ action: 'assessReply', draftId, replyText }),
    quietThreads: () => call<QuietThread[]>({ action: 'quietThreads' }),
    followUp: (contactMethodId: string) => call<DraftResult>({ action: 'followUp', contactMethodId }),
    interviewBrief: (companyId: string) => call<{ briefing: string; costUsd: number }>({ action: 'interviewBrief', companyId }),
    shortlistStatus: () => call<ShortlistSettings & { run?: ShortlistRun }>({ action: 'shortlistStatus' }),
    shortlistStart: (count?: number) => call<ShortlistRun>({ action: 'shortlistStart', count }),
    shortlistStep: (runId: string) => call<ShortlistRun>({ action: 'shortlistStep', runId }),
    shortlistStop: (runId: string) => call<ShortlistRun>({ action: 'shortlistStop', runId }),
    // Claude looks into one company with tools and saves a note. It can propose; it cannot approve or send.
    agentResearch: (input: AgentResearchInput) => call<AgentRunResult>({ action: 'agentResearch', ...input }),
    // The latest 50 runs with their tamper check, without any step text.
    agentRunList: () => call<AgentRunList>({ action: 'agentRunList' }),
    agentRun: (runId: string) => call<AgentRunView>({ action: 'agentRunGet', runId }),
    agentCancel: (runId: string) => call<{ runId: string; cancelled: boolean; state: string }>({ action: 'agentCancel', runId }),
    agentStopAllStatus: () => call<StopAllState>({ action: 'agentStopAllStatus' }),
    agentStopAllSet: (stopped: boolean) => call<StopAllState>({ action: 'agentStopAllSet', stopped }),
  };
};

export type AiApi = ReturnType<typeof createAiApi>;
