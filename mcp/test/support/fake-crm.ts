// A stand-in for the CRM's GraphQL endpoint, at the fetch level, so the real gateway (allow-list,
// redaction, error handling) runs in every test. It is not the real server: it proves nothing about
// what the CRM enforces. That is the job of the live check (npm run check:role).
import { type Config } from '../../src/config.ts';
import { createCrm } from '../../src/crm.ts';
import { createKnittingServer } from '../../src/server.ts';

export const KEY = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhZ2VudC1rZXktZm9yLXRlc3RzIn0.c2VjcmV0LXNpZ25hdHVyZS12YWx1ZQ';
export const NOW = new Date('2026-12-10T06:00:00.000Z');

export type Tables = Record<string, Record<string, any>[]>;
export type Request = { query: string; variables: any; authorization: string | null };
export type Write = { name: string; data: any; id?: string };

const likeToRegExp = (pattern: string) => {
  let source = '';

  for (let at = 0; at < pattern.length; at++) {
    const character = pattern[at]!;

    if (character === '\\' && at + 1 < pattern.length) source += pattern[++at]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (character === '%') source += '.*';
    else if (character === '_') source += '.';
    else source += character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  return new RegExp(`^${source}$`, 'is');
};

const matches = (record: any, filter: any): boolean =>
  Object.entries(filter ?? {}).every(([key, condition]: [string, any]) => {
    if (key === 'and') return condition.every((inner: any) => matches(record, inner));
    if (key === 'or') return condition.some((inner: any) => matches(record, inner));

    const value = record?.[key];

    if ('eq' in condition) return value === condition.eq;
    if ('in' in condition) return condition.in.includes(value);
    if ('ilike' in condition) return typeof value === 'string' && likeToRegExp(condition.ilike).test(value);
    if ('gte' in condition) return typeof value === 'string' && value >= condition.gte;
    if ('is' in condition) return condition.is === 'NULL' ? value == null : value != null;

    return matches(value ?? {}, condition);
  });

export type FakeOptions = {
  // Lists the key may not read. By default it may not read pipeline entries, contact methods or the
  // "Stop all agents" record.
  forbidden?: string[];
  // Fields the key may not select anywhere in a read (the sender's copy fields and the owner's own
  // reasons on a proposal, by default). A query that names one is answered as forbidden.
  forbiddenFields?: string[];
  // Every request fails with this error message (to test redaction of echoed text).
  errorMessage?: string;
  // Mutations of these names fail.
  failWrites?: string[];
  down?: boolean;
};

export const fakeCrm = (tables: Tables = {}, options: FakeOptions = {}) => {
  const requests: Request[] = [];
  const writes: Write[] = [];
  const forbidden = options.forbidden ?? ['campaignContacts', 'contactMethods', 'agentControls'];
  const forbiddenFields = options.forbiddenFields ?? ['senderStatus', 'sentAt', 'gmailMessageId', 'gmailThreadId', 'ownerReasons'];
  let nextId = 1;

  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  const fetch = (async (_url: string | URL | globalThis.Request, init?: RequestInit) => {
    const { query, variables } = JSON.parse(String(init?.body));
    const authorization = new Headers(init?.headers).get('authorization');

    requests.push({ query, variables, authorization });

    if (options.down) throw new Error('connect ECONNREFUSED');
    if (options.errorMessage) return reply({ errors: [{ message: options.errorMessage, extensions: { code: 'INTERNAL' } }] });

    const name = /\{\s*(\w+)\s*\(/.exec(query)?.[1] ?? '';

    if (/^\s*mutation\b/.test(query)) {
      if (options.failWrites?.includes(name)) return reply({ errors: [{ message: 'write failed', extensions: { code: 'INTERNAL' } }] });

      const id = name.startsWith('create') ? `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}` : variables.id;

      writes.push({ name, data: variables.data, ...(variables.id ? { id: variables.id } : {}) });

      return reply({ data: { [name]: { id } } });
    }

    if (forbidden.includes(name) || forbiddenFields.some((field) => new RegExp(`\\b${field}\\b`).test(query))) {
      return reply({ errors: [{ message: 'Permission denied for this object', extensions: { code: 'FORBIDDEN' } }] });
    }

    const first = Number(/first:\s*(\d+)/.exec(query)?.[1] ?? 100);
    const rows = (tables[name] ?? []).filter((row) => matches(row, variables?.filter));

    return reply({
      data: { [name]: { edges: rows.slice(0, first).map((node) => ({ node })), pageInfo: { hasNextPage: false, endCursor: null } } },
    });
  }) as typeof globalThis.fetch;

  const inits: RequestInit[] = [];
  const recording = ((url: string | URL | globalThis.Request, init?: RequestInit) => {
    inits.push(init ?? {});

    return fetch(url, init);
  }) as typeof globalThis.fetch;

  return { fetch: recording, requests, writes, inits, crm: createCrm({ baseUrl: 'http://localhost:2020', apiKey: KEY, fetch: recording }) };
};

export const testConfig = (overrides: Partial<Config> = {}): Config => ({
  crmUrl: 'http://localhost:2020',
  apiKey: KEY,
  maxSteps: 100,
  softAlertUsd: 70,
  hardStopUsd: 90,
  ...overrides,
});

export const COMPANY_ID = '11111111-1111-4111-8111-111111111111';
export const PERSON_ID = '22222222-2222-4222-8222-222222222222';
export const JOB_ID = '33333333-3333-4333-8333-333333333333';
export const DRAFT_ID = '44444444-4444-4444-8444-444444444444';
export const SKILL_ID = '55555555-5555-4555-8555-555555555555';

export const sampleTables = (): Tables => ({
  companies: [
    {
      id: COMPANY_ID,
      name: 'Acme Robotics',
      domainName: { primaryLinkUrl: 'https://acme.example' },
      companyType: ['STARTUP'],
      sizeBand: 'SMALL',
      careersLink: { primaryLinkUrl: 'https://acme.example/careers' },
      hiringSignals: 'Hiring backend engineers.',
    },
  ],
  people: [{ id: PERSON_ID, name: { firstName: 'Asha', lastName: 'Rao' }, jobTitle: 'CTO', companyId: COMPANY_ID }],
  jobOpenings: [
    { id: JOB_ID, name: 'Backend Engineer', companyId: COMPANY_ID, listingState: 'ACTIVE', description: 'Build APIs.' },
    { id: '33333333-3333-4333-8333-000000000002', name: 'Old role', companyId: COMPANY_ID, listingState: 'CLOSED' },
  ],
  companyResearches: [],
  candidateProfiles: [],
  candidateSkills: [
    { id: SKILL_ID, name: 'TypeScript', level: 'ADVANCED', yearsUsed: 4, approvedForOutreach: true, showOnProfile: true },
    { id: '55555555-5555-4555-8555-000000000002', name: 'Rust', level: 'FAMILIAR', approvedForOutreach: false },
  ],
  candidateProjects: [],
  candidateExperiences: [],
  candidateEducations: [],
  aiUsages: [{ id: 'usage-1', estimatedCostUsd: 12.5, state: 'DONE', startedAt: '2026-12-02T00:00:00.000Z' }],
  outreachMessages: [
    { id: DRAFT_ID, subject: 'Backend role at Acme', body: 'Hello Asha. I have used TypeScript for 4 years. Could we talk?' },
  ],
});

export const makeServer = (tables: Tables = sampleTables(), options: FakeOptions = {}, config: Partial<Config> = {}) => {
  const fake = fakeCrm(tables, options);
  const logs: string[] = [];
  const server = createKnittingServer({
    crm: fake.crm,
    config: testConfig(config),
    now: () => NOW,
    nonce: () => 'fixednonce',
    log: (message) => logs.push(message),
  });

  return { ...fake, server, logs };
};

export const textOf = (result: { content: { text: string }[] }) => result.content.map((entry) => entry.text).join('\n');

// The JSON between the DATA markers of a successful result.
export const dataOf = (result: { content: { text: string }[] }) => {
  const text = textOf(result);
  const start = text.indexOf('>>>\n');
  const end = text.lastIndexOf('\n<<<END DATA');

  return JSON.parse(text.slice(start + 4, end));
};
