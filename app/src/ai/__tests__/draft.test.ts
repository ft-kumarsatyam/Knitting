import { describe, expect, it } from 'vitest';

import { guardAiClient } from 'src/ai/crm';
import { createDraft, prepareDraft, saveDraft } from 'src/ai/draft';
import { checkDraft } from 'src/ai/draft-checks';
import { readAiSettings } from 'src/ai/settings';
import { formatFacts, parseFacts } from 'src/ai/text-format';
import { answer, draftAnswer, fakeAi, NOW, seed, setUp } from 'src/ai/__tests__/fake';

const contextOf = (set: ReturnType<typeof setUp>) => ({
  client: guardAiClient(set.client),
  settings: readAiSettings(set.dependencies.settings),
  ai: set.claude.ai,
  now: () => NOW,
});

const existing = (more: object = {}) => ({
  id: 'draft-1',
  subject: 'Old subject',
  body: 'Old body',
  senderStatus: 'DRAFT',
  draftVersion: 2,
  contactMethodId: 'method-1',
  ...more,
});

describe('preparing a draft', () => {
  it('shows the facts and evidence Claude would get, and costs nothing', async () => {
    const set = setUp();
    const prepared = await prepareDraft(set.client, { contactMethodId: 'method-1' });

    expect(prepared.recipient).toEqual({ name: 'Asha Rao', address: 'asha@northwind.example', verificationState: 'VALID' });
    expect(prepared.facts.map((fact) => fact.id)).toEqual(['skill:ts', 'skill:redis', 'project:project-1']);
    expect(prepared.evidence.join('\n')).toContain('https://northwind.example/jobs/1');
    expect(prepared.jobs).toEqual([{ id: 'job-1', name: 'Backend Engineer' }]);
    expect(prepared.blocker).toBeUndefined();
    expect(set.claude.requests).toEqual([]);
    expect(set.writes).toEqual([]);
  });

  const person = (more: object) => ({ people: [{ ...seed().people[0], ...more }] });
  const method = (more: object) => ({ contactMethods: [{ ...seed().contactMethods[0], ...more }] });

  it.each([
    ['an unverified address', method({ verificationState: 'UNVERIFIED' }), 'not Valid'],
    ['a guessed address', method({ source: 'PATTERN_GUESS' }), 'pattern guess'],
    ['a profile link', method({ methodType: 'PROFILE_LINK' }), 'profile link'],
    ['do not contact', person({ contactStatus: 'DO_NOT_CONTACT' }), 'Do not contact'],
    ['a suppressed pipeline entry', { campaignContacts: [{ id: 'e', personId: 'person-1', stage: 'SUPPRESSED' }] }, 'suppressed'],
    ['an opt-out', { campaignContacts: [{ id: 'e', personId: 'person-1', stage: 'CLOSED', outcome: 'OPT_OUT' }] }, 'opted out'],
    ['an earlier bounce', { outreachMessages: [existing({ senderStatus: 'BOUNCED' })] }, 'bounced'],
    ['no approved fact', { candidateSkills: [], candidateProjects: [] }, 'Approved for outreach'],
  ])('does not draft for %s', async (_what, changes, words) => {
    const set = setUp({ changes });

    expect((await prepareDraft(set.client, { contactMethodId: 'method-1' })).blocker).toContain(words);
    await expect(createDraft(contextOf(set), { contactMethodId: 'method-1' })).rejects.toThrow();
    expect(set.claude.requests).toEqual([]);
    expect(set.writes).toEqual([]);
  });

  it('points to the unsent draft instead of making a second one', async () => {
    const set = setUp({ changes: { outreachMessages: [existing({ senderStatus: 'PENDING_APPROVAL' })] } });

    expect((await prepareDraft(set.client, { contactMethodId: 'method-1' })).existingDraftId).toBe('draft-1');
    await expect(createDraft(contextOf(set), { contactMethodId: 'method-1' })).rejects.toThrow('already an unsent draft');
    expect(set.claude.requests).toEqual([]);
  });

  it('tells Claude what was already written, after a sent email', async () => {
    const set = setUp({
      changes: {
        outreachMessages: [
          existing({ subject: 'For asha@northwind.example', senderStatus: 'SENT', sentAt: '2026-11-02T00:00:00.000Z' }),
        ],
      },
    });

    await createDraft(contextOf(set), { contactMethodId: 'method-1' });

    expect(set.claude.sent().record_details.earlier_emails).toEqual([
      { subject: 'For [email address removed]', status: 'SENT', sent_at: '2026-11-02T00:00:00.000Z' },
    ]);
    expect(set.claude.requests[0].user).not.toContain('@northwind.example');
    expect(set.claude.requests[0].user).not.toContain('Old body');
  });
});

describe('creating a draft', () => {
  it('makes an ordinary draft record the sender can review, with its facts and evidence', async () => {
    const set = setUp({ changes: { campaignContacts: [{ id: 'entry-1', personId: 'person-1', stage: 'READY_TO_DRAFT' }] } });
    const { draftId, warnings } = await createDraft(contextOf(set), { contactMethodId: 'method-1', jobOpeningId: 'job-1' });
    const draft = set.tables.outreachMessages.find((message) => message.id === draftId);

    expect(warnings).toEqual([]);
    expect(draft).toMatchObject({
      subject: 'Backend role at Northwind Labs',
      senderStatus: 'DRAFT',
      draftVersion: 1,
      contactMethodId: 'method-1',
      pipelineEntryId: 'entry-1',
      model: 'claude-opus-5-5',
      promptVersion: 'draft-v2',
    });
    expect(parseFacts(draft.factsUsed).used).toEqual(['Skill: TypeScript (proficient)']);
    expect(parseFacts(draft.factsUsed).offered).toHaveLength(2);
    expect(draft.evidence).toContain('Evidence the draft relies on:\n- Job posting: Backend Engineer');
    expect(set.claude.sent().record_details).toMatchObject({ job: 'Backend Engineer', recipient_first_name: 'Asha' });
  });

  it('keeps a removed fact out of the prompt, and remembers it for the next redraft', async () => {
    const set = setUp();
    const { draftId } = await createDraft(contextOf(set), { contactMethodId: 'method-1', excludedFactIds: ['skill:redis'] } as any);
    const draft = set.tables.outreachMessages[0];

    expect(set.claude.sent().candidate_facts.map((fact: any) => fact.text)).not.toContain('Skill: Redis (currently learning)');
    expect(parseFacts(draft.factsUsed).removed).toEqual(['Skill: Redis (currently learning)']);
    expect((await prepareDraft(set.client, { draftId })).removedFactIds).toEqual(['skill:redis']);
  });

  it('puts warnings where the owner reads them before approving', async () => {
    const set = setUp({
      ai: fakeAi(
        answer(
          draftAnswer({
            body: 'Hi Asha,\n\nFollowing up: I cut costs by 40% using Kubernetes. See https://github.com/example-dev/incident-helper',
          }),
        ),
      ),
    });
    const { warnings } = await createDraft(contextOf(set), { contactMethodId: 'method-1' });

    expect(warnings).toEqual([
      expect.stringContaining('40'),
      expect.stringContaining('Kubernetes'),
      expect.stringContaining('earlier contact'),
    ]);
    expect(set.tables.outreachMessages[0].evidence.startsWith('Check before approving:\n- ')).toBe(true);
  });

  it('redrafts in place with a new version, and leaves the sender copies alone', async () => {
    const set = setUp({ changes: { outreachMessages: [existing({ senderStatus: 'APPROVED' })] } });

    await createDraft(contextOf(set), { draftId: 'draft-1' });

    expect(set.tables.outreachMessages).toHaveLength(1);
    expect(set.tables.outreachMessages[0]).toMatchObject({ draftVersion: 3, senderStatus: 'APPROVED', subject: 'Backend role at Northwind Labs' });
  });

  it.each(['SENDING', 'SENT', 'UNKNOWN', 'FAILED', 'REJECTED', 'CANCELLED', 'REPLIED'])(
    'never rewrites a draft that is %s',
    async (senderStatus) => {
      const set = setUp({ changes: { outreachMessages: [existing({ senderStatus })] } });

      await expect(createDraft(contextOf(set), { draftId: 'draft-1' })).rejects.toThrow('can no longer be changed');
      await expect(
        saveDraft(set.client, { draftId: 'draft-1', subject: 'x', body: 'y', base: { subject: 'Old subject', body: 'Old body' } }),
      ).rejects.toThrow('can no longer be changed');
      expect(set.writes).toEqual([]);
    },
  );

  it('does not overwrite what the owner typed while Claude was writing', async () => {
    const set = setUp({ changes: { outreachMessages: [existing()] } });
    const claude = fakeAi(() => {
      set.tables.outreachMessages[0].body = 'Typed by the owner meanwhile';

      return answer(draftAnswer());
    });

    await expect(createDraft({ ...contextOf(set), ai: claude.ai }, { draftId: 'draft-1' })).rejects.toThrow('nothing was overwritten');
    expect(set.tables.outreachMessages[0].body).toBe('Typed by the owner meanwhile');
  });
});

describe('saving an edit', () => {
  const base = { subject: 'Old subject', body: 'Old body' };

  it('writes the text and a new version, with plain line endings', async () => {
    const set = setUp({ changes: { outreachMessages: [existing()] } });
    const saved = await saveDraft(set.client, { draftId: 'draft-1', subject: 'New\nsubject', body: 'a\r\nb', base });

    expect(saved).toEqual({ subject: 'New subject', body: 'a\nb', draftVersion: 3 });
    expect(set.writes).toEqual([{ name: 'updateOutreachMessage', id: 'draft-1', data: saved }]);
  });

  it('writes nothing when nothing changed, and refuses to overwrite a newer text', async () => {
    const set = setUp({ changes: { outreachMessages: [existing()] } });

    expect((await saveDraft(set.client, { draftId: 'draft-1', ...base, base })).draftVersion).toBe(2);
    await expect(
      saveDraft(set.client, { draftId: 'draft-1', subject: 'x', body: 'y', base: { subject: 'Old subject', body: 'stale' } }),
    ).rejects.toThrow('changed elsewhere');
    expect(set.writes).toEqual([]);
  });
});

describe('draft checks', () => {
  const facts = [{ id: 'f', text: 'Skill: Node.js, Express, ASP.NET. Link: https://github.com/example-dev/helper. Years used: 3' }];
  const check = (body: string, subject = 'A question') =>
    checkDraft({ subject, body, facts, evidence: [], unapprovedSkills: ['Go'], companyDomain: 'https://northwind.example' });

  it('accepts approved links, technology names with dots and the company’s own domain', () => {
    expect(check('I use Node.js/Express and ASP.NET for 3 years: https://github.com/example-dev/helper. I saw northwind.example.')).toEqual({
      blockers: [],
      warnings: [],
    });
  });

  it('flags a skill by whole word only', () => {
    expect(check('Good to talk to Django people').warnings).toEqual([
      'It names technologies that are in no approved fact or source: Django.',
    ]);
    expect(check('I write Go.').warnings).toEqual([expect.stringContaining('Go')]);
  });

  it('flags a placeholder and an unsupplied web address', () => {
    expect(check('Hi [Name], visit evil.com today').warnings).toEqual([
      expect.stringContaining('evil.com'),
      expect.stringContaining('placeholder'),
    ]);
  });
});

describe('facts text', () => {
  it('reads back what it wrote', () => {
    const sections = { used: ['a'], offered: ['b', 'c'], removed: ['d'] };

    expect(parseFacts(formatFacts(sections))).toEqual(sections);
    expect(parseFacts(null)).toEqual({ used: [], offered: [], removed: [] });
  });
});
