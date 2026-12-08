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
