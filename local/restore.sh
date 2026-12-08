#!/usr/bin/env bash
# Restores a backup made by backup.sh into NEW, EMPTY volumes and checks the result.
# It never touches an existing volume or container. Guide: docs/BACKUP_AND_RESTORE.md
#   ./local/restore.sh crm    <backup folder> <new name>   volumes <name>-db and <name>-files
#   ./local/restore.sh sender <backup folder> <new name>   container and volume <name>
#   ./local/restore.sh keys   <backup folder> <new folder> the saved settings files
#   ./local/restore.sh server <backup folder> <project>    used by deploy/knitting-prod.sh restore
#   ./local/restore.sh since  <backup folder> <sender database container>  what the backup lacks
# A restored sender has sending off and nothing approved, and prints what to reconcile.
set -euo pipefail

KEY=${KNITTING_BACKUP_KEY:-$HOME/.config/knitting/backup.key}
CRM_IMAGE=${CRM_IMAGE:-knitting-local:2.70.0}
SENDER_DB_IMAGE=${SENDER_DB_IMAGE:-postgres:17-alpine}
FILES=/app/packages/twenty-server/.local-storage

die() { echo "RESTORE FAILED: $*" >&2; exit 1; }
[ $# -eq 3 ] || { sed -n '4,9p' "$0"; exit 1; }
what=$1 src=${2%/} name=$3
[ -s "$KEY" ] || die "no backup key at $KEY (set KNITTING_BACKUP_KEY)"
[ -f "$src/SHA256SUMS" ] || die "$src is not a backup folder"
(cd "$src" && openssl dgst -sha256 -r ./*.enc | diff - SHA256SUMS >/dev/null) ||
  die "a file in $src is missing or was changed"
decrypt() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$KEY" -in "$1"; }
# Try the key on the smallest file before anything is created.
decrypt "$src/secrets.tar.gz.enc" 2>/dev/null | tar -tzf - >/dev/null 2>&1 || die "this key does not open this backup"

absent_volume() { ! docker volume inspect "$1" >/dev/null 2>&1 || die "volume $1 already exists"; }
absent_container() { ! docker container inspect "$1" >/dev/null 2>&1 || die "container $1 already exists"; }

# Rows per table as written in the backup itself, from the plain-SQL form of the dump.
count_dump='/^COPY .* FROM stdin;$/ { table=$2; rows=0; copying=1; next }
  copying && $0 == "\\." { print table "|" rows; copying=0; next }
  copying { rows++ }'
# Rows per table in the restored database.
count_live="select format('select %L, count(*) from %I.%I', format('%I.%I', schemaname, tablename), schemaname, tablename)
  from pg_tables where schemaname not in ('pg_catalog', 'information_schema') order by 1 \\gexec"

compare() { # expected-file actual-file
  [ -s "$1" ] || die "the backup lists no tables"
  # Tables without a COPY block in the dump must be empty after the restore.
  awk -F'|' 'NR==FNR { want[$1]=$2; next }
    { got[$1]=1; if ($2 != (($1 in want) ? want[$1] : 0)) { print "  differs: " $1 " backup=" want[$1] " restored=" $2; bad=1 }
      total+=$2; tables++ }
    END { for (t in want) if (!(t in got)) { print "  missing table: " t; bad=1 }
      printf "  %d tables, %d rows compared\n", tables, total; exit bad }' "$1" "$2" || die "row counts differ"
}

restore_files() { # volume
  echo "Files into the empty volume $1..."
  decrypt "$src/crm-files.tar.gz.enc" | docker run --rm -i --network none --user root --entrypoint sh -v "$1:$FILES" "$CRM_IMAGE" -c '
    set -e
    [ -z "$(find "$0" -type f)" ] || { echo "  the volume is not empty"; exit 1; }
    cat > /tmp/files.tar.gz
    tar -xzf /tmp/files.tar.gz -C "$0"
    chown 1000:1000 "$0"
    mkdir /tmp/check && tar -xzf /tmp/files.tar.gz -C /tmp/check
    diff -r /tmp/check "$0"
    echo "  $(find "$0" -type f | wc -l | tr -d " ") files compared"' "$FILES" || die "files differ"
}

# Runs a database tool as the administrator inside the container named in $box.
admin() { docker exec -i "$box" sh -c 'exec "$0" -U "$POSTGRES_USER" "$@"' "$@"; }
query() { admin psql -q -At -v ON_ERROR_STOP=1 -d knitting_sender "$@"; }

# When the sender database in this backup was copied, for example 2026-12-08 10:00:00 UTC.
backup_time() {
  local at
  at=$(decrypt "$src/sender-db.dump.enc" | docker exec -i "$box" pg_restore -l | sed -n 's/^; *Archive created at //p')
  [ -n "$at" ] || die "cannot read when the backup was made"
  echo "$at"
}

# A restored copy is older than what really happened: it may not know that an approved email
# already went out, or that someone has since opted out. So nothing in it can send until the
# owner has reconciled it: sending is turned off and every approval is withdrawn.
make_sender_safe() {
  query <<'SQL' || die "could not make the restored sender safe. DO NOT START THE SENDER on this copy."
BEGIN;
SET LOCAL search_path = sender, pg_catalog;
SELECT set_config('knitting.actor', 'system', true) \g /dev/null
UPDATE settings SET sending_enabled = false, sending_changed_at = now(), updated_at = now() WHERE id = 1;
INSERT INTO audit_event (actor, action, details)
  VALUES ('system', 'settings.sending_enabled', '{"enabled": false, "reason": "restored_from_backup"}');
WITH withdrawn AS (UPDATE message SET status = 'pending_approval' WHERE status = 'approved' RETURNING id)
INSERT INTO audit_event (actor, action, message_id, details)
  SELECT 'system', 'approval.voided_by_restore', id, '{"reason": "restored_from_backup"}' FROM withdrawn;
COMMIT;
SQL
}

reconcile() { # backup time
  echo
  echo "SENDING IS OFF in the restored copy and no email is approved."
  query -v at="$1" <<'SQL'
SET search_path = sender, pg_catalog;
SELECT 'Backup made: ' || :'at';
SELECT 'Emails it records as sent: ' || count(*)
       || coalesce(' (last ' || to_char(max(sent_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC)', '')
  FROM message WHERE status IN ('sent', 'replied', 'bounced');
SELECT 'This month it counts ' || coalesce(sum(accepted + reserved), 0) || ' of 400'
  FROM monthly_quota WHERE month_key = to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM');
SELECT 'Result unknown or interrupted: ' || count(*) FROM message WHERE status IN ('sending', 'unknown');
SELECT 'Waiting for approval: ' || count(*) FROM message WHERE status = 'pending_approval';
SELECT 'Suppression entries it has: ' || count(*)
       || coalesce(' (newest ' || to_char(max(created_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC)', '')
  FROM suppression;
SQL
  cat <<EOF
Reconcile before you turn sending on:
1. In Gmail Sent, look at everything after the backup time. This copy does not know those
   emails: reject their drafts, and count them against the 400 yourself.
2. Add again every opt-out, complaint and bounce received after the backup time.
If the database you are replacing still runs, this lists both:
   ./local/restore.sh since $src <its container>
EOF
}

load_sender() { # running, empty database container
  box=$1
  local taken
  # Roles are server-wide and not part of a database dump. db:setup sets their passwords afterwards.
  admin psql -q -v ON_ERROR_STOP=1 -d postgres <<'SQL'
CREATE ROLE knitting_sender_service NOLOGIN;
CREATE ROLE knitting_sender_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT knitting_sender_service TO knitting_sender_app;
SELECT 'CREATE DATABASE knitting_sender' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'knitting_sender') \gexec
REVOKE ALL ON DATABASE knitting_sender FROM PUBLIC;
GRANT CONNECT ON DATABASE knitting_sender TO knitting_sender_app;
SQL
  # All or nothing, so a failed load cannot leave a half copy that is able to send.
  decrypt "$src/sender-db.dump.enc" | admin pg_restore -d knitting_sender --single-transaction --no-owner
  echo "$count_live" | admin psql -q -At -d knitting_sender > "$tmp/live"
  # Counted first, changed second: the comparison is with the backup as it was.
  make_sender_safe
  decrypt "$src/sender-db.dump.enc" | docker exec -i "$box" pg_restore -a -f - | awk "$count_dump" > "$tmp/dump"
  compare "$tmp/dump" "$tmp/live"
  taken=$(backup_time)
  reconcile "$taken"
}

tmp=$(mktemp -d "${TMPDIR:-/tmp}/knitting-restore.XXXXXX" 2>/dev/null || mktemp -d /tmp/knitting-restore.XXXXXX)
trap 'rm -rf "$tmp"' EXIT

case "$what" in
  crm)
    absent_container "$name"
    absent_volume "$name-db"
    absent_volume "$name-files"
    docker volume create "$name-db" >/dev/null
    docker volume create "$name-files" >/dev/null

    echo "Database into the empty volume $name-db..."
    # A one-off container: new cluster, load, count, stop. Same layout as the all-in-one image.
    decrypt "$src/crm-db.dump.enc" | docker run --rm -i --network none --entrypoint sh -v "$name-db:/data/postgres" "$CRM_IMAGE" -c '
      set -e
      chown postgres:postgres /data/postgres
      su-exec postgres initdb -D /data/postgres --auth=trust --encoding=UTF8 >/dev/null
      printf "host all all 127.0.0.1/32 trust\nhost all all ::1/128 trust\n" >> /data/postgres/pg_hba.conf
      su-exec postgres pg_ctl -D /data/postgres -o "-c listen_addresses= -c unix_socket_directories=/tmp" -l /tmp/pg.log -w start >/dev/null
      psql -q -v ON_ERROR_STOP=1 -h /tmp -U postgres -c "CREATE ROLE twenty WITH LOGIN PASSWORD \$p\$twenty\$p\$ SUPERUSER"
      createdb -h /tmp -U postgres -O twenty default
      pg_restore -h /tmp -U postgres -d default --exit-on-error
      echo "$0" | psql -q -At -h /tmp -U postgres -d default
      su-exec postgres pg_ctl -D /data/postgres -m fast -w stop >/dev/null' "$count_live" > "$tmp/live"
    decrypt "$src/crm-db.dump.enc" | docker run --rm -i --network none --entrypoint pg_restore "$CRM_IMAGE" -a -f - |
      awk "$count_dump" > "$tmp/dump"
    compare "$tmp/dump" "$tmp/live"

    restore_files "$name-files"
    echo "Restored. Volumes $name-db and $name-files are ready."
    ;;
  sender)
    absent_container "$name"
    absent_volume "$name"
    # Optional: SENDER_DB_ENV_FILE (POSTGRES_USER, POSTGRES_PASSWORD) and SENDER_DB_PUBLISH (127.0.0.1:55440).
    env=(-e POSTGRES_USER=knitting_admin -e "POSTGRES_PASSWORD=$(openssl rand -hex 24)")
    if [ -n "${SENDER_DB_ENV_FILE:-}" ]; then env=(--env-file "$SENDER_DB_ENV_FILE"); fi
    publish=()
    if [ -n "${SENDER_DB_PUBLISH:-}" ]; then publish=(-p "$SENDER_DB_PUBLISH:5432"); fi
    docker run -d --name "$name" --memory 256m "${env[@]}" ${publish[@]+"${publish[@]}"} \
      -v "$name:/var/lib/postgresql/data" "$SENDER_DB_IMAGE" >/dev/null
    tries=0
    # The image first runs a temporary server without TCP; wait for the real one.
    until docker exec "$name" pg_isready -q -h 127.0.0.1; do
      tries=$((tries + 1)); [ "$tries" -lt 60 ] || die "the new database did not start"; sleep 1
    done
    echo "Sender database into the empty volume $name..."
    load_sender "$name"
    echo "Restored into container $name. Next: npm run db:setup (sets the login password again)."
    ;;
  server)
    db="$name-db-1"
    empty=$(docker exec "$db" psql -U twenty -d default -Atc "select count(*) from pg_namespace where nspname = 'core'")
    [ "$empty" = 0 ] || die "the CRM database in $db is not empty"
    echo "CRM database into $db..."
    decrypt "$src/crm-db.dump.enc" | docker exec -i "$db" pg_restore -U twenty -d default --exit-on-error
    echo "$count_live" | docker exec -i "$db" psql -q -At -U twenty -d default > "$tmp/live"
    decrypt "$src/crm-db.dump.enc" | docker exec -i "$db" pg_restore -a -f - | awk "$count_dump" > "$tmp/dump"
    compare "$tmp/dump" "$tmp/live"
    restore_files "${name}_crm-files"
    echo "Sender database into $name-sender-db-1..."
    load_sender "$name-sender-db-1"
    ;;
  since)
    box=$name # only read: nothing in it is changed
    taken=$(backup_time)
    echo "In $box since the backup of $taken:"
    query -v at="$taken" <<'SQL'
SET default_transaction_read_only = on;
SET search_path = sender, pg_catalog;
SELECT 'Emails sent or possibly sent: ' || count(*)
  FROM send_reservation WHERE state <> 'released' AND coalesce(closed_at, created_at) > :'at'::timestamptz;
SELECT '  ' || to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC  ' || m.to_address || '  ' || m.status
  FROM send_reservation r JOIN message m ON m.id = r.message_id
 WHERE r.state <> 'released' AND coalesce(r.closed_at, r.created_at) > :'at'::timestamptz ORDER BY r.created_at;
SELECT 'Suppression entries added: ' || count(*) FROM suppression WHERE created_at > :'at'::timestamptz;
SELECT '  ' || email || '  ' || reason FROM suppression WHERE created_at > :'at'::timestamptz ORDER BY created_at;
SQL
    ;;
  keys)
    [ ! -e "$name" ] || die "$name already exists"
    umask 077
    mkdir -p "$name"
    decrypt "$src/secrets.tar.gz.enc" | tar -xzf - -C "$name"
    echo "Settings files are in $name. index.txt says where each one belongs. Delete the folder when done."
    ;;
  *) die "unknown part: $what" ;;
esac
