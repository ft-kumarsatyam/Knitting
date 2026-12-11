// A live eval: the golden sets against the real Claude models, behind the decision slot. It costs
// about a dollar or two and is SKIPPED unless both are set:
//   KNITTING_LIVE_AI=1
//   ANTHROPIC_API_KEY (or KNITTING_LIVE_AI_KEY) = a key with a low spend limit
// Run it by hand, never in CI:   yarn eval
// Optional: KNITTING_EVAL_MAX_USD (default 3) stops the run at that spend.
//           KNITTING_EVAL_OUT=/path/report.md writes the table and the per-case answers there.
// The key is read from the environment and never printed. Nothing is written to a real CRM: the
// usage records go to an in-memory stand-in.
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { claudeClient } from 'src/ai/client';
import { guardAiClient } from 'src/ai/crm';
import { AI_MODEL, TRIAGE_MODEL } from 'src/ai/cost';
import { llmDecider } from 'src/ai/decide';
import { EVAL_SETS } from 'src/ai/evals';
import { type EvalReport, formatReports, runEval } from 'src/ai/evals/run';
import { fakeCrm } from 'src/ai/__tests__/fake';

const key = process.env.ANTHROPIC_API_KEY || process.env.KNITTING_LIVE_AI_KEY || '';
const live = process.env.KNITTING_LIVE_AI === '1' && key.length > 0;
const maxUsd = Number(process.env.KNITTING_EVAL_MAX_USD || 3);

describe.skipIf(!live)('live: the decision sets against the real models', () => {
  it('scores the rules, the main model and the small model on every golden set', async () => {
    const decider = llmDecider({
      client: guardAiClient(fakeCrm().client),
      settings: { apiKey: key, softAlertUsd: maxUsd, hardStopUsd: maxUsd },
      ai: claudeClient({ apiKey: key }),
      now: () => new Date(),
    });
    const reports: EvalReport[] = [];

    for (const { set, rules } of EVAL_SETS) {
      reports.push(await runEval(set, rules));

      for (const [name, model] of [['main model', AI_MODEL], ['small model', TRIAGE_MODEL]] as const) {
        reports.push(
          await runEval(set, {
            name: `${name} (${model})`,
            kind: 'model',
            decide: (task, input) => decider.decide({ ...task, model }, input),
          }),
        );
      }
    }

    const table = formatReports(reports);

    console.log(`\n${table}\n`);

    if (process.env.KNITTING_EVAL_OUT) {
      writeFileSync(process.env.KNITTING_EVAL_OUT, `${table}\n\n${JSON.stringify(reports, null, 2)}\n`);
    }

    // Only that the run worked: the numbers are for a person to read, against docs/EVALS.md.
    for (const report of reports) expect(report.metrics.failed, `${report.set} ${report.candidate}`).toBeLessThan(report.metrics.n);
  }, 1_800_000);
});
