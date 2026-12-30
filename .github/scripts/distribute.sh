#!/usr/bin/env bash
#   .github/scripts/distribute.sh --apk <file> --groups <groups> [--notes <file>]
#
# `--groups` is required, and a group named empty is a channel with nobody to reach: exit 0, not a
# failed step. docs/adr/0359-a-release-is-named-after-the-app-version.md
set -euo pipefail

usage="usage: distribute.sh --apk <file> --groups <groups> [--notes <file>]"

apk=""
notes=""
while [ $# -gt 0 ]; do
  case "$1" in
    --apk | --groups | --notes)
      if [ $# -lt 2 ]; then
        echo "::error::distribute.sh: $1 needs a value ($usage)" >&2
        exit 2
      fi
      printf -v "${1#--}" '%s' "$2"
      shift 2
      ;;
    *)
      echo "::error::distribute.sh: unknown argument '$1' ($usage)" >&2
      exit 2
      ;;
  esac
done

if [ -z "$apk" ]; then
  echo "::error::distribute.sh: no APK to distribute ($usage)" >&2
  exit 2
fi

# Never passed, against passed and empty: the flag's presence is the difference.
if [ -z "${groups+set}" ]; then
  echo "::error::distribute.sh: no --groups, so there is nobody to distribute to ($usage)" >&2
  exit 2
fi
if [ -z "$groups" ]; then
  echo "distribute.sh: no testers group named, so there is nothing to distribute"
  exit 0
fi

app_id=${FIREBASE_APP_ID:-}
app_note=""
if [ -z "$app_id" ] && [ -f android/app/google-services.json ]; then
  if found=$(jq -r '[.client[] | select(.client_info.android_client_info.package_name == "dev.hermesgots") | .client_info.mobilesdk_app_id][0] // empty' android/app/google-services.json 2>&1); then
    app_id=$found
  else
    app_note=": android/app/google-services.json could not be read ($found)"
  fi
fi
if [ -z "$app_id" ]; then
  echo "::error::Set the FIREBASE_APP_ID variable, or the FIREBASE_GOOGLE_SERVICES secret with a dev.hermesgots client$app_note" >&2
  exit 1
fi

# A runner keeps `RUNNER_TEMP` across the steps of a job, so the trap is what keeps the key from them.
# The name is picked and the trap set before the file exists, so no signal can land between the two.
credentials=$(mktemp -u "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/firebase-distribution.XXXXXX")
trap 'rm -f "$credentials"' EXIT INT TERM
(set -o noclobber && umask 077 && : >"$credentials")
bash "$(dirname "$0")/firebase-secret.sh" \
  FIREBASE_SERVICE_ACCOUNT "$credentials" "a service account key" .client_email
export GOOGLE_APPLICATION_CREDENTIALS="$credentials"

args=("$apk" --app "$app_id" --groups "$groups")
if [ -n "$notes" ]; then args+=(--release-notes-file "$notes"); fi

npx --yes firebase-tools@15.31.0 appdistribution:distribute "${args[@]}"
