#!/usr/bin/env bash
# Knitting on a server. Guide: docs/DEPLOY_RUNBOOK.md
# usage: knitting-prod.sh init|build|up|stop|status|logs|set-password|install-app|backup|since|restore|check
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(dirname "$HERE")
export KNITTING_SECRETS_DIR=${KNITTING_SECRETS_DIR:-/etc/knitting}
export COPYFILE_DISABLE=1 # macOS tar: no extended attribute files
SECRETS=$KNITTING_SECRETS_DIR
BACKUP_DIR=${KNITTING_BACKUP_DIR:-/var/backups/knitting}

die() { echo "$*" >&2; exit 1; }
setting() { sed -n "s/^$1=//p" "$SECRETS/deploy.env" | tail -1; }
if docker compose version >/dev/null 2>&1; then compose=(docker compose); else compose=(docker-compose); fi

dc() {
  [ -f "$SECRETS/deploy.env" ] || die "No $SECRETS/deploy.env. Run: $0 init"
  "${compose[@]}" --env-file "$SECRETS/deploy.env" -f "$HERE/compose.yaml" ${KNITTING_COMPOSE_EXTRA:+-f "$KNITTING_COMPOSE_EXTRA"} "$@"
}
project() {
  local name=${KNITTING_PROJECT:-$(setting KNITTING_PROJECT)}
  echo "${name:-knitting-prod}"
}

# The committed files only, so nothing half-edited or secret reaches an image or the CRM.
snapshot() {
  local dir
  dir=$(mktemp -d)
  if git -C "$REPO" rev-parse -q --verify HEAD >/dev/null 2>&1; then
    git -C "$REPO" archive "${KNITTING_REF:-HEAD}" "$@" | tar -xf - -C "$dir"
  else
    (cd "$REPO" && tar --exclude node_modules --exclude .yarn --exclude sender/data --exclude '*.env' \
      --exclude '.env*' --exclude local/backups -cf - "$@") | tar -xf - -C "$dir"
  fi
  echo "$dir"
}

case "${1:-}" in
  init)
    umask 077
    mkdir -p "$SECRETS"
    secret() { openssl rand -hex 32; }
    # Existing files are never overwritten: losing a key loses the data it protects.
    if [ ! -f "$SECRETS/crm-db.env" ]; then
      db=$(secret)
      printf 'POSTGRES_PASSWORD=%s\n' "$db" > "$SECRETS/crm-db.env"
      printf 'APP_SECRET=%s\nENCRYPTION_KEY=%s\nPG_DATABASE_URL=postgres://twenty:%s@db:5432/default\n' \
        "$(secret)" "$(secret)" "$db" > "$SECRETS/crm.env"
    fi
    [ -f "$SECRETS/sender-db.env" ] ||
      printf 'POSTGRES_USER=knitting_admin\nPOSTGRES_PASSWORD=%s\n' "$(secret)" > "$SECRETS/sender-db.env"
    [ -f "$SECRETS/sender.env" ] ||
      printf 'SENDER_DB_PASSWORD=%s\nSENDER_ENCRYPTION_KEY=%s\nKNITTING_CRM_MODE=fake\nGMAIL_MODE=fake\n' \
        "$(secret)" "$(openssl rand -base64 32)" > "$SECRETS/sender.env"
    [ -f "$SECRETS/deploy.env" ] || cat > "$SECRETS/deploy.env" <<'EOF'
# Your two host names (DNS A records pointing at the server).
CRM_DOMAIN=crm.example.com
SENDER_DOMAIN=send.example.com
# Who may connect, as IPv4 ranges separated by spaces. Empty means nobody from outside.
CRM_ALLOW_IPS=
SENDER_ALLOW_IPS=
# Only if 10.213.47.x is already used on the server: three other numbers for the stack's network.
# KNITTING_NET=10.213.48
EOF
    echo "Settings are in $SECRETS. Edit deploy.env, then: $0 build && $0 up"
    ;;
  build)
    [ -f "$SECRETS/deploy.env" ] || die "Run: $0 init"
    tag=${KNITTING_TAG:-$(git -C "$REPO" rev-parse --short "${KNITTING_REF:-HEAD}" 2>/dev/null || date +%Y%m%d%H%M)}
    src=$(snapshot local deploy sender)
    docker build -f "$src/deploy/crm.Dockerfile" -t "knitting-crm:$tag" "$src/local"
    docker build -f "$src/deploy/sender.Dockerfile" -t "knitting-sender:$tag" "$src/sender"
    rm -rf "$src"
    old=$(setting KNITTING_TAG)
    { grep -v '^KNITTING_TAG' "$SECRETS/deploy.env"
      echo "KNITTING_TAG=$tag"
      if [ -n "$old" ] && [ "$old" != "$tag" ]; then echo "KNITTING_TAG_PREVIOUS=$old"; fi
    } > "$SECRETS/deploy.env.new"
    mv "$SECRETS/deploy.env.new" "$SECRETS/deploy.env"
    echo "Built version $tag. Start it with: $0 up"
    ;;
  up)
    dc up -d edge proxy db redis sender-db
    dc run --rm -T sender-tool node scripts/db-setup.ts </dev/null # applies new sender migrations
    dc up -d
    echo "Waiting for the CRM (a first start takes several minutes)..."
    tries=0
    until dc exec -T server curl -sf -m 5 http://localhost:3000/healthz >/dev/null 2>&1; do
      tries=$((tries + 1))
      [ "$tries" -lt 120 ] || die "The CRM did not become healthy. See: $0 logs server"
      sleep 5
    done
    dc ps
    ;;
  stop) dc stop ;;
  status) dc ps -a ;;
  logs) shift; dc logs --tail 100 -f "$@" ;;
  compose) shift; dc "$@" ;;
  set-password) dc run --rm sender-tool node scripts/set-password.ts ;;
  install-app)
    if [ -z "${KNITTING_API_KEY:-}" ]; then
      printf 'Paste your API key (Settings > Developers), then Enter. It is not shown or saved: '
      stty -echo; read -r KNITTING_API_KEY; stty echo; echo
    fi
    export TWENTY_API_KEY="$KNITTING_API_KEY" TWENTY_API_URL=http://server:3000
    [ -n "$(dc ps -q server)" ] || die "Knitting is not running."
    # The production CRM image has no npm, which packaging needs. So the app tool runs in a
    # short-lived Node container (the sender's base image) on the CRM's network. Never on the
    # proxy's own network: the sender and its database listen on 127.0.0.1 there.
    node_image=$(sed -n 's/^FROM //p' "$HERE/sender.Dockerfile")
    tool="$(project)-app-tool"
    docker run -d --rm --name "$tool" --network "$(project)_front" --security-opt no-new-privileges \
      "$node_image" sleep 3600 >/dev/null
    trap 'docker stop -t 1 "$tool" >/dev/null; dc start worker >/dev/null 2>&1' EXIT # --rm removes it
    ca=()
    case "$(setting CADDY_GLOBAL)" in
      *local_certs*) # rehearsal only: trust the proxy's own certificate authority
        dc exec -T proxy cat /data/caddy/pki/authorities/local/root.crt </dev/null |
          docker exec -i "$tool" sh -c 'cat > /tmp/ca.crt'
        ca=(-e NODE_EXTRA_CA_CERTS=/tmp/ca.crt) ;;
    esac
    inside() { docker exec -w /tmp/knitting-app -e TWENTY_API_KEY -e TWENTY_API_URL ${ca[@]+"${ca[@]}"} "$tool" "$@"; }
    src=$(snapshot app)
    # The Approvals page frames an address fixed at build time: put this server's in the copy.
    sender_url="https://$(setting SENDER_DOMAIN)$(setting PORT_SUFFIX)"
    url_file="$src/app/src/components/sender-url.ts"
    sed "s|^export const SENDER_EMBED_URL = .*|export const SENDER_EMBED_URL = '$sender_url/embed';|" "$url_file" > "$url_file.new"
    mv "$url_file.new" "$url_file"
    grep -qF "'$sender_url/embed'" "$url_file" || die "Could not set the sender address in the app."
    docker exec "$tool" mkdir -p /tmp/knitting-app
    COPYFILE_DISABLE=1 tar -C "$src/app" -cf - . | docker exec -i "$tool" tar -C /tmp/knitting-app -xf -
    rm -rf "$src"
    docker exec -i "$tool" sh -c 'cat > /tmp/app-publish.sh' < "$REPO/local/app-publish.sh"
    docker exec "$tool" corepack enable
    inside yarn install --immutable
    dc stop worker # packaging needs the memory
    inside sh /tmp/app-publish.sh publish
    dc start worker
    inside sh /tmp/app-publish.sh install
    docker exec -i -e TWENTY_API_KEY -e TWENTY_API_URL ${ca[@]+"${ca[@]}"} "$tool" node --input-type=module < "$REPO/local/tidy-workspace.mjs"
    dc exec -T db psql -q -U twenty -d default \
      -c 'update core."applicationRegistration" set "isListed" = false where "sourceType" in ($q$npm$q$, $q$bundled$q$)' </dev/null
    ;;
  backup)
    CRM_DB_CONTAINER=$(dc ps -q db) CRM_FILES_CONTAINER=$(dc ps -q server) SENDER_DB_CONTAINER=$(dc ps -q sender-db) \
      SENDER_DB_PORT=55440 KNITTING_BACKUP_DIR="$BACKUP_DIR" KNITTING_BACKUP_KEY="${KNITTING_BACKUP_KEY:-$SECRETS/backup.key}" \
      KNITTING_SECRET_FILES="$SECRETS/crm.env:$SECRETS/crm-db.env:$SECRETS/sender.env:$SECRETS/sender-db.env:$SECRETS/deploy.env" \
      "$REPO/local/backup.sh"
    ;;
  since)
    # Run on the stack you are about to leave: what a restore of that backup would not know.
    folder=${2:?usage: knitting-prod.sh since <backup folder>}
    KNITTING_BACKUP_KEY="${KNITTING_BACKUP_KEY:-$SECRETS/backup.key}" \
      "$REPO/local/restore.sh" since "$folder" "$(dc ps -q sender-db)"
    ;;
  restore)
    # Into a stack that has never started: use a new KNITTING_PROJECT. Existing data is never touched.
    folder=${2:?usage: knitting-prod.sh restore <backup folder>}
    ! docker volume inspect "$(project)_crm-db" >/dev/null 2>&1 ||
      die "Project $(project) already has data. Choose a new one: KNITTING_PROJECT=knitting-r1 $0 restore $folder"
    dc up -d db sender-db
    for s in db sender-db; do
      tries=0
      until dc exec -T "$s" sh -c 'pg_isready -q -h 127.0.0.1' </dev/null; do
        tries=$((tries + 1)); [ "$tries" -lt 60 ] || die "$s did not start"; sleep 2
      done
    done
    dc create server >/dev/null # creates the empty files volume
    KNITTING_BACKUP_KEY="${KNITTING_BACKUP_KEY:-$SECRETS/backup.key}" CRM_IMAGE="knitting-crm:$(setting KNITTING_TAG)" \
      "$REPO/local/restore.sh" server "$folder" "$(project)"
    echo "Now run: KNITTING_PROJECT=$(project) $0 up"
    ;;
  check)
    # For cron. Silent when all is well; otherwise says why, and runs $ALERT_COMMAND "<why>".
    problems=""
    add() { problems="$problems$1. "; }
    min=${KNITTING_MIN_FREE_GB:-5}
    for dir in "${KNITTING_DISK_PATH:-/var/lib/docker}" "$BACKUP_DIR"; do
      [ -d "$dir" ] || dir=/
      free=$(df -Pk "$dir" | awk 'NR==2 { print int($4 / 1048576) }')
      [ "$free" -ge "$min" ] || add "Only ${free} GB free on $dir"
    done
    [ ! -f "$BACKUP_DIR/last-failure" ] || add "The last backup failed"
    if [ -z "$(find "$BACKUP_DIR/last-success" -mmin -1560 2>/dev/null)" ]; then add "No good backup in the last 26 hours"; fi
    for s in edge proxy db redis server worker sender-db sender; do
      id=$(dc ps -q "$s" 2>/dev/null || true)
      state=$([ -n "$id" ] && docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$id" || echo missing)
      case "$state" in "running " | "running healthy" | "running starting") ;; *) add "$s is $state" ;; esac
    done
    if [ -z "$problems" ]; then exit 0; fi
    echo "KNITTING: $problems" >&2
    command -v logger >/dev/null && logger -t knitting "$problems" || true
    [ -z "${ALERT_COMMAND:-}" ] || $ALERT_COMMAND "$problems" || true
    exit 1
    ;;
  *) sed -n '2,3p' "$0"; exit 1 ;;
esac
