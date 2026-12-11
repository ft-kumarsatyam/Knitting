// Runs a candidate (a rule, or a model behind the decision slot) over a golden set and reports how
// often it was right, how well its confidence matches, and what it cost. Nothing here talks to a
// model by itself: the candidate does, so the same runner serves fakes in CI and real models by hand.
import { BudgetStopError } from 'src/ai/budget';
import { type Decider, type DecisionInput, type DecisionTask } from 'src/ai/decide';
import { type Coverage, coverageAt, measure, type Metrics, type Scored } from 'src/ai/evals/metrics';

export type GoldenCase<C extends string = string> = {
  id: string;
  input: DecisionInput;
  label: C;
  // Why this is the right answer, or why the case is hard.
  note?: string;
};

export type GoldenSet<C extends string = string> = {
  id: string;
  task: DecisionTask<C>;
  cases: GoldenCase<C>[];
  // Who chose the right answers. "draft": written for this harness from realistic examples and not
  // yet checked by the owner. "owner": every label was read and confirmed by the owner.
  labels: 'draft' | 'owner';
  // "synthetic": invented to be realistic. "real": taken from the owner's own records.
  origin: 'synthetic' | 'real';
};

export type Answer = { label: string; probabilities: Record<string, number>; costUsd?: number; latencyMs?: number; model?: string };

export type Candidate = {
  name: string;
  // Rules answer with all the probability on one class, so their calibration says nothing.
  kind: 'rules' | 'model';
  decide: (task: DecisionTask, input: DecisionInput) => Promise<Answer>;
};

export const fromDecider = (name: string, decider: Decider): Candidate => ({
  name,
  kind: 'model',
  decide: (task, input) => decider.decide(task, input),
});

export const fromRules = (name: string, rule: (input: DecisionInput) => string): Candidate => ({
  name,
  kind: 'rules',
  decide: async (task, input) => {
    const label = rule(input);

    if (!task.classes.includes(label)) throw new Error(`The rule answered "${label}", which is not a class.`);

    return { label, probabilities: Object.fromEntries(task.classes.map((name) => [name, name === label ? 1 : 0])) };
  },
});

export type CaseResult = { id: string; truth: string; label?: string; confidence?: number; error?: string };

export type EvalReport = {
  set: string;
  taskVersion: string;
  candidate: string;
  kind: Candidate['kind'];
  labels: GoldenSet['labels'];
  origin: GoldenSet['origin'];
  metrics: Metrics;
  coverage: Coverage[];
  costUsd: number;
  meanLatencyMs: number;
  p95LatencyMs: number;
  cases: CaseResult[];
};

export const COVERAGE_THRESHOLDS = [0.6, 0.8, 0.9] as const;

const percentile = (values: number[], share: number) => {
  if (values.length === 0) return 0;

  const sorted = [...values].sort((first, second) => first - second);

  return sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)];
};

export const runEval = async (
  set: GoldenSet,
  candidate: Candidate,
  { concurrency = 4 }: { concurrency?: number } = {},
): Promise<EvalReport> => {
  const results: (CaseResult & { probabilities?: Record<string, number>; costUsd: number; latencyMs?: number })[] = new Array(
    set.cases.length,
  );
  let next = 0;
  let stop: unknown;

  const worker = async () => {
    while (next < set.cases.length && !stop) {
      const index = next++;
      const item = set.cases[index];
      const started = performance.now();

      try {
        const answer = await candidate.decide(set.task, item.input);

        results[index] = {
          id: item.id,
          truth: item.label,
          label: answer.label,
          probabilities: answer.probabilities,
          confidence: answer.probabilities[answer.label],
          costUsd: answer.costUsd ?? 0,
          latencyMs: answer.latencyMs ?? Math.round(performance.now() - started),
        };
      } catch (error) {
        // A spend stop ends the whole run: the rest would only be refused the same way.
        if (error instanceof BudgetStopError) {
          stop = error;

          return;
        }

        results[index] = {
          id: item.id,
          truth: item.label,
          error: (error instanceof Error ? error.message : String(error)).slice(0, 200),
          costUsd: 0,
        };
      }
    }
  };

  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, set.cases.length)) }, worker));

  if (stop) throw stop;

  const scored: Scored[] = results.map((entry) => ({
    truth: entry.truth,
    ...(entry.label ? { label: entry.label, probabilities: entry.probabilities } : {}),
  }));
  const latencies = results.flatMap((entry) => (entry.latencyMs === undefined ? [] : [entry.latencyMs]));

  return {
    set: set.id,
    taskVersion: set.task.version,
    candidate: candidate.name,
    kind: candidate.kind,
    labels: set.labels,
    origin: set.origin,
    metrics: measure(scored, set.task.classes),
    coverage: COVERAGE_THRESHOLDS.map((threshold) => coverageAt(scored, threshold)),
    costUsd: results.reduce((sum, entry) => sum + entry.costUsd, 0),
    meanLatencyMs: latencies.length ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length) : 0,
    p95LatencyMs: percentile(latencies, 0.95),
    cases: results.map(({ id, truth, label, confidence, error }) => ({ id, truth, label, confidence, error })),
  };
};

const pct = (value: number) => `${(value * 100).toFixed(1)}%`;

// A table for people to read, one row per set and candidate.
export const formatReports = (reports: EvalReport[]): string => {
  const rows = reports.map((report) => {
    const { metrics } = report;
    const at80 = report.coverage.find((entry) => entry.threshold === 0.8)!;
    const calibration = report.kind === 'rules' ? ['–', '–', '–'] : [metrics.brier.toFixed(3), metrics.ece.toFixed(3), `${pct(at80.coverage)} / ${pct(at80.accuracy)}`];

    return [
      report.set,
      report.candidate,
      String(metrics.n),
      pct(metrics.accuracy),
      pct(metrics.macroF1),
      ...calibration,
      String(metrics.failed),
      `$${report.costUsd.toFixed(4)}`,
      `${report.meanLatencyMs} / ${report.p95LatencyMs} ms`,
      report.labels === 'owner' ? 'owner' : 'draft',
    ];
  });
  const head = ['Set', 'Candidate', 'n', 'Accuracy', 'Macro F1', 'Brier', 'ECE', 'Kept at 80% (share / right)', 'Failed', 'Cost', 'Latency mean / p95', 'Labels'];

  return [head, head.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');
};
