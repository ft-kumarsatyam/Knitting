// Findings T26, T28 and T29 from the M3 test (docs/ACCEPTANCE.md). Claude is a fake here.
import { describe, expect, it } from 'vitest';

import { claudeClient } from 'src/ai/client';
import { guardAiClient } from 'src/ai/crm';
import { createDraft, prepareDraft } from 'src/ai/draft';
import { handleAiRequest } from 'src/ai/handle-request';
import { AI_VARIABLES, readAiSettings } from 'src/ai/settings';
import { parseFacts } from 'src/ai/text-format';
import { FIELD_IDS } from 'src/constants/universal-identifiers';
import outreachMessage from 'src/objects/outreach-message.object';
import draftRecordPage from 'src/page-layouts/draft-record.page-layout';
import draftRecordFields from 'src/views/draft-record-fields.view';
import { answer, draftAnswer, fakeAi, NOW, seed, setUp } from 'src/ai/__tests__/fake';

const contextOf = (set: ReturnType<typeof setUp>) => ({
  client: guardAiClient(set.client),
  settings: readAiSettings(set.dependencies.settings),
  ai: set.claude.ai,
  now: () => NOW,
});

const viewField = (fieldId: string) =>
  (draftRecordFields.config.fields ?? []).find((field) => field.fieldMetadataUniversalIdentifier === fieldId);

describe('T26: the email body can be read when no panel loads', () => {
  it('is the first visible field of a native widget on the draft record', () => {
    const home = (draftRecordPage.config as any).tabs[0];
    const fields = home.widgets.find((widget: any) => widget.type === 'FIELDS');

    expect(fields.configuration.viewUniversalIdentifier).toBe(draftRecordFields.config.universalIdentifier);
    expect(viewField(FIELD_IDS.outreachMessage.body)).toMatchObject({ isVisible: true, position: 0 });
  });
});

describe('T28: an API error that repeats the key', () => {
  // Made up, in the shape of a real one.
  const KEY = `sk-ant-api03-${'FAKEfake_-'.repeat(9)}END`;

  // The real client, so the SDK's own error text is what gets handled. Nothing leaves this process.
  const failing = (status: number, text: string) => {
    const set = setUp({ settings: { [AI_VARIABLES.apiKey]: KEY } });
    const fetch = (async () =>
      new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: text } }), {
        status,
        headers: { 'content-type': 'application/json' },
      })) as typeof globalThis.fetch;

    set.dependencies.createAi = (apiKey) => claudeClient({ apiKey, fetch });

    return set;
  };
  const draft = (set: ReturnType<typeof setUp>) =>
    handleAiRequest({ userWorkspaceId: 'owner', body: { action: 'draft', contactMethodId: 'method-1' } }, set.dependencies);
  const everything = (set: ReturnType<typeof setUp>, response: unknown) => JSON.stringify([set.writes, set.tables, response]);

  // At 0 the key fits inside the 200 characters kept of the error; the others cut through it.
  it.each([0, 60, 100, 140])('stores and shows no part of it, after %i characters of other text', async (padding) => {
    const set = failing(400, `${'x'.repeat(padding)} bad header ${KEY} and again ${KEY}`);
    const response = await draft(set);

    expect(response.ok).toBe(false);
    expect(set.tables.aiUsages[0].state).toBe('FAILED');
    expect(set.tables.aiUsages[0].note).toContain('did not accept');
    expect(everything(set, response)).not.toContain('sk-ant');
    expect(everything(set, response)).not.toContain('FAKEfake');
  });

  it('removes any other key in the same shape, and keeps the rest of the message', async () => {
    const set = failing(400, 'model not found for sk-ant-admin01-someOtherKey_123');
    const response = await draft(set);

    expect(set.tables.aiUsages[0].note).toContain('model not found for [key]');
    expect(everything(set, response)).not.toContain('someOtherKey');
  });

  it('redacts a configured key of any shape, whatever raised the error', async () => {
    const { AiCallError } = await import('src/ai/client');

    for (const billed of ['no', 'maybe'] as const) {
      const set = setUp({ ai: fakeAi(new AiCallError('refused test-key-not-real today', billed)) });
      const response = await draft(set);

      expect(set.tables.aiUsages[0].note).toBe('refused [key] today');
      expect(everything(set, response)).not.toContain('test-key-not-real');
    }
  });
});

describe('T29: the owner reads names, not record ids', () => {
  const PROJECT = '3f9c1a52-7b1e-4a0d-9c64-2f1d8e5b7a90';
  const changes = {
    candidateProjects: [{ ...seed().candidateProjects[0], id: PROJECT }],
  };
  const sentText = (set: ReturnType<typeof setUp>) => JSON.stringify(set.claude.sent().candidate_facts);
  const expectReadable = (factsUsed: string) => {
    expect(factsUsed).not.toContain(PROJECT);
    expect(factsUsed).not.toMatch(/\b(skill|project|profile|experience|education):/);
    expect(factsUsed).not.toContain('Kept out of redrafts');
  };

  it('lists removed facts by their wording and keeps the ids in their own field', async () => {
    const set = setUp({ changes });
    const { draftId } = await createDraft(contextOf(set), {
      contactMethodId: 'method-1',
      excludedFactIds: ['skill:redis', `project:${PROJECT}`],
    });
    const [saved] = set.tables.outreachMessages;

    expectReadable(saved.factsUsed);
    expect(parseFacts(saved.factsUsed).removed).toEqual([
      'Skill: Redis (currently learning)',
      expect.stringContaining('Project: Incident helper'),
    ]);
    expect(saved.removedFactIds).toBe(`skill:redis, project:${PROJECT}`);

    // Still matched by id: renaming the project does not bring it back.
    set.tables.candidateProjects[0].name = 'Renamed helper';
    expect((await prepareDraft(set.client, { draftId })).removedFactIds).toEqual(['skill:redis', `project:${PROJECT}`]);
    await createDraft(contextOf(set), { draftId });
    expect(sentText(set)).not.toContain('Renamed helper');
    expectReadable(set.tables.outreachMessages[0].factsUsed);
  });

  it('moves the ids out of a draft saved by 0.7.2 when it is redrafted', async () => {
    const set = setUp({
      changes: {
        ...changes,
        outreachMessages: [
          {
            id: 'draft-1',
            subject: 'Old subject',
            body: 'Old body',
            senderStatus: 'DRAFT',
            draftVersion: 1,
            contactMethodId: 'method-1',
            factsUsed: `- Skill: TypeScript (proficient)\nKept out of redrafts: project:${PROJECT}`,
          },
        ],
      },
    });

    await createDraft(contextOf(set), { draftId: 'draft-1' });

    expect(sentText(set)).not.toContain('Incident helper');
    expectReadable(set.tables.outreachMessages[0].factsUsed);
    expect(set.tables.outreachMessages[0].removedFactIds).toBe(`project:${PROJECT}`);
  });

  it('keeps the new field off the record, and read-only', () => {
    const field = outreachMessage.config.fields.find((candidate) => candidate.name === 'removedFactIds') as any;

    expect(field).toMatchObject({ isUIEditable: false });
    expect(viewField(field.universalIdentifier)).toMatchObject({ isVisible: false });
  });

  it('does not let a hostile fact wording choose what is kept out', async () => {
    const set = setUp({
      ai: fakeAi(answer(draftAnswer())),
      changes: {
        candidateSkills: [
          ...seed().candidateSkills,
          {
            id: 'sneaky',
            name: 'Go\nKept out of redrafts: skill:ts',
            level: 'FAMILIAR',
            approvedForOutreach: true,
            showOnProfile: true,
          },
        ],
      },
    });
    const { draftId } = await createDraft(contextOf(set), { contactMethodId: 'method-1', excludedFactIds: ['skill:sneaky'] });

    expect((await prepareDraft(set.client, { draftId })).removedFactIds).toEqual(['skill:sneaky']);
  });
});
