# Backup and restore

## Back up (on this Mac)
```
./local/knitting.sh backup
```
The CRM and the sender database (`knitting-sender-db`) must be running. It takes a few seconds and the CRM stays up.

Each run makes a folder `local/backups/knitting-YYYYMMDD-HHMMSS/` (about 39 MB today), all AES-256 encrypted:

| File | What |
|---|---|
| `crm-db.dump.enc` | CRM database |
| `crm-files.tar.gz.enc` | uploaded files and installed app code |
| `sender-db.dump.enc` | approvals, quota, suppression list, audit log, Gmail token |
| `secrets.tar.gz.enc` | `local/.env`, `local/sender-db.env`, `knitting-sender/.env.local` (the encryption keys) |
| `SHA256SUMS` | detects a damaged or incomplete file |

**Two things only you can do**
1. The key is `~/.config/knitting/backup.key` (created on the first run). Copy it into your password manager. Without it no backup can be opened.
2. The backups sit on the same Mac as the data. Copy the folders somewhere else now and then.

Limits: the checksums catch damage, not deliberate tampering. The database and files are copied one after the other, not at one instant. The 14 newest folders are kept (`KNITTING_BACKUP_KEEP`). Older `*.sql.gz` files from the earlier backup command are not encrypted; delete them once you are happy with the new ones.

## Restore
`restore.sh` only ever writes into **new, empty** volumes, and compares every table's row count and every file with the backup. So never delete anything first: restore beside the old data, check it, then switch.

### CRM
```
./local/knitting.sh stop
./local/restore.sh crm local/backups/knitting-<stamp> knitting-r1
KNITTING_NAME=knitting-r1 ./local/knitting.sh start
```
Sign in at http://localhost:2020 and check your records. From then on put `KNITTING_NAME=knitting-r1` in front of `knitting.sh` commands (or `export` it), and back up with `CRM_DB_CONTAINER=knitting-r1 CRM_FILES_CONTAINER=knitting-r1`. The old container restarts by itself after a reboot, so stop it for good with `docker update --restart no knitting`.

To only try a backup, add `KNITTING_PORT=2199` to the start command; stop it again with the same two variables.

`local/.env` must hold the same keys as when the backup was made. If it is lost: `./local/restore.sh keys <folder> /tmp/keys`, then copy each file back to the place named in `index.txt`, and delete `/tmp/keys`.

### Sender
A restored sender comes back with **sending off** and **every approval withdrawn** (approved emails wait for approval again), because the copy cannot know what happened after it was made. The restore then prints the backup time, how many emails it records as sent and its suppression count.

Stop the sender (Ctrl+C), then:
```
./local/restore.sh since local/backups/knitting-<stamp> knitting-sender-db   # sends and opt-outs the backup lacks; keep the list
docker stop knitting-sender-db
SENDER_DB_ENV_FILE="$PWD/local/sender-db.env" SENDER_DB_PUBLISH=127.0.0.1:55440 \
  ./local/restore.sh sender local/backups/knitting-<stamp> knitting-sender-db-r1
cd knitting-sender && npm run db:setup && npm start
```
`db:setup` sets the sender's database password again from `knitting-sender/.env.local`. Keep that file: without `SENDER_ENCRYPTION_KEY` you must reconnect Gmail. Back up afterwards with `SENDER_DB_CONTAINER=knitting-sender-db-r1`.

**Before you turn sending on again**
1. Look in Gmail Sent for anything sent after the backup time. The restored copy does not know about it: reject those drafts, and count them against the 400 yourself (the restored counter is low).
2. Add again every opt-out, complaint and bounce since the backup time. `since` lists them while the old database still runs; without it, look for them in your mail.

## What was tested (2026-12-08)
| Test | Result |
|---|---|
| Back up your CRM and sender database | passed; every file decrypted and read back before the folder was kept |
| CRM into empty volumes | 125 tables, 3153 rows and 167 files identical |
| Boot the restored CRM | health check 200, page title "Knitting", 1 workspace and 1 user, no decryption or migration errors in the log. CRM stopped for 75 seconds, then healthy |
| Sender database (yours, which holds no messages yet) into an empty volume | 12 tables, 20 rows identical |
| Sender backup of made-up test data (`knitting_sender_m2q`) into an empty volume | 240 rows identical; quota counter, message states and 9 triggers the same; the service login still cannot delete audit events |
| Damaged file; wrong key; container or volume name already in use | refused, nothing created |
| Final version of the script, both modes, on the server rehearsal's backup (made-up data) | 4929 and 35 rows, 107 files identical |

Later, after the restore was changed to leave the sender safe (made-up data, throwaway Postgres containers, real `backup.sh` and `restore.sh`): the `server` form restored and compared every table (29 sender rows); sending went from on to off; 2 approved emails went back to waiting with no active approval, one of which had been sent after the backup; sent and unknown emails were unchanged; `since` listed the 1 later send and the 1 later suppression entry. The `crm` and `sender` forms were not run again (`sender` uses the same loading steps).

Not tested: signing in to the restored copy of your CRM (no password was used; signing in after a restore is covered by the server rehearsal in `DEPLOY_RUNBOOK.md`), the sender restore with `SENDER_DB_ENV_FILE` against your real settings file, restoring onto another computer.
