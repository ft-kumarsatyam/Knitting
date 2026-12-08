import { describe, expect, it } from 'vitest';

import { importCandidates, MAX_CANDIDATES_PER_CALL, previewCandidates } from 'src/discovery/import';
import { type Candidate } from 'src/discovery/types';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';

const candidate = (key: string, parts: Partial<Candidate>): Candidate => ({
  key,
  origin: 'CSV',
  provenance: { sourceUrl: null, retrievedAt: '2026-12-08T04:00:00.000Z', evidence: `row ${key}` },
  ...parts,
});

const asha = { firstName: 'Asha', lastName: 'Rao' };

const saved = {
  companies: [{ id: 'c1', name: 'Acme Pvt Ltd', domainName: { primaryLinkUrl: 'https://www.acme.example' } }],
  people: [
    {
      id: 'p1',
      name: asha,
      companyId: 'c1',
      linkedinLink: { primaryLinkUrl: 'https://in.linkedin.com/in/Asha-Rao/' },
      emails: { primaryEmail: 'asha.old@acme.example' },
    },
  ],
  contactMethods: [{ id: 'm1', name: 'asha@acme.example', personId: 'p1' }],
  jobOpenings: [
    { id: 'j1', name: 'Backend Engineer', companyId: 'c1', location: 'Pune', jobLink: { primaryLinkUrl: 'https://acme.example/jobs/1' } },
  ],
};

const preview = async (...candidates: Candidate[]) => (await previewCandidates(fakeCrm(saved).client, candidates)).rows;

describe('matching against saved records', () => {
  it.each([
    ['the website domain', { name: 'Totally different', website: 'http://acme.example/about' }],
    ['the name without legal endings', { name: 'ACME' }],
  ])('finds a company by %s', async (_how, company) => {
    const [row] = await preview(candidate('1', { company }));

    expect(row).toMatchObject({ match: 'EXISTS', matched: { objectNameSingular: 'company', id: 'c1' }, adds: [] });
  });

  it.each([
    ['a similar name', { name: 'Acme Labs' }],
    ['the same name on another domain', { name: 'Acme', website: 'acme.io' }],
  ])('asks about a company with %s', async (_how, company) => {
    const [row] = await preview(candidate('1', { company }));

    expect(row).toMatchObject({ match: 'POSSIBLE_DUPLICATE', selectedByDefault: false, adds: ['company'] });
    expect(row.notes).toContain('Possible duplicate of Acme Pvt Ltd.');
  });

  it.each([
    ['profile link', { person: { firstName: 'A.', lastName: 'R', profileUrl: 'https://www.linkedin.com/in/asha-rao?trk=x' } }],
    ['saved contact method', { person: { firstName: 'A', lastName: 'R' }, email: { address: 'ASHA@acme.example', source: 'OTHER' as const } }],
    ['email on the person record', { person: { firstName: 'A', lastName: 'R' }, email: { address: 'asha.old@acme.example', source: 'OTHER' as const } }],
    ['name and company', { person: asha, company: { name: 'Acme' } }],
  ])('finds a person by %s', async (_how, parts) => {
    const [row] = await preview(candidate('1', parts));

    expect(row).toMatchObject({ match: 'EXISTS', matched: { objectNameSingular: 'person', id: 'p1' } });
  });

  it('asks about a namesake at another company', async () => {
    const [row] = await preview(candidate('1', { person: asha, company: { name: 'Globex' } }));

    expect(row).toMatchObject({ match: 'POSSIBLE_DUPLICATE', selectedByDefault: false });
  });

  it('asks before adding a namesake who comes along with a new job', async () => {
    const [row] = await preview(
      candidate('1', {
        company: { name: 'Globex' },
        person: asha,
        job: { title: 'SRE', remotePolicy: 'UNKNOWN', employmentType: 'UNKNOWN' },
      }),
    );

    expect(row).toMatchObject({ match: 'POSSIBLE_DUPLICATE', selectedByDefault: false });
    expect(row.notes).toContain('The person may be Asha Rao.');
  });

  it('offers a new address for a saved person without touching what is saved', async () => {
    const { client, tables } = fakeCrm(saved);
    const rows = [candidate('1', { person: asha, company: { name: 'Acme' }, email: { address: 'a.rao@acme.example', source: 'USER_IMPORT' } })];

    expect((await previewCandidates(client, rows)).rows[0]).toMatchObject({
      match: 'EXISTS',
      adds: ['email'],
      selectedByDefault: true,
    });

    await importCandidates(client, rows);

    expect(tables.people).toHaveLength(1);
    expect(tables.contactMethods.map((record) => record.name)).toEqual(['asha@acme.example', 'a.rao@acme.example']);
    expect(tables.contactMethods[1].personId).toBe('p1');
  });

  it('never changes a saved address, whatever a file says about it', async () => {
    const seed = { ...saved, contactMethods: [{ id: 'm1', name: 'asha@acme.example', personId: 'p1', source: 'PATTERN_GUESS', verificationState: 'RISKY' }] };
    const { client, tables } = fakeCrm(seed);

    await importCandidates(client, [
      candidate('1', { person: asha, company: { name: 'Acme' }, email: { address: 'asha@acme.example', source: 'USER_IMPORT' } }),
    ]);

    expect(tables.contactMethods).toEqual(seed.contactMethods);
  });

  it('finds a job by link, and asks about the same title with another link', async () => {
    const job = { title: 'Backend Engineer', location: 'Pune', remotePolicy: 'UNKNOWN' as const, employmentType: 'UNKNOWN' as const };
    const rows = await preview(
      candidate('1', { company: { name: 'Acme' }, job: { ...job, url: 'https://www.acme.example/jobs/1/?utm_source=x' } }),
      candidate('2', { company: { name: 'Acme' }, job: { ...job, url: 'https://acme.example/jobs/2' } }),
    );

    expect(rows[0]).toMatchObject({ match: 'EXISTS', matched: { id: 'j1' } });
    expect(rows[1]).toMatchObject({ match: 'POSSIBLE_DUPLICATE', selectedByDefault: false });
  });

  it('does not bring back a deleted record', async () => {
    const seed = {
      companies: [{ id: 'c1', name: 'Acme', deletedAt: '2026-12-01T00:00:00Z' }],
      people: [{ id: 'p1', name: asha, linkedinLink: { primaryLinkUrl: 'https://linkedin.com/in/asha-rao' }, deletedAt: '2026-12-01T00:00:00Z' }],
    };
    const { client, tables } = fakeCrm(seed);
    const result = await importCandidates(client, [
      candidate('1', { company: { name: 'Acme' } }),
      candidate('2', { person: { ...asha, profileUrl: 'https://linkedin.com/in/asha-rao' }, email: { address: 'asha@acme.example', source: 'OTHER' } }),
    ]);

    expect(result.skipped.map(({ reason }) => reason).every((reason) => reason.includes('was deleted'))).toBe(true);
    expect([tables.companies.length, tables.people.length, tables.contactMethods.length]).toEqual([1, 1, 0]);
  });
});

describe('import preview', () => {
  it('counts rows and treats repeats inside one batch as one record', async () => {
    const { client, tables } = fakeCrm();
    const row = { company: { name: 'Globex' }, person: { firstName: 'Dev', lastName: 'Shah' } };
    const rows = [candidate('1', row), candidate('2', row), candidate('3', {})];
    const result = await previewCandidates(client, rows);

    expect(result.summary).toEqual({ found: 3, new: 1, existing: 1, possible: 0, notImportable: 1 });
    expect(result.rows[1].notes).toContain('Same as an earlier row.');
    // A preview writes nothing.
    expect(tables.companies).toEqual([]);

    await importCandidates(client, rows);

    expect([tables.companies.length, tables.people.length]).toEqual([1, 1]);
  });

  it('adds a possible duplicate only when the owner chose it, and only once', async () => {
    const { client, tables } = fakeCrm(saved);
    const chosen = [candidate('1', { person: asha, company: { name: 'Globex' } })];

    await importCandidates(client, chosen);
    await importCandidates(client, chosen);

    expect(tables.people).toHaveLength(2);
    expect(tables.companies).toHaveLength(2);
  });

  it('reads every page of saved records', async () => {
    const companies = Array.from({ length: 450 }, (_unused, at) => ({ id: `c${at}`, name: `Company ${at}` }));
    const [row] = await previewCandidates(fakeCrm({ companies }).client, [candidate('1', { company: { name: 'Company 449' } })]).then(
      ({ rows }) => rows,
    );

    expect(row.match).toBe('EXISTS');
  });

  it('saves the other rows when the CRM refuses one, and does not save what hangs off it', async () => {
    const { client, tables, refuse } = fakeCrm();

    refuse.add('Bad');

    const result = await importCandidates(client, [
      candidate('1', { company: { name: 'Bad' }, person: { firstName: 'Nobody', lastName: 'X' } }),
      candidate('2', { company: { name: 'Good' } }),
    ]);

    expect(tables.companies.map((record) => record.name)).toEqual(['Good']);
    expect(tables.people).toEqual([]);
    expect(result.failed.map(({ key }) => key)).toEqual(['1', '1']);
    expect(result.created.companies).toBe(1);
  });

  it('refuses a row with no evidence and an oversized call', async () => {
    const bare = { key: '1', origin: 'CSV', company: { name: 'Acme' } } as Candidate;

    expect((await previewCandidates(fakeCrm().client, [bare])).rows[0].match).toBe('NOT_IMPORTABLE');
    await expect(
      importCandidates(fakeCrm().client, Array.from({ length: MAX_CANDIDATES_PER_CALL + 1 }, () => bare)),
    ).rejects.toThrow('at most');
  });
});
