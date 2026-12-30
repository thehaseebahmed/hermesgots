#!/usr/bin/env bash
#   .github/scripts/publish-latest.sh --prune <regex> <file>...
#
# Puts one platform's newest build from main on the rolling `latest` pre-release (ADR 0311), which
# every platform's latest build shares. The files go up one at a time in the order given, so a feed
# named last never points at a file that isn't there yet; then every asset matching `--prune` that
# isn't one of them is deleted — the platform's previous build — and nothing else is touched.
# Needs GH_TOKEN, and GH_REPO where there is no checkout; GITHUB_SHA is where the release is first made.
set -euo pipefail

usage="usage: publish-latest.sh --prune <regex> <file>..."

prune=""
files=()
while [ $# -gt 0 ]; do
  case "$1" in
    --prune)
      if [ $# -lt 2 ]; then
        echo "::error::publish-latest.sh: --prune needs a value ($usage)" >&2
        exit 2
      fi
      prune="$2"
      shift 2
      ;;
    *)
      files+=("$1")
      shift
      ;;
  esac
done

if [ -z "$prune" ] || [ ${#files[@]} -eq 0 ]; then
  echo "::error::publish-latest.sh: a prune pattern and at least one file are needed ($usage)" >&2
  exit 2
fi

gh release view latest > /dev/null 2>&1 || gh release create latest \
  --prerelease --latest=false --target "$GITHUB_SHA" --title "Latest build" \
  --notes "What main builds on every platform, for the Latest update channel (ADR 0311). Not a release."

keep=()
for file in "${files[@]}"; do
  gh release upload latest "$file" --clobber
  keep+=(-e "$(basename "$file")")
done

gh release view latest --json assets --jq '.assets[].name' \
  | { grep -E "$prune" || true; } | { grep -vxF "${keep[@]}" || true; } \
  | while read -r old; do gh release delete-asset latest "$old" --yes; done
