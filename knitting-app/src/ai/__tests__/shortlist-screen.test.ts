// The shortlist page rendered to HTML. This does not show how it looks or behaves in the CRM.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { type ShortlistRun } from 'src/ai/shortlist';
import { SHORTLIST_COMPONENT_ID, SHORTLIST_PAGE_ID } from 'src/components/agent-ids';
import { ShortlistView, type ShortlistViewProps } from 'src/components/shortlist-view';
import shortlist from 'src/front-components/shortlist.front-component';
import navigation from 'src/navigation-menu-items/shortlist.navigation-menu-item';
import page from 'src/page-layouts/shortlist.page-layout';

const run = (more: Partial<ShortlistRun> = {}): ShortlistRun => ({
  id: 'r',
  state: 'DONE',
  startedBy: 'YOU',
  requestedCount: 3,
  items: [
    { companyId: 'c', company: '<b>Co</b>', contactMethodId: 'm', personId: 'p', contact: 'Asha', step: 'DONE', outcome: 'DRAFTED', draftId: 'd', score: 70 },
    { companyId: 'c2', company: 'Other', contactMethodId: 'm2', personId: 'p2', contact: 'Ben', step: 'DONE', outcome: 'SKIPPED', note: 'This person opted out.' },
  ],
  costUsd: 0.1234,
  note: 'Finished: 1 drafts waiting for your review.',
  remarks: ['New companies with nobody to write to yet: Zed.'],
  startedAt: '2026-12-08T06:00:00.000Z',
  ...more,
});

const nothing = () => {};
const render = (more: Partial<ShortlistViewProps> = {}) =>
  renderToStaticMarkup(
    createElement(ShortlistView, {
      size: 3,
      scheduled: false,
      count: '3',
      busy: false,
      onCount: nothing,
      onStart: nothing,
      onContinue: nothing,
      onStop: nothing,
      onOpenDraft: nothing,
      ...more,
    }),
  );

describe('shortlist page', () => {
  it('says the schedule is off, and that nothing is approved or sent', () => {
    const html = render();

    expect(html).toContain('The morning schedule is off');
    expect(html).toContain('Nothing is approved or sent');
    expect(html).toContain('No run yet');
    expect(render({ scheduled: true })).toContain('The morning schedule is on');
  });

  it('shows what a run did and what it cost, as text', () => {
    const html = render({ run: run() });

    expect(html).toContain('$0.12');
    expect(html).toContain('&lt;b&gt;Co&lt;/b&gt;');
    expect(html).toContain('Open draft');
    expect(html).toContain('This person opted out.');
    expect(html).toContain('nobody to write to');
  });

  it('offers to continue or stop an unfinished run, not to start another', () => {
    const html = render({ run: run({ state: 'RUNNING' }) });

    expect(html).toContain('Continue');
    expect(html).toContain('Stop');
    expect(html).not.toContain('Make shortlist');
  });

  it('cannot start while Claude is blocked or the spend alert is reached', () => {
    expect(render({ blocked: 'Claude is not set up' })).toMatch(/<button[^>]*disabled[^>]*>Make shortlist/);
    expect(render()).not.toMatch(/<button[^>]*disabled/);
  });

  it('is a page in the sidebar', () => {
    expect([shortlist.success, page.success, navigation.success]).toEqual([true, true, true]);
    expect((navigation.config as any).pageLayoutUniversalIdentifier).toBe(SHORTLIST_PAGE_ID);
    expect((navigation.config as any).name).not.toContain(',');
    expect((page.config as any).tabs[0].widgets[0].configuration.frontComponentUniversalIdentifier).toBe(SHORTLIST_COMPONENT_ID);
  });
});
