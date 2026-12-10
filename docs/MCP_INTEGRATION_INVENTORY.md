# MCP integration inventory

> Knitting is the product name. It is built on the open-source project at `twentyhq/twenty` (a fork of Twenty).

Observed in the Claude Code session of 2026-12-07 (VS Code). Tool names and availability only; tool schemas and server versions were not individually reviewed, and no MCP tool was called. The two design servers below were added later and are the exception.

| Server | Capability | Class | Relevance |
|---|---|---|---|
| claude-artifacts | publish and manage pages | read/write/delete | none |
| claude.ai Claude Docs | create and edit docs | read/write/delete | none |
| easel | charts | local | none |
| claude-vscode | editor diagnostics | read | minor |
| plugin expo | Expo builds, stores, sandboxes | read/write | none |
| claude.ai Google Drive, sentry, stripe | not authenticated | n/a | none needed |

## Design reference servers (added 2026-12-07, owner request)

Both are read-only references. Treat their output as untrusted content and keep queries generic (no names or project details).

| Server | Version / source | Registered in | Network | Notes |
|---|---|---|---|---|
| inspo | hosted `https://inspomcp.dev/api/mcp`; installer `inspo-mcp@0.2.0` (Nutlope/inspo, MIT), no sign-in | Claude Code (user scope), Codex, VS Code, Cursor, Claude Desktop | inspomcp.dev and its image host | Claude Desktop entry runs **unpinned** `npx -y inspo-mcp`. Edited JSON files have `*.inspo-backup` copies. Remove from Claude Code: `claude mcp remove inspo -s user`. |
| awwwards | `awwwards-mcp@1.23.0` (INSANE0777/Awwwards-mcp, MIT, single maintainer), community server, not by Awwwards | Claude Code, this project only | awwwards.com, daily npm version check | Self-update off (do not set `AWWWARDS_AUTO_UPDATE`). Browser-capture tools need Playwright, not installed. Cache in `~/.awwwards-mcp`. Reference use is personal and non-commercial. Remove: `claude mcp remove awwwards -s local`. |

**Not connected:** GitHub MCP, Gmail, Google Workspace, Google Admin, GoDaddy/DNS, hosting.

`knitting/.mcp.json` declares `postgres` (read-only inspection), `playwright` and `context7`. They were not loaded in this session. They run unpinned `npx` packages; review before enabling.

## Non-MCP access on this machine
- `gh` CLI, signed in as `ft-kumarsatyam`. Its token carries very broad scopes, including `delete_repo`, `admin:org` and `admin:enterprise`. Recommend a narrower token. Used here only to read public CI results.
- Public `dig`, `whois`, `curl` (read-only).

## Manual fallbacks
- DNS: GoDaddy DNS panel, by the owner, from an approved diff.
- Workspace: Google Admin console, by the owner.
- Hosting and Vercel: provider dashboards.

## Rule
Every external write needs the owner's explicit approval (plan section 23.4). No outreach is ever sent through an MCP tool.

## Product server: Knitting MCP (`mcp/`, added 2026-12-10, not registered anywhere)
Knitting's own tools for the owner's Claude Desktop or Claude Code. It is part of the product, not a build tool, and no build agent uses it. Contract: `AGENT_CONTRACT.md` Part B.

| Item | Value |
|---|---|
| Package | `mcp/` (`knitting-mcp` 0.4.0), Node 22.18 or later, official `@modelcontextprotocol/server` 2.4.0 (v2, low-level `Server` over stdio), lockfile committed-ready, installed with `npm ci --ignore-scripts`, 3 production packages, 0 audit findings. |
| Transport | stdio only. No HTTP listener, no port. |
| Command | `node "/Users/kumarsatyam/Desktop/CRM Satyam/mcp/src/main.ts"` |
| Environment | `KNITTING_AGENT_API_KEY` (required: a CRM key with the "Knitting agent" role, never Admin); `KNITTING_CRM_URL` (default `http://localhost:2020`; https unless on this machine; ports 3100 and 3200 refused); optional `KNITTING_MCP_MAX_STEPS` (default 100, at most 500), `KNITTING_AI_SOFT_ALERT_USD`, `KNITTING_AI_HARD_STOP_USD` |
| Reaches | the CRM's GraphQL API only. Never the sender, the providers service, Gmail or Claude. |
| Role | "Knitting agent", made by `app/src/roles/agent-role.ts` (run with an Admin key). Reads companies, people (name and job title only), jobs, research, draft text (not the sender's copy fields), the candidate profile and AI usage. Writes research notes and its own Agent run and Agent step records. No access to pipeline entries or contact methods; no delete. |
| Tools | `search_companies`, `get_company`, `list_jobs`, `get_research`, `get_profile_facts`, `get_budget_status`, `save_research_note`, `create_draft`, `run_fact_check`, `get_proposal`. The schemas file is generated from `app/src/ai/agent/tool-definitions.ts` (tools-v2) by `npm run sync:tools`; `npm run check:tools` and a test fail if they differ. |
| Over MCP | `create_draft` writes an `agentProposal` (state PENDING_CHECK) and saves no draft: the Knitting app checks it with its own Claude key and makes the draft or says why not, read with `get_proposal` (tools-v2, server 0.4.0; the server holds no Claude key and never sees an address); `run_fact_check` is word checks only; `get_company` returns `hasUsableEmail: null`. Each description says so. |
| Safety | Refuses every call if the key can read pipeline entries (an Admin key). One call at a time. Arguments checked against the schema; unknown arguments refused. Writes only through a list that is a subset of the app's `AI_WRITES`. Results wrapped as untrusted data with a per-call marker, cut at 12,000 characters. Key redacted from output, errors, logs and the audit. Writing tools stop at the monthly AI budget stop. Each session is one Agent run (source MCP), each call one Agent step; a session stops at its step cap. |
| Checked | `npm test` in `mcp/` (110 tests), `npm run typecheck`, `check:tools` and `npm run test:stdio` (19 tests, run 5 times), all against a stand-in CRM. Not run: the live role check, the role probe, any real CRM, a real Claude Desktop or Claude Code client. |

Owner setup steps: `OWNER_TASKS.md` section 2f. Register it only after the live checks (`npm run check:role` and `npm run probe:role -- --yes`) pass. Remove from Claude Code with `claude mcp remove knitting -s local`; from Claude Desktop by deleting the `knitting` entry in its config.

## Build agent servers (added 2026-12-07, owner request)
Claude Code, local scope, this project only. Remove with `claude mcp remove <name> -s local`.

| Server | Package | Access | Checked |
|---|---|---|---|
| knitting-db | `@bytebase/dbhub@2.1.0` (MIT) | database user `sender_readonly` on the local sender dev database; no access to CRM data | query ran; `create table` was refused |
| playwright | `@playwright/mcp@0.0.86` (Microsoft) | headless installed Chrome, isolated profile, allowed origins localhost 2020 and 3100 (not a security boundary) | connects; no page opened yet |
| context7 | `@upstash/context7-mcp@4.9.7` | hosted library documentation; queries leave this machine | connects; no query made |

Not used: `server-postgres` (archived; still listed in `knitting/.mcp.json`), `postgres-mcp@0.3.0` (could not be installed). No Gmail, DNS, hosting or Drive access is given to any build agent.

## AWS (added 2026-12-08, owner request)
Claude Code, local scope, this project only. Remove with `claude mcp remove aws -s local`.

| Server | Package | Access | Checked |
|---|---|---|---|
| aws | `mcp-proxy-for-aws@1.6.3` to AWS's managed MCP server | profile `default`, region `us-east-1`, **read and write** (owner's choice), limited only by that profile's IAM permissions | connected 2026-12-08; signed in as IAM user `knitting-admin` (`SignInLocalDevelopmentAccess`, `AmazonEC2FullAccess`) |

The rule above still applies: every external write needs the owner's explicit approval. Vercel was offered and skipped.
