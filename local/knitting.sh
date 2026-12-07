#!/bin/sh
# Runs Knitting on this Mac. Usage: ./knitting.sh start|stop|status|logs|install-app|backup
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
IMAGE=knitting-local:2.70.0
NAME=${KNITTING_NAME:-knitting}
URL=http://localhost:2020
[ -d "${TMPDIR:-/tmp}" ] || export TMPDIR=/tmp

wait_healthy() {
  tries=0
  until curl -sf -m 5 "$URL/healthz" >/dev/null 2>&1; do
    tries=$((tries + 1))
    [ "$tries" -lt 120 ] || { echo "Server did not become healthy. See: $0 logs"; exit 1; }
    sleep 5
  done
}

secret() { openssl rand -hex 32; }

case "${1:-}" in
  start)
    docker info >/dev/null 2>&1 || colima start
    docker image inspect "$IMAGE" >/dev/null 2>&1 || docker build -t "$IMAGE" "$HERE"
    if [ ! -f "$HERE/.env" ]; then
      (umask 077; printf 'APP_SECRET=%s\nENCRYPTION_KEY=%s\n' "$(secret)" "$(secret)" > "$HERE/.env")
    fi
    if docker container inspect "$NAME" >/dev/null 2>&1; then
      docker start "$NAME" >/dev/null
    else
      docker run -d --name "$NAME" --restart unless-stopped -p 127.0.0.1:2020:2020 \
        --env-file "$HERE/.env" -e NODE_PORT=2020 -e SERVER_URL="$URL" \
        -v "$NAME-db:/data/postgres" -v "$NAME-files:/app/packages/twenty-server/.local-storage" \
        "$IMAGE" >/dev/null
    fi
    echo "Starting. The first start takes a few minutes."
    wait_healthy
    echo "Knitting is running at $URL"
    ;;
  stop) docker stop "$NAME" >/dev/null && echo "Stopped. Your data is kept." ;;
  status) docker ps -a --filter "name=^$NAME\$" --format '{{.Names}}: {{.Status}}' ;;
  logs) docker logs --tail 100 -f "$NAME" ;;
  install-app)
    if [ -z "${KNITTING_API_KEY:-}" ]; then
      printf 'Paste your API key (Settings > Developers), then Enter. It is not shown or saved: '
      stty -echo; read -r KNITTING_API_KEY; stty echo; echo
    fi
    wait_healthy
    export TWENTY_API_KEY="$KNITTING_API_KEY" TWENTY_API_URL="$URL"
    inside() { docker exec -w /tmp/knitting-app -e TWENTY_API_KEY -e TWENTY_API_URL "$NAME" "$@"; }
    docker exec "$NAME" rm -rf /tmp/knitting-app
    docker exec "$NAME" mkdir -p /tmp/knitting-app
    COPYFILE_DISABLE=1 tar -C "$HERE/../knitting-app" --exclude node_modules --exclude .yarn -cf - . |
      docker exec -i "$NAME" tar -C /tmp/knitting-app -xf -
    inside yarn install --immutable
    # Packaging with the worker running can exhaust a 4 GB VM; installing needs it back.
    docker exec "$NAME" /command/s6-svc -d /run/service/twenty-worker
    trap 'docker exec "$NAME" /command/s6-svc -u /run/service/twenty-worker' EXIT
    inside ./node_modules/.bin/twenty app publish --private
    docker exec "$NAME" /command/s6-svc -u /run/service/twenty-worker
    # A brand-new workspace is still building its database for a while.
    tries=0
    until inside ./node_modules/.bin/twenty app install; do
      tries=$((tries + 1))
      [ "$tries" -lt 20 ] || { echo "Install still failing. Wait a few minutes and run this again."; exit 1; }
      echo "Retrying in 30 seconds..."
      sleep 30
    done
    docker exec "$NAME" rm -rf /tmp/knitting-app /root/.yarn/berry
    # Job-search sidebar: drop the sales-CRM entries and hide third-party app listings.
    docker exec -i -e TWENTY_API_KEY -e TWENTY_API_URL "$NAME" node --input-type=module < "$HERE/tidy-workspace.mjs"
    docker exec -e PGPASSWORD=twenty "$NAME" psql -q -h localhost -U twenty -d default \
      -c 'update core."applicationRegistration" set "isListed" = false where "sourceType" in ($q$npm$q$, $q$bundled$q$)'
    ;;
  backup)
    mkdir -p "$HERE/backups"
    file="$HERE/backups/knitting-$(date +%Y%m%d-%H%M%S).sql.gz"
    (umask 077; docker exec -e PGPASSWORD=twenty "$NAME" pg_dump -h localhost -U twenty default | gzip > "$file")
    gzip -t "$file" && echo "Saved $file (keep local/.env with it: it holds the encryption key)"
    ;;
  *) sed -n '2p' "$0"; exit 1 ;;
esac
