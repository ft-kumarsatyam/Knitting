# Running Knitting on a server

**Nothing has been deployed.** These files were rehearsed on this Mac only (see "Rehearsal" at the end). Do the licence review before going live.

## What is in `deploy/`
| File | What |
|---|---|
| `knitting-prod.sh` | every server command |
| `compose.yaml` | CRM (server, worker, Postgres 18, Redis), sender and its Postgres 17, Caddy for TLS |
| `Caddyfile` | HTTPS for two host names and who may connect |
| `crm.Dockerfile` | the official production image `twentycrm/twenty:v2.70.0` with the Knitting name and theme |
| `sender.Dockerfile` | the sender on Node 24 |
| `compose.rehearsal.yaml` | local rehearsal only |

Production differs from your Mac: `NODE_ENV=production`; logic functions switched on (`LOGIC_FUNCTION_TYPE=LOCAL`); code interpreter and telemetry off; no mailbox can be connected in the CRM. The sender and its database listen on 127.0.0.1 inside a network they share with the proxy; only ports 80 and 443 are published.

## What you need
- A Linux server with at least **4 GB RAM** (the stack used about 2.1 GB idle), 2 GB swap, 2 CPUs, 20 GB disk, Docker Engine with the compose plugin, `git`, `openssl`.
- Two DNS names pointing at it, for example `crm.your-domain` and `send.your-domain`.
- At the provider's firewall, open only 22 (from your address), 80 and 443. Docker's published ports ignore `ufw`. IPv4 only: do not add an AAAA record.

## First start
1. Copy the committed code over (no secrets travel with it). On the Mac: `git bundle create /tmp/knitting.bundle HEAD main`, then `scp` it. On the server: `git clone knitting.bundle /opt/knitting`.
2. `cd /opt/knitting && sudo ./deploy/knitting-prod.sh init` creates `/etc/knitting/` with random keys. Copy that folder into your password manager.
3. Edit `/etc/knitting/deploy.env`: `CRM_DOMAIN`, `SENDER_DOMAIN`, and `CRM_ALLOW_IPS` and `SENDER_ALLOW_IPS` set to **your own** IP address (`x.x.x.x/32`). Empty means nobody can connect.
4. `sudo ./deploy/knitting-prod.sh build && sudo ./deploy/knitting-prod.sh up`
5. **Sign up at `https://crm.your-domain` straight away.** The first visitor owns the workspace; the allow-list is what keeps others out until then. Then turn off the public invite link under Settings > Members.
6. Create an API key (Settings > Developers, role Admin), then `sudo ./deploy/knitting-prod.sh install-app` and paste it.
7. In the CRM, Settings > Apps > Knitting: set "Sender address" (`SENDER_URL`) to `https://send.your-domain`. Put your Claude key there if you use AI.
8. Sender key: on your Mac, `read -rs TWENTY_API_KEY && export TWENTY_API_KEY`, paste the Admin key, then `TWENTY_API_URL=https://crm.your-domain node knitting-app/src/roles/sender-role.ts; unset TWENTY_API_KEY`. In the CRM create a key with the role "Knitting sender".
9. In `/etc/knitting/sender.env` set `KNITTING_CRM_MODE=twenty` and add `KNITTING_CRM_API_KEY=` with that key. `sudo ./deploy/knitting-prod.sh up` again.
10. `sudo ./deploy/knitting-prod.sh set-password`, then sign in at `https://send.your-domain`.
11. Gmail, when you are ready: in `sender.env` set `GMAIL_MODE=google` and add `SENDER_FROM_ADDRESS`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` (single-quote a value containing `$`). In Google, add the redirect URI `https://send.your-domain/oauth/google/callback`. Run `up`, then Sending controls > Connect Gmail.

## Moving your records from the Mac
Do this **instead of** the empty first start. **This exact move was not rehearsed.**
1. On the Mac: `./local/knitting.sh backup`. Copy the backup folder and `~/.config/knitting/backup.key` to the server.
2. On the server after `init` and `build`: `./local/restore.sh keys <folder> /root/keys` (with `KNITTING_BACKUP_KEY=<the Mac key>`). Copy `APP_SECRET` and `ENCRYPTION_KEY` into `/etc/knitting/crm.env` and `SENDER_ENCRYPTION_KEY` into `/etc/knitting/sender.env`, replacing the new ones. Delete `/root/keys`.
3. `sudo KNITTING_BACKUP_KEY=<the Mac key> ./deploy/knitting-prod.sh restore <folder>`, then `up`. Continue at step 7 above (change the sender address, set a new sender password if the login is refused).

## Every day: backups and warnings
Root's crontab:
```
30 2 * * *  /opt/knitting/deploy/knitting-prod.sh backup >> /var/log/knitting-backup.log 2>&1
*/15 * * * * ALERT_COMMAND=/usr/local/bin/knitting-alert /opt/knitting/deploy/knitting-prod.sh check
```
- Backups go to `/var/backups/knitting/`, encrypted with `/etc/knitting/backup.key` (made on the first run: copy it off the server). The 14 newest are kept. **Copy them off the server**; nothing does that for you yet.
- `check` is silent when all is well. It complains when free disk is under 5 GB, the last backup failed or is older than 26 hours, or a container is not running or healthy. It writes to the system log and runs `$ALERT_COMMAND "<reason>"`; that command is yours to write (a push notification, for example). Without it you only learn from the log. It cannot warn you if the whole server is down: use an outside uptime check on `https://crm.your-domain/healthz`.
- Containers restart by themselves; each keeps at most 3 log files of 10 MB.
- Commands: `status`, `logs server`, `stop`, `up`.

## Upgrade
1. `sudo ./deploy/knitting-prod.sh backup` and note the folder name.
2. Bring in the new code (`git pull` from a new bundle). For a new Twenty version, change the pinned image in `deploy/crm.Dockerfile` and read its release notes first; check that the build says `rebranded N files` without an error.
3. `sudo ./deploy/knitting-prod.sh build && sudo ./deploy/knitting-prod.sh up` (database changes apply on start).
4. If the app changed: raise its version, then `install-app`.
5. Check: sign in, open a draft, open the sender, `check`.

`build` records the version in `deploy.env` and keeps the one before as `KNITTING_TAG_PREVIOUS`. Do not prune old images.

## Rollback
Database changes cannot be undone in place, so a rollback restores the pre-upgrade backup **into new volumes**. Nothing is deleted.
1. `sudo ./deploy/knitting-prod.sh stop`
2. In `/etc/knitting/deploy.env`: set `KNITTING_TAG` to the previous version and add or change `KNITTING_PROJECT=knitting-r1` (a name never used before).
3. `sudo ./deploy/knitting-prod.sh restore /var/backups/knitting/knitting-<stamp>` (compares every table and file)
4. `sudo ./deploy/knitting-prod.sh up`

Records made after the backup are not in it. **Before sending again**, compare Gmail Sent with the sender: anything sent after the backup is unknown to the restored copy, its quota count is low, and an approved draft could be sent twice. Turn sending off first. The new proxy asks for new certificates. The old volumes (`knitting-prod_*`) stay until you remove them.

The same four steps are the disaster recovery on a new server (after `init`, `build` and putting back the keys with `restore.sh keys`).

## Risks to know
- **The approval page can send email and is on the internet.** Keep `SENDER_ALLOW_IPS` narrow. It has one password, a lock after 5 failed sign-ins, and no second factor.
- **Logic functions run on the CRM server without a sandbox.** They do not inherit the server's secrets, but they run as the same user. Install only the Knitting app.
- The CRM asks twenty-icons.com for company icons. To stop it: add `ALLOW_REQUESTS_TO_TWENTY_ICONS=false` to `crm.env` (not tried).
- No mail server is configured, so a CRM password reset link appears in `logs server`, not in your inbox.
- Changing the proxy's settings recreates it only. If the `edge` container is ever recreated by hand, run `up` so the sender rejoins its network.

## Licence duties
This is not legal advice. The master plan requires a qualified review before a modified copy is used over a network.

- **Knitting's CRM image is a modified copy of Twenty 2.70.0** (name, logo, theme, wording, home page). Most of Twenty is AGPL-3.0. Section 13: everyone who uses your modified copy over a network must be offered its complete source, free of charge. That source is Twenty at tag `v2.70.0` plus `local/rebrand.mjs`, `local/brand/` and `deploy/crm.Dockerfile`. The help page links the upstream source and says to ask for the changes. **Before anyone but you gets an account, publish those three items** (a public repository is enough) and link it there. Keep the offer in step with each version you run.
- The same duty applies if you give the image to someone, and any further change to Twenty's code falls under it.
- **Commercial files:** files marked `/* @license Enterprise */` are not AGPL. Using them in production needs a Twenty subscription, and Knitting uses none of the features. The branding step now leaves the marked server files unchanged (it used to rename two billing files; your Mac's current image still has that, which the licence allows for development and testing). The official image still contains them, and the web bundles mix compiled code in a way the step cannot separate: **ask the reviewer about both**.
- **Application exception:** `knitting-app` uses only Twenty's published interfaces, so it need not be AGPL. The sender is a separate program that only calls the CRM's API.
- **Trademark** (`.github/TRADEMARK.md` upstream): the Twenty name and logo are not licensed. Run it under your own name (Knitting), do not suggest Twenty endorses it, and do not use "Twenty" in a product or domain name. Saying "built on Twenty" is allowed. Check that "Knitting" itself is free to use if you ever offer it to others.
- Caddy (Apache-2.0), PostgreSQL, Redis 8 and Node are used unmodified.

## Rehearsal (2026-12-08, this Mac, arm64, committed code `a6d8d74`, app 0.7.3)
Production stack on throwaway volumes, names `crm.knitting.test` and `send.knitting.test`, published on 127.0.0.1:8443 and 8480 only, certificates from Caddy's own authority, fake Gmail, made-up data. Your CRM was stopped for 12.5 minutes for memory and restarted healthy.

| Check | Result |
|---|---|
| First start from nothing | all services healthy in 52 s |
| TLS, redirect, name and theme | certificate verified, HTTP redirects to HTTPS, page title "Knitting", theme served |
| Production mode | `NODE_ENV=production`, user 1000, restart policy and log limits set |
| Allow-list | an address not on it got 403 on both names |
| App install; same command again | installed; the repeat run says the version is already there and exits cleanly |
| Logic functions | the trigger put two unbacked "Valid" addresses back to Unverified; the discovery route answered |
| Sender through the proxy | password set, signed in, approved, sent once to the fake Gmail; the CRM shows Sent |
| Sender tests on the image's Node 24 | 492 of 492 |
| Restart | proxy restart and a sender process exit both recovered by themselves |
| Backup, warnings | encrypted backup made; low disk and a failed backup were reported |
| Upgrade | new image version applied with `up` in 33 s |
| Rollback | pre-upgrade backup into new volumes (139 tables, 4927 rows, 107 files, sender 33 rows); previous version served; password sign-in, the old API key and the send history worked; the record added after the upgrade was gone |

**Not rehearsed:** a real server or amd64; real certificates (Let's Encrypt), DNS and ports 80 and 443; the allow-list against a real outside address; real Gmail or Claude; moving the Mac's data into the server stack; an upgrade to a different Twenty version; a server reboot; the cron lines; copying backups elsewhere; memory under real use. The rollback was run before the licence fix to the branding step; the fix was checked on its own (name applied, no marked file changed).
