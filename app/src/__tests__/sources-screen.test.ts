import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { describeSource } from 'src/components/discover-model';
import { canQuickApprove, groupSources, localDay, newReviewForm, pausedNotice } from 'src/components/sources-model';
import { SourcesView, type SourcesViewProps } from 'src/components/sources-view';
import { listRegistry } from 'src/discovery/source-rules';
import { listSources } from 'src/discovery/run';
import { seedSourceRules } from 'src/seed/seed-source-rules';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';

const NOW = new Date('2026-12-08T04:00:00.000Z');
const nothing = () => undefined;

// As the CRM looks right after the upgrade: only the owner's three approvals.
const afterUpgrade = async () => {
  const crm = fakeCrm({
    sourceRules: [],
    discoverySources: [{ id: 's1', name: 'Remotive', kind: 'REMOTIVE', handle: 'x', runOnSchedule: true }],
  });

  await seedSourceRules(crm.client);

  return crm;
};

const render = (props: Partial<SourcesViewProps>) =>
  renderToStaticMarkup(
    createElement(SourcesView, {
      sources: { kind: 'loading' },
      onRetry: nothing,
      onApprove: nothing,
      onSetOn: nothing,
      onEdit: nothing,
      onChange: nothing,
      onSave: nothing,
      onCancel: nothing,
      ...props,
    }),
  );

describe('the Sources page', () => {
  it('groups every source once', async () => {
    const entries = await listRegistry((await afterUpgrade()).client, NOW);
    const groups = groupSources(entries);

    const titles = groups.map(({ title }) => title);

    expect(titles.slice(0, 2)).toEqual(['Needs your review', 'On']);
    expect(titles.slice(2).every((title) => title.startsWith('Open it yourself: '))).toBe(true);
    expect(titles).toContain('Open it yourself: talent network');
    expect(groups.flatMap(({ entries: grouped }) => grouped.map(({ key }) => key)).sort()).toEqual(entries.map(({ key }) => key).sort());
    expect(pausedNotice(entries)).toBe('1 source set to check automatically is paused until approved.');
  });

  it('offers one click only where the terms were not read as forbidding it', async () => {
    const entries = await listRegistry(fakeCrm({ sourceRules: [] }).client, NOW);
    const quick = entries.filter(canQuickApprove).map(({ key }) => key);

    expect(quick).toContain('GREENHOUSE');
    expect(quick).not.toContain('INC42');
    expect(quick).not.toContain('WELLFOUND');
  });

  it('shows each source with its terms, decision and note', async () => {
    const entries = await listRegistry((await afterUpgrade()).client, NOW);
    const page = render({ sources: { kind: 'ready', data: entries } });

    expect(page).toContain('I checked the terms today: approve Greenhouse');
    expect(page).toContain('Reviewed 8 Dec 2026');
    expect(page).toContain('not run by Y Combinator');
    expect(page).toContain('https://wellfound.com/terms');
    expect(page).not.toContain('approve Wellfound');
  });

  it('opens a decision form dated today', async () => {
    const entries = await listRegistry(fakeCrm({ sourceRules: [] }).client, NOW);
    const entry = entries.find(({ key }) => key === 'LEVER')!;
    const today = localDay(new Date(2026, 11, 8, 23, 30));
    const page = render({ sources: { kind: 'ready', data: entries }, editing: { key: 'LEVER', form: newReviewForm(entry, today) } });

    expect(today).toBe('2026-12-08');
    expect(page).toContain('Save decision');
    expect(page).toContain('value="2026-12-08"');
  });
});

describe('Discover, for a source waiting on its rule', () => {
  it('says so and offers no run', async () => {
    const crm = await afterUpgrade();
    const sources = await listSources(crm.client, NOW);

    for (const kind of ['REMOTIVE', 'GREENHOUSE']) {
      const row = describeSource(sources.find((source) => source.kind === kind)!, NOW);

      expect(row.status.word).toBe('Off');
      expect(row.lastLine).toContain('Review it under Sources');
      expect(row.action).toBeUndefined();
    }
  });
});
