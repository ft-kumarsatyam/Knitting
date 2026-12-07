# Knitting design spec

Gate G1 in `ACCEPTANCE.md`. Covers master plan sections 11 and 19. Writer: knitting-designer. Date: 2026-12-08.

The rules come from `knitting/DESIGN.md`. The look comes from `local/brand/knitting.css` (plum accent, cream surfaces, aubergine sidebar, serif headings). Data and states come from `CONTRACT.md`. Where this spec and the contract disagree, the contract wins; tell the lead.

How to read it:
- Section 1 is the M1 review-and-send page in the sender. Build it first.
- Section 2 is everything else M1 needs (sign in, queue, sending controls, the CRM side).
- Section 3 is the shared look, words and keyboard rules.
- Section 4 covers the other screens in master plan 19.3, by milestone.
- Sections 5 to 8: navigation, requests to other owners, open questions, platform limits.
- Section 9 maps every screen to its four states for the G1 check.

Text in "quotes" is exact UI wording. `{braces}` are values. Example data is neutral (dev seed names, `example` domains), never real people.

Nothing in this spec was viewed in a running browser: the sender does not exist yet, and the CRM was not opened (no sign-in). The CRM look was taken from `docs/screenshots/` and the code.

---

## 1. M1: Review and send (sender page)

### 1.1 Purpose and rules
One page per message, served by the sender (`knitting-sender/src/web/`, server-rendered, `127.0.0.1:3100`). The owner reads the exact email, sees every check, then makes two separate decisions: **Approve** this exact version, and later **Send** it.

Hard rules for this page:
1. Recipient, subject and body are shown in full, as the sender will send them. Never truncated, never rendered as HTML, always escaped. Line endings as `\n`.
2. Approve and Send are separate buttons, separate requests and separate audit events. Send has its own confirmation step (1.6).
3. Every form posts the content hash it displayed. If the hash on the server differs, nothing happens and the page says so (1.8). The owner can only approve what they saw.
4. The page never says "Sent" until the server has recorded Gmail's acceptance.
5. Checks shown on the page are information. The server repeats every check when Send is pressed; the page says so.
6. No status is shown by colour alone. Every status has a word, and most have a glyph.
7. Approve, Send, and the two "unknown" answers have no single-key shortcuts.
8. In test mode (fake Gmail) the page says so on every screen (1.4).

### 1.2 Layout

Wide (1024px and up):
```
+----------+-----------------------------------------------------------------------------+
| sidebar  | Approvals / Asha Rao · Northwind Labs      Sending on · 263 left · 7 today  |  48px header
| (220px,  +-----------------------------------------------------------------------------+
| aubergine| [banners, in the order in 1.4]                                             |
|  same as | Asha Rao · Northwind Labs                         [Waiting for approval]    |  title row
|  the CRM)| Engineering Manager · Pipeline: Awaiting approval · Version 3               |
|          | +-- Message --------------------------------+ +-- Decision --------------+ |
|          | | From     you@your-domain.example           | | Step 1  Approve          | |
|          | | To       asha@northwind.example  ✓ Valid   | | [Approve this version]   | |
|          | | Subject  Backend role at Northwind Labs    | | Step 2  Send             | |
|          | | ----------------------------------------   | | [Send approved email]    | |
|          | | Hi Asha,                                   | |  Approve first.          | |
|          | | ... full body, pre-wrapped ...             | |--------------------------| |
|          | |                                            | | Checks         8 OK · 1 ! | |
|          | | Links in this message (1)                  | | ✓ Sending on             | |
|          | | 142 words · Edit in Knitting ↗             | | ...                      | |
|          | +--------------------------------------------+ |--------------------------| |
|          |                                                | Limits                   | |
|          |                                                | Dec 2026: 137 of 400 ... | |
|          |                                                |--------------------------| |
|          |                                                | More actions ▸           | |
|          |                                                +--------------------------+ |
|          | Why this person    Company    Job                                            |
|          | Evidence and facts used                                                     |
|          | History                                                                     |
|          | Technical details ▸                                                         |
+----------+-----------------------------------------------------------------------------+
```
- Content column: max 1120px, 32px side padding, 24px between regions (as the CRM overview).
- Message card: flexible, min 0, max 720px. Decision panel: 340px, `position: sticky; top: 64px` so the buttons stay next to a long body.
- Message card and decision panel are outlined cards (`border.color.medium`, radius md), no shadow.

Narrow (below 1024px): one column, in this order so the owner reads before deciding: banners, title row, Message, Checks, Limits, Decision buttons, More actions, Why this person / Company / Job, Evidence, History, Technical details. The sidebar becomes a 48px top bar (2.1). Nothing scrolls sideways; long addresses and URLs wrap (`overflow-wrap: anywhere`).

### 1.3 Regions and exact wording

**Header (48px).** Breadcrumb left: "Approvals" (link to queue) / "{person name} · {company}". Right: safety strip (2.1).

**Title row.** H1 (serif, 20px semibold): "{person name} · {company}". Falls back to the address if there is no person: "{address}". Status tag on the right (glyph + word, table 3.4). Second line, 12px tertiary, joined with middle dots: "{job title}" · "Pipeline: {stage}" · "Version {draftVersion}". Missing parts are left out, never shown as "undefined".

**Message card.** A small key/value block, then the body.
| Label | Value |
|---|---|
| "From" | Gmail address from the sender's connection. In test mode: "{address} (test mode)". If not connected: "Not connected" in tertiary. |
| "To" | The one address, then the verification word with glyph: "✓ Valid", "✕ Unverified", etc. (3.4). Below it, tertiary: "Verified by {provider} on {date}". If verification has no provider: "No verification record". |
| "Subject" | Full subject, wraps. Empty subject: "No subject" in tertiary and the Approve button is disabled (1.5). |

Body: `white-space: pre-wrap`, 13px on 22px lines, `font.color.primary`, max 72ch, on `background.primary`. It is plain text: URLs are not clickable here. Hidden characters (zero-width, bidi controls, non-breaking spaces at line ends) are shown in place as a visible marker such as `⟨ZWSP⟩` in tertiary DM Mono, and counted in the checks.

Under the body:
- "Links in this message ({n})": each URL in full, DM Mono 12px, not clickable, with its domain in secondary first. Hidden when there are none.
- Footer line, 12px tertiary: "{n} words" · "Edit in Knitting ↗" (opens the CRM `outreachMessage` record in a new tab). Editing happens only in the CRM; there is no editor on this page (open question Q1).

**Decision panel.** Two numbered steps, always both visible, so the two actions read as separate.
- "Step 1 · Approve" with one line of state text and the Approve controls (1.5).
- "Step 2 · Send" with one line of state text and the Send button (1.5).
- Below the buttons, when Send is not possible, a list headed "Send is not possible yet:" with one line per blocker (1.5.2).
- Then "Checks" (1.3.1), "Limits" (1.3.2) and "More actions" (a `<details>` disclosure with Reject and Cancel).

#### 1.3.1 Checks
A list, one row per check: glyph, label, result word, then detail in secondary text. Header line: "Checks" with a summary on the right, for example "8 OK · 1 warning". Under the list, 12px tertiary: "Checked at {HH:MM:SS} IST. Checked again when you press Send."

Result words: "OK" (IconCheck), "Warning" (IconAlertTriangle), "Blocked" (IconX), "Not checked" (IconMinus). Blocked rows sort first, then warnings, then OK. Colour only follows the word (3.4).

| Check | OK wording | Not OK wording | Result when not OK |
|---|---|---|---|
| Sending switch | "Sending is on" | "Sending is off. Turn it on in Sending controls." (link) | Blocked |
| Gmail | "Connected as {address} · send only" / test mode: "Fake Gmail (test mode)" | "Gmail is not connected." | Blocked |
| Recipient verified | "Valid · {provider}, {date}" | "Not Valid: {state}. Only Valid addresses can be sent to." + "Open contact method ↗" | Blocked |
| Suppression | "Not on the suppression list" | "On the suppression list: {reason}, {date}." | Blocked |
| Content matches approval | "Approved version matches Knitting" (only once approved) | "Changed in Knitting after you approved it. Approve again." | Blocked |
| Knitting reachable | "Read from Knitting at {HH:MM}" | "Could not reach Knitting. Nothing can be approved or sent until it can be read." | Blocked |
| Monthly limit | "{left} of 400 left in {Month YYYY}" | "Limit reached. Sending resumes on 1 {next month} at 00:00 IST." | Blocked |
| Daily pace | "{left} of {pace} left today" | "Today's limit reached. Sending resumes tomorrow at 00:00 IST." | Blocked |
| Earlier contact | "No earlier email to this person or address" | "Emailed before: “{subject}” on {date} ({status})." One line per earlier message, max 3, then "+{n} more". | Warning |
| Same company | Hidden when none | "{n} other people at {company} emailed this month." | Warning |
| Hidden characters | "No hidden characters" | "{n} hidden characters, marked in the text." | Warning |

Before approval the "Content matches approval" row reads "Not approved yet" with result "Not checked".

#### 1.3.2 Limits
Values come from the sender's database, never from the browser.
- Line 1: "{Month YYYY} (IST)" then "{used} of 400 used · {left} left". A native `<meter min="0" max="400">` sits under it with `aria-label="Monthly limit used"`. The text carries the meaning; the meter is decoration.
- If any message is unknown or sending: "Includes {n} waiting for a result." in tertiary.
- Line 2: "Today: {used} of {pace} · {left} left".
- At the limit: "Limit reached: 400 of 400 used. Sending resumes on 1 {next month}." Approaching the limit stays gray (DESIGN.md: a decrease is not danger).

#### 1.3.3 Context, evidence, history, technical details
Below the two columns, full width, each a section with a 16px serif H2.
- **"Why this person"**: the pipeline entry's rationale as plain text. Empty: "No reason recorded." in tertiary.
- **"Company"**: name, website domain (link ↗), size band only if sourced, one-line research summary if any. **"Job"**: title, link ↗, location, "First seen {date}". When there is no job: "No job linked. This is speculative outreach."
- **"Evidence and facts used"**: two lists.
  - "Facts from your profile": each fact as a row of text. Empty: "No profile facts recorded. This draft was written by hand."
  - "Evidence": each item shows source domain, link ↗ (`target="_blank" rel="noopener noreferrer"`), "Retrieved {date}", and the snippet in a quote block, escaped. Empty: "No evidence attached. Check the email makes no claim you cannot back up."
- **"History"**: this message's audit events, newest last, as a timeline: time (IST), actor ("You" or "Sender"), event. Wording per event: "Opened for review (version {n})", "Approved version {n}", "Approval withdrawn: draft changed in Knitting", "Rejected", "Cancelled", "Send requested · checks passed", "Send blocked: {reason}", "Gmail accepted", "Gmail refused: {reason}", "Result unknown: {reason}", "Marked as sent by you", "Marked as not sent by you", "Reply recorded", "Bounce recorded". CRM write-back failures appear as "Status copy to Knitting failed, retrying" (informational).
- **"Technical details"** (`<details>`, closed by default): "Content hash" (full SHA-256, DM Mono), "Draft version", "Approved hash" (when approved), "Knitting record" (id, link ↗), "Prompt version", "Model", "Gmail message ID", "Gmail thread ID". Empty values are left out.

### 1.4 Banners
Banners sit first, under the header, full content width, at most three visible; extra ones fold into "{n} more notices" (`<details>`). Order:

| # | When | Style | Title | Text | Action |
|---|---|---|---|---|---|
| 1 | Result unknown | warning callout, IconAlertTriangle | "Send result unknown. Check Gmail before doing anything else." | see 1.7 | inline steps and two buttons |
| 2 | Test mode | neutral callout, IconFlask | "Test mode." | "Emails go to a fake Gmail and never leave this computer." | none |
| 3 | Approval withdrawn | warning callout | "This draft changed after you approved it." | "Your approval was withdrawn. Read the new version and approve again." | "Show the version you approved" (`<details>` with the old subject and body) |
| 4 | Knitting unreachable | warning callout | "Could not reach Knitting." | "Showing the copy saved at {HH:MM}. Approving and sending are unavailable until Knitting can be read." | "Try again" (reloads) |
| 5 | Sending off | neutral callout | "Sending is off." | "Nothing can be sent, even approved emails." | "Open Sending controls" |
| 6 | Gmail not connected (not test mode) | neutral callout | "Gmail is not connected." | "Connecting a mailbox is an owner task. See OWNER_TASKS.md." | none |

Per-message blockers (not Valid, suppressed, limits) are not banners; they appear under the Send button (1.5.2) and in Checks.

After an action, a one-time result notice sits above the banners with `role="status"` (wording in 1.8). It is not dismissible; it disappears on the next page load.

### 1.5 Actions by state
One accent button per state at most. Other buttons are neutral outline. Destructive ones are danger outline.

| Sender state | Step 1 text and controls | Step 2 text and controls | More actions |
|---|---|---|---|
| `draft` | Not shown: opening the page moves it to `pending_approval` (Q2) | | |
| `pending_approval` | "Read the email, then approve this exact version." [**Approve this version**] accent | [Send approved email] disabled. Under it: "Approve first." | Reject, Cancel message |
| `approved` | "Approved by you on {date} at {HH:MM} IST · version {n}" with IconCheck | "Sends once, after a last check." [**Send approved email**] accent, or disabled with blockers (1.5.2) | Cancel message |
| `sending` | Approved line as above | "Sending… Do not press Send again." Button replaced by text with IconLoader. "Check again" (reload link) | none |
| `sent` | Approved line | "Sent on {date} at {HH:MM} IST. Gmail accepted it." Test mode: "Accepted by the fake Gmail on {date} at {HH:MM} IST. No real email was sent." | Record reply, Record bounce (1.9) |
| `failed` | Approved line | "Not sent. Gmail refused it: {reason}. It does not count against your limit." | none (Q3) |
| `unknown` | Approved line | Replaced by the unknown steps (1.7) | none |
| `rejected` | "Rejected by you on {date}." plus reason if given | Hidden | none |
| `cancelled` | "Cancelled by you on {date}. It will not be sent." | Hidden | none |
| `bounced` | Approved line | "Sent on {date}. Bounce recorded on {date}." | none |
| `replied` | Approved line | "Sent on {date}. Reply recorded on {date}." | none |

#### 1.5.1 Approve
- A `<form method="post">` with the CSRF token and the displayed content hash. Button label "Approve this version".
- Disabled, with the reason shown under it, when: subject or body is empty ("Add a subject and body in Knitting first."), Knitting is unreachable ("Knitting must be reachable to approve."), or the address is not an email.
- Approval is allowed when sending is off, Gmail is not connected, or the recipient is not yet Valid, because approving sends nothing. The Send blockers explain the rest.
- No confirmation step: approving is not external and the message can still be cancelled.

#### 1.5.2 Send button and blockers
- Label "Send approved email". It is a link to the confirmation step (1.6), not a direct POST.
- Disabled when any check is Blocked. The list "Send is not possible yet:" shows one line per blocker, in the check order, each with its fix: "Sending is off. Turn it on in Sending controls.", "Gmail is not connected.", "The address is {state}, not Valid. Verify it in Knitting first.", "The address is on the suppression list ({reason}).", "This month's limit is reached. Sending resumes on 1 {next month}.", "Today's limit is reached. Sending resumes tomorrow at 00:00 IST. You can change the daily limit in Sending controls.", "Knitting could not be read, so the draft cannot be compared with your approval."
- Warnings never disable Send; they repeat on the confirmation page.

#### 1.5.3 Reject and Cancel (under "More actions")
- **Reject** (`pending_approval` only): a small form with "Reason (optional)" textarea (2 rows, placeholder "Too generic; the job is closed") and a neutral outline button "Reject draft". No confirmation. Result: "Draft rejected. It will not be sent."
- **Cancel message** (`pending_approval`, `approved`): danger outline button "Cancel message" opens a short confirmation page: title "Cancel this email?", text "It will not be sent. This cannot be undone.", buttons "Cancel email" (danger outline) and "Keep it" (outline, first in tab order). The word "Cancel" alone is never a button label.

### 1.6 Send confirmation step
A separate page (`GET /messages/{id}/send`, then `POST`). It works without JavaScript.

- H1: "Send this email?"
- Key/value block: "To" (address + verification word), "From", "Subject".
- "Body": the full body again, same rendering as 1.3. Not collapsed.
- "Limits" box: "This uses 1 of your 400 emails for {Month YYYY}." then "After sending: {used+1} used, {left-1} left. Today: {todayUsed+1} of {pace}."
- Warnings, if any, listed under "Before you send:" with the same wording as the checks.
- Note, 12px tertiary: "Knitting checks everything again when you press Send now. Gmail is asked once and never retried automatically."
- Buttons: [**Send now**] accent, [Back to review] outline. Focus starts on the H1, not the button, so Enter does not send. The form carries the CSRF token, the approval id and the approved hash.
- With JavaScript: on submit, the button becomes disabled with the label "Sending…", so a double click sends one request. The server's unique reservation is the real protection.
- If the approval or checks changed since the review page loaded, this page shows the blocker instead of the button: "Something changed since you opened this page: {blocker}. Nothing was sent." with "Back to review".

### 1.7 Unknown result
Shown when the state is `unknown`. It replaces Step 2 and is banner 1. The text is specific so the owner knows exactly what to check.

Title: "Send result unknown. Check Gmail before doing anything else."

Text:
> Knitting asked Gmail to send this email on {date} at {HH:MM} IST and did not get a clear answer: {reason}.
> It may have been sent. It still counts against this month's limit, and it cannot be sent again from here.

Reason wording: timeout "the request timed out after {n} seconds"; server error "Gmail returned a server error ({code})"; dropped connection "the connection dropped"; restart "the sender stopped while sending and restarted at {HH:MM}".

"What to check":
1. "Open the Sent folder of {from} in Gmail." with a link "Open Gmail Sent ↗" to a search for `in:sent to:{to}` in that account (`target="_blank" rel="noopener noreferrer"`). In test mode the link is replaced by "In test mode, look in the fake Gmail log: {path or page}."
2. "Look for an email to {to} with the subject “{subject}”, sent between {HH:MM} and {HH:MM+15} IST."
3. "Found it? Choose It was sent. Not there? Choose It was not sent."
4. "Not sure? Leave it. Nothing happens until you decide."

Buttons: [It was sent] outline and [It was not sent] outline. Neither is accent; there is no preferred answer.

If less than 15 minutes have passed since the attempt, a line under the buttons: "It has been {n} minutes. Gmail can take a few minutes to show a sent email. If you can, wait until {HH:MM} IST before choosing It was not sent." The button stays enabled (Q4).

Each answer opens a confirmation page:
- "Mark as sent?" Text: "This records that Gmail sent this email to {to}. It stays counted in {Month}'s limit and moves to Sent." Field "Gmail message link (optional)" with placeholder "https://mail.google.com/mail/u/0/#sent/…". Buttons "Mark as sent" (outline), "Back".
- "Mark as not sent?" Text: "Only do this if the email is not in your Sent folder. It frees one place in {Month}'s limit. The message is marked failed and cannot be sent again from here." Buttons "Mark as not sent" (danger outline), "Back".

The queue lists unknown messages first under "Check Gmail first" (2.3), and the safety strip shows "{n} unknown" as a link.

### 1.8 Result notices and conflicts
One-time notices after a POST (redirect with 303 to the page plus `#result`, then focus moves to the notice when JavaScript is on):
| After | Notice |
|---|---|
| Approve | "Approved version {n}. Press Send approved email when you are ready." |
| Approve, but hash changed | "The draft changed while you were reading. Nothing was approved. Read the new version below." |
| Reject | "Draft rejected. It will not be sent." |
| Cancel | "Email cancelled. It will not be sent." |
| Send, accepted | "Sent. Gmail accepted it at {HH:MM} IST." Test mode: "Accepted by the fake Gmail at {HH:MM} IST. No real email left this computer." |
| Send, blocked by a check | "Not sent: {blocker}. Your approval is kept." |
| Send, hash differs | "Not sent. The draft changed in Knitting after you approved it, so your approval was withdrawn. Read the new version and approve again." |
| Send, refused | "Not sent. Gmail refused it: {reason}. It does not count against your limit." |
| Send, unknown | No notice; the page shows 1.7. |
| Send, already sending or sent (double submit) | "This email was already sent or is being sent. Nothing was sent twice." |
| Mark as sent / not sent | "Marked as sent." / "Marked as not sent. One place in {Month}'s limit is free again." |
| Session expired or CSRF failure | Login page with "Your session ended. Nothing was approved or sent. Sign in to continue." |

### 1.9 Record reply or bounce (state `sent`)
Under "More actions": "Record reply" and "Record bounce" (outline). Each opens a short confirmation page.
- "Record a reply?" Field "Date received" (date, default today). Text: "Record the details of the reply on the pipeline entry in Knitting." Button "Record reply".
- "Record a bounce?" Field "Date" and a checkbox, checked by default: "Add {to} to the suppression list". Button "Record bounce".
These write `replied` or `bounced` and the copy goes back to the CRM.

### 1.10 Page states
| State | What shows |
|---|---|
| Loading | Server-rendered, so there is no skeleton. The page is sent complete. While a form posts, the clicked button is disabled with a verb label ("Approving…", "Sending…", "Saving…"). Without JavaScript the browser's own loading shows. |
| Empty (no such message) | 404 page in the shell: H1 "Email not found", text "It may have been deleted in Knitting, or the link is wrong.", link "Back to approvals". |
| Error: Knitting unreachable | Banner 4. If the sender has a snapshot, it is shown read-only and Approve and Send are disabled. If it has none (first open): H1 "Could not open this draft", text "Knitting did not answer at {HH:MM}. The draft is unchanged and nothing was approved.", buttons "Try again" and "Back to approvals". |
| Error: sender database | Full page in the shell: H1 "The sender cannot read its database", text "Nothing can be approved or sent right now. Your data has not changed.", "Try again", and "Error reference: {id}" in DM Mono. No stack trace, no secrets. |
| Filled | As 1.2 to 1.9, per state. |

### 1.11 Keyboard and screen readers
- First focusable element: "Skip to email" link (visible on focus), jumping to the message card.
- Tab order: header links, banners' actions, message card ("Edit in Knitting"), decision panel (Approve or Send, then More actions), context links, technical details.
- Focus ring: 2px outline in `color.blue` (plum `#6c3bb0` light, `#8a5fd0` dark), 2px offset, on every link, button, summary and input. Never removed. On the aubergine sidebar, use `#c3a6f2` (`--k-11` dark) so the ring stays visible.
- Optional shortcuts (small same-origin script, off while typing in a field): `J` next message in the queue, `K` previous, `Q` back to the queue, `?` shows a list of shortcuts. No shortcut approves, sends, cancels or answers the unknown question.
- Landmarks: `nav` (sidebar), `main`, `aside` for the decision panel (wide), `section` with headings for each region. Status tags include the word in text, glyphs are `aria-hidden`.
- The result notice uses `role="status"`; the unknown callout uses `role="alert"` once on load.
- Works at 200% zoom and at 360px wide.

---

## 2. M1: the rest

### 2.1 Sender shell (every sender page)
The sender must look like the same product as the CRM in the screenshots.

- **Sidebar** (220px, wide only): background `#241a38`, the same as the CRM's. Top: the Knitting logo (`local/brand/logo.svg`, 20px) with "Knitting" in `#f6f1fd` 13px medium, and "Sender" after a middle dot in `#ab9ec2`. Items (32px rows, 14px Tabler icons, text `#d5cbe6`, current item on `rgba(255,255,255,0.08)` with `#f6f1fd` text):
  - "Approvals" (IconChecklist) with a count badge for messages that need the owner (unknown + approved + pending).
  - "Sending controls" (IconAdjustments).
  - Later (hidden until built, never dead): "Suppression list" (IconBan), "Activity" (IconHistory).
  - Bottom: "Open Knitting ↗" (IconExternalLink) to the CRM URL, and "Sign out" (IconLogout, a POST form).
- **Narrow (below 1024px)**: a 48px aubergine top bar with logo, "Approvals", "Controls", and a "Sign out" icon button with label "Sign out".
- **Header** (48px, `background.primary`, bottom border `border.color.light`): breadcrumb left, safety strip right.
- **Safety strip**: three short items, each a link to Sending controls, separated by middle dots, 12px secondary:
  - "Sending on" (IconPlayerPlay) or "Sending off" (IconPlayerPause).
  - "{left} left this month".
  - "{left} left today".
  - Then, when true: tag "Test mode" (gray, IconFlask) and "{n} unknown" (orange tag, IconAlertTriangle, links to the queue section).
- Page title (browser tab): "{page} · Knitting Sender".
- Content background `background.primary`, frame `background.tertiary` (as the CRM).

### 2.2 Sign in
Copies the CRM welcome screen (`docs/screenshots/welcome.png`): centred column 440px wide on `background.secondary`.
- Logo 48px, then H1 (sans, 16px semibold, like the CRM): "Knitting Sender".
- Text, secondary: "Sign in to review and send email."
- Field label "Password" (label on top), `type="password"`, `autocomplete="current-password"`, autofocus.
- Button "Sign in" full width, accent.
- Errors, inline under the field with IconAlertCircle and `aria-describedby`: "Wrong password." / "Too many attempts. Try again in {n} minutes." (button disabled until then, from the server's rate limit). Session ended: the notice from 1.8 above the field.
- After sign-in, go to the page the owner asked for (a validated local path), otherwise the queue.
- No "forgot password": text under the button, 12px tertiary: "Forgot it? Set a new one from the command line (see OWNER_TASKS.md)."
- States: loading (button "Signing in…"), empty (the form), error (above), filled (redirect).

### 2.3 Approval queue (sender home, "Approvals")
Also covers master plan 19.3 "Approval queue".

- H1 (serif 24px, like "Today"): "Approvals". Subtitle, tertiary: "Every email waits here. Nothing is sent until you press Send."
- Sections, in this order. A section with nothing in it is hidden.
  1. "Check Gmail first" (unknown)
  2. "Approved, not sent"
  3. "Waiting for review" (pending approval, and drafts in Knitting that have a subject, body and contact method but have not been opened yet: Q2)
  4. "Finished in the last 7 days" (sent, failed, rejected, cancelled, bounced, replied)
- Section header: serif 16px title, count after it in tertiary ("Waiting for review · 4").
- Table columns (wide): "Status" (glyph + word), "Recipient" ("{name} · {company}" primary, address after it in tertiary on the same line), "Subject" (one line, ellipsis, full text in `title`), "Verification" (word + glyph), "Updated" (date; time only for unknown and sending). Row height 32px, gray hover, the recipient cell is the link and the whole row is clickable.
- Narrow: each row becomes two lines: line 1 status + recipient, line 2 subject in secondary.
- Sorting: unknown oldest first; approved oldest approval first; waiting oldest first; finished newest first. 50 rows per section, then "Show {n} more".
- States:
  - Loading: server-rendered, none.
  - Empty (all sections empty): centred placeholder: IconChecklist 20px tertiary, "Nothing to review" (13px medium), "Drafts you write in Knitting appear here.", link "Open drafts in Knitting ↗".
  - Error, Knitting unreachable: banner "Could not reach Knitting at {HH:MM}, so new drafts may be missing. Emails already in the sender are listed below." with "Try again". Sections from the sender's own data still show.
  - Error, sender database: the full-page error from 1.10.
  - Filled: as above.

### 2.4 Sending controls (sender)
Needed in M1 because a new install starts with sending off (contract section 6). A settings-style page: sections with a serif H2 and one-line description, 16px inside, 32px between (DESIGN.md Settings).

1. **"Sending"**: "When off, nothing can be sent, even approved emails. A new install starts off."
   - Off: status line "✕ Sending is off" and an accent button "Turn sending on" that opens a confirmation: "Turn sending on?" / "Approved emails can then be sent when you press Send. Nothing is ever sent automatically." / "Turn on" (accent), "Back".
   - On: status line "✓ Sending is on since {date} {HH:MM} IST" and an outline button "Stop all sending", no confirmation (stopping must be instant). Result: "Sending is off. Nothing can be sent until you turn it on."
2. **"Limits"**: "Counted in India time (IST). The monthly limit cannot be raised."
   - Read-only rows: "Monthly limit" "400 per month"; "This month" "{used} used · {waiting} waiting for a result · {left} left"; "Resets" "1 {next month} at 00:00 IST".
   - Field "Emails per day" (number, label on top), description "Lower is safer for deliverability. Today: {used} used." Inline validation: "Enter a whole number from 1 to {max}." (max set by the backend, Q5). Button "Save daily limit" (outline). Input is kept after an error.
3. **"Gmail"**: test mode: "✓ Fake Gmail (test mode). Emails never leave this computer." Real: "Connected as {address} · permission: send only · since {date}" with "Disconnect Gmail" (danger outline, confirmation "Disconnect Gmail?" / "Nothing can be sent until you connect again."). Not connected: "Not connected. Connecting a mailbox is an owner task (OWNER_TASKS.md)." The connect button appears only once the OAuth flow exists.
- States: loading none; empty not applicable; error: DB error page; save errors inline. Filled as above.

### 2.5 CRM side for M1 (knitting-app)
The CRM shows a copy of the sender's state. Nothing in the CRM can approve or send.

**Drafts (object index for `outreachMessage`).** Native table, label "Drafts", icon IconMail. Default view columns: "Subject", "Contact method", "Pipeline entry", "Sender status", "Draft version", "Sent at". Views: "All drafts", "Waiting in the sender" (status Waiting for approval or Approved), "Sent" (Sent, Replied, Bounced), "Needs a check" (Unknown, Failed). Native empty, loading and error states.

**Draft record page.** Native fields (`subject`, `body`, relations, `factsUsed`, `evidence`, versions) plus one front-component widget at the top of the main tab: **"Review and send"**.
- Text: "Sender status: {status word}" with glyph, then tertiary "Copy from the sender, updated {date} {HH:MM} IST". No copy yet: "Not opened in the sender yet."
- Link button (accent, the page's main action): "Review in the sender ↗", to `{SENDER_URL}/open?crm={id}` (2.6), new tab.
- Line, 12px tertiary: "Approving and sending happen only in the sender. Editing fields here never sends email."
- When the copy is Approved: callout "Approved in the sender. Changing the subject or body withdraws that approval."
- When the copy is Unknown: callout "The send result is unknown. Open the sender and check Gmail before doing anything else."
- When subject or body is empty: the link is hidden and the text reads "Add a subject and body, then review it in the sender."
- `SENDER_URL` missing: "The sender address is not set. Add SENDER_URL to the Knitting app settings." No link.
- States: loading "Loading…" (one 13px line, or `Skeleton` if twenty-ui is used); error "Could not load the sender status: {message}" + "Try again"; filled as above.
- Read-only copies (`senderStatus`, `sentAt`, `gmailMessageId`, `gmailThreadId`) use `isUIEditable: false` so they cannot be typed into (verify on 2.70).

**Sender status labels** (the `senderStatus` select; same words as the sender, table 3.4).

**Navigation for M1.** Add "Drafts" (object) and "Approvals" (a LINK item to `{SENDER_URL}`, icon IconChecklist) after "Overview".

**Overview banner for M1.** Replace "Sending is not built yet. Nothing in Knitting can send email." with: bold "Sending happens only in the Knitting sender." then "Nothing on this page can send email." and a link "Open approvals ↗". If any copy is Unknown, add a first attention row: "Send results to check in Gmail" with the count.

### 2.6 Opening the sender from the CRM
The CRM is `localhost:2020`, the sender `127.0.0.1:3100`. Those are different sites, so a `SameSite=Strict` session cookie is not sent on the first click from the CRM, and the owner would land on sign-in every time.
- Design: links from the CRM go to `{SENDER_URL}/open?crm={id}`. That route renders a tiny same-origin page, "Opening the draft…", which immediately follows a same-origin link to the message page (meta refresh, plus a visible "Continue" link). The second request carries the cookie.
- If the owner is not signed in, it shows sign-in and returns to the draft afterwards.
- The `open` route itself changes nothing. The backend and devops decide the final origin (Q6).

---

## 3. Shared look, words and keyboard

### 3.1 What the app SDK can render (checked in code)
- Installed: `twenty-sdk` 2.68.0 in `knitting-app`; server image `twenty-app-dev:v2.70.0`. Upstream checkout is 2.71.0.
- Screens Knitting can add: standalone pages (`definePageLayout` type `STANDALONE_PAGE`), front-component widgets on record pages (including tabs and widgets on standard objects through `definePageLayoutTab` / `definePageLayoutWidget`), settings pages (`defineSettingsFrontComponent`, `defineSettingsMenuItem`), command menu items (`defineCommandMenuItem`), views, and sidebar items of type OBJECT, VIEW, PAGE_LAYOUT, FOLDER or LINK (external URL).
- Front components run in a sandboxed worker and render through the host. They can use an allow-list of HTML elements (`div`, `table`, `button`, `input`, `textarea`, `select`, `details`, `meter`, `progress`, `svg` and more, no `style` element), inline styles that read the host's `--t-*` variables (so `knitting.css` applies), and, from Twenty 2.67, `twenty-ui` components (the SDK changelog points to `twenty-ui/components/feedback`). `knitting-app` does not depend on `twenty-ui` yet.
- Host helpers: `navigate`, `openSidePanelPage` (including a page that shows another front component), `openCommandConfirmationModal` (title, subtitle, confirm text, accent default/blue/danger), `enqueueSnackbar`, `copyToClipboard`, `getApplicationVariable`, `useColorScheme`, `uploadFile`. Data goes through `CoreApiClient`.
- Native screens (tables, boards, record pages, CSV import, settings) are the CRM's. Knitting cannot put banners or custom rows inside them, only widgets on record pages and its own pages.
- The sender is a separate Fastify service rendering HTML. It cannot use CRM components; it copies the tokens (3.2).

Rule for knitting-app screens: use `twenty-ui` (`Button`, `Field`, `Input`, `Textarea`, `Select`, `Status`, `Tag`, `Badge`, `Callout`, `InlineBanner`, `Skeleton`, `Section`, `Card`, `ListItem`, `SegmentedControl`, `Switch`, `ProgressBar`, `Heading`, `Text`, `Shortcut`) once a spike shows a `Button` and a `Callout` rendering in a front component on the 2.70 image. Until then, follow `overview-view.tsx`: allow-listed HTML, inline styles from `--t-*` variables, browser default focus outline left on. Do not mix both in one screen.

### 3.2 Tokens
**CRM screens:** use the `--t-*` variables only. `knitting.css` already sets them. No hex values in knitting-app code except the existing fallbacks.

**Sender:** one stylesheet, `knitting-sender/src/web/static/knitting-sender.css`, defining the same variable names with the values copied from `local/brand/knitting.css` (Q7 on keeping them in sync). Light under `:root`, dark under `@media (prefers-color-scheme: dark)`.

| Variable | Light | Dark |
|---|---|---|
| `--t-background-primary` | `#fffdf9` | `#18141f` |
| `--t-background-secondary` | `#faf6f0` | `#1d1826` |
| `--t-background-tertiary` | `#f2ede5` | `#110e17` |
| `--t-background-transparent-light` (row hover) | `rgba(76,45,112,0.05)` | `rgba(255,255,255,0.05)` |
| `--t-border-color-light` | `#efe9df` | `#27212f` |
| `--t-border-color-medium` | `#e5ddd1` | `#312a3c` |
| `--t-border-color-strong` | `#d2c8b8` | `#463e54` |
| `--t-font-color-primary` | `#231c2e` | `#efebf5` |
| `--t-font-color-secondary` | `#524960` | `#c3bccf` |
| `--t-font-color-tertiary` | `#746b81` | `#958da4` |
| `--t-font-color-light` (placeholders, disabled only) | `#a49cae` | `#6f687d` |
| `--t-color-blue` (accent: main action, focus) | `#6c3bb0` | `#8a5fd0` |
| accent hover (`--k-10`) | `#5f31a0` | `#7f54c4` |
| `--t-accent-quaternary` (selected row) | `#f9f6fd` | `#1a1425` |
| `--t-border-color-blue` (focused input border) | `#bfa4e7` | `#574086` |
| sidebar background / text / tertiary | `#241a38` / `#d5cbe6` / `#ab9ec2` | same |

Status hues come from Twenty's tokens (Display P3): danger text `color(display-p3 0.744 0.234 0.222)` light, `color(display-p3 1 0.57 0.55)` dark, on `color(display-p3 0.985 0.925 0.925)` / `color(display-p3 0.211 0.081 0.099)`; success text `color(display-p3 0.19 0.5 0.32)` / `color(display-p3 0.434 0.828 0.573)` on `color(display-p3 0.913 0.964 0.925)` / `color(display-p3 0.1 0.173 0.133)`; warning text `color(display-p3 0.76 0.34 0)` / `color(display-p3 1 0.63 0.38)` on `color(display-p3 0.994 0.969 0.782)` / `color(display-p3 0.178 0.128 0.049)`.

Type: body `ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif` at 13px; H1 to H3 `ui-serif, 'New York', 'Iowan Old Style', Georgia, serif`, letter-spacing -0.01em; code and hashes DM Mono or `ui-monospace`. Sizes 24/20/16 for headings, 13 body, 12 secondary, 11 labels. Weights 400, 500, 600.

Spacing on a 4px grid (4, 8, 12, 16, 24, 32). Controls 32px tall (inputs, buttons, rows), small buttons 24px. Radii: inputs, buttons and cards 12px (`md`); tags and pills round. No shadows except on menus and dialogs. Buttons: accent = plum fill with white text; default = outline `border.color.medium`, secondary text, hover `background.tertiary`; danger = outline with danger text.

Contrast (WCAG formula, sRGB values above): tertiary text on primary 4.97:1 light, 5.72:1 dark; white on the plum button 7.27:1 light, 4.54:1 dark; focus ring against the page 7.15:1 light, 3.99:1 dark; sidebar text 10.56:1, sidebar tertiary 6.56:1. All meet AA for their use (text 4.5:1, focus ring 3:1).

### 3.3 Words
- Sentence case. Short, specific labels: "Approve this version", not "Submit".
- One name per thing: "draft" (CRM record), "email" (what is sent), "the sender" (the separate service), "Knitting" (the CRM), "suppression list", "monthly limit", "daily limit", "test mode". Use "send result unknown" for `unknown`.
- Times: always with "IST" on the sender, 24-hour: "8 Dec 2026, 14:32 IST". Lists show dates; times only where they decide something (unknown, sending, today's events).
- Numbers: whole numbers with tabular figures. No fake zeros: missing values are left empty.
- Never say "sent" for anything Gmail has not accepted. Fake Gmail results always say "fake Gmail".
- Guessed addresses are always labelled "Guessed" and never "Valid".

### 3.4 Status vocabulary
Every status shows a word. The glyph and colour repeat it.

Message states (sender and CRM copy):
| State | Word | Glyph | Tag colour |
|---|---|---|---|
| draft | "Draft" | IconPencil | gray |
| pending_approval | "Waiting for approval" | IconClock | yellow |
| approved | "Approved" | IconCheck | turquoise |
| sending | "Sending" | IconLoader | gray |
| sent | "Sent" | IconSend | green |
| failed | "Not sent" | IconX | red |
| unknown | "Result unknown" | IconAlertTriangle | orange |
| rejected | "Rejected" | IconThumbDown | gray |
| cancelled | "Cancelled" | IconBan | gray |
| bounced | "Bounced" | IconMailOff | red |
| replied | "Replied" | IconMessageReply | green |

(`blue` is not used for statuses: `knitting.css` maps it to the plum accent, which means action and focus.)

Verification states (contact method), proposed recolour for knitting-integrations:
| State | Word | Glyph | Tag colour | Can be sent to |
|---|---|---|---|---|
| VALID | "Valid" | IconCircleCheck | green | yes |
| UNVERIFIED | "Unverified" | IconCircleDashed | gray | no |
| UNKNOWN | "Unknown" | IconHelpCircle | gray | no |
| RISKY | "Risky" | IconAlertTriangle | orange | no |
| CATCH_ALL | "Catch all" | IconAlertTriangle | orange | no |
| ROLE_BASED | "Role based" | IconUsers | yellow | no |
| INVALID | "Invalid" | IconCircleX | red | no |
| DISPOSABLE | "Disposable" | IconCircleX | red | no |

Today the tag colours follow option order (for example "Risky" is green and "Invalid" turquoise), which reads backwards. The words already carry the meaning; the colours should stop contradicting them.

Check results: "OK" IconCheck, "Warning" IconAlertTriangle, "Blocked" IconX, "Not checked" IconMinus.

### 3.5 Keyboard, narrow width, long text (all screens)
- Every action is a real `button` or `a`; every input has a visible label. No click handlers on `div`s.
- CRM pages keep the CRM's own ⌘K and record shortcuts. Knitting actions that matter daily get a command menu item: "Open approvals" (link to the sender), "Review this draft in the sender" (on a draft record), "Open overview".
- Front components with inline styles cannot style `:hover` or `:focus-visible`. Keep the browser focus outline; do not set `outline: none`.
- Narrow (below 768px): two-column regions stack; tables either reduce to their first two columns or become two-line rows; nothing scrolls sideways except native CRM tables, which already do.
- Long text: names, subjects and URLs truncate with an ellipsis in lists, with the full value available (`title` on the sender, `OverflowingTextWithTooltip` with twenty-ui). Never truncate on the review page.
- Reduced motion: no animation in the sender. In the CRM, the platform handles it.

---

## 4. Other screens (master plan 19.3)

Each screen lists milestone, purpose, main action, layout, components, wording and the four states. "Native" means the CRM's own screen, used as it is.

### 4.1 Home dashboard (Overview) · built, extended in M1 and M4
**Purpose:** what needs the owner today. **Main action:** open the most urgent list. Existing: `components/overview-view.tsx` on a standalone page, linked first in the sidebar.

Layout (keep the current one, see `docs/screenshots/overview.png`): H1 "Today" with "What is waiting in your job search."; the sending banner (2.5); two columns "Needs your attention" (2/3) and "Records" (1/3); then "Pipeline" stage counts; then (new) "Recent replies".

"Needs your attention" rows, each "{label}" then count then ›, hidden at zero:
- "Send results to check in Gmail" (copy Unknown) → sender queue
- "Approved, not sent" (copy Approved) → sender queue
- "Drafts waiting for approval" (copy Waiting for approval, plus drafts not yet opened) → Drafts view
- "Contacts awaiting verification" → Contact methods, Unverified
- "New matched jobs" (first seen in the last 7 days, active) → Jobs view (M2)
- "Researched companies to review" (research done, no pipeline entry) → Companies view (M3)
- "Skills to confirm" → Skills

"Records" rows: "Companies", "Jobs saved", "Verified contacts", and (M1) "Sent this month" with tertiary note "copy from the sender". The overview does not show the remaining limit, because that number must come from the sender (Q8).

"Recent replies" (M4): up to 5 rows "{person} · {company}" then "{outcome}" then date. Empty: hidden.

States:
- Loading: today a "Loading…" line. Change to a few skeleton bars in the shape of the two lists (DESIGN.md), or keep the line if twenty-ui is not adopted.
- Empty (fresh install): banner, "Nothing is waiting for you.", Records with zeros only where zero is a real count, "No one is in the pipeline yet."
- Error: existing "Could not load the overview: {message}" with "Try again" (role alert).
- Filled: as above.

### 4.2 Discovery workspace ("Discover") · M2
**Purpose:** find companies and jobs from public sources and CSV files, and see what would be imported before anything is saved. **Main action:** "Preview results". Standalone page (front component), sidebar item "Discover" (IconRadar).

Layout:
1. H1 "Discover", subtitle "Find companies and jobs from public sources and your own files. Nothing is saved until you import."
2. Section "Sources": a table, one row per adapter. Columns: "Source", "Finds" (Companies / Jobs / Contacts), "Status" ("Ready", "Not set up", "Off", "Error", each with glyph), "Limits" (one line, for example "Public career pages only. No logins."), "Last run" (date), and a row action "New run" (outline). "Not set up" rows show "Add a key in Settings" instead of the action. Under the table: "Import a CSV file" (outline).
3. Section "Runs": history table. Columns: "Started", "Source", "Criteria" (one line), "Found", "New", "Duplicates", "Errors", "State" ("Running", "Done", "Partly done", "Failed"). Rows open the run in the side panel. 20 rows, then "Show more".

New run (side panel page with the run form, DESIGN.md: content goes in the side panel). Header "New run · {source}". Fields with labels on top: "Roles" (multi-select), "Places" (India, Worldwide remote, plus chosen countries), "Company size" (1–50, 1–200, Any), "Company type" (SaaS, Developer tools, AI, Fintech, B2B software, plus own), "Work arrangement" (Remote, Hybrid, Onsite), "Posted within" (7, 14, 30 days, Any), "At most" (number, default 50). Footer: "Cancel" outline, "Preview results" accent (Mod+Enter).

Preview (same side panel, next page), which is the deduplication and import preview:
- Summary line: "{n} found · {new} new · {dup} already in Knitting · {maybe} possible duplicates".
- Table: checkbox, "Name", "Match" ("New" / "Already in Knitting" with a link to the record / "Possible duplicate of {name}"), "Source" (domain link), "Retrieved" (date), "Evidence" (one line, full in tooltip). New rows checked by default; others unchecked.
- Notice above the table: "{source} last updated {date}. {Limitation text}."
- Footer: "Back" outline, "Import {n} records" accent. After import: snackbar "Imported {n} records from {source}." and the run appears in Runs.

CSV import: same flow with a file step: "Choose a CSV file" (file input), then a column mapping table ("Column in file" → "Knitting field", select per column, "Skip" allowed), then the preview. Note under the mapping: "Email addresses from files are saved as Unverified. Guessed addresses are never marked Valid."

States:
- Loading: skeleton rows in both tables.
- Empty: Sources always lists the built-in sources. Runs empty: "No runs yet. Pick a source and preview what it finds."
- Error: per-source status "Error" with the last error in plain words: "Last run failed: the source limited requests (429). Try again after {HH:MM}." Page load error: "Could not load discovery: {message}" + "Try again". Preview error keeps the form values.
- Filled: as above. Partly done runs say which part failed.

### 4.3 Company detail · M2 (fields), M3 (research), M4 (history)
**Purpose:** everything known about one company, with sources. **Main action:** none on the page itself; the native record page's own actions stay. Native company record page plus a tab "Knitting" (`definePageLayoutTab` on the company record page) holding three widgets. Native fields already added: careers link, size band, company type, hiring signals, source, retrieved at, evidence snippet.

Widgets:
1. **"Hiring signals"**: list rows "{signal}" then "Seen {date}" then source domain ↗; the evidence snippet below in a quote, escaped. Empty: "No hiring signals recorded. They appear after discovery or research."
2. **"Research and lead score"** (M3): "Lead score {n} / 100" (16px semibold) with recommendation as a tag ("Apply", "Speculative outreach", "Skip"). Breakdown table: "Role relevance {x} of 30", "Skills match {x} of 25", "Company relevance {x} of 20", "Hiring signal {x} of 15", "Contact relevance {x} of 10". Explanation as text; anything without evidence reads "Unknown: no evidence". Footer tertiary: "{model} · prompt {version} · {date}". Action "Override score" (outline) opens a side panel form: "New score" (0–100), "Reason" (required), "Save override". Overrides show "Overridden by you on {date}: {reason}". Empty: "Not researched yet." Error: "Could not load research: {message}" + "Try again".
3. **"Outreach history"**: rows "{date}" · "{person}" · "{subject}" · status word. Empty: "No emails to anyone at this company yet."

Rules: size band shows only when sourced; otherwise the field stays empty (not "Unknown" guessed). Website and careers links open in a new tab. Related people and jobs use the native relation sections.

States per widget: loading one skeleton line per row (or "Loading…"), empty and error as above, filled.

### 4.4 Person detail · M2, M4
**Purpose:** who this is, why they are relevant, how they can be reached, and what has happened. Native person record page plus a "Knitting" tab with:
1. **"Contact methods"**: table "Address or link", "Method", "Verification" (word + glyph, 3.4), "Source" (Pattern guess shows "Guessed" with IconAlertTriangle), "Verified by", "Last checked". Under it: "Only Valid email addresses can be sent to. Guessed addresses are never marked Valid." Empty: "No contact methods yet." with "Add contact method" (opens native create).
2. **"Why this person"**: relevance rationale, public source link ↗, "Source retrieved {date}". Empty: "No reason recorded."
3. **"Emails and outcomes"**: rows date · subject · status word · outcome. Empty: "No emails yet."
4. **"Suppression"**: "Contact status: {value}" from the CRM. Plus the sender copy when it exists (Q9): "On the suppression list since {date}: {reason}" or "Not on the suppression list (as of {date})". Without a copy: "The sender checks its suppression list at send time." with "Open suppression list ↗" once that page exists.

States: loading, empty per widget (above), error "Could not load: {message}" + "Try again", filled.

### 4.5 Jobs workspace · built (board), M2 (table and fields), M3 (match)
**Purpose:** saved vacancies and where each application stands. Native object index "Jobs" with two views: the existing board "Jobs by status" (by application status) and a new table "All jobs". Table columns: "Job title", "Company", "Location", "Remote policy", "First seen", "Date posted" (needs a `postedAt` field: request 6.1), "Listing state", "Application status", "Source". Default sort: first seen, newest.

Record page adds a widget **"Role match"** (M3): "Matches: {skills}", "Not in your profile: {skills}", "Not stated in the posting: {items}", then the explanation and "{model} · {date}". Empty: "Not compared with your profile yet." The job description field shows as native long text.

States: native for the index; widget as 4.3. Salary shows only when published; never estimated.

### 4.6 Outreach pipeline · built
**Purpose:** where each contact stands. Native board "Pipeline" on `campaignContact`, grouped by stage: "Researching", "Ready to draft", "Drafted", "Awaiting approval", "Approved", "Sent", "Replied", "Meeting", "Closed", "Suppressed". Cards show person, company, job, lead score, last activity.

Rules: moving a card changes only the stage field; it never sends, approves or changes anything in the sender (contract section 1). Because Knitting cannot add a notice inside a native board, the Overview pipeline section gets the line, 12px tertiary: "Moving a card never sends email." Proposed stage colours (request 6.1): gray for Researching, Ready to draft, Drafted and Closed; yellow Awaiting approval; turquoise Approved; green Sent; sky Replied; purple Meeting; red Suppressed.

States: native.

### 4.7 Message editor (draft record page) · M1 native, M3 widget
**Purpose:** write and change the draft. Approval and sending are not here; they are in the sender (deviation from 19.3 "Send approved email" on this screen, required by the contract).
- M1: native fields on the `outreachMessage` record page plus the "Review and send" widget (2.5).
- M3: a **"Draft"** widget replacing the native subject and body inputs, because the native text input commits on Enter:
  - Field "To" (read-only, the contact method with verification word).
  - Field "Subject" (input). Field "Body" (textarea, grows, monospace off).
  - Footer: "{n} words" · "Version {n} · saved {HH:MM}" · unsaved state "Unsaved changes" (IconPoint, word shown). Buttons "Discard changes" (outline) and "Save draft" (accent, Mod+Enter).
  - "Preview" (SegmentedControl "Edit" / "Preview"): the exact plain text as the sender will show it, with hidden characters marked.
  - "Facts used": list of profile facts with "Remove" per fact, which marks the fact as not to be used and offers "Redraft without these facts" (M3 AI). Removing a fact from the list does not edit the text by itself; the line under the list says so: "Removing a fact does not change the text. Redraft, or edit the body yourself."
  - When the sender copy is Approved, a callout above the form: "Approved in the sender. Saving changes withdraws that approval."
  - States: loading skeleton in the field shapes; empty (new draft) fields empty with placeholders "Backend role at Northwind Labs" and "Hi Asha,"; error on save "Could not save: {message}. Your text is still here." (input kept); filled.

### 4.8 Approval queue
Specified in 2.3 (it lives in the sender). The CRM's "Approvals" sidebar item links there.

### 4.9 Analytics · M4
**Purpose:** is the search working, and what does it cost. **Main action:** change the period. Standalone page, sidebar item "Analytics" (IconChartBar). Tables first; no chart without data behind it.

- Header: H1 "Analytics"; SegmentedControl "This month" / "Last month" / "Last 90 days".
- Section "Outreach": rows "Sent" (copy from the sender), "Replies", "Positive replies", "Interviews", "Bounces", "Reply rate" shown as "12% (6 of 50)". When fewer than 20 sent: "Too few emails to compare (n = {n})" instead of a rate.
- Section "From discovery to valid contact": a table of steps, each with count and share of the step before: "Companies found", "People found", "Addresses found", "Valid addresses", "Drafted", "Sent", "Replied". A `ProgressBar` per row only when the count is above zero.
- Section "Source quality": table per source: "Found", "Valid", "Invalid, risky or catch-all", "Duplicates", "Cost", "Cost per valid address". Values that are estimates carry a gray tag "Estimate"; measured values have none.
- Section "Monthly limit": "{sent} sent in {Month} (copy from the sender). The sender's own count is the one that limits sending."
- Section "AI cost": "{tokens} tokens · {cost} estimated" with the budget "Alert at ${soft} · stops at ${hard}". State words: "Under budget", "Alert reached", "Stopped: new AI tasks are paused".
- No baselines, targets or comparisons that were not measured.

States: loading skeleton rows; empty "Nothing to measure yet. Numbers appear after your first discovery run or sent email."; error "Could not load analytics: {message}" + "Try again"; filled.

### 4.10 Settings · M4 (CRM page), M1 and M4 (sender pages)
**CRM settings page "Knitting"** (`defineSettingsFrontComponent` + settings menu item). Settings layout (DESIGN.md): sections with title and one-line description.
1. "Profile and targets": "Your profile, target roles and places are edited on My profile." with "Open My profile". Completeness: "{n} of 7 sections filled" (never blocks anything).
2. "Providers": table "Provider" (Claude, Hunter, Prospeo, Reacher), "Status" ("Ready", "Not set up", "Error"), "Last check", "Used this month", "Key" ("Set" or "Not set"; the key itself is never shown). Under it: "Keys are added outside the app. See OWNER_TASKS.md for where each one goes."
3. "AI budget": "Spent this month: ${n} (estimate)". Fields "Alert at (USD)" and "Stop new AI tasks at (USD)", inline validation "The stop must be higher than the alert.", button "Save budget". State line uses the words from 4.9.
4. "Sending": "Sending controls, the monthly limit, Gmail, the suppression list and the audit log live in the Knitting sender, the only part that can send." Button "Open Sending controls ↗". Last copy: "Sent this month: {n} (copy)".
5. "Your data": "Export" ("Export all Knitting records", one CSV per object, using the CRM's export) and "Delete" ("Delete a person and everything about them": side panel with a record picker, a summary of what will be deleted, and a confirm field "Type the person's name to confirm"; danger button "Delete permanently").
6. "Activity in Knitting": list of score overrides and verification changes, newest first, 20 per page. Empty: "No changes recorded yet."

States: loading placeholder in the breadcrumb (DESIGN.md), section errors inline, empty texts above, filled.

**Sender pages:** "Sending controls" (2.4, provider status, scopes granted, limits, kill switch) and two M4 pages:
- **"Suppression list"**: H1 "Suppression list", subtitle "These addresses are never sent to." Search field "Search addresses". Table "Address", "Reason" (Opt-out, Complaint, Bounce, Manual), "Added", "Source". Under it a form "Add an address": "Email address", "Reason" (select), "Note (optional)", button "Add to suppression list". Row action "Remove" opens a confirmation with a required "Reason for removing" field and danger button "Remove from list". Empty: "No suppressed addresses." Error: DB error page. 50 rows per page.
- **"Activity"** (audit log): H1 "Activity", subtitle "Every approval, send, limit and setting change. Entries cannot be edited or deleted." Filter select "All events / Approvals / Sends / Limits and settings / Suppression / Gmail". Timeline rows: time IST, "You" or "Sender", event text (wording from 1.3.3 plus "Sending turned on", "Sending stopped", "Daily limit changed from {a} to {b}", "Gmail connected", "Gmail disconnected", "Address added to suppression list", "Address removed from suppression list: {reason}"), and a link to the message. No tokens or secrets. Empty: "No activity yet." 50 per page, "Older".

### 4.11 Candidate profile · native now, editor later
Not listed in 19.3 but in 19.2 and plan 2.2. Today: native tables under "My profile" (profiles, skills, projects, experience, education). A later "Profile" standalone page should have tabs "Summary", "Experience", "Skills", "Projects", "Education", "Preferences", "Tools"; on Skills, a table with category filter, level select ("Learning", "Familiar", "Working knowledge", "Proficient", "Advanced", "Needs confirmation"), "Learning" switch, "Show in emails" switch, evidence link, and "Add several skills" (one per line textarea). Each fact has "Approved for emails" (switch), off by default. States: loading skeleton; empty "Add your first {item}."; error with input kept; filled. Detailed spec waits until it is scheduled.

---

## 5. Navigation
Current sidebar: Overview, Jobs, Companies, People, Contact methods, Pipeline, Outreach campaigns, My profile (folder). Proposed, by milestone, keeping the flat list (map of plan 11 and 19.2):

| Position | Item | Type | Milestone |
|---|---|---|---|
| 1 | Overview | page (exists) | built |
| 2 | Approvals ↗ | LINK to the sender | M1 |
| 3 | Drafts | object `outreachMessage` | M1 |
| 4 | Pipeline | view (exists) | built |
| 5 | Jobs | object (exists) | built |
| 6 | Companies | object (exists) | built |
| 7 | People | object (exists) | built |
| 8 | Contact methods | object (exists) | built |
| 9 | Discover | page | M2 |
| 10 | Research | object or view of research records | M3 |
| 11 | Analytics | page | M4 |
| 12 | Outreach campaigns | object (exists) | built |
| 13 | My profile | folder (exists) | built |

"Sent" and "Replies" from plan section 11 are views inside Drafts ("Sent", and a "Replied" view), not separate sidebar items, to keep the list short. Settings stays in the CRM's settings area.

---

## 6. Requests to other owners
These touch paths this agent does not own. The lead routes them.

### 6.1 knitting-integrations (`objects`, `fields`, `views`)
1. `outreachMessage.senderStatus` select with the 11 options and words in 3.4; `isUIEditable: false` on `senderStatus`, `sentAt`, `gmailMessageId`, `gmailThreadId`; add `senderUpdatedAt` (date-time) so the CRM can say how old the copy is.
2. Drafts views: "All drafts", "Waiting in the sender", "Sent", "Replied", "Needs a check".
3. Recolour verification options and pipeline stages as in 3.4 and 4.6.
4. `jobOpening.postedAt` (date, optional) for "Date posted if known".

### 6.2 knitting-backend (sender)
1. Routes the pages need: sign in and out; queue; message page; approve, reject, cancel; send confirmation (GET) and send (POST); resolve unknown (sent / not sent); record reply or bounce; sending controls (switch, daily limit); `open?crm={id}` (2.6). Later: suppression list, activity.
2. Every changing form carries the displayed content hash (and approval id for Send); mismatches return the conflict notices in 1.8.
3. Reason codes for `failed` and `unknown` (timeout with seconds, HTTP code, dropped connection, restart time), so the page can name them.
4. Per-message audit events for "History", and a flag the page can read for test mode.
5. Queue data: CRM drafts that are ready but not yet opened (Q2).

### 6.3 knitting-frontend
1. A spike: one `twenty-ui` `Button` and `Callout` inside a front component on the 2.70 image, then decide (3.1).
2. `SENDER_URL` as an application variable read with `getApplicationVariable`.

### 6.4 knitting-devops
1. The sender's public origin (Q6) and `SENDER_URL` in the install.

---

## 7. Open design questions
1. **Q1 Edit in the sender?** This spec keeps editing in the CRM only (one source for draft text). Plan 11 asks for "edit controls" on the approval screen; here they are an "Edit in Knitting ↗" link. Confirm.
2. **Q2 Draft to pending.** The contract moves `draft` to `pending_approval` when the owner opens it in the sender. That is a write on a GET. Alternatives: an "Open for review" button (one more click), or listing CRM drafts in the queue without a state change until approval. This spec assumes the GET does it, audited and harmless (it allows nothing).
3. **Q3 After failed, rejected or cancelled.** The contract has no way back from these. Is "write a new draft in Knitting" the intended way to try again? If yes, does a new draft mean a new `outreachMessage` record or a new version of the same one?
4. **Q4 Wait before "It was not sent".** The button is enabled with a 15-minute advisory. Should it be disabled for 15 minutes instead? Disabling is safer against duplicates but can block the owner who already checked.
5. **Q5 Daily limit range.** Lowest 1, highest what? The plan suggests starting at 5 to 10. Suggest a maximum of 20.
6. **Q6 Sender origin.** `127.0.0.1:3100` (contract) is a different site from `localhost:2020`, which is why 2.6 needs the "Opening…" step. Using `localhost:3100` would make it same-site (one click, but the CRM origin then counts as same-site for cookies, leaving CSRF tokens and the Origin check as the protection). Decide with the backend.
7. **Q7 One token source.** The sender copies values from `local/brand/knitting.css`. Should devops generate both from one file, or should a test fail when they drift?
8. **Q8 Live limit in the CRM.** Plan 6.1 says the quota indicator must come from the backend. The CRM can only count copies of sent messages. Options: the sender writes a small quota snapshot to the CRM, or the overview links to the sender for the live number (this spec's default).
9. **Q9 Suppression copy.** The person page should show suppression state (19.3). The contract only copies message status back. Should the sender also copy suppression onto the contact method (`suppressedAt`, `suppressionReason`, read-only)?
10. **Q10 Gmail link for unknown.** The "Open Gmail Sent ↗" search link needs the right account index when several Google accounts are signed in. Using `authuser={from}` is assumed; verify.

## 8. Platform limits found
1. **Front components cannot style hover or focus.** No `style` element is allowed, and inline styles cannot express `:hover` or `:focus-visible`. Fix: `twenty-ui` (supported from Twenty 2.67) or keep browser focus outlines and track hover in state.
2. **`twenty-ui` is not installed in `knitting-app`,** and the renderer facts above were read from the 2.71 upstream checkout while the server is 2.70 and the SDK 2.68. A spike must confirm before relying on it.
3. **No custom content inside native screens.** Banners or notes cannot be added to native tables, boards or the CSV importer. Notes go on Knitting's own pages or record-page widgets.
4. **The native text field commits on Enter,** which is poor for an email body; hence the M3 Draft widget (to verify on 2.70).
5. **Cross-site cookie on CRM to sender links** (2.6, Q6).
6. **Read-only fields:** `isUIEditable: false` exists in SDK 2.68 types; behaviour on the 2.70 server is not verified.
7. **File input in front components:** the renderer bridges file inputs, but reading a CSV inside the worker on 2.70 is not verified. Fallback for M2: the CRM's built-in CSV import, followed by a Knitting duplicate check.
8. **Sidebar LINK items** open an external URL; whether they open a new tab on 2.70 is not verified.
9. **The CRM cannot read the sender** (contract: the sender pulls). Every CRM view of sending state is a copy and is labelled as one.
10. **Not viewed:** no screen in this spec was opened in a browser. G5 must check each one in light and dark, keyboard only, narrow and with long text.

## 9. G1 coverage
| Screen (19.3) | Where | Loading | Empty | Error | Filled |
|---|---|---|---|---|---|
| Review and send (message editor's send side, approval) | 1 | 1.10 | 1.10 | 1.10, 1.4 | 1.2–1.9 |
| Send confirmation | 1.6 | 1.6 | n/a | 1.6 | 1.6 |
| Unknown result | 1.7 | 1.10 | n/a | 1.10 | 1.7 |
| Sign in | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 |
| Approval queue | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 |
| Sending controls (settings: kill switch, quota) | 2.4 | 2.4 | 2.4 | 2.4 | 2.4 |
| Draft record page, Review and send widget | 2.5 | 2.5 | 2.5 | 2.5 | 2.5 |
| Home dashboard | 4.1 | 4.1 | 4.1 | 4.1 | 4.1 |
| Discovery workspace | 4.2 | 4.2 | 4.2 | 4.2 | 4.2 |
| Company detail | 4.3 | 4.3 | 4.3 | 4.3 | 4.3 |
| Person detail | 4.4 | 4.4 | 4.4 | 4.4 | 4.4 |
| Jobs workspace | 4.5 | native, 4.3 | native, 4.5 | native, 4.3 | 4.5 |
| Outreach pipeline | 4.6 | native | native | native | 4.6 |
| Message editor | 4.7 | 4.7 | 4.7 | 4.7 | 4.7 |
| Analytics | 4.9 | 4.9 | 4.9 | 4.9 | 4.9 |
| Settings (CRM) | 4.10 | 4.10 | 4.10 | 4.10 | 4.10 |
| Suppression list, Activity (sender) | 4.10 | server-rendered | 4.10 | 4.10 | 4.10 |
