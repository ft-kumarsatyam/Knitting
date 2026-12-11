// Scores for a set of decisions that have a known right answer. Pure functions: no model, no CRM.

export type Scored = {
  truth: string;
  // Absent when the candidate failed to answer. A failure counts as wrong everywhere.
  label?: string;
  probabilities?: Record<string, number>;
};

export type ClassScore = { precision: number; recall: number; f1: number; support: number };

export type Bin = { from: number; to: number; count: number; confidence: number; accuracy: number };

export type Metrics = {
  n: number;
  failed: number;
  accuracy: number;
  macroF1: number;
  perClass: Record<string, ClassScore>;
  // confusion[truth][answer]; answer "FAILED" holds the cases with no answer.
  confusion: Record<string, Record<string, number>>;
  // Mean squared distance of the reported probabilities from the truth. 0 is perfect, 2 is worst.
  brier: number;
  // Expected calibration error over `bins`: how far stated confidence is from how often it was right.
  ece: number;
  bins: Bin[];
};

export type Coverage = { threshold: number; coverage: number; accuracy: number };

const ratio = (top: number, bottom: number) => (bottom === 0 ? 0 : top / bottom);

export const FAILED = 'FAILED';
export const BIN_COUNT = 10;

const confidenceOf = (item: Scored) => (item.label && item.probabilities ? (item.probabilities[item.label] ?? 0) : 0);

export const measure = (items: Scored[], classes: readonly string[]): Metrics => {
  const confusion: Record<string, Record<string, number>> = Object.fromEntries(
    classes.map((truth) => [truth, Object.fromEntries([...classes, FAILED].map((answer) => [answer, 0]))]),
  );

  for (const item of items) {
    if (!(item.truth in confusion)) throw new Error(`The right answer "${item.truth}" is not one of the classes.`);

    confusion[item.truth][item.label && item.label in confusion ? item.label : FAILED] += 1;
  }

  const perClass: Record<string, ClassScore> = {};

  for (const name of classes) {
    const correct = confusion[name][name];
    const support = Object.values(confusion[name]).reduce((sum, count) => sum + count, 0);
    const answered = classes.reduce((sum, truth) => sum + confusion[truth][name], 0);
    const precision = ratio(correct, answered);
    const recall = ratio(correct, support);

    perClass[name] = { precision, recall, f1: ratio(2 * precision * recall, precision + recall), support };
  }

  // A class with no cases in the set is left out of the average rather than counted as zero.
  const present = classes.filter((name) => perClass[name].support > 0);
  const right = items.filter((item) => item.label === item.truth).length;

  let brier = 0;

  for (const item of items) {
    // No answer is scored as the worst answer: all the probability on one wrong class.
    if (!item.probabilities) {
      brier += 2;
      continue;
    }

    brier += classes.reduce((sum, name) => sum + ((item.probabilities![name] ?? 0) - (name === item.truth ? 1 : 0)) ** 2, 0);
  }

  const bins: Bin[] = Array.from({ length: BIN_COUNT }, (_, index) => ({
    from: index / BIN_COUNT,
    to: (index + 1) / BIN_COUNT,
    count: 0,
    confidence: 0,
    accuracy: 0,
  }));

  for (const item of items) {
    if (!item.label || !item.probabilities) continue;

    const confidence = confidenceOf(item);
    const bin = bins[Math.min(BIN_COUNT - 1, Math.floor(confidence * BIN_COUNT))];

    bin.count += 1;
    bin.confidence += confidence;
    bin.accuracy += item.label === item.truth ? 1 : 0;
  }

  const answered = items.filter((item) => item.label && item.probabilities).length;
  let ece = 0;

  for (const bin of bins) {
    if (bin.count === 0) continue;

    bin.confidence /= bin.count;
    bin.accuracy /= bin.count;
    ece += (bin.count / Math.max(answered, 1)) * Math.abs(bin.confidence - bin.accuracy);
  }

  return {
    n: items.length,
    failed: items.length - answered,
    accuracy: ratio(right, items.length),
    macroF1: ratio(present.reduce((sum, name) => sum + perClass[name].f1, 0), present.length),
    perClass,
    confusion,
    brier: ratio(brier, items.length),
    ece,
    bins,
  };
};

// What happens if only the decisions at or above a confidence are accepted and the rest go to the
// owner: the share accepted, and how often those were right. This is how a task would use the numbers.
export const coverageAt = (items: Scored[], threshold: number): Coverage => {
  const accepted = items.filter((item) => item.label && item.probabilities && confidenceOf(item) >= threshold);

  return {
    threshold,
    coverage: ratio(accepted.length, items.length),
    accuracy: ratio(accepted.filter((item) => item.label === item.truth).length, accepted.length),
  };
};
