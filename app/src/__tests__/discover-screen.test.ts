import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';
import { describe, expect, it, vi } from 'vitest';

import {
  buildManualInput,
  buildRunRequest,
  defaultSelection,
  describeImport,
  describeSource,
  DISCOVER_TEXT,
  EMPTY_MANUAL_FORM,
  errorText,
  fetchRuns,
  mappingProblems,
  matchStatus,
  newRunForm,
  outcomeLine,
  readCsvFile,
  type RunRecord,
  summaryLine,
} from 'src/components/discover-model';
import { CsvMappingView, DiscoverHome, type DiscoverHomeProps, ImportedView, ManualAddView, PreviewView, RunFormView } from 'src/components/discover-view';
import { extraAttention, OverviewError, OverviewView } from 'src/components/overview-view';
import { DISCOVER_COMPONENT_ID, DISCOVER_PAGE_ID } from 'src/components/screen-ids';
import { AGENT_OBJECT_IDS } from 'src/constants/agent-identifiers';
import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';
import { type PreviewResult, type PreviewRow, readCsv, type SourceStatus, suggestMapping } from 'src/discovery/api';
import discover from 'src/front-components/discover.front-component';
import discoverPage from 'src/page-layouts/discover.page-layout';
import companiesDiscovered from 'src/views/companies-discovered.view';
import discoveryRuns from 'src/views/discovery-runs.view';
import discoverySources from 'src/views/discovery-sources.view';
import failedSources from 'src/views/discovery-sources-failed.view';
import jobsAll from 'src/views/jobs-all.view';
import peopleDiscovered from 'src/views/people-discovered.view';

const NOW = new Date('2026-12-08T09:00:00.000Z');
const render = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);
const noop = () => {};
const SINCE = '2026-12-01T09:00:00.000Z';

const catalog = (overrides: Partial<SourceStatus> = {}): SourceStatus => ({
  kind: 'GREENHOUSE',
  name: 'Greenhouse',
  finds: 'Jobs',
  limits: 'One company board at a time.',
  status: 'Ready',
  ...overrides,
});

const row = (overrides: Partial<PreviewRow> = {}): PreviewRow => ({
  key: 'greenhouse:exampleco:1',
  kind: 'job',
  label: 'Backend Engineer · Example Co',
  match: 'NEW',
  adds: ['company', 'job'],
  selectedByDefault: true,
  notes: [],
  candidate: {
    key: 'greenhouse:exampleco:1',
    origin: 'GREENHOUSE',
    provenance: { sourceUrl: 'https://boards.greenhouse.io/exampleco/jobs/1', retrievedAt: NOW.toISOString(), evidence: 'Backend Engineer, Remote' },
  },
  ...overrides,
});

const preview = (rows: PreviewRow[]): PreviewResult => ({
  rows,
  summary: { found: rows.length, new: 1, existing: 1, possible: 0, notImportable: 1 },
  notices: [],
});

const run = (overrides: Partial<RunRecord> = {}): RunRecord => ({
  id: 'run-1',
  name: 'Greenhouse',
  startedAt: NOW.toISOString(),
  finishedAt: NOW.toISOString(),
  state: 'PARTLY_DONE',
  criteria: 'at most 50',
  foundCount: 4,
  newCount: 2,
  duplicateCount: 1,
  errorCount: 1,
  message: 'Greenhouse · Example Co: 3 open jobs.\nLever: rate limited: The source asked for fewer requests.',
  ...overrides,
});

const homeProps = (overrides: Partial<DiscoverHomeProps> = {}): DiscoverHomeProps => ({
  now: NOW,
  sources: { kind: 'ready', data: [catalog()] },
  runs: { kind: 'ready', data: { runs: [], hasMore: false } },
  onAddByHand: noop,
  onImportCsv: noop,
  onAddSource: noop,
  onSourceAction: noop,
  onRetrySources: noop,
  onRetryRuns: noop,
  onMoreRuns: noop,
  onOpenRun: noop,
  onOpenAll: noop,
  ...overrides,
});

describe('Discover wording', () => {
  it('does not promise that a run saves nothing', () => {
    expect(DISCOVER_TEXT.subtitle).not.toMatch(/nothing is saved/i);
    expect(DISCOVER_TEXT.runNote).toContain('records the run and the source’s status');
    expect(DISCOVER_TEXT.runNote).toContain('jobs you already saved');
    expect(DISCOVER_TEXT.previewNote).toBe('Previewing saves nothing. Records are created only when you import.');
  });
});

describe('source rows', () => {
  it('asks for a board when a job board has not been added', () => {
    const model = describeSource(catalog(), NOW);

    expect(model.status.word).toBe('Not set up');
    expect(model.action).toEqual({ kind: 'setup', label: 'Add a board' });
  });

  it('gives the failure reason in words and when to try again', () => {
    const model = describeSource(
      catalog({ handle: 'exampleco', status: 'Error', lastMessage: 'rate limited: The source asked for fewer requests', retryAfterAt: '2026-12-08T09:30:00.000Z' }),
      NOW,
    );

    expect(model.status).toMatchObject({ word: 'Error', glyph: '✕' });
    expect(model.lastLine).toMatch(/^Last run failed: rate limited: The source asked for fewer requests\. Try again after \d\d:\d\d\.$/);
  });

  it('sends a switched-off source to its record and marks a fresh feed as not run', () => {
    expect(describeSource(catalog({ handle: 'x', status: 'Off', recordId: 'r1' }), NOW).action!.kind).toBe('open');
    expect(describeSource(catalog({ kind: 'ENTRACKR', name: 'Entrackr', finds: 'Companies' }), NOW)).toMatchObject({
      status: { word: 'Ready' },
      lastLine: 'Not run yet.',
      action: { kind: 'run' },
    });
  });
});

describe('run form', () => {
  it('needs a board and a company for a new job board', () => {
    const result = buildRunRequest({ ...newRunForm(), limit: '0' });

    expect(result).toEqual({
      ok: false,
      errors: {
        handle: 'Enter the board name or the board link.',
        companyName: 'Enter the company this source belongs to.',
        limit: 'Enter a whole number from 1 to 500.',
      },
    });
  });

  it('builds the request and criteria the discovery interface takes', () => {
    const result = buildRunRequest({
      ...newRunForm(),
      handle: ' exampleco ',
      companyName: 'Example Co',
      roles: 'Backend, Platform engineer,',
      india: true,
      worldwideRemote: true,
      otherPlaces: 'Germany',
      remote: true,
      postedWithin: '14',
      limit: '25',
    });

    expect(result).toEqual({
      ok: true,
      sources: [{ kind: 'GREENHOUSE', handle: 'exampleco', companyName: 'Example Co' }],
      criteria: {
        limit: 25,
        postedWithinDays: 14,
        roles: ['Backend', 'Platform engineer'],
        places: ['India', 'Worldwide remote', 'Germany'],
        workArrangements: ['REMOTE'],
      },
    });
  });

  it('keeps a saved source’s company and sends no job filters for a feed', () => {
    const saved = newRunForm(catalog({ handle: 'exampleco', companyId: 'c1', name: 'Greenhouse · Example Co' }));

    expect(buildRunRequest(saved)).toMatchObject({ ok: true, sources: [{ kind: 'GREENHOUSE', handle: 'exampleco', companyId: 'c1' }] });
    expect(buildRunRequest({ ...newRunForm(catalog({ kind: 'INC42' })), roles: 'Backend' })).toEqual({
      ok: true,
      sources: [{ kind: 'INC42' }],
      criteria: { limit: 50, postedWithinDays: null },
    });
  });
});

describe('manual add', () => {
  it('needs the link and at least one thing to add', () => {
    expect(buildManualInput(EMPTY_MANUAL_FORM)).toEqual({
      ok: false,
      errors: {
        link: 'Paste the web link where you found this. It is saved as the source.',
        form: 'Fill in at least a company name, a person’s first name or a job title.',
      },
    });
  });

  it('names the missing first name and job title', () => {
    const result = buildManualInput({ ...EMPTY_MANUAL_FORM, link: 'https://example.com/team', email: 'asha@example.com', location: 'Pune' });

    expect(result).toMatchObject({ ok: false, errors: { firstName: 'Enter the person’s first name.', jobTitle: 'Enter the job title.' } });
  });

  it('keeps a guessed address marked as a guess', () => {
    const result = buildManualInput({
      ...EMPTY_MANUAL_FORM,
      link: 'https://www.linkedin.com/in/asha-rao',
      companyName: 'Northwind Labs',
      firstName: 'Asha',
      email: 'asha@northwind.example',
      emailOrigin: 'guess',
    });

    expect(result).toEqual({
      ok: true,
      input: {
        link: 'https://www.linkedin.com/in/asha-rao',
        company: { name: 'Northwind Labs' },
        person: { firstName: 'Asha', email: 'asha@northwind.example', emailOrigin: 'guess' },
      },
    });
  });
});

describe('where a typed address came from', () => {
  const filled = {
    ...EMPTY_MANUAL_FORM,
    link: 'https://example.com/team',
    firstName: 'Asha',
    email: 'asha@northwind.example',
  };

  it('starts as not stated, and sends no origin unless one is chosen', () => {
    expect(EMPTY_MANUAL_FORM.emailOrigin).toBe('unstated');

    const result = buildManualInput(filled);

    expect(result.ok && result.input.person?.emailOrigin).toBeUndefined();
  });

  it('says on the form that it will be treated as a guess', () => {
    const html = render(
      createElement(ManualAddView, { form: filled, errors: {}, busy: false, onChange: noop, onPreview: noop, onBack: noop }),
    );

    expect(html).toContain('Not stated');
    expect(html).toContain('saved as a guess');
  });
});

describe('choosing a CSV file', () => {
  it('refuses a file over the limit without reading it', async () => {
    const text = vi.fn(async () => 'Company\nAcme');

    await expect(readCsvFile({ size: 2_000_001, text })).rejects.toThrow('larger than 2 MB');
    expect(text).not.toHaveBeenCalled();
  });

  it('reads a file within it, and explains a file it cannot read', async () => {
    await expect(readCsvFile({ size: 12, text: async () => 'Company' })).resolves.toBe('Company');
    await expect(readCsvFile({ size: 12, text: async () => Promise.reject(new Error('x')) })).rejects.toThrow('paste its text');
  });
});

describe('CSV column mapping', () => {
  it('flags two columns set to the same field and files without a name column', () => {
    expect(mappingProblems({ A: 'email', B: 'email' })).toEqual([
      'Two columns are set to Email address. Set one of them to Skip.',
      'Choose a company name, a person’s name or a job title column. Rows without one cannot be imported.',
    ]);
    expect(mappingProblems({ A: 'skip' })).toEqual(['Choose at least one column to import.']);
    expect(mappingProblems({ A: 'companyName', B: 'skip' })).toEqual([]);
  });

  it('renders every column with its suggested field and a labelled select', () => {
    const table = readCsv('Company,Website,Notes\nNorthwind Labs,https://northwind.example,\n');
    const html = render(
      createElement(CsvMappingView, {
        fileName: 'leads.csv',
        table,
        mapping: suggestMapping(table.headers),
        problems: [],
        showProblems: false,
        busy: false,
        onChange: noop,
        onPreview: noop,
        onBack: noop,
      }),
    );

    expect(html).toContain('leads.csv · 1 row · 3 columns');
    expect(html).toContain('aria-label="Knitting field for column Company"');
    expect(html).toContain('First value: Northwind Labs');
    expect(html).toContain('Empty in every row');
    expect(html).toContain(DISCOVER_TEXT.csvNote);
  });
});

describe('import preview', () => {
  const rows = [
    row(),
    row({ key: 'b', match: 'EXISTS', adds: [], selectedByDefault: false, matched: { objectNameSingular: 'jobOpening', id: 'j1', label: 'Backend Engineer' } }),
    row({ key: 'c', match: 'NOT_IMPORTABLE', adds: ['job'], selectedByDefault: true, notes: ['No company.'] }),
    row({ key: 'd', match: 'POSSIBLE_DUPLICATE', selectedByDefault: false, matched: { objectNameSingular: 'company', id: 'c1', label: 'Example Company' } }),
  ];

  it('selects only new rows that can be imported', () => {
    expect([...defaultSelection(rows)]).toEqual(['greenhouse:exampleco:1']);
  });

  it('says what each row matches, in words', () => {
    expect(rows.map((item) => matchStatus(item).word)).toEqual([
      'New',
      'Already in Knitting',
      'Cannot import',
      'Possible duplicate of Example Company',
    ]);
    expect(summaryLine(preview(rows).summary)).toBe('4 found · 1 new · 1 already in Knitting · 0 possible duplicates · 1 cannot be imported');
  });

  it('renders the summary, the import count and the per-source failure reasons', () => {
    const html = render(
      createElement(PreviewView, {
        now: NOW,
        sourceLabel: 'Greenhouse · Example Co',
        preview: preview(rows),
        run: {
          state: 'PARTLY_DONE',
          refreshed: 2,
          closed: 1,
          outcomes: [
            { kind: 'GREENHOUSE', handle: 'exampleco', label: 'Greenhouse · Example Co', status: 'DONE', message: '3 open jobs.', found: 3 },
            { kind: 'LEVER', handle: 'x', label: 'Lever · X', status: 'FAILED', reason: 'needs a login', message: 'The board asks for a login', found: 0 },
          ],
        },
        selected: defaultSelection(rows),
        shown: 200,
        busy: false,
        onToggle: noop,
        onSelectSuggested: noop,
        onClear: noop,
        onShowMore: noop,
        onImport: noop,
        onBack: noop,
        onOpenRecord: noop,
      }),
    );

    expect(html).toContain('Partly done');
    expect(html).toContain('Needs a login: The board asks for a login.');
    expect(html).toContain('2 saved jobs still listed; 1 saved job no longer listed, marked Closed.');
    expect(html).toContain('1 of 4 selected');
    expect(html).toContain('Import 1 row');
    expect(html).toContain('Open match');
    expect(html).toContain('No company.');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain(DISCOVER_TEXT.runDoneNote);
    expect(html).not.toContain('Previewing saves nothing');
  });

  it('disables import with a reason when nothing is selected', () => {
    const html = render(
      createElement(PreviewView, {
        now: NOW,
        sourceLabel: 'leads.csv',
        preview: preview(rows),
        selected: new Set<string>(),
        shown: 200,
        busy: false,
        onToggle: noop,
        onSelectSuggested: noop,
        onClear: noop,
        onShowMore: noop,
        onImport: noop,
        onBack: noop,
        onOpenRecord: noop,
      }),
    );

    expect(html).toContain('Select at least one row to import.');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Import 0 rows<\/button>/);
    expect(html).toContain('Preview · Leads.csv');
    expect(html).toContain(DISCOVER_TEXT.previewNote);
  });

  it('names the failure instead of offering an import when the run failed', () => {
    const html = render(
      createElement(PreviewView, {
        now: NOW,
        sourceLabel: 'Lever · Example Co',
        preview: preview([]),
        run: {
          state: 'FAILED',
          refreshed: 0,
          closed: 0,
          outcomes: [{ kind: 'LEVER', handle: 'exampleco', label: 'Lever', status: 'FAILED', reason: 'rate limited', message: 'Slow down', found: 0 }],
        },
        selected: new Set<string>(),
        shown: 200,
        busy: false,
        onToggle: noop,
        onSelectSuggested: noop,
        onClear: noop,
        onShowMore: noop,
        onImport: noop,
        onBack: noop,
        onOpenRecord: noop,
      }),
    );

    expect(html).toContain('Nothing to preview: the run failed. The reason is above.');
    expect(html).not.toMatch(/>Import \d+ row/);
  });

  it('describes the outcome of a failed source with its retry time', () => {
    expect(
      outcomeLine(
        { kind: 'LEVER', handle: 'x', label: 'Lever', status: 'FAILED', reason: 'rate limited', message: 'Slow down', found: 0, retryAfterAt: '2026-12-08T10:00:00.000Z' },
        NOW,
      ),
    ).toMatch(/^Rate limited: Slow down\. Try again after \d\d:\d\d\.$/);
  });
});

describe('import result', () => {
  it('counts what was created and names the source', () => {
    const summary = describeImport(
      { created: { companies: 1, people: 2, contactMethods: 1, jobs: 0 }, signalsAdded: 1, skipped: [{ key: 'csv:3', reason: 'Already in Knitting.' }], failed: [] },
      'leads.csv',
    );

    expect(summary.headline).toBe('Imported 4 records from leads.csv.');
    expect(summary.created).toBe('Added: 1 company, 2 people, 1 address, 1 hiring signal.');
    expect(describeImport({ created: { companies: 0, people: 0, contactMethods: 0, jobs: 0 }, signalsAdded: 0, skipped: [], failed: [] }, 'x').headline).toBe(
      'Nothing new was imported from x.',
    );
  });

  it('lists rows the CRM refused by their row number', () => {
    const html = render(
      createElement(ImportedView, {
        summary: describeImport({ created: { companies: 0, people: 0, contactMethods: 0, jobs: 1 }, signalsAdded: 0, skipped: [], failed: [{ key: 'csv:7', message: 'Refused' }] }, 'leads.csv'),
        created: { companies: 0, people: 0, contactMethods: 0, jobs: 1 },
        onDone: noop,
        onOpenList: noop,
      }),
    );

    expect(html).toContain('Not saved · 1');
    expect(html).toContain('Row 7');
    expect(html).toContain('Open jobs');
    expect(html).not.toContain('Open companies');
  });
});

describe('Discover home states', () => {
  it('shows loading placeholders, then load errors with a retry', () => {
    const loading = render(createElement(DiscoverHome, homeProps({ sources: { kind: 'loading' }, runs: { kind: 'loading' } })));

    expect(loading).toContain('aria-label="Loading sources"');
    expect(loading).toContain('aria-label="Loading runs"');

    const failed = render(createElement(DiscoverHome, homeProps({ sources: { kind: 'error', message: 'Boom' }, runs: { kind: 'error', message: 'Down' } })));

    expect(failed).toContain('Could not load discovery: Boom');
    expect(failed).toContain('Could not load runs: Down');
    expect(failed.match(/Try again/g)).toHaveLength(2);
  });

  it('says there are no runs yet', () => {
    expect(render(createElement(DiscoverHome, homeProps()))).toContain(DISCOVER_TEXT.noRuns);
  });

  it('lists runs with their state in words and what happened', () => {
    const html = render(createElement(DiscoverHome, homeProps({ runs: { kind: 'ready', data: { runs: [run()], hasMore: true } } })));

    expect(html).toContain('Partly done');
    expect(html).toContain('4 found');
    expect(html).toContain('1 error');
    expect(html).toContain('Lever: rate limited: The source asked for fewer requests.');
    expect(html).toContain('Show more');
    expect(html).toContain('Not set up');
  });
});

describe('run form view', () => {
  it('hides job filters for a funding feed', () => {
    const html = render(
      createElement(RunFormView, {
        form: newRunForm(catalog({ kind: 'ENTRACKR', name: 'Entrackr', finds: 'Companies' })),
        sourceName: 'Entrackr',
        setup: false,
        errors: {},
        busy: false,
        onChange: noop,
        onPreview: noop,
        onBack: noop,
      }),
    );

    expect(html).toContain('New run · Entrackr');
    expect(html).not.toContain('Work arrangement');
    expect(html).toContain('Posted within');
    expect(html).toContain('Preview results');
  });

  it('ties each error to its field', () => {
    const html = render(
      createElement(RunFormView, {
        form: newRunForm(),
        sourceName: 'Greenhouse',
        setup: true,
        errors: { handle: 'Enter the board name or the board link.' },
        busy: false,
        onChange: noop,
        onPreview: noop,
        onBack: noop,
      }),
    );

    expect(html).toContain('aria-describedby="run-handle-error"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('id="run-handle-error"');
  });
});

describe('runs query', () => {
  it('asks for the newest runs first, one page at a time', async () => {
    const asked: any[] = [];
    const page = await fetchRuns(
      {
        query: async (selection: any) => {
          asked.push(selection);

          return { discoveryRuns: { totalCount: 1, pageInfo: { hasNextPage: false, endCursor: 'c' }, edges: [{ node: run() }] } };
        },
      },
      'after-1',
    );

    expect(asked[0].discoveryRuns.__args).toEqual({ first: 20, orderBy: [{ startedAt: 'DescNullsLast' }], after: 'after-1' });
    expect(page).toMatchObject({ hasMore: false, endCursor: 'c', total: 1 });
    expect(page.runs[0].id).toBe('run-1');
  });

  it('shows the error the discovery route returned', () => {
    expect(errorText({ status: 500, body: { error: 'Choose at least one source.' } })).toBe('Choose at least one source.');
    expect(errorText({ status: 401 })).toBe('You are signed out or not allowed. Reload the page and sign in again.');
    expect(errorText(new Error('Discovery did not answer.'))).toBe('Discovery did not answer.');
  });
});

describe('overview additions', () => {
  const data = { attention: [], records: [{ label: 'Companies', count: 0, objectNamePlural: 'companies' }], stages: [{ label: 'Researching', count: 1 }] };

  it('adds new jobs and failed sources to the attention list only when there are some', () => {
    expect(extraAttention({ newJobs: 3, failedSources: 0, newJobsSince: SINCE, recentRuns: [] })).toEqual([
      {
        label: 'New jobs this week',
        count: 3,
        objectNamePlural: 'jobOpenings',
        listFilter: { filter: { firstSeenAt: { IS_AFTER: SINCE }, listingState: { IS: ['ACTIVE', 'UNKNOWN'] } } },
      },
    ]);
  });

  it('shows the latest runs, their empty state and the pipeline note', () => {
    const empty = render(createElement(OverviewView, { data, onOpen: noop, extras: { kind: 'ready', data: { newJobs: 0, failedSources: 2, newJobsSince: SINCE, recentRuns: [] } } }));

    expect(empty).toContain('Sources whose last run failed');
    expect(empty).toContain('No discovery runs yet.');
    expect(empty).toContain('Moving a card never sends email.');

    const filled = render(createElement(OverviewView, { data, onOpen: noop, extras: { kind: 'ready', data: { newJobs: 0, failedSources: 0, newJobsSince: SINCE, recentRuns: [run()] } } }));

    expect(filled).toContain('Latest discovery runs');
    expect(filled).toContain('Partly done');

    const failed = render(createElement(OverviewView, { data, onOpen: noop, extras: { kind: 'error', message: 'Nope' }, onRetryExtras: noop }));

    expect(failed).toContain('Could not load discovery runs: Nope.');
  });

  it('keeps the heading when the whole overview fails, and ends the message as a sentence', () => {
    const html = render(createElement(OverviewError, { message: 'Request failed with status 503', onRetry: noop }));

    expect(html).toContain('>Today</h1>');
    expect(html).toContain('Could not load the overview: Request failed with status 503.');
    expect(html).toContain('Try again');
  });
});

describe('Discover page, views and sidebar', () => {
  const views = [discoveryRuns, discoverySources, failedSources, jobsAll, companiesDiscovered, peopleDiscovered];

  it('passes SDK validation', () => {
    for (const definition of [discover, discoverPage, ...views]) {
      expect(definition.errors).toEqual([]);
      expect(definition.success).toBe(true);
    }
  });

  it('shows the Discover component on its own page', () => {
    const page = discoverPage.config as any;

    expect(page.universalIdentifier).toBe(DISCOVER_PAGE_ID);
    expect(page.type).toBe('STANDALONE_PAGE');
    expect(page.tabs[0].widgets[0].configuration.frontComponentUniversalIdentifier).toBe(DISCOVER_COMPONENT_ID);
    expect((discover.config as any).universalIdentifier).toBe(DISCOVER_COMPONENT_ID);
  });

  it('builds views only from fields of their own object', () => {
    const own: Record<string, string[]> = {
      [OBJECT_IDS.discoveryRun]: Object.values(FIELD_IDS.discoveryRun),
      [OBJECT_IDS.discoverySource]: Object.values(FIELD_IDS.discoverySource),
      [OBJECT_IDS.jobOpening]: Object.values(FIELD_IDS.jobOpening),
      [STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier]: [
        ...Object.values(FIELD_IDS.company),
        ...Object.values(STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.fields).map((field) => field.universalIdentifier),
      ],
      [STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier]: [
        ...Object.values(FIELD_IDS.person),
        ...Object.values(STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.fields).map((field) => field.universalIdentifier),
      ],
    };

    for (const view of views) {
      const config = view.config as any;
      const used = [...config.fields, ...(config.sorts ?? []), ...(config.filters ?? [])].map((item: any) => item.fieldMetadataUniversalIdentifier);

      for (const id of used) expect(own[config.objectUniversalIdentifier]).toContain(id);
    }
  });

  it('does not reuse the engine’s own "All …" view names', () => {
    for (const view of views) expect(view.config.name.startsWith('All ')).toBe(false);
  });

  it('reuses no identifier', () => {
    const ids = [discoverPage, ...views].flatMap((definition: any) => {
      const config = definition.config;

      return [
        config.universalIdentifier,
        ...(config.fields ?? []).map((field: any) => field.universalIdentifier),
        ...(config.filters ?? []).map((filter: any) => filter.universalIdentifier),
        ...(config.sorts ?? []).map((sort: any) => sort.universalIdentifier),
        ...(config.tabs ?? []).flatMap((tab: any) => [tab.universalIdentifier, ...tab.widgets.map((widget: any) => widget.universalIdentifier)]),
      ];
    });

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('orders the sidebar as the owner asked, with Discover after Jobs', async () => {
    const folder = fileURLToPath(new URL('../navigation-menu-items', import.meta.url));
    const items = await Promise.all(
      readdirSync(folder).map(async (file) => (await import(/* @vite-ignore */ `../navigation-menu-items/${file}`)).default.config as any),
    );
    const topLevel = items.filter((item) => !item.parentUniversalIdentifier);
    const label = (item: any) =>
      item.name ??
      Object.entries({ ...OBJECT_IDS, ...AGENT_OBJECT_IDS }).find(([, id]) => id === item.targetObjectUniversalIdentifier)?.[0];
    // Companies (0) and People (1) are the CRM's own items.
    const order = [...topLevel.map((item) => [label(item), item.position]), ['companies', 0], ['people', 1]]
      .sort((a, b) => a[1] - b[1])
      .map(([name]) => name);

    expect(order).toEqual(['Overview', 'Approvals', 'companies', 'people', 'jobOpening', 'Discover', 'Sources', 'Morning shortlist', 'Agent runs', 'agentProposal', 'Analytics', 'campaignContact', 'outreachCampaign', 'outreachMessage', 'Follow-ups', 'My profile']);
    expect(items.filter((item) => item.parentUniversalIdentifier).map(label).sort()).toEqual(
      ['candidateEducation', 'candidateExperience', 'candidateProfile', 'candidateProject', 'candidateSkill'].sort(),
    );
  });
});
