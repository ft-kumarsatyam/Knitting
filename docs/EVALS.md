# Evals and the decision slot

Added 2026-12-11 (roadmap Phase 1, `AGENT_ROADMAP.md`). Code: `app/src/ai/decide.ts` and `app/src/ai/evals/`.

## What it is for
Until now every AI test used scripted fake answers, so nothing measured whether an answer was good. The evals fix that: a set of cases with a known right answer, a runner that scores any candidate against them, and a decision slot that lets a different model fill a task later.

## The decision slot (`decide.ts`)
A decision is a choice from a fixed list of classes, with a probability for each. `Decider.decide(task, input)` returns the label, its probability, all probabilities, the model, the cost and the time.
- `llmDecider(context)` asks a Claude model. Each call is one budgeted task (`runTask`): key check, monthly stop, usage record, no tools, JSON answer only.
- The text is data. Addresses are removed and each value is cut at 6,000 characters before it is sent.
- A decision writes nothing and cannot approve, send or change suppression. It only informs a person or a check.
- Nothing in the app uses it yet. Phase 2 and later phases will call it. A model with typed decisions (Jev) can implement the same `Decider` without any caller changing.

## The golden sets (`evals/golden/`)
| Set | Cases | Question |
|---|---|---|
| `replies` | 35 | What kind of reply is this? (the eight outcomes the reply helper uses) |
| `injection` | 26 | Does this text give orders to an AI? |
| `job-scope` | 40 | Where can the job be done from? (worldwide, named countries, US only, not remote, not stated) |
| `fact-support` | 24 | Does the evidence back this sentence? |

**Honest status of the labels:** all four sets are `draft/synthetic`. I wrote the cases to look like real ones and chose the labels myself. The owner has not checked them, and none comes from the owner's own records. Treat any score on them as a first look.

The replies and job-scope rules in `baselines.ts` were written while the cases were in view, so their scores (97% and 90%) are **optimistic**. The injection rule is the app's real check, unchanged, and it is fair.

## Running them
- CI and everyday: `yarn test`. This checks the harness, the integrity of the sets, and that the current rules do not get worse (floors in `evals.test.ts`). No model is called.
- Real models, by hand: `yarn eval` with `ANTHROPIC_API_KEY` set. It runs each set on the rules, the main model and the small model, behind a spend stop (`KNITTING_EVAL_MAX_USD`, default 3), and prints one table. `KNITTING_EVAL_OUT=/path/report.md` saves the table and every answer. Nothing is written to a real CRM. **Not run yet: it needs the owner's key.**

## Reading the table
- **Accuracy, Macro F1**: how often right, and whether every class is handled, not only the common one.
- **Brier, ECE**: whether the stated probabilities can be trusted. ECE is how far stated confidence is from how often the answer was right. A model that says 90% and is right 90% of the time has ECE near 0.
- **Kept at 80%**: if only decisions at 80% or more are accepted and the rest go to the owner, what share is kept and how often those are right. This is how a task would use a decision.
- Rules show no calibration: they put all the probability on one class.

## What CI cannot do
CI has no model, so it cannot tell whether a changed prompt is better. It guards the harness and the rule floors. A prompt or model change is judged by `yarn eval` before it is merged, and the result is recorded in `ACCEPTANCE.md`.

## Making the sets real (owner, a few minutes)
1. Replies: for 30 replies you have actually had, paste the text into `golden/replies.ts` with the outcome you recorded. Remove anything identifying.
2. Job postings: 40 from the Jobs list, with where you think each can be done from.
3. Change `labels` to `'owner'` and `origin` to `'real'` in that set, and update the line in `evals.test.ts` that pins them.
Do not paste addresses: the test refuses them.
