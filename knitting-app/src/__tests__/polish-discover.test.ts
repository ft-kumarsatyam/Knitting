// Discover defects from docs/ACCEPTANCE.md: T20, T21 and T22.
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  buildSeveralRequest,
  importButtonLabel,
  newRunForm,
  runnableSources,
  sourceKey,
} from 'src/components/discover-model';
import {
  CsvMappingView,
  DiscoverHome,
  type DiscoverHomeProps,
  ImportedView,
  PreviewView,
  RunFormView,
} from 'src/components/discover-view';
import { focusNode } from 'src/components/ui';
import { type SourceStatus } from 'src/discovery/api';
import { importCandidates, recordImportRun } from 'src/discovery/import';
import { csvCandidates } from 'src/discovery/csv';
import { listSources, runSources } from 'src/discovery/run';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';
import { fakeWeb, sample, status } from 'src/discovery/__tests__/helpers';
import { expand, findAll, type Node, textOf } from 'src/__tests__/polish-tree';

const NOW = new Date('2026-12-08T09:00:00.000Z');
const noop = () => {};

const source = (more: Partial<SourceStatus> = {}): SourceStatus => ({
  kind: 'GREENHOUSE',
  name: 'Greenhouse',
  finds: 'Jobs',
  limits: 'One company board at a time.',
  status: 'Ready',
  ...more,
});

const button = (tree: ReturnType<typeof expand>, match: (node: Node) => boolean) =>
  findAll(tree, (node) => node.tag === 'button' && match(node))[0];

const focused = (tree: ReturnType<typeof expand>) => findAll(tree, (node) => node.props.ref === focusNode);

const mapping = (more: object = {}) =>
  expand(
    createElement(CsvMappingView, {
      fileName: 'leads.csv',
      table: { headers: ['Company'], rows: [['Northwind Labs']], linkedInExport: false } as any,
      mapping: { Company: 'companyName' },
      problems: [],
      showProblems: false,
      busy: false,
      onChange: noop,
      onPreview: noop,
      onBack: noop,
      onHome: noop,
      ...more,
    }),
  );

const previewProps = (more: object = {}) => ({
  now: NOW,
  sourceLabel: 'leads.csv',
  preview: { rows: [], summary: { found: 0, new: 0, existing: 0, possible: 0, notImportable: 0 }, notices: [] },
  selected: new Set<string>(),
  shown: 200,
  busy: false,
  onToggle: noop,
  onSelectSuggested: noop,
  onClear: noop,
  onShowMore: noop,
  onImport: noop,
  onBack: noop,
  onHome: noop,
  onOpenRecord: noop,
  ...more,
});

describe('T20: the breadcrumb goes to Discover and focus follows the step', () => {
  it.each(['mapping', 'preview'])('goes to Discover from the %s step, while Back goes one step', (step) => {
    const onBack = vi.fn();
    const onHome = vi.fn();
    const tree = step === 'mapping' ? mapping({ onBack, onHome }) : expand(createElement(PreviewView, previewProps({ onBack, onHome })));

    button(tree, (node) => node.props['aria-label'] === 'Back to Discover').props.onClick();
    expect([onHome.mock.calls.length, onBack.mock.calls.length]).toEqual([1, 0]);

    button(tree, (node) => textOf(node) === 'Back').props.onClick();
    expect([onHome.mock.calls.length, onBack.mock.calls.length]).toEqual([1, 1]);
  });

  it('puts focus on the heading of every step', () => {
    const imported = expand(
      createElement(ImportedView, {
        summary: { headline: 'Imported 1 record.', skipped: [], failed: [], total: 1 },
        created: { companies: 1, people: 0, jobs: 0, contactMethods: 0 },
        onDone: noop,
        onOpenList: noop,
      }),
    );

    for (const tree of [mapping(), expand(createElement(PreviewView, previewProps())), imported]) {
      expect(focused(tree).map((node) => [node.tag, node.props.tabIndex])).toEqual([['h1', -1]]);
    }
  });

  const homeProps = (more: Partial<DiscoverHomeProps> = {}): DiscoverHomeProps => ({
    now: NOW,
    sources: { kind: 'ready', data: [] },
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
    ...more,
  });

  it('takes focus on Discover only when coming back from a step', () => {
    expect(focused(expand(createElement(DiscoverHome, homeProps())))).toEqual([]);
    expect(focused(expand(createElement(DiscoverHome, homeProps({ takeFocus: true })))).map(textOf)).toEqual(['Discover']);
  });
});

const LEVER = 'https://api.lever.co/v0/postings/exampleco?mode=json';
const PAGE = 'https://northwind.example/careers';
const lever = { kind: 'LEVER' as const, handle: 'exampleco', companyName: 'Example Co' };
const page = { kind: 'CAREERS_PAGE' as const, handle: PAGE, companyName: 'Northwind Labs' };

describe('T21: wording and counts', () => {
  it('says "row" on the import button, since one row can add several records', () => {
    expect([importButtonLabel(1), importButtonLabel(3)]).toEqual(['Import 1 row', 'Import 3 rows']);
  });

  it('says "1 open job"', async () => {
    const { client } = fakeCrm();
    const [job] = JSON.parse(sample('lever-postings.handwritten.json'));
    const web = fakeWeb({ [LEVER]: JSON.stringify([job]) });
    const result = await runSources({ client, ...web }, { sources: [lever] });

    expect(result.sources[0].message).toBe('1 open job.');
  });

  it('names a failed source after its company, and renames one saved without it', async () => {
    const { client, tables } = fakeCrm({
      discoverySources: [{ id: 's1', name: 'Careers page', sourceKey: `CAREERS_PAGE:${PAGE}`, kind: 'CAREERS_PAGE', handle: PAGE }],
    });
    const web = fakeWeb({ [PAGE]: status(403), [LEVER]: status(403) });
    const result = await runSources({ client, ...web }, { sources: [page, lever] });

    expect(result.sources.map((outcome) => outcome.label)).toEqual(['Careers page · Northwind Labs', 'Lever · Example Co']);
    expect(tables.discoverySources.map((record) => record.name)).toEqual(['Careers page · Northwind Labs', 'Lever · Example Co']);
  });

  it('counts a run so that new and duplicates are different rows', async () => {
    const { client, tables } = fakeCrm();
    const web = fakeWeb({ [LEVER]: sample('lever-postings.handwritten.json') });
    const first = await runSources({ client, ...web }, { sources: [lever] });

    await importCandidates(client, first.preview.rows.map((row) => row.candidate));
    // A day later, so the source is asked again: everything is already saved.
    await runSources({ client, fetcher: web.fetcher, now: () => new Date(web.now().getTime() + 86_400_000) }, { sources: [lever] });

    for (const run of tables.discoveryRuns) {
      expect(run.newCount + run.duplicateCount).toBeLessThanOrEqual(run.foundCount);
    }
    expect(tables.discoveryRuns[1]).toMatchObject({ newCount: 0, duplicateCount: tables.discoveryRuns[1].foundCount });
  });

  it('counts a CSV import in rows: one row that adds a company, a person and an address is 1 new', async () => {
    const { client, tables } = fakeCrm();
    const candidates = csvCandidates({ fileName: 'one.csv', text: 'Company,Name,Email\nNorthwind Labs,Asha Rao,asha@northwind.example' }, NOW);
    const record = async () =>
      recordImportRun(client, { name: 'CSV import: one.csv', now: NOW, result: await importCandidates(client, candidates), rows: 1 });

    await record();
    await record();

    expect(tables.discoveryRuns.map((run) => [run.foundCount, run.newCount, run.duplicateCount])).toEqual([
      [1, 1, 0],
      [1, 0, 1],
    ]);
  });
});

const sources = [
  source({ name: 'Greenhouse · Example Co', handle: 'exampleco', recordId: 'r1', companyId: 'c1' }),
  source({ kind: 'LEVER', name: 'Lever · Acme', handle: 'acme', recordId: 'r2' }),
  source({ kind: 'INC42', name: 'Inc42', finds: 'Companies' }),
  source({ kind: 'ASHBY', name: 'Ashby' }),
  source({ kind: 'CAREERS_PAGE', name: 'Careers page', handle: PAGE, recordId: 'r3' }),
  source({ kind: 'ASHBY', name: 'Ashby · Off Co', handle: 'off', recordId: 'r4', status: 'Off' }),
];

describe('T22: several sources in one run', () => {
  it('offers the sources that need no more details', () => {
    expect(runnableSources(sources).map((item) => item.name)).toEqual(['Greenhouse · Example Co', 'Lever · Acme', 'Inc42']);
  });

  it('keeps the company of a saved source in the run form', () => {
    expect(newRunForm(sources[1]).companyName).toBe('Acme');
  });

  it('builds one request for the chosen sources, with the job filters', () => {
    const built = buildSeveralRequest({ ...newRunForm(), roles: 'Backend', limit: '20' }, runnableSources(sources));

    expect(built).toEqual({
      ok: true,
      sources: [
        { kind: 'GREENHOUSE', handle: 'exampleco', companyId: 'c1', companyName: 'Example Co' },
        { kind: 'LEVER', handle: 'acme', companyName: 'Acme' },
        { kind: 'INC42' },
      ],
      criteria: { limit: 20, postedWithinDays: null, roles: ['Backend'] },
    });
    expect(buildSeveralRequest({ ...newRunForm(), limit: '0' }, sources)).toMatchObject({ ok: false });
  });

  it('is accepted by the run, and one failing source leaves the others', async () => {
    const { client, tables } = fakeCrm();
    const web = fakeWeb({ [LEVER]: sample('lever-postings.handwritten.json') });

    await runSources({ client, ...web }, { sources: [lever] });

    const saved = (await listSources(client)).filter((item) => item.recordId);
    const built = buildSeveralRequest(newRunForm(), [...saved, sources[2]]);

    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const result = await runSources(
      { client, fetcher: web.fetcher, now: () => new Date(web.now().getTime() + 86_400_000) },
      { sources: built.sources, criteria: built.criteria },
    );

    expect(result.state).toBe('PARTLY_DONE');
    expect(result.sources.map((outcome) => outcome.status)).toEqual(['DONE', 'FAILED']);
    expect(tables.discoveryRuns).toHaveLength(2);
  });

  it('has a box per runnable source and a button for the chosen ones', () => {
    const onRunChosen = vi.fn();
    const onChoose = vi.fn();
    const tree = expand(
      createElement(DiscoverHome, {
        now: NOW,
        sources: { kind: 'ready', data: sources },
        runs: { kind: 'ready', data: { runs: [], hasMore: false } },
        chosen: new Set([sourceKey(sources[0]), sourceKey(sources[2])]),
        onChoose,
        onRunChosen,
        onAddByHand: noop,
        onImportCsv: noop,
        onAddSource: noop,
        onSourceAction: noop,
        onRetrySources: noop,
        onRetryRuns: noop,
        onMoreRuns: noop,
        onOpenRun: noop,
        onOpenAll: noop,
      }),
    );
    const boxes = findAll(tree, (node) => node.tag === 'input' && node.props.type === 'checkbox');

    expect(boxes.map((box) => box.props.checked)).toEqual([true, false, true]);
    boxes[1].props.onChange({ target: { checked: true } });
    expect(onChoose).toHaveBeenCalledWith(sourceKey(sources[1]), true);

    button(tree, (node) => textOf(node) === 'Run 2 selected sources').props.onClick();
    expect(onRunChosen).toHaveBeenCalled();
  });

  it('shows one form for the chosen sources, without a board or company field', () => {
    const tree = expand(
      createElement(RunFormView, {
        form: newRunForm(),
        sourceName: '2 sources',
        several: runnableSources(sources).slice(0, 2),
        setup: false,
        errors: {},
        busy: false,
        onChange: noop,
        onPreview: noop,
        onBack: noop,
      }),
    );
    const text = tree.map(textOf).join('');

    expect(text).toContain('New run · 2 sources');
    expect(text).toContain('Greenhouse · Example Co');
    expect(text).toContain('Lever · Acme');
    expect(findAll(tree, (node) => node.props.id === 'run-handle' || node.props.id === 'run-company')).toEqual([]);
  });
});
