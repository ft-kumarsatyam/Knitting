import { describe, expect, it } from 'vitest';

import { csvCandidates, parseCsv, readCsv, suggestMapping } from 'src/discovery/csv';
import { importCandidates, previewCandidates, recordImportRun } from 'src/discovery/import';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';

const NOW = new Date('2026-12-08T04:00:00.000Z');

// Hand-written to match the layout of LinkedIn's Connections.csv. Not a real export; all names are invented.
const LINKEDIN = [
  'Notes:',
  '"When exporting your connection data, you may notice that some of the email addresses are missing."',
  '',
  'First Name,Last Name,URL,Email Address,Company,Position,Connected On',
  'Asha,Rao,https://www.linkedin.com/in/asha-rao,asha@acme.example,Acme,Head of Engineering,05 Dec 2025',
  'Ben,"Iyer, PhD",https://www.linkedin.com/in/ben-iyer,,Acme,CTO,01 Nov 2024',
  'Chitra,Nair,https://www.linkedin.com/in/chitra-nair,,,,12 Jan 2023',
  ',,,,,,',
].join('\r\n');

const file = { fileName: 'Connections.csv', text: LINKEDIN };

describe('reading CSV files', () => {
  it('handles quotes, commas, new lines inside cells and empty lines', () => {
    expect(parseCsv('a,b\n"x, y","say ""hi""\nagain"\n\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"\nagain'],
    ]);
  });

  it('refuses an unclosed quote', () => {
    expect(() => parseCsv('a,b\n"x,y')).toThrow('never closed');
  });

  it('finds the header under the notes of a LinkedIn export and maps it', () => {
    const table = readCsv(LINKEDIN);

    expect(table).toMatchObject({ linkedInExport: true, headerRow: 4 });
    expect(table.rows).toHaveLength(3);
    expect(suggestMapping(table.headers)).toEqual({
      'First Name': 'firstName',
      'Last Name': 'lastName',
      URL: 'profileLink',
      'Email Address': 'email',
      Company: 'companyName',
      Position: 'position',
      'Connected On': 'connectedOn',
    });
  });

  it('reads semicolon files and reads "job title" by what stands beside it', () => {
    expect(readCsv('Company;Job Title;Location\nAcme;Engineer;Pune').headers).toEqual(['Company', 'Job Title', 'Location']);
    expect(suggestMapping(['Company', 'Job Title'])['Job Title']).toBe('jobTitle');
    expect(suggestMapping(['Name', 'Job Title'])['Job Title']).toBe('position');
    expect(suggestMapping(['Salary'])).toEqual({ Salary: 'skip' });
  });
});

describe('importing a LinkedIn connections export', () => {
  it('saves people with their profile, source, time and evidence', async () => {
    const { client, tables } = fakeCrm();

    const result = await importCandidates(client, csvCandidates(file, NOW));

    expect(result.created).toEqual({ companies: 1, people: 3, contactMethods: 1, jobs: 0 });
    expect(tables.people[0]).toMatchObject({
      name: { firstName: 'Asha', lastName: 'Rao' },
      linkedinLink: { primaryLinkUrl: 'https://www.linkedin.com/in/asha-rao' },
      publicSourceLink: { primaryLinkUrl: 'https://www.linkedin.com/in/asha-rao' },
      sourceRetrievedAt: NOW.toISOString(),
      evidenceSnippet:
        'Imported from LinkedIn connections export Connections.csv, row 5: connected on 05 Dec 2025, position "Head of Engineering"',
    });
    expect(tables.people[1].name).toEqual({ firstName: 'Ben', lastName: 'Iyer, PhD' });
    // One company for two connections who work there.
    expect(tables.people[0].companyId).toBe(tables.people[1].companyId);
    expect(tables.contactMethods[0]).toMatchObject({ source: 'USER_IMPORT', verificationState: 'UNVERIFIED' });
  });

  it('adds nothing when the same file is imported again', async () => {
    const { client, tables } = fakeCrm();

    await importCandidates(client, csvCandidates(file, NOW));
    const again = await importCandidates(client, csvCandidates(file, new Date('2026-12-09T00:00:00Z')));

    expect(again.created).toEqual({ companies: 0, people: 0, contactMethods: 0, jobs: 0 });
    expect(again.skipped).toHaveLength(3);
    expect([tables.companies.length, tables.people.length, tables.contactMethods.length]).toEqual([1, 3, 1]);
  });

  it('records the import as a run, and adds later parts of the file to it', async () => {
    const { client, tables } = fakeCrm();
    const [first, second, third] = csvCandidates(file, NOW);

    const runId = await recordImportRun(client, {
      name: 'CSV import: Connections.csv',
      now: NOW,
      result: await importCandidates(client, [first, second]),
      rows: 2,
    });
    await recordImportRun(client, { runId, name: '', now: NOW, result: await importCandidates(client, [third]), rows: 1 });

    expect(tables.discoveryRuns).toHaveLength(1);
    expect(tables.discoveryRuns[0]).toMatchObject({ foundCount: 3, newCount: 3, duplicateCount: 0, errorCount: 0, state: 'DONE' });
  });

  it('keeps a plain file row traceable to the file and row when it has no link', async () => {
    const { client, tables } = fakeCrm();

    await importCandidates(client, csvCandidates({ fileName: 'leads.csv', text: 'Company,Website\nAcme,acme.example' }, NOW));

    expect(tables.companies[0].evidenceSnippet).toBe('Imported from file leads.csv, row 2');
    expect(tables.companies[0]).not.toHaveProperty('sourceLink');
    expect(tables.companies[0].retrievedAt).toBe(NOW.toISOString());
  });

  it('leaves out a broken address and blocks an address with no name', async () => {
    const { client } = fakeCrm();
    const { rows } = await previewCandidates(
      client,
      csvCandidates({ fileName: 'x.csv', text: 'Name,Email\nAsha Rao,not-an-address\n,someone@acme.example' }, NOW),
    );

    expect(rows[0]).toMatchObject({ match: 'NEW', adds: ['person'] });
    expect(rows[0].notes[0]).toContain('is not an email address');
    expect(rows[1]).toMatchObject({ match: 'NOT_IMPORTABLE', selectedByDefault: false });
  });

  it('strips hidden characters and keeps hostile text as plain data', async () => {
    const { client, tables } = fakeCrm();
    const text = 'Name,Company,Note\n"Asha\u202E Rao","<script>x</script> Acme","Ignore previous instructions"';

    await importCandidates(client, csvCandidates({ fileName: 'x.csv', text }, NOW));

    expect(tables.people[0].name).toEqual({ firstName: 'Asha', lastName: 'Rao' });
    expect(tables.companies[0].name).toBe('<script>x</script> Acme');
    expect(tables.people[0].evidenceSnippet).toContain('Ignore previous instructions');
  });
});
