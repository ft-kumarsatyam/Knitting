import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';
import { describe, expect, it } from 'vitest';

import { fetchDraft } from 'src/components/review-and-send';
import { OBJECT_IDS } from 'src/constants/universal-identifiers';
import applicationRole from 'src/roles/function.role';
import { fetchOverview } from 'src/utils/fetch-overview';

// What each front component asks the CRM for. Panels run with the application role.
const READS: Record<string, (client: any) => Promise<unknown>> = {
  'overview.front-component.tsx': fetchOverview,
  'review-and-send.front-component.tsx': (client) => fetchDraft(client, 'draft-id'),
};

const OBJECT_BY_QUERY_NAME: Record<string, string> = {
  campaignContacts: OBJECT_IDS.campaignContact,
  candidateSkills: OBJECT_IDS.candidateSkill,
  companies: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  contactMethods: OBJECT_IDS.contactMethod,
  jobOpenings: OBJECT_IDS.jobOpening,
  outreachMessage: OBJECT_IDS.outreachMessage,
};

const recordQueries = async (read: (client: any) => Promise<unknown>) => {
  const queries: [name: string, selection: any][] = [];

  await read({
    query: async (request: any) => {
      const [name] = Object.keys(request);

      queries.push([name, request[name]]);

      // A non-empty total makes the overview ask for every stage as well.
      return { [name]: { totalCount: 1 } };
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

    expect(Object.keys(READS).sort()).toEqual(files.sort());
  });

  it.each(Object.entries(READS))('lets %s read what it asks for', async (_file, read) => {
    const queries = await recordQueries(read);

    expect(queries.length).toBeGreaterThan(0);

    for (const [name, selection] of queries) {
      expect(OBJECT_BY_QUERY_NAME[name], `add ${name} to OBJECT_BY_QUERY_NAME`).toBeDefined();
      expect(readable.has(OBJECT_BY_QUERY_NAME[name]), `the application role cannot read ${name}`).toBe(true);

      // A nested selection can reach another object, which this test would not check.
      const nested = Object.entries(selection).filter(([key, value]) => key !== '__args' && value !== true);

      expect(nested, `${name} selects a relation: check its permission here`).toEqual([]);
    }
  });
});
