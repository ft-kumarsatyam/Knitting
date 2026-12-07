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

`db:setup` reads the administrator login from `../local/sender-db.env` (never printed), creates the `knitting_sender` and `knitting_sender_test` databases, the login roles `knitting_sender_app` (no superuser; can insert but not change or delete audit events) and `knitting_sender_app_test`, lets only `knitting_sender_app` connect to `knitting_sender` and only `knitting_sender_app_test` connect to `knitting_sender_test` (it removes any other grant it finds, and stops with an error if another login could still connect), applies `migrations/*.sql`, and generates `.env.local` (mode 600) with `SENDER_DB_PASSWORD` and `SENDER_ENCRYPTION_KEY` if they are missing. Keep `.env.local` out of Git and backups that are not encrypted: losing `SENDER_ENCRYPTION_KEY` means reconnecting Gmail.

Run `db:setup` again after pulling a new migration; it is safe to repeat. It prints which databases it restricted and any access it removed.

`npm start` takes a database lock held for the life of the process before it turns interrupted sends into `unknown`. A second `npm start` on the same database stops with "Another knitting-sender is already running" instead of touching a send that is still in flight.

Ctrl+C (or SIGTERM) stops the sender within a few seconds, even with a browser or any other socket still connected, and frees the lock (T10). New sends are refused before anything is reserved ("The sender is stopping"). A send already waiting on Gmail gets up to 5 seconds for the answer; after that the sender stops waiting and records it as `unknown` (result `stopped`), keeps its reservation, logs the message id and never retries it: check Gmail Sent, then resolve it on its review page. A send whose reservation committed just before stop began, but that had not called Gmail when the 5 seconds ran out, never calls it: it is recorded the same way (`unknown`, result `stopped`, listed and logged with the others), and its detail says Gmail was not asked, so "It was not sent" is the right choice. Its review page says Gmail was never asked to send it, not that it may have been sent. A second Ctrl+C exits at once and logs any send still running; the next start turns it into `unknown`. Under `npm start` one Ctrl+C reaches the sender twice a few milliseconds apart (the terminal signals the process group and npm forwards its own copy); the same signal again within 0.5 seconds of the first counts as the same press, so the stop still waits for Gmail (T16). Press again after that to force the exit.

`set-password` asks for a login name and a password (at least 12 characters, not echoed), stores an scrypt hash, and signs out every session. It runs as the database administrator; the service's own role cannot change the password.

## Five-minute local demo (fake CRM, fake Gmail)
1. `npm ci && npm run db:setup && npm run set-password`
2. `npm run demo:seed` (three drafts in `data/fake-crm.json`: Northwind's address passes every rule; Contoso's is Unverified; Fabrikam's is labelled Valid but is a pattern guess. The last two open, but the review page says why they cannot be approved.)
3. `npm start`, open http://127.0.0.1:3100, sign in.
4. Open the Northwind draft from "Waiting for review", press **Approve this version**.
5. Sending controls: **Turn sending on** (a new install starts off).
6. Back on the draft: **Send approved email**, then **Send now**. The page says "Accepted by the fake Gmail". The message is appended to `data/fake-outbox.jsonl`; nothing leaves the machine. The status is written back into `data/fake-crm.json` (`senderStatus: "SENT"`).
7. To see an approval withdrawn: edit `subject` or `body` of an approved draft in `data/fake-crm.json`, then reload or press Send. Clearing its `verifiedAddress` or setting `source` to `PATTERN_GUESS` withdraws it too, with the reason on the page.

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
| `GMAIL_TIMEOUT_SECONDS` | `20` | After this, the result is `unknown`. A number of seconds from 1 to 120; anything else stops start-up. |
| `SENDER_PORT` | `3100` | |
| `SENDER_ALLOWED_HOSTS` | `127.0.0.1:3100` | Comma-separated Host allow-list |
| `SENDER_COOKIE_SECURE` | `false` | `true` behind HTTPS |
| `SENDER_DB_PASSWORD`, `SENDER_ENCRYPTION_KEY` | generated | Written by `db:setup` |

## How it is built
```
src/core/      rules: service.ts (open, approve, send, resolve, controls, write-back), address-proof.ts (CONTRACT 3a), content-hash.ts, clock.ts (IST keys), states.ts
src/db/        pool (one transaction per action, actor passed to the database), migrations runner, admin helpers
src/crm/       CrmClient interface; memory-crm (tests), file-crm and demo-drafts (demo), twenty-crm (real GraphQL client)
src/gmail/     GmailSender interface; fake-gmail (default), google-gmail (gmail.send), google-oauth, credential-store (AES-256-GCM)
src/auth/      scrypt password hash, sessions (token hash only), sign-in rate limit
src/http/      Fastify routes, security hooks, view-data (service data to view models), shutdown.ts (Ctrl+C)
src/web/       views (pure functions to escaped HTML), html.ts (auto-escaping templates), hidden.ts (hidden characters), format.ts, static CSS
migrations/    plain SQL
```
The frontend can restyle `src/web/` without touching rules: views receive plain data and never reach the database or the service.

### Rules and where they are enforced
- **States** (CONTRACT 5): `allowed_transition` table plus a trigger. Every update names its actor (`owner` or `system`); any other transition, or the wrong actor, is refused by the database. `approved` needs an active approval with the current hash; `sending` needs an open reservation.
- **Approval**: bound to the SHA-256 content hash (CONTRACT 4). Any content change voids it (trigger). The approve form posts the hash it displayed; the send form posts the approval id and hash. CRM keys, AI and the CRM itself have no way to approve: the only route is a signed-in owner session with CSRF token and same-origin check.
- **Send** (CONTRACT 6): reads the CRM again (unreachable means no send; a changed hash, or an address that fails CONTRACT 3a, voids the approval), then one transaction locking the message, the settings row (shared) and the Asia/Kolkata month row: kill switch, approval and hash (the hash is recomputed from the stored content and must match both the stored hash and the approval), suppression, `accepted + reserved < 400`, daily limit (Asia/Kolkata day), reservation insert (unique per message and per idempotency key; a trigger adds `reserved + 1`), `approved -> sending` (storing the verification record the send was checked against). Commit, then Gmail once.
- **Results**: accepted becomes `sent` (reserved to accepted, in the month the reservation was made). A definite refusal (4xx other than 408, or a token refresh failure before the send call) becomes `failed` and releases the reservation. Timeout, 5xx, 408, a dropped connection, a reply without a message id, or the sender being stopped before Gmail answered (`stopped`) becomes `unknown`, keeps the reservation and is never retried. If Postgres drops an idle connection (restart, timeout), the pool logs a warning and reconnects on the next request; the process keeps running. Only the process-lock connection stops the process when lost. On start-up (after taking the process lock) every `sending` becomes `unknown`. If Gmail answers after that has happened, the message stays `unknown` with result `late_result`, and an accepted answer still stores the Gmail message and thread ids so the owner can check them against Sent.
- **When an address may be sent to** (CONTRACT 3a, `src/core/address-proof.ts`): on a fresh read of the CRM contact method, `verificationState` is `VALID`; `source` is set and is not `PATTERN_GUESS` (an origin nobody stated counts as a guess; any other stated origin, including `OTHER`, passes); `verificationProvider` and `verifiedAt` are set; and `verifiedAddress` equals the recipient, trimmed and lowercased. Checked at three points: **approve** (the sender reads the CRM again first: unreachable approves nothing, changed text is a hash mismatch, and a failing rule is refused with its reason), the **send confirmation** page (blocked with the reason, no Send now button), and **inside the send checks** (fresh read before the transaction voids the approval with the reason; the transaction checks the fresh read against the locked row's recipient again and stores what was checked). The review page shows the first failing rule as the "Recipient verified" check, under the disabled Approve button and in the send blockers. The fields are stored with the snapshot (migrations 003 and 004) but are not in the content hash. The real CRM client asks for `source` and `verifiedAddress`; a CRM without the `verifiedAddress` field answers with an error, which counts as unreachable, so nothing can be approved or sent until the app version that adds it is installed.
- **Unknown**: `gmail.send` cannot read the Sent folder, so the owner checks Gmail and chooses "It was sent" or "It was not sent" (confirmation page; a 15-minute advisory, not a block). When Gmail's message id is stored on an `unknown` message (Gmail answered after a restart had marked it unknown), Gmail accepted it: "It was not sent" is not offered, its confirmation page redirects back, the service refuses it, and a database check (`message_failed_has_no_gmail_id`, migration 004) refuses `failed` for any message with a Gmail id.
- **Quota**: check constraint `accepted + reserved <= 400`; the cap is a constant, there is no setting for it. The counters are kept only by the `reservation_keep_quota` trigger on `send_reservation` (insert: reserved + 1; to accepted: reserved - 1, accepted + 1; to released: reserved - 1). The service role cannot insert counter values, update them or delete month rows; it may only create an empty month row and lock it. Daily limit 1 to 20 (database check).
- **Suppression and earlier contact**: matched on `sender.address_key(address)`: lowercase, trimmed, everything from the first `+` in the local part dropped on every domain, and for `gmail.com` and `googlemail.com` also dots dropped with both domains treated as one. One list entry per key (unique index). The email still goes to the address exactly as written (lowercased); the key is only for matching. **Remove** opens a confirmation that shows the entry as listed (even when opened with a variant), its reason, when and by whom it was added, and posts the listed address; the `suppression.removed` audit event records that address, its listed reason, source and date, the owner's reason for removing it, and who removed it. An address that is not listed gets no remove form, and posting one removes and audits nothing.
- **Audit**: `audit_event` is append-only: the service role has only SELECT and INSERT, and a trigger refuses UPDATE, DELETE and TRUNCATE for everyone.
- **CRM write-back**: `senderStatus` (uppercase), `sentAt`, `gmailMessageId`, `gmailThreadId`, retried with backoff (30 s doubling to 1 h). Failures never change the sender's record.

### Approval page security (CONTRACT 8)
127.0.0.1 only; Host allow-list; scrypt owner password set from the command line; HttpOnly SameSite=Strict session cookie (token stored hashed; 12 h absolute, 2 h idle); CSRF token and Origin (or Referer) check on every POST; sign-in has its own form token; 5 sign-in attempts that do not succeed lock sign-in for 15 minutes (in memory; each attempt is counted before the password hash runs, so parallel attempts cannot get past the limit); form posts only (JSON gets 415); CSP with no scripts; all message text escaped. Browser icon requests (`/favicon.ico`, `/apple-touch-icon*.png`, answered 204) and `/robots.txt` are public and set no cookie. The sign-in page reuses a login form token the browser already holds, so a second tab, an icon request or any redirect to `/login` cannot replace the token an open sign-in form needs. Links from the CRM go through `GET /open?crm={id}`, a page that changes nothing, then `/review?crm={id}` (signed in) opens the draft. Google's OAuth redirect lands on `GET /oauth/google/callback`, which likewise changes nothing and hops to `/oauth/google/finish` (signed in), where the single-use state is checked.

## Known limits
- `GET /review` and `GET /messages/{id}` refresh the snapshot from the CRM, which can move `draft` to `pending_approval` or withdraw an approval. That is a write on a GET (DESIGN_SPEC Q2). It allows nothing, and cross-site requests carry no cookie; another site on 127.0.0.1 could trigger it.
- The sign-in rate limit is in memory and resets on restart.
- The actor is self-declared (G2 L3). The database rules check the `knitting.actor` setting each transaction names (`owner` or `system`), but any holder of the service's database password can set either value. It separates the service's own code paths and catches mistakes; it is not a security boundary against someone who has the database password. The boundary is that only `knitting_sender_app` can connect to `knitting_sender`, and its password is in `.env.local` (mode 600).
- Address matching does not know other providers' aliasing rules (for example dots on other domains, or `-` tags). Those variants are matched only when they are the same address after lowercasing and dropping a `+tag`.
- Hidden characters are found by Unicode property, not a list (`src/web/hidden.ts`, T12): format characters (bidi controls including U+061C, zero-width, invisible operators, tag characters, soft hyphen, BOM), control characters other than tab and line breaks, private use, unassigned code points, line and paragraph separators, and every Default_Ignorable_Code_Point (Hangul fillers such as U+3164, variation selectors). The template layer shows them as markers in every value it renders, so every page and tooltip is covered; draft and contact text gets the styled marker. One emoji presentation selector after an emoji is not marked. Unassigned means unassigned in this Node.js build's Unicode version, so a newer emoji is marked until Node.js is updated. Look-alike characters (homoglyphs) and visible unusual spaces are not marked.
- The real CRM client and the Google adapter are tested only against mocked HTTP. Neither has been run against a live CRM or Google.
- No company or pipeline-entry details on the review page: the sender key cannot read them.
- Failed, rejected and cancelled are final; write a new draft in Knitting to try again.
- The `suppression.removed` audit event keeps the removed address (the audit log is append-only), so a removed address stays in the audit log.
- The CRM's `source` field defaults to `OTHER`. The sender treats `OTHER` as a stated origin; only an empty `source` counts as unstated. If the CRM ever stores "not stated" as `OTHER`, such addresses would pass this rule.
