// The fact check panel rendered to HTML. This does not show how it looks or behaves in the CRM.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { FACT_LINES, textRef, writeFactLines } from 'src/ai/fact-lines';
import { FACT_CHECK_COMPONENT_ID } from 'src/components/agent-ids';
import { describeFactCheck, fetchFactCheckDraft, FactCheckView } from 'src/components/fact-check-view';
import factCheck from 'src/front-components/fact-check.front-component';
import draftPage from 'src/page-layouts/draft-record.page-layout';

const draft = (evidence: string, more: object = {}) => ({
  subject: 'Backend role',
  body: 'Hi Asha, I work with TypeScript.',
  evidence,
  senderStatus: 'DRAFT',
  ...more,
});
const result = (summary: string, ...details: string[]) =>
  writeFactLines('', [`Fact check: ${summary} [text ${textRef('Backend role', 'Hi Asha, I work with TypeScript.')}]`, ...details]);

const render = (record: ReturnType<typeof draft>, more: object = {}) =>
  renderToStaticMarkup(
    createElement(FactCheckView, { model: describeFactCheck(record), busy: false, onCheck: () => {}, ...more }),
  );

describe('fact check panel', () => {
  it.each([
    ['no check', '', 'Not checked'],
    ['not run', writeFactLines('', [FACT_LINES.notRun]), 'Not checked'],
    ['stale', writeFactLines('', [FACT_LINES.stale]), 'Out of date'],
    ['failed', writeFactLines('', [FACT_LINES.failed]), 'Did not finish'],
    ['incomplete', result('incomplete. 1 sentence was not checked', 'Not checked: “x”'), 'Incomplete'],
    ['flagged', result('1 sentence is not backed', 'Not backed: “x” · y'), 'Points to check'],
    ['clear', result('Claude found nothing unbacked. It can be wrong'), 'Nothing flagged'],
  ])('says what is so when there is %s, and never that the draft passed', (_what, evidence, word) => {
    const html = render(draft(evidence));

    expect(html).toContain(word);
    expect(html).not.toMatch(/passed|verified|all clear/i);
  });

  it('shows a clean result as out of date once the saved text differs', () => {
    const html = render(draft(result('Claude found nothing unbacked'), { body: 'Hi Asha, I led a team.' }));

    expect(html).toContain('Out of date');
    expect(html).not.toContain('Nothing flagged');
  });

  it('lists the flagged sentences as text, with hidden characters shown', () => {
    const html = render(draft(result('1 sentence is not backed', 'Not backed: “<img src=x>​” · none')));

    expect(html).toContain('&lt;img src=x&gt;');
    expect(html).toContain('U+200B');
  });

  it('cannot be run on a sent email, without text, or when Claude is blocked', () => {
    const disabled = /<button[^>]*disabled/;

    expect(render(draft('', { senderStatus: 'SENT' }))).not.toContain('<button');
    expect(render(draft('', { body: '' }))).toMatch(disabled);
    expect(render(draft(''), { blocked: 'Claude is not set up' })).toMatch(disabled);
    expect(render(draft(''))).not.toMatch(disabled);
  });

  it('reads only the draft', async () => {
    const queries: string[] = [];

    await fetchFactCheckDraft(
      { query: async (selection: any) => (queries.push(...Object.keys(selection)), { outreachMessage: { id: 'd' } }) },
      'd',
    );
    expect(queries).toEqual(['outreachMessage']);
  });

  it('is on the draft record page, after the editor and before the fields', () => {
    expect(factCheck.success).toBe(true);
    expect(draftPage.success).toBe(true);

    const widgets = (draftPage.config as any).tabs[0].widgets;
    const titles = widgets.map((widget: any) => widget.title);

    expect(titles.slice(titles.indexOf('Draft'))).toEqual(['Draft', 'Fact check', 'Reply helper', 'Fields']);
    expect(widgets.map((widget: any) => widget.position.index)).toEqual(widgets.map((_widget: any, at: number) => at));
    expect(widgets.find((widget: any) => widget.title === 'Fact check').configuration.frontComponentUniversalIdentifier).toBe(
      FACT_CHECK_COMPONENT_ID,
    );
  });
});
