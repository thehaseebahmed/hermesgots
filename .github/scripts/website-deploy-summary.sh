#!/usr/bin/env bash
# What a Deploy Website run made: the run's summary, and — for a preview — the comment carrying the
# URL on the pull request, updated in place on every push so one PR holds one comment.
#
#   usage: website-deploy-summary.sh candidate|preview    (from the repository root, in a Deploy
#                                                         Website run)
#
# The site comes from the Netlify API rather than a URL variable, because the site's primary URL is a
# custom domain: no alias URL can be built from one, and the admin URL is only in the API. A site the
# API won't answer for costs the links — and a preview, its comment — never the step: the deploy has
# already succeeded by then.
set -euo pipefail

kind=${1:-}
case "$kind" in
  production) ;;
  preview) [ -n "${PR_NUMBER:-}" ] || { echo "usage: website-deploy-summary.sh preview (a preview needs PR_NUMBER)" >&2; exit 2; } ;;
  *) echo "usage: website-deploy-summary.sh production|preview" >&2; exit 2 ;;
esac

# getSite's answer carries the site's name (what a preview URL is built from), its live URL and its
# admin URL (what the deploys page is). Anything unexpected there leaves the links out rather than
# printing a guess.
site=$(npx --yes netlify-cli@27.12.0 api getSite \
  --data "{\"site_id\":\"${NETLIFY_SITE_ID:?}\"}" 2>/dev/null || true)
read -r name url admin < <(printf '%s' "$site" | python3 -c '
import json, sys
try:
    site = json.load(sys.stdin)
except Exception:
    site = {}
print(site.get("name", ""), site.get("ssl_url") or site.get("url", ""), site.get("admin_url", ""))
')

alias_url=""
if [ -n "$name" ] && [ "$kind" = preview ]; then
  alias_url="https://deploy-preview-${PR_NUMBER}--${name}.netlify.app"
fi

{
  if [ "$kind" = production ]; then
    echo "### Published the website"
    echo
    echo "A production deploy: the site's live URL serves this build now. This is the one call"
    echo "Netlify's credits are spent on — 15, the same call Netlify's own Git build of a merge made."
    echo
    echo "From \`${GITHUB_REF_NAME:-?}\` at \`${GITHUB_SHA:0:7}\`."
  else
    echo "### Deployed a preview of the website"
    echo
    echo "An unpublished Netlify alias deploy, aliased \`deploy-preview-${PR_NUMBER}\`: no credits,"
    echo "and the live site did not move."
    echo
    echo "From PR #${PR_NUMBER} at \`${HEAD_SHA:0:7}\`."
  fi
  echo
  if [ -n "$admin" ]; then
    echo "- Deploys: ${admin%/}/deploys"
  fi
  if [ "$kind" = production ]; then
    if [ -n "$url" ]; then
      echo "- Live at ${url}"
    else
      echo "- The site's own URL could not be read from the Netlify API, so this run doesn't link it."
    fi
  elif [ -n "$alias_url" ]; then
    echo "- Look at it: ${alias_url}"
  else
    echo "- The site's own URLs could not be read from the Netlify API, so this run doesn't link them."
  fi
  if [ "$kind" = preview ]; then
    echo
    echo "The URL is commented on the PR, and every push to it updates that comment in place."
  fi
} >> "${GITHUB_STEP_SUMMARY:?}"

# The preview comment. A failure here costs the comment, never the run: the deploy already happened,
# and the summary above still says where it is. A site without a name has no URL to comment.
if [ "$kind" != preview ] || [ -z "$name" ] || [ -z "${GH_TOKEN:-}" ]; then
  exit 0
fi

body="<!-- website-deploy-preview -->"
body+="
"
body+="Preview for this PR, from \`${HEAD_SHA:0:7}\`: ${alias_url}"

existing=$(gh api --paginate --slurp "repos/${GITHUB_REPOSITORY:?}/issues/${PR_NUMBER}/comments" 2>/dev/null | python3 -c '
import json, sys
marked = ""
try:
    pages = json.load(sys.stdin)
except Exception:
    pages = None
comments = []
if isinstance(pages, list):
    for page in pages:
        if isinstance(page, list) and all(isinstance(c, dict) for c in page):
            comments += page
        elif isinstance(page, dict):
            comments.append(page)
for comment in comments:
    if "<!-- website-deploy-preview -->" in (comment.get("body") or ""):
        marked = comment.get("id", "")
        break
print(marked)
') || existing=""

if [ -n "$existing" ]; then
  gh api -X PATCH "repos/${GITHUB_REPOSITORY}/issues/comments/${existing}" -f body="$body" >/dev/null || {
    echo "The preview comment could not be updated (see the run log); the deploy above is live."
  } >> "${GITHUB_STEP_SUMMARY}"
else
  gh api -X POST "repos/${GITHUB_REPOSITORY}/issues/${PR_NUMBER}/comments" -f body="$body" >/dev/null || {
    echo "The preview comment could not be posted (see the run log); the deploy above is live."
  } >> "${GITHUB_STEP_SUMMARY}"
fi
