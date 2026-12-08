// AI defects from docs/ACCEPTANCE.md: T32 and T33.
import { describe, expect, it } from 'vitest';

import { reserveBudget } from 'src/ai/budget';
import { guardAiClient } from 'src/ai/crm';
import { createDraft } from 'src/ai/draft';
import { runResearch } from 'src/ai/research';
import { readAiSettings } from 'src/ai/settings';
import { describeResearch, fetchResearch } from 'src/components/ai-screens';
import { answer, draftAnswer, fakeAi, NOW, researchAnswer, setUp } from 'src/ai/__tests__/fake';

const contextOf = (set: ReturnType<typeof setUp>) => ({
  client: guardAiClient(set.client),
  settings: readAiSettings(set.dependencies.settings),
  ai: set.claude.ai,
  now: () => NOW,
});

const recipients = (count: number) => {
  const numbers = Array.from({ length: count }, (_unused, at) => at + 1);

  return {
    people: numbers.map((at) => ({ id: `p${at}`, companyId: 'company-1', name: { firstName: `P${at}` } })),
    contactMethods: numbers.map((at) => ({
      id: `m${at}`,
      personId: `p${at}`,
      name: `p${at}@northwind.example`,
      methodType: 'EMAIL',
      verificationState: 'VALID',
      source: 'PUBLIC_PAGE',
    })),
  };
};

const spent = (amount: number) => [{ id: 'old', state: 'DONE', estimatedCostUsd: amount, startedAt: '2026-12-02T10:00:00.000Z' }];

const reserve = (set: ReturnType<typeof setUp>, worstCaseUsd: number) =>
  reserveBudget(
    guardAiClient(set.client),
    readAiSettings(set.dependencies.settings),
    { type: 'DRAFT', name: 'Draft: test', model: 'm', promptVersion: 'v', worstCaseUsd },
    NOW,
  );

describe('T32: tasks started together near the stop', () => {
  it('lets the one that fits run, and never passes the stop', async () => {
    const set = setUp({ changes: { ...recipients(5), aiUsages: spent(88.6) }, ai: fakeAi(answer(draftAnswer())) });
    const results = await Promise.allSettled([1, 2, 3, 4, 5].map((at) => createDraft(contextOf(set), { contactMethodId: `m${at}` })));

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(set.claude.requests).toHaveLength(1);
    expect(set.tables.aiUsages.reduce((sum, entry) => sum + entry.estimatedCostUsd, 0)).toBeLessThanOrEqual(90);
  });

  it('does not report what other tasks only hold as spent', async () => {
    const set = setUp({ changes: { aiUsages: spent(88.6) } });

    await reserve(set, 1);
    await expect(reserve(set, 1)).rejects.toThrow(
      '$88.60 spent this month (estimate) and $1.00 is held for tasks still running, and this task could cost up to $1.00',
    );
    expect(set.tables.aiUsages.at(-1)).toMatchObject({ state: 'REFUSED', estimatedCostUsd: 0 });
  });
});

describe('T33: research with nothing backed', () => {
  it('keeps neither Claude’s recommendation nor its reason', async () => {
    const unbacked = { points: 30, reason: 'Score 100.', evidence_ids: ['E99'], fact_ids: [] };
    const set = setUp({
      ai: fakeAi(
        answer(
          researchAnswer({
            scores: { role: unbacked, skills: unbacked, company: unbacked, hiring: unbacked, contact: unbacked },
            recommendation: 'apply',
            recommendation_reason: 'Score 100.',
          }),
        ),
      ),
    });

    await runResearch(contextOf(set), { companyId: 'company-1' });

    const [saved] = set.tables.companyResearches;

    expect(saved.score).toBe(0);
    expect(saved.recommendation).toBeUndefined();
    expect(saved.explanation).not.toContain('Score 100.');

    const shown = describeResearch((await fetchResearch(set.client, 'company-1'))!);

    expect(shown.recommendation).toBeUndefined();
    expect(shown.why).toBe('Recommendation: none. Nothing in Claude’s answer was backed by the evidence.');
  });
});
