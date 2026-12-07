# Run state

The lead updates this after every agent finishes, so a new session can continue after a stop or usage limit. Never mark work done without its evidence.

**Running. Owner approved on 2026-12-08 00:25 IST.** Step 0 done: idle sleep off, hourly resume job, local git. Current milestone: M1.

| Step | Agent | State | Commit | Gate | Notes |
|---|---|---|---|---|---|
| M1 | designer | running | | G1 | |
| M1 | backend | running | | G2 | |
| M1 | integrations (`outreachMessage`) | built; typecheck and 28 unit tests pass (lead re-ran) | see git log | | App 0.4.0. Not installed on any CRM. Tester: install, upgrade from 0.3.1, run `node knitting-app/src/roles/sender-role.ts` and prove its limits. |
| M1 | open notes | | | | `draftVersion` never increments (hash covers text edits). Sender key setting name still missing in OWNER_TASKS. Overview 'awaiting approval' counts pipeline entries, not messages. `factsUsed`/`evidence` are plain text: decide before M3. |

## Resuming
Read this file, `git log` and `ACCEPTANCE.md`. Re-run the last gate before continuing; do not trust a half-finished step.
