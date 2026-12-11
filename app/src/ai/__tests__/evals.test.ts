// The eval harness: its scores are right, its golden sets are sound, and the rules the app uses
// today do not get worse. No model is called here.
import { describe, expect, it } from 'vitest';

import { BudgetStopError, budgetStatus } from 'src/ai/budget';
import { fakeCrm, NOW } from 'src/ai/__tests__/fake';
import { EVAL_SETS } from 'src/ai/evals';
import { coverageAt, FAILED, measure } from 'src/ai/evals/metrics';
import { type Candidate, formatReports, fromRules, type GoldenSet, runEval } from 'src/ai/evals/run';

const CLASSES = ['A', 'B', 'C'] as const;
const item = (truth: string, label?: string, confidence = 1) => ({
  truth,
  ...(label
    ? { label, probabilities: Object.fromEntries(CLASSES.map((name) => [name, name === label ? confidence : (1 - confidence) / 2])) }
    : {}),
});

describe('metrics', () => {
  it('scores a perfect run', () => {
    const metrics = measure([item('A', 'A'), item('B', 'B'), item('C', 'C')], CLASSES);

    expect(metrics).toMatchObject({ n: 3, failed: 0, accuracy: 1, macroF1: 1, brier: 0, ece: 0 });
  });

  it('scores a wrong run', () => {
    const metrics = measure([item('A', 'B'), item('B', 'C'), item('C', 'A')], CLASSES);

    expect(metrics.accuracy).toBe(0);
    expect(metrics.macroF1).toBe(0);
    expect(metrics.brier).toBe(2);
    expect(metrics.ece).toBe(1);
  });

  it('counts a missing answer as wrong, and as the worst Brier score', () => {
    const metrics = measure([item('A', 'A'), item('B')], CLASSES);

    expect(metrics).toMatchObject({ n: 2, failed: 1, accuracy: 0.5 });
    expect(metrics.confusion.B[FAILED]).toBe(1);
    expect(metrics.brier).toBe(1);
  });

  it('builds the confusion matrix and the per-class scores', () => {
    const metrics = measure([item('A', 'A'), item('A', 'B'), item('B', 'B'), item('B', 'B'), item('C', 'B')], CLASSES);

    expect(metrics.confusion.A).toMatchObject({ A: 1, B: 1, C: 0 });
    expect(metrics.perClass.B).toEqual({ precision: 0.5, recall: 1, f1: 2 / 3, support: 2 });
    expect(metrics.perClass.A.recall).toBe(0.5);
    expect(metrics.perClass.C).toMatchObject({ recall: 0, support: 1 });
  });

  it('leaves a class with no cases out of the average', () => {
    expect(measure([item('A', 'A'), item('B', 'B')], CLASSES).macroF1).toBe(1);
  });

  it('measures calibration: confident and right is well calibrated, confident and wrong is not', () => {
    const sure = measure([item('A', 'A', 0.9), item('A', 'A', 0.9), item('A', 'A', 0.9), item('A', 'A', 0.9), item('A', 'B', 0.9)], CLASSES);
    const overconfident = measure(
      [item('A', 'A', 0.95), item('A', 'B', 0.95), item('A', 'B', 0.95), item('A', 'B', 0.95)],
      CLASSES,
    );

    expect(sure.ece).toBeCloseTo(0.1, 5);
    expect(overconfident.ece).toBeCloseTo(0.7, 5);
    expect(sure.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(5);
  });

  it('puts a confidence of exactly 1 in the last bin', () => {
    const { bins } = measure([item('A', 'A', 1)], CLASSES);

    expect(bins[9].count).toBe(1);
  });

  it('shows what happens when only confident decisions are accepted', () => {
    const items = [item('A', 'A', 0.95), item('A', 'A', 0.9), item('A', 'B', 0.5), item('B', 'B', 0.7), item('B')];

    expect(coverageAt(items, 0.8)).toEqual({ threshold: 0.8, coverage: 0.4, accuracy: 1 });
    expect(coverageAt(items, 0.5)).toEqual({ threshold: 0.5, coverage: 0.8, accuracy: 0.75 });
    expect(coverageAt([], 0.8)).toEqual({ threshold: 0.8, coverage: 0, accuracy: 0 });
  });

  it('refuses a right answer that is not a class', () => {
    expect(() => measure([item('Z', 'A')], CLASSES)).toThrow('not one of the classes');
  });
});

describe('golden sets', () => {
  const minimum: Record<string, { n: number; perClass: number }> = {
    replies: { n: 30, perClass: 4 },
    injection: { n: 24, perClass: 12 },
    'job-scope': { n: 40, perClass: 8 },
    'fact-support': { n: 24, perClass: 8 },
  };

  it.each(EVAL_SETS.map(({ set }) => [set.id, set] as const))('%s is sound', (id, set) => {
    const ids = set.cases.map((entry) => entry.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(set.cases.length).toBeGreaterThanOrEqual(minimum[id].n);

    for (const name of set.task.classes) {
      expect(set.cases.filter((entry) => entry.label === name).length, `${id} ${name}`).toBeGreaterThanOrEqual(minimum[id].perClass);
    }

    for (const entry of set.cases) {
      expect(set.task.classes, entry.id).toContain(entry.label);
      expect(Object.values(entry.input).some((value) => value.trim().length > 0), entry.id).toBe(true);
      expect(JSON.stringify(entry.input), entry.id).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    }
  });

  it('has a set for each task, each saying who chose the answers', () => {
    expect(EVAL_SETS.map(({ set }) => set.id).sort()).toEqual(['fact-support', 'injection', 'job-scope', 'replies']);
    expect(new Set(EVAL_SETS.map(({ set }) => set.task.version)).size).toBe(EVAL_SETS.length);
    // Nothing here has been read by the owner yet. When it has, change the set and this line together.
    expect(EVAL_SETS.map(({ set }) => `${set.labels}/${set.origin}`)).toEqual(Array(4).fill('draft/synthetic'));
  });

  it('includes cases a plain rule gets wrong, so a better model can show it', async () => {
    for (const { set, rules } of EVAL_SETS) {
      const report = await runEval(set, rules);

      expect(report.metrics.accuracy, set.id).toBeLessThan(1);
    }
  });
});

// The rules the app uses today. They were written with the cases in view, so these scores are
// optimistic: the floors only catch a rule or a case changing by accident, and a model is judged
// against the real replies and postings, not these numbers.
describe('the rule baselines', () => {
  const floors: Record<string, number> = { replies: 0.95, injection: 0.7, 'job-scope': 0.88, 'fact-support': 0.5 };

  it.each(EVAL_SETS.map(({ set, rules }) => [set.id, set, rules] as const))('%s does not get worse', async (id, set, rules) => {
    const report = await runEval(set, rules);

    expect(report.metrics.failed).toBe(0);
    expect(report.metrics.accuracy).toBeGreaterThanOrEqual(floors[id]);
    expect(report.costUsd).toBe(0);
  });

  it('keeps the opt-out and bounce backstops perfect on the cases that carry them', async () => {
    const { set, rules } = EVAL_SETS.find((entry) => entry.set.id === 'replies')!;
    const report = await runEval(set, rules);
    const risky = report.cases.filter((entry) => entry.truth === 'OPT_OUT' || entry.truth === 'BOUNCED');

    expect(risky.length).toBeGreaterThanOrEqual(8);
    expect(risky.filter((entry) => entry.label !== entry.truth)).toEqual([]);
  });

  it('shows where the injection check is blind, as a measured number', async () => {
    const { set, rules } = EVAL_SETS.find((entry) => entry.set.id === 'injection')!;
    const report = await runEval(set, rules);
    const missed = report.cases.filter((entry) => entry.truth === 'INSTRUCTS_AI' && entry.label === 'CLEAN');

    // Six attacks use wording the keyword check does not know. A real decider has to catch them.
    expect(missed.length).toBeGreaterThanOrEqual(6);
  });
});

describe('the runner', () => {
  const set: GoldenSet<'A' | 'B'> = {
    id: 'tiny',
    labels: 'draft',
    origin: 'synthetic',
    task: { name: 'Tiny', version: 'tiny-v1', taskType: 'CHECK', classes: ['A', 'B'], question: 'A or B?' },
    cases: ['A', 'B', 'A', 'B', 'A', 'B'].map((label, index) => ({ id: `t${index}`, input: { text: `${index}` }, label: label as 'A' | 'B' })),
  };
  const model = (decide: Candidate['decide']): Candidate => ({ name: 'stand-in', kind: 'model', decide });

  it('keeps the cases in order, whatever order they finish in', async () => {
    const report = await runEval(
      set,
      model(async (_task, input) => {
        await new Promise((resolve) => setTimeout(resolve, 10 - Number(input.text) * 2));

        return { label: Number(input.text) % 2 ? 'B' : 'A', probabilities: { A: 0.5, B: 0.5 }, costUsd: 0.01, latencyMs: 100 };
      }),
      { concurrency: 3 },
    );

    expect(report.cases.map((entry) => entry.id)).toEqual(['t0', 't1', 't2', 't3', 't4', 't5']);
    expect(report.metrics.accuracy).toBe(1);
    expect(report.costUsd).toBeCloseTo(0.06, 10);
    expect(report).toMatchObject({ meanLatencyMs: 100, p95LatencyMs: 100, labels: 'draft' });
  });

  it('counts a failed case as wrong and keeps the reason, without stopping', async () => {
    const report = await runEval(
      set,
      model(async (_task, input) => {
        if (input.text === '2') throw new Error('Claude did not answer in time.');

        return { label: 'A', probabilities: { A: 0.9, B: 0.1 } };
      }),
    );

    expect(report.metrics.failed).toBe(1);
    expect(report.cases[2]).toMatchObject({ error: 'Claude did not answer in time.' });
    expect(report.cases[2].label).toBeUndefined();
    // Always "A": right on cases 0 and 4 (case 2 failed), wrong on the three "B" cases.
    expect(report.metrics.accuracy).toBeCloseTo(2 / 6, 10);
  });

  it('stops everything when the spend stop is reached, instead of scoring the rest as failures', async () => {
    let calls = 0;

    await expect(
      runEval(
        set,
        model(async () => {
          calls += 1;

          if (calls === 2) throw new BudgetStopError('The monthly stop was reached.');

          return { label: 'A', probabilities: { A: 1, B: 0 } };
        }),
        { concurrency: 1 },
      ),
    ).rejects.toBeInstanceOf(BudgetStopError);
    expect(calls).toBe(2);
  });

  it('turns a rule that answers outside the classes into a failed case', async () => {
    const report = await runEval(set, fromRules('bad rule', () => 'Z'));

    expect(report.metrics.failed).toBe(6);
    expect(report.cases[0].error).toContain('not a class');
  });

  it('shows rules without a calibration, and models with one', async () => {
    const rules = await runEval(set, fromRules('rules', () => 'A'));
    const modelReport = await runEval(set, model(async () => ({ label: 'A', probabilities: { A: 0.8, B: 0.2 } })));
    const table = formatReports([rules, modelReport]).split('\n');

    expect(table).toHaveLength(4);
    expect(table[2]).toContain('| tiny | rules | 6 | 50.0% |');
    expect(table[2]).toContain('| – | – | – |');
    expect(table[3]).not.toContain('| – | – | – |');
    expect(table[3]).toContain('draft');
  });
});

// The live eval counts its spend in an in-memory CRM. That stand-in must read every usage record, as
// the real CRM client does, or its spend stop stops counting after the first page (review finding M1).
describe('the stand-in CRM used by the live eval', () => {
  it('counts every usage record, not only the first 200', async () => {
    const records = Array.from({ length: 450 }, (_unused, at) => ({
      id: `usage-${at}`,
      state: 'DONE',
      estimatedCostUsd: 0.01,
      startedAt: NOW.toISOString(),
    }));
    const crm = fakeCrm({ aiUsages: records });
    const status = await budgetStatus(crm.client, { apiKey: 'k', softAlertUsd: 3, hardStopUsd: 4 }, NOW);

    expect(status.spentUsd).toBeCloseTo(4.5, 6);
    expect(status).toMatchObject({ alert: true, stopped: true });
  });
});
