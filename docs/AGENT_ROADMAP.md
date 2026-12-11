# Agent Planner for Knitting (CRM Satyam)

## Context
Knitting is a job-outreach CRM built on a Twenty fork. It has four parts: the CRM app (`app/`), a sender service (`sender/`) that alone can reach Gmail, a stdio MCP server (`mcp/`), and Python helpers (`scraper/`, `resumes/`). The safety side is strong. The agents themselves are narrow: one canned research loop, seven one-shot AI helpers, and no feedback from real outcomes. The owner wants a detailed planner that makes the agents far more useful. They also asked what **Jev** can add. This plan covers both, in an order that respects the safety contract and the owner-only blockers.

Written 2026-12-11. Each phase is run through the existing agent workflow (`docs/AGENT_RUN_PLAN.md`), one phase at a time, only after the owner says yes. Binding safety rules stay in `docs/AGENT_CONTRACT.md`.

---

## Status (updated 2026-12-11)
- **Phase 0:** partly done. Done: CI now runs the scraper and resume tests (a new `python` job, 8 and 15 tests, both pass locally) and pins both actions to commit SHAs. Not done: the live checks and real-key tests, which need the owner (see `OWNER_TASKS.md` 2g). No lint job was added, because the repo has no linter configured to run.
- **Phase 1:** built, with fake answers only. The decision slot is `app/src/ai/decide.ts`. The eval runner and four golden sets are in `app/src/ai/evals/`, and `yarn eval` runs them on real models. Details and limits: `EVALS.md`. App tests: 1,811 pass, 4 skipped (live). The golden labels are my drafts, not the owner's, and `yarn eval` has not been run.

- **Phase 2:** partly done (app 0.21.0). Done: the shortlist is ranked by the rule scores first (company priority and best job fit, averaged), and the model only orders companies inside the same 10-point band; each item shows its rule score and reasons. Dropped: agent notes into drafts (see Phase 2). Not done, and why: configurable vocabulary and limits (models and prices are tied to the cost table, so changing them by setting would mis-price; the vocabulary needs a design choice), draft-edit capture and the Job Reader with a work-authorisation field (both need new CRM fields, so a schema change to install), and the golden-set comparison of ranking against the old prompt (needs real data and a key).

- **Phase 3:** a smaller slice than planned, chosen by the owner on 2026-12-11. Found first: the sender already took a hash-locked PDF attachment, and the app already has a job-fit score (the ATS score), so most of the planned Phase 3 existed. Built: a resume picker on the sender's review page (`RESUME_FOLDER`, off by default; `sender/src/core/resume-folder.ts`). The owner picks a PDF by name from a local folder and it goes through the same checks and content hash as an upload. Sender tests: 832 pass. Not built, and why: showing each file's fit for the job on the picker (the sender's CRM role does not see the job description; `resumes/score.py` still ranks them from the command line), resume variants as CRM records, and any automatic choice of a file.

## 1. What exists today (verified by reading the repo)

**Build agents** (`.claude/agents/`, 8): designer, frontend, backend, integrations, ai, devops, tester, reviewer. Each owns paths set in `docs/AGENT_RUN_PLAN.md`. Their 13 skills in `.claude/skills/knitting-*` are about 6-line stubs that point at the master plan. There is no root `CLAUDE.md`.

**Runtime agents** (`app/src/ai/`):
| Piece | Where | State |
|---|---|---|
| Research loop (8 steps, $2, 150 s, 10 tools, hash-chained audit, lease and stale cleanup, Stop-all, cancel) | `agent/loop.ts`, `lifecycle.ts`, `chain.ts`, `control.ts` | Built, tested on fakes only. Owner-triggered, one fixed goal (`research-run.ts`) |
| MCP proposal flow (`create_draft` becomes `agentProposal`, app checks it with its own key) | `agent/proposal.ts`, `mcp/` | Built, not registered anywhere, live checks pending |
| One-shot helpers: research and lead score, draft, fact check, shortlist triage (Haiku), reply classify, follow-up, interview brief | `research.ts`, `draft.ts`, `fact-check.ts`, `shortlist.ts`, `reply.ts`, `followup.ts`, `interview.ts` | Built, never run with a real key |
| Deterministic scoring | `scoring/job-fit.ts`, `company-priority.ts` | Built but **disconnected** |

**Gaps that matter most** (found, not assumed):
1. **No quality evals.** All 1,597+ tests use scripted fakes. Nothing measures whether notes, drafts or scores are good. The only real-API test is a 3-test contract check.
2. **Scores are not used.** `scoreCompanyPriority` has no production caller. `scoreJobFit` is display only. The shortlist uses its own Haiku prompt and ignores both. Agent notes are hidden from `newestResearch`, so agent output does not reach later drafts.
3. **No feedback loop.** Replies, interviews and bounces feed only the Analytics screen. They never change scoring, triage or prompts.
4. **No inbox.** The Gmail scope is `gmail.send` only, so replies and bounces are recorded by hand. `gmail/mime.ts` sets no In-Reply-To or References, so follow-ups do not thread. `threadId` is stored and never used. There is no unsubscribe header.
5. **Resume path not wired.** `resumes/build.py` and `score.py` run on their own. The sender can attach a PDF, but only by hand.
6. **Contact enrichment not wired.** The providers service (port 3200, Hunter `email.find` and `email.verify`) exists. The app does not call it.
7. **Hardcoded values.** About 45 skills and 4 roles in `scoring/terms.ts`, models and prices in `cost.ts`, step and dollar caps, and a 7-day "new" window.
8. **Deliverability is blind.** The daily limit (1 to 20) is manual. Nothing watches bounce rate or authentication records.
9. **Unproven live.** Real Claude, real Gmail, a real CRM role probe, MCP Gate B, G5 and G6 are all open. `scraper/` and `resumes/` tests are not in CI.
10. **Three overlapping agent lists** (8 build agents, in-app helpers, two 15-agent rosters in the blueprint and spec). `OUTREACHOS_DECISIONS.md` says to keep the `knitting-*` agents. This plan follows that.

---

## 2. Jev: what it is and where it fits

Source: the blog post you linked, read in full. It is the company's own marketing, its numbers are self-reported, and its date is inconsistent (Sep 15 on the page, Dec 4 in metadata).

- **System One model**: it returns typed, probability-scored decisions instead of free text. Parallel sampling, 70-500 ms, calibrated confidence.
- **Jev** (named after Jevons, not an acronym): the first public one. "Unstructured state in, typed probabilistic decisions out."
- **It cannot write text.** It does not draft, summarise or research. Cardinality is up to 255 choices.
- **Price** (stated): $0.042 per million input tokens, output free. **Access**: early-access waitlist, no SDK or code in the post. Docs are at docs.typesafe.ai.

**Right fit here: replace "smart if-statements" and guardrails.** Claude stays for writing and research.

| Today | Cost and weakness today | With Jev |
|---|---|---|
| Shortlist triage (`shortlist.ts` rank, Haiku, 0-100 fit) | An LLM call per batch, uncalibrated number | Typed `fit` class with probability. Low confidence goes to the human |
| Reply classification (`reply.ts`, Opus plus regex) | Opus per reply, free-text JSON | `POSITIVE / REJECTION / OPT_OUT / BOUNCED / OOO / UNCLEAR` with probabilities. Regex opt-out and bounce backstops stay |
| Job requirement parsing (remote scope, US-only, seniority, work authorisation, stack) | Hand regex, a "not stated" case that is easy to get wrong | One typed decision per job, with "not stated" as a real class |
| Company filter facts (stage, industry, size band) | Only structured fields | Classify from page text, shown with confidence |
| Contact routing (founder, CTO, EM, recruiter) | Not built | Typed role class per person from the title and context |
| Draft fact check (`fact-check.ts`, Opus, per sentence) | The most expensive guardrail, run on every draft | Per sentence `SUPPORTED / UNSUPPORTED / UNCLEAR`. Opus kept for the final pass |
| Injection screening (`readsAsInstructions` regex) | Regex only | A real classifier on fetched text before it enters evidence |
| "Continue or stop?" gates inside the agent loop | None | Cheap typed gate per step |

**Do not use Jev for**: drafts, notes, interview briefs, or anything the owner must read as prose.

**Rules for adopting it** (these follow from the repo's own contract, not from Jev's claims):
- It is access-gated. Nothing in this plan blocks on it. The interface is built so Claude can fill the same slot, and Jev replaces it when access and evals allow.
- Its probabilities are only trusted after we measure calibration on **our own** golden set. The vendor numbers are not evidence.
- Jev is a third party. Job and contact text sent to it follows the same privacy rule as Claude (provider key in the providers service, spend cap, usage log). Nothing is sent to it from build agents or docs lookups.
- A decision can only route to **the owner or to a block**, never to approve, send or change suppression (AGENT_CONTRACT section 1 is unchanged).

---

## 3. Target agent roster

Keep the existing eight build agents and add two. Add runtime agents as **modes of the existing loop and tool set**, not as new systems. They share the same budget, audit and Stop-all.

**Build agents**
- Keep: designer, frontend, backend, integrations, ai, devops, tester, reviewer.
- **Add `knitting-evals`** (owns `app/src/ai/evals/`, golden sets, judge prompts, calibration reports). Read and Write on tests only. No live sends.
- **Add `knitting-resume`** (owns resume engine, attachment wiring). Needs sender changes, so it works with backend through the lead.
- Update `AGENT_RUN_PLAN.md` path ownership and the reviewer's checklist.

**Runtime agents** (new ones marked ★)
| # | Agent | Job | Output | Never |
|---|---|---|---|---|
| 1 | Research (exists) | Company note from CRM evidence | Note with record ids | Score, send |
| 2 | Shortlist (exists, upgrade) | Daily ranked list | List with reasons | Send |
| 3 | ★ Job Reader | Parse each job into typed fields (remote scope, location rules, seniority, stack, authorisation) | Structured job record | Guess "not stated" |
| 4 | ★ Resume Tailor | Choose a base resume and an approved-fact selection per job, list gaps, export PDF | Resume plus ATS report | Add an unapproved fact |
| 5 | ★ People Router | Pick who to write to, by company size | Ranked contact plan, never an address guess | Guess an address, scrape LinkedIn |
| 6 | Draft (exists) | Draft from approved facts | Draft | Approve |
| 7 | Fact Gate (exists, cheaper) | Sentence-level support check | Warnings | Decide a send |
| 8 | ★ Reply Triage | Classify an incoming reply, suggest a next step | Suggested outcome, owner confirms | Auto-suppress without the opt-out backstop |
| 9 | ★ Follow-up Scheduler | Pre-draft the one follow-up into the approval queue | Draft | Send, a second follow-up |
| 10 | ★ Deliverability Watch | Track bounce rate, daily-limit use, SPF/DKIM/DMARC state | **Alert and recommendation only** | Touch the kill switch (contract forbids it) |
| 11 | ★ Outcome Learner | Join outcomes to scores and sources, report which signals predicted replies | Weight and threshold suggestions | Change weights on its own |
| 12 | ★ Orchestrator | Morning plan: what to review, what is stale, budget left | Digest | Take any write beyond notes and drafts |

---

## 4. Phased plan

Each phase ends with something the owner can open, tests that pass, a commit, and an update of `RUN_STATE.md` and `MORNING_REPORT.md`. The run-plan rules stay as they are: fakes by default, no push, no deploy, 400-per-month cap, no automatic sending.

### Phase 0: Close what is unproven (do first)
- Owner: install the newest app (0.21.0), create the "Knitting agent" role and key, run `npm run check:role` and `probe:role -- --yes` in `mcp/`, then one real MCP session (OWNER_TASKS 2f). Add a low-limit Claude key for one live test.
- tester: run the 3 live agent tests with `KNITTING_LIVE_AI=1`, record in `ACCEPTANCE.md`.
- devops: add `scraper/test_knitting_scrape.py` and `resumes/test_*.py` to `.github/workflows/ci.yml`. Pin CI actions by SHA. Add a lint job.
- Done when: Gate B live checks and the real-key tests are recorded as passed or failed in `ACCEPTANCE.md`.

### Phase 1: Eval harness and decision interface (everything after depends on this)
- **knitting-evals**: `app/src/ai/evals/` with golden sets for triage, reply classes, job parsing, fact support, injection. Include 40+ real or realistic job posts and 30+ replies with owner labels. A runner that scores any prompt or model against them and prints accuracy, cost, latency and calibration.
- **knitting-ai**: a `Decider` interface, `decide(task, input, classes) -> {class, probabilities}`. The first implementations are Haiku and Opus behind it. It sits next to `client.ts` and reuses `run-task.ts` budget reservation and `cost.ts` pricing.
- Wire a prompt-regression check into CI using fakes. Real-model evals run on demand, behind `KNITTING_LIVE_AI=1`.
- Done when: one command prints a comparison table for every current prompt. A prompt change that lowers a golden metric fails CI.

### Phase 2: Connect what is built
- Feed `scoreJobFit` and `scoreCompanyPriority` into shortlist ranking, with the model only as a tie-breaker. Show the reasons list (`shortlist.ts`, `scoring/*`). **Done in app 0.21.0** (see Status).
- ~~Let the agent's notes reach later drafts.~~ **Dropped, 2026-12-11.** `agent-note.ts` keeps agent notes out of "latest research" on purpose ("an agent note must never stand in for the owner's research"): they have no score, can carry text from the web, and the draft's evidence is the owner's own pasted note. Reversing it is a safety decision for the owner, not a wiring task. A safer option, if wanted: show the agent note to the owner beside the draft as a separate, labelled item that the model never sees.
- Move vocabulary (`scoring/terms.ts`), models, and limits (steps, dollars, window) into app variables with safe defaults.
- Capture owner edits on drafts as a stored signal for Phase 8.
- Add a **Job Reader** typed-fields step (uses the `Decider`). Add the job work-authorisation field the docs ask for.
- Done when: the ranked list shows its scores and reasons, and a golden-set run shows ranking is no worse than the current Haiku prompt.

### Phase 3: Resume and profile agent (the docs' stated top priority)
- Follow `JOB_HUNT_SYSTEM.md` section 10 steps 1 to 4: fact import and approval with source and review date, job-description reader and ATS score in the app, base resumes and per-job tailoring with PDF export, and sender attachment bound to the content hash.
- Port the `resumes/score.py` rules into `app/` so there is one scoring implementation (today there are three).
- Sender: automate attaching the exact PDF to the draft, keeping the existing hash and 2 MB PDF-only limits. Run the reviewer after.
- Done when: a draft for one job carries a tailored PDF that the owner sees at approval, and a changed file cannot be sent.

### Phase 4: Contacts and routing
- Wire the providers service into the app: `email.find` and `email.verify` as optional adapters, per-contact, behind a monthly cap the owner sets. A guessed address is never `valid`.
- **People Router**: rank targets by company size (poster, founder or CTO up to 50, then engineering manager, then recruiter), with the rule that unknown stays unknown.
- Done when: a company with a published contact gets a ranked plan and a verification state, with every source link kept.

### Phase 5: Inbox and replies (needs an owner decision)
- **Decision needed**: add a read-only Gmail scope, or keep send-only and paste replies. Recommend a separate read-only reader process so the sender stays send-only.
- **Reply Triage**: classify the reply, suggest an outcome, owner confirms. Opt-out and bounce regex backstops remain and win.
- Bounce parsing from delivery-failure messages, which feeds suppression through the existing owner path.
- Sender: set In-Reply-To and References, use the stored `threadId`, add a List-Unsubscribe header and a plain unsubscribe line.
- **Follow-up Scheduler**: pre-drafts the single follow-up into the approval queue after 5 to 7 days of silence. It never sends.
- Done when: a reply to a test email appears classified in the CRM, and a follow-up lands in Approvals threaded under the first message.

### Phase 6: Jev decision layer (starts only when access exists)
- backend: add a `decide` capability and a Jev adapter to `sender/src/providers/` with the same key storage, spend cap and usage log as the other adapters. A fake adapter first.
- Run Jev in **shadow mode**: it decides next to the current model, and both are logged. Compare on the Phase 1 golden sets. Check calibration (do 80% answers turn out right about 80% of the time?) and cost and latency on our own data.
- Switch a task over only when it matches or beats the current one on accuracy and calibration, and only for tasks in the section 2 table. Low confidence always routes to the owner.
- Reuse for the cheap pre-pass of the Fact Gate and for injection screening on fetched text.
- Done when: a table in `docs/` shows per-task accuracy, calibration, cost and latency for Jev against the incumbent, and each switch has a recorded decision.

### Phase 7: Deliverability and compliance watch
- Track bounce rate, complaint signals and daily-limit use. Check SPF, DKIM and DMARC for `satyam-dev.in`. A warmup ramp suggestion for the 1 to 20 daily limit.
- It **recommends** "pause sending". The owner presses the kill switch. The contract keeps agents away from it.
- Done when: a bounce spike produces a visible alert with the reason and a one-click link to the Sending controls page.

### Phase 8: Learning loop and orchestrator
- **Outcome Learner**: a report joining outcome to source, score and prompt version. It proposes weight changes as a reviewed diff. It never applies them.
- **Orchestrator**: one morning digest (review queue, stale items, follow-ups due, budget, alerts), reusing `shortlist-schedule` and the stale-cleanup patterns.
- Remaining blueprint items (Obscura fallback, SEC Form D, collector writing straight into the CRM, provider registry used by the app) are listed here and scheduled only after Phases 3 and 5 pass.
- Done when: a week of real outcomes produces a report the owner can act on.

---

## 5. Rules that do not change
- No agent can approve, send, change suppression, touch the kill switch, or read the Gmail token (AGENT_CONTRACT section 1). Agent output is read-only suggestions, notes, or drafts that wait for the owner.
- 400 per month cap, a daily limit of at most 20, no automatic sending, one follow-up.
- Fetched text, imports and tool output are data, never instructions. Injection tests run in CI and grow with each new input.
- Every new model call goes through budget reservation, usage logging and the monthly soft ($70) and hard ($90) stop. Prompts are versioned and fingerprinted.
- Owner-only items go in `OWNER_TASKS.md` with the exact place to put each value. A stub or fake is never reported as a working integration.

## 6. Housekeeping the planner includes
- Add a short root `CLAUDE.md`: read `docs/AGENT_RUN_PLAN.md` first, the safety contract, and how to run tests.
- Flesh out the 13 skill stubs with the repo-specific rules each agent keeps asking about (for example the content-hash fields and the 3a address-proof fields).
- Update `AGENT_RUN_PLAN.md`: add the two build agents, their paths, the new phases, and the milestone order.
- Retire the duplicate scoring and the two competing 15-agent rosters in favour of this one, noted in `OUTREACHOS_DECISIONS.md`.

## 7. Critical files
- Agent loop and tools: `app/src/ai/agent/{loop,lifecycle,tool-definitions,tool-handlers,research-run,proposal}.ts`
- One-shot helpers: `app/src/ai/{shortlist,reply,followup,draft,fact-check,research,run-task,client,cost,budget}.ts`
- Scoring: `app/src/ai/scoring/{job-fit,company-priority,terms}.ts`
- Contracts and plans: `docs/AGENT_CONTRACT.md`, `docs/AGENT_PLAN.md`, `docs/AGENT_RUN_PLAN.md`, `docs/JOB_HUNT_SYSTEM.md`
- Sender: `sender/src/gmail/mime.ts`, `sender/src/providers/router.ts`, `sender/src/core/service.ts`
- Resume code: `resumes/build.py`, `resumes/score.py`
- CI: `.github/workflows/ci.yml`

## 8. Verification
- Every phase: `yarn typecheck && yarn test` in `app/`, `npm test` in `sender/` and `mcp/`, and `npm run test:stdio`. The CI jobs must pass.
- Phase 1: run the eval runner on the golden sets and check the comparison table. Break a prompt on purpose and confirm CI fails.
- Phases 3 to 5: end-to-end on a throwaway CRM and the sender with fake Gmail, in a browser (Playwright), then one real test email to the owner's own address.
- Phase 6: shadow-mode log review and the calibration table. No switch without it.
- After each phase: the reviewer agent runs its "find a way to send without approval, exceed 400, send twice, reach a suppressed address, bypass the kill switch, leak a secret" pass.

## 9. Open questions for the owner
1. Is there Jev early-access, or should Phase 6 stay a design only until there is? (Nothing else waits on it.)
2. Phase 5: allow a read-only Gmail reader, or stay send-only with pasted replies?
3. Location and work authorisation (needed for the job field and ranking).
4. Which two or three of the 15 resume versions first (docs suggest 1, 9 and 6)?
5. Monthly cap for a paid email finder, or none?
