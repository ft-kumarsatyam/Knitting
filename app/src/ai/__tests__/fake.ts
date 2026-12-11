// Stand-ins for the CRM and for Claude. Neither is the real service: the CRM stand-in enforces
// no permissions, and the Claude stand-in returns whatever a test scripts.
import { type AiClient, type AiRequest, type AiResponse } from 'src/ai/client';
import { type AiDependencies } from 'src/ai/handle-request';
import { AI_VARIABLES } from 'src/ai/settings';
import { type CrmClient } from 'src/discovery/crm';

const OBJECTS: Record<string, string> = {
  company: 'companies',
  person: 'people',
  contactMethod: 'contactMethods',
  jobOpening: 'jobOpenings',
  outreachMessage: 'outreachMessages',
  campaignContact: 'campaignContacts',
  companyResearch: 'companyResearches',
  aiUsage: 'aiUsages',
  agentRun: 'agentRuns',
  agentControl: 'agentControls',
  agentStep: 'agentSteps',
  agentProposal: 'agentProposals',
  shortlistRun: 'shortlistRuns',
  candidateProfile: 'candidateProfiles',
  candidateSkill: 'candidateSkills',
  candidateProject: 'candidateProjects',
  candidateExperience: 'candidateExperiences',
  candidateEducation: 'candidateEducations',
};

const matches = (record: any, filter: any): boolean =>
  Object.entries(filter ?? {}).every(([field, condition]: [string, any]) => {
    if (field === 'or') return condition.some((entry: any) => matches(record, entry));
    if (field === 'and') return condition.every((entry: any) => matches(record, entry));
    if ('eq' in condition) return record[field] === condition.eq;
    if ('ilike' in condition) {
      const wanted = String(condition.ilike).replace(/^%|%$/g, '').replace(/\\([%_\\])/g, '$1').toLowerCase();

      return String(record[field] ?? '').toLowerCase().includes(wanted);
    }
    if ('in' in condition) return condition.in.includes(record[field]);
    if ('gte' in condition) return String(record[field] ?? '') >= condition.gte;
    if (condition.is === 'NULL') return record[field] === undefined || record[field] === null;
    if (condition.is === 'NOT_NULL') return record[field] !== undefined && record[field] !== null;

    throw new Error(`fake CRM does not know this filter on ${field}`);
  });

export const fakeCrm = (seed: Record<string, any[]> = {}) => {
  const tables: Record<string, any[]> = Object.fromEntries(
    Object.values(OBJECTS).map((plural) => [plural, structuredClone(seed[plural] ?? [])]),
  );
  const reads: string[] = [];
  const writes: { name: string; id?: string; data: any }[] = [];
  let nextId = 0;

  const client: CrmClient = {
    query: async (selection) => {
      const [[plural, request]] = Object.entries<any>(selection);

      if (!tables[plural]) throw new Error(`fake CRM has no ${plural}`);
      reads.push(plural);

      const { filter, first = 60, after } = request.__args ?? {};
      const withDeleted = JSON.stringify(filter ?? {}).includes('"deletedAt"');
      const found = tables[plural].filter((record) => (withDeleted || !record.deletedAt) && matches(record, filter));
      // As the real CRM does: a cursor says where the next page starts, so a long list is read to the end.
      const start = after ? Number(after) : 0;
      const end = start + first;

      return {
        [plural]: {
          pageInfo: { hasNextPage: end < found.length, endCursor: String(end) },
          edges: found.slice(start, end).map((record) => ({ node: structuredClone(record) })),
        },
      };
    },
    mutation: async (selection) => {
      const [[name, request]] = Object.entries<any>(selection);
      const { id, data } = request.__args;
      const found = /^(create|update)([A-Z]\w*)$/.exec(name)!;
      const singular = found[2][0].toLowerCase() + found[2].slice(1);
      const table = tables[OBJECTS[singular]];

      writes.push({ name, id, data: structuredClone(data) });

      if (found[1] === 'create') {
        const record = {
          id: `${singular}-${++nextId}`,
          // The server's own default for a new draft.
          ...(singular === 'outreachMessage' ? { senderStatus: 'DRAFT' } : {}),
          ...structuredClone(data),
        };

        // As in the real CRM, an id can be used once.
        if (table.some((other) => other.id === record.id)) throw new Error('duplicate id');
        table.push(record);

        return { [name]: { id: record.id } };
      }

      Object.assign(table.find((record) => record.id === id)!, structuredClone(data));

      return { [name]: { id } };
    },
  };

  return { client, tables, reads, writes };
};

export const NOW = new Date('2026-12-08T06:00:00.000Z');

export const usage = (model = 'claude-opus-5-5') => ({
  model,
  inputTokens: 3000,
  outputTokens: 800,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});

export const answer = (data: unknown, more: Partial<AiResponse> = {}): AiResponse => ({
  stopReason: 'end_turn',
  text: typeof data === 'string' ? data : JSON.stringify(data),
  model: 'claude-opus-5-5',
  attempts: [usage()],
  ...more,
});

export const fakeAi = (...answers: (AiResponse | Error | ((request: AiRequest) => AiResponse))[]) => {
  const requests: AiRequest[] = [];
  const ai: AiClient = {
    complete: async (request) => {
      requests.push(request);

      const next = answers[Math.min(requests.length, answers.length) - 1];

      if (!next) throw new Error('the test scripted no answer');
      if (next instanceof Error) throw next;

      return typeof next === 'function' ? next(request) : next;
    },
  };

  return { ai, requests, sent: () => JSON.parse(requests.at(-1)!.user) };
};

export const draftAnswer = (more: Record<string, unknown> = {}) => ({
  subject: 'Backend role at Northwind Labs',
  body: 'Hi Asha,\n\nI saw your Backend Engineer posting. I work with TypeScript.\n\nCould we talk for 15 minutes?\n\nThank you',
  fact_ids_used: ['F1'],
  evidence_ids_used: ['E2'],
  ...more,
});

const score = (points: number, evidence_ids: string[], fact_ids: string[] = []) => ({
  points,
  reason: 'because',
  evidence_ids,
  fact_ids,
});

export const researchAnswer = (more: Record<string, unknown> = {}) => ({
  summary: 'Northwind Labs makes developer tools.',
  hiring_signals: [{ text: 'A backend role is open', evidence_ids: ['E2'] }],
  technology_signals: [{ text: 'TypeScript', evidence_ids: ['E2'] }],
  scores: {
    role: score(24, ['E2']),
    skills: score(18, ['E2'], ['F1']),
    company: score(14, ['E1']),
    hiring: score(12, ['E2']),
    contact: score(8, ['E3']),
  },
  recommendation: 'apply',
  recommendation_reason: 'The open role fits.',
  unknowns: ['Funding is not stated'],
  suspicious_evidence_ids: [],
  ...more,
});

// Names and addresses are made up.
export const seed = (changes: Record<string, any[]> = {}) => ({
  candidateProfiles: [{ id: 'profile-1', name: 'Dev Example', headline: 'Backend developer', approvedForOutreach: false }],
  candidateSkills: [
    { id: 'ts', name: 'TypeScript', level: 'PROFICIENT', approvedForOutreach: true, showOnProfile: true },
    { id: 'redis', name: 'Redis', level: 'LEARNING', isLearning: true, approvedForOutreach: true, showOnProfile: true },
    { id: 'k8s', name: 'Kubernetes', level: 'ADVANCED', approvedForOutreach: false, showOnProfile: true },
    { id: 'hidden', name: 'GraphQL', level: 'FAMILIAR', approvedForOutreach: true, showOnProfile: false },
  ],
  candidateProjects: [
    {
      id: 'project-1',
      name: 'Incident helper',
      description: 'A tool for incident notes',
      projectLink: { primaryLinkUrl: 'https://github.com/example-dev/incident-helper' },
      approvedForOutreach: true,
    },
    { id: 'project-2', name: 'Secret prototype', approvedForOutreach: false },
  ],
  companies: [
    {
      id: 'company-1',
      name: 'Northwind Labs',
      domainName: { primaryLinkUrl: 'https://northwind.example' },
      evidenceSnippet: 'Developer tools for support teams.',
      sourceLink: { primaryLinkUrl: 'https://northwind.example/about' },
      retrievedAt: '2026-12-01T10:00:00.000Z',
    },
  ],
  jobOpenings: [
    {
      id: 'job-1',
      companyId: 'company-1',
      name: 'Backend Engineer',
      description: 'You will build APIs in TypeScript and Redis.',
      listingState: 'ACTIVE',
      jobLink: { primaryLinkUrl: 'https://northwind.example/jobs/1' },
    },
  ],
  people: [
    {
      id: 'person-1',
      companyId: 'company-1',
      name: { firstName: 'Asha', lastName: 'Rao' },
      jobTitle: 'Engineering Manager',
      contactStatus: 'NEW',
    },
  ],
  contactMethods: [
    {
      id: 'method-1',
      personId: 'person-1',
      name: 'asha@northwind.example',
      methodType: 'EMAIL',
      verificationState: 'VALID',
      source: 'PUBLIC_PAGE',
    },
  ],
  ...changes,
});

export const KEY = 'test-key-not-real';

export const setUp = (
  options: { changes?: Record<string, any[]>; ai?: ReturnType<typeof fakeAi>; settings?: Record<string, string> } = {},
) => {
  const crm = fakeCrm(seed(options.changes));
  const claude = options.ai ?? fakeAi(answer(draftAnswer()));
  // Structured log lines of agent runs, kept instead of printed.
  const logs: Record<string, unknown>[] = [];
  const dependencies: AiDependencies = {
    client: crm.client,
    log: (line) => logs.push(line),
    createAi: () => claude.ai,
    now: () => NOW,
    settings: options.settings ?? { [AI_VARIABLES.apiKey]: KEY },
  };

  return { ...crm, claude, dependencies, logs };
};
