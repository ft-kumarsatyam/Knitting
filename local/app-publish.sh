#!/bin/sh
# Runs inside the CRM container, in the copied app folder: app-publish.sh publish|install
# Used by knitting.sh (this Mac) and deploy/knitting-prod.sh (server).
set -u
version=$(node -p 'require("./package.json").version')

case "${1:-}" in
  publish)
    if out=$(./node_modules/.bin/twenty app publish --private 2>&1); then
      printf '%s\n' "$out"
      exit 0
    fi
    printf '%s\n' "$out"
    # A repeat run for the same version (T25) is not an error: install what is there.
    case "$(printf '%s' "$out" | tr '\n' ' ' | tr -s ' ')" in
      *"must be higher than"*)
        echo
        echo "Version $version (or a newer one) is already published on this CRM, so nothing was uploaded."
        echo "If you changed the app, raise \"version\" in knitting-app/package.json and run this again."
        echo "Continuing: installing what is already published."
        exit 0
        ;;
    esac
    exit 1
    ;;
  install)
    # A brand-new workspace is still building its database for a while.
    tries=0
    while :; do
      if out=$(./node_modules/.bin/twenty app install 2>&1); then
        printf '%s\n' "$out"
        exit 0
      fi
      printf '%s\n' "$out"
      case "$(printf '%s' "$out" | tr '\n' ' ' | tr -s ' ')" in
        *"already installed"*)
          echo "Version $version is already installed. Nothing to do."
          exit 0
          ;;
      esac
      tries=$((tries + 1))
      [ "$tries" -lt 20 ] || { echo "Install still failing. Wait a few minutes and run this again."; exit 1; }
      echo "Retrying in 30 seconds..."
      sleep 30
    done
    ;;
  *) echo "usage: app-publish.sh publish|install"; exit 1 ;;
esac
