#!/usr/bin/env bash
# Write a Firebase secret — the JSON, or that JSON's base64, with the CRLF a Windows paste carries —
# into <out>, or stop with a message naming the variable and what arrived.
#
#   .github/scripts/firebase-secret.sh <variable> <out> <what it holds> [jq filter]
#
# The filter says what the JSON has to be — `.` for any object, `.client_email` for a service account.
set -euo pipefail

usage="usage: firebase-secret.sh <variable> <out> <what it holds> [jq filter]"
name=${1:?$usage}
out=${2:?$usage}
what=${3:?$usage}
filter=${4:-.}

value=$(printf '%s' "${!name:-}" | tr -d '\r')
if [ -z "$value" ]; then
  echo "::error::${name} is unset: set the secret to ${what}, or its base64" >&2
  exit 1
fi

printf '%s' "$value" > "$out"
if ! jq -e "$filter" "$out" > /dev/null 2>&1; then
  # A base64 secret arrives wrapped: spaces and newlines are the wrapping, not part of the value. A
  # decode that fails leaves the file for the check below to report.
  printf '%s' "$value" | tr -d ' \n' | base64 --decode > "$out" 2> /dev/null || true
fi
if ! jq -e "$filter" "$out" > /dev/null 2>&1; then
  bytes=$(printf '%s' "$value" | wc -c | tr -d ' ')
  first=$(printf '%s' "$value" | head -c1 | od -An -tx1 | tr -d ' ')
  echo "::error::${name} is not ${what} ($bytes bytes, first byte $first)" >&2
  rm -f "$out"
  exit 1
fi
