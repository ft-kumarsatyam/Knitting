# knitting-sender

The only part of Knitting that can send email. It holds approval, the 400-per-month quota, daily pacing, suppression, the kill switch, the Gmail token and the send audit (`docs/CONTRACT.md`). It pulls drafts from the CRM; the CRM never calls it, and nothing in the CRM can approve or send.

Listens on **http://127.0.0.1:3100** only. Open it at that address, not `localhost` (cookies are not separated by port, so on `localhost` the CRM on :2020 would receive the session cookie). The Host allow-list is `127.0.0.1:3100` unless `SENDER_ALLOWED_HOSTS` says otherwise.

## Commands (Node 22.18 or newer, from this folder)

| What | Command |
|---|---|
| Install (pinned, no install scripts) | `npm ci` |
| Set up the database | `npm run db:setup` |
| Set the owner password | `npm run set-password` |
| Sample drafts in the fake CRM | `npm run demo:seed` |
| Run | `npm start` |
| Test (real Postgres, separate `knitting_sender_test` database) | `npm test` |
| Test 20 runs in a row (gate G2) | `npm run test:repeat` |
| Type check | `npm run typecheck` |

`db:setup` reads the administrator login from `../local/sender-db.env` (never printed), creates the `knitting_sender` and `knitting_sender_test` databases, the login role `knitting_sender_app` (no superuser; can insert but not change or delete audit events), applies `migrations/*.sql`, and generates `.env.local` (mode 600) with `SENDER_DB_PASSWORD` and `SENDER_ENCRYPTION_KEY` if they are missing. Keep `.env.local` out of Git and backups that are not encrypted: losing `SENDER_ENCRYPTION_KEY` means reconnecting Gmail.

`set-password` asks for a login name and a password (at least 12 characters, not echoed), stores an scrypt hash, and signs out every session. It runs as the database administrator; the service's own role cannot change the password.

## Five-minute local demo (fake CRM, fake Gmail)
1. `npm ci && npm run db:setup && npm run set-password`
2. `npm run demo:seed` (two drafts in `data/fake-crm.json`; one address is Valid, one Unverified)
3. `npm start`, open http://127.0.0.1:3100, sign in.
4. Open the Northwind draft from "Waiting for review", press **Approve this version**.
5. Sending controls: **Turn sending on** (a new install starts off).
6. Back on the draft: **Send approved email**, then **Send now**. The page says "Accepted by the fake Gmail". The message is appended to `data/fake-outbox.jsonl`; nothing leaves the machine. The status is written back into `data/fake-crm.json` (`senderStatus: "SENT"`).
7. To see an approval withdrawn: edit `subject` or `body` of an approved draft in `data/fake-crm.json`, then reload or press Send.

## Settings (`.env.local`, or the environment)
| Name | Default | Meaning |
|---|---|---|
| `KNITTING_CRM_MODE` | `fake` | `fake` reads `data/fake-crm.json`; `twenty` reads the CRM API |
| `KNITTING_CRM_URL` | `http://localhost:2020` | CRM API base (https unless on this machine) |
| `KNITTING_CRM_API_KEY` | none | The sender's own CRM API key with the "Knitting sender" role. Never an Admin key. |
| `KNITTING_CRM_PUBLIC_URL` | `KNITTING_CRM_URL` | Base for "Edit in Knitting" links |
| `GMAIL_MODE` | `fake` | `google` turns on the real adapter (needs the three settings below and a connected mailbox) |
| `SENDER_FROM_ADDRESS` | `you@your-domain.example` (fake only) | The sending mailbox. Part of the content hash. Required for `google`; the connected Google account must be this address. |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | none | OAuth client (Web application) |
| `GOOGLE_OAUTH_REDIRECT_URI` | `http://127.0.0.1:3100/oauth/google/callback` | Must match the client's authorised redirect URI exactly |
| `GMAIL_TIMEOUT_SECONDS` | `20` | After this, the result is `unknown` |
| `SENDER_PORT` | `3100` | |
| `SENDER_ALLOWED_HOSTS` | `127.0.0.1:3100` | Comma-separated Host allow-list |
| `SENDER_COOKIE_SECURE` | `false` | `true` behind HTTPS |
| `SENDER_DB_PASSWORD`, `SENDER_ENCRYPTION_KEY` | generated | Written by `db:setup` |

## How it is built
```
src/core/      rules: service.ts (open, approve, send, resolve, controls, write-back), content-hash.ts, clock.ts (IST keys), states.ts
src/db/        pool (one transaction per action, actor passed to the database), migrations runner, admin helpers
src/crm/       CrmClient interface; memory-crm (tests), file-crm (demo), twenty-crm (real GraphQL client)
src/gmail/     GmailSender interface; fake-gmail (default), google-gmail (gmail.send), google-oauth, credential-store (AES-256-GCM)
src/auth/      scrypt password hash, sessions (token hash only), sign-in rate limit
src/http/      Fastify routes, security hooks, view-data (service data to view models)
src/web/       views (pure functions to escaped HTML), html.ts (auto-escaping templates), format.ts, static CSS
migrations/    plain SQL
```
The frontend can restyle `src/web/` without touching rules: views receive plain data and never reach the database or the service.

### Rules and where they are enforced
- **States** (CONTRACT 5): `allowed_transition` table plus a trigger. Every update names its actor (`owner` or `system`); any other transition, or the wrong actor, is refused by the database. `approved` needs an active approval with the current hash; `sending` needs an open reservation.
- **Approval**: bound to the SHA-256 content hash (CONTRACT 4). Any content change voids it (trigger). The approve form posts the hash it displayed; the send form posts the approval id and hash. CRM keys, AI and the CRM itself have no way to approve: the only route is a signed-in owner session with CSRF token and same-origin check.
- **Send** (CONTRACT 6): reads the CRM again (unreachable means no send; changed hash or contact not `VALID` voids the approval), then one transaction locking the message, the settings row (shared) and the Asia/Kolkata month row: kill switch, approval and hash, suppression, `accepted + reserved < 400`, daily limit (Asia/Kolkata day), reservation insert (unique per message and per idempotency key), `reserved + 1`, `approved -> sending`. Commit, then Gmail once.
- **Results**: accepted becomes `sent` (reserved to accepted, in the month the reservation was made). A definite refusal (4xx other than 408, or a token refresh failure before the send call) becomes `failed` and releases the reservation. Timeout, 5xx, 408, a dropped connection or a reply without a message id becomes `unknown`, keeps the reservation and is never retried. On start-up every `sending` becomes `unknown`.
- **Unknown**: `gmail.send` cannot read the Sent folder, so the owner checks Gmail and chooses "It was sent" or "It was not sent" (confirmation page; a 15-minute advisory, not a block).
- **Quota**: check constraint `accepted + reserved <= 400`; the cap is a constant, there is no setting for it. Daily limit 1 to 20 (database check).
- **Audit**: `audit_event` is append-only: the service role has only SELECT and INSERT, and a trigger refuses UPDATE, DELETE and TRUNCATE for everyone.
- **CRM write-back**: `senderStatus` (uppercase), `sentAt`, `gmailMessageId`, `gmailThreadId`, retried with backoff (30 s doubling to 1 h). Failures never change the sender's record.

### Approval page security (CONTRACT 8)
127.0.0.1 only; Host allow-list; scrypt owner password set from the command line; HttpOnly SameSite=Strict session cookie (token stored hashed; 12 h absolute, 2 h idle); CSRF token and Origin (or Referer) check on every POST; sign-in has its own form token; 5 failed sign-ins lock sign-in for 15 minutes (in memory); form posts only (JSON gets 415); CSP with no scripts; all message text escaped. Links from the CRM go through `GET /open?crm={id}`, a page that changes nothing, then `/review?crm={id}` (signed in) opens the draft. Google's OAuth redirect lands on `GET /oauth/google/callback`, which likewise changes nothing and hops to `/oauth/google/finish` (signed in), where the single-use state is checked.

## Known limits
- `GET /review` and `GET /messages/{id}` refresh the snapshot from the CRM, which can move `draft` to `pending_approval` or withdraw an approval. That is a write on a GET (DESIGN_SPEC Q2). It allows nothing, and cross-site requests carry no cookie; another site on 127.0.0.1 could trigger it.
- The sign-in rate limit is in memory and resets on restart.
- The real CRM client and the Google adapter are tested only against mocked HTTP. Neither has been run against a live CRM or Google.
- No company or pipeline-entry details on the review page: the sender key cannot read them.
- Failed, rejected and cancelled are final; write a new draft in Knitting to try again.
