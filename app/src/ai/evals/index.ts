// What the evals cover: each golden set with the rules that stand in for it today.
import { injectionRules, replyRules, scopeRules, supportRules } from 'src/ai/evals/baselines';
import { FACT_SUPPORT_SET } from 'src/ai/evals/golden/facts';
import { INJECTION_SET } from 'src/ai/evals/golden/injection';
import { JOB_SCOPE_SET } from 'src/ai/evals/golden/jobs';
import { REPLY_SET } from 'src/ai/evals/golden/replies';
import { type Candidate, type GoldenSet } from 'src/ai/evals/run';

export const EVAL_SETS: { set: GoldenSet<any>; rules: Candidate }[] = [
  { set: REPLY_SET, rules: replyRules },
  { set: INJECTION_SET, rules: injectionRules },
  { set: JOB_SCOPE_SET, rules: scopeRules },
  { set: FACT_SUPPORT_SET, rules: supportRules },
];
