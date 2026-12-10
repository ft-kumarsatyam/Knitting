// The server side of api.ts.
import { type AgentAiClient } from 'src/ai/agent/agent-client';
import { verifyRunChain } from 'src/ai/agent/chain';
import { readStopAll, setStopAll } from 'src/ai/agent/control';
import { cancelRun, readMaxConcurrent } from 'src/ai/agent/lifecycle';
import { type LogLine } from 'src/ai/agent/loop';
import { startResearchRun } from 'src/ai/agent/research-run';
import { listAgentRuns } from 'src/ai/agent/run-list';
import { type AgentRunView, type AiRouteRequest, type AiRouteResponse, type AiStatus, type CompanyContext } from 'src/ai/api';
import { budgetStatus } from 'src/ai/budget';
import { type AiClient } from 'src/ai/client';
import { AI_MODEL } from 'src/ai/cost';
import { guardAiClient, readAll } from 'src/ai/crm';
import { createDraft, prepareDraft, saveDraft } from 'src/ai/draft';
import { checkFacts } from 'src/ai/fact-check';
import { draftFollowUp, quietThreads } from 'src/ai/followup';
import { briefInterview } from 'src/ai/interview';
import { redactKeys } from 'src/ai/redact';
import { assessReply } from 'src/ai/reply';
import { overrideScore, runResearch } from 'src/ai/research';
import { type AiContext } from 'src/ai/run-task';
import { latestRun, startShortlist, stepShortlist, stopShortlist } from 'src/ai/shortlist';
import { readShortlistSettings } from 'src/ai/shortlist-settings';
import { readAiSettings } from 'src/ai/settings';
import { type CrmClient } from 'src/discovery/crm';

export type AiDependencies = {
  client: CrmClient;
  // Called only when a key is set.
  createAi: (apiKey: string) => AiClient;
  // For agent runs. Called only when a key is set; without it agent runs are not available.
  createAgentAi?: (apiKey: string) => AgentAiClient;
  now: () => Date;
  settings: Record<string, string | undefined>;
  // Structured log lines of agent runs. Default: one JSON line each on stdout.
  log?: (line: LogLine) => void;
};

const companyContext = async (client: CrmClient, companyId: string): Promise<CompanyContext> => {
  if (!companyId) throw new Error('No company.');

  const people = (
    await readAll(client, 'people', { name: { firstName: true, lastName: true }, jobTitle: true }, {
      companyId: { eq: companyId },
    })
  ).map((person) => ({
    id: person.id as string,
    jobTitle: (person.jobTitle ?? '') as string,
    name: [person.name?.firstName, person.name?.lastName].filter(Boolean).join(' ') || 'Name not recorded',
  }));
  const methods = people.length
    ? await readAll(client, 'contactMethods', { name: true, methodType: true, verificationState: true, personId: true }, {
        personId: { in: people.map((person) => person.id) },
      })
    : [];
  const jobs = await readAll(client, 'jobOpenings', { name: true, listingState: true }, { companyId: { eq: companyId } });

  return {
    people: people.map(({ id, name }) => ({ id, name })),
    contacts: methods
      .filter((method) => method.methodType !== 'PROFILE_LINK')
      .map((method) => {
        const person = people.find((candidate) => candidate.id === method.personId)!;

        return {
          contactMethodId: method.id,
          personId: person.id,
          name: person.name,
          jobTitle: person.jobTitle,
          address: method.name,
          verificationState: method.verificationState ?? 'UNVERIFIED',
        };
      }),
    jobs: jobs.filter((job) => job.listingState !== 'CLOSED').map((job) => ({ id: job.id, name: job.name })),
  };
};

const RUN_FIELDS = {
  name: true, source: true, goal: true, state: true, stepCount: true, maxSteps: true, maxUsd: true, costUsd: true, note: true,
  model: true, promptVersion: true, companyKey: true, heartbeatAt: true, leaseUntil: true, chainHead: true, startedAt: true, finishedAt: true,
  cancelRequestedAt: true,
};
const STEP_FIELDS = {
  stepNumber: true, toolName: true, argumentsSummary: true, resultSummary: true, outcome: true, costUsd: true, at: true, prevHash: true, hash: true,
};

const readAgentRun = async (client: CrmClient, runId: string): Promise<AgentRunView> => {
  if (typeof runId !== 'string' || !/^[A-Za-z0-9_:.-]{1,64}$/.test(runId)) throw new Error('No run.');

  const [run] = await readAll(client, 'agentRuns', RUN_FIELDS, { id: { eq: runId } });

  if (!run) throw new Error('That run was not found.');

  const steps = (await readAll(client, 'agentSteps', STEP_FIELDS, { runId: { eq: runId } })).sort(
    (a, b) => Number(a.stepNumber) - Number(b.stepNumber),
  );

  return { run, steps, chain: await verifyRunChain(client, runId) };
};

const handle = async (request: AiRouteRequest, dependencies: AiDependencies): Promise<unknown> => {
  const settings = readAiSettings(dependencies.settings);
  // Every read and write of AI code goes through the guard.
  const client = guardAiClient(dependencies.client);
  const context: AiContext = {
    client,
    settings,
    ai: settings.apiKey ? dependencies.createAi(settings.apiKey) : undefined,
    now: dependencies.now,
  };

  switch (request?.action) {
    case 'status': {
      const status: AiStatus = {
        ...(await budgetStatus(client, settings, dependencies.now())),
        hasKey: Boolean(settings.apiKey),
        model: AI_MODEL,
        problem: settings.problem,
      };

      return status;
    }
    case 'companyContext':
      return companyContext(client, request.companyId);
    case 'research':
      return runResearch(context, request);
    case 'overrideScore':
      return overrideScore(context, request);
    case 'prepareDraft':
      return prepareDraft(client, request);
    case 'draft':
      return createDraft(context, request);
    case 'saveDraft':
      return saveDraft(client, request);
    case 'checkFacts':
      return checkFacts(context, request);
    case 'assessReply':
      return assessReply(context, request);
    case 'quietThreads':
      return quietThreads(client, dependencies.now());
    case 'followUp':
      return draftFollowUp(context, request);
    case 'interviewBrief':
      return briefInterview(context, request);
    case 'shortlistStatus':
      return { ...readShortlistSettings(dependencies.settings), run: await latestRun(context) };
    case 'shortlistStart':
      return startShortlist(context, readShortlistSettings(dependencies.settings), { count: request.count });
    case 'shortlistStep':
      return stepShortlist(context, request.runId);
    case 'shortlistStop':
      return stopShortlist(context, request.runId);
    case 'agentResearch':
      return startResearchRun(
        {
          ...context,
          agentAi: settings.apiKey && dependencies.createAgentAi ? dependencies.createAgentAi(settings.apiKey) : undefined,
          maxConcurrent: readMaxConcurrent(dependencies.settings),
          log: dependencies.log,
        },
        request,
      );
    case 'agentRunList':
      return listAgentRuns(client);
    case 'agentRunGet':
      return readAgentRun(client, request.runId);
    case 'agentCancel':
      return cancelRun(client, request.runId, dependencies.now());
    case 'agentStopAllStatus':
      return readStopAll(client);
    case 'agentStopAllSet':
      return setStopAll(client, request.stopped, dependencies.now());
    default:
      throw new Error('Knitting does not know that request.');
  }
};

// As for discovery: an API key has no signed-in person behind it, and is refused, so no key
// can spend AI credit or change drafts with the app's permissions.
export const handleAiRequest = async (
  event: { userWorkspaceId: string | null; body: unknown },
  dependencies: AiDependencies,
): Promise<AiRouteResponse<unknown>> => {
  if (!event.userWorkspaceId) {
    return { ok: false, error: 'This can only be used by a signed-in person, not with an API key.' };
  }

  try {
    return { ok: true, data: await handle(event.body as AiRouteRequest, dependencies) };
  } catch (error) {
    const key = dependencies.settings.KNITTING_CLAUDE_API_KEY?.trim();
    const message = error instanceof Error ? error.message : 'Something went wrong.';

    return { ok: false, error: redactKeys(message, key).slice(0, 400) };
  }
};
