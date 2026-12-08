// The new screens rendered to HTML. This does not show how they look or behave in the CRM.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { type PreparedDraft } from 'src/ai/draft';
import { KEY_HELP } from 'src/ai/settings';
import { describeAiStatus, describeResearch, DRAFT_TEXT, type EditorDraft, fetchEditorDraft, markHidden } from 'src/components/ai-screens';
import { ResearchFormView, ResearchResultView } from 'src/components/company-research-view';
import { DraftEditorView } from 'src/components/draft-editor-view';
import { FactPicker } from 'src/components/draft-facts-view';
import { COMPANY_RESEARCH_COMPONENT_ID, DRAFT_EDITOR_COMPONENT_ID } from 'src/constants/universal-identifiers';
import companyResearch from 'src/front-components/company-research.front-component';
import draftEditor from 'src/front-components/draft-editor.front-component';
import companyTab from 'src/page-layouts/company-research.page-layout-tab';

const render = renderToStaticMarkup;
const nothing = () => {};
const noKey = { spentUsd: 0, softAlertUsd: 70, hardStopUsd: 90, alert: false, stopped: false, hasKey: false, model: 'm' };

const prepared: PreparedDraft = {
  recipient: { name: 'Asha Rao', address: 'asha@northwind.example', verificationState: 'VALID' },
  company: 'Northwind Labs',
  jobs: [],
  facts: [
    { id: 'a', text: 'Skill: TypeScript' },
    { id: 'b', text: 'Skill: Redis' },
  ],
  removedFactIds: [],
  evidence: ['Company record · “<script>alert(1)</script>”'],
  earlier: [],
  blocker: undefined,
  existingDraftId: undefined,
};

const picker = (more: object = {}) =>
  render(
    createElement(FactPicker, {
      prepared,
      jobOpeningId: '',
      excluded: new Set(['b']),
      busy: false,
      actionLabel: 'Create draft',
      onJob: nothing,
      onToggle: nothing,
      onConfirm: nothing,
      onCancel: nothing,
      ...more,
    }),
  );

const draft: EditorDraft = {
  id: 'draft-1',
  subject: 'Hello',
  body: 'Hi Asha,​',
  senderStatus: 'DRAFT',
  draftVersion: 2,
  factsUsed: '',
  evidence: '',
  model: 'claude-opus-5-5',
  promptVersion: 'draft-v1',
  contactMethodId: 'method-1',
  to: 'asha@northwind.example · Valid',
};

const editor = (more: object = {}) =>
  render(
    createElement(DraftEditorView, {
      draft,
      text: { subject: draft.subject, body: draft.body },
      preview: false,
      saving: false,
      stale: false,
      facts: { used: ['Skill: TypeScript'], offered: [], removed: [] },
      marked: new Set<string>(),
      onText: nothing,
      onPreview: nothing,
      onSave: nothing,
      onDiscard: nothing,
      onMark: nothing,
      onRedraft: nothing,
      ...more,
    }),
  );

describe('new screens', () => {
  it('are valid app definitions, with the tab on the company page', () => {
    expect([companyResearch, draftEditor, companyTab].map((definition) => definition.errors)).toEqual([[], [], []]);
    expect((companyResearch.config as any).universalIdentifier).toBe(COMPANY_RESEARCH_COMPONENT_ID);
    expect((draftEditor.config as any).universalIdentifier).toBe(DRAFT_EDITOR_COMPONENT_ID);
    expect((companyTab.config as any).widgets[0].configuration.frontComponentUniversalIdentifier).toBe(COMPANY_RESEARCH_COMPONENT_ID);
  });

  it('say how to add the key, and keep research off until then', () => {
    expect(describeAiStatus(noKey).blocked).toBe(KEY_HELP);

    const html = render(
      createElement(ResearchFormView, {
        form: { personId: '', pastedNote: '', pastedLink: '' },
        context: { contacts: [], people: [], jobs: [] },
        hasResearch: false,
        busy: false,
        blocked: KEY_HELP,
        onChange: nothing,
        onRun: nothing,
      }),
    );

    expect(html).toContain('Claude is not set up');
    expect(html).toContain('disabled=""');
    expect(picker({ blocked: KEY_HELP })).toContain('Claude is not set up');
  });

  it('show the empty and filled research states', () => {
    const view = (research?: ReturnType<typeof describeResearch>) =>
      render(createElement(ResearchResultView, { research, busy: false, onOverrideChange: nothing, onOverrideSave: nothing }));

    expect(view()).toContain('Not researched yet.');

    const filled = view(
      describeResearch({
        score: 61,
        recommendation: 'SPECULATIVE',
        explanation: 'Recommendation: Speculative outreach. ok\nContact relevance 0 of 10: Unknown: no evidence',
        contactScore: 0,
        summary: '<img src=x onerror=alert(1)>',
        model: 'claude-opus-5-5',
        promptVersion: 'research-v1',
        researchedAt: '2026-12-08T00:00:00Z',
      }),
    );

    expect(filled).toContain('Lead score 61 / 100');
    expect(filled).toContain('Speculative outreach');
    expect(filled).toContain('Unknown: no evidence');
    expect(filled).toContain('Override score');
    expect(filled).not.toContain('<img');
  });

  it('list every fact with a tick box before drafting, and escape what came from the web', () => {
    const html = picker();

    expect(html).toContain('Facts about you to use (1 of 2)');
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html).not.toContain('<script>');
    expect(html).toContain('Create draft');
  });

  it('edit and save, with facts that can be removed', () => {
    const html = editor();

    expect(html).toContain('Save draft');
    expect(html).toContain('aria-label="Remove: Skill: TypeScript"');
    expect(html).toContain(DRAFT_TEXT.removeNote);
    expect(editor({ marked: new Set(['Skill: TypeScript']) })).toContain('Redraft without these facts');
    expect(editor({ preview: true })).toContain('⟨U+200B⟩');
    expect(editor({ text: { subject: 'x', body: 'y' } })).toContain('Unsaved changes');
    expect(editor({ draft: { ...draft, senderStatus: 'APPROVED' } })).toContain(DRAFT_TEXT.approved);

    const sent = editor({ draft: { ...draft, senderStatus: 'SENT' } });

    expect(sent).toContain('can no longer be changed');
    expect(sent).not.toContain('<textarea');
    expect(sent).not.toContain('Redraft');
    expect(markHidden('a‮b')).toBe('a⟨U+202E⟩b');
  });

  it('reads a draft and its address for the editor', async () => {
    const query = vi.fn(async (selection: any) =>
      selection.outreachMessage
        ? { outreachMessage: { id: 'd', subject: null, body: null, contactMethodId: 'm' } }
        : { contactMethod: { name: 'a@b.example', verificationState: 'CATCH_ALL' } },
    );

    expect(await fetchEditorDraft({ query }, 'd')).toMatchObject({ subject: '', senderStatus: 'DRAFT', to: 'a@b.example · Catch all' });
    expect(await fetchEditorDraft({ query: async () => ({ outreachMessage: null }) }, 'd')).toBeUndefined();
  });
});
