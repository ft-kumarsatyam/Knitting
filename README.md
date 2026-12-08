<p align="center">
  <img src="local/brand/logo.svg" width="96" alt="Knitting logo">
</p>

<h1 align="center">Knitting</h1>

<p align="center">
  <b>A private, self-hosted CRM for your job search.</b><br>
  Find companies and roles, research them, draft outreach from facts you approved,<br>
  and send nothing until you have read it and clicked.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-pre--release-f4a28c" alt="Status: pre-release">
  <img src="https://img.shields.io/badge/app-0.8.1-b995f0" alt="App version 0.8.1">
  <img src="https://img.shields.io/badge/built%20on-Twenty%202.70-241a38" alt="Built on Twenty 2.70">
  <img src="https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/PostgreSQL-4169e1?logo=postgresql&logoColor=white" alt="PostgreSQL">
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#project-status">Status</a> ·
  <a href="#documentation">Docs</a>
</p>

<p align="center">
  <img src="docs/screenshots/m2-retest/try-m2-overview.png" width="900" alt="Knitting overview page: what needs attention, record counts and recent discovery runs">
</p>

<p align="center"><sub>All screenshots show made-up data on a test copy.</sub></p>

## Features

### Discover companies and jobs
Import from CSV or by hand, or read Greenhouse, Lever and Ashby job boards, careers pages and funding feeds. Records keep where they came from, and duplicates are caught. The live sources have only been tested against sample data.

### Research with evidence
Claude scores a lead from what Knitting holds about the company and your approved facts, and shows the source behind each point. It does not browse the web.

<img src="docs/screenshots/m3/research-result-light.png" width="900" alt="Company record with a lead score, the evidence for each point and the facts it relied on">

### Review before anything is sent
Drafts are approved and sent in a separate service. It warns about claims to check: unknown numbers, skills you have not approved, web addresses you did not supply.

<img src="docs/screenshots/m4/sender-review-ai-warnings.png" width="900" alt="Sender review page listing warnings to check before approving an AI-written email">

### Track what happened
Record replies, interviews, bounces and opt-outs, and see counts on the Analytics page.

<img src="docs/screenshots/m4/analytics-light.png" width="700" alt="Analytics page with outreach, reply and source quality tables">

## Safety rules

| Rule | What it means |
|---|---|
| **You approve every email** | Approval is tied to the exact text. Editing the draft withdraws it. |
| **400 a month, at most** | The limit is enforced in the sender, along with daily pacing. |
| **One stop button** | "Stop all sending" blocks new sends, approved ones included. |
| **Opt-outs are honoured** | Suppressed addresses, and recorded opt-outs and bounces, are refused. |
| **The CRM cannot send** | Only the sender holds the Gmail token. |

## How it works

```mermaid
flowchart LR
  subgraph CRM["Knitting CRM (Twenty + knitting-app)"]
    D[Discover] --> R[Research and score] --> W[Draft]
  end
  subgraph S["knitting-sender (127.0.0.1:3100)"]
    A[You approve] --> C{Quota, suppression,<br>kill switch} --> G[Gmail]
  end
  S -- pulls drafts --> CRM
  S -- writes status back --> CRM
```

| Folder | Contents |
|---|---|
| [`knitting-app/`](knitting-app) | CRM extension: data model, discovery, AI research and drafting, screens |
| [`knitting-sender/`](knitting-sender) | Approval, quota, suppression, kill switch, Gmail adapter, audit log |
| [`local/`](local) | Run, backup and restore scripts for macOS, plus branding |
| [`deploy/`](deploy) | Server deployment files (not yet used on a real server) |
| [`docs/`](docs) | Contracts, runbooks and status reports |

## Quick start

### The sender demo (fake Gmail, no email leaves your computer)

You need Node 22.18 or newer and a PostgreSQL server, with its administrator login in `local/sender-db.env`.

```sh
cd knitting-sender
npm ci
npm run db:setup
npm run set-password
npm run demo:seed
npm start
```

Open <http://127.0.0.1:3100> (not `localhost`). The [sender guide](knitting-sender/README.md) walks through a five-minute demo.

### The CRM (macOS)

You need Docker (the script starts Colima if Docker is not running).

```sh
./local/knitting.sh start        # CRM at http://localhost:2020
./local/knitting.sh install-app  # asks for an Admin API key from Settings > Developers
```

`./local/knitting.sh up` and `down` run the CRM and the sender together.

### Tests

```sh
cd knitting-sender && npm run typecheck && npm test   # needs PostgreSQL
cd knitting-app && yarn typecheck && yarn test        # needs Node 24.5 or newer
```

## Project status

**Pre-release. Do not use it for real email yet.**

- Checked on test copies with a fake Gmail and a fake Claude.
- Real Gmail, Google sign-in and a real Claude key have never been connected.
- Nothing is deployed. The server setup needs a new rehearsal after its latest security changes.
- Safari, Firefox and screen readers are untested.

Details are in the [latest status report](docs/MORNING_REPORT.md).

## Documentation

- [Contract](docs/CONTRACT.md): how the CRM and the sender work together
- [Design spec](docs/DESIGN_SPEC.md)
- [Acceptance checks](docs/ACCEPTANCE.md)
- [Backup and restore](docs/BACKUP_AND_RESTORE.md)
- [Deploy runbook](docs/DEPLOY_RUNBOOK.md)

## Credits and licence

Knitting is built on [Twenty](https://github.com/twentyhq/twenty), the open-source CRM, which is mainly licensed under AGPL-3.0. Knitting is not affiliated with or endorsed by Twenty.com, PBC.

The Knitting app and sender are private and not licensed for reuse.
