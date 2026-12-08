#!/usr/bin/env bash
# Restores a backup made by backup.sh into NEW, EMPTY volumes and checks the result.
# It never touches an existing volume or container. Guide: docs/BACKUP_AND_RESTORE.md
#   ./local/restore.sh crm    <backup folder> <new name>   volumes <name>-db and <name>-files
#   ./local/restore.sh sender <backup folder> <new name>   container and volume <name>
#   ./local/restore.sh keys   <backup folder> <new folder> the saved settings files
#   ./local/restore.sh server <backup folder> <project>    used by deploy/knitting-prod.sh restore
set -euo pipefail

KEY=${KNITTING_BACKUP_KEY:-$HOME/.config/knitting/backup.key}
CRM_IMAGE=${CRM_IMAGE:-knitting-local:2.70.0}
SENDER_DB_IMAGE=${SENDER_DB_IMAGE:-postgres:17-alpine}
FILES=/app/packages/twenty-server/.local-storage

die() { echo "RESTORE FAILED: $*" >&2; exit 1; }
[ $# -eq 3 ] || { sed -n '4,7p' "$0"; exit 1; }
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

load_sender() { # running, empty database container
  local box=$1
  admin() { docker exec -i "$box" sh -c 'exec "$0" -U "$POSTGRES_USER" "$@"' "$@"; }
  # Roles are server-wide and not part of a database dump. db:setup sets their passwords afterwards.
  admin psql -q -v ON_ERROR_STOP=1 -d postgres <<'SQL'
CREATE ROLE knitting_sender_service NOLOGIN;
CREATE ROLE knitting_sender_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT knitting_sender_service TO knitting_sender_app;
SELECT 'CREATE DATABASE knitting_sender' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'knitting_sender') \gexec
REVOKE ALL ON DATABASE knitting_sender FROM PUBLIC;
GRANT CONNECT ON DATABASE knitting_sender TO knitting_sender_app;
SQL
  decrypt "$src/sender-db.dump.enc" | admin pg_restore -d knitting_sender --exit-on-error --no-owner
  echo "$count_live" | admin psql -q -At -d knitting_sender > "$tmp/live"
  decrypt "$src/sender-db.dump.enc" | docker exec -i "$box" pg_restore -a -f - | awk "$count_dump" > "$tmp/dump"
  compare "$tmp/dump" "$tmp/live"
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
  keys)
    [ ! -e "$name" ] || die "$name already exists"
    umask 077
    mkdir -p "$name"
    decrypt "$src/secrets.tar.gz.enc" | tar -xzf - -C "$name"
    echo "Settings files are in $name. index.txt says where each one belongs. Delete the folder when done."
    ;;
  *) die "unknown part: $what" ;;
esac
