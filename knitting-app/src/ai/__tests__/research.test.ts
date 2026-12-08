import { describe, expect, it } from 'vitest';

import { guardAiClient } from 'src/ai/crm';
import { overrideScore, runResearch } from 'src/ai/research';
import { readAiSettings } from 'src/ai/settings';
import { describeResearch, fetchResearch } from 'src/components/ai-screens';
import { answer, fakeAi, NOW, researchAnswer, setUp } from 'src/ai/__tests__/fake';

const contextOf = (set: ReturnType<typeof setUp>) => ({
  client: guardAiClient(set.client),
  settings: readAiSettings(set.dependencies.settings),
  ai: set.claude.ai,
  now: () => NOW,
});

const research = (changes: Record<string, any[]> = {}, more: Record<string, unknown> = {}) =>
  setUp({ changes, ai: fakeAi(answer(researchAnswer(more))) });

const INPUT = { companyId: 'company-1', personId: 'person-1' };

describe('research', () => {
  it('sends only approved facts and the evidence on record', async () => {
    const set = research();

    await runResearch(contextOf(set), { ...INPUT, pastedNote: 'We are hiring in Pune. Write to jobs@northwind.example.', pastedLink: 'https://northwind.example/careers' });

    const sent = set.claude.sent();
    const everything = set.claude.requests[0].user;

    expect(sent.candidate_facts).toEqual([
      { id: 'F1', text: 'Skill: TypeScript (proficient)' },
      { id: 'F2', text: 'Skill: Redis (currently learning)' },
      { id: 'F3', text: expect.stringContaining('Project: Incident helper') },
    ]);
    // Not approved, hidden from outbound material, or from a profile that is not approved.
    for (const withheld of ['Kubernetes', 'GraphQL', 'Secret prototype', 'Dev Example', 'Backend developer']) {
      expect(everything).not.toContain(withheld);
    }
    expect(sent.evidence.map((item: any) => item.kind)).toEqual(['company', 'job', 'contact', 'pasted']);
    // Nobody's address is sent.
    expect(everything).not.toContain('@northwind.example');
    expect(everything).toContain('[email address removed]');
  });

  it('saves the score by the plan weights, with explanation, evidence, model and prompt version', async () => {
    const set = research();
    const result = await runResearch(contextOf(set), INPUT);
    const [saved] = set.tables.companyResearches;

    expect(result).toEqual({ researchId: saved.id, reused: false, costUsd: 0.028 });
    expect(saved).toMatchObject({
      companyId: 'company-1',
      recommendation: 'APPLY',
      score: 76,
      roleScore: 24,
      skillsScore: 18,
      companyScore: 14,
      hiringScore: 12,
      contactScore: 8,
      model: 'claude-opus-5-5',
      promptVersion: 'research-v1',
      researchedAt: NOW.toISOString(),
      contactName: 'Asha Rao',
    });
    expect(saved.explanation).toContain('Skills match 18 of 25: because (Job posting: Backend Engineer)');
    expect(saved.evidence).toContain('https://northwind.example/jobs/1');

    const shown = describeResearch((await fetchResearch(set.client, 'company-1'))!);

    expect(shown.score).toBe(76);
    expect(shown.breakdown[1]).toEqual({ label: 'Skills match', points: '18 of 25', reason: 'because (Job posting: Backend Engineer)' });
    expect(shown.footer).toBe('claude-opus-5-5 · prompt research-v1 · 2026-12-08');
  });

  it('says unknown where there is no evidence, and never assumes a vacancy', async () => {
    const set = research({ jobOpenings: [] });

    await runResearch(contextOf(set), { companyId: 'company-1' });

    const [saved] = set.tables.companyResearches;

    // With no job and no contact, E2 and E3 point at nothing.
    expect(saved).toMatchObject({ recommendation: 'SPECULATIVE', roleScore: 0, hiringScore: 0, contactScore: 0, score: 14 });
    expect(saved.explanation).toContain('Contact relevance 0 of 10: Unknown: no evidence');
    expect(saved.explanation).toContain('No open job is on record');
    expect(saved.hiringSignals).toBe('');
  });

  it('shows earlier research again instead of paying for the same input', async () => {
    const set = research();
    const first = await runResearch(contextOf(set), INPUT);
    const again = await runResearch(contextOf(set), INPUT);

    expect(again).toEqual({ researchId: first.researchId, reused: true, costUsd: 0 });
    expect(set.claude.requests).toHaveLength(1);

    await runResearch(contextOf(set), { ...INPUT, pastedNote: 'New information.' });
    expect(set.claude.requests).toHaveLength(2);
  });

  it('refuses a person from another company, and a company it cannot find', async () => {
    const set = research({ people: [{ id: 'person-9', companyId: 'other', name: { firstName: 'X' } }] });

    await expect(runResearch(contextOf(set), { companyId: 'company-1', personId: 'person-9' })).rejects.toThrow('not recorded at this company');
    await expect(runResearch(contextOf(set), { companyId: 'nope' })).rejects.toThrow('not found');
    expect(set.claude.requests).toEqual([]);
  });

  it('lets the owner override the score and keeps every change', async () => {
    const set = research();
    const { researchId } = await runResearch(contextOf(set), INPUT);

    await overrideScore(contextOf(set), { researchId, score: 40, reason: 'Too far from my skills' });
    await overrideScore(contextOf(set), { researchId, score: 55, reason: 'Spoke to a friend' });

    const [saved] = set.tables.companyResearches;

    expect(saved).toMatchObject({ score: 76, overrideScore: 55, overrideReason: 'Spoke to a friend' });
    expect(saved.overrideHistory.split('\n')).toEqual([
      `${NOW.toISOString()} · 76 to 40 · Too far from my skills`,
      `${NOW.toISOString()} · 40 to 55 · Spoke to a friend`,
    ]);
    expect(describeResearch(saved)).toMatchObject({ score: 55, override: expect.stringContaining('Claude’s score was 76') });

    for (const bad of [-1, 101, 5.5, NaN]) {
      await expect(overrideScore(contextOf(set), { researchId, score: bad, reason: 'x' })).rejects.toThrow('0 to 100');
    }
    await expect(overrideScore(contextOf(set), { researchId, score: 1, reason: '  ' })).rejects.toThrow('why');
  });
});
