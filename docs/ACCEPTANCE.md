# Quality gates

The tester fills in evidence (command and result, or screenshot path). A box is ticked only with evidence. A gate that fails blocks the work that depends on it.

**M1 test run: 2026-12-08 01:10 to 02:00 IST, commit `64ff646` (app 0.5.0). Branch `fix/g2-review` (`7df7b48`) was not merged and not tested here. Result: M1 does not pass.** Two blockers (T1, T2 below). Fake Gmail only; no real Google or provider was contacted. Screenshots are in `docs/screenshots/m1/`.

## G1 Design (before screens are built)
- [x] `DESIGN_SPEC.md` covers every screen in master plan 19.3 with loading, empty, error and filled states.
  - Evidence: all ten 19.3 screens are in the section 9 table; their state text read in sections 1.10, 2.2 to 2.5 and 4.1 to 4.10. Outreach pipeline and parts of Jobs rely on the CRM's native states.
- [ ] It follows `knitting/DESIGN.md` and the current UI in `knitting-app/`.
  - Partly checked only: sender and CRM screenshots share the look (aubergine sidebar, plum accent, serif headings). No line-by-line audit. Known difference: DESIGN.md asks for a command for every action; M1 command items were left out.

## G2 Sending safety (before any other part may rely on the sender)
- [x] All of `CONTRACT.md` section 9 passes against real Postgres, 20 runs in a row.
  - Evidence: `npm run test:repeat` on a copy of `knitting-sender` using its own databases (`knitting_sender_tester*`): "run 20/20: pass · Tests 301 passed (301)". Typecheck clean. Must be repeated after `fix/g2-review` is merged.
- [x] Reviewer reports no open critical or high finding.
  - Evidence: `RUN_STATE.md` reviewer row (3 medium and low findings; fixes on `fix/g2-review`, not merged). The reviewer did not report T1, which fails closed.

## G3 Data and discovery
- [ ] Every discovered record has source, time and evidence. Re-import creates no duplicates.
- [x] Guessed or unbacked addresses cannot stay `VALID`.
  - Evidence: in the browser, a hand-added address marked Valid without "Verified by" and "Verified at" went back to Unverified; with both filled it stayed Valid. `test:integration` covers the pattern-guess case. The CRM shows no message explaining the revert.
- [x] App installs fresh and upgrades from 0.3.1 without losing records.
  - Upgrade: 0.3.1 (`92a8f0f`) installed on a new container, records seeded, upgraded to 0.5.0. 74 records in 11 objects, 1456 field values compared, 0 differences; only new object is `outreachMessage`; no field removed.
  - Fresh: 0.5.0 installed on a second new container (one automatic retry while the new workspace built its schema). `yarn test:integration` there: 3 of 3 pass (run inside the container after `twenty app generate-client`; on the host it fails with "CoreApiClient was not generated").
- [ ] Manual add and CSV import save a record with its source.
- [ ] Greenhouse, Lever and Ashby adapters pass on saved samples; unstated salary and remote policy stay empty or Unknown.
- [ ] Funding feed adapters (Entrackr, Inc42, TechCrunch) pass on saved samples; unstated amount or round stays empty.
- [ ] A failed source shows its reason and the run is "Partly done"; other sources still finish.
- [ ] No code fetches LinkedIn, Crunchbase or the Y Combinator directory, including pasted links and redirects.

## G4 AI
- [ ] Drafts use only approved facts and supplied evidence; injection samples have no effect.
- [ ] Budget hard stop works. AI code cannot approve or send.

## G5 Screens
- [ ] Each screen checked in a browser: light and dark, keyboard only, narrow width, long text. **FAILED** (T3, T4). Headless Chrome 158; narrow means 390px only. Sender screens after sign-in were reached with `/favicon.ico` blocked in the test browser (T1).

| Screen | Light, dark | Keyboard only | Narrow 390px | Long text |
|---|---|---|---|---|
| Sender: sign in | pass | pass (with T1 workaround) | pass | n/a |
| Sender: review, waiting / approved / sent / not sent | contrast fail | pass (open, approve, send) | top bar broken | wraps, pass |
| Sender: send confirmation | pass | pass | top bar broken | pass |
| Sender: unknown result, resolve | seen light and dark | not tested | seen; top bar broken | not tested |
| Sender: queue | contrast fail | not tested | **page scrolls sideways** (757px) | ellipsis, pass |
| Sender: controls | pass | pass (stop and turn on) | top bar broken | n/a |
| Sender: suppression, bounce confirm, not found | suppression dark contrast fail | not tested | top bar broken | not tested |
| CRM: draft record and widget | pass (widget only with the T2 test patch) | link reached in 26 Tabs, Enter opens sender | pass | pass |
| CRM: drafts list and views | pass (views light only) | not tested | pass (native table scrolls inside) | pass |
| CRM: Overview | pass | not tested | screenshot only | n/a |

  - Long text and hostile text: markup shown as text, no script or dialog ran, zero-width and U+202E marked and counted.
  - Not tested: screen reader, a headed browser, Safari, Firefox, widths between 390 and 1440, bounce and reply recording in the browser, Gmail connect pages, sender database error page.
- [ ] No console errors, dead buttons or placeholder data. **FAILED**: sign-in button does nothing useful (T1, 403 in the console); draft widget shows a permission error (T2). Other console errors seen were an intended 404 and one 500 while the sender database was restarting (T6). Errors inside the CRM widget's own sandbox may not reach the browser console.
- [ ] M2 interface section: screenshots of the simplified sidebar and Overview from a running throwaway copy (the owner's own CRM is not changed during the run).

## G6 Security
- [ ] No secret in the repository, logs, browser bundle or error pages.
- [ ] Approval page checks in `CONTRACT.md` section 8 tested.
- [ ] Dependency audit run; high findings fixed or explained.

## G7 Production readiness (prepared and rehearsed locally, not deployed)
- [ ] Uses production CRM images and `NODE_ENV=production`, not the development image.
- [ ] Logic functions work with the production setting (they are disabled by default).
- [ ] TLS reverse proxy, only needed ports open, secrets outside the repository.
- [ ] The Knitting name and theme from `local/` also apply to the production images.
- [ ] Health checks, restart policy, log rotation, disk-space and failed-backup warnings.
- [ ] Encrypted backups of both databases and files; a restore into empty volumes verified.
- [ ] Upgrade and rollback runbook tried once.
- [ ] Licence duties for the modified build written down (AGPL source offer, trademark).

## G8 Handoff
- [ ] A clean start from the written steps works.
- [ ] `OWNER_TASKS.md` names every value and where it goes.
- [ ] Report lists passed, failed and untested items.

---

## M1 end to end (fake Gmail, real CRM client, limited key)

| Step | Result | Evidence |
|---|---|---|
| Person, contact method and draft entered by hand in the CRM | passed | `crm-new-draft-by-hand.png` |
| Open from the draft record | **failed** (T2). With a test-only read permission on a throwaway copy the link works and opens the draft in a new tab | `FAIL-draft-record-widget-permission.png`, `diag-crm-widget-*.png` |
| Sign in to the sender | **failed** (T1) | 6 of 6 refused in a new browser profile |
| Review, approve (queue and `/open?crm=` link from the CRM origin) | passed after the T1 workaround | `sender-review-*.png` |
| Unverified address blocks Send | passed | `sender-approved-but-blocked-unverified-light.png` |
| CRM edit while the confirmation page was open: not sent, approval withdrawn | passed | `sender-blocked-changed-after-approval-light.png` |
| Send through fake Gmail (one outbox line) | passed | `sender-sent-light.png` |
| Status, sent time and Gmail ids visible in the CRM | passed | `crm-draft-record-sent-light.png` |
| Timeout gives Unknown, resolve by hand, status copied | passed | `sender-unknown-result-light.png` |
| CRM stopped at Send: blocked, approval kept | passed | `sender-crm-down-blocked-light.png` |
| CRM stopped during a status change: copied after it returned | passed (35 s) | script output |

## Master plan section 14 concurrency cases

All pass in the automated suite (`test/integration/concurrency.test.ts`, `send-checks`, `gmail-outcomes`, `approval-content`) and again over HTTP against the running sender and CRM.

| Case | Live result |
|---|---|
| 399 accepted + 0 reserved, 8 parallel sends | exactly 1 sent, 7 `monthly_cap`, quota 400+0 |
| 400 accepted | blocked |
| 399 accepted + 1 reserved | blocked |
| Duplicate idempotency key (same form 10 times at once, then again) | 1 sent, 9 `already_sent` |
| Ambiguous Gmail timeout | `unknown`, not resent |
| Content changed after approval | old approval rejected |
| Suppressed address | blocked |
| Invalid or unverified address | blocked, approval voided |
| Kill switch off, approved message | blocked |

Also: bad CSRF token 403, CRM origin 403, a CRM API key instead of a session is redirected to sign-in, CRM status edited to SENT sends nothing.

## Sender role limits (key created in Settings with role "Knitting sender")

`node knitting-app/src/roles/sender-role.ts` ran twice cleanly.
- Reads: `outreachMessages`, `contactMethods`, `people`, `workspaceMembers`, and the system objects `inboxThreads` and `inboxThreadParticipants` (AI chat thread titles and last message text; none existed to read). Refused: 41 other objects, including companies, jobs, pipeline entries and candidate data, also through relations (a person's `companyId` is visible, the company is not).
- Writes allowed: the four sender fields; creating an empty draft; `position`; **`deletedAt`** (T5).
- Refused: every other draft field (single, bulk, upsert, REST); create with text; delete and destroy mutations; any change to people, contact methods or companies; roles, API keys, objects, app variables; sending email through the CRM.

## Master plan section 16

| Item | Result |
|---|---|
| Runs on the selected self-hosted deployment | not testable without the owner (works on local throwaway copies; no server) |
| Company, person, job and campaign workflows | failed: incomplete. Person, contact and draft walked in the UI; job, campaign and pipeline links only by integration test |
| Discovery sources and contact provenance visible | failed: discovery not built (M2). Provenance fields exist on contact methods |
| Unverified contacts cannot be sent to | passed |
| Claude research and drafts with usage tracking | failed: not built (M3); real calls need the owner's key |
| Gmail OAuth is secure | not testable without the owner (mocked Google tests pass) |
| Every email requires human approval | passed |
| 400 per month enforced by the database and concurrency-tested | passed |
| Ambiguous outcomes cannot cause blind duplicates | passed (fake Gmail) |
| Global kill switch | passed |
| Opt-outs and suppression | passed for the exact address; address variants are a reviewer finding fixed only on the unmerged branch |
| No automatic sending or follow-up | passed (one call to Gmail send, reached only from a signed-in POST; the one timer copies status) |
| Tests and documentation updated | failed: T1 and T2 passed every existing test |
| Licence and deployment implications documented | failed: incomplete. Licence notes in `KNITTING_REPOSITORY_AUDIT.md`; deployment write-up (G7) not done |

## Open defects from this run

| Id | Severity | Defect | Owner |
|---|---|---|---|
| T1 | blocker | **Nobody can sign in to the sender.** The browser asks for `/favicon.ico`; it is not a public path, so it redirects to `/login`, which sets a new `knitting_sender_login` cookie. The token in the form no longer matches and `POST /login` answers 403 "Your session ended". `knitting-sender/src/http/app.ts` (`PUBLIC_PATHS`, `renderLogin`). A public `/favicon.ico` answering 204 fixed it in a scratch copy. Tests use `app.inject`, which never asks for a favicon. Not fixed on `fix/g2-review`. | backend |
| T2 | blocker | **No "Review in the sender" link.** Widget shows "Could not load the sender status: Entity performing the request does not have permission". `knitting-app/src/roles/function.role.ts` gives no read access to `outreachMessage`. Read-only access fixed it in a scratch copy. The test "is not writable by the app role" (`outreach-message.test.ts`) requires the object to be absent, so it must instead require no write access. | integrations |
| T3 | high | Narrow sender: the top bar wraps letter by letter and overlaps the header on every signed-in page; the queue scrolls sideways (spec 2.1 and 2.3). `sender-queue-narrow.png` | frontend |
| T4 | medium | Contrast below 4.5:1 (axe): status tags 3.95 to 4.35, warning text 4.3, dark-mode links 3.99. | frontend |
| T5 | medium | Sender key can hide any draft by setting `deletedAt` (and restore it), although the role forbids delete. Lock `deletedAt` in `sender-role.ts` and re-prove status writes. | integrations |
| T6 | medium | The sender process exits when Postgres drops an idle connection (no `error` handler on the pool, `src/db/pool.ts`). Seen when the database restarted. | backend |
| T7 | low | Review page always says "No verification record": `twenty-crm.ts` does not read `verificationProvider` or `verifiedAt` (spec 1.3). | backend |
| T8 | low | `knitting-sender-db` (256 MiB limit) had a Postgres process OOM-killed while two test suites ran at once. | devops |
| T9 | low | `./local/knitting.sh stop` uses the 10 s default; the CRM container ends with exit 137 and Postgres runs crash recovery on the next start. | devops |

Spec items still missing (already noted by the frontend): "Approvals" sidebar link, "updated {time}" in the widget, "Send results to check" row on Overview, company name in the sender.

