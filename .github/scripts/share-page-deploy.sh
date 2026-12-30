#!/usr/bin/env bash
# The share page's deploy, in one place for both kinds: production publishes the page the app's
# gates built, a merge stages a copy built for the app's candidate. Both hold the CLI pin, and both
# refuse to run without the share site rather than report a deploy that never happened — a candidate
# whose page was never staged is a candidate whose links open nowhere.
#
#   usage: share-page-deploy.sh production|candidate <dir>     (in a Deploy run, from the repository root)
#
# The CLI runs in `<dir>`, outside the checkout, so it doesn't pick up the app site's netlify.toml.
# What the run made is `deploy-summary.sh`, called after this.
set -euo pipefail

usage="usage: share-page-deploy.sh production|candidate <dir>"
kind=${1:-}
dir=${2:-}

case "$kind" in
  production | candidate) ;;
  *)
    echo "::error::share-page-deploy.sh: the first argument is production or candidate, not '${kind}' ($usage)" >&2
    exit 2
    ;;
esac
if [ -z "$dir" ] || [ ! -d "$dir" ]; then
  echo "::error::share-page-deploy.sh: there is no built page at '${dir}' ($usage)" >&2
  exit 2
fi
if [ -z "${NETLIFY_SITE_ID:-}" ]; then
  echo "::error::The NETLIFY_SHARE_SITE_ID secret is not set, so there is no share site to deploy to." >&2
  exit 1
fi

args=(--dir=. --no-build)
if [ "$kind" = production ]; then
  # The one call that publishes the page, and the second the team's credits are spent on in a run.
  args+=(--prod --message "${GITHUB_SHA} share page")
else
  args+=(--alias candidate --message "${GITHUB_SHA} share page candidate")
fi

cd "$dir"
npx --yes netlify-cli@27.12.0 deploy "${args[@]}"
