import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';
import { describe, expect, it } from 'vitest';

import { fetchEditorDraft, fetchResearch } from 'src/components/ai-screens';
import { fetchAnalytics } from 'src/components/analytics-model';
import { fetchRuns } from 'src/components/discover-model';
import { fetchFactCheckDraft } from 'src/components/fact-check-view';
import { fetchBriefing } from 'src/components/interview-model';
import { fetchJobFit } from 'src/components/job-fit-model';
import { fetchDraftOutcome, fetchEntryOutcome } from 'src/components/outcome-model';
import { fetchOverviewExtras } from 'src/components/overview-extras';
import { fetchDraft } from 'src/components/review-and-send';
import { OBJECT_IDS } from 'src/constants/universal-identifiers';
import applicationRole from 'src/roles/function.role';
import { fetchOverview } from 'src/utils/fetch-overview';

// What each front component asks the CRM for. Panels run with the application role.
// Discover's other calls go through the discovery route, which runs with the same role.
const READS: Record<string, (client: any) => Promise<unknown>> = {
  'analytics.front-component.tsx': (client) => fetchAnalytics(client, 'THIS_MONTH', new Date()),
  'draft-outcome.front-component.tsx': (client) => fetchDraftOutcome(client, 'draft-id'),
  'pipeline-outcome.front-component.tsx': (client) => fetchEntryOutcome(client, 'entry-id'),
  // These two also call the AI route; src/ai/__tests__/interface.test.ts checks what it reads and writes.
  'company-research.front-component.tsx': (client) => fetchResearch(client, 'company-id'),
  'draft-editor.front-component.tsx': (client) => fetchEditorDraft(client, 'draft-id'),
  'fact-check.front-component.tsx': (client) => fetchFactCheckDraft(client, 'draft-id'),
  'reply-helper.front-component.tsx': (client) => fetchFactCheckDraft(client, 'draft-id'),
  'interview-prep.front-component.tsx': (client) => fetchBriefing(client, 'company-id'),
  'follow-ups.front-component.tsx': async () => undefined,
  // Reads everything through the AI route; src/ai/__tests__/shortlist.test.ts checks what it writes.
  'shortlist.front-component.tsx': async () => undefined,
  // Read everything through the AI route; src/ai/__tests__/agent-run-list.test.ts checks what it reads.
  'agent-runs.front-component.tsx': async () => undefined,
  'agent-start.front-component.tsx': async () => undefined,
  'job-fit.front-component.tsx': (client) => fetchJobFit(client, 'job-id'),
  // Reads everything through the discovery route; src/discovery/__tests__/source-rules.test.ts checks it.
  'sources.front-component.tsx': async () => undefined,
  'discover.front-component.tsx': (client) => fetchRuns(client),
  'overview.front-component.tsx': (client) => Promise.all([fetchOverview(client), fetchOverviewExtras(client, new Date())]),
  'review-and-send.front-component.tsx': (client) => fetchDraft(client, 'draft-id'),
};

const ROUTE_ONLY = [
  'agent-runs.front-component.tsx',
  'agent-start.front-component.tsx',
  'shortlist.front-component.tsx',
  'follow-ups.front-component.tsx',
  'sources.front-component.tsx',
];
// Components that read no records at all (only app settings).
const NO_READS = ['approvals-header.front-component.tsx'];

const OBJECT_BY_QUERY_NAME: Record<string, string> = {
  aiUsages: OBJECT_IDS.aiUsage,
  campaignContact: OBJECT_IDS.campaignContact,
  campaignContacts: OBJECT_IDS.campaignContact,
  candidateEducations: OBJECT_IDS.candidateEducation,
  candidateExperiences: OBJECT_IDS.candidateExperience,
  candidateProfiles: OBJECT_IDS.candidateProfile,
  candidateProjects: OBJECT_IDS.candidateProject,
  candidateSkills: OBJECT_IDS.candidateSkill,
  companies: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  companyResearches: OBJECT_IDS.companyResearch,
  contactMethod: OBJECT_IDS.contactMethod,
  contactMethods: OBJECT_IDS.contactMethod,
  discoveryRuns: OBJECT_IDS.discoveryRun,
  discoverySources: OBJECT_IDS.discoverySource,
  jobOpenings: OBJECT_IDS.jobOpening,
  outreachMessage: OBJECT_IDS.outreachMessage,
  outreachMessages: OBJECT_IDS.outreachMessage,
  people: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
};

const recordQueries = async (read: (client: any) => Promise<unknown>) => {
  const queries: [name: string, selection: any][] = [];

  await read({
    query: async (request: any) => {
      const [name] = Object.keys(request);

      queries.push([name, request[name]]);

      // A non-empty total makes the overview ask for every stage as well.
      // A draft with a contact method makes the editor ask for that as well.
      return { [name]: { totalCount: 1, contactMethodId: 'method-id' } };
    },
  });

  return queries;
};

const readable = new Set(
  (applicationRole.config as any).recordsPermissions.objects
    .filter((entry: any) => entry.canReadAllRecords)
    .map((entry: any) => entry.objectUniversalIdentifier),
);

describe('front component permissions', () => {
  it('covers every front component', () => {
    const files = readdirSync(fileURLToPath(new URL('../front-components', import.meta.url)));

    expect([...Object.keys(READS), ...NO_READS].sort()).toEqual(files.sort());
  });

  it.each(Object.entries(READS))('lets %s read what it asks for', async (_file, read) => {
    const queries = await recordQueries(read);

    // A screen that only calls the AI route asks the CRM for nothing itself.
    expect(queries.length > 0).toBe(!ROUTE_ONLY.includes(_file));

    for (const [name, selection] of queries) {
      expect(OBJECT_BY_QUERY_NAME[name], `add ${name} to OBJECT_BY_QUERY_NAME`).toBeDefined();
      expect(readable.has(OBJECT_BY_QUERY_NAME[name]), `the application role cannot read ${name}`).toBe(true);

      // A nested selection can reach another object, which this test would not check.
      // A list query's record fields sit in edges.node; pageInfo holds no records.
      const fields = selection.edges ? { ...selection.edges.node, totalCount: selection.totalCount } : selection;
      const nested = Object.entries(fields).filter(
        ([key, value]) => key !== '__args' && key !== 'pageInfo' && value !== true,
      );

      expect(Object.keys(selection.edges ?? {}).filter((key) => key !== 'node')).toEqual([]);

      expect(nested, `${name} selects a relation: check its permission here`).toEqual([]);
    }
  });
});
