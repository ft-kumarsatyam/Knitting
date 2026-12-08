# Repository audit against the OutreachOS blueprint (Phase 0)

8 December 2026. Compared with `OUTREACHOS_MASTER_BLUEPRINT.md`. The older
`KNITTING_REPOSITORY_AUDIT.md` (7 December) records the choice of design; this records what
exists now. No feature code was changed for this audit.

## 1. Repository
- `main` at `342077f`, remote `git@github.com:ft-kumarsatyam/Knitting.git`. Not compared with the remote.
- Uncommitted: `docs/JOB_HUNT_SYSTEM.md`, `scraper/`, these Phase 0 documents, and changes to
  `.claude/settings.json` and `docs/MCP_INTEGRATION_INVENTORY.md` (see section 6).
- No Twenty source here and no fork. The CRM is the upstream image `v2.70.0` with a rebrand layer
  (`local/Dockerfile`, `deploy/crm.Dockerfile`).

| Folder | What it is |
|---|---|
| `app/` | Knitting 0.9.0, a Twenty app (`twenty-sdk` 2.68.0): objects, views, screens, discovery, AI helpers |
| `sender/` | approval, quota, suppression, kill switch, Gmail (`127.0.0.1:3100`) |
| `sender/src/providers/` | provider keys, caps and fallback, own database (`127.0.0.1:3200`) |
| `scraper/` | Python collector: company sites, YC list, Hacker News; writes CSV |
| `local/`, `deploy/` | run, backup, restore, server files |

## 2. Baseline
| Part | Typecheck | Tests |
|---|---|---|
| `app` | pass | 900 of 900 (44 files) |
| `sender` | pass | 668 of 668 (38 files), Node 22.23.5 |
| `scraper` | none | 5 of 5 |

- `app` tests fail to load (44 files) unless `TMPDIR` is valid: the shell sets it to an unmounted
  drive. With a temporary folder they pass.
- `app` declares Node 24.5 or newer; this run used the machine's default.
- Not run: lint (no lint script), `app` integration tests, any live provider, Google or server.

## 3. Blueprint against what exists
| Blueprint | State | Evidence or gap |
|---|---|---|
| Twenty as CRM, native Company and Person (§3) | Done | app extends them; no parallel CRM |
| Domain records (§15) | Partly | job, contact method, candidate profile/skill/experience/project/education, campaign, campaign contact, outreach message, company research, discovery source/run, AI usage, shortlist run. Missing: evidence as its own append-only record, resume template/artifact, agent run/task/proposal |
| Approval, hashes, valid-only, suppression, kill switch (§11) | Done on fakes | `sender/src/core/service.ts`; never run with real Gmail |
| 400 a month, 20 a day (§11.4) | Done | tested; daily maximum 20 in code |
| Attachment in approval and send (§11.2, §11.3) | Missing | the sender has no attachments |
| Resume engine (§10), job fit score (§9.1) | Missing | AI lead score exists; it is not this score |
| Company priority score (§9.2) | Missing | |
| Candidate facts with approval (§6.4) | Partly | "Approved for outreach" per record; no per-fact source or review date |
| Discovery (§7) | Partly | ATS feeds, careers pages, funding feeds, CSV, manual; scraper adds YC and Hacker News |
| Source registry with terms review (§7.4) | Partly | `discoverySource` holds runs and errors, not terms, review date or retention |
| Orchestrator and agent runtime (§4) | Missing | separate AI helpers only |
| Provider registry (§12) | Partly | built for AI and email finding/checking; **the app does not call it yet** |
| MCP tools for the product (§14) | Missing | development MCP servers only |
| Obscura (§13) | Missing | not installed |
| Build agents and skills (§22) | Exists | 8 agents and 13 skills named `knitting-*`; no need for a second set |
| Deployment (§23) | Files only | nothing deployed; server security changes not rehearsed |

## 4. Your own installation
App 0.9.0 installed, sender connected with the limited key, Approvals inside the CRM, Gmail in
test mode. The CRM holds sample records and no drafts. Collector output has not been imported.

## 5. Problems found
1. **The Y Combinator source contradicts an earlier project rule.** Gate G3 in `ACCEPTANCE.md`
   states no code fetches the YC directory. `scraper/` reads the community `yc-oss` copy of it.
   Neither YC's terms nor that project's reuse terms were reviewed, which §7.2 requires.
2. **Discovery now exists twice:** TypeScript in the app (reviewed, writes to the CRM with
   deduplication) and Python in `scraper/` (not reviewed, CSV only).
3. The collector checks that an address is public before fetching but does not pin it, so a
   hostile DNS answer could change between check and fetch (§13 pipeline, steps 5 and 6).
4. Two CRM API keys, one of them Admin, were pasted into a chat. Replace them.

## 6. Changes in the working tree not made by the audit
- `.claude/settings.json`: `gh` commands moved from always refused to ask first.
- `docs/MCP_INTEGRATION_INVENTORY.md` records an AWS MCP server with **read and write** access,
  with `AmazonEC2FullAccess`, as the owner's choice. Not verified here. It is wider than the least
  privilege in §14 and §16.

## 7. Licence
As in `KNITTING_REPOSITORY_AUDIT.md` §7 and `DEPLOY_RUNBOOK.md` "Licence duties". The rebrand
modifies the Twenty build, so offering it to other users over a network brings AGPL source
duties. Get qualified review first.
