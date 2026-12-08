import { describe, expect, it } from 'vitest';

import { importCandidates, previewCandidates } from 'src/discovery/import';
import { manualCandidate } from 'src/discovery/manual';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';

const NOW = new Date('2026-12-08T04:00:00.000Z');

const lead = manualCandidate(
  {
    link: 'https://acme.example/team',
    note: 'Listed as engineering lead on the team page',
    company: { name: 'Acme', website: 'https://www.acme.example' },
    person: { firstName: 'Asha', lastName: 'Rao', title: 'Head of Engineering', email: 'Asha@Acme.example', emailOrigin: 'published' },
  },
  NOW,
);

describe('manual add', () => {
  it('saves every record with its source link, time and evidence', async () => {
    const { client, tables } = fakeCrm();

    const result = await importCandidates(client, [lead]);

    expect(result.created).toEqual({ companies: 1, people: 1, contactMethods: 1, jobs: 0 });
    expect(result.failed).toEqual([]);

    const [company] = tables.companies;
    const [person] = tables.people;
    const [contact] = tables.contactMethods;
    const source = { primaryLinkUrl: 'https://acme.example/team', primaryLinkLabel: '' };
    const evidence = 'Added by hand: Listed as engineering lead on the team page';

    expect(company).toMatchObject({
      name: 'Acme',
      domainName: { primaryLinkUrl: 'https://acme.example' },
      sourceLink: source,
      retrievedAt: NOW.toISOString(),
      evidenceSnippet: evidence,
    });
    expect(person).toMatchObject({
      companyId: company.id,
      jobTitle: 'Head of Engineering',
      publicSourceLink: source,
      sourceRetrievedAt: NOW.toISOString(),
      evidenceSnippet: evidence,
    });
    expect(contact).toMatchObject({
      name: 'asha@acme.example',
      personId: person.id,
      source: 'PUBLIC_PAGE',
      sourceLink: source,
      discoveredAt: NOW.toISOString(),
      evidenceSnippet: evidence,
      verificationState: 'UNVERIFIED',
    });
  });

  it('adds nothing the second time', async () => {
    const { client, tables } = fakeCrm();

    await importCandidates(client, [lead]);
    const again = await importCandidates(client, [lead]);

    expect(again.created).toEqual({ companies: 0, people: 0, contactMethods: 0, jobs: 0 });
    expect([tables.companies.length, tables.people.length, tables.contactMethods.length]).toEqual([1, 1, 1]);
    expect((await previewCandidates(client, [lead])).rows[0]).toMatchObject({
      match: 'EXISTS',
      adds: [],
      selectedByDefault: false,
    });
  });

  it('saves a job with nothing the owner did not state', async () => {
    const { client, tables } = fakeCrm();

    await importCandidates(client, [
      manualCandidate(
        { link: 'https://acme.example/jobs/1', company: { name: 'Acme' }, job: { title: 'Backend Engineer' } },
        NOW,
      ),
    ]);

    expect(tables.jobOpenings[0]).toMatchObject({
      name: 'Backend Engineer',
      remotePolicy: 'UNKNOWN',
      employmentType: 'UNKNOWN',
      listingState: 'UNKNOWN',
      jobLink: { primaryLinkUrl: 'https://acme.example/jobs/1' },
    });
    expect(tables.jobOpenings[0]).not.toHaveProperty('salaryRange');
    expect(tables.jobOpenings[0]).not.toHaveProperty('postedAt');
  });

  it('stores a pasted LinkedIn profile as the profile and source', async () => {
    const { client, tables } = fakeCrm();

    await importCandidates(client, [
      manualCandidate({ link: 'https://www.linkedin.com/in/asha-rao/', person: { firstName: 'Asha', lastName: 'Rao' } }, NOW),
    ]);

    expect(tables.people[0].linkedinLink.primaryLinkUrl).toBe('https://www.linkedin.com/in/asha-rao/');
    expect(tables.people[0].publicSourceLink.primaryLinkUrl).toBe('https://www.linkedin.com/in/asha-rao/');
  });

  it('keeps a guessed address marked as a guess and not Valid', async () => {
    const { client, tables } = fakeCrm();

    await importCandidates(client, [
      manualCandidate(
        { link: 'https://acme.example', person: { firstName: 'Asha', email: 'asha@acme.example', emailOrigin: 'guess' } },
        NOW,
      ),
    ]);

    expect(tables.contactMethods[0]).toMatchObject({ source: 'PATTERN_GUESS', verificationState: 'UNVERIFIED' });
  });

  it('treats an address whose origin was not stated as a guess', async () => {
    const { client, tables } = fakeCrm();

    await importCandidates(client, [
      manualCandidate({ link: 'https://acme.example', person: { firstName: 'Asha', email: 'asha@acme.example' } }, NOW),
    ]);

    expect(tables.contactMethods[0].source).toBe('PATTERN_GUESS');
  });

  it.each([undefined, 'SOMETHING_ELSE'])('saves a row whose address origin is %j as a guess', async (source) => {
    const { client, tables } = fakeCrm();

    await importCandidates(client, [{ ...lead, email: { address: 'asha@acme.example', source: source as any } }]);

    expect(tables.contactMethods[0].source).toBe('PATTERN_GUESS');
  });

  it.each(['', 'not a link', 'javascript:alert(1)', 'file:///etc/passwd', 'mailto:a@b.example'])(
    'asks for a web link instead of %j',
    (link) => {
      expect(() => manualCandidate({ link, company: { name: 'Acme' } }, NOW)).toThrow('Paste the web link');
    },
  );
});
