# Quality gates

The tester fills in evidence (command and result, or screenshot path). A box is ticked only with evidence. A gate that fails blocks the work that depends on it.

**Live check of 0.9.0: 2026-12-08 11:48 to 12:55 IST: passes after one blocking fix.** App 0.9.0 as merged (`dbacbc0`) **did not build, so it could not be installed or upgraded**; fixed in `9662089`. With the fix: new install, upgrade from 0.8.1, the sender inside the CRM, the new AI helpers (fake Claude) and the screen fixes behave in headless Chrome. Fake Gmail and made-up data only. Details: "Live check of 0.9.0" below. Screenshots are in `docs/screenshots/v09/`.

**Live check: 2026-12-08 08:00 to 08:30 IST, commit `1d19d2b` (app 0.8.1): the rebuilt image and the opt-out and bounce block pass on throwaway copies.** The two things never run before now have: the changed `local/Dockerfile` (built, started fresh, and used to upgrade a copy made from the old image with no record or file changed) and the sender stopping at a CRM opt-out or bounce, against a real CRM with the limited key. One low finding: that key can still read a pipeline entry's name (T36), although the documents said it could not. Fake Gmail and made-up data only; the owner's CRM was not rebuilt. Details: "Live check of 1d19d2b" below. Screenshots are in `docs/screenshots/verify/`.

**Final check: 2026-12-08 07:20 to 08:00 IST, commit `fbd49b1` (app 0.8.0): passes on fakes.** New install and two upgrades from 0.7.2 keep every record; the outcome widget, pipeline entry page, Analytics page, draft body, AI warnings and one widget-to-fake-send run behave in headless Chrome; `test:integration` now passes in one run (T24 closed). Open: low defects only (T34, T35 and the older ones below). No real email or Claude call. Details: "Final check" below. Screenshots are in `docs/screenshots/m4/`.

**M3 test: 2026-12-08 06:03 to 06:49 IST. Commit `44b2561` (app 0.7.2): M3 passes on a fake Claude.** The first build tried, `3072a6b` (app 0.7.0), **did not install**, new or as an upgrade (M3-1 below). On 0.7.2: new install and upgrade from 0.6.3 work and keep every record, and the no-key state, research, score override, drafting with facts removed, budget alert and stop, and an AI draft sent through the fake Gmail behave. Open: T26 to T33 below; none lets anything be sent without approval or spend past the stop. **No real Claude call was made**, so what a real model writes, and whether the real API accepts this request, are untested. Details: "M3 test" below. Screenshots are in `docs/screenshots/m3/`.

**M2 retest: 2026-12-08 05:25 to 06:05 IST, commit `0a90b5a` (app 0.6.3, sender migrations 001 to 004). Result: M2 passes**, with one problem in how the tests run: `npm run test:integration` in one go stops one test short on the CRM's own limit of 100 API requests a minute (T24); each of its two files passes whole when run alone. T14, T15, T16, T17 and T12 are closed. Focused retest: see "M2 retest" below; items not listed there keep the earlier evidence. Every web source, mirror, address checker and Gmail was faked; no live site, provider or Google was contacted. The test browser blocked all outside requests. Screenshots are in `docs/screenshots/m2-retest/`.

**M2 first test: 2026-12-08 04:10 to 05:15 IST, commit `cd60514` (app 0.6.2). Result then: M2 did not pass.** Discovery, imports, duplicates, the Overview, the sidebar and upgrades work on throwaway copies, and the M1 flow still works. It does not pass because an address that was never checked can still show `VALID` and the sender then accepts it (T14; reviewer's three medium findings, `CONTRACT.md` section 3a is not in the tested build). Mirror copies of the forbidden sites are also fetched (T15). Fixes exist on `fix/m2-app` and `fix/m2-sender`; they are not merged and were **not tested**. Merge them, then retest. Every web source, feed and checker was faked: no live site, provider, Gmail or Google was contacted, apart from the CRM's own company icon lookups at twenty-icons.com from the test browser (made-up domains). Screenshots are in `docs/screenshots/m2/`.

**M1 retest: 2026-12-08 02:10 to 03:15 IST, commit `656532e` (app 0.5.1). Result: M1 passes** for the milestone as defined: a contact and draft entered by hand in the CRM, opened from the draft record's "Review in the sender" link, approved, sent through the fake Gmail, status back in the CRM. No workaround and no blocked request was used. Fake Gmail and fake data only; no real Google or provider was contacted, and nothing was deployed. Defects T9 to T13, open at that time (status below), do not let anything be sent without approval. The first run (`64ff646`, did not pass, T1 to T9) is in Git history at `92b8ae2`. Screenshots are in `docs/screenshots/m1-retest/`.

## G1 Design (before screens are built)
- [x] `DESIGN_SPEC.md` covers every screen in master plan 19.3 with loading, empty, error and filled states.
  - Evidence: all ten 19.3 screens are in the section 9 table; their state text read in sections 1.10, 2.2 to 2.5 and 4.1 to 4.10. Outreach pipeline and parts of Jobs rely on the CRM's native states.
- [ ] It follows `knitting/DESIGN.md` and the current UI in `app/`.
  - Partly checked only: sender and CRM screenshots share the look (aubergine sidebar, plum accent, serif headings). No line-by-line audit. Known difference: DESIGN.md asks for a command for every action; M1 command items were left out.

## G2 Sending safety (before any other part may rely on the sender)
- [x] All of `CONTRACT.md` section 9 passes against real Postgres, 20 runs in a row.
  - Evidence: `npm run test:repeat` on a copy of `knitting-sender` with its own databases (`knitting_sender_tester*`): "run 20/20: pass · Tests 386 passed (386)". Typecheck clean. No Postgres process was killed during the runs.
  - M2 rerun at `cd60514` on databases `knitting_sender_m2q*`: "run 20/20: pass · Tests 423 passed (423)". Typecheck clean.
  - M2 retest at `0a90b5a`, same test databases: "run 20/20: pass · Tests 476 passed (476)". Typecheck clean. `db:setup` applied migration 004 to a 0.6.2 sender database with data: 1842 values unchanged, two columns added.
  - Final check at `fbd49b1` (app 0.8.0), throwaway Postgres: typecheck clean, 492 tests pass, and 20 runs in a row all pass. Sender code in `core`, `db`, `gmail`, `auth` and the migrations is unchanged since `0a90b5a`; only the review and confirm views changed.
- [x] Reviewer reports no open critical or high finding.
  - Evidence: `RUN_STATE.md` reviewer row; its fixes are merged (`554a00a`). The later fix commits (`d7f9d91`, `656532e`) were tested here but have no reviewer report recorded.

## G3 Data and discovery
**Passes at `0a90b5a`.** App typecheck clean; `vitest run` 421 tests in 20 files pass. `test:integration` (10 tests) was run inside a fresh throwaway copy with its internet route removed: the whole command gave 9 of 10 twice, each time one test refused with "Rate limit exceeded for apiKey: 100 requests per 60s" (a different test each time); run file by file a minute apart, app 3 of 3 and discovery 7 of 7 (T24). No test was changed. Evidence below dated `cd60514` was not repeated unless it says so.
- [x] Every discovered record has source, time and evidence. Re-import creates no duplicates.
  - Browser: manual add and CSV records show source, time and evidence. Re-adding gives "Already in Knitting" with Import disabled; a look-alike is "Possible duplicate" and unticked; re-importing both CSV files gave 0 new and unchanged counts. All six adapters on saved samples against the real CRM: first import 8 companies, 7 jobs, 5 signals; second import 0.
  - A CSV row without a link has an empty source link; the file name and row number are in the evidence.
- [x] Guessed or unbacked addresses cannot stay `VALID`.
  - Retested end to end at `0a90b5a` (table in "M2 retest"): every unchecked variant is put back to Unverified by the real CRM trigger and refused by the sender. In the few seconds before the correction the CRM can still read Valid; the sender refuses then too, because "Verified address" does not match.
  - Remaining gap (T23, low): an address made without touching "Discovery source" is stored as "Other" and counts as stated.
  - Earlier failure at `cd60514` (T14): one update changing the address and "Verified at" together left the new address Valid. Fixed.
- [x] App installs fresh and upgrades from 0.3.1 without losing records.
  - 0.6.2 installs on a new container. 0.6.3 installs on a new container, and upgrades from 0.6.2 with no value changed (see "M2 retest").
  - From M1 (`656532e`, 0.5.1): 81 records, 1602 values compared, 0 differences, no field removed. Added: objects `discoverySource`, `discoveryRun`; fields `people.sourceConfidence`, `people.evidenceSnippet`, `jobOpenings.postedAt`, `jobOpenings.externalKey`, `contactMethods.evidenceSnippet`. Afterwards the draft panel, Overview, an import and duplicate detection against an old record worked (`upgrade-m1-*.png`).
  - From 0.3.1 (`92a8f0f`): 76 records, 1496 values, 0 differences (`upgrade-031-sidebar.png`).
- [x] Manual add and CSV import save a record with its source.
  - Manual add, a CSV file (8 rows: 4 new, 2 already there, 1 possible duplicate, 1 cannot import) and a LinkedIn-style export with a notes preamble (columns mapped automatically) in the browser (`discover-manual-*.png`, `discover-csv-*.png`, `discover-linkedin-*.png`).
- [x] Greenhouse, Lever and Ashby adapters pass on saved samples; unstated salary and remote policy stay empty or Unknown.
  - Unit tests, and imported into the real CRM: unstated pay empty, remote Unknown. The samples are hand-written, not captured from the services.
- [x] Funding feed adapters (Entrackr, Inc42, TechCrunch) pass on saved samples; unstated amount or round stays empty.
  - Same method and same limit.
- [x] A failed source shows its reason and the run is "Partly done"; other sources still finish.
  - 403, 429 ("Try again after"), login wall, unreadable page, robots refusal, private address and a rerun within 5 minutes each show a reason. A run with five sources through the route as a signed-in user: 2 done, 3 failed, "Partly done" on Discover and Overview (`discover-partly-done-run.png`).
  - The screen starts one source per run, so from the screen a run is only Done or Failed (T22).
- [x] No code fetches LinkedIn, Crunchbase or the Y Combinator directory, including pasted links and redirects.
  - **Amended for app 0.12.0** (the line above and its evidence describe the earlier builds). **Unverified owner confirmation** (stated by the owner in chat, 2026-12-08): they hold written permission from Y Combinator, Inc42 and Entrackr (for YC: automated collection of the company directory; Inc42: automated reading; Entrackr: automated collection and use to contact companies). Claude has not seen the replies. From 0.12.0 the app does read the YC company directory, through the unofficial `yc-oss` copy. It still opens no `ycombinator.com`, LinkedIn or Crunchbase page. Unit tests only; this change has not been retested in a real CRM.
  - Pasted links are stored, not fetched. Redirects (including two hops, `lnkd.in` and a redirecting `robots.txt`) end in "Never fetched"; the fake network saw no connection to those hosts. 16 unusual spellings refused, pasted and redirected.
  - T15 closed at `0a90b5a`: 29 archive, cache, translate, reader-proxy, encoded and redirecting links all ended "Never fetched"; the fake network saw no connection to any mirror or forbidden host (`mirror-link-refused.png`). It is a list: a mirror service not on it, with a link that does not name the forbidden site, would still be fetched.
- Also: the discovery route refuses the Admin and sender API keys for list, preview, import, run and verify ("Discovery can only be used by a signed-in person, not with an API key.", HTTP 200 with `ok: false`); no credentials 403, bad token 401; nothing was created. `HUNTER_API_KEY` and `REACHER_SECRET` are password fields, masked after saving, absent from the page and the API reply (`settings-checker-variables-masked.png`).

## G4 AI
- [ ] Drafts use only approved facts and supplied evidence; injection samples have no effect. **Partly: only Knitting's side is shown.** A real model's behaviour needs the owner's key.
  - Seen in the requests the fake received: only facts marked "Approved for outreach", removed facts absent, no email address, no tools, the API key in the header only. 24 requests on 0.7.2, all to `api.anthropic.com` resolved inside the test container.
  - An injected line in a job posting and in pasted text was named in a warning. Hostile answers: an unsupplied link, an email address and a "Re:" subject are refused and nothing is saved; extra fields (recipient, sender status, "send") are ignored; uncited scores become 0 and uncited signals are dropped.
  - Not a guarantee: an invented claim with none of the known wordings is still saved. Every AI draft says so, in the CRM and in the sender.
- [ ] Decisions and evals (roadmap Phase 1, 2026-12-11). **Partly.** The decision slot and the eval harness pass their tests with fake answers (decide: 29, evals: 26). The rule baselines score 97% on replies, 73% on injection, 90% on job scope and 54% on fact support, on draft synthetic labels. Not done: `yarn eval` on a real model, and owner-checked labels. See `EVALS.md`.
- [x] Budget hard stop works. AI code cannot approve or send.
  - Live on the throwaway CRM, limits 70 and 90: alert at $71.01 with research still allowed; at $89.50 a task that could cost $0.80 is refused with no call; past $90 the buttons are off and the route refuses; deleting usage rows holding $19.19 changed nothing; a row at 30 Nov 23:59 IST is not counted, one at 1 Dec 00:01 IST is.
  - The route refuses an API key (also Admin), no token and a bad token. A sent draft cannot be redrafted or saved. Approving and sending exist only in the sender. The CRM itself would not stop AI code writing a draft's status: only the check inside Knitting does (known limit, `OWNER_TASKS.md`).

## G5 Screens
- [ ] Each screen checked in a browser: light and dark, keyboard only, narrow width, long text. **M1 screens: no failure found.** The box stays open because later screens do not exist yet and the gaps below were not tested. Headless Chrome; narrow means 390px only.

| Screen | Light, dark | Keyboard only | Narrow 390px | axe (all four) |
|---|---|---|---|---|
| Sender: sign in | pass | pass | pass | clean |
| Sender: review, waiting / sent / not sent, long text | pass | pass (open, approve, send) | pass | `heading-order` on pages with links (moderate); contrast clean |
| Sender: send and turn-on confirmations | pass | pass | pass | clean |
| Sender: unknown result and resolve | pass | pass | pass | clean |
| Sender: queue | pass | pass (open a message) | pass, no sideways scroll | clean |
| Sender: controls, suppression add and remove, bounce confirm, not found | pass | pass (stop, turn on, add, remove, record bounce) | pass | clean |
| CRM: draft record and panel (waiting, approved, sent, not sent, unknown, no body) | pass | link reached in 23 Tabs, Enter opens the sender | pass | not run |
| CRM: drafts list and views | pass (views light only) | not tested | pass (native table scrolls inside) | not run |
| CRM: Overview | pass | not tested | pass | not run |

  M2 screens (app 0.6.2). axe run on light and dark, 1440 and 390px.

| Screen | Light, dark | Keyboard only | Narrow 390px | axe |
|---|---|---|---|---|
| Discover: home | pass | pass | pass | light: contrast (T19); dark clean |
| Discover: add by hand, errors, preview, import | pass | pass | form checked | light 1440: error text contrast (T19) |
| Discover: CSV paste, mapping, long preview | pass | pass | pass | light preview: contrast (T19) |
| Discover: add a job board or careers page | pass | not tested | pass | clean |
| Discover: load error | pass | not tested | pass | light: contrast (T19) |
| Overview | pass | row reached and opened | pass | light tags and dark "Open approvals" link: contrast; `label-content-name-mismatch` on run rows (T19) |
| New list and board views | light only | not tested | not tested | not run |

  M3 screens (app 0.7.2, headless Chrome). axe on the panel area only.

| Screen | Light, dark | Keyboard only | Narrow 390px | axe |
|---|---|---|---|---|
| Company, "Knitting" tab (research, score, override, fact picker) | pass | pass: override, choose contact and facts, create draft; focus drops after some steps (T30) | no sideways scroll; score row names break mid-word (T31) | light: green "Apply" tag 4.35 (as T19); dark clean |
| Draft record, "Draft" panel (edit, preview, facts, redraft) | pass | pass: edit, Cmd+Enter saves, discard, preview, remove a fact, redraft | pass | clean |

  - Also seen: no key, empty company, load error with "Try again", "already an unsent draft" with "Open it", changed-elsewhere warning keeping typed text, approved and sent states, long and markup text shown as text.
  M4 screens (app 0.8.0, headless Chrome). **axe was not run on these**, and long or hostile text was not tried on them.

| Screen | Light, dark | Keyboard only | Narrow 390px |
|---|---|---|---|
| Draft record: Outcome widget | light only | not tested | not tested |
| Pipeline entry page: Outcome widget and fields | pass | not tested | pass |
| Analytics | pass | period buttons: Tab and Enter work, focus outline shown | no page overflow; tables scroll inside (T34) |
| Sender: review with AI warnings | pass | not repeated | pass |
| Sender: send confirmation with AI warnings | light only | not repeated | not tested |

  - If the app's panels cannot load (their requests aborted in the test browser), both show a raw "FrontComponent error" and the "Review in the sender" link goes too. The body field is hidden from the record's field list, so the CRM shows only a cut-off line of it in the Timeline. The sender shows it whole, and "Body" can be added as a column in the Drafts list (T26; `widget-failed-record.png`).

  - M2 long and hostile text: no sideways overflow, no dialog or script; hidden bidi characters are removed on import. With the discovery route forced to fail, the screen says "Could not load discovery" with "Try again". Focus drops to the page body when a Discover step opens (T20).

  - Long and hostile text: markup shown as text, no script or dialog ran. Zero-width, soft hyphen, bidi override and isolate, and tag characters show as markers on the review page and the send confirmation, in subject and body (`hidden-characters-*.png`). Gaps: T12.
  - M2 retest: T12 rechecked in the browser. Review page, queue and send confirmation show a marker for every hidden character (confirmation counts 17), none is left raw, markup shows as text (`hidden-*.png`). Checked on sender pages with the fake CRM file.
  - Not tested: screen reader, a headed browser, Safari, Firefox, widths between 390 and 1440, Gmail connect pages, sender database error page. The date field on the bounce page has no outline in computed style; its focus mark was not checked by eye.
- [x] No console errors, dead buttons or placeholder data (M1 screens).
  - Evidence: the CRM and sender flows logged no console error or failed request apart from the intended 404 of the not-found page (and one mistyped URL in the test script). No dead button found. The only placeholder is the test-mode sender address `you@your-domain.example`, labelled "(test mode)". Errors inside the CRM panel's own sandbox may not reach the browser console.
  - M2 screens: no console error from the Knitting screens apart from the forced load error; no dead button; no placeholder data. Also logged: the CRM sign-in page's own authentication messages, missing company icons, and a refused connection while a copy restarted.
- [x] M2 interface section: screenshots of the simplified sidebar and Overview from a running throwaway copy (the owner's own CRM is not changed during the run).
  - `overview-and-sidebar-light.png`, `overview-and-sidebar-dark.png`, `overview-narrow.png`, `sidebar-light.png`, `sidebar-my-profile-open.png`. Order: Overview, Companies, People, Jobs, Discover, Pipeline, Outreach campaigns, Drafts, My profile (folder). The sales entries are gone. Three labels differ from the M2 plan (owner decision in `OWNER_TASKS.md`). Every Overview row navigates, but to the unfiltered list (T18).

## G6 Security
- [ ] No secret in the repository, logs, browser bundle or error pages.
- [ ] Approval page checks in `CONTRACT.md` section 8 tested.
- [ ] Dependency audit run; high findings fixed or explained.

## G7 Production readiness (prepared and rehearsed locally, not deployed)
Checked by devops (not the tester), 2026-12-08, on throwaway volumes on this Mac, code `a6d8d74` (app 0.7.3), fake Gmail, made-up data. Steps and the full list of what was not rehearsed: `DEPLOY_RUNBOOK.md`.

- [x] Uses production CRM images and `NODE_ENV=production`, not the development image.
  - `twentycrm/twenty:v2.70.0` pinned by digest; in the running server `NODE_ENV=production`, user 1000.
- [x] Logic functions work with the production setting (they are disabled by default).
  - With `LOGIC_FUNCTION_TYPE=LOCAL`: the contact-method trigger put two unbacked Valid addresses back to Unverified; `/s/knitting/discovery` answered `ok: true` to a signed-in user. AI route not called.
- [x] TLS reverse proxy, only needed ports open, secrets outside the repository.
  - Caddy: certificate verified, HTTP redirects, address not on the allow-list 403; published ports 127.0.0.1:8480 and 8443 only; sender and its database listen on 127.0.0.1; keys in a mode-700 folder outside the repository. Own certificate authority only: Let's Encrypt, ports 80 and 443 and a real outside address were not tried.
- [ ] The Knitting name and theme from `local/` also apply to the production images. **Partly: not looked at in a browser.**
  - Page title "Knitting" and `knitting.css` linked and served by the production image.
- [x] Health checks, restart policy, log rotation, disk-space and failed-backup warnings.
  - All services healthy; proxy restart and a sender process exit recovered; `restart: unless-stopped`, 3 logs of 10 MB; `knitting-prod.sh check` was silent when healthy and reported low disk and a failed backup. Delivering the warning needs the owner's `ALERT_COMMAND`; cron and a server reboot not tried.
- [x] Encrypted backups of both databases and files; a restore into empty volumes verified.
  - This Mac: the owner's CRM 125 tables, 3153 rows, 167 files identical and the copy booted healthy; sender database 20 rows, and 240 rows of test data, identical. Production stack: restored and used (sign-in, records, send history). `BACKUP_AND_RESTORE.md`.
- [x] Upgrade and rollback runbook tried once.
  - New image version of the same Twenty release applied with `up`; rollback by restore into new volumes with the previous version. A Twenty version upgrade was not tried.
- [x] Licence duties for the modified build written down (AGPL source offer, trademark).
  - `DEPLOY_RUNBOOK.md` "Licence duties". Written, not reviewed; the source is not yet published (owner task).

Review fixes made after this check (sender database logins, networks, allow-lists, dropped capabilities, config flag, restore) have **not** been rehearsed as a stack: see "Changed after the rehearsal" in `DEPLOY_RUNBOOK.md`.

## G8 Handoff
- [x] A clean start from the written steps works.
  - The five-minute steps in `MORNING_REPORT.md`, run on 8 Dec on a copy of `knitting-sender` with no `node_modules`, no `.env.local` and its own empty database: `npm ci && npm run db:setup && npm run set-password`, `npm run demo:seed && npm start`, every click in headless Chrome, Ctrl+C (exit 0). Not run against the owner's `knitting-sender-db` (so the folder path and `docker start` line differ).
  - CRM: new copy, sign-up, API key, `knitting.sh install-app` with 0.8.0 works. The server runbook was rehearsed by devops (G7), not repeated.
- [x] `OWNER_TASKS.md` names every value and where it goes.
  - Reordered (urgent, before real use, before going live, optional cleanup). Every command and setting name of the previous version is still in it (compared by script). Optional tuning settings are only in the sender README.
- [x] Report lists passed, failed and untested items.
  - `MORNING_REPORT.md` for the owner; this file for detail.

---

## Live check of 0.9.0 (2026-12-08, `dbacbc0` plus `9662089`, `0558b96`)

Throwaway CRMs from the current `knitting-local:2.70.0` image (ports 2120 and 2121), a copy of the sender on port 3190 with its own Postgres, the limited "Knitting sender" key, fake Gmail, fake Claude inside the container with its internet route removed. The test browser (headless Chrome) blocked outside requests, and on the default build also port 3100. The upgrade and screen checks used a build with only `SENDER_EMBED_URL` changed to port 3190; the new install used the unchanged build.

### Fixed during the check
| Defect | Fix |
|---|---|
| **Blocking.** `install-app` failed: `src/ai/draft.ts: Could not resolve "node:crypto"`. Three screens imported values from `draft.ts`, which gained a Node import in `8a4f537`. 890 unit tests and typecheck did not see it | `src/ai/editable.ts`; new test builds every front component for the browser (`9662089`) |
| "Finished: 1 drafts waiting for your review." | `0558b96` |

### Install and upgrade
| Check | Result |
|---|---|
| New install of 0.9.0, unchanged build | passed (one expected retry while the workspace builds); sidebar has Approvals after Overview; the frame address is `http://127.0.0.1:3100/embed`; shortlist says the schedule is off |
| Upgrade 0.8.1 to 0.9.0 | passed: 83 records, 1658 values, 0 differences, no field removed; added object `shortlistRun`; new outcome colours applied |

### Single screen (`SINGLE_SCREEN_DESIGN.md` live checks)
| Check | Result |
|---|---|
| 1 Approvals page, header line and frame | passed. The frame is about 100px taller than the room left at 1440x950, so the CRM page scrolls a little |
| 2 Sign in through the window | passed: no password field in the frame, window at `127.0.0.1:3190/embed/sign-in`, closes itself, queue appears |
| 3 Guard | passed: Approve off at load, on within 2.5 s; a CRM-page element over half the button turns it off and removing it turns it on |
| 4 Approve, turn on, send | passed: one fake outbox line, 399 left, CRM draft shows Sent |
| 4 Stop all sending, suppression add and remove | passed: no Send while off or suppressed. A suppressed address can still be approved; it is refused at Send (contract section 6) |
| Opt out recorded in the CRM after approval | passed: no Send, reason shown |
| 5 CRM command menu over the page | passed: button off while open, on after closing |
| 6 Sign out in the frame | passed: frame asks again, the sender's own tab stays signed in |
| 7 Without `SENDER_FRAME_ANCESTOR` | passed: the browser refuses the frame (grey broken-page box), header link remains |
| 8 Safari | not tested |
| 9 Keyboard, narrow | partly: focus ring on the controls page buttons and links; no sideways scroll at 390px. Tabbing from the CRM into the frame was not tried |
| 10 Draft record | passed: "Review in the sender" and the line naming Approvals |
| Direct address, headers | passed: own tab works; top-level load `frame-ancestors 'none'` and DENY, frame load `frame-ancestors http://localhost:2120` |

### AI helpers (fake Claude; screens, signed-in user, real server)
Research, override, draft from a company, **fact check**, **reply helper** (suggests, records nothing), **follow-up** (only after other unsent drafts to that person were removed, as designed), **interview briefing** and **morning shortlist** by hand (1 draft, fact checked) all worked with no permission refusal. The AI route refuses an API key. The unattended morning run was **not** tried; the CRM has its cron job registered. Follow-up age was made by backdating the CRM's sent time.

### Screen fixes
| Id | Result in the running CRM |
|---|---|
| T18 | passed: lists opened from Overview show the row's count (the CRM drops the filter from the address bar) |
| T19 | passed on Overview (with a failed run) and Discover with form errors, light and dark: axe 0 contrast or name findings. The green and orange tags were not measured |
| T20 | passed: focus on the step heading; breadcrumb returns to Discover. Sidebar link unchanged, as recorded |
| T21 | passed: "2 found, 2 new", "Import 2 rows" |
| T22 | passed: two feeds in one run, each with its reason (no internet in the test CRM) |
| T30 | passed: focus after Override score, Save override, Choose facts and Discard changes stays in the panel |
| T31 | passed: at 390px row names wrap between words |
| T32 | passed: five at once with room for about one: 2 done, 3 refused, spent and held shown apart, stop not passed |
| T33 | passed: hostile answer saved score 0, no recommendation |
| T34 | passed: no table overflows at 390px |
| T35 | passed for colours and "Not recorded" (read from the CRM's field settings; the open list was not looked at). "No Outcome" unchanged, as recorded |

### Suites
| Command | Result |
|---|---|
| App `tsc`, `vitest run` | clean, 891 tests in 44 files |
| `test:integration` inside the new throwaway copy | 10 of 10. The first run gave 5 of 10: the CRM server was killed for lack of memory (`oom_kill` 2) during it |
| Sender typecheck, `npm test` | clean, 619 tests in 35 files (holds the section 14 cases) |
| Sender `npm run test:repeat` | 20 of 20 runs passed, 619 each |

Section 14 cases were not repeated by the live HTTP script. Section 16 is unchanged from the table below (all passes still hold; "runs on the selected deployment", Gmail OAuth and real Claude calls remain not testable without the owner).

**Memory.** With the 3.8 GB VM and the other containers running, a CRM server was killed or stopped answering more than once. Another session started the owner's CRM at 11:53 while a test copy ran; both stopped answering until the owner's was stopped again.

Not tested: a real Gmail, Claude or source; the owner's own CRM and sender; Safari, Firefox, a headed browser, a screen reader.

## Final check (2026-12-08, `fbd49b1`, app 0.8.0)

Throwaway CRMs only; the owner's CRM was stopped cleanly from 07:21 to 07:46 and started again (no install, no data change; it has no Knitting app). Claude was the stand-in inside the test container with the internet route removed (restored only to download packages); Gmail fake; sender a copy with its own throwaway Postgres; test browser blocked outside requests. `local/sender-db.env` was not used. No command was refused.

| Check | Result |
|---|---|
| App typecheck and unit tests | passed: 702 tests in 32 files |
| New install of 0.8.0 | passed (one expected retry while a new workspace builds); Analytics empty state shows zeros |
| Upgrade 0.7.2 to 0.8.0, large copy | passed: 259 records, 5377 values, 0 differences, no field removed; added `outreachMessages.removedFactIds` |
| Upgrade 0.7.2 to 0.8.0, copy with AI research and usage | passed: 117 records, 2386 values, 0 differences. The first attempt failed while downloading packages because the tester had cut the copy's network; rerun with network |
| Sender role script after upgrade | passed: locks `removedFactIds` |
| AI spend stop after upgrade | still enforced ($90.70 over a $90 stop, no call). Raised to $150 on the throwaway only, to make a new draft |
| Widget to fake send | passed: draft record > "Review in the sender" > sign in > approve > turn on > confirm > Send now; one outbox line; CRM copy Sent with time and Gmail ids; no warning text in the email |
| AI warnings beside Approve (T27) | passed: directly above Step 1 Approve, and above Send now on the confirmation (both visible at 1200x900). With eight warnings the Approve button is just below the first screen on review, so you scroll past them (`sender-review-ai-warnings.png`, `sender-confirm-ai-warnings.png`) |
| Draft body when the app's panels fail (T26) | passed: three panel errors, body and evidence readable under Fields; the review link is gone with the panels (`draft-record-widgets-failed.png`) |
| Outcome widget on a draft | passed: "Not recorded" before and after send; "Record outcome" opens the pipeline entry in a side panel (`record-outcome-side-panel.png`) |
| Pipeline entry page | passed: Opt out chosen in the Outcome field; within about 9 s the widget shows the address and what to do; link opens the sender's suppression list (after sign-in); adding the address as Opt-out works |
| Analytics | passed: sent 2, companies 7, people 7, addresses 3 (2 Valid), drafts 4, opt out 1 match the records; AI $90.72 and 39 tasks include deleted usage rows and exclude one from November; This month, Last month, Last 90 days |
| `test:integration` (T24) | unchanged code: 9 of 10 (`Rate limit exceeded`). With `vitest.integration.setup.ts` (waits and resends only a rate-limit refusal; no test changed): 10 of 10 in one run, 68 s, inside a throwaway copy |

End to end (section 14): this run covered AI draft > approve > fake send > message identifiers > outcome in a browser, on records created through the API. Import, verification, research and editing were shown in the M2 and M3 tests, not as one unbroken run.

Not tested: the outcome "Bounced" and the other outcome values on screen (unit tests only), keyboard on the Outcome widget, axe and long text on the M4 screens, the live section 14 cases over HTTP (sender core unchanged), T25, T28 and T29 on screen (unit tests only), the M1 to M3 screens again, a real Gmail, Claude, source or server.

## M3 test (2026-12-08, `44b2561`, app 0.7.2)

Throwaway CRMs only. Claude was a stand-in inside the test container: `api.anthropic.com` pointed at it, a test certificate, a made-up key typed into the app settings, and the container's internet route removed (outbound `ENETUNREACH`). Sender: a copy identical to the code on main, with its own throwaway Postgres container, the real CRM client, the limited "Knitting sender" key and the fake Gmail.

| Check | Result |
|---|---|
| M3-1: 0.7.0 (`3072a6b`) new and upgrade | **failed**: `[fieldMetadata] Label must not contain a comma (state)` and `[viewField] Field metadata not found` (label "Failed, not charged", `ai-usage.object.ts`). The upgrade changed nothing (5487 values). Typecheck and 528 tests passed. Fixed in 0.7.2 |
| App typecheck and unit tests, 0.7.2 | passed: 656 tests in 30 files |
| Sender typecheck and tests | passed: 476 tests, one run (code unchanged since `0a90b5a`) |
| New install, 0.7.2 | passed (75 s, one expected retry while a new workspace builds). Three build warnings: deprecated widget positions on the draft page |
| Upgrade 0.6.3 to 0.7.2 | passed: 259 records, 5377 values, 0 differences, no field removed; added `companyResearch`, `aiUsage`. The old copy was a copy of an earlier test CRM's volumes |
| No key | passed: clear message with the settings path, buttons off, facts and evidence still previewed, no request, no usage or research record |
| Key setting | passed: shown as `sk-********` after saving, not in the page |
| Research and score | passed: 24+20+15+11+8 = 78 added by Knitting, uncited claims dropped, injected posting named, cost $0.024 recorded, same input again costs nothing |
| Override | passed: 150 refused; 55 with a reason shown beside Claude's 78 |
| Draft with two facts removed | passed: removed facts not in the request, listed as removed, stay out on redraft |
| Failing answers | passed: 401, 429 and 400 recorded at $0; 500 and a dropped connection keep the worst case ($0.78) as "Cost unknown"; one call each, no retry; refusal, cut-off and unreadable answers save nothing; fallback priced per model; an edit made while Claude was writing is kept |
| AI notice and warnings | passed in both: at the top of the CRM panel; on the sender review page only under "Evidence", below the email and the Approve button (T27) (`ai-notice-crm.png`, `ai-notice-sender.png`) |
| AI draft to fake Gmail | passed: approve; edit in the CRM after approval: not sent, approval withdrawn; approve again, send once; CRM shows Sent with time and Gmail ids; no notice, evidence or removed fact in the email |

Not tested: a real Claude call or key (the model id, the `server-side-fallback-2026-07-01` header and `fallbacks` are only checked against the SDK); whether a real model follows the prompt; a changed or invalid limit in the app settings (unit tests only); research with a link pasted; `test:integration` at 0.7.x; the sender's 20-run repeat and live section 14 cases; Safari, Firefox, a headed browser, a screen reader, widths between 390 and 1440; the M2 screens again on 0.7.2.

## M2 retest (2026-12-08, `0a90b5a`, app 0.6.3)

Throwaway CRMs, the sender on its own database (`knitting_sender_m2q`, never `knitting_sender`) with the real CRM client and the limited key, fake Gmail.

### T14: an address that was never checked cannot be approved or sent
Each "refused" below means: Approve button disabled, a posted approve refused with the address reason, no "Send now", a posted send blocked, nothing in the fake outbox.

| Case | Result |
|---|---|
| Never checked | passed: refused |
| Created as Valid with no check record; with who and when but no checked address; with another address as checked | passed: CRM puts each back to Unverified; refused |
| Check recorded by hand (API, and once on the CRM record page) | passed: "Verified address" filled itself; approved and sent once to that address (`hand-check-on-record-page.png`) |
| Renamed after the check (approved before the rename) | passed: nothing sent, approval withdrawn, cannot be approved again |
| Renamed and Send pressed at once, before the CRM correction | passed |
| One update changing address and "Verified at" | passed: nothing sent; CRM clears the whole verification |
| One update changing address, who, when and Valid; send tried at once | passed: CRM still read Valid for a moment, sender refused ("The check in Knitting was for ...") |
| Bulk update of address and "Verified at" | passed |
| Draft pointed at an unchecked address after approval | passed: nothing sent |
| Pattern guess with a check recorded by hand; checked address later marked as a guess | passed: refused; earlier approval sends nothing |
| Checker (fake Reacher inside the container, app route, signed-in user) | passed: Valid with the checked address, then sent; a pattern guess becomes Risky |
| Renamed 4 s into a 10 s check | passed: "The address changed while it was being checked, so nothing was saved"; refused |
| Origin never chosen (CRM field default "Other") | **accepted** after a recorded check (T23) |

### Upgrade from 0.6.2 (`cd60514`)
- Reused the 0.6.2 copy from the first M2 test (21 contact methods, 26 drafts) and its sender database. App upgraded with the current `knitting.sh install-app`.
- CRM: 166 records, 3553 values compared, 0 differences, no field removed; added `contactMethods.verifiedAddress`.
- Old Valid records still read Valid with an empty "Verified address". An approval made before the upgrade: no "Send now", a posted send blocked and the approval voided. A new approval is refused. An unrelated edit does not fill the field.
- Changing "Verified at" to now (the `OWNER_TASKS.md` step) filled "Verified address"; the draft was approved, sent once and marked Sent in the CRM. The 4 earlier unknown results stayed unknown.
- That old copy listens on a different port inside than outside, so it needed a port forwarder to upgrade. The owner's CRM (2020 inside and out) does not.

### Other checks
| Check | Result |
|---|---|
| Discover > Add by hand, "Where the address came from" | passed: default "Not stated", with a note; the address was saved as Pattern guess and Unverified (`manual-add-origin-not-stated.png`) |
| Mirror and proxy links (T15) | passed, see G3 |
| T16: real `npm start`, send in flight, fake Gmail slowed | passed. Answer after 3 s: one Ctrl+C waited, recorded Sent, exit 2.2 s. Answer after 15 s: exit 5.3 s, `unknown` (`stopped`), slot kept. A second press 1 s later exits at once; after restart both are unknown and nothing was resent |
| T12 hidden characters in the browser | passed, see G5 |
| Widget to fake send, in the browser | passed: "Review in the sender" (new tab, no opener), sign in, approve, send, CRM shows Sent with time and Gmail ids (`regression-1` to `4-*.png`) |
| `install-app` on another port (T17) | passed on a copy created for port 2117: publish, install and sidebar tidy ran. That copy already held 0.6.3, so it was run with a temporary copy of the app numbered 0.6.4; the first try, with 0.6.3, stopped at "version must be higher" (T25) |
| "Try M2" steps 2 to 7 as written, new copy on 2020 | passed (the step 4 preview count line was not captured), except step 5's "Discover (sidebar)": on the "Import finished" screen the sidebar link does not leave it. The report now says "Back to Discover" |
| "Try M1" steps as written (empty database, `npm ci`, three demo drafts) | passed except the old step 9: Approve is now disabled for Lee Chen (Unverified) and Sam Patel (pattern guess), with the reason. Report updated (`try-m1-*.png`) |

---

## M1 end to end (fake Gmail, real CRM client, limited key)

| Step | Result | Evidence |
|---|---|---|
| Person, contact method and draft entered by hand in the CRM | passed | `crm-new-draft-by-hand.png`, `crm-contact-method-verified-by-hand.png` |
| Open with "Review in the sender" on the draft record (new tab, no opener) | passed | `1-crm-draft-record-widget.png` |
| Sign in, nothing blocked, favicon requested | passed, first attempt, back on the draft | `2-sender-sign-in-from-widget.png` |
| Review shows the verification record; approve | passed | `3-sender-review-light.png` |
| Sending off blocks Send; turn on; confirm; send | passed, one outbox line | `4` to `7-*.png` |
| Status, sent time and Gmail ids visible in the CRM | passed | `8-crm-draft-record-sent-*.png` |
| CRM draft edited after the confirmation page was loaded | not sent, approval withdrawn | script over HTTP |
| CRM unreachable at Send, then back | blocked with reason; same approval then sent once | script (sender pointed at a closed port) |

Not repeated this time: CRM stopped while a status change was waiting to be copied (passed in the first run).

## First-run defects, rechecked

| Id | Result | Evidence |
|---|---|---|
| T1 sign-in | fixed | New browser profile: favicon answered 204 with no cookie, signed in on attempt 1. Also 5 of 5 with a second tab opened on `/login` before submitting. |
| T2 review link | fixed | Link present on fresh install and after upgrade. |
| T3 narrow sender | fixed | No sideways scroll or letter-by-letter wrapping on any sender screen at 390px. |
| T4 contrast | fixed | axe: no contrast violation, light and dark, wide and narrow. |
| T5 `deletedAt`, `position` | fixed | Refused on update, bulk, REST, create and upsert; restore and delete refused. |
| T6 dropped database connection | fixed for idle pool connections | Terminated: warning logged, next request 200. Losing the process-lock connection (so also a database restart) still stops the sender, on purpose; it must be started again. |
| T7 verification record | fixed | "Checked by ..., 8 Dec 2026" read from the real CRM. |
| T8 sender database memory | not seen again | Limit now 512 MiB. |
| T9 CRM stop | **still open**, see below | |

## M2 regression of the M1 flow
Passed on the fresh 0.6.2 copy with the limited key: draft panel > "Review in the sender" > sign in > approve > turn sending on > confirm > Send; fake Gmail accepted one message; the CRM draft shows Sent with sent time and Gmail ids (`m1-regression-1` to `4-*.png`).

Ctrl+C on a real `npm start` with a browser open, three rounds (one with a silent socket): prompt back in about 9 ms, port freed, restart works. With a send in flight it also stops at once but skips the 5 second wait for Gmail (T16).

## Master plan section 14 concurrency cases

At `fbd49b1` (final check): the suite holding these cases, 492 tests, and 20 runs in a row all pass; live runs not repeated.

At `44b2561` the sender code is unchanged since `0a90b5a`; its 476 tests, which hold these cases, passed once. The 20-run and live results below are from `0a90b5a` and were not repeated.

All pass in the automated suite (20 runs, `0a90b5a`) and again over HTTP against the running sender, real CRM client and limited key (M2 retest). The live script's test addresses now carry a checked address, as 0.6.3 requires.

| Case | Live result |
|---|---|
| 399 accepted + 0 reserved, 8 parallel sends | exactly 1 sent, quota 400 |
| 400 accepted | blocked |
| 399 accepted + 1 reserved | blocked |
| Duplicate idempotency key (same form 10 times at once, then again) | 1 sent, 9 `already_sent` |
| Gmail refusal | `failed`, slot released |
| Ambiguous Gmail timeout | `unknown`, slot kept, not resent |
| Process killed mid-send, restarted | `unknown`, slot kept, not resent |
| Content changed after approval | old approval rejected (`content_changed`) |
| Suppressed address | blocked |
| Invalid or Unverified address at send time | blocked, approval voided |
| Kill switch off, approved message | blocked |

Also: bad CSRF token 403, CRM origin 403, a CRM API key instead of a session is redirected to sign-in, another message's idempotency key blocked, CRM status edited by hand sends nothing, CRM unreachable blocks and the same approval then sends once. When the CRM's rate limit (100 requests a minute) is hit, the sender blocks with `crm_unreachable` and sends nothing. Month boundary: suite only.

## Sender role limits (key created in Settings with role "Knitting sender")

Rechecked on 0.6.2. `node app/src/roles/sender-role.ts` ran twice cleanly.
- Reads: `outreachMessages`, `contactMethods`, `people`, `workspaceMembers`, `inboxThreads`, `inboxThreadParticipants`. Companies, discovery sources, discovery runs and the other objects are refused.
- Writes: the four sender fields; `updatedAt` is also accepted.
- Refused: `createdAt`, `createdBy`, `deletedAt`, `position`, body, subject, contact method, pipeline entry, facts, evidence, model, prompt and draft version; all other writes. The discovery route refuses this key.

## Live check of 1d19d2b (rebuilt image, opt-out and bounce block)

The owner's CRM was stopped with `./local/knitting.sh stop` during the test (database shut down cleanly) and started again afterwards: `/healthz` 200, still on its old image and volumes. Throwaway copies used their own app keys and sender database.

### Image
| Check | Result | Evidence |
|---|---|---|
| `docker build -t knitting-local:verify local` | passed | "rebranded 150 files", image `c17d96c292cb` |
| Fresh start on empty volumes | passed | healthy in 1 minute, no restart, 0 users and 0 workspaces (no demo). Two "relation does not exist" database errors before migrations ran |
| Configuration from environment only | passed | log: "Using environment variables only for configuration". Setting `CODE_INTERPRETER_TYPE` through the admin panel API as server admin: "Database configuration is disabled or unavailable". The old image does not log that line |
| Code interpreter off | passed | server and worker processes have `CODE_INTERPRETER_TYPE=DISABLED`; the server's driver factory gives `DisabledDriver`, which refuses to run code |
| Page branded Knitting | passed | title and manifest "Knitting", logo, sidebar, no "Twenty" on the sign-in page (`1-sign-in.png`) |

### Owner rebuild steps (`OWNER_TASKS.md` 2a), rehearsed
On a copy made from the owner's current image, with app 0.8.1 installed and made-up records, using copies of `knitting.sh` and `backup.sh` with throwaway names. Steps 1 to 5 each did what they say: backup saved and verified, clean stop, old image kept, container removed with both named volumes left, build and start healthy, step 5 printed its line. Before and after: every workspace table had the same row count and content hash, the counts of users, API keys, roles, apps, objects and fields were the same, and all 121 stored files were identical. Sign-in worked afterwards. `knitting.sh install-app` on the old image also worked (T25 repeat run not retried).

Not tested: the owner's own container and data, whether an already open browser session survives, and the "waiting background jobs are dropped" warning.

### Opt out and Bounced, real CRM, limited key, fake Gmail
Over HTTP with the same forms the pages post.

| Case | Result |
|---|---|
| Normal draft: approve, confirm, send | passed: fake Gmail accepted it, CRM shows Sent with time and ids |
| Opt out on the draft's own entry, after approval | passed: Send refused and approval withdrawn; Approve refused; the old approval sends nothing |
| Bounced, the same | passed |
| Opt out on `delta@`, draft to `delta+jobs@` (another person, no entry) | passed: confirmation page offers no Send, Send refused and withdraws, Approve refused, review page links to the entry |
| Bounced on `go.lf.tester@gmail.com`, draft to `golftester+crm@googlemail.com` | passed |
| Look-alike outside Gmail (`del.ta@` while `delta@` is opted out) | passed: not blocked, sent |
| Outcome set back to None, or the entry deleted | block lifts, as the CRM notice says |
| Sender role without pipeline entry access (made before 0.8.1) | passed: Approve and Send refused ("could not reach Knitting"), nothing sent; the same key works after running the role script again |
| Filters and paging | passed: the sender's `TwentyCrm` read 121 contact methods (2 pages), 230 emails (3 pages) and 133 blocking entries (2 pages); all 133 found, including one linked only through an email on each page. Addresses with `'`, `_`, `%`, `\` accepted |
| Suppression list | unchanged (0 rows), as designed |

Approval is withdrawn when Send is pressed. Opening the review or confirmation page shows the reason and offers no working Send but leaves the approval in place, which `CONTRACT.md` 2 allows.

Role limits: `stage`, `leadScore`, `rationale`, `lastActivityAt` are refused on read, filter, sort, group and nested reads; writing or creating an entry and reading companies are refused. `outcome` and `person` are readable. **`name` is readable too** (T36).

CRM notice on the pipeline entry page reads correctly for Opt out and Bounced (`2-*.png`, `3-*.png`), no page errors. With no draft on the entry it says "No email address is linked here" and then "refuses to email this address" (T37, `4-*.png`).

### Suites at `1d19d2b`
Sender typecheck clean, 562 tests in 33 files pass (holds the section 14 concurrency cases; one run, not 20, and the live concurrency script was not repeated). App typecheck clean, 707 tests in 32 files pass. `test:integration` and the fake-AI browser flow were not run.

## Master plan section 16

As of `1d19d2b` (app 0.8.1). Rows not touched by the live check keep their earlier evidence.

| Item | Result |
|---|---|
| Runs on the selected self-hosted deployment | not testable without the owner (works on local copies; production setup rehearsed by devops; no server) |
| Company, person, job and campaign workflows | passed on throwaway copies: records, imports, pipeline entry page and outcomes seen in the CRM. Creating a campaign by hand on screen was not tried (made through the API) |
| Discovery sources and contact provenance visible | passed, on fake responses and hand-written samples only |
| Unverified contacts cannot be sent to | passed (T23 is about the origin label; a recorded check is still required) |
| Claude research and drafts with usage tracking | passed on a fake Claude; real calls not testable without the owner |
| Gmail OAuth is secure | not testable without the owner (mocked Google tests pass) |
| Every email requires human approval | passed |
| 400 per month enforced by the database and concurrency-tested | passed |
| Ambiguous outcomes cannot cause blind duplicates | passed (fake Gmail) |
| Global kill switch | passed |
| Opt-outs and suppression | passed. A CRM Opt out or Bounced now stops sending (live check); it does not add to the suppression list, and the screen tells the owner to add the address |
| No automatic sending or follow-up | passed |
| Tests and documentation updated | passed: app 707, sender 562 (`1d19d2b`); integration 10 of 10 last run at `fbd49b1`. T36 doc mismatch corrected afterwards |
| Licence and deployment implications documented | passed: `DEPLOY_RUNBOOK.md`. The licence review itself is an owner task |

## Step B4 (tester): attacks on Part B (2026-12-10, MCP 0.3.0, tools-v2, app proposal queue)

Fakes only: a stand-in CRM (no permissions enforced) and a scripted Claude. No real CRM, Claude call, install, commit or push. The live checks of B3 (`npm run check:role`, one real session) are still the owner's and are **not done**.

New tests: `mcp/test/attack.test.ts` (63), `mcp/test/attack.stdio.ts` (10), `app/src/ai/__tests__/agent-proposal-attack.test.ts` (44). Each new file was run 10 times with no failure.

Suites after the fixes: `mcp` `npm test` 173 pass; `npm run test:stdio` 29 pass; `npm run typecheck` and `npm run check:tools` clean; `app` `yarn typecheck` clean, `yarn test` 1706 pass, 3 skipped (live), 1 file skipped. `test:integration` not run (needs the local server on port 2020; nothing it covers changed).

### Real bugs the tests found, fixed in the smallest way
| # | Bug | Fix |
|---|---|---|
| 1 | The CRM key survived in the audit step when split by hidden characters (zero-width space, joiner, soft hyphen, word joiner, BOM): `redactSecrets` ran before the cleaner took the hidden characters out, so the pieces joined again after the check. Also in a CRM error echo. | `mcp/src/redact.ts` searches a copy without hidden characters, as the app's `redactKeys` does. |
| 2 | A tool named with the key (or its first 80 characters) was written to the step's `toolName` and `name` unredacted: the name was cut before redaction. | `mcp/src/server.ts` and `audit.ts` redact before cutting. |
| 3 | `run_fact_check` cut a draft into sentences before redacting, so a key with a sentence break in it left pieces no later redaction could match. | `mcp/src/tools.ts` redacts subject and body first. |
| 4 | A call whose arguments are nested too deeply (JSON.stringify throws) was not recorded as a step, though refused calls must be. | `mcp/src/audit.ts` records "(arguments too deeply nested to show)". |
| 5 | A tool name with a leading space, a hidden character, or given as an array was matched to a real tool after cleaning; an object with a throwing `toString` made `callTool` throw. | `mcp/src/server.ts` looks the tool up by the exact name. |
| 6 | "Stop all agents" turned on while the paid check ran did not stop the draft being saved. | `app/src/ai/agent/proposal.ts` reads the switch again in `beforeSave`; the proposal ends REJECTED, the paid check is noted. |
| 7 | An MCP-source run that carried a lease held a slot and a company for the app's runs. | `app/src/ai/agent/lifecycle.ts` ignores MCP-source runs when counting active runs. |
| 8 | An MCP run whose last-sign time could not be read as a date was never closed. | `lifecycle.ts` treats an unreadable time as old, as proposals do. |

### Cases that held (did not fail where a failure was expected)
Prototype keys and prototype tool names; extra `to`, `bcc`, `contactMethodId`, `key`, `url`, `companyId`, `runId`, `state` on every tool; ids with whitespace, unicode lookalikes, null bytes, a million characters; Admin-capable key (rows or none, every tool, every later call); the stand-in returning pipeline entries, addresses and sender fields (no query asks, no output carries them); 40 calls at once against a cap of 5; four proposals at once (exactly three taken, in every arrival order); eleven in a day (exactly ten); the day boundary in India; five identical events at once (one paid check, one draft); a rewound state (no second payment); twin proposals (second refused by the existing "unsent draft to this address" rule before any check is paid); no Claude key; budget stop; a crash after the claim (cleanup closes it); a malformed line flood (3000 lines, one over 1 MB, 3 MB of garbage); two requests in one write (run in order); stdin closed or SIGTERM during a CRM call (run closed DONE, exit 0, stdout clean); `check:tools` fails on 20 kinds of edit including one space, a tab, CRLF, BOM and a zero-width character.

### Gaps that remain (not fixed, not a defect of the tests)
- SIGTERM or stdin closing waits for the call in progress. With a CRM that never answers the process ended after about 10 s (one CRM timeout); a call with several reads and writes could take several timeouts. A supervisor that sends SIGKILL first leaves the run RUNNING until the 2-hour cleanup. Closing stdin during a call also drops that call's answer (the client has gone).
- A line over 1 MB is read in full (3 MB was tried); there is no size limit in the SDK path. Memory use was not measured.
- A key-shaped string or the configured Claude key planted in company text is copied into a draft's "Also given to Claude" section and into the checker's prompt (`evidence.ts` strips email addresses only). The proposal answer, usage records and draft subject and body are free of it. Low; the planted text is already in the CRM.
- `runId` on a proposal is free text. A raw key (not this server) can use a fresh run id for each proposal, so only the 10 a day cap bounds it.
- Obfuscated addresses in a proposal ("name at example dot com") were not tried; a pattern cannot catch every spelling, and the owner reads every draft.
- Two proposals for one address at the same instant rely on the deterministic draft id (the CRM refuses a repeated id); the stand-in refuses it, the real CRM was not tried.
- A real CRM may answer the key check with a schema error rather than "forbidden" for an object the role cannot see; the server then refuses everything (fails closed). Only `check:role` shows which.

## Open defects

| Id | Severity | Defect | Owner |
|---|---|---|---|
| T36 | low | The sender's limited key can read a pipeline entry's **name** (`campaignContacts { name }`, filter by name, REST). The role saves the block, but the CRM always allows reading a record's title field (`isLabelIdentifierAlwaysReadable`). `sender-role.ts` (comments, output, self-check), `CONTRACT.md` 3a and its test say it is hidden. The sender itself never asks for it, and it cannot change what is sent. `OWNER_TASKS.md` wording corrected. | integrations, lead (contract) |
| T37 | low | CRM notice on a pipeline entry with no draft: "No email address is linked here" is followed by "the sender refuses to email this address". It should say it refuses this person's addresses. | frontend |

T36 and T37 follow-up: the wording in `sender-role.ts`, `CONTRACT.md` 3a and the notice is corrected (unit tests only, not re-checked live). The name stays readable; that is how the CRM works.
| T34 | low | Analytics at 390px: the reply counts are off screen (a long unwrapped cell makes the table scroll sideways), Source quality columns are cut, and the "Sources" header breaks letter by letter (`analytics-narrow.png`). **Fixed; unit tests and a 390px layout check outside the CRM** (headless Chrome: the old tables overflow, the new ones do not). | frontend |
| T35 | low | Outcome option colours in the CRM field do not fit the meaning (Rejection green, Interview orange, No response red) and differ from the widget's tags; the list offers both "No Outcome" and "None". **Colours and the "None" word fixed; unit tests only.** The option is now "Not recorded", as in the widget. **Not fixed:** "No Outcome" is still offered. The CRM adds it to any nullable field; making the field required changes an existing column, fails if a record holds no value and could not be tried without a server. | integrations |
| T28 | low | **Fixed; unit tests only.** If an API error message repeats the key, the screen hides it but the AI task record's "Note" stores it as text. Only seen with the fake; the real API is not known to repeat keys. | ai |
| T29 | low | **Fixed; unit tests only.** "Kept out of redrafts: project:<id>, ..." with raw ids shows in "Facts used" on the record and on the sender review page. | ai |
| T30 | low | Keyboard focus drops to the page body after "Override score", "Save override", "Choose facts" and "Discard changes". **Fixed; unit tests only.** The tests show which element asks for focus, not that the CRM gives it. | frontend |
| T31 | low | At 390px the score table splits row names mid-word ("relevanc / e"). **Fixed; unit tests only.** The split was not reproduced outside the CRM. | frontend |
| T32 | low | Near the stop, five tasks started together are all refused although one would fit, and the message counts the others' holds as spent ($90.99 when $88.60 was). Fails safe. **Fixed; unit tests only.** One of the tasks that block each other waits for the rest; the message shows held amounts apart from spent ones. | ai |
| T33 | low | A research answer with nothing backed saves score 0 but keeps Claude's "Apply" and its reason ("Score 100." from the hostile fake). **Fixed; unit tests only.** No recommendation is saved and the reason says nothing was backed. | ai |
| T23 | low | A contact method made without choosing "Discovery source" is saved as "Other" (the field's default, `contact-method.object.ts`), and the sender counts that as a stated origin, so after a recorded check it can be sent to. CONTRACT 3a says an origin the owner did not state is treated as a guess. A guessed address typed straight into the CRM is only caught if the owner marks it. | integrations |
| T25 | low | `knitting.sh install-app` cannot be run twice for the same app version: publishing stops with "version must be higher than the currently deployed version". Its advice "run this again" after a failed install would hit the same stop (inferred from the script order, not reproduced that way). **Fixed (devops, 2026-12-08, `local/app-publish.sh`; tester not yet):** a repeat run says the version is already there, installs nothing new and exits 0. Run twice with app 0.7.3 through `knitting.sh install-app` on a throwaway copy and through `knitting-prod.sh install-app`. | devops |
| T18 | low | Overview rows open the unfiltered list, not the filtered view in `DESIGN_SPEC.md` 4.1 ("failed 9" opens all 19 sources). **Fixed; unit tests only.** Rows pass the filter in the list address; the CRM reading it was checked in its source only. | frontend |
| T19 | low | Contrast under 4.5:1: light green tag 4.35, orange tag 3.86, light error text 3.85, dark "Open approvals" link 3.82. Accessible names of Overview run rows differ from their text. **Fixed; unit tests only.** Contrast is computed from the theme values, not measured in a browser; axe not rerun. | frontend |
| T20 | low | The "Discover" breadcrumb on mapping and preview goes back one step, not to Discover; focus drops to the page body when a step opens. The sidebar "Discover" link does nothing while a Discover step or "Import finished" is open. **Partly fixed; unit tests only.** Breadcrumb and focus are fixed. **Not fixed:** the sidebar "Discover" link during a step. The app is told only the page path, query and hash, none of which change on that click. | frontend |
| T21 | low | Confusing wording and data: "4 found · 4 new · 4 duplicates", CSV "1 found · 3 new", "1 open jobs", "Import 1 record" creating several records; failed sources are saved without a company name, so many rows read "Careers page". **Fixed; unit tests only.** The button now says "Import {n} rows" (`DESIGN_SPEC.md` 4.2 says "records"). Run counts are rows. Runs recorded earlier keep their old counts; a source saved without its company is renamed on its next run that names one. | integrations, frontend |
| T22 | low, gap | No multi-source run on the screen. **Fixed; unit tests only.** Tick saved sources and feeds, then "Run selected sources" (up to 20). | frontend, integrations |
| T9 | low | Fixed for `./local/knitting.sh stop` (every stop in this run: "database shut down cleanly"). Plain `docker stop` and a reboot can still kill the CRM database (not retested). | devops |

Closed at `fbd49b1` (final check): T24, T26, T27. T28 and T29 are fixed with unit tests, not rechecked on screen.

Closed and retested: T10 (Ctrl+C), T11 (`createdAt`, `createdBy`), T13 (Valid green, Risky orange, Invalid red), and at `0a90b5a` T12 (hidden characters, browser), T14 (unchecked address), T15 (mirror links), T16 (Ctrl+C during a send), T17 (`install-app` on another port).

T18 to T22 and T30 to T35 were changed afterwards (see their rows) and have not been checked in a running CRM.

Not tested in M2: any real job board, feed, careers page, Hunter or Reacher (the Reacher path was run against a fake server in the retest; Hunter was not, and no screen offers a check), real Gmail or Google, a server, Safari, Firefox, a headed browser, a screen reader, widths between 390 and 1440, CSV files over 500 rows or near 2 MB in the browser, the month boundary live.

Not repeated in the retest: the M2 screen checks (G5 table, light, dark, keyboard, narrow, axe), Overview and sidebar screenshots, CSV and LinkedIn-export imports beyond the "Try M2" lines, the upgrades from 0.3.1 and M1, the discovery route refusing API keys, and the sender role limits (the role script ran once on the new copy).

Spec items still missing: "Approvals" sidebar link, "updated {time}" in the panel, "Send results to check" row on Overview (5 unknown results were not listed), company name and the "Why this person", Company and Job sections in the sender.
