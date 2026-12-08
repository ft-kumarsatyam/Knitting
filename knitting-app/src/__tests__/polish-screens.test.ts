// Low screen defects from docs/ACCEPTANCE.md: T18, T19, T30, T31, T34 and T35.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { DataTable } from 'src/components/analytics-view';
import { ResearchResultView } from 'src/components/company-research-view';
import { DraftEditorView, type DraftEditorProps } from 'src/components/draft-editor-view';
import { FactPicker } from 'src/components/draft-facts-view';
import { OUTCOME_DISPLAY, type OutcomeValue } from 'src/components/outcome-model';
import { fetchOverviewExtras } from 'src/components/overview-extras';
import { extraAttention, OverviewView } from 'src/components/overview-view';
import { color, focusNode, StatusTag, type Tone } from 'src/components/ui';
import campaignContact from 'src/objects/campaign-contact.object';
import { fetchOverview } from 'src/utils/fetch-overview';
import { expand, findAll, textOf } from 'src/__tests__/polish-tree';

const noop = () => {};

describe('T18: Overview rows open the list filtered to what they counted', () => {
  const client = {
    query: vi.fn(async (selection: any) => {
      const [plural] = Object.keys(selection);

      return { [plural]: { totalCount: 2, edges: [] } };
    }),
  };

  it('gives each counted row the filter of its count', async () => {
    const data = await fetchOverview(client as any);

    expect(Object.fromEntries([...data.attention, ...data.records].map((item) => [item.label, item.listFilter]))).toEqual({
      'Drafts awaiting approval': { filter: { stage: { IS: ['AWAITING_APPROVAL'] } } },
      'Contacts awaiting verification': { filter: { verificationState: { IS: ['UNVERIFIED'] } } },
      'Skills to confirm': { filter: { level: { IS: ['NEEDS_CONFIRMATION'] } } },
      Companies: undefined,
      'Jobs saved': undefined,
      'Verified contacts': { filter: { verificationState: { IS: ['VALID'] } } },
    });
  });

  it('filters new jobs and failed sources too', async () => {
    const extras = await fetchOverviewExtras(client, new Date('2026-12-08T09:00:00.000Z'));

    expect(extraAttention(extras).map((item) => item.listFilter)).toEqual([
      {
        filter: {
          firstSeenAt: { IS_AFTER: '2026-12-01T09:00:00.000Z' },
          listingState: { IS: ['ACTIVE', 'UNKNOWN'] },
        },
      },
      { filter: { lastState: { IS: ['FAILED'] } } },
    ]);
  });

  it('passes the filter on when a row is pressed', async () => {
    const onOpen = vi.fn();
    const data = await fetchOverview(client as any);
    const tree = expand(createElement(OverviewView, { data, onOpen }));
    const [row] = findAll(tree, (node) => node.tag === 'button' && textOf(node).startsWith('Skills to confirm'));

    row.props.onClick();
    expect(onOpen).toHaveBeenCalledWith('candidateSkills', { filter: { level: { IS: ['NEEDS_CONFIRMATION'] } } });
  });
});

// ---- T19

// Theme values of Twenty 2.71 (twenty-ui theme-light/dark.css) with local/brand/knitting.css on top.
type Rgb = [number, number, number];

const p3 = (r: number, g: number, b: number) => `color(display-p3 ${r} ${g} ${b})`;

const THEMES: Record<'light' | 'dark', Record<string, string>> = {
  light: {
    '--t-background-primary': '#fffdf9',
    '--t-background-secondary': '#faf6f0',
    '--t-font-color-primary': '#231c2e',
    '--t-color-blue11': '#62359f',
    '--t-font-color-danger': p3(0.83, 0.329, 0.324),
    '--t-tag-text-gray': p3(0.4, 0.4, 0.4),
    '--t-tag-text-green': p3(0.19, 0.5, 0.32),
    '--t-tag-text-orange': p3(0.76, 0.34, 0),
    '--t-tag-text-red': p3(0.744, 0.234, 0.222),
    '--t-tag-text-yellow': p3(0.6, 0.44, 0),
    '--t-tag-text-turquoise': p3(0.08, 0.5, 0.43),
    '--t-tag-background-gray': p3(0.976, 0.976, 0.976),
    '--t-tag-background-green': p3(0.913, 0.964, 0.925),
    '--t-tag-background-orange': p3(0.989, 0.938, 0.85),
    '--t-tag-background-red': p3(0.985, 0.925, 0.925),
    '--t-tag-background-yellow': p3(0.997, 0.982, 0.749),
    '--t-tag-background-turquoise': p3(0.895, 0.971, 0.952),
  },
  dark: {
    '--t-background-primary': '#18141f',
    '--t-background-secondary': '#1d1826',
    '--t-font-color-primary': '#efebf5',
    '--t-color-blue11': '#c3a6f2',
    '--t-font-color-danger': p3(0.83, 0.329, 0.324),
    '--t-tag-text-gray': p3(0.702, 0.702, 0.702),
    '--t-tag-text-green': p3(0.434, 0.828, 0.573),
    '--t-tag-text-orange': p3(1, 0.63, 0.38),
    '--t-tag-text-red': p3(1, 0.57, 0.55),
    '--t-tag-text-yellow': p3(0.948, 0.885, 0.392),
    '--t-tag-text-turquoise': p3(0.388, 0.835, 0.719),
    '--t-tag-background-gray': p3(0.098, 0.098, 0.098),
    '--t-tag-background-green': p3(0.1, 0.173, 0.133),
    '--t-tag-background-orange': p3(0.189, 0.12, 0.056),
    '--t-tag-background-red': p3(0.211, 0.081, 0.099),
    '--t-tag-background-yellow': p3(0.168, 0.137, 0.039),
    '--t-tag-background-turquoise': p3(0.087, 0.175, 0.165),
  },
};

const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const encoded = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

// Evaluates the few CSS colour forms these screens use, to gamma-encoded sRGB.
const resolve = (value: string, theme: Record<string, string>): Rgb => {
  const mix = /^color-mix\(in srgb, (.+) (\d+)%, (var\(.+\))\)$/.exec(value);

  if (mix) {
    const [first, second] = [resolve(mix[1], theme), resolve(mix[3], theme)];
    const share = Number(mix[2]) / 100;

    return first.map((channel, at) => channel * share + second[at] * (1 - share)) as Rgb;
  }

  const variable = /^var\((--[\w-]+), (.+)\)$/.exec(value);

  if (variable) return resolve(theme[variable[1]] ?? variable[2], theme);

  const wide = /^color\(display-p3 ([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value);

  if (wide) {
    const [r, g, b] = [1, 2, 3].map((at) => linear(Number(wide[at])));

    return [
      1.2249401 * r - 0.2249404 * g,
      -0.0420569 * r + 1.0420571 * g,
      -0.0196376 * r - 0.0786361 * g + 1.0982735 * b,
    ].map((channel) => encoded(Math.min(Math.max(channel, 0), 1))) as Rgb;
  }

  const hex = value.slice(1);
  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex;

  return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16) / 255) as Rgb;
};

const luminance = ([r, g, b]: Rgb) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

const contrast = (text: string, background: string, theme: Record<string, string>) => {
  const [high, low] = [luminance(resolve(text, theme)), luminance(resolve(background, theme))].sort((a, b) => b - a);

  return (high + 0.05) / (low + 0.05);
};

const TONES: Tone[] = ['gray', 'green', 'orange', 'red', 'yellow', 'turquoise'];

describe.each(['light', 'dark'] as const)('T19: text contrast in %s', (name) => {
  const theme = THEMES[name];

  it.each(TONES)('reaches 4.5:1 on the %s tag', (tone) => {
    const [tag] = findAll(expand(createElement(StatusTag, { status: { word: 'Word', glyph: '+', tone } })), (node) => node.tag === 'span');

    expect(contrast(tag.props.style.color, tag.props.style.background, theme)).toBeGreaterThanOrEqual(4.5);
  });

  it('reaches 4.5:1 for error text and links on the page and on a callout', () => {
    for (const background of [color.page, color.surface]) {
      expect(contrast(color.danger, background, theme)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color.link, background, theme)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('T19: Overview', () => {
  const data = { attention: [], records: [], stages: [] };
  const run = {
    id: 'run-1',
    name: 'Greenhouse',
    startedAt: '2026-12-08T09:00:00.000Z',
    finishedAt: null,
    state: 'DONE' as const,
    criteria: null,
    foundCount: 4,
    newCount: 2,
    duplicateCount: 0,
    errorCount: 0,
    message: null,
  };

  it('names a run row by the text it shows', () => {
    const tree = expand(
      createElement(OverviewView, { data, onOpen: noop, extras: { kind: 'ready', data: { newJobs: 0, failedSources: 0, newJobsSince: '', recentRuns: [run] } } }),
    );
    const [row] = findAll(tree, (node) => node.tag === 'button' && textOf(node).includes('Greenhouse'));

    expect(row.props['aria-label']).toBeUndefined();
  });

  it('draws the approvals link in the link colour', () => {
    const tree = expand(createElement(OverviewView, { data, onOpen: noop, senderUrl: 'http://127.0.0.1:3100' }));
    const [link] = findAll(tree, (node) => node.tag === 'a');

    expect(link.props.style.color).toBe(color.link);
  });
});

// ---- T30

const takesFocus = (tree: ReturnType<typeof expand>) => findAll(tree, (node) => node.props.ref === focusNode).map((node) => textOf(node) || node.props.id);

const research: any = {
  score: 40,
  override: undefined,
  recommendation: undefined,
  breakdown: [{ label: 'Role relevance', points: '0 of 30', reason: 'Unknown: no evidence' }],
  why: undefined,
  summary: '',
  hiringSignals: [],
  technologySignals: [],
  unknowns: [],
  evidence: [],
  facts: { used: [], offered: [], removed: [] },
  footer: '',
};

const researchView = (more: object) =>
  expand(createElement(ResearchResultView, { research, busy: false, onOverrideChange: noop, onOverrideSave: noop, ...more }));

describe('T30: keyboard focus is placed again when a control goes away', () => {
  it('moves to the new score when the override form opens', () => {
    expect(takesFocus(researchView({ override: { score: '', reason: '' } }))).toEqual(['knitting-override-score']);
  });

  it('returns to "Override score" after saving or cancelling, and not on first load', () => {
    expect(takesFocus(researchView({}))).toEqual([]);
    expect(takesFocus(researchView({ returnFocus: true }))).toEqual(['Override score']);
  });

  it('moves into the fact picker when it opens', () => {
    const prepared = { recipient: { name: 'Asha', address: 'asha@northwind.example' }, jobs: [], facts: [], evidence: [], earlier: [], removedFactIds: [] };
    const tree = expand(
      createElement(FactPicker, {
        prepared: prepared as any,
        jobOpeningId: '',
        excluded: new Set<string>(),
        busy: false,
        actionLabel: 'Create draft',
        onJob: noop,
        onToggle: noop,
        onConfirm: noop,
        onCancel: noop,
      }),
    );

    expect(findAll(tree, (node) => node.props.ref === focusNode).map((node) => node.props.tabIndex)).toEqual([-1]);
  });

  const editor = (more: Partial<DraftEditorProps> = {}) =>
    expand(
      createElement(DraftEditorView, {
        draft: { id: 'd1', subject: 'Hello', body: 'Hi', senderStatus: 'DRAFT', draftVersion: 1, factsUsed: '', evidence: '', model: '', promptVersion: '', contactMethodId: 'm1', to: 'asha@northwind.example' },
        text: { subject: 'Hello', body: 'Hi' },
        preview: false,
        saving: false,
        stale: false,
        facts: { used: [], offered: [], removed: [] },
        marked: new Set<string>(),
        onText: noop,
        onPreview: noop,
        onSave: noop,
        onDiscard: noop,
        onMark: noop,
        onRedraft: noop,
        ...more,
      }),
    );

  it('moves to the subject after "Discard changes", or to the view buttons in preview', () => {
    expect(takesFocus(editor())).toEqual([]);
    expect(takesFocus(editor({ focus: 'discard' }))).toEqual(['knitting-draft-subject']);
    expect(takesFocus(editor({ focus: 'discard', preview: true }))).toEqual(['Preview']);
  });

  it('returns to the redraft button after the fact picker closes', () => {
    expect(takesFocus(editor({ focus: 'redraft' }))).toEqual(['Redraft with Claude']);
  });
});

describe('T31: score row names are not split inside a word', () => {
  it('keeps words whole in the name and points cells', () => {
    const cells = findAll(researchView({}), (node) => node.tag === 'th');

    expect(cells).toHaveLength(1);
    expect(cells[0].props.style).toMatchObject({ overflowWrap: 'normal', wordBreak: 'normal' });
  });
});

describe('T34: Analytics tables fit a narrow screen', () => {
  const html = renderToStaticMarkup(
    createElement(DataTable, {
      label: 'Discovery runs',
      columns: ['Sources', 'Runs', 'Duplicates'],
      rows: [['CSV import: a-very-long-file-name.csv', 'Too few emails to compare (n = 0)', '0']],
    }),
  );
  const tree = expand(createElement(DataTable, { label: 'x', columns: ['Sources', 'Runs'], rows: [['Greenhouse', '1']] }));

  it('lets every cell wrap', () => {
    expect(html).not.toContain('nowrap');
  });

  it('breaks inside a word only for a very long name', () => {
    for (const header of findAll(tree, (node) => node.tag === 'th' && node.props.scope === 'col')) {
      expect(header.props.style.overflowWrap).toBe('normal');
    }

    const [name] = findAll(tree, (node) => node.tag === 'th' && node.props.scope === 'row');
    const [value] = findAll(tree, (node) => node.tag === 'td');

    expect(name.props.style.overflowWrap).toBe('break-word');
    expect(value.props.style.overflowWrap).toBe('normal');
    expect(html).toContain('overflow-wrap:anywhere');
  });
});

describe('T35: the Outcome field matches the Outcome widget', () => {
  const options = (campaignContact as any).config.fields.find((field: any) => field.name === 'outcome').options as {
    value: OutcomeValue;
    label: string;
    color: string;
  }[];

  it('has the same colour and word for every outcome', () => {
    expect(options.map((option) => [option.value, option.color, option.label])).toEqual(
      options.map((option) => [option.value, OUTCOME_DISPLAY[option.value].tone, OUTCOME_DISPLAY[option.value].word]),
    );
  });
});
