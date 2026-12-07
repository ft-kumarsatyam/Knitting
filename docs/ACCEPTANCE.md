# Quality gates

The tester fills in evidence (command and result, or screenshot path). A box is ticked only with evidence. A gate that fails blocks the work that depends on it.

**M2 test: 2026-12-08 04:10 to 05:15 IST, commit `cd60514` (app 0.6.2). Result: M2 does not pass yet.** Discovery, imports, duplicates, the Overview, the sidebar and upgrades work on throwaway copies, and the M1 flow still works. It does not pass because an address that was never checked can still show `VALID` and the sender then accepts it (T14; reviewer's three medium findings, `CONTRACT.md` section 3a is not in the tested build). Mirror copies of the forbidden sites are also fetched (T15). Fixes exist on `fix/m2-app` and `fix/m2-sender`; they are not merged and were **not tested**. Merge them, then retest. Every web source, feed and checker was faked: no live site, provider, Gmail or Google was contacted, apart from the CRM's own company icon lookups at twenty-icons.com from the test browser (made-up domains). Screenshots are in `docs/screenshots/m2/`.

**M1 retest: 2026-12-08 02:10 to 03:15 IST, commit `656532e` (app 0.5.1). Result: M1 passes** for the milestone as defined: a contact and draft entered by hand in the CRM, opened from the draft record's "Review in the sender" link, approved, sent through the fake Gmail, status back in the CRM. No workaround and no blocked request was used. Fake Gmail and fake data only; no real Google or provider was contacted, and nothing was deployed. Defects T9 to T13, open at that time (status below), do not let anything be sent without approval. The first run (`64ff646`, did not pass, T1 to T9) is in Git history at `92b8ae2`. Screenshots are in `docs/screenshots/m1-retest/`.

## G1 Design (before screens are built)
- [x] `DESIGN_SPEC.md` covers every screen in master plan 19.3 with loading, empty, error and filled states.
  - Evidence: all ten 19.3 screens are in the section 9 table; their state text read in sections 1.10, 2.2 to 2.5 and 4.1 to 4.10. Outreach pipeline and parts of Jobs rely on the CRM's native states.
- [ ] It follows `knitting/DESIGN.md` and the current UI in `knitting-app/`.
  - Partly checked only: sender and CRM screenshots share the look (aubergine sidebar, plum accent, serif headings). No line-by-line audit. Known difference: DESIGN.md asks for a command for every action; M1 command items were left out.

## G2 Sending safety (before any other part may rely on the sender)
- [x] All of `CONTRACT.md` section 9 passes against real Postgres, 20 runs in a row.
  - Evidence: `npm run test:repeat` on a copy of `knitting-sender` with its own databases (`knitting_sender_tester*`): "run 20/20: pass · Tests 386 passed (386)". Typecheck clean. No Postgres process was killed during the runs.
  - M2 rerun at `cd60514` on databases `knitting_sender_m2q*`: "run 20/20: pass · Tests 423 passed (423)". Typecheck clean.
- [x] Reviewer reports no open critical or high finding.
  - Evidence: `RUN_STATE.md` reviewer row; its fixes are merged (`554a00a`). The later fix commits (`d7f9d91`, `656532e`) were tested here but have no reviewer report recorded.

## G3 Data and discovery
**Does not pass yet: one item is open (T14).** App typecheck clean; `vitest run` 331 tests in 18 files pass (the 8 discovery and contact files: 198). `test:integration` 8 of 8 (discovery 5, app 3), run inside a fresh throwaway copy with its internet route removed.
- [x] Every discovered record has source, time and evidence. Re-import creates no duplicates.
  - Browser: manual add and CSV records show source, time and evidence. Re-adding gives "Already in Knitting" with Import disabled; a look-alike is "Possible duplicate" and unticked; re-importing both CSV files gave 0 new and unchanged counts. All six adapters on saved samples against the real CRM: first import 8 companies, 7 jobs, 5 signals; second import 0.
  - A CSV row without a link has an empty source link; the file name and row number are in the evidence.
- [ ] Guessed or unbacked addresses cannot stay `VALID`.
  - Works: a guessed address is saved as Pattern guess and Unverified; changing an address on the record page resets Valid to Unverified and clears provider, time and reason (a capitals-only change keeps it).
  - **Fails (T14):** one update that changes the address and "Verified at" together gets no correction, so the new, unchecked address stays `VALID`. Shown by calling `getContactMethodCorrections` on the tested code; not reproduced through the CRM screen.
- [x] App installs fresh and upgrades from 0.3.1 without losing records.
  - 0.6.2 installs on a new container.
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
  - Pasted links are stored, not fetched. Redirects (including two hops, `lnkd.in` and a redirecting `robots.txt`) end in "Never fetched"; the fake network saw no connection to those hosts. 16 unusual spellings refused, pasted and redirected.
  - Limit (T15): archive, cache, translate and reader-proxy addresses that carry copies of those pages **are** fetched.
- Also: the discovery route refuses the Admin and sender API keys for list, preview, import, run and verify ("Discovery can only be used by a signed-in person, not with an API key.", HTTP 200 with `ok: false`); no credentials 403, bad token 401; nothing was created. `HUNTER_API_KEY` and `REACHER_SECRET` are password fields, masked after saving, absent from the page and the API reply (`settings-checker-variables-masked.png`).

## G4 AI
- [ ] Drafts use only approved facts and supplied evidence; injection samples have no effect.
- [ ] Budget hard stop works. AI code cannot approve or send.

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

  - M2 long and hostile text: no sideways overflow, no dialog or script; hidden bidi characters are removed on import. With the discovery route forced to fail, the screen says "Could not load discovery" with "Try again". Focus drops to the page body when a Discover step opens (T20).

  - Long and hostile text: markup shown as text, no script or dialog ran. Zero-width, soft hyphen, bidi override and isolate, and tag characters show as markers on the review page and the send confirmation, in subject and body (`hidden-characters-*.png`). Gaps: T12.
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

All pass in the automated suite (20 runs, `cd60514`) and again over HTTP against the running sender, real CRM client and limited key (M2 run).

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
| Invalid address at send time | blocked, approval voided |
| Kill switch off, approved message | blocked |

Also: bad CSRF token 403, CRM origin 403, a CRM API key instead of a session is redirected to sign-in, another message's idempotency key blocked, CRM status edited by hand sends nothing, CRM unreachable blocks and the same approval then sends once. When the CRM's rate limit (100 requests a minute) is hit, the sender blocks with `crm_unreachable` and sends nothing. Month boundary: suite only.

## Sender role limits (key created in Settings with role "Knitting sender")

Rechecked on 0.6.2. `node knitting-app/src/roles/sender-role.ts` ran twice cleanly.
- Reads: `outreachMessages`, `contactMethods`, `people`, `workspaceMembers`, `inboxThreads`, `inboxThreadParticipants`. Companies, discovery sources, discovery runs and the other objects are refused.
- Writes: the four sender fields; `updatedAt` is also accepted.
- Refused: `createdAt`, `createdBy`, `deletedAt`, `position`, body, subject, contact method, pipeline entry, facts, evidence, model, prompt and draft version; all other writes. The discovery route refuses this key.

## Master plan section 16

As of `cd60514`.

| Item | Result |
|---|---|
| Runs on the selected self-hosted deployment | not testable without the owner (works on local throwaway copies; no server) |
| Company, person, job and campaign workflows | failed: incomplete. Companies, people and jobs can be added or imported and seen in the CRM; campaign and pipeline links were only exercised by integration test |
| Discovery sources and contact provenance visible | passed, on fake responses and hand-written samples only. No real source contacted |
| Unverified contacts cannot be sent to | failed: every state other than Valid is blocked, but an unchecked address can carry Valid (T14) |
| Claude research and drafts with usage tracking | failed: not built (M3); real calls need the owner's key |
| Gmail OAuth is secure | not testable without the owner (mocked Google tests pass) |
| Every email requires human approval | passed |
| 400 per month enforced by the database and concurrency-tested | passed |
| Ambiguous outcomes cannot cause blind duplicates | passed (fake Gmail) |
| Global kill switch | passed |
| Opt-outs and suppression | passed (exact address live; address variants by `address-variants.test.ts`) |
| No automatic sending or follow-up | passed |
| Tests and documentation updated | passed for what is built (T15 to T21 have no test) |
| Licence and deployment implications documented | failed: incomplete. Licence notes in `KNITTING_REPOSITORY_AUDIT.md`; deployment write-up (G7) not done |

## Open defects

| Id | Severity | Defect | Owner |
|---|---|---|---|
| T14 | medium, **blocks M2** | An address that was never checked can show `VALID` and the sender, which checks only that label, accepts it after approval. See G3. Reviewer's three medium findings; fix on `fix/m2-app` and `fix/m2-sender`, untested. | integrations, backend |
| T15 | low | Archive, cache, translate and reader-proxy links to LinkedIn or Crunchbase pages are fetched (`web.archive.org`, `*.translate.goog`, `r.jina.ai`, `webcache.googleusercontent.com`; shown with a fake transport). The sites themselves are never contacted. | integrations |
| T16 | low | Under `npm start`, one Ctrl+C reaches the sender twice (terminal and npm), so it logs "second stop signal: exiting now" and skips the 5 s wait for Gmail and the lock release. A send in flight stays `sending`; the next start marks it `unknown` and does not resend. Run directly with `node`, it waits as designed. `src/http/shutdown.ts`. | backend |
| T17 | low | `knitting.sh install-app` fails when `KNITTING_PORT` is not 2020 ("Could not reach http://localhost:<port>"). Tested by adding a port forwarder inside the throwaway container. | devops |
| T18 | low | Overview rows open the unfiltered list, not the filtered view in `DESIGN_SPEC.md` 4.1 ("failed 9" opens all 19 sources). | frontend |
| T19 | low | Contrast under 4.5:1: light green tag 4.35, orange tag 3.86, light error text 3.85, dark "Open approvals" link 3.82. Accessible names of Overview run rows differ from their text. | frontend |
| T20 | low | The "Discover" breadcrumb on mapping and preview goes back one step, not to Discover; focus drops to the page body when a step opens. | frontend |
| T21 | low | Confusing wording and data: "4 found · 4 new · 4 duplicates", CSV "1 found · 3 new", "1 open jobs", "Import 1 record" creating several records; failed sources are saved without a company name, so many rows read "Careers page". | integrations, frontend |
| T22 | low, gap | No multi-source run on the screen. | frontend, integrations |
| T9 | low | Fixed for `./local/knitting.sh stop` (every stop in this run: "database shut down cleanly"). Plain `docker stop` and a reboot can still kill the CRM database (not retested). | devops |
| T12 | closed in code | Hidden-character markers: fixed and covered by the sender tests; not rechecked in a browser. | |

Closed and retested: T10 (Ctrl+C), T11 (`createdAt`, `createdBy`), T13 (Valid green, Risky orange, Invalid red).

Not tested in M2: any real job board, feed, careers page, Hunter or Reacher (checking an address through a provider was not exercised and no screen offers it), real Gmail or Google, a server, Safari, Firefox, a headed browser, a screen reader, widths between 390 and 1440, CSV files over 500 rows or near 2 MB in the browser, the month boundary live, and the two fix branches.

Spec items still missing: "Approvals" sidebar link, "updated {time}" in the panel, "Send results to check" row on Overview (5 unknown results were not listed), company name and the "Why this person", Company and Job sections in the sender.
