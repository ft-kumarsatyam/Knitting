import { describe, expect, it } from 'vitest';

import { budgetStatus, monthStart } from 'src/ai/budget';
import { AiCallError } from 'src/ai/client';
import { estimateCostUsd, worstCaseCostUsd } from 'src/ai/cost';
import { guardAiClient } from 'src/ai/crm';
import { createDraft } from 'src/ai/draft';
import { runResearch } from 'src/ai/research';
import { AI_VARIABLES, readAiSettings } from 'src/ai/settings';
import { describeAiStatus } from 'src/components/ai-screens';
import { answer, draftAnswer, fakeAi, KEY, NOW, setUp, usage } from 'src/ai/__tests__/fake';

const contextOf = (set: ReturnType<typeof setUp>) => ({
  client: guardAiClient(set.client),
  settings: readAiSettings(set.dependencies.settings),
  ai: set.claude.ai,
  now: () => NOW,
});

const spent = (amount: number, more: object = {}) => ({
  aiUsages: [{ id: 'old', estimatedCostUsd: amount, startedAt: '2026-12-02T10:00:00.000Z', ...more }],
});

const draft = (set: ReturnType<typeof setUp>) => createDraft(contextOf(set), { contactMethodId: 'method-1' });

describe('cost', () => {
  it('is worked out from the tokens at the price of the model that answered', () => {
    expect(estimateCostUsd([usage()])).toBeCloseTo((3000 * 4 + 800 * 20) / 1_000_000, 10);
    expect(estimateCostUsd([usage('claude-opus-4-8')])).toBeCloseTo((3000 * 5 + 800 * 25) / 1_000_000, 10);
    expect(
      estimateCostUsd([{ model: 'claude-opus-5-5', inputTokens: 0, outputTokens: 0, cacheReadTokens: 1e6, cacheWriteTokens: 1e6 }]),
    ).toBeCloseTo(5.2, 10);
    // An unlisted model is counted high.
    expect(estimateCostUsd([usage('claude-something-new')])).toBeGreaterThan(estimateCostUsd([usage('claude-opus-4-8')]));
  });

  it('reserves more than a task can cost, counting a second attempt after a fallback', () => {
    expect(worstCaseCostUsd(10_000, 16_000)).toBeGreaterThan((10_000 * 4 + 16_000 * 20) / 1_000_000 * 2);
  });

  it('records model, tokens, prompt version and cost for each task', async () => {
    const set = setUp();

    await draft(set);

    expect(set.tables.aiUsages).toEqual([
      expect.objectContaining({
        name: 'Draft: Asha Rao',
        taskType: 'DRAFT',
        state: 'DONE',
        model: 'claude-opus-5-5',
        promptVersion: 'draft-v1',
        inputTokens: 3000,
        outputTokens: 800,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        estimatedCostUsd: 0.028,
        startedAt: NOW.toISOString(),
      }),
    ]);
    expect(set.tables.outreachMessages[0]).toMatchObject({ model: 'claude-opus-5-5', promptVersion: 'draft-v1' });
  });
});

describe('budget', () => {
  it('counts the calendar month in India', () => {
    expect(monthStart(new Date('2026-12-08T00:00:00Z')).toISOString()).toBe('2026-11-30T18:30:00.000Z');
    // 30 November 18:30 UTC is already 1 December there.
    expect(monthStart(new Date('2026-11-30T18:30:00Z')).toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(monthStart(new Date('2026-11-30T18:29:59Z')).toISOString()).toBe('2026-10-31T18:30:00.000Z');
  });

  it('warns from the soft alert and still works', async () => {
    const set = setUp({ changes: spent(70) });
    const status = await budgetStatus(set.client, readAiSettings(set.dependencies.settings), NOW);

    expect(status).toMatchObject({ spentUsd: 70, alert: true, stopped: false });
    expect(describeAiStatus({ ...status, hasKey: true, model: 'm' })).toMatchObject({
      warning: 'AI spending has passed your alert of $70.',
      blocked: undefined,
    });
    await draft(set);
    expect(set.tables.outreachMessages).toHaveLength(1);
  });

  it.each([90, 89.9, 200])('stops before calling Claude with $%s already spent', async (amount) => {
    const set = setUp({ changes: spent(amount) });

    await expect(draft(set)).rejects.toThrow('AI budget stop is reached');
    await expect(runResearch(contextOf(set), { companyId: 'company-1' })).rejects.toThrow('Nothing was sent to Claude');
    expect(set.claude.requests).toEqual([]);
    expect(set.tables.outreachMessages).toEqual([]);
    // The refusal is on record and adds nothing.
    expect(set.tables.aiUsages.slice(1).map((entry) => [entry.state, entry.estimatedCostUsd])).toEqual([
      ['REFUSED', 0],
      ['REFUSED', 0],
    ]);
  });

  it('never lets the estimate pass the stop, also when tasks start together', async () => {
    const set = setUp({
      changes: {
        ...spent(88.5),
        people: [1, 2, 3].map((at) => ({ id: `p${at}`, companyId: 'company-1', name: { firstName: `P${at}` } })),
        contactMethods: [1, 2, 3].map((at) => ({
          id: `m${at}`,
          personId: `p${at}`,
          name: `p${at}@northwind.example`,
          methodType: 'EMAIL',
          verificationState: 'VALID',
          source: 'PUBLIC_PAGE',
        })),
      },
    });

    await Promise.allSettled([1, 2, 3].map((at) => createDraft(contextOf(set), { contactMethodId: `m${at}` })));

    const total = set.tables.aiUsages.reduce((sum, entry) => sum + entry.estimatedCostUsd, 0);

    expect(total).toBeLessThanOrEqual(90);
    expect(set.claude.requests.length).toBeLessThan(3);
  });

  it('can be set by the owner, and a stop of 0 turns AI off', async () => {
    const set = setUp({
      changes: spent(10),
      settings: { [AI_VARIABLES.apiKey]: KEY, [AI_VARIABLES.softAlert]: '5', [AI_VARIABLES.hardStop]: '0' },
    });

    await expect(draft(set)).rejects.toThrow('The stop is $0');
    expect(set.claude.requests).toEqual([]);
  });

  it('stops when a limit cannot be read, instead of assuming one', async () => {
    const set = setUp({ settings: { [AI_VARIABLES.apiKey]: KEY, [AI_VARIABLES.hardStop]: '$90' } });

    await expect(draft(set)).rejects.toThrow('KNITTING_AI_HARD_STOP_USD is not an amount');
    expect(set.claude.requests).toEqual([]);
  });

  it('counts deleted usage records, and not last month', async () => {
    const set = setUp({
      changes: {
        aiUsages: [
          { id: 'deleted', estimatedCostUsd: 95, startedAt: '2026-12-02T10:00:00.000Z', deletedAt: NOW.toISOString() },
          { id: 'november', estimatedCostUsd: 40, startedAt: '2026-11-20T10:00:00.000Z' },
        ],
      },
    });

    expect((await budgetStatus(set.client, readAiSettings({}), NOW)).spentUsd).toBe(95);
    await expect(draft(set)).rejects.toThrow('AI budget stop');
  });

  it('costs nothing when the API certainly did no work', async () => {
    const set = setUp({ ai: fakeAi(new AiCallError('Claude refused the API key.', 'no')) });

    await expect(draft(set)).rejects.toThrow('refused the API key');
    expect(set.tables.aiUsages[0]).toMatchObject({ state: 'FAILED', estimatedCostUsd: 0 });
  });

  it.each([new AiCallError('Claude did not answer in time.', 'maybe'), new Error('socket hang up')])(
    'keeps the whole estimate counted when the outcome is unknown',
    async (failure) => {
      const set = setUp({ ai: fakeAi(failure) });

      await expect(draft(set)).rejects.toThrow('Claude');
      expect(set.tables.aiUsages[0].state).toBe('UNKNOWN');
      expect(set.tables.aiUsages[0].estimatedCostUsd).toBeGreaterThan(0.5);
      expect(set.tables.outreachMessages).toEqual([]);
    },
  );

  it.each([
    ['refusal', 'declined'],
    ['max_tokens', 'cut off'],
  ])('saves nothing after %s, and counts what it used', async (stopReason, words) => {
    const set = setUp({ ai: fakeAi(answer(draftAnswer(), { stopReason })) });

    await expect(draft(set)).rejects.toThrow(words);
    expect(set.tables.aiUsages[0]).toMatchObject({ state: 'DONE', estimatedCostUsd: 0.028 });
    expect(set.tables.outreachMessages).toEqual([]);
  });

  it('saves nothing from an answer it cannot read', async () => {
    const set = setUp({ ai: fakeAi(answer('Here is your draft: hello')) });

    await expect(draft(set)).rejects.toThrow('could not be read');
    expect(set.tables.outreachMessages).toEqual([]);
  });
});
