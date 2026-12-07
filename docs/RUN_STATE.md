# Run state

The lead updates this after every agent finishes, so a new session can continue after a stop or usage limit. Never mark work done without its evidence.

**Running. Owner approved on 2026-12-08 00:25 IST.** Step 0 done: idle sleep off, hourly resume job, local git. Current milestone: M1.

| Step | Agent | State | Commit | Gate | Notes |
|---|---|---|---|---|---|
| M1 | designer | spec written; not checked in a browser | see git log | G1: tester to check | Lead answers: edit in CRM only (Q1); keep contract states (Q2, Q3); warn only (Q4); max 20 a day (Q5); sender on 127.0.0.1 (Q6); copy colour tokens (Q7); CRM links to sender for live limit, no copy (Q8, Q9); accept (Q10). |
| M1 | follow-ups from design | | | | integrations: updated-at, Drafts views, recolour verification states and stages, job `postedAt`. frontend: test `twenty-ui` in front components, `SENDER_URL` setting (http://127.0.0.1:3100). |
| M1 | backend | running | | G2 | |
| M1 | integrations (`outreachMessage`) | built; typecheck and 28 unit tests pass (lead re-ran) | see git log | | App 0.4.0. Not installed on any CRM. Tester: install, upgrade from 0.3.1, run `node knitting-app/src/roles/sender-role.ts` and prove its limits. |
| M1 | open notes | | | | `draftVersion` never increments (hash covers text edits). Sender key setting name still missing in OWNER_TASKS. Overview 'awaiting approval' counts pipeline entries, not messages. `factsUsed`/`evidence` are plain text: decide before M3. |

## Resuming
Read this file, `git log` and `ACCEPTANCE.md`. Re-run the last gate before continuing; do not trust a half-finished step.
