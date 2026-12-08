# Contract: CRM app and sender service

Binding for every agent. Change it only through the lead, and update tests with it. Verify CRM API details against the installed SDK before coding.

## 1. Who is the source of truth
| Data | Owner | The other side |
|---|---|---|
| Companies, people, jobs, contact methods, profile, research, draft text | CRM | sender reads |
| Approval, send state, quota, suppression, kill switch, Gmail token, send audit | sender | CRM shows a copy |
| The PDF attached to a message (section 4a) | sender | the CRM never sees it |

A value in the CRM can never cause or permit a send. Editing a CRM status or stage changes nothing in the sender. The one exception only stops sends: an `OPT_OUT` or `BOUNCED` pipeline entry outcome (3a).

## 2. How data moves
The sender pulls; the CRM never calls a send or approve endpoint.
1. Owner opens a draft on the sender page. Sender reads draft and contact method from the CRM with its own limited API key.
2. Sender stores a snapshot and hash. Owner approves that snapshot.
3. Owner presses Send (separate action). Sender reads the CRM again. Any difference in the hash, a contact that fails 3a, or an opt-out or bounce recorded on a pipeline entry for the recipient (3a) blocks the send and voids the approval.
4. Sender writes the status back to the CRM. A failed write-back is retried and never changes the sender's record.

CRM unreachable at step 3 means no send.

## 3. CRM object `outreachMessage` (new)
`subject`, `body` (plain text), `draftVersion`, relations to contact method and pipeline entry, `factsUsed`, `evidence`, `promptVersion`, `model`, `removedFactIds` (hidden, read-only), and read-only copies `senderStatus`, `sentAt`, `gmailMessageId`, `gmailThreadId`.

## 3a. When an address may be sent to
The CRM label alone is not enough. At approve, send confirmation and inside the send checks, all must hold on a fresh read of the contact method:
- `verificationState` is `VALID`
- `source` is not `PATTERN_GUESS`
- `verificationProvider` and `verifiedAt` are set
- `verifiedAddress` (new text field) equals the recipient, trimmed and lowercased

A checker writes `verifiedAddress` with the address it actually checked, and writes nothing if the address changed meanwhile. For a check the owner records by hand, the CRM fills an empty `verifiedAddress` only when that same update did not change the address. Any address change clears it. An origin the owner did not state is treated as a guess.

On the same fresh reads, no pipeline entry (`campaignContact`) for the recipient may have outcome `OPT_OUT` or `BOUNCED`. An entry counts when it is the draft's own pipeline entry, belongs to the contact method's person, or belongs to (or was emailed through, by `outreachMessage.contactMethod`) any contact method whose address has the same `sender.address_key` as the recipient (+tags dropped; Gmail dots dropped and `googlemail.com` treated as `gmail.com`). If those entries cannot be read, nothing is approved or sent. The review page shows which outcome blocked it and links to the entry. A recorded outcome can only stop a send; it never adds to or removes from the sender's suppression list. The sender queries only `id`, `outcome` and `person` of pipeline entries. Its key is also blocked from `stage`, `leadScore`, `rationale` and `lastActivityAt`, but it can still read the entry's `name`: the CRM always allows a record's title to be read (T36). Role script: `app/src/roles/sender-role.ts`, app 0.8.1.

## 4. Content hash
SHA-256 of canonical JSON: `{from, to, subject, body, contactMethodId, draftVersion}`. `to` is trimmed and lowercased; line endings are `\n`. With a file attached (4a) the object also has `attachment: {contentType, filename, sha256, size}` (`contentType` is always `application/pdf`; keys sorted, so it comes first). Without a file that key is absent, so a message with no file has exactly the hash it had before attachments existed and its approval stays valid.

## 4a. Attachment
At most one PDF per message, attached by the owner on the sender's own review page (no CRM change). Stored only in the sender's database (`message_attachment`), never in the CRM, never in Git. Checked on upload: at most 2 MiB; starts with `%PDF-x.y` and ends with `%%EOF`; not password-protected; no JavaScript, launch action, embedded file or rich media in the uncompressed object syntax (best effort); filename letters, digits, space, `._()-`, starting with a letter or digit, ending `.pdf`, at most 100 characters, no `..` (nothing that can break a header, nothing that needs encoding). The review page shows the exact filename, size, full SHA-256 and a link to open it before approval. Adding, replacing or removing the file changes the hash and withdraws an approval (`approved -> pending_approval`, system); it is refused once the message is `sending` or later. A replaced or removed file is deleted; the sent file stays with the sent message. The approval records the file's name and SHA-256.

## 5. States
| From | To | Who |
|---|---|---|
| draft | pending_approval | owner opens it in the sender |
| pending_approval | approved, rejected | owner |
| approved | sending | owner presses Send, all checks pass |
| approved | pending_approval | content changed |
| sending | sent | Gmail accepted |
| sending | failed | Gmail definitely refused; reservation released |
| sending | unknown | timeout, 5xx, dropped connection, crash |
| unknown | sent, failed | owner only, after checking the Sent folder |
| draft, pending_approval, approved | cancelled | owner |
| sent | bounced, replied | owner, recorded by hand |

No other transition is allowed. The database enforces this, not only the code.

## 6. Send transaction
In one transaction, locking the month row:
1. kill switch is on "enabled" (a new install starts disabled)
2. approval exists and its hash matches; with a file, the approval names it and the stored bytes, read in this transaction, are hashed again and must match (otherwise blocked `attachment_mismatch`, nothing sent). Only those bytes go to Gmail, as a `multipart/mixed` attachment.
3. recipient not suppressed
4. `accepted + reserved < 400` for the Asia/Kolkata month `YYYY-MM`
5. daily pacing not exceeded (default 10, Asia/Kolkata day)
6. insert reservation (unique: one open or accepted reservation per message), increment `reserved`

Commit, then call Gmail once. No automatic retry. `unknown` keeps its reservation and counts against the cap. On start-up, every `sending` message becomes `unknown`. A reservation counts in the month it was made.

## 7. Tables
`message`, `approval`, `monthly_quota` (check: `accepted + reserved <= 400`), `send_reservation`, `suppression`, `settings` (kill switch, pacing), `gmail_credential` (encrypted), `session`, `audit_event` (append-only: the service's database user cannot update or delete it), `message_attachment` (migration 006: the database checks the bytes against their SHA-256, size and `%PDF-` start and the filename pattern; rows are never updated; added or deleted only while the message is `draft` or `pending_approval`; the message's file columns must be the row's own id, message, name, size and hash; `approved` and `sending` need an active approval naming the message's file).

## 8. Approval page security
Listens on 127.0.0.1 and is addressed as `http://127.0.0.1:3100`, never `localhost`: cookies are not separated by port, so on `localhost` the CRM would receive the session cookie. Daily pacing cannot be set above 20. Owner password stored with a slow salted hash, set from the command line. HttpOnly, SameSite=Strict session cookie; CSRF token and Origin check on every change; Host header allow-list; login rate limit. No API token can approve or send. Message text is shown escaped.

Shown inside the CRM (`SINGLE_SCREEN_DESIGN.md`, sender with app 0.9.0):
- The sender may be framed only by the one exact origin in `SENDER_FRAME_ANCESTOR` (no wildcard, list or path; `http` only on this machine), and only for a request the browser marks as a frame load (`Sec-Fetch-Dest: iframe`). Otherwise `frame-ancestors 'none'` and `X-Frame-Options: DENY`. Unset means never framed. The sign-in window is never framed.
- The CRM's origin is never an allowed origin for posts. The sender is not served through the CRM's origin.
- No password is typed inside a frame: a framed `/login` goes to a prompt, a framed sign-in post is refused. Sign-in happens in the sender's own top-level window, which hands a one-time token (2 minutes, single use, bound to the frame's pairing cookie) to the frame by `postMessage` to the sender's own origin.
- The frame's session cookie is HttpOnly, Secure, `SameSite=None`, `Partitioned`, host-only, and counts only for requests with `Sec-Fetch-Site: same-origin` (the entry page excepted, which changes nothing and drops any next address when the CRM loads it).
- Inside a frame, every change except "Stop all sending" and "Sign out" needs the uncovered-button mark from the sender's own script (IntersectionObserver v2, 0.8 seconds fully visible; for Approve and Send now together with the recipient, subject and attachment name (or "None") shown beside the button, for confirmation pages together with the question); the server refuses a framed change without it. `/open` and `/oauth/google/callback` loaded in a frame redirect to `/embed`.
- Approve, Send now and Turn sending on carry the time the page was shown, signed with the session's CSRF token; the server ignores a press less than 1.5 seconds after it, framed or not. Their labels name the recipient (Approve and Send now). Connecting Gmail is refused inside a frame. Top-level pages keep no scripts; framed pages and the sign-in window load only same-origin script files.

## 9. Tests that must exist
Every row in section 5, including forbidden ones; every check in section 6; the one-slot race with at least 20 parallel requests; crash between commit and Gmail; month and day boundaries in Asia/Kolkata; CRM edit after approval; an opt-out or bounce recorded on a CRM pipeline entry (by the draft, the person, and an address variant) at approve, confirmation and send, and unreadable pipeline entries; adding, replacing and removing a file withdraws the approval; changed stored bytes are never sent; the one-slot race with files; Send racing a file replacement.
