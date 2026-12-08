# Your tasks (only you can do these)

Agents add exact file names and setting names here as they build.

## Before the overnight run
- [ ] Plug in the charger and leave the lid open and VS Code running.
- [ ] Free disk space, ideally to 20 GB.
- [ ] Reload VS Code and start a new Claude session, so the new agents and tools load.
- [ ] Recommended: `gh auth logout`. The saved GitHub token can delete repositories, and the run does not need it.

## After the build
- [ ] Sign up at http://localhost:2020, create an API key, run `./local/knitting.sh install-app`.
- [ ] Fill in your candidate profile and mark which facts may be used in emails.
- [ ] Set up the sender and your approval-page password. In a terminal: `cd knitting-sender && npm ci && npm run db:setup && npm run set-password` (asks for a login name and a password of 12 or more characters; nothing is shown as you type). Then `npm start` and open http://127.0.0.1:3100 (use 127.0.0.1, not localhost). Forgot it later? Run `npm run set-password` again.
- [ ] Keep `knitting-sender/.env.local` safe (created by `db:setup`, mode 600, not in Git). It holds `SENDER_DB_PASSWORD` and `SENDER_ENCRYPTION_KEY`; losing the key means reconnecting Gmail.
- [ ] Create a second, limited CRM API key for the sender (after installing app 0.4.0 or later):
  1. In a terminal in the project folder: `read -rs TWENTY_API_KEY && export TWENTY_API_KEY`, paste your Admin API key, Enter (nothing is shown). Then `node knitting-app/src/roles/sender-role.ts; unset TWENTY_API_KEY`. It creates the role "Knitting sender". Run it again after any change to outreach message fields.
  2. At http://localhost:2020, Settings > Developers: create a new API key and choose the role "Knitting sender", not Admin.
  3. Put that key only in the sender's settings, setting `KNITTING_CRM_API_KEY` in `knitting-sender/.env.local`, and switch the sender from the fake CRM: `cd knitting-sender && read -rs K && printf 'KNITTING_CRM_MODE=twenty\nKNITTING_CRM_API_KEY=%s\n' "$K" >> .env.local; unset K` (paste the key, Enter; nothing is shown). Restart the sender. Optional: `KNITTING_CRM_URL` if the CRM is not at http://localhost:2020.
  - If you made the role before app 0.6.0, run step 1 again: it now also locks `deletedAt`, `position`, `createdAt` and `createdBy`.
  - If you made the role before app 0.7.3, install 0.7.3 and then run step 1 again: it locks the new draft field `removedFactIds`. Until then the sender's key can write that field. The same API key keeps working.
  - Limits of this role: it can read every field of people, contact methods and drafts, workspace member records and the CRM's AI chat thread lists; it can write the four sender fields on any draft.
- [ ] Add your Claude API key (needs app 0.7.0 or later). Without it everything else works.
  1. In the Anthropic Console, check that API credit is active in that organisation (a Claude chat or Claude Code plan is not API credit) and leave auto-reload off. If you can, create a separate workspace and key for Knitting, with a spend limit there too.
  2. At http://localhost:2020 open Settings, then Apps, then Knitting, and paste the key into "Claude API key" (`KNITTING_CLAUDE_API_KEY`). Type it there, never in chat or a file in this folder.
  3. Same page: "AI spend alert (USD per month)" starts at 70 and "AI spend stop (USD per month)" at 90. A stop of 0 turns AI off.
  - Knitting's spend figure is its own estimate from list prices, per calendar month in India. Compare it with the Console after the first few tasks; the Console is the real bill.
  - Research and drafts send Claude your approved facts and what the CRM holds about that company and person, including their name and job title, never their email address. If a safety check declines a request, Anthropic may answer it with another Claude model.
  - From app 0.7.1, every draft Claude writes says it is AI-written and lists what to check. The checks only know common phrasings and miss things (for example a skill level, an acquaintance or an unusual wording), so read every sentence against your facts and the sources.
  - From app 0.7.1, a fact you remove while drafting stays out of every redraft of that draft. To use it there again, delete the draft and make a new one.
  - No real key has been used yet. Treat the first research and the first draft as a test: open the company, then the Knitting tab, and read the result against its sources before using it.
- [ ] Create a Google OAuth client and connect Gmail (send permission only). Until you do, the sender uses a fake Gmail and says "Test mode" on every page.
  1. Google Cloud Console: a project, OAuth consent screen (Internal if your Workspace allows it), scopes `openid`, `email` and `https://www.googleapis.com/auth/gmail.send` only. Credentials > OAuth client ID > Web application, authorised redirect URI exactly `http://127.0.0.1:3100/oauth/google/callback`.
  2. In `knitting-sender/.env.local` add `GMAIL_MODE=google`, `SENDER_FROM_ADDRESS=<your mailbox>`, `GOOGLE_OAUTH_CLIENT_ID=...` and `GOOGLE_OAUTH_CLIENT_SECRET=...` (type the secret with `read -rs` as above, not in chat). Restart the sender.
  3. Sending controls > Gmail > "Connect Gmail (send only)", sign in with that mailbox. Any other account or any broader Gmail scope is refused and nothing is saved.
  - Note: changing `SENDER_FROM_ADDRESS` withdraws existing approvals at Send (the address is part of the content hash). The real adapter has only been tested against a mocked Google.
- [ ] Optional: Reacher (self-hosted) or Hunter for checking addresses. Nothing else needs them. After installing app 0.6.1 or later, at http://localhost:2020 open Settings, then the Knitting app's settings, and fill in `REACHER_URL` (as the CRM container reaches it, so not `127.0.0.1`) with `REACHER_SECRET` if your server has one, or `HUNTER_API_KEY`. Type keys there, never in chat. Each Hunter check uses your allowance; try 100 contacts before paying. Neither has been run against the real service, and a check can only be started once a screen offers it. Prospeo is not built.
- [ ] After installing app 0.6.3 or later: an address that was already Valid has an empty "Verified address" and cannot be sent to, although it still reads Valid. Nothing fills it by itself. For each one you still want to write to: check the address again, then change "Verified at" on the contact method to now (or run a checker). Knitting then fills "Verified address". Do not type into that field. Changing the address clears the whole verification.
- [ ] Also check "Discovery source" on addresses you added by hand before 0.6.3: the form chose "Public page" unless you changed it. Set "Pattern guess" where you guessed the address. From 0.6.3 an origin you do not state is saved as a guess.
- [ ] Confirm the Workspace plan and mailbox, then DNS: see `DOMAIN_AND_WORKSPACE_READINESS.md`.
- [ ] Send one test email to yourself (a draft to your own address; on the contact method fill "Verified by" and "Verified at" first, then set Verification to Valid, otherwise Knitting puts it back to Unverified; "Verified address" then fills itself), then check it in Gmail Sent. If the page ever says "Send result unknown", look in Gmail Sent before choosing "It was sent" or "It was not sent".
- [ ] Licence review, then decide about going live. Questions for the reviewer are under "Licence duties" in `DEPLOY_RUNBOOK.md`.

Never paste a key or token into the chat.

## Backups (do the first two today)
- [ ] Copy the backup key `~/.config/knitting/backup.key` into your password manager. Without it no backup can be opened.
- [ ] Copy the newest folder in `local/backups/` to another disk or computer, and repeat now and then (`./local/knitting.sh backup`). Guide: `BACKUP_AND_RESTORE.md`.
- [ ] The older `local/backups/*.sql.gz` files are **not encrypted**. Delete them once you are happy with the new folders.

## Before going live (nothing has been deployed or bought)
Steps and file names are in `DEPLOY_RUNBOOK.md`.
- [ ] A Linux server with 4 GB RAM or more, and two DNS names (`CRM_DOMAIN`, `SENDER_DOMAIN` in `/etc/knitting/deploy.env`).
- [ ] Your own IP address in `CRM_ALLOW_IPS` and `SENDER_ALLOW_IPS` in the same file.
- [ ] Somewhere off the server for backups, and a copy of `/etc/knitting/` (including `backup.key`) in your password manager.
- [ ] A way to be warned: a small script at `/usr/local/bin/knitting-alert` (`ALERT_COMMAND` in the crontab), and an outside uptime check.
- [ ] Before anyone but you gets an account: publish `local/rebrand.mjs`, `local/brand/` and `deploy/crm.Dockerfile` as the AGPL source offer and link it from the help page.

## Running it
- `./local/knitting.sh up` starts the CRM, the sender database and the sender (in the background, log in `local/logs/sender.log`); `./local/knitting.sh down` stops all three. All listen on 127.0.0.1 only.
- [ ] Optional cleanup of the restore test (removal was refused by the permission system). **`knitting-t-dr-db` and `knitting-t-dr-files` hold a full copy of your CRM data**, so remove these: `docker rm -v knitting-t-dr-sender knitting-t-dr-sender2 && docker volume rm knitting-t-dr-db knitting-t-dr-files knitting-t-dr-sender knitting-t-dr-sender2 knitting-t-dr-wrongkey-db knitting-t-dr-wrongkey-files`. A later re-test left made-up data only: `docker rm -v knitting-t-dr3-sender && docker volume rm knitting-t-dr3-db knitting-t-dr3-files knitting-t-dr3-sender`
- [ ] Optional cleanup of the server rehearsal (stopped; made-up data and throwaway keys only). Command: `for p in knitting-t-prod knitting-t-prod-r1; do docker rm -v $(docker ps -aq --filter label=com.docker.compose.project=$p); docker volume rm $(docker volume ls -q --filter label=com.docker.compose.project=$p); docker network rm ${p}_default; done; docker rmi knitting-crm:202612080700 knitting-crm:rehearsal-u2 knitting-sender:202612080700 knitting-sender:rehearsal-u2` and delete the folder `~/.cache/knitting-rehearsal`. The images `twentycrm/twenty:v2.70.0`, `postgres:18-alpine`, `redis:8-alpine`, `caddy:2-alpine` and `node:24-alpine` (about 2.3 GB) were downloaded for this; keep them only if you want to rehearse again.
- Known limit: Knitting has one app role shared by discovery, address checks and AI, so the CRM itself would not stop AI code changing contacts or a draft's sender status; only a check inside Knitting does, and approving and sending still need the sender.
- Discovery is built for one user: anyone signed in to the workspace can add, import and run sources with the app's permissions, whatever their own role. Do not invite another person before this is changed.
- A source that blocked Knitting or asked for a login is not asked again for 24 hours; one that could not be reached, for 1 hour. To try sooner, clear "Try again after" on the discovery source.
- Before you shut down or restart the Mac, or run `colima stop`, run `./local/knitting.sh stop`. A plain `docker stop`, a reboot or `colima stop` can still kill the CRM database if a CRM tab is open; it has recovered each time, but `stop` avoids the risk. Your CRM container does not need to be recreated.
- [ ] Optional cleanup of a stopped test copy (removing it was not permitted to the agent): `docker rm -v knitting-t-t9 && docker volume rm knitting-t-t9-db knitting-t-t9-files`. It holds none of your CRM data, but its Docker settings carry the same app keys as `local/.env`, so it is better removed.
- [ ] Optional cleanup of the M2 test copies (removing them was not permitted to the agent). They are stopped and hold only made-up data and their own throwaway keys: `for n in knitting-t-m2q-m1 knitting-t-m2q-v031 knitting-t-m2q-fresh knitting-t-m2q-try; do docker rm -v "$n" && docker volume rm "$n-db" "$n-files"; done`
  - The tester also left two test databases (made-up data only) in the sender's Postgres, `knitting_sender_m2q` and `knitting_sender_m2q_test`, with login roles `knitting_sender_m2q_app` and `knitting_sender_m2q_app_test`. Never remove `knitting_sender`.
- [ ] Optional cleanup of the port-fix test copy (removing it was not permitted to the agent). Two stopped containers share one pair of volumes, with made-up data and their own throwaway keys: `docker rm -v knitting-t-t17 knitting-t-t17-before && docker volume rm knitting-t-t17-db knitting-t-t17-files`
- [ ] Optional cleanup of the M2 retest copy (removing it was not permitted to the agent). Stopped, made-up data only; its Docker settings carry the same app keys as `local/.env`: `docker rm -v knitting-t-r3-try && docker volume rm knitting-t-r3-try-db knitting-t-r3-try-files`. The retest reused the other test copies and the two `knitting_sender_m2q` databases listed above.
- [ ] Optional cleanup of the M3 test copies (removing them was not permitted to the agent). Stopped, made-up data and a made-up Claude key only; their Docker settings carry the same app keys as `local/.env`: `for n in knitting-t-m3 knitting-t-m3-up knitting-t-m3-up072 knitting-t-m3-f072; do docker rm -v "$n" && docker volume rm "$n-db" "$n-files"; done; docker rm -v knitting-t-m3-senderdb` (the last one is the test sender's own database; `knitting-sender-db` is yours, keep it).

## Rebuild your CRM once (review fix, after this change is merged)
- [ ] Your running CRM was built before the CRM admin panel was locked out of mail and code settings, and it still has the code interpreter on. In the project folder:
  1. `./local/knitting.sh backup`, then `./local/knitting.sh stop`
  2. `docker tag knitting-local:2.70.0 knitting-local:2.70.0-before` (keeps the old image)
  3. `docker rm knitting` (the container only; your records stay in the volumes `knitting-db` and `knitting-files`. Never remove those.)
  4. `docker build -t knitting-local:2.70.0 local && ./local/knitting.sh start`
  5. Check: `docker logs knitting 2>&1 | grep -m1 "environment variables only"` prints a line. Sign in and open a record.
  - You may have to sign in again, and background jobs still waiting are dropped. Anything you changed on the CRM's admin configuration page stops applying. This rebuild has not been tried.
- [ ] Remove the review-fix test leftovers (removal was refused by the permission system; made-up data only). Do this before any server rehearsal, because one network uses the stack's addresses: `docker stop knitting-g6n-redis knitting-g6n-both knitting-g6n-front-only knitting-g6src-crm knitting-g6src-sender knitting-g6dst-db-1 knitting-g6dst-sender-db-1; docker network rm knitting-g6n-front knitting-g6n-back; docker volume rm knitting-g6dst_crm-files` (the containers remove themselves when stopped)

## Decisions waiting for you
- [ ] Before using the Entrackr, Inc42 or TechCrunch sources, check each publisher's reuse terms. Knitting keeps only the headline, link, date and up to 200 characters, but the terms have not been read.
- [ ] No job board, feed or careers page has been contacted yet. Treat the first run of each source as a test: compare a few results with the page itself before importing.
- [ ] The sender's Gmail sign-in asks for `openid email` besides `gmail.send`, only to check that the connected account is your sending address. It does not read mail. Say if you want it removed.
- [ ] Sidebar names: the build kept Jobs, Outreach campaigns and Drafts. Say if you want Job openings, Campaigns and Messages instead.
- [ ] Company icons: the CRM asks twenty-icons.com for each company's icon (standard Twenty behaviour, seen in the test browser), so the website domains of your companies reach that service. Say if you want this switched off before importing real companies.
