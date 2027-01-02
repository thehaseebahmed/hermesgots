#!/usr/bin/env bash
# Whether a diff touched any path matching one of the patterns on standard input, one per line.
#
#   usage: path-filter.sh <base> [<head>] < patterns
#
# Prints `true` or `false`. Every pattern is an extended regular expression matched against the
# whole path; a blank line is ignored. When the base cannot be worked out at all the answer is
# `true`, the same as `changed-areas.sh`: a gate that silently never runs is worse than one that
# runs for nothing.
set -euo pipefail

base=${1:-}
head=${2:-HEAD}

if [ -z "$base" ] || ! git rev-parse --verify --quiet "$base^{commit}" > /dev/null 2>&1; then
  echo true
  exit 0
fi

changed=$(git diff --name-only "$base" "$head" 2> /dev/null) || {
  echo true
  exit 0
}
[ -n "$changed" ] || {
  echo false
  exit 0
}

patterns=$(cat)
while IFS= read -r file; do
  [ -n "$file" ] || continue
  while IFS= read -r pattern; do
    [ -n "$pattern" ] || continue
    if grep -Eq -- "$pattern" <<< "$file"; then
      echo true
      exit 0
    fi
  done <<< "$patterns"
done <<< "$changed"

echo false
