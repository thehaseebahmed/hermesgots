#!/usr/bin/env bash
# Which areas of the repository a diff touched, one per line, for the workflows that gate on them.
#
#   usage: changed-areas.sh <base> [<head>]
#
# The vocabulary is fixed — `app`, `app-next`, `plugin`, `website`, `native-next`, `image`,
# `ci` — and the answer comes from the paths alone, so each workflow maps it onto its own jobs (the
# deprecated app's gates take `app`, the app's gates take `app-next`, the APK build takes
# `native-next`, the development image's verification takes `image`, a workflow or one of the scripts
# the workflows call takes `ci`).
# Every area is printed when the diff cannot be worked out: a gate that silently never runs is
# worse than one that runs for nothing.
set -euo pipefail

base=${1:-}
head=${2:-HEAD}

changed=""
if [ -n "$base" ] && git rev-parse --verify --quiet "$base^{commit}" > /dev/null 2>&1; then
  changed=$(git diff --name-only "$base" "$head" 2> /dev/null) || changed=""
fi

if [ -z "$changed" ]; then
  printf 'app\napp-next\nplugin\nwebsite\nnative-next\nimage\nci\n'
  exit 0
fi

app=false next=false plugin=false website=false nativenext=false image=false ci=false
while IFS= read -r file; do
  case "$file" in
    plugin/plugin.yaml) plugin=true ci=true ;;
    app/*) app=true ;;
    # The app's own Android project: its web gates don't run Gradle, so the APK build checks it
    # (`android.yml`).
    app-next/android/* | app-next/capacitor.config.ts) next=true nativenext=true ;;
    # The files the release gate reads: a change to one can move its verdict, so run the CI's tests.
    app-next/src/lib/version-compare.ts | app-next/src/lib/plugin-version.ts | app-next/package.json) next=true ci=true ;;
    # The rest of the app: its own gates build and test it.
    app-next/*) next=true ;;
    plugin/*) plugin=true ;;
    # The wiki's pages are built into the website, whose build is what checks their links.
    website/* | docs/wiki/*) website=true ;;
    # The app site's own build and deploy configuration: it changes how the app is published.
    netlify.toml) next=true ;;
    # The files the development image is built from: its own recipe, not the packages baked into it
    # (a lockfile change rebuilds the image but does not change what runs inside it).
    Dockerfile | .dockerignore) image=true ;;
    # The hook a commit runs first: the CI's own area, so a change to it runs the CI's checks rather
    # than no job at all.
    .githooks/*) ci=true ;;
    # The CI itself — a workflow or one of the scripts they share: run everything, so the change is
    # exercised by the pull request that makes it.
    .github/*) app=true next=true plugin=true website=true nativenext=true image=true ci=true ;;
  esac
done <<< "$changed"

if [ "$app" = true ]; then echo app; fi
if [ "$next" = true ]; then echo app-next; fi
if [ "$plugin" = true ]; then echo plugin; fi
if [ "$website" = true ]; then echo website; fi
if [ "$nativenext" = true ]; then echo native-next; fi
if [ "$image" = true ]; then echo image; fi
if [ "$ci" = true ]; then echo ci; fi
