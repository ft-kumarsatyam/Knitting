// The path a screen takes: api.ts, then the route's handler, then the CRM and a fake Claude.
import { STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';
import { describe, expect, it, vi } from 'vitest';

import { createAiApi, type RestPoster } from 'src/ai/api';
import aiRoute from 'src/ai/ai-route.logic-function';
import { handleAiRequest } from 'src/ai/handle-request';
import { AI_VARIABLES, KEY_HELP } from 'src/ai/settings';
import application from 'src/application.config';
import { OBJECT_IDS } from 'src/constants/universal-identifiers';
import applicationRole from 'src/roles/function.role';
import { answer, draftAnswer, fakeAi, KEY, researchAnswer, setUp } from 'src/ai/__tests__/fake';

const apiFor = (set: ReturnType<typeof setUp>, userWorkspaceId: string | null = 'user-1') => {
  const rest: RestPoster = {
    post: async (path: string, body?: unknown) => {
      expect(path).toBe('/s/knitting/ai');

      return handleAiRequest({ userWorkspaceId, body: JSON.parse(JSON.stringify(body)) }, set.dependencies) as any;
    },
  };

  return createAiApi(rest);
};

describe('AI route', () => {
  it('needs a signed-in person, so no API key can spend credit or write a draft', async () => {
    const set = setUp();
    const api = apiFor(set, null);

    await expect(api.draft({ contactMethodId: 'method-1' }, [])).rejects.toThrow('signed-in person');
    await expect(api.status()).rejects.toThrow('signed-in person');
    expect(set.claude.requests).toEqual([]);
    expect(set.writes).toEqual([]);
    expect((aiRoute.config as any).httpRouteTriggerSettings.isAuthRequired).toBe(true);
    expect(aiRoute.success).toBe(true);
  });

  it('works without a key: status, choosing facts, saving and overriding; research and drafting say how to add one', async () => {
    const createAi = vi.fn();
    const set = setUp({
      settings: {},
      changes: {
        outreachMessages: [{ id: 'draft-1', subject: 'Hello', body: 'Hi', contactMethodId: 'method-1', draftVersion: 1 }],
        companyResearches: [{ id: 'research-1', companyId: 'company-1', score: 50 }],
      },
    });

    set.dependencies.createAi = createAi;

    const api = apiFor(set);

    expect(await api.status()).toMatchObject({ hasKey: false, spentUsd: 0, softAlertUsd: 70, hardStopUsd: 90 });
    expect((await api.companyContext('company-1')).contacts).toHaveLength(1);
    expect((await api.prepareDraft({ draftId: 'draft-1' })).facts.length).toBeGreaterThan(0);
    await api.saveDraft('draft-1', { subject: 'Hello', body: 'Hi Asha' }, { subject: 'Hello', body: 'Hi' });
    await api.overrideScore('research-1', 70, 'I know the team');
    await expect(api.research({ companyId: 'company-1' })).rejects.toThrow(KEY_HELP.slice(0, 100));
    await expect(api.draft({ contactMethodId: 'method-1' }, [])).rejects.toThrow('Claude is not set up');
    expect(createAi).not.toHaveBeenCalled();
    expect(set.tables.aiUsages).toEqual([]);
  });

  it('declares the key as a secret with no value, and the limits as plain settings of 70 and 90', () => {
    const variables = (application.config as any).applicationVariables;

    expect(application.success).toBe(true);
    expect(variables[AI_VARIABLES.apiKey]).toMatchObject({ isSecret: true });
    expect(variables[AI_VARIABLES.apiKey].value).toBeUndefined();
    expect(variables[AI_VARIABLES.softAlert]).toMatchObject({ isSecret: false, value: '70' });
    expect(variables[AI_VARIABLES.hardStop]).toMatchObject({ isSecret: false, value: '90' });
  });

  it('never puts the key in an error', async () => {
    const set = setUp();

    set.dependencies.createAi = () => {
      throw new Error(`bad key ${KEY} was refused`);
    };

    const response = await handleAiRequest({ userWorkspaceId: 'user-1', body: { action: 'status' } }, set.dependencies);

    expect(response).toEqual({ ok: false, error: 'bad key [key] was refused' });
  });

  it('only reads and writes what the app role allows', async () => {
    const set = setUp({ ai: fakeAi(answer(researchAnswer()), answer(draftAnswer())) });
    const api = apiFor(set);
    const { researchId } = await api.research({ companyId: 'company-1', personId: 'person-1' });

    await api.status();
    await api.companyContext('company-1');
    await api.overrideScore(researchId, 60, 'reason');
    await api.prepareDraft({ contactMethodId: 'method-1' });

    const { draftId } = await api.draft({ contactMethodId: 'method-1' }, []);
    const draft = set.tables.outreachMessages[0];

    await api.saveDraft(draftId, { subject: 'New', body: draft.body }, { subject: draft.subject, body: draft.body });

    const ids: Record<string, string> = {
      companies: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
      people: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
      contactMethods: OBJECT_IDS.contactMethod,
      jobOpenings: OBJECT_IDS.jobOpening,
      outreachMessages: OBJECT_IDS.outreachMessage,
      campaignContacts: OBJECT_IDS.campaignContact,
      companyResearches: OBJECT_IDS.companyResearch,
      aiUsages: OBJECT_IDS.aiUsage,
      candidateProfiles: OBJECT_IDS.candidateProfile,
      candidateSkills: OBJECT_IDS.candidateSkill,
      candidateProjects: OBJECT_IDS.candidateProject,
      candidateExperiences: OBJECT_IDS.candidateExperience,
      candidateEducations: OBJECT_IDS.candidateEducation,
    };
    const permissions = (applicationRole.config as any).recordsPermissions.objects;
    const permission = (plural: string) => permissions.find((entry: any) => entry.objectUniversalIdentifier === ids[plural]);

    for (const plural of set.reads) expect(permission(plural)?.canReadAllRecords, `read ${plural}`).toBe(true);

    expect([...new Set(set.writes.map((write) => write.name))].sort()).toEqual(
      ['createAiUsage', 'createCompanyResearch', 'createOutreachMessage', 'updateAiUsage', 'updateCompanyResearch', 'updateOutreachMessage'],
    );
    for (const plural of ['aiUsages', 'companyResearches', 'outreachMessages']) {
      expect(permission(plural)?.canUpdateAllRecords).toBe(true);
    }
    expect((applicationRole.config as any).permissionFlags ?? []).toEqual([]);
  });

  it('gives the AI objects and the new read-only profile entries nothing beyond what is used', () => {
    const permissions = (applicationRole.config as any).recordsPermissions.objects;
    const of = (id: string) => permissions.find((entry: any) => entry.objectUniversalIdentifier === id);

    expect(of(OBJECT_IDS.candidateExperience)).toMatchObject({ canReadAllRecords: true, canUpdateAllRecords: false });
    expect(of(OBJECT_IDS.candidateEducation)).toMatchObject({ canReadAllRecords: true, canUpdateAllRecords: false });
    expect(of(OBJECT_IDS.campaignContact)).toMatchObject({ canUpdateAllRecords: false });
    expect(permissions.some((entry: any) => entry.canSoftDeleteAllRecords || entry.canDestroyAllRecords)).toBe(false);
    expect((applicationRole.config as any).recordsPermissions.canReadAllRecords).toBe(false);
    expect((applicationRole.config as any).recordsPermissions.canUpdateAllRecords).toBe(false);
    expect((applicationRole.config as any).canUpdateAllSettings).toBe(false);
  });
});
