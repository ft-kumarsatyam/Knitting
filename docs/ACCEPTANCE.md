# Quality gates

The tester fills in evidence (command and result, or screenshot path). A box is ticked only with evidence. A gate that fails blocks the work that depends on it.

**M1 retest: 2026-12-08 02:10 to 03:15 IST, commit `656532e` (app 0.5.1). Result: M1 passes** for the milestone as defined: a contact and draft entered by hand in the CRM, opened from the draft record's "Review in the sender" link, approved, sent through the fake Gmail, status back in the CRM. No workaround and no blocked request was used. Fake Gmail and fake data only; no real Google or provider was contacted, and nothing was deployed. Open defects T9 to T13 (below) do not let anything be sent without approval. The first run (`64ff646`, did not pass, T1 to T9) is in Git history at `92b8ae2`. Screenshots are in `docs/screenshots/m1-retest/`.

## G1 Design (before screens are built)
- [x] `DESIGN_SPEC.md` covers every screen in master plan 19.3 with loading, empty, error and filled states.
  - Evidence: all ten 19.3 screens are in the section 9 table; their state text read in sections 1.10, 2.2 to 2.5 and 4.1 to 4.10. Outreach pipeline and parts of Jobs rely on the CRM's native states.
- [ ] It follows `knitting/DESIGN.md` and the current UI in `knitting-app/`.
  - Partly checked only: sender and CRM screenshots share the look (aubergine sidebar, plum accent, serif headings). No line-by-line audit. Known difference: DESIGN.md asks for a command for every action; M1 command items were left out.

## G2 Sending safety (before any other part may rely on the sender)
- [x] All of `CONTRACT.md` section 9 passes against real Postgres, 20 runs in a row.
  - Evidence: `npm run test:repeat` on a copy of `knitting-sender` with its own databases (`knitting_sender_tester*`): "run 20/20: pass · Tests 386 passed (386)". Typecheck clean. No Postgres process was killed during the runs.
- [x] Reviewer reports no open critical or high finding.
  - Evidence: `RUN_STATE.md` reviewer row; its fixes are merged (`554a00a`). The later fix commits (`d7f9d91`, `656532e`) were tested here but have no reviewer report recorded.

## G3 Data and discovery
- [ ] Every discovered record has source, time and evidence. Re-import creates no duplicates.
- [x] Guessed or unbacked addresses cannot stay `VALID`.
  - Evidence: in the browser, a hand-added address marked Valid without "Verified by" and "Verified at" went back to Unverified; with both filled it stayed Valid. `test:integration` covers the pattern-guess case. The CRM shows no message explaining the revert.
- [x] App installs fresh and upgrades from 0.3.1 without losing records.
  - Upgrade: 0.3.1 (`92a8f0f`) installed on a new container, records seeded, upgraded to 0.5.1. 74 records in 11 objects, 1456 field values compared, 0 differences; the only new object is `outreachMessage`; no field removed. A draft added afterwards shows the "Review in the sender" panel (`upgrade-draft-widget.png`).
  - Fresh: 0.5.1 installed on a second new container. App typecheck clean, 60 unit tests pass; `yarn test:integration` 3 of 3 (run inside the container after `twenty app generate-client`).
- [ ] Manual add and CSV import save a record with its source.
- [ ] Greenhouse, Lever and Ashby adapters pass on saved samples; unstated salary and remote policy stay empty or Unknown.
- [ ] Funding feed adapters (Entrackr, Inc42, TechCrunch) pass on saved samples; unstated amount or round stays empty.
- [ ] A failed source shows its reason and the run is "Partly done"; other sources still finish.
- [ ] No code fetches LinkedIn, Crunchbase or the Y Combinator directory, including pasted links and redirects.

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

  - Long and hostile text: markup shown as text, no script or dialog ran. Zero-width, soft hyphen, bidi override and isolate, and tag characters show as markers on the review page and the send confirmation, in subject and body (`hidden-characters-*.png`). Gaps: T12.
  - Not tested: screen reader, a headed browser, Safari, Firefox, widths between 390 and 1440, Gmail connect pages, sender database error page. The date field on the bounce page has no outline in computed style; its focus mark was not checked by eye.
- [x] No console errors, dead buttons or placeholder data (M1 screens).
  - Evidence: the CRM and sender flows logged no console error or failed request apart from the intended 404 of the not-found page (and one mistyped URL in the test script). No dead button found. The only placeholder is the test-mode sender address `you@your-domain.example`, labelled "(test mode)". Errors inside the CRM panel's own sandbox may not reach the browser console.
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

## Master plan section 14 concurrency cases

All pass in the automated suite (20 runs) and again over HTTP against the running sender, real CRM client and limited key.

| Case | Live result |
|---|---|
| 399 accepted + 0 reserved, 8 parallel sends | exactly 1 sent, 7 `monthly_cap`, quota 400+0 |
| 400 accepted | blocked |
| 399 accepted + 1 reserved | blocked |
| Duplicate idempotency key (same form 10 times at once, then again) | 1 sent, 9 `already_sent` |
| Gmail refusal | `failed`, slot released |
| Ambiguous Gmail timeout | `unknown`, slot kept, not resent |
| Process killed mid-send, restarted | `unknown`, slot kept, not resent |
| Content changed after approval | old approval rejected |
| Suppressed address | blocked |
| Invalid address at send time | blocked, approval voided |
| Kill switch off, approved message | blocked |

Also: bad CSRF token 403, CRM origin 403, a CRM API key instead of a session is redirected to sign-in, another message's idempotency key blocked, CRM status edited by hand sends nothing, a second sender on the same database refuses to start. Month boundary: suite only.

## Sender role limits (key created in Settings with role "Knitting sender")

`node knitting-app/src/roles/sender-role.ts` ran twice cleanly.
- Reads: `outreachMessages`, `contactMethods`, `people`, `workspaceMembers`, `inboxThreads`, `inboxThreadParticipants` (AI chat thread titles and last message text; none existed). Refused: 41 other objects, also through relations (a person's `companyId` is visible, the company is not).
- Writes allowed: the four sender fields; **`createdAt`, `createdBy`, `updatedAt`** (T11). `updatedBy` is accepted but overwritten by the server.
- Refused: every other draft field, `deletedAt` and `position` (single, bulk, upsert, REST); **any create or upsert of a draft, including an empty one**; delete, restore, destroy; any change to people, contact methods or companies; roles, API keys, objects, app variables; sending email through the CRM.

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
| Opt-outs and suppression | passed (exact address live; address variants by `address-variants.test.ts`) |
| No automatic sending or follow-up | passed |
| Tests and documentation updated | passed for what is built (T10 to T12 have no test) |
| Licence and deployment implications documented | failed: incomplete. Licence notes in `KNITTING_REPOSITORY_AUDIT.md`; deployment write-up (G7) not done |

## Open defects

| Id | Severity | Defect | Owner |
|---|---|---|---|
| T9 | medium (was low) | Stopping the CRM container never shuts its database down cleanly. Even `docker stop -t 60 knitting` ends with exit 137: s6 hangs at "service twenty-server: stopping", so Postgres is killed. Next start logs "database system was not properly shut down; automatic recovery in progress". Recovery worked both times. Take a backup before relying on stop and start. | devops |
| T10 | medium | The sender does not stop on Ctrl+C while a browser (or any socket) is connected: it stops listening but keeps running and holds the process lock, so `npm start` answers "Another knitting-sender is already running". Seen for over 2 minutes. Reproduced: connect a TCP socket to 3100, send nothing, send SIGINT; still running after 90 s, exits when the socket closes. `Ctrl+\` stops it. `src/main.ts` `stop` waits on `app.close()`. | backend |
| T11 | low | The sender key can rewrite a draft's `createdAt` and `createdBy` (stored as "MANUAL", any name), so a draft can be made to look written by the owner. Lock them in `sender-role.ts` (`SENDER_LOCKED_SYSTEM_FIELDS`). | integrations |
| T12 | low | Hidden characters: U+061C (a bidi control), U+2062 and U+3164 get no marker and the check says nothing about them. The queue list renders a subject's U+202E unmarked, so it reads reversed there (review and confirmation pages are correct). `src/web/format.ts`, `views/queue.ts`. | frontend |
| T13 | low | CRM verification colours mislead: Risky is green, Invalid turquoise, Valid blue (`contact-method.object.ts`). The sender still blocks all but Valid. Already a listed follow-up. | integrations |

Spec items still missing: "Approvals" sidebar link, "updated {time}" in the panel, "Send results to check" row on Overview (5 unknown results were not listed), company name and the "Why this person", Company and Job sections in the sender.
