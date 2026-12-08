#!/usr/bin/env bash
# Encrypted backup of the CRM database, the CRM files, the sender database and the app keys.
# Usage: ./local/backup.sh        Guide: docs/BACKUP_AND_RESTORE.md
# Works for this Mac (defaults) and for the server (deploy/knitting-prod.sh sets the names).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)

DIR=${KNITTING_BACKUP_DIR:-$HERE/backups}
KEY=${KNITTING_BACKUP_KEY:-$HOME/.config/knitting/backup.key}
KEEP=${KNITTING_BACKUP_KEEP:-14}
CRM_DB_CONTAINER=${CRM_DB_CONTAINER:-knitting}
CRM_DB_USER=${CRM_DB_USER:-twenty}
CRM_DB_NAME=${CRM_DB_NAME:-default}
CRM_FILES_CONTAINER=${CRM_FILES_CONTAINER:-knitting}
CRM_FILES_PATH=/app/packages/twenty-server/.local-storage
SENDER_DB_CONTAINER=${SENDER_DB_CONTAINER:-knitting-sender-db}
SENDER_DB_NAME=${SENDER_DB_NAME:-knitting_sender}
SENDER_DB_PORT=${SENDER_DB_PORT:-5432}
# Settings files holding the encryption keys. Without them a restored database cannot be read.
SECRET_FILES=${KNITTING_SECRET_FILES:-"$HERE/.env:$HERE/sender-db.env:$HERE/../knitting-sender/.env.local"}

umask 077
mkdir -p "$DIR" "$(dirname "$KEY")"
stamp=$(date +%Y%m%d-%H%M%S)
work="$DIR/.partial-$stamp"
done_ok=0

on_exit() {
  [ "$done_ok" = 1 ] && return
  rm -rf "$work"
  date -u +%Y-%m-%dT%H:%M:%SZ > "$DIR/last-failure"
  echo "BACKUP FAILED. Nothing was saved from this run." >&2
}
trap on_exit EXIT

if [ ! -s "$KEY" ]; then
  openssl rand -base64 48 > "$KEY"
  echo "NEW backup key written to $KEY"
  echo "Copy it somewhere else (password manager). Without it the backups cannot be opened."
fi

encrypt() { openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000 -pass "file:$KEY" -out "$1"; }
decrypt() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$KEY" -in "$1"; }

mkdir "$work"

docker exec -e PGPASSWORD="${CRM_DB_PASSWORD:-twenty}" "$CRM_DB_CONTAINER" \
  pg_dump -h localhost -U "$CRM_DB_USER" -Fc "$CRM_DB_NAME" | encrypt "$work/crm-db.dump.enc"

docker exec "$CRM_FILES_CONTAINER" tar -C "$CRM_FILES_PATH" -czf - . | encrypt "$work/crm-files.tar.gz.enc"

# The user name is read inside the database container; no password leaves it.
docker exec "$SENDER_DB_CONTAINER" sh -c 'exec pg_dump -U "$POSTGRES_USER" -p "$0" -Fc "$1"' \
  "$SENDER_DB_PORT" "$SENDER_DB_NAME" | encrypt "$work/sender-db.dump.enc"

# Stored as 1.env, 2.env... with a list of where each came from.
secrets=$(mktemp -d "$work/secrets.XXXXXX")
n=0
IFS=':'
for f in $SECRET_FILES; do
  [ -f "$f" ] || { echo "Note: no settings file at $f, so it is not in this backup."; continue; }
  n=$((n + 1))
  cp "$f" "$secrets/$n.env"
  echo "$n.env $f" >> "$secrets/index.txt"
done
unset IFS
COPYFILE_DISABLE=1 tar -C "$secrets" -czf - . | encrypt "$work/secrets.tar.gz.enc"
rm -rf "$secrets"

# Prove each file can be decrypted and is complete before calling the backup good.
decrypt "$work/crm-db.dump.enc" | docker exec -i "$CRM_DB_CONTAINER" pg_restore -f /dev/null
decrypt "$work/sender-db.dump.enc" | docker exec -i "$SENDER_DB_CONTAINER" pg_restore -f /dev/null
decrypt "$work/crm-files.tar.gz.enc" | tar -tzf - >/dev/null
decrypt "$work/secrets.tar.gz.enc" | tar -tzf - >/dev/null

(cd "$work" && openssl dgst -sha256 -r ./*.enc > SHA256SUMS)
mv "$work" "$DIR/knitting-$stamp"
done_ok=1
date -u +%Y-%m-%dT%H:%M:%SZ > "$DIR/last-success"
rm -f "$DIR/last-failure"

# Keep the newest $KEEP sets made by this script. Older single .sql.gz files are left alone.
ls -1d "$DIR"/knitting-????????-??????/ 2>/dev/null | sort -r | tail -n +"$((KEEP + 1))" |
  while IFS= read -r old; do rm -rf "$old"; done

echo "Saved $DIR/knitting-$stamp ($(du -sh "$DIR/knitting-$stamp" | cut -f1)). Copy it off this machine."
