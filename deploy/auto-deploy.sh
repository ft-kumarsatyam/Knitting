#!/usr/bin/env bash
# Runs on the server, as root, from a systemd timer. Deploys the newest main commit whose CI
# run succeeded. Nothing connects in to the server. Guide: docs/DEPLOY_RUNBOOK.md
set -euo pipefail

# Everything is inside main() so that updating this file while it runs is safe.
main() {
  local repo slug state sha current
  repo=$(cd "$(dirname "$0")/.." && pwd)
  slug=${KNITTING_REPO_SLUG:-ft-kumarsatyam/Knitting}
  state=${KNITTING_DEPLOY_STATE:-/var/lib/knitting-deploy}
  mkdir -p "$state"
  exec 9>"$state/lock"
  flock -n 9 || exit 0

  sha=$(curl -fsS -m 20 -H 'Accept: application/vnd.github+json' \
    "https://api.github.com/repos/$slug/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=1" |
    python3 -c 'import json,sys; r=json.load(sys.stdin)["workflow_runs"]; print(r[0]["head_sha"] if r else "")')
  [[ $sha =~ ^[0-9a-f]{40}$ ]] || exit 0

  current=$(cat "$state/deployed" 2>/dev/null || git -C "$repo" rev-parse HEAD)
  [ "$sha" != "$current" ] || exit 0
  # A commit that failed is not retried: push a fix, or delete $state/failed.
  [ "$sha" != "$(cat "$state/failed" 2>/dev/null)" ] || exit 0

  git -C "$repo" fetch -q origin main
  # Only move forward. A rewritten or older main is left for a person to look at.
  git -C "$repo" merge-base --is-ancestor "$current" "$sha" ||
    { echo "$sha is not ahead of $current; not deploying" >&2; exit 1; }

  echo "Deploying $sha (running: $current)"
  echo "$sha" > "$state/failed" # cleared on success
  git -C "$repo" merge -q --ff-only "$sha"

  if git -C "$repo" diff --quiet "$current" "$sha" -- deploy local sender; then
    echo "No server files changed; nothing to rebuild"
  else
    "$repo/deploy/knitting-prod.sh" backup
    "$repo/deploy/knitting-prod.sh" build
    "$repo/deploy/knitting-prod.sh" up
  fi

  if ! git -C "$repo" diff --quiet "$current" "$sha" -- app; then
    echo "NOTE: app/ changed. Run: sudo $repo/deploy/knitting-prod.sh install-app" |
      tee "$state/app-install-needed"
  fi

  echo "$sha" > "$state/deployed"
  rm -f "$state/failed"
  echo "Deployed $sha"
}

main "$@"
exit
