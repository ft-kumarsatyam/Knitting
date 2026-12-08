# Repository audit against the intelligence specification (Phase 0)

8 December 2026, app 0.14.0. Compared with `OutreachOS_Talent_Company_People_Intelligence_Master_Spec.md`.
Platform version, licence, extension model, API boundaries and sign-in are already recorded in
`OUTREACHOS_REPOSITORY_AUDIT.md` and `KNITTING_REPOSITORY_AUDIT.md`; open product questions in
`OUTREACHOS_DECISIONS.md`; the terms readings in `JOB_SOURCES_RESEARCH.md`. They are not repeated here.

## 1. Findings that shaped Phase 0
- There is no plugin interface for sources. A new connector touches fixed lists: `discovery/types.ts`,
  `catalog.ts`, `registry.ts`, `run.ts`, `candidate.ts`, the `discoverySource` select and the Discover model.
  The compiler rejects a connector without a registry entry.
- Background work is the CRM's cron logic functions (`discovery-schedule`, `shortlist-schedule`).
- Until 0.12.0 no terms review could be recorded, every source was usable, and `wellfound.com` could be
  read as a careers page.
- Provider keys, spend caps and fallback already exist in `sender/src/providers/`. The CRM app does not
  call that service yet.

## 2. What Phase 0 added
| Piece | Where |
|---|---|
| Registry of providers (facts) | `app/src/discovery/registry.ts` |
| The owner's decision per provider | object `sourceRule` |
| One gate for every fetch, redirects included | `app/src/discovery/source-rules.ts` |
| Review screen | **Sources** in the sidebar |
| Owner approvals dated 8 December 2026 | `app/src/seed/seed-source-rules.ts` (Inc42, Entrackr, YC) |

A source is read only when its rule is Approved, on, and dated. A rule that cannot be read allows nothing.

### Outside the gate
- Email verification (Hunter, Reacher), started by **Check this address** on a company's Knitting tab.
- The Python collector in `scraper/`: same never-fetched sites, no review check.
- Anyone who can edit CRM records (another member, an admin API key, a CRM workflow) can change a rule.
  Settle this before a second person is invited.
- Rules are read once per run, so switching a source off applies from the next run.
- A site listed in no registry entry is reachable as a careers page once that connector is approved.

## 3. Provider capability model
A provider advertises only what Knitting really does with it. A new capability is added with its adapter.

| Capability | Who has it today | Where |
|---|---|---|
| List jobs | Greenhouse, Lever, Ashby, Recruitee, Workable, SmartRecruiters, careers page, Hacker News, seven remote boards | app |
| Find people with work addresses | Hunter (started by hand only) | app |
| List companies | YC copy | app |
| Funding headlines | Entrackr, Inc42, TechCrunch | app |
| Open by hand | LinkedIn, Wellfound, talent networks and other link entries | app |
| Generate text | Anthropic, OpenAI, Gemini, OpenAI-compatible | providers service (the app calls Claude directly) |
| Find an email by name | Hunter | providers service, no consumer |
| Verify an email | Hunter, Reacher | app and providers service |

## 4. Remaining phases
| Spec | Exists | Missing | Needs from you |
|---|---|---|---|
| 1 Public discovery | Boards, ATS, HN, YC copy, careers page, CSV, dedupe, provenance | Product Hunt, GitHub, Adzuna, listing expiry for most sources | Product Hunt permission, an Adzuna key; WWR and Working Nomads terms to read |
| 2 Talent networks | Link entries | Any connector. Fonzi's tools have not been inspected | A Fonzi account, and signing in |
| 3 People and contacts | Manual add, CSV, Hunter people search, verification, source on every contact | Routing by company size, an Apollo or Lusha adapter, a monthly cap inside Knitting (Hunter's free allowance is the cap today), 50 to 100 company pilot | The Hunter key in Knitting's settings; a paid Apollo plan if wanted |
| 4 Verify, score, draft | Verification states, role fit, drafting, review | Showing company priority; a stored evidence record | An Anthropic key |
| 5 Gmail and controls | Approval, 400 a month, suppression, kill switch, reconciliation | A real Gmail connection | Gmail set-up |
| 6 Analytics | Outcome analytics | Source yield and provider cost views | |
| 3.6 Community signals | Funding headlines as a text line on a company | Signal records, taxonomy, score, review queue, retention and deletion | Which communities, and their permission |

Next in Phase 3: the pilot on your own target companies.

## 5. Test plan
- `app`: `yarn typecheck && yarn test`. `discovery/__tests__/source-rules.test.ts` covers refusal for every
  non-approved case by hand and on schedule, the careers-page and redirect routes, API keys, the seed and the
  shared never-fetched list. `__tests__/sources-screen.test.ts` covers the screen.
- `scraper`: `python3 -m unittest`.
- A real CRM, which the tests do not replace: install, open Sources, approve one board, preview it, switch it
  off, confirm the refusal; add a `wellfound.com` careers page and confirm it is never fetched.
- Every new connector adds: a hand-written sample, a parser test, and a registry entry with its terms link.
- The five new job sources and the Hunter search were each run once against the live service on 8 December 2026.
