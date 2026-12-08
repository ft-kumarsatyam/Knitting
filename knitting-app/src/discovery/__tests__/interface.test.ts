// The path a front component takes: api.ts, then the route's handler, then the CRM.
import { describe, expect, it } from 'vitest';

import { OBJECT_IDS } from 'src/constants/universal-identifiers';
import { createDiscoveryApi, IMPORT_CHUNK_SIZE, type RestPoster } from 'src/discovery/api';
import discoveryRoute from 'src/discovery/discovery-route.logic-function';
import { handleDiscoveryRequest } from 'src/discovery/handle-request';
import applicationRole from 'src/roles/function.role';
import discoveryRun from 'src/objects/discovery-run.object';
import discoverySource from 'src/objects/discovery-source.object';
import jobOpening from 'src/objects/job-opening.object';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';
import { fakeWeb, sample } from 'src/discovery/__tests__/helpers';

const setUp = (userWorkspaceId: string | null = 'user-1') => {
  const crm = fakeCrm();
  const web = fakeWeb({
    'https://api.lever.co/v0/postings/exampleco?mode=json': sample('lever-postings.handwritten.json'),
    'https://boards-api.greenhouse.io/v1/boards/exampleco/jobs?content=true': sample('greenhouse-jobs.handwritten.json'),
    'https://boards-api.greenhouse.io/v1/boards/exampleco/jobs/4100001?pay_transparency=true': sample(
      'greenhouse-job-pay.handwritten.json',
    ),
  });
  const sent: unknown[] = [];
  const rest: RestPoster = {
    post: async (path: string, body?: unknown) => {
      expect(path).toBe('/s/knitting/discovery');
      sent.push(body);

      return handleDiscoveryRequest(
        { userWorkspaceId, body: JSON.parse(JSON.stringify(body)) },
        { client: crm.client, fetcher: web.fetcher, now: web.now, settings: {} },
      ) as any;
    },
  };

  return { ...crm, web, sent, api: createDiscoveryApi(rest) };
};

describe('discovery interface', () => {
  it('does manual add: preview, then import', async () => {
    const { api, tables } = setUp();
    const preview = await api.previewManual({ link: 'https://acme.example', company: { name: 'Acme' } });

    expect(tables.companies).toEqual([]);
    expect(preview.summary.new).toBe(1);

    await api.importRows(preview.rows.map((row) => row.candidate));

    expect(tables.companies[0].name).toBe('Acme');
    expect(tables.discoveryRuns).toEqual([]);
  });

  it('imports a large CSV in parts as one run', async () => {
    const { api, tables, sent } = setUp();
    const rows = Array.from({ length: IMPORT_CHUNK_SIZE + 5 }, (_unused, at) => `Company ${at}`);
    const preview = await api.previewCsv({ fileName: 'big.csv', text: `Company,Website\n${rows.map((name) => `${name},`).join('\n')}` });
    const result = await api.importRows(
      preview.rows.map((row) => row.candidate),
      { fileName: 'big.csv' },
    );

    expect(sent).toHaveLength(3);
    expect(result.created.companies).toBe(IMPORT_CHUNK_SIZE + 5);
    expect(tables.discoveryRuns).toHaveLength(1);
    expect(tables.discoveryRuns[0]).toMatchObject({ name: 'CSV import: big.csv', foundCount: IMPORT_CHUNK_SIZE + 5 });
  });

  it('runs sources and fetches Greenhouse pay only when importing', async () => {
    const { api, tables, web } = setUp();
    const run = await api.runSources([{ kind: 'GREENHOUSE', handle: 'exampleco', companyName: 'Example Co' }]);

    expect(web.requested).toHaveLength(1);

    await api.importRows(run.preview.rows.map((row) => row.candidate));

    expect(tables.jobOpenings.map((job) => job.salaryRange)).toEqual(['Base salary: USD 50,000 - 75,000', undefined, undefined]);
    expect((await api.listSources()).find((source) => source.kind === 'GREENHOUSE')).toMatchObject({
      status: 'Ready',
      handle: 'exampleco',
    });
  });

  it('says that no address checker is set up', async () => {
    const { api, client } = setUp();

    await client.mutation({ createContactMethod: { __args: { data: { id: 'm1', name: 'a@b.example' } }, id: true } });

    expect((await api.verifyEmail('m1')).errors).toEqual(['No address checker is set up.']);
  });

  it('shows errors in words and refuses an API key', async () => {
    await expect(setUp().api.previewManual({ link: '' })).rejects.toThrow('Paste the web link');

    const { api, calls, web } = setUp(null);

    await expect(api.runSources([{ kind: 'LEVER', handle: 'exampleco', companyName: 'X' }])).rejects.toThrow('not with an API key');
    expect(calls).toEqual([]);
    expect(web.requested).toEqual([]);
  });

  it('is a signed-in route', () => {
    expect(discoveryRoute.config.httpRouteTriggerSettings).toEqual({
      path: '/knitting/discovery',
      httpMethod: 'POST',
      isAuthRequired: true,
    });
  });
});

describe('data model for discovery', () => {
  it('is accepted by the SDK checks', () => {
    for (const definition of [discoveryRoute, discoveryRun, discoverySource, jobOpening, applicationRole]) {
      expect((definition as any).errors ?? []).toEqual([]);
      expect((definition as any).success ?? true).toBe(true);
    }
  });

  it('lets the app create what it discovers and delete nothing', () => {
    const permissions = (applicationRole.config as any).recordsPermissions.objects;

    // Pipeline entries, experience and education stay read-only for the app. Drafts became
    // writable in M3; src/ai/__tests__ covers which of their fields the code writes.
    expect(permissions.filter((entry: any) => !entry.canUpdateAllRecords).map((entry: any) => entry.objectUniversalIdentifier)).toEqual([
      OBJECT_IDS.candidateExperience,
      OBJECT_IDS.candidateEducation,
      OBJECT_IDS.campaignContact,
    ]);
    expect(permissions.some((entry: any) => entry.canSoftDeleteAllRecords || entry.canDestroyAllRecords)).toBe(false);
    expect((applicationRole.config as any).permissionFlags ?? []).toEqual([]);
  });
});
