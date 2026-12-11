# Run state

## Completion run (owner asked on 2026-12-08, daytime): "make sure that it is done end to end"
Done means working inside the owner's own CRM, not only on test copies:
1. One screen: review, approve, send, sending controls and suppression inside the CRM (`feat/single-screen`).
2. AI agents: fact checker, morning shortlist, reply helper, follow-up and interview prep (`feat/agents`). Agents never send.
3. Open screen defects fixed (`fix/polish`).
4. Security review, then a live test in a real CRM (the owner's CRM is paused for it; announce first).
5. Knitting installed in the owner's CRM and walked through there. **Needs the owner:** an Admin API key typed into `./local/knitting.sh install-app`.
After the live test and review (owner asked): rename `app/` to `app/` and `sender/` to `sender/`, fix every path, re-run tests. (The nested `knitting/` folder was deleted on 8 Dec with the owner's approval; its rename commit is in `local/backups/twenty-rename-dd0d1af8.patch`.)
Only the owner can do: that API key, the sender password, the Claude API key, the Google OAuth client and mailbox, a server.

The lead updates this after every agent finishes, so a new session can continue after a stop or usage limit. Never mark work done without its evidence.

**Finished 2026-12-08 about 08:35 IST. Owner approved the run on 2026-12-08 00:25 IST.** No agent is running and the hourly job is removed. `main` holds app 0.8.1; sender 562 and app 707 tests pass. Open: G6 unticked, G5 partly, H1 checked on a new database after the owner approved it (no password: refused); the other deploy fixes need a rehearsal, real Gmail and Claude untested. Final state for the owner: `MORNING_REPORT.md`.

| Step | Agent | State | Commit | Gate | Notes |
|---|---|---|---|---|---|
| M1 | designer | spec written; not checked in a browser | see git log | G1: tester to check | Lead answers: edit in CRM only (Q1); keep contract states (Q2, Q3); warn only (Q4); max 20 a day (Q5); sender on 127.0.0.1 (Q6); copy colour tokens (Q7); CRM links to sender for live limit, no copy (Q8, Q9); accept (Q10). |
| M1 | follow-ups from design | | | | integrations: updated-at, Drafts views, recolour verification states and stages, job `postedAt`. frontend: test `twenty-ui` in front components, `SENDER_URL` setting (http://127.0.0.1:3100). |
| M1 | backend | built; typecheck and 301 tests pass (lead re-ran once; agent reports 20 of 20) | see git log | G2 awaiting reviewer | Real CRM client and Gmail adapter only tested on mocks. Later: activity page, shortcuts, extra review sections. |
| M1 | reviewer | done: 301 tests x20 pass, no critical or high | | G2 passes | 3 medium (suppression variants, test DB roles reach production, second start during send) and low findings. Must be fixed before real Gmail. |
| M1 | backend safety fixes | merged; 349 tests pass (lead re-ran), db:setup applied | `554a00a` | G2 passes | |
| M1 | tester | done: **M1 does not pass yet** | `92b8ae2` | G5 fails | Blockers T1 (cannot sign in), T2 (no review link). Also T3 to T7; T8 fixed by lead (sender DB 512 MB); T9 `knitting.sh stop` exit 137 (devops, M4). |
| M1 | fixes T1 to T7 | done; sender 386 tests, app 60 tests pass (lead re-ran) | `d7f9d91` and next | | Also fixed: hidden characters could reorder text on the send confirmation page. A sender agent started the real sender by mistake for 2 minutes at 02:01 (empty database, fake Gmail, nothing sent). Still open: review page lacks Why this person, Company, Job sections; T9. |
| M1 | tester retest | **M1 passes** (fake Gmail, throwaway copies, no workarounds) | next commit | G2, G3 install pass; G5 for M1 screens | Open: T9 stop kills CRM database uncleanly; T10 Ctrl+C hangs sender; T11 sender key can rewrite createdAt/By; T12 some hidden characters unmarked; T13 status colours. Reviewer has not seen `d7f9d91`, `656532e`: include in M2 review. |
| M2 | integrations (steps 1 to 7, T11, T13) | built against fakes; 265 tests pass (lead re-ran) | next commit | G3 awaiting tester | App 0.6.0. No live source and no real CRM yet. Samples are hand-written. |
| M2 | integrations follow-ups, frontend screens | built; 331 app tests pass (lead re-ran) | next commit | G3, G5 | App 0.6.2. Sidebar keeps the labels Jobs, Outreach campaigns, Drafts (the M2 plan says Job openings, Campaigns, Messages; renaming risks clashing with built-in labels): owner decides. |
| M2 | reviewer | done: no SSRF bypass, no new send path; 3 medium (unchecked address can show VALID), several low | | G6 partly | Lead added CONTRACT 3a. |
| M2 | fix branches | merged; app 421, sender 471 tests pass (lead re-ran); migration 004 applied | `git log` | | App 0.6.3. |
| M2 | tester (0.6.2) | done: functions work, M1 regression passes, **M2 not passed**: T14 unchecked address (fix now merged, untested live) | | G3 open | New low: T15 (probably fixed by the merge), T16 double SIGINT, T17 install-app on other ports, T18 to T22 screen polish. |
| M2 | backend (T16), devops (T17) | fixed and committed; sender 476 tests pass | `5658c36` and next | | |
| M2 | tester retest | **M2 passes** (everything external faked) | see git log | G3 | New low: T23 unstated origin stored as OTHER and accepted after a hand check; T24 integration tests hit the CRM's 100 requests a minute; T25 install-app refuses the same version twice. |
| M3 | ai | merged; app 528 tests pass (lead re-ran) | see git log | G4 | App 0.7.0. Never installed or run with a real key. |
| M3 | reviewer | done: nothing critical or high; 3 medium (untrusted text outside evidence, invented claims can be saved, one shared app role) | | G4 stays unticked | |
| M3 | ai fixes | merged (0.7.1) | see git log | G4 | |
| M3 | install blocker (comma in a label) | lead fixed in 0.7.2 with a guard test; 656 tests pass; install not yet proven | see git log | | |
| M3 | tester | **M3 passes on a fake Claude** (0.7.2, install and upgrade proven) | see git log | G4 partly: real-model behaviour needs a key | Open: T24, T26 body hidden if the draft panel fails (medium), T27 AI warnings far below Approve (medium), T28 to T33 low. |
| M4 | backend (T27), ai (T26, T28, T29) | done; sender 492, app 667 tests pass (lead re-ran) | `2bff1b2` | | App 0.7.3 not yet installed on any CRM. |
| M4 | devops (production, restore test, T25) | done: restore proven, production rehearsed at 0.7.3, nothing deployed | see git log | G7: 7 of 8 (devops evidence) | Licence: branding had renamed text in two Enterprise-licensed files; fixed, but the owner's local image needs a rebuild. Leftover volumes `knitting-t-dr-*` hold a full copy of CRM data. |
| M4 | frontend (outcomes, analytics) | built; 702 tests pass (lead re-ran) | `20134a5` | G5 | App 0.8.0. |
| M4 | reviewer (G6) | done: no way past approval, 400 or kill switch in the sender; H1 production sender DB trusts passwordless local connections; M1 CRM admin panel can turn mail back on; M2 restore can re-enable sending; M3 CRM opt-out does not stop the sender; M4 allow-list; M5 runbook wording | | G6 open | M3 and M6 before real use. iCloud Desktop sync reads off on this Mac. |
| M4 | devops G6 fixes | committed, not merged | `540227d` on `fix/g6-deploy` | G6, G7 need re-check | H1 fix **not proven at runtime**: its test script was refused by the permission classifier and needs the owner's approval; the lead will not run it for the agent. Caddyfile not validated, stack not rehearsed. Seven test containers still running (cleanup denied; made-up data). Merge after the tester finishes. |
| M4 | final tester (0.8.0) | done: passes; T34, T35 low | `d68a80c` | G8 passes, G5 partly | |
| M4 | merges and opt-out fix | both branches merged; migration 005 applied; worktrees removed | `c8ab4e0`, `b1343ee`, `1d19d2b` | | |
| M4 | live check (0.8.1) | image rebuild steps and opt-out block pass on a real throwaway CRM; T36, T37 wording corrected | `609bb8c` | | |
| M2 | reviewer (sender changes) | done: 423 tests pass; nothing critical, high or medium | | G2 still passes | For M4 backend: L-A suppression remove page should show and post the listed entry and audit it; L-D block or warn on 'not sent' when a Gmail id is stored; stop-race note. L-B does not affect the owner's database (002 applied while empty). |
| M1 leftovers | devops (T9) | fixed for `knitting.sh stop` (tested on a throwaway) | next commit | | Plain `docker stop` and a reboot are still affected. Use `knitting.sh stop` (with KNITTING_NAME for copies). Leftover `knitting-t-t9`: removal was denied to the agent, so it is in OWNER_TASKS. |
| M1 leftovers | backend (T10, T12) | fixed; 423 tests pass (lead re-ran) | next commit | | Ctrl+C not yet tried on a real `npm start`: tester to confirm. |
| M1 | integrations (`outreachMessage`) | built; typecheck and 28 unit tests pass (lead re-ran) | see git log | | App 0.4.0. Not installed on any CRM. Tester: install, upgrade from 0.3.1, run `node app/src/roles/sender-role.ts` and prove its limits. |
| M1 | open notes | | | | `draftVersion` never increments (hash covers text edits). Sender key setting name still missing in OWNER_TASKS. Overview 'awaiting approval' counts pipeline entries, not messages. `factsUsed`/`evidence` are plain text: decide before M3. |
| M1 | frontend (CRM side) | built; typecheck and 56 unit tests pass (lead re-ran) | see git log | G5 pending | App 0.5.0. Not seen in a real CRM. Tester: throwaway install; widget, views, record tabs. Left out: Approvals sidebar link, overview 'results to check' row, command items; `senderUpdatedAt` field (integrations). |
| M2 | note | | | | `M2_DISCOVERY_PLAN.md` and its link in the run plan were added during the run, not by this lead or its agents (probably another chat). Read it before M2. Lead left both uncommitted. |

## Owner request: M2 is part of this run
Asked by the owner on 2026-12-08 in another chat: "i want to make sure the m2 is also covered in this run". `M2_DISCOVERY_PLAN.md` was written at the owner's request.
- After M1 passes its checks, continue to M2 in this run. Read the whole of `M2_DISCOVERY_PLAN.md` first, including the interface section, and the added G3 and G5 checks.
- The run plan's rules do not change: M1 must work first, and feeds are tested on saved sample responses only.
- Obscura (build step 8) stays out until the owner approves a trial.

## Agent roadmap run (owner said yes on 2026-12-11)
| Step | State | Notes |
|---|---|---|
| Phase 0 CI | done, not run on GitHub | `python` job, actions pinned by SHA. No lint job: no linter is configured. |
| Phase 0 live checks | waiting for the owner | `OWNER_TASKS.md` 2g |
| Safety review of Phases 0 to 2 (reviewer, 2026-12-11) | done: no way to approve, send, bypass Stop-all or write outside the allow-list; 1 medium (live eval spend stop stopped counting after 200 records, stand-in only), 6 low | | | All fixed with tests (app 1,830 passed, 4 skipped): stand-in CRM now pages, one odd job no longer zeroes a company, scoring input capped, probability overflow refused, contact points only for a reachable address, CI timeouts and no stored token. Not done: pinned Python version and pip hashes. Phase 3 sender change was not in this review. |
| Phase 3 resume picker (sender) | built, sender 832 tests pass | Owner-initiated pick from `RESUME_FOLDER` (off by default). Not seen in a browser, not reviewed. Nothing committed. |
| Phase 2 shortlist ranked by rules | built, tests pass (app 1,826 passed, 4 skipped), app 0.21.0 | Fake answers only. Rest of Phase 2 not done: see `AGENT_ROADMAP.md` Status. Nothing committed. |
| Phase 1 decision slot, evals | built, tests pass (app 1,811 passed, 4 skipped) | Fake answers only. Golden labels are drafts. `yarn eval` not run. Nothing committed yet. |

## Resuming
Read this file, `git log`, `ACCEPTANCE.md` and `AGENT_RUN_PLAN.md`. Re-run the last gate before continuing; do not trust a half-finished step.
