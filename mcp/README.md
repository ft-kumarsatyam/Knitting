# Knitting MCP server (`mcp/`)

Knitting's read-and-propose tools for the owner's Claude Desktop or Claude Code, over MCP on stdio.
Version **0.4.0** (`SERVER_VERSION` in `src/server.ts`), tool set **tools-v2**, built on the official
MCP SDK v2, `@modelcontextprotocol/server` **2.4.0**. Binding rules: `docs/AGENT_CONTRACT.md` Part B.

It is not registered in any Claude config. It has run only against a stand-in CRM in the tests; it
has never run against the owner's CRM (that is `npm run check:role` and `npm run probe:role`, see below).

**Never register or start it with `npm start`.** npm writes its own lines to stdout, which carries the protocol, and the client then fails or hangs. Register `node src/main.ts` exactly as shown under "Register it".

## What it can do
Ten tools, the same names and schemas as the in-app agent (`app/src/ai/agent/tool-definitions.ts`):

| Tool | Does |
|---|---|
| `search_companies`, `get_company`, `list_jobs`, `get_research` | Read companies, people (name and job title only), jobs and research notes. `get_company` returns `hasUsableEmail: null` (this key cannot see verification). |
| `get_profile_facts` | Read the owner's approved profile facts only. |
| `get_budget_status` | Read this month's AI spend (month in India time) against the soft alert and hard stop. |
| `get_proposal` | Read the state, reasons and draft id of a proposal made in this session (never its text or hash). For a refusal about the person or their address the reason is only the sentence "Knitting cannot write to this person right now. The owner can see why in Knitting."; the detail is kept for the owner in a field this key cannot read. |
| `save_research_note` | Save a research note with no score, no recommendation and no date, citing only ids read in this session. |
| `create_draft` | Over MCP this writes an **agent proposal** (`PENDING_CHECK`), never a draft. The Knitting app checks it with its own Claude key and either makes an ordinary unapproved draft or records why not. |
| `run_fact_check` | Word checks only on a saved draft; every sentence is marked "not checked". |

Every call is checked against the schema (unknown arguments refused), run one at a time, recorded as
an **Agent step** of one **Agent run** per session (source `MCP`), redacted, cut at 12,000 characters
and wrapped as untrusted data. `save_research_note` stops at the monthly AI hard stop (it reads this month's
spend before it writes). `create_draft` never checks the budget itself: it only writes a proposal, spends nothing,
and the Knitting app checks the budget when it runs the proposal. A session stops at its step cap.

## What it cannot do
- Approve, send, resolve an unknown send, change suppression, touch the kill switch or "Stop all agents", delete anything, or edit contact methods, people or pipeline outcomes. These tools do not exist.
- Reach the sender, the providers service, Gmail or Claude. It talks to the CRM's GraphQL API only, and refuses a CRM address on port 3100 or 3200.
- Hold a Claude key, spend AI money, or see an email address.
- Run with an Admin key, or any key that is not the limited one: before its first call it probes pipeline entries, contact methods, the "Stop all agents" record, each sender copy field of a draft (`senderStatus`, `sentAt`, `gmailMessageId`, `gmailThreadId`) and a proposal's `ownerReasons`, and refuses every call if any of them can be read. If your CRM answers a hidden field with no error when there is no record, the check cannot tell and refuses too; `npm run probe:role` shows which.
- Listen on a port. stdio only, no HTTP.

## Install
Node 22.18 or later (CI uses Node 24). Exact versions, a committed `package-lock.json`, and no install
scripts (`.npmrc` has `ignore-scripts=true`):

```sh
cd mcp
npm ci --ignore-scripts
```

Production dependencies: `@modelcontextprotocol/server` 2.4.0, which brings `@modelcontextprotocol/core`
2.4.0 and `zod` 4.6.7. None has an install script.

## Run
```sh
read -rs KNITTING_AGENT_API_KEY && export KNITTING_AGENT_API_KEY   # paste the "Knitting agent" key; nothing is shown
node src/main.ts
```

stdout carries MCP messages and nothing else. The startup banner (name, version, tool set, SDK), the
"ready" line and every diagnostic go to stderr, with keys redacted. The process exits 0 when the client
closes stdin (the session's Agent run is closed as DONE), and 1 with a reason on stderr when a setting
is wrong.

Both protocol eras are served: a 2025-era client that opens with `initialize` (2025-11-25, 2025-06-18,
2025-03-26, 2024-11-05, 2024-10-07) and a 2026-07-28 client that sends a `_meta` claim on each request.

Errors: an unknown tool, bad arguments or a call Knitting refuses is answered as a tool result with
`isError: true` and a plain reason (and recorded as a step), so the model can read why. A request the
protocol rejects (no tool name, a method this server does not offer) gets a JSON-RPC error. A line that
is not JSON is dropped. None of these stops the server.

## Environment variables
| Name | Required | Meaning |
|---|---|---|
| `KNITTING_AGENT_API_KEY` | yes | A CRM API key with the "Knitting agent" role. Never an Admin key. Read from the environment only; never a tool argument, never printed. |
| `KNITTING_CRM_URL` | no | The CRM address, default `http://localhost:2020`. Must be https unless the CRM is on this machine; just the origin; ports 3100 and 3200 are refused. |
| `KNITTING_MCP_MAX_STEPS` | no | Tool calls per session, default 100, from 1 to 500. Restart the server to start a new run. |
| `KNITTING_AI_SOFT_ALERT_USD` | no | Monthly AI spend that shows an alert, default 70. Copy the app's value. |
| `KNITTING_AI_HARD_STOP_USD` | no | Monthly AI spend at which the writing tools stop, default 90. Copy the app's value. |

A soft alert or hard stop that is not a number stops the writing tools rather than falling back.

## Scripts
| Script | Does |
|---|---|
| `npm run typecheck` | `tsc --noEmit` over `src/`, `scripts/` and `test/`, with this package's own SDK and Node types. |
| `npm test` | Unit tests against a stand-in CRM (`test/*.test.ts`). |
| `npm run test:stdio` | Starts `src/main.ts` as a child process and speaks MCP to it over stdio, against a stand-in CRM on 127.0.0.1. Checks that stdout holds only protocol messages. |
| `npm run sync:tools` | Writes `src/tool-definitions.ts` from `app/src/ai/agent/tool-definitions.ts` under a "generated, do not edit" header. Run it after changing the app file. |
| `npm run check:tools` | Writes nothing; fails if `src/tool-definitions.ts` differs from the app file. CI runs it. |
| `npm run check:role` | Live, **read-only** check of the real key against the running CRM. Needs `KNITTING_AGENT_API_KEY`. It cannot show that a field is locked against writing. Not run by the agents. |
| `npm run probe:role -- --yes` | Live probe of the real key: tries each forbidden read and each forbidden write (proposal answer fields, `createdAt`, `createOutreachMessage`, AI usage, research score, run lease and chain head, step hashes, soft delete and destroy, person and contact-method updates, `updatedAt`) and prints PASS or FAIL per line. Without `--yes` it only says what it would do. It makes four records named "Role probe (safe to delete)" (a run, a step, a note, an empty proposal) and refuses to write anything if the key can read what only a wider key can. Only the owner runs it, after a backup. Written and tested against a stand-in; never run against a real CRM. |

`src/tool-definitions.ts` is generated: never edit it by hand.

## Register it (the owner, after `check:role` and `probe:role` pass)
Nothing here edits a Claude config. The key ends up in plain text in that app's config, which is why it
must be the limited key. Full steps: `docs/OWNER_TASKS.md` section 2f.

Claude Code, this project only:

```sh
read -rs K && claude mcp add knitting -s local -e KNITTING_AGENT_API_KEY="$K" -- node "/Users/kumarsatyam/Desktop/CRM Satyam/mcp/src/main.ts"; unset K
```

The key is typed with `read -rs`, never on the command line. `claude mcp add -e` has no other way to take a value, so `$K` is expanded into that one command's arguments (your shell history keeps `$K`, not the key) and the key then sits in plain text in Claude's config, which is why it must be the limited key.

Claude Desktop, inside `"mcpServers"` of its config:

```json
"knitting": { "command": "node", "args": ["/Users/kumarsatyam/Desktop/CRM Satyam/mcp/src/main.ts"], "env": { "KNITTING_AGENT_API_KEY": "<the Knitting agent key>", "KNITTING_CRM_URL": "http://localhost:2020" } }
```

Remove with `claude mcp remove knitting -s local`, or by deleting the `knitting` entry in Claude Desktop's config.
