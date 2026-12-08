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

Production differs from your Mac: `NODE_ENV=production`; logic functions switched on (`LOGIC_FUNCTION_TYPE=LOCAL`); code interpreter and telemetry off; no mailbox can be connected in the CRM; CRM settings come only from these files (`IS_CONFIG_VARIABLES_IN_DB_ENABLED=false`), so the admin panel cannot change them.

**Who can reach what**
- Only ports 80 and 443 are published.
- The sender and its database listen on 127.0.0.1 inside a network they share with the proxy. Every TCP login to the sender database needs its password, also from 127.0.0.1; only its own socket (backup, restore) does not.
- The CRM database and Redis are on a second network with no way out. Only the CRM server and worker join it, so Redis has no password.
- The `install-app` tool runs on the CRM's network, never on the proxy's.
- The CRM site lets in `CRM_ALLOW_IPS` and this stack's own containers (`10.213.47.128/25`). The sender site lets in `SENDER_ALLOW_IPS` only.
- Containers run with `no-new-privileges` and no Linux capabilities, except: both databases `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETGID`, `SETUID`; Redis `CHOWN`, `SETGID`, `SETUID`; proxy `NET_BIND_SERVICE`.

## What you need
- A Linux server with at least **4 GB RAM** (the stack used about 2.1 GB idle), 2 GB swap, 2 CPUs, 20 GB disk, Docker Engine with the compose plugin, `git`, `openssl`.
- Two DNS names pointing at it, for example `crm.your-domain` and `send.your-domain`.
- At the provider's firewall, open only 22 (from your address), 80 and 443. Docker's published ports ignore `ufw`. IPv4 only: do not add an AAAA record.

## First start
1. Copy the committed code over (no secrets travel with it). On the Mac: `git bundle create /tmp/knitting.bundle HEAD main`, then `scp` it. On the server: `git clone knitting.bundle /opt/knitting`.
2. `cd /opt/knitting && sudo ./deploy/knitting-prod.sh init` creates `/etc/knitting/` with random keys. Copy that folder into your password manager.
3. Edit `/etc/knitting/deploy.env`: `CRM_DOMAIN`, `SENDER_DOMAIN`, and `CRM_ALLOW_IPS` and `SENDER_ALLOW_IPS` set to **your own** IP address (`x.x.x.x/32`). Empty means nobody can connect. If the server already uses `10.213.47.x`, also set `KNITTING_NET` (for example `10.213.48`).
4. `sudo ./deploy/knitting-prod.sh build && sudo ./deploy/knitting-prod.sh up`
5. **Sign up at `https://crm.your-domain` straight away.** The first visitor owns the workspace; the allow-list is what keeps others out until then. Then turn off the public invite link under Settings > Members.
6. Create an API key (Settings > Developers, role Admin), then `sudo ./deploy/knitting-prod.sh install-app` and paste it.
7. In the CRM, Settings > Apps > Knitting: set "Sender address" (`SENDER_URL`) to `https://send.your-domain`. Put your Claude key there if you use AI.
8. Sender key: on your Mac, `read -rs TWENTY_API_KEY && export TWENTY_API_KEY`, paste the Admin key, then `TWENTY_API_URL=https://crm.your-domain node app/src/roles/sender-role.ts; unset TWENTY_API_KEY`. In the CRM create a key with the role "Knitting sender".
9. In `/etc/knitting/sender.env` set `KNITTING_CRM_MODE=twenty` and add `KNITTING_CRM_API_KEY=` with that key. `sudo ./deploy/knitting-prod.sh up` again.
10. `sudo ./deploy/knitting-prod.sh set-password`, then sign in at `https://send.your-domain`.
11. Gmail, when you are ready: in `sender.env` set `GMAIL_MODE=google` and add `SENDER_FROM_ADDRESS`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` (single-quote a value containing `$`). In Google, add the redirect URI `https://send.your-domain/oauth/google/callback`. Run `up`, then Sending controls > Connect Gmail.

## Moving your records from the Mac
Do this **instead of** the empty first start. **This exact move was not rehearsed.**
1. On the Mac: `./local/knitting.sh backup`. Copy the backup folder and `~/.config/knitting/backup.key` to the server.
2. On the server after `init` and `build`: `./local/restore.sh keys <folder> /root/keys` (with `KNITTING_BACKUP_KEY=<the Mac key>`). Copy `APP_SECRET` and `ENCRYPTION_KEY` into `/etc/knitting/crm.env` and `SENDER_ENCRYPTION_KEY` into `/etc/knitting/sender.env`, replacing the new ones. Delete `/root/keys`.
3. `sudo KNITTING_BACKUP_KEY=<the Mac key> ./deploy/knitting-prod.sh restore <folder>`, then `up`. Continue at step 7 above (change the sender address, set a new sender password if the login is refused). The restore leaves sending off and withdraws every approval: reconcile as it prints, then turn sending on and approve again.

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

## Automatic deploys
A push to `main` runs the CI workflow (`.github/workflows/ci.yml`). Every 2 minutes the server asks GitHub for the newest `main` commit that passed, and if it is new: backs up, builds, runs `up`. Nothing connects in to the server and GitHub holds no server secrets.

**Anyone who can push to `main` can run code as root on the server.** Keep two-factor sign-in on the GitHub account.

Set up once, on the server:
```
cd /opt/knitting
sudo git remote set-url origin https://github.com/ft-kumarsatyam/Knitting.git
sudo git fetch origin && sudo git merge --ff-only origin/main
sudo ./deploy/knitting-prod.sh backup && sudo ./deploy/knitting-prod.sh build && sudo ./deploy/knitting-prod.sh up
sudo cp deploy/knitting-deploy.service deploy/knitting-deploy.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now knitting-deploy.timer
```
- Watch: `journalctl -u knitting-deploy -f`
- Pause: `sudo systemctl disable --now knitting-deploy.timer` (do this before a rollback)
- A failed commit is not retried. Push a fix, or delete `/var/lib/knitting-deploy/failed`.
- Changes under `app/` still need `install-app` by hand; the log says so.
- Old images are kept, so watch free disk space (`check` warns under 5 GB).

## Upgrade
1. `sudo ./deploy/knitting-prod.sh backup` and note the folder name.
2. Bring in the new code (`git pull` from a new bundle). For a new Twenty version, change the pinned image in `deploy/crm.Dockerfile` and read its release notes first; check that the build says `rebranded N files` without an error.
3. `sudo ./deploy/knitting-prod.sh build && sudo ./deploy/knitting-prod.sh up` (database changes apply on start).
4. If the app changed: raise its version, then `install-app`.
5. Check: sign in, open a draft, open the sender, `check`.

`build` records the version in `deploy.env` and keeps the one before as `KNITTING_TAG_PREVIOUS`. Do not prune old images.

## Rollback
Database changes cannot be undone in place, so a rollback restores the pre-upgrade backup **into new volumes**. No data is deleted.
1. While the old stack still runs: `sudo ./deploy/knitting-prod.sh since /var/backups/knitting/knitting-<stamp>`. Keep the list: the emails sent and the suppression entries added after that backup.
2. `sudo ./deploy/knitting-prod.sh compose down`. This removes the containers and networks and keeps every volume. **Never add `-v`.** A stack that is only stopped keeps its network, and the new one needs the same addresses.
3. In `/etc/knitting/deploy.env`: set `KNITTING_TAG` to the previous version and add or change `KNITTING_PROJECT=knitting-r1` (a name never used before).
4. `sudo ./deploy/knitting-prod.sh restore /var/backups/knitting/knitting-<stamp>` (compares every table and file)
5. `sudo ./deploy/knitting-prod.sh up`

Records made after the backup are not in it. The restored sender has **sending off** and no email approved, and the restore prints what it knows. **Before turning sending on:** check Gmail Sent after the backup time and reject drafts that already went out; add the suppression entries from step 1 again; count those emails against the 400 yourself, because the restored counter does not include them. The new proxy asks for new certificates. The old volumes (`knitting-prod_*`) stay until you remove them.

Steps 3 to 5 are also the disaster recovery on a new server (after `init`, `build` and putting back the keys with `restore.sh keys`). There is no step 1 then: use Gmail (Sent, and replies asking to stop) to rebuild both lists.

## Risks to know
- **The approval page can send email and is on the internet.** Keep `SENDER_ALLOW_IPS` narrow. It has one password, a lock after 5 failed sign-ins, and no second factor.
- **Treat an installed app as able to read everything the CRM server can. Install only the Knitting app.** Logic functions run as child processes of the CRM server and worker: same user, same container. Twenty 2.70.0 passes them a short list of environment variables (not the server's keys) and starts them under Node's permission model (files: only their own folders; no child processes). That is not a sandbox: network access is allowed, and so are native add-ons, which the permission model does not cover. On Linux a process of the same user can read the server's environment from `/proc`, and dropping capabilities does not stop that. So assume a hostile app can read `APP_SECRET`, `ENCRYPTION_KEY` and the database password, and from there the whole CRM database and uploaded files, including the Claude key. It can reach Redis (no password) and the internet. It cannot reach the sender's database or the sender's own port, and the sender site refuses the stack's addresses. (Read from the image's code; not tried with a hostile app.)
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

## Changed after the rehearsal (review fixes), not rehearsed
The rehearsal below ran **before** these changes: sender database login rules, the two networks and fixed addresses, both allow-lists, dropped capabilities, `IS_CONFIG_VARIABLES_IN_DB_ENABLED=false`, `install-app` on the CRM's network, and what a restore does to the sender. **Rehearse the whole stack again before going live.**

| Change | Checked how |
|---|---|
| Compose file | renders with `docker-compose config`, also with the rehearsal file; settings per service read back |
| Config flag | the 2.70.0 image's code leaves out the database settings driver when the value is exactly `false`; not started |
| Two networks | temporary Redis containers: one on both networks reached Redis, one on the front network only did not; container addresses came from `.128/25` |
| Restore of the sender | `restore.sh server` and `since` on throwaway Postgres with made-up data |
| Sender database login rules; its dropped capabilities | run on a new, empty database with the compose settings (2026-12-08, approved by the owner): over 127.0.0.1 no password and a wrong password are refused, the right one works, the socket still works. Not tried on an existing volume or inside the stack |
| Caddyfile allow-lists; `install-app` on the new network; CRM, sender and the other services with the new limits | **not run** |

To rehearse on a Mac, add `10.213.47.1/32` to both allow-lists: your own connections arrive from the stack's gateway, which is no longer trusted by itself.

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
