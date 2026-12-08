// The server side of api.ts.
import { type AiRouteRequest, type AiRouteResponse, type AiStatus, type CompanyContext } from 'src/ai/api';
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
  now: () => Date;
  settings: Record<string, string | undefined>;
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
