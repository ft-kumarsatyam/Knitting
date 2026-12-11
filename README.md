<p align="center">
  <img src="local/brand/logo.svg" width="96" alt="Knitting logo">
</p>

<h1 align="center">Knitting</h1>

<p align="center">
  <b>A private job-search CRM, built as a Twenty app.</b><br>
  Companies, roles, research and drafts live in Twenty.<br>
  Nothing is emailed until you have read that exact text and approved it.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-pre--release-f4a28c" alt="Status: pre-release">
  <img src="https://img.shields.io/badge/app-0.21.0-b995f0" alt="App version 0.21.0">
  <img src="https://img.shields.io/badge/Twenty%20server-2.70-241a38" alt="Twenty server 2.70">
  <img src="https://img.shields.io/badge/twenty--sdk-2.68-241a38" alt="twenty-sdk 2.68">
  <img src="https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/PostgreSQL-4169e1?logo=postgresql&logoColor=white" alt="PostgreSQL">
</p>

<p align="center">
  <a href="#why-knitting">Why</a> ·
  <a href="#install">Install</a> ·
  <a href="#what-you-get">What you get</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#rules">Rules</a> ·
  <a href="#stack">Stack</a> ·
  <a href="#status">Status</a> ·
  <a href="#documentation">Docs</a>
</p>

<p align="center">
  <img src="docs/screenshots/v09/overview.png" width="900" alt="Knitting overview inside Twenty: what needs attention, record counts and recent runs">
</p>

<p align="center"><sub>Screenshots are made-up data on a test copy. Knitting is not affiliated with Twenty.com, PBC.</sub></p>

## Why Knitting

[Twenty](https://github.com/twentyhq/twenty) is the CRM: objects, views, navigation, roles and the workspace you already sign in to. Knitting is the app on top of it for one person's job search.

The CRM holds the candidate profile, companies, people, jobs, research and drafts. A separate sender is the only process that can talk to Gmail. An in-app agent and an MCP server can read records and leave proposals. They cannot approve or send.

## Install

### Sender demo

Fake Gmail. No message leaves the machine. Needs Node 22.18 or newer, and a PostgreSQL administrator login in `local/sender-db.env`.

```sh
cd sender
npm ci
npm run db:setup
npm run set-password
npm run demo:seed
npm start
```

Open <http://127.0.0.1:3100> (not `localhost`). The [sender guide](sender/README.md) is the five-minute walkthrough.

### CRM on this Mac

Docker. The script starts Colima when Docker is not already running. The image is `twentycrm/twenty-app-dev:v2.70.0` with the Knitting name and theme (`local/Dockerfile`).

```sh
./local/knitting.sh start        # http://localhost:2020
./local/knitting.sh install-app  # Admin API key from Settings > Developers
```

`./local/knitting.sh up` and `down` run the CRM and the sender together.

The app itself is a Twenty app (`twenty-sdk` 2.68.0): objects, fields, views and logic functions under `app/src`, installed into that workspace. It is not a second CRM.

### Tests

```sh
cd sender && npm run typecheck && npm test   # PostgreSQL
cd app && yarn typecheck && yarn test        # Node 24.5 or newer
cd mcp && npm ci --ignore-scripts && npm test
```

## What you get

### Your workspace, extended

Profile, experience, education, skills and projects. Companies, people and contact methods. Jobs, a pipeline, campaigns and outreach messages. Standard Twenty records, plus Knitting objects, all in the same sidebar.

<img src="docs/screenshots/v09/overview.png" width="900" alt="Overview page in the Knitting workspace">

### Discover, only from sources you turned on

CSV import, records added by hand, and connectors for public job listings (Greenhouse, Lever, Ashby, and other boards listed in `app/src/discovery/registry.ts`). A source is fetched only after you approve its rule. Many catalogues are links you open yourself. LinkedIn is marked not allowed: search and message there by hand.

Duplicates keep where a record came from. Live boards have been exercised against sample data, not a production hunt.

<img src="docs/screenshots/v09/discover-preview.png" width="900" alt="Discover preview before a run is saved">

### Research and drafts from what you already stored

With a Claude key, Knitting scores a company from records and facts you approved, and shows the source of each point. It does not browse the web. Fact check, a morning shortlist, reply helper, follow-ups and an interview brief sit next to that. With no key, the rest of the CRM still works and nothing is spent. A monthly alert and a hard stop cap estimated spend.

<img src="docs/screenshots/v09/research.png" width="900" alt="Company research with a score and the evidence behind it">

### Approve the exact text

Drafts are reviewed in the CRM (**Approvals**) and on the sender. Approval is tied to that version. Editing the draft withdraws it. The sender warns about claims to check: numbers it cannot trace, skills you have not approved, addresses you did not supply.

<img src="docs/screenshots/v09/approvals-review-ready.png" width="900" alt="Approvals queue inside the CRM, ready for review">

### See what happened

Replies, interviews, bounces and opt-outs are recorded on the pipeline. Counts are on Analytics.

<img src="docs/screenshots/m4/analytics-light.png" width="700" alt="Analytics page with outreach, reply and source quality tables">

### An agent that can propose, not send

Agent runs inside the app, and the [MCP server](mcp/README.md) (`mcp/`, stdio only) expose the same read-and-propose tools: search companies, read approved profile facts, save a research note, leave a draft proposal. Proposals are checked by the app before they become ordinary unapproved drafts. The tools cannot approve, send, delete, or read email addresses.

## How it works

```mermaid
flowchart LR
  subgraph CRM["Twenty workspace + Knitting app"]
    D[Discover] --> R[Research and score] --> W[Draft]
  end
  subgraph S["sender · 127.0.0.1:3100"]
    A[You approve] --> C{Quota, suppression,<br>kill switch} --> G[Gmail]
  end
  S -- pulls drafts --> CRM
  S -- writes status back --> CRM
```

| Folder | What it is |
|---|---|
| [`app/`](app) | The Twenty app: objects, discovery, research, drafts, agent, screens. `package.json` version **0.21.0**. |
| [`sender/`](sender) | Approval, the 400-a-month cap, daily pacing, suppression, kill switch, Gmail adapter, audit log. Listens on `127.0.0.1` only. |
| [`mcp/`](mcp) | MCP tools for Claude Desktop or Claude Code. Read and propose. Version **0.4.0**. Not registered in a Claude config by default. |
| [`local/`](local) | macOS run, backup and restore scripts, and branding over the Twenty image. |
| [`deploy/`](deploy) | Server files. Not in use on a real server. |
| [`docs/`](docs) | Contract between the CRM and the sender, runbooks, design, status. |

The sender pulls drafts from Twenty. The CRM never calls the sender to send mail, and it does not hold the Gmail token.

## Rules

| Rule | Where it is enforced |
|---|---|
| **You approve every email** | Sender. Approval matches the exact text. An edit withdraws it. |
| **400 a month, at most** | Sender, with daily pacing. |
| **One stop button** | "Stop all sending" blocks new sends, including ones already approved. |
| **Opt-outs are honoured** | Suppressed addresses, and opt-outs and bounces recorded on the pipeline, are refused. |
| **The CRM cannot send** | IMAP, SMTP and CalDAV are off in the Twenty image. Only the sender holds the Gmail token. |
| **The agent cannot send** | In-app agent and MCP have no approve, send, delete or suppression tools. |

## Stack

- **Twenty** server image `twentycrm/twenty-app-dev:v2.70.0` locally, production pin `twentycrm/twenty:v2.70.0` in the deploy files. App SDK `twenty-sdk` and `twenty-client-sdk` **2.68.0** (`engines.twenty` `>=2.68.0`).
- **TypeScript** across `app/`, `sender/` and `mcp/`.
- **PostgreSQL** for Twenty and for the sender (separate database).
- **React** front components inside Twenty.
- **Node** 24.5 or newer for the app (also 26.5.1). Node 22.18 or newer for the sender and MCP.
- **Yarn** 4.18.1 for the app. npm for the sender and MCP.

## Status

**Pre-release. Do not use it for real email yet.**

The app package is **0.21.0**. The last written status report is [docs/MORNING_REPORT.md](docs/MORNING_REPORT.md) (8 December), which covers the check through **0.9.0**: test copies, a fake Gmail and a fake Claude. That report still stands as the last full check:

- Real Gmail, Google sign-in and a real Claude key had not been connected.
- Nothing was deployed. The server setup still needs a rehearsal after its security changes.
- Safari, Firefox and screen readers were untested.

Later work (in-CRM approvals, the agent, MCP) is in the tree and covered by the tests in each package. It is not a second claim that a live mailbox was used.

## Documentation

- [Contract](docs/CONTRACT.md): how Twenty and the sender work together
- [Design spec](docs/DESIGN_SPEC.md)
- [Acceptance checks](docs/ACCEPTANCE.md)
- [Owner tasks](docs/OWNER_TASKS.md): install, backup key, what to run on this Mac
- [Backup and restore](docs/BACKUP_AND_RESTORE.md)
- [Deploy runbook](docs/DEPLOY_RUNBOOK.md)
- [MCP server](mcp/README.md)
- [Sender](sender/README.md)

## Credits and licence

Knitting is an application on [Twenty](https://github.com/twentyhq/twenty), the open-source CRM (mainly AGPL-3.0). Knitting is not affiliated with or endorsed by Twenty.com, PBC.

The Knitting app, sender and MCP server are private and not licensed for reuse.
