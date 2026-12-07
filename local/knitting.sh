#!/bin/sh
# Runs Knitting on this Mac. Usage: ./knitting.sh start|stop|status|logs|install-app|backup
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
IMAGE=knitting-local:2.70.0
NAME=${KNITTING_NAME:-knitting}
PORT=${KNITTING_PORT:-2020} # with KNITTING_NAME, runs a throwaway copy beside the real one
URL=http://localhost:$PORT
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
# Controls one service inside the container (the image uses s6).
svc() { docker exec "$NAME" /command/s6-svc "$@"; }
running() { [ "$(docker inspect -f '{{.State.Running}}' "$NAME" 2>/dev/null)" = true ]; }

case "${1:-}" in
  start)
    docker info >/dev/null 2>&1 || colima start
    docker image inspect "$IMAGE" >/dev/null 2>&1 || docker build -t "$IMAGE" "$HERE"
    if [ ! -f "$HERE/.env" ]; then
      (umask 077; printf 'APP_SECRET=%s\nENCRYPTION_KEY=%s\n' "$(secret)" "$(secret)" > "$HERE/.env")
    fi
    if running; then
      # An interrupted stop leaves the container up with services off. During a normal boot
      # a service not yet started reads "down" without "normally up", so it is left alone.
      if docker exec "$NAME" /command/s6-svstat /run/service/postgres | grep -q '^down.*normally up'; then
        for s in postgres twenty-server twenty-worker; do svc -u "/run/service/$s"; done
      fi
    elif docker container inspect "$NAME" >/dev/null 2>&1; then
      docker start "$NAME" >/dev/null
    else
      # Same port inside and out: upload addresses use SERVER_URL, also from inside the container.
      docker run -d --name "$NAME" --restart unless-stopped -p "127.0.0.1:$PORT:$PORT" \
        --env-file "$HERE/.env" -e NODE_PORT="$PORT" -e SERVER_URL="$URL" \
        -v "$NAME-db:/data/postgres" -v "$NAME-files:/app/packages/twenty-server/.local-storage" \
        "$IMAGE" >/dev/null
    fi
    echo "Starting. The first start takes a few minutes."
    wait_healthy
    echo "Knitting is running at $URL"
    ;;
  stop)
    running || { echo "Knitting is not running."; exit 0; }
    echo "Stopping..."
    # A plain "docker stop" kills the database: the server waits up to 60s for open browser
    # tabs, and everything behind it is killed first. So stop the app, then the database.
    for s in twenty-worker twenty-server; do
      svc -wD -T 10000 -d "/run/service/$s" 2>/dev/null ||
        svc -wD -T 10000 -d -K "/run/service/$s" || true
    done
    # -i sends SIGINT: Postgres drops remaining connections and shuts down cleanly.
    svc -wD -T 60000 -d -i /run/service/postgres || true
    state=$(docker exec "$NAME" pg_controldata /data/postgres | sed -n 's/^Database cluster state: *//p') || state=
    docker stop -t 30 "$NAME" >/dev/null
    if [ "$state" != "shut down" ]; then
      echo "Stopped, but the database did not shut down cleanly (state: ${state:-unknown})."
      echo "It recovers at the next start. See: $0 logs"
      exit 1
    fi
    echo "Stopped. The database shut down cleanly and your data is kept."
    ;;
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
