// Needs a throwaway CRM with the current app installed (never the owner's data).
// The CRM is real; job boards are faked with the hand-written samples, so nothing outside is called.
import { CoreApiClient } from 'twenty-client-sdk/core';
import { describe, expect, it } from 'vitest';

import { verifyContactMethod } from 'src/contacts/verification';
import { type CrmClient, listRecords } from 'src/discovery/crm';
import { csvCandidates } from 'src/discovery/csv';
import { importCandidates, previewCandidates, recordImportRun } from 'src/discovery/import';
import { manualCandidate } from 'src/discovery/manual';
import { listSources, runSources } from 'src/discovery/run';
import { fakeWeb, sample } from 'src/discovery/__tests__/helpers';

const real = new CoreApiClient() as unknown as CrmClient;
// A test must never write a review into a CRM, so the rule it runs under is answered here.
const rule = { id: 'test', providerKey: 'GREENHOUSE', reviewStatus: 'APPROVED', reviewedOn: '2026-01-01', isOn: true };
const client: CrmClient = {
  query: async (selection) =>
    'sourceRules' in selection ? { sourceRules: { pageInfo: { hasNextPage: false }, edges: [{ node: rule }] } } : real.query(selection),
  mutation: (selection) => real.mutation(selection),
};
const stamp = Date.now();
const company = `Discovery test ${stamp}`;

describe('discovery on a running server', () => {
  it('adds by hand with a source, and adds nothing the second time', async () => {
    const candidate = manualCandidate(
      {
        link: `https://acme-${stamp}.example/team`,
        company: { name: company, website: `acme-${stamp}.example` },
        person: { firstName: 'Test', lastName: `Person${stamp}`, email: `test.${stamp}@acme-${stamp}.example` },
        job: { title: 'Backend Engineer' },
      },
      new Date(),
    );
    const first = await importCandidates(client, [candidate]);

    expect(first.failed).toEqual([]);
    expect(first.created).toEqual({ companies: 1, people: 1, contactMethods: 1, jobs: 1 });
    expect((await importCandidates(client, [candidate])).created).toEqual({
      companies: 0,
      people: 0,
      contactMethods: 0,
      jobs: 0,
    });

    const [saved] = (await listRecords(client, 'companies', { name: true, evidenceSnippet: true, retrievedAt: true })).filter(
      (record) => record.name === company,
    );

    expect(saved.evidenceSnippet).toContain('Added by hand');
    expect(saved.retrievedAt).toBeTruthy();
  });

  it('imports a CSV twice without duplicates and lists the run', async () => {
    const text = [
      'First Name,Last Name,URL,Email Address,Company,Position,Connected On',
      `Asha,Csv${stamp},https://www.linkedin.com/in/asha-${stamp},,${company},CTO,01 Jan 2026`,
    ].join('\n');
    const rows = csvCandidates({ fileName: 'Connections.csv', text }, new Date());
    const first = await importCandidates(client, rows);

    expect(first.created.people).toBe(1);
    expect((await importCandidates(client, rows)).created.people).toBe(0);
    expect(await recordImportRun(client, { name: `CSV ${stamp}`, now: new Date(), result: first, rows: 1 })).toBeTruthy();
  });

  it('runs a source, imports its jobs once and closes a job that disappears', async () => {
    const board = `board${stamp}`;
    const url = `https://boards-api.greenhouse.io/v1/boards/${board}/jobs?content=true`;
    const jobs = JSON.parse(sample('greenhouse-jobs.handwritten.json'));
    const request = { sources: [{ kind: 'GREENHOUSE' as const, handle: board, companyName: company }] };
    const first = await runSources({ client, fetcher: fakeWeb({ [url]: JSON.stringify(jobs) }).fetcher, now: () => new Date() }, request);

    expect(first.state).toBe('DONE');
    await importCandidates(client, first.preview.rows.map((row) => row.candidate));
    expect((await previewCandidates(client, first.preview.rows.map((row) => row.candidate))).summary.new).toBe(0);

    const later = () => new Date(Date.now() + 3_600_000);
    const second = await runSources(
      { client, fetcher: fakeWeb({ [url]: JSON.stringify({ jobs: jobs.jobs.slice(0, 1) }) }).fetcher, now: later },
      request,
    );

    expect(second).toMatchObject({ refreshed: 1, closed: 2 });
    expect((await listSources(client)).some((source) => source.handle === board)).toBe(true);
  });

  it('records a check without ever making a guessed address Valid', async () => {
    const [contact] = (await listRecords(client, 'contactMethods', { name: true })).filter((record) =>
      record.name?.includes(`test.${stamp}`),
    );

    await client.mutation({ updateContactMethod: { __args: { id: contact.id, data: { source: 'PATTERN_GUESS' } }, id: true } });

    const result = await verifyContactMethod(
      client,
      contact.id,
      [{ name: 'fake', verify: async () => ({ provider: 'fake', state: 'VALID', reason: 'ok', checkedAt: new Date().toISOString() }) }],
      new Date(),
    );

    expect(result.state).toBe('RISKY');
  });

  it('withdraws Valid when the address is changed, through the real trigger', async () => {
    const read = async (id: string) =>
      (
        await client.query({
          contactMethod: {
            __args: { filter: { id: { eq: id } } },
            verificationState: true,
            verificationProvider: true,
            verifiedAt: true,
            verifiedAddress: true,
          },
        })
      ).contactMethod;
    const waitFor = async (id: string, state: string) => {
      for (let attempt = 0; attempt < 60 && (await read(id)).verificationState !== state; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }

      return read(id);
    };
    const created = await client.mutation({
      createContactMethod: {
        __args: {
          data: {
            name: `before.${stamp}@example.com`,
            source: 'PUBLIC_PAGE',
            verificationState: 'VALID',
            verificationProvider: 'me',
            verifiedAt: new Date().toISOString(),
            verifiedAddress: `before.${stamp}@example.com`,
          },
        },
        id: true,
      },
    });
    const id = created.createContactMethod.id;

    expect((await read(id)).verificationState).toBe('VALID');

    await client.mutation({
      updateContactMethod: { __args: { id, data: { name: `after.${stamp}@example.com` } }, id: true },
    });

    const record = await waitFor(id, 'UNVERIFIED');

    expect(record.verificationState).toBe('UNVERIFIED');
    expect(record.verificationProvider || null).toBeNull();
    expect(record.verifiedAt).toBeNull();
    expect(record.verifiedAddress || null).toBeNull();
  });

  it('fills the checked address for a check recorded by hand, through the real trigger', async () => {
    const address = `byhand.${stamp}@example.com`;
    const created = await client.mutation({
      createContactMethod: { __args: { data: { name: address, source: 'PUBLIC_PAGE' } }, id: true },
    });
    const id = created.createContactMethod.id;
    const update = (data: object) => client.mutation({ updateContactMethod: { __args: { id, data }, id: true } });
    const read = async () =>
      (
        await client.query({
          contactMethod: { __args: { filter: { id: { eq: id } } }, verificationState: true, verifiedAddress: true },
        })
      ).contactMethod;

    await update({ verificationProvider: 'me' });
    await update({ verifiedAt: new Date().toISOString() });

    for (let attempt = 0; attempt < 60 && !(await read()).verifiedAddress; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    await update({ verificationState: 'VALID' });

    expect(await read()).toMatchObject({ verificationState: 'VALID', verifiedAddress: address });
  });

  it('closes a run that was cut off', async () => {
    const created = await client.mutation({
      createDiscoveryRun: {
        __args: { data: { name: `Cut off ${stamp}`, state: 'RUNNING', startedAt: '2020-01-01T00:00:00.000Z' } },
        id: true,
      },
    });

    await listSources(client);

    const { discoveryRun } = await client.query({
      discoveryRun: { __args: { filter: { id: { eq: created.createDiscoveryRun.id } } }, state: true },
    });

    expect(discoveryRun.state).toBe('FAILED');
  });
});
