#!/usr/bin/env bash
# A plan is scratch, never a file the repository carries: it lives in `.scratch/`, or the host's plans
# folder, and one found in the tree is deleted rather than moved (docs/agents/hermes-api.md). This is
# that rule in one place, so the two readers can't disagree — Tests' `What changed` job runs it on
# every pull request, push and deploy's call, and `.githooks/pre-commit` runs it before a commit.
#
#   usage: check-no-plans.sh                    (from anywhere in the repository)
set -euo pipefail

root=$(git rev-parse --show-toplevel 2> /dev/null || pwd)

if [ -e "$root/docs/plans" ]; then
  echo "docs/plans exists. A plan is scratch: keep it in .scratch/, and delete one found in the tree rather than moving it (docs/agents/hermes-api.md)." >&2
  exit 1
fi
