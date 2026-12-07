# Knitting repository audit (Phase 0)

> Knitting is the product name. It is built on the open-source project at `twentyhq/twenty` (a fork of Twenty).

Date: 2026-12-07. Method: static reading of the checkout. Nothing was run from it (see Baseline).

## 1. Repository state
- Upstream: https://github.com/twentyhq/twenty, branch `main`
- Commit: `1a252e92428302472dd53fd982d4a205e401f9fe` (2026-12-07)
- Local clone: `knitting/`, shallow (depth 1), only remote is `origin` = upstream. **No fork created.**
- Required: Node 26.13.1 (`.nvmrc`), Yarn 4.18.1. Machine has Node 22.23.5.
- Tooling: Yarn workspaces + Nx. Install scripts are disabled (`.yarnrc.yml`).
- Repo rules: `CLAUDE.md`, `DESIGN.md`. CI rejects commits with AI attribution trailers.

## 2. Architecture map
| Concern | Location (under `packages/`) |
|---|---|
| Frontend (React, Vite, Jotai, Linaria) | `twenty-front/src/modules` |
| UI library | `twenty-ui` |
| Backend (NestJS, GraphQL, TypeORM) | `twenty-server/src/{engine,modules}` |
| Custom objects, views, navigation, roles | `twenty-server/src/engine/metadata-modules` |
| Schema changes | upgrade commands in `twenty-server/src/database/commands` |
| Auth, API keys, sessions | `twenty-server/src/engine/core-modules/{auth,api-key,user-session}` |
| Permissions | `twenty-server/src/engine/permissions` (partly Enterprise) |
| Jobs and cron (BullMQ on Redis) | `core-modules/{message-queue,cron}`, `src/queue-worker` |
| Logic functions | `core-modules/logic-function` |
| App platform | `twenty-sdk` (`src/sdk/define`), `twenty-client-sdk`, `create-twenty-app`, `twenty-apps` |
| Email send / sync | `modules/messaging`, `modules/emailing`, `core-modules/tool/tools/email-tool` |
| Secret encryption | `core-modules/secret-encryption` |
| Deployment | `twenty-docker` (server, worker, Postgres 16, Redis 8) |

## 3. Existing entities to reuse
- `company`: name, domainName, linkedinLink, address, people, opportunities, notes, tasks, timeline.
- `person`: name, emails, jobTitle, linkedinLink, company, messageParticipants.
- Notes, tasks, attachments, timeline activities, `blocklist` (mailbox sync exclusion), `messageSuppression` (marketing campaigns). The last two do not guard one-to-one sends.
- `messageCampaign` already exists and means bulk email. Name ours `outreachCampaign`.

## 4. Extension points
`twenty-sdk` defines: objects, fields, indexes (including unique), views, navigation items, page layouts, front components, command menu items, roles, logic functions (HTTP route, cron, database event), connection providers (OAuth), agents, skills. App key-value store offers get/set/delete only (no transaction or compare-and-set in the SDK).

Limits:
- Logic functions default to `DISABLED` when `NODE_ENV` is not development. Self-hosting needs `LOGIC_FUNCTION_TYPE=LOCAL` (runs on the host; run only our own code) or Lambda.
- An app reaches data through the API, so it cannot take row locks.
- Apps receive OAuth access tokens for their connections, so token handling there is weaker than the plan requires.

## 5. Safety findings (these change the plan)
1. **Knitting can send email without Knitting.** Paths: `sendEmail` GraphQL mutation (users, API keys, OAuth clients, apps), workflow `SEND_EMAIL` action, the AI/MCP send-email tool, draft sending, and bulk campaigns. A quota inside Knitting would not cover them. The permission flag `SEND_EMAIL_TOOL` gates the first three, but an admin role can hold it.
2. **Knitting's Google connection is broad:** `gmail.readonly`, `gmail.send`, `gmail.compose`, `calendar.events` and profile scopes. The plan asks for `gmail.send` only.
3. **Send-only scope cannot reconcile.** `gmail.send` does not allow listing or reading sent mail, so plan section 7.2 step 13 cannot be automated with it. `unknown` sends must be resolved by the owner checking the Sent folder, unless a read scope is approved later. (From Gmail API knowledge; verify against Google's scope docs.)

## 6. Recommendation
**A Knitting app plus a small, separate sender service. No core changes.**

| Owner | Data and duties |
|---|---|
| Knitting + `knitting` app | companies, people, jobs, profile, research, contact methods, campaigns, drafts, UI |
| Sender service (TypeScript, own Postgres schema) | Gmail token (`gmail.send`), approval snapshot and content hash, monthly quota and reservations, suppression, kill switch, send audit |

- Do **not** connect Gmail inside Knitting: keep `MESSAGING_PROVIDER_GMAIL_ENABLED=false`, IMAP/SMTP off, no emailing domain. Knitting then has no mailbox to send from. Phase 4 must test this.
- Approve on a page served by the sender service with its own owner login, so no Knitting API key, workflow or AI agent can approve.
- Data flows one way for content (Knitting to sender, snapshotted at approval); status flows back.
- This justifies a separate service under plan section 4, Option B: real transactions, send-only scope, no native bypass, easy upstream upgrades.

Alternative: a NestJS module inside a fork. It reuses auth, encryption and queues, but it must modify core to close the other send paths, brings AGPL section 13 duties for the modified server, and adds merge work.

**Update 2026-12-07: product renamed to Knitting.** The name, logo and icons are now changed in the source (434+ files in `knitting/`, uncommitted, not built or tested). So the official Docker image can no longer be used: Knitting must be built from this source, and AGPL section 13 applies to it (users of a networked copy must be offered the source). The sender-service design is unaffected.

**Decision 2026-12-07:** the owner approved the app plus sender-service design. Phase 1 status is in `PHASE_1_HANDOFF.md`.

## 7. Licence
- Mostly AGPL-3.0. Files marked `/* @license Enterprise */` are commercial (about 950 files: billing, parts of permissions, row-level security, SSO and others). Do not use or modify them without a key.
- MIT: twenty-sdk, twenty-client-sdk, create-twenty-app, twenty-shared, twenty-ui, twenty-cli, apps under `twenty-apps`.
- Application Exception: an app using only the published interfaces need not be AGPL. Modifying Twenty itself brings full AGPL, including section 13 (offer source to network users).
- Trademark terms: `.github/TRADEMARK.md`.
- Open: confirm which features of the chosen release need an Enterprise key; get qualified review before offering a modified version to others.

## 8. Baseline: NOT established locally
- `yarn install --immutable`: failed on `TMPDIR=/Volumes/Satyam Dev/tmp` (drive not mounted; set in `~/.zshrc`).
- Retry with a temporary TMPDIR: failed, `ENOSPC`.
- Retry limited to server and front: stopped by a low-disk guard.
- Build, lint, typecheck and tests: **not run**. Install artifacts were removed.
- Upstream CI on this commit: 52 success, 28 skipped, 6 cancelled, 1 still running. Front checks ran; **server tests did not run** and `front-build` was skipped.

Commands for later:
```
yarn install --immutable
npx nx build twenty-shared
npx nx test twenty-server        # also twenty-front
npx nx run twenty-server:test:integration:with-db-reset
npx nx lint:diff-with-main twenty-server
bash packages/twenty-utils/setup-dev-env.sh
```

## 9. Phase 1 plan (after review)
Prerequisite: a fork to hold the rename; a Knitting image built from it (CI or after freeing disk); Node 26 for app tooling.

New folder `knitting-app/`, scaffolded with `create-twenty-app`, following `twenty-apps/examples/postcard`:
- `src/application.config.ts`, `src/roles/` (no `SEND_EMAIL_TOOL`)
- `src/objects/`: candidateProfile, candidateSkill, project, job, contactMethod, outreachCampaign, campaignContact
- `src/fields/`: relations and extra fields on company and person
- `src/views/`, `src/navigation-menu-items/`, `src/page-layouts/`
- `src/logic-functions/`: skill seed (levels default to `Needs confirmation`), CSV import checks
- `src/__tests__/`: schema integration test
- Repo root: `.claude/skills/knitting-*` (plan section 20)

Phase 1 changes no further core files. The sender service starts in Phase 4.
