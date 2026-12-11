# Your tasks (only you can do these)

In order: urgent, before real use, before going live, optional cleanup. Agents add exact file names and setting names here as they build.

**Never paste a key or token into the chat.**

## 1. Urgent (do today)
- [ ] Copy the backup key `~/.config/knitting/backup.key` into your password manager. Without it no backup can be opened.
- [ ] Copy the newest folder in `local/backups/` to another disk or computer, and repeat now and then (`./local/knitting.sh backup`). Guide: `BACKUP_AND_RESTORE.md`.
- [ ] Remove the leftover restore test (removal was refused by the permission system). **`knitting-t-dr-db` and `knitting-t-dr-files` hold a full copy of your CRM data**: `docker rm -v knitting-t-dr-sender knitting-t-dr-sender2 && docker volume rm knitting-t-dr-db knitting-t-dr-files knitting-t-dr-sender knitting-t-dr-sender2 knitting-t-dr-wrongkey-db knitting-t-dr-wrongkey-files`
- [ ] The older `local/backups/*.sql.gz` files are **not encrypted**. Delete them once you are happy with the new folders.
- [ ] Recommended: `gh auth logout`. The saved GitHub token can delete repositories, and the build does not need it.

## 2. Before real use

### 2a. Set up, in this order
- [x] Local CRM rebuilt on 8 Dec (you approved it): backup `local/backups/knitting-20261208-110507` taken first, record counts identical afterwards. The old image is kept as `knitting-local:2.70.0-before`.
- [ ] Put Knitting into your CRM (it is not installed there yet): `./local/knitting.sh backup`, then sign in at http://localhost:2020 (or sign up), Settings > Developers: create an API key with the role Admin, then `./local/knitting.sh install-app` and paste it.
- [ ] Fill in your candidate profile and mark which facts may be used in emails.
- [ ] Set up the sender and your approval-page password. In a terminal: `cd sender && npm ci && npm run db:setup && npm run set-password` (asks for a login name and a password of 12 or more characters; nothing is shown as you type). Then `npm start` and open http://127.0.0.1:3100 (use 127.0.0.1, not localhost). Forgot it later? Run `npm run set-password` again.
- [ ] Keep `sender/.env.local` safe (created by `db:setup`, mode 600, not in Git). It holds `SENDER_DB_PASSWORD` and `SENDER_ENCRYPTION_KEY`; losing the key means reconnecting Gmail.
- [ ] Create a second, limited CRM API key for the sender:
  1. In a terminal in the project folder: `read -rs TWENTY_API_KEY && export TWENTY_API_KEY`, paste your Admin API key, Enter (nothing is shown). Then `node app/src/roles/sender-role.ts; unset TWENTY_API_KEY`. It creates the role "Knitting sender". Run it again after any change to outreach message or pipeline entry fields.
  2. At http://localhost:2020, Settings > Developers: create a new API key and choose the role "Knitting sender", not Admin.
  3. Put that key only in the sender's settings, setting `KNITTING_CRM_API_KEY` in `sender/.env.local`, and switch the sender from the fake CRM: `cd sender && read -rs K && printf 'KNITTING_CRM_MODE=twenty\nKNITTING_CRM_API_KEY=%s\n' "$K" >> .env.local; unset K` (paste the key, Enter; nothing is shown). Restart the sender. Optional: `KNITTING_CRM_URL` if the CRM is not at http://localhost:2020.
  - After this the sender reads your CRM, so the sample drafts from `npm run demo:seed` no longer appear.
  - If you made the role before app 0.6.0, run step 1 again: it also locks `deletedAt`, `position`, `createdAt` and `createdBy`.
  - If you made the role before app 0.7.3, install the current app and then run step 1 again: it locks the draft field `removedFactIds`. Until then the sender's key can write that field. The same API key keeps working.
  - If you made the role before app 0.8.1, install 0.8.1 and then run step 1 again: the sender now stops at an Opt out or Bounced outcome on a pipeline entry, and the role lets it read only the outcome and person of pipeline entries. Until you do, the sender cannot read pipeline entries, so it refuses to approve or send any draft whose contact has a person or a pipeline entry, and says Knitting could not be read. The same API key keeps working. The script prints which pipeline entry fields it blocks (Name, Stage, Lead score, Why this contact, Last activity, and any field you add). The CRM still lets the key read Name, because a record's title is always readable, so put nothing private in a pipeline entry's name.
  - Limits of this role: it can read every field of people, contact methods and drafts, workspace member records and the CRM's AI chat thread lists; of pipeline entries it can read the name, the outcome, the person, the record dates and who created or changed them, and the ids of the linked company, job, campaign and drafts; it can write the four sender fields on any draft.
  - The "Review in the sender" and suppression links use the app setting `SENDER_URL` (http://127.0.0.1:3100 unless you change it).

- [ ] Optional, to use the sender inside the CRM (**Approvals** in the sidebar). The app as built is already set for your addresses (CRM http://localhost:2020, sender http://127.0.0.1:3100); nothing needs rebuilding or editing. Checked on throwaway copies on 8 Dec.
  1. Do "Put Knitting into your CRM" and the sender set-up above, including the limited CRM key (without it the page shows the sender's sample drafts, not yours).
  2. In a terminal in the project folder, once: `printf '\nSENDER_FRAME_ANCESTOR=http://localhost:2020\n' >> sender/.env.local`
  3. Restart the sender. **A sender started before 8 Dec 11:48 runs old code and must be restarted even without this setting.** If you started it with `npm start`: press Ctrl+C in that terminal, then `cd sender && npm run db:setup && npm start`. If you started it with `./local/knitting.sh up`: `./local/knitting.sh down`, then `cd sender && docker start knitting-sender-db && npm run db:setup && cd .. && ./local/knitting.sh up`.
  4. At http://localhost:2020 (type localhost, not 127.0.0.1) click **Approvals** in the sidebar, then "Sign in in the sender window", and type your sender password in the small window. It closes by itself and your drafts appear.
  - Rule from then on: **the sender only asks for its password in its own small window, whose address bar shows 127.0.0.1:3100. Never type it into a box on a Knitting page.**
  - If the area under "Knitting sender" is grey with a broken-page picture, the sender is not running or step 2 or 3 was missed. "Open the sender in its own tab" and http://127.0.0.1:3100 work either way.
  - Buttons such as Approve stay off for about a second while the page checks nothing covers them. Safari and Firefox have not been tried: there, changes open in the sender's own tab.

### 2b. Decisions waiting for you
- [ ] **Sources and people search (app 0.14.0).**
  1. Install: `./local/knitting.sh backup`, then `./local/knitting.sh install-app` (it asks for your CRM API key).
  2. In the CRM: Settings, Applications, Knitting, **Hunter API key**: paste the key.
  3. Open **Sources** in the sidebar. Every source is off until you approve it, except Inc42, Entrackr and the Y Combinator directory, approved on your word and dated 8 December 2026. For each other one you want, including **Hunter**, open its link and click **I checked the terms today: approve**.
  4. Find people: **Discover**, **Add a source**, Kind **Find people at a company (Hunter)**, enter the domain, **Preview results**, tick who you want, import.
  5. Before emailing someone: open their company, **Knitting** tab, choose the contact, **Check this address**.
- [ ] **Replace both keys.** The Hunter and Apollo keys were pasted into a chat on 8 December 2026. Make new ones, delete the old ones, and paste the new Hunter key in step 2.
- [ ] Apollo: on the Free plan its API refused people search, email lookup and company search (checked 8 December 2026), so Knitting does not use it. Tell us if you move to a paid plan.
- Hunter on 8 December 2026: Free plan, 48 credits left until 15 December. A search uses 1, an address check 0.5.
- [ ] Company icons: the CRM asks twenty-icons.com for each company's icon (standard Twenty behaviour, seen in the test browser), so the website domains of your companies reach that service. Say if you want this switched off **before importing real companies**.
- Recorded: **Unverified owner confirmation** (stated by the owner in chat, 2026-12-08): they hold written permission from Y Combinator, Inc42 and Entrackr (for YC: automated collection of the company directory; Inc42: automated reading; Entrackr: automated collection and use to contact companies). Claude has not seen the replies. App 0.13.0 records the three as approved on 8 December 2026, with a note saying so.
- [ ] Keep the three written replies somewhere safe, and check their wording: does YC's cover reading the unofficial `yc-oss` copy (not run by YC) and storing the companies; does Inc42's cover saving what is read (its published terms also forbid training AI on it)?
- [ ] Y Combinator directory (app 0.12.0): off until you tick **Check automatically** (or run it from Discover). It adds up to 200 companies a day, 668 matched on 8 Dec with the defaults, and read the company-icons item above first. It has not been run in a CRM: preview it once by hand and compare a few companies before ticking. A preview by hand uses that day's one request.
- [ ] Before using the Entrackr, Inc42 or TechCrunch sources, check each publisher's reuse terms. Knitting keeps only the headline, link, date and up to 200 characters, but the terms have not been read.
- [ ] Before ticking **Check automatically** on Remote OK or Remotive (app 0.10.0), accept their terms: https://remoteok.com/api (first entry) and https://remotive.com/api-documentation. Two points to weigh: Remotive's robots.txt disallows `/api/*` for crawlers although its documentation invites use of the API; Remote OK's robots.txt signals `use=reference`, and Knitting's AI features can read a saved job description.
- [ ] Before using Himalayas, Jobicy or Arbeitnow (app 0.11.0), accept their terms: https://himalayas.app/terms#api, https://jobicy.com/jobs-rss-feed (fair use) and https://www.arbeitnow.com/terms. Arbeitnow allows personal, non-commercial use only, and its site terms (section 2) restrict copying: if you want it saved in a CRM used for business, ask them first.
- [ ] "Check automatically" adds records without asking you. Start with one source and read its "Automatic: …" run before ticking more.
- [ ] No job board, feed or careers page has been contacted yet. Treat the first run of each source as a test: compare a few results with the page itself before importing.
- [ ] The sender's Gmail sign-in asks for `openid email` besides `gmail.send`, only to check that the connected account is your sending address. It does not read mail. Say if you want it removed.
- [ ] Sidebar names: the build kept Jobs, Outreach campaigns and Drafts. Say if you want Job openings, Campaigns and Messages instead.
- [ ] Approvals inside the CRM (`SINGLE_SCREEN_DESIGN.md`): the remaining risk is that a compromised CRM page could show look-alike screens or a fake password box around the frame; it still cannot approve or send by itself. Decide whether that is acceptable, or keep using the sender in its own tab only (leave `SENDER_FRAME_ANCESTOR` unset).

### 2c. Real Claude (optional; everything else works without it)
- [ ] Add your Claude API key.
  1. In the Anthropic Console, check that API credit is active in that organisation (a Claude chat or Claude Code plan is not API credit) and leave auto-reload off. If you can, create a separate workspace and key for Knitting, with a spend limit there too.
  2. At http://localhost:2020 open Settings, then Apps, then Knitting, and paste the key into "Claude API key" (`KNITTING_CLAUDE_API_KEY`). Type it there, never in chat or a file in this folder.
  3. Same page: "AI spend alert (USD per month)" starts at 70 and "AI spend stop (USD per month)" at 90. A stop of 0 turns AI off.
  - Knitting's spend figure is its own estimate from list prices, per calendar month in India. Compare it with the Console after the first few tasks; the Console is the real bill.
  - Research and drafts send Claude your approved facts and what the CRM holds about that company and person, including their name and job title, never their email address. If a safety check declines a request, Anthropic may answer it with another Claude model.
  - Every draft Claude writes says it is AI-written and lists what to check. The checks only know common phrasings and miss things (for example a skill level, an acquaintance or an unusual wording), so read every sentence against your facts and the sources.
  - A fact you remove while drafting stays out of every redraft of that draft. To use it there again, delete the draft and make a new one.
  - No real key has been used yet. Treat the first research and the first draft as a test: open the company, then the Knitting tab, and read the result against its sources before using it.
- [ ] Once a new app version is installed, try the new AI helpers with your key, one at a time, and judge each result yourself (only stand-in answers were used to build them):
  - "Check facts" on a draft: read every sentence yourself too. No result means a draft is proven true.
  - "Morning shortlist" in the sidebar: run it by hand first. It prepares 3 by default ("Shortlist size", at most 10). The unattended morning run is off; set "Shortlist schedule" to `on` only if you want it to spend without you pressing anything.
  - "Reply helper" on a sent email: you record the outcome yourself and copy the answer into Gmail.
  - "Follow-ups" in the sidebar and "Interview prep" on a company. Look for a reply in Gmail before following up, because Knitting does not read your mail.

### 2d. Real email
- [ ] Confirm the Workspace plan and mailbox, then DNS: see `DOMAIN_AND_WORKSPACE_READINESS.md`.
- [ ] Create a Google OAuth client and connect Gmail (send permission only). Until you do, the sender uses a fake Gmail and says "Test mode" on every page.
  1. Google Cloud Console: a project, OAuth consent screen (Internal if your Workspace allows it), scopes `openid`, `email` and `https://www.googleapis.com/auth/gmail.send` only. Credentials > OAuth client ID > Web application, authorised redirect URI exactly `http://127.0.0.1:3100/oauth/google/callback`.
  2. In `sender/.env.local` add `GMAIL_MODE=google`, `SENDER_FROM_ADDRESS=<your mailbox>`, `GOOGLE_OAUTH_CLIENT_ID=...` and `GOOGLE_OAUTH_CLIENT_SECRET=...` (type the secret with `read -rs` as above, not in chat). Restart the sender.
  3. Sending controls > Gmail > "Connect Gmail (send only)", sign in with that mailbox. Any other account or any broader Gmail scope is refused and nothing is saved.
  - Note: changing `SENDER_FROM_ADDRESS` withdraws existing approvals at Send (the address is part of the content hash). The real adapter has only been tested against a mocked Google.
- [ ] Send one test email to yourself (a draft to your own address; on the contact method fill "Verified by" and "Verified at" first, then set Verification to Valid, otherwise Knitting puts it back to Unverified; "Verified address" then fills itself), then check it in Gmail Sent. If the page ever says "Send result unknown", look in Gmail Sent before choosing "It was sent" or "It was not sent".

### 2e. Addresses
- [ ] Optional: Reacher (self-hosted) or Hunter for checking addresses. Nothing else needs them. At http://localhost:2020 open Settings, then the Knitting app's settings, and fill in `REACHER_URL` (as the CRM container reaches it, so not `127.0.0.1`) with `REACHER_SECRET` if your server has one, or `HUNTER_API_KEY`. Type keys there, never in chat. Each Hunter check uses your allowance; try 100 contacts before paying. Neither has been run against the real service, and a check can only be started once a screen offers it. Prospeo is not built.
- [ ] Only if you added addresses with an app older than 0.6.3: an address that was already Valid has an empty "Verified address" and cannot be sent to, although it still reads Valid. Nothing fills it by itself. For each one you still want to write to: check the address again, then change "Verified at" on the contact method to now (or run a checker). Knitting then fills "Verified address". Do not type into that field. Changing the address clears the whole verification.
- [ ] Also only then: check "Discovery source" on addresses you added by hand before 0.6.3. The form chose "Public page" unless you changed it. Set "Pattern guess" where you guessed the address. From 0.6.3 an origin you do not state is saved as a guess.

### 2e-2. Agent runs: life cycle, Stop all agents, cancel (app 0.16.0, nothing installed yet)
- [ ] Install app 0.16.0 into the local CRM (after `./local/knitting.sh backup`; the install adds the objects and fields, and the new scheduled function "agent-stale-cleanup"). Old agent runs have no hashes; their check says "cannot be checked", which is expected.
- [ ] Optional: the most agent runs at once is 2. To change it: Settings > Apps > Knitting > "Agent runs at once (1 to 5)".
- [ ] After installing, try these once in the local CRM (nothing here has run against a real CRM): start a research run on one company and, while it runs, start a second one for the same company (it must be refused); cancel a run with the route action `agentCancel`; switch "Stop all agents" on with `agentStopAllSet` and check a new run is refused. App 0.17.0 adds screens for all of this (2e-3).

### 2e-3. Agent screens (app 0.17.0, nothing installed yet)
App 0.17.0 adds an **Agent runs** page in the sidebar (below Morning shortlist) and an **Agent research run** box on each company's **Knitting** tab, under Research and drafting. The screens were checked only in a local preview with made-up data, never inside the CRM.
- [ ] Install app 0.17.0 into the local CRM (`./local/knitting.sh backup`, then `./local/knitting.sh install-app`; this needs the Admin API key from Settings > Developers, which only you can create). It replaces 0.16.0, so 2e-2's install is covered by this one.
- [ ] Then try, in this order, and tell the build what looks wrong:
  1. Open **Agent runs**. The box at the top should say "Agents are allowed to run." Press **Stop all agents**: it should say "All agents are stopped (since …)". Press **Turn agents back on**: it asks "Turn agents back on?" first; press **Yes, turn agents back on**.
  2. Open any company, then the **Knitting** tab. Under **Agent research run**, leave "Allow up to 3 drafts" off and press **Start research run** (needs your Claude key in the app settings; it costs up to $2.00). Keep the page open: within about 10 seconds it should show "Running:" with the steps and cost so far, and a **Cancel this run** button. Let it finish; the steps appear below. Reload the page to see the new note under Research and lead score.
  3. Start a second run on the same company and press **Cancel this run** while it works. It should end as Cancelled.
  4. Back on **Agent runs**, open both runs: each shows its goal, cost against its $2.00 limit, its steps and "Tamper check passed". A run that failed, or whose tamper check did not pass, shows a red "Warning:" line in the list.
  5. Turn **Stop all agents** on, go back to the company, and check that **Start research run** is greyed out and says why.
- [ ] Check the two screens once in dark mode and with the browser window narrow (under 768 px wide). The tag colours in dark mode come from the CRM and could not be checked outside it.

### 2e-5. Shortlist ranked by rules (app 0.21.0, nothing installed yet)
App 0.21.0 changes only how the morning shortlist orders companies. It first scores each company with the rules (open role matching your target roles, remote, funding, skills overlap, a person to write to, and your best job fit), then asks the small model only to settle the order between companies whose rule scores are within the same 10 points. Each shortlist line now shows the rule score and what earned it. For the scores to count you need an **approved** profile with target roles and approved skills (My profile). With none, only the points that need no profile count (remote and someone to write to), so most companies score low and alike, and the model's order decides between them, as before. Tested against stand-ins only.

### 2e-4. Agent review fixes and agent proposals (app 0.20.0, nothing installed yet)
App 0.20.0 replaces 0.16.0 to 0.19.0 in one install (2e-2 and 2e-3 are covered by it). It adds, on top of the agent screens: the object **Agent proposals** (sidebar, after Agent runs) with its two relations and the function "agent-proposal-on-created"; the scheduled "agent-stale-cleanup", which also closes stuck proposals and MCP sessions older than 24 hours; and the field **Why (only you see this)** on a proposal. Everything was tested against stand-ins only (a fake CRM and a fake Claude). Nothing here has run against your CRM.
- [ ] Back up, then install the app: `./local/knitting.sh backup`, then `./local/knitting.sh install-app` (it asks for the Admin API key from Settings > Developers; only you can create it; paste it where it asks, never into a chat). Old agent runs have no hashes; "cannot be checked" on them is expected.
- [ ] Try once in the local CRM: start a research run on a company and press **Cancel this run** while it works; the run's page should say "You asked to cancel this run". A run shown as "May have stopped" is one that stopped reporting; it is closed by itself within about 10 minutes.
- [ ] Optional: the most agent runs at once is 2. To change it: Settings > Apps > Knitting > "Agent runs at once (1 to 5)".
- What the app now does with an agent proposal (so you know what to look for):
  - **Why it was refused.** When Knitting will not write to a person (opted out, bounced, "Do not contact", address not Valid, no or several usable addresses, a shared mailbox, a draft already waiting), the agent is told only "Knitting cannot write to this person right now. The owner can see why in Knitting." You see the real reason in **Why (only you see this)** on the proposal. Reasons about the text itself, a limit, "Stop all agents" or the budget are shown to the agent in full.
  - **Limits.** 3 proposals per MCP run and 10 per day (India time). A proposal whose creation time is more than 5 minutes from now is rejected, because the agent key can write that time. Each proposal is checked once: one paid fact check, up to $2.00, never repeated by itself.
  - **A cancel stays cancelled.** The agent key can write a run's state, so a run that shows a cancel time or an end time is treated as ended whatever its state says.
- [ ] Check once that the CRM runs the function when a proposal is created (nothing proves the event fires or what its payload holds beyond the SDK documentation): make a proposal as the agent key (2f, step 8), wait a minute, open it in **Agent proposals**. It should say "Saved as a draft" with a draft id, or "Rejected" with a reason. Needs your Claude key and spend stop in the app settings.
- Limits that are real today (docs/AGENT_CONTRACT.md section 9):
  - The agent key can change any field of an **agent run** except its lease, heartbeat, chain head, company key and cancel time, and any field of an **agent step** except its two hashes. The CRM has one permission for creating and editing and no per-record rule, so the key cannot be stopped from editing a record it wrote. Only the app's own steps are chained and checked.
  - The key can edit the note fields (name, summary, hiring and technology signals, unknowns, evidence, model, prompt version) of **any** research record, including the ones you wrote. It cannot touch a score, a recommendation, a date or your pasted note.
  - The key can edit the text of its own proposal after it was created. The app reads it once, hashes it, saves only what it hashed, and refuses to save if the stored hash changed during the check.
  - `createdAt`, `updatedAt` and `position` are not locked on the role. Whether they can be is decided by the probe in 2f step 7; do not lock them by hand.

### 2f. Knitting tools in Claude Desktop or Claude Code (optional; MCP server in `mcp/`)
Lets Claude in your own Claude app search your companies, jobs, research and approved facts, save research notes, and **propose** drafts. It cannot approve, send, delete, or save a draft by itself. Nothing is registered in your Claude config yet, and the server has never run against your CRM.

What `create_draft` does over MCP: it writes an **agent proposal**, never a draft. The Knitting app then checks the text with its own Claude key and either turns it into an ordinary unapproved draft (for you to review in the sender) or rejects it. Claude then reads the result with `get_proposal`. The server has no Claude key and never sees an email address.

Every key below is typed with `read -rs` (nothing is shown) and read from the environment. Never put a key on the command line, in a file in the project, or in a chat. `unset` it afterwards.

- [ ] 1. Install the app (2e-4; install the newest version, now 0.21.0). The role script in step 3 needs **app 0.20.0 or later** (earlier versions have no **Why (only you see this)** field and the script will stop and say so).
- [ ] 2. Back up: `./local/knitting.sh backup`.
- [ ] 3. Create the role. In a terminal in the project folder: `read -rs TWENTY_API_KEY && export TWENTY_API_KEY`, paste your **Admin** key, Enter. Then `node app/src/roles/agent-role.ts; unset TWENTY_API_KEY`. It creates the role "Knitting agent" and prints which fields it hides and locks. If it says "Do not use this role yet", stop and send the message to the build. Run it again after any app update that changes those objects.
- [ ] 4. At http://localhost:2020, Settings > Developers: create a new API key with the role **Knitting agent** (never Admin). Name it "Knitting MCP".
- [ ] 5. Install the server's packages (needs Node 22.18 or later; `node --version`): `cd mcp && npm ci --ignore-scripts`, then `npm run typecheck && npm run check:tools && npm test && npm run test:stdio`. These already passed on the agents' machine against stand-ins.
- [ ] 6. Read-only check of the key: still in `mcp/`, `read -rs KNITTING_AGENT_API_KEY && export KNITTING_AGENT_API_KEY`, paste the new key, then `npm run check:role`. Every line should say PASS. FAIL means do not use the key. UNCLEAR on a hidden field means no record had a value there yet; fill one in a test record and run it again. **This check only reads. It cannot show that a field is locked against writing: step 7 does.**
- [ ] 7. Write and read probe of the key (new; written and tested against a stand-in only, never against a real CRM). Same terminal, key still exported: `npm run probe:role -- --yes`. It tries every read and write the key must be refused and prints PASS or FAIL per line, then lists what to clean up.
  - It reads: the "Stop all agents" record, timeline activities, audit logs, attachments, note targets, workspace members, connected accounts, messages; contact methods and pipeline entries through drafts, people and companies; filter, sort and group by `senderStatus`, emails and `contactStatus`; global search for contact methods; `/rest/contactMethods`.
  - It writes (and must be refused): a proposal's state, draft id, hash, check time, reasons and owner reasons (on create and on update); `createdAt` on create and update; `updatedAt` and `position`; a draft; AI usage (create and update); a research score, recommendation, date and pasted note; a run's lease, company key, chain head and cancel time; a step's two hashes; soft delete and destroy of its own run, step and proposal; any update of a person or a contact method.
  - It makes four records named "Role probe (safe to delete)" (an agent run, a step, a research note on your first company, and an empty proposal that the app rejects at once without spending). It writes nothing at all if the key can read pipeline entries, contact methods or the "Stop all agents" record (that is not the limited key). It needs at least one company, one person with an address and one draft to read from; otherwise a line says FAIL "could not tell" rather than PASS.
  - Expect honest FAIL lines until things are fixed: if `createdAt`, `updatedAt` or `position` print FAIL, the role does not lock them (docs/AGENT_CONTRACT.md section 9); tell the build, do not edit the role. Any other FAIL: do not use the key.
  - Delete the probe's records afterwards in the CRM if you like; a "WRONGLY made" list means a forbidden create worked and those records must be deleted.
- [ ] 8. Make one proposal as the agent key and watch what the app does with it (same terminal, key still exported). It costs one paid check, up to $2.00 of your Claude budget, and needs your Claude key set in the app settings. You need the ids of one person with exactly one Valid, published address, their company, and one approved fact (open each record in the CRM and copy its id from the address bar; a fact id looks like `skill:...`). Then: `npm run make:proposal -- --yes --person <person id> --company <company id> --fact <fact id> --subject "A subject" --body "A short email that states only that approved fact."`. It prints the proposal id. Open **Agent proposals**, reload after a minute: "Saved as a draft" (the draft waits for you in the sender; nothing was sent) or "Rejected" (read **Why (only you see this)**). Then `unset KNITTING_AGENT_API_KEY`.
- [ ] 9. Register it (after steps 6 to 8 are right). The key goes into that app's config file in plain text, which is why it must be the limited key. **Never register it with `npm start`.**
  - Claude Desktop: Settings > Developer > Edit Config, and add inside `"mcpServers"`: `"knitting": { "command": "node", "args": ["/Users/kumarsatyam/Desktop/CRM Satyam/mcp/src/main.ts"], "env": { "KNITTING_AGENT_API_KEY": "<the Knitting agent key>", "KNITTING_CRM_URL": "http://localhost:2020" } }`. If Claude Desktop's `node` is older than 22.18, put the full path of a newer one in `"command"`. Restart Claude Desktop.
  - Claude Code, this project only: `read -rs K && claude mcp add knitting -s local -e KNITTING_AGENT_API_KEY="$K" -- node "/Users/kumarsatyam/Desktop/CRM Satyam/mcp/src/main.ts"; unset K` (check the options with `claude mcp add --help` first; `claude mcp add -e` takes only a value, so the key is in that one command's arguments for a moment). Remove with `claude mcp remove knitting -s local`.
- Update the server to 0.4.0 wherever you registered an older one (an agent never registered one).
- Optional settings in the same `env`: `KNITTING_AI_SOFT_ALERT_USD` and `KNITTING_AI_HARD_STOP_USD` (copy your app values; the server cannot read the app's settings and uses 70 and 90 otherwise), `KNITTING_MCP_MAX_STEPS` (tool calls per session, default 100, at most 500; then restart the server or Claude Desktop).
- What you will see: one **Agent run** ("MCP session ...", started from Claude Desktop / Claude Code) per server start, with one **Agent step** per tool call. A session older than 24 hours, or silent for 2 hours, is closed by the clean-up. Claude Desktop keeps the server running across chats, so one run can span several chats.
- Limits over MCP (decided by the agent contract; ask if you want them changed):
  - `create_draft` never saves a draft over MCP: it writes a proposal, and Knitting saves a draft only when its own sentence-by-sentence check passed and it picked a Valid, published address. The server has no Claude key and its key cannot see verification.
  - If Knitting will not write to a person, Claude is told only that, in outline. You see why on the proposal.
  - `run_fact_check` runs only the word checks and marks every sentence "not checked".
  - `get_company` says `hasUsableEmail: null` (unknown) for everyone.
  - The key can still read the title of any record it can open.
  - The agent key can change its own run and step records and the note fields of any research (2e-4); the server never does.
  - `save_research_note` stops at your monthly AI hard stop (set it in the server's settings). `create_draft` does not check it: the app does, when it runs the proposal.
- [x] MCP SDK line decided in B2: v2 `@modelcontextprotocol/server` 2.4.0 (2.5.0 was two days old and adds a dependency).

### 2g. Agent roadmap, Phases 0 and 1 (added 2026-12-11)
Everything below needs you. None of it blocks other work.
1. Real-key checks: put a Claude key with a low spend limit in your shell (`ANTHROPIC_API_KEY`, never in chat), then in `app/` run `KNITTING_LIVE_AI=1 yarn vitest run src/ai/__tests__/agent-client.live.test.ts` (3 tests) and `yarn eval` (about $1 to $2, stops at $3). Send me the table, or save it with `KNITTING_EVAL_OUT=...`.
2. The MCP live checks in 2f (`check:role`, `probe:role`), then one real session.
3. Make the golden sets real (`EVALS.md`, last section): 30 replies and 40 job postings from your own records, with your own labels.
4. Resume picker (Phase 3, sender): to use it, add one line to `sender/.env.local`, with the real path to the folder your PDFs are in, then restart the sender: `printf '\nRESUME_FOLDER=/Users/you/Desktop/Resumes\n' >> sender/.env.local`. Open a draft that is waiting for approval: under Attachment you will see "Or pick one from your resume folder". Pick one, open the PDF to check it, then approve as usual. Not tried in a browser yet.
5. CI: the workflow changed (a new `python` job and pinned actions). It has not run on GitHub yet. Nothing was pushed.

## 3. Before going live (nothing has been deployed or bought)
Steps and file names are in `DEPLOY_RUNBOOK.md`.
- [ ] Have the server setup rehearsed again before using it: the allow-lists and the new permission limits on most services have never been run. The sender database login rule has been checked on its own.
- [ ] Licence review, then decide about going live. Questions for the reviewer are under "Licence duties" in `DEPLOY_RUNBOOK.md`.
- [ ] A Linux server with 4 GB RAM or more, and two DNS names (`CRM_DOMAIN`, `SENDER_DOMAIN` in `/etc/knitting/deploy.env`).
- [ ] Your own IP address in `CRM_ALLOW_IPS` and `SENDER_ALLOW_IPS` in the same file.
- [ ] The server's sender settings go in `/etc/knitting/sender.env` (same names as in 2a and 2d), with the Google redirect URI for your sending domain: runbook steps 9 and 11.
- [ ] Somewhere off the server for backups, and a copy of `/etc/knitting/` (including `backup.key`) in your password manager.
- [ ] A way to be warned: a small script at `/usr/local/bin/knitting-alert` (`ALERT_COMMAND` in the crontab), and an outside uptime check.
- [ ] Before anyone but you gets an account: publish `local/rebrand.mjs`, `local/brand/` and `deploy/crm.Dockerfile` as the AGPL source offer and link it from the help page.

## 4. Optional cleanup
Removing these was not permitted to the agents. None holds your CRM data. Where a copy's Docker settings carry the same app keys as `local/.env`, it is better removed. Never remove `knitting`, `knitting-sender-db` or the `knitting-db`, `knitting-files` and `knitting-sender-db` volumes.
- [ ] Remove the review-fix test leftovers (removal was refused by the permission system; made-up data only). Do this before any server rehearsal, because one network uses the stack's addresses: `docker stop knitting-g6n-redis knitting-g6n-both knitting-g6n-front-only knitting-g6src-crm knitting-g6src-sender knitting-g6dst-db-1 knitting-g6dst-sender-db-1; docker network rm knitting-g6n-front knitting-g6n-back; docker volume rm knitting-g6dst_crm-files` (the containers remove themselves when stopped)
- [ ] Live-check copies from 8 Dec (stopped; made-up data and their own throwaway keys; removal was refused by the permission system): `docker rm -v knitting-t-live-up knitting-t-live-fresh knitting-t-live-pg && docker volume rm knitting-t-live-up-db knitting-t-live-up-files knitting-t-live-fresh-db knitting-t-live-fresh-files knitting-t-live-pg 6c58cac4eb8eba026bf3f5416094851bd3e3d5af76b2b04a511262b6f12edfc1 && docker rmi knitting-t-live-img:2.70.0-before knitting-t-live-img:2.70.0 knitting-local:verify` (the long name is an empty analytics volume from the first of these copies)
- [ ] Restore re-test (made-up data): `docker rm -v knitting-t-dr3-sender && docker volume rm knitting-t-dr3-db knitting-t-dr3-files knitting-t-dr3-sender`
- [ ] Server rehearsal (stopped; made-up data and throwaway keys): `for p in knitting-t-prod knitting-t-prod-r1; do docker rm -v $(docker ps -aq --filter label=com.docker.compose.project=$p); docker volume rm $(docker volume ls -q --filter label=com.docker.compose.project=$p); docker network rm ${p}_default; done; docker rmi knitting-crm:202612080700 knitting-crm:rehearsal-u2 knitting-sender:202612080700 knitting-sender:rehearsal-u2` and delete the folder `~/.cache/knitting-rehearsal`. The images `twentycrm/twenty:v2.70.0`, `postgres:18-alpine`, `redis:8-alpine`, `caddy:2-alpine` and `node:24-alpine` (about 2.3 GB) were downloaded for this; keep them only if you want to rehearse again.
- [ ] A stopped test copy (same app keys): `docker rm -v knitting-t-t9 && docker volume rm knitting-t-t9-db knitting-t-t9-files`
- [ ] M2 test copies (made-up data, their own throwaway keys): `for n in knitting-t-m2q-m1 knitting-t-m2q-v031 knitting-t-m2q-fresh knitting-t-m2q-try; do docker rm -v "$n" && docker volume rm "$n-db" "$n-files"; done`
  - The tester also left two test databases (made-up data) in the sender's Postgres, `knitting_sender_m2q` and `knitting_sender_m2q_test`, with login roles `knitting_sender_m2q_app` and `knitting_sender_m2q_app_test`. Never remove `knitting_sender`.
- [ ] Port-fix test copy (two containers share one pair of volumes): `docker rm -v knitting-t-t17 knitting-t-t17-before && docker volume rm knitting-t-t17-db knitting-t-t17-files`
- [ ] M2 retest copy (same app keys): `docker rm -v knitting-t-r3-try && docker volume rm knitting-t-r3-try-db knitting-t-r3-try-files`
- [ ] M3 test copies (made-up data and a made-up Claude key, same app keys; two were upgraded to 0.8.0 for the final check): `for n in knitting-t-m3 knitting-t-m3-up knitting-t-m3-up072 knitting-t-m3-f072; do docker rm -v "$n" && docker volume rm "$n-db" "$n-files"; done; docker rm -v knitting-t-m3-senderdb` (the last one is the test sender's own database).
- [ ] Final check copy (made-up data, same app keys): `docker rm -v knitting-t-m4-fresh && docker volume rm knitting-t-m4-fresh-db knitting-t-m4-fresh-files`
- [ ] Older volumes with no command above, contents not checked: names starting `knitting-t-m1-`, `knitting-t-m2-`, `knitting-t-up-`, `knitting-t-up2-`. `docker volume ls` lists them; ask before removing if unsure.
- [ ] Left from before the overnight run, only needed if you start another one: plug in the charger and leave the lid open and VS Code running; free disk space, ideally to 20 GB (25 GB was free on 8 Dec); reload VS Code and start a new Claude session so new agents and tools load.
- [ ] Test copies of the 0.9.0 live check (made-up data and their own throwaway keys; removal was refused by the permission system): `docker rm -fv knitting-t-v09-up knitting-t-v09-fresh knitting-t-v09-pg && docker volume rm knitting-t-v09-up-db knitting-t-v09-up-files knitting-t-v09-fresh-db knitting-t-v09-fresh-files knitting-t-v09-pg`. A headless test Chrome may also still be running; quit it in Activity Monitor or restart the Mac (stop the CRM first).

## Good to know (no action)
- `./local/knitting.sh up` starts the CRM, the sender database and the sender (in the background, log in `local/logs/sender.log`); `./local/knitting.sh down` stops all three. All listen on 127.0.0.1 only.
- Before you shut down or restart the Mac, or run `colima stop`, run `./local/knitting.sh stop`. A plain `docker stop`, a reboot or `colima stop` can still kill the CRM database if a CRM tab is open; it has recovered each time, but `stop` avoids the risk. Your CRM container does not need to be recreated.
- Known limit: Knitting has one app role shared by discovery, address checks and AI, so the CRM itself would not stop AI code changing contacts or a draft's sender status; only a check inside Knitting does, and approving and sending still need the sender.
- Discovery is built for one user: anyone signed in to the workspace can add, import and run sources with the app's permissions, whatever their own role. **Do not invite another person before this is changed.**
- A source that blocked Knitting or asked for a login is not asked again for 24 hours; one that could not be reached, for 1 hour. To try sooner, clear "Try again after" on the discovery source.
