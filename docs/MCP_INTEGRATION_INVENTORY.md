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
