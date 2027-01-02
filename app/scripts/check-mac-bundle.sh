#!/usr/bin/env bash
# What only a packaged Mac app can show, checked on every macos.yml build: the merged Info.plist, the
# signature and the gots CLI.
set -euo pipefail

BUNDLE="$(cd "$(dirname "$0")/.." && pwd)/src-tauri/target/universal-apple-darwin/release/bundle"
APP="$BUNDLE/macos/Gots.app"
PLIST="$APP/Contents/Info.plist"

fail() {
  echo "error: $*" >&2
  exit 1
}

[ -f "$PLIST" ] || fail "no app bundle at $APP"

# App Transport Security refusing plain-HTTP hosts is a window that opens and reaches nothing. The key
# is the web view's own: `NSAllowsArbitraryLoads` is ignored from macOS 10.12 on, so asserting it would
# pass on a bundle that reaches nothing outside the LAN.
[ "$(plutil -extract CFBundleIdentifier raw "$PLIST")" = "dev.hermesgots" ] ||
  fail "the bundle is not the Gots app"
[ "$(plutil -extract NSAppTransportSecurity.NSAllowsArbitraryLoadsInWebContent raw "$PLIST")" = "true" ] ||
  fail "a host on plain HTTP would be blocked"
[ -n "$(plutil -extract NSMicrophoneUsageDescription raw "$PLIST")" ] ||
  fail "no microphone usage string: the overlay's first take would crash"

# Without the scheme a server's sign-in ends in the browser, and its Open Gots goes nowhere.
[ "$(plutil -extract CFBundleURLTypes.0.CFBundleURLSchemes.0 raw "$PLIST")" = "gots" ] ||
  fail "gots:// links don't open the app"

# macOS keeps a grant for the identifier and certificate the bundle's designated requirement names; a
# bundle signed ad hoc, or only by the linker, names a hash that every build changes.
codesign --verify --deep --strict --verbose=2 "$APP"
signature="$(codesign -dv "$APP" 2>&1)"
requirement="$(codesign -d -r- "$APP" 2>&1)"
echo "$signature"
echo "$requirement"
grep -q '^Identifier=dev.hermesgots$' <<<"$signature" || fail "the bundle is not signed as dev.hermesgots"
grep -q 'certificate leaf' <<<"$requirement" ||
  fail "the signature names no certificate, so a Mac forgets its grants on update"

# The gots CLI a Mac can be a host with (ADR 0345): staged by `pnpm desktop:cli` and copied in by
# `bundle.resources`. A bundle without it builds and runs, and only says so when "Use this Mac" is
# pressed. It must load on its own folder alone, and carry no Claude Code binary of the SDK's.
CLI="$APP/Contents/Resources/cli"
[ -f "$CLI/dist/main.js" ] || fail "no gots CLI in the bundle's Resources"
[ -f "$CLI/dist/build-info.json" ] || fail "the bundled gots CLI names no build"
if ls -d "$CLI"/node_modules/@anthropic-ai/claude-agent-sdk-* >/dev/null 2>&1; then
  fail "the bundled gots CLI carries the SDK's Claude Code binary"
fi
version="$(node "$CLI/dist/main.js" --version)"
echo "$version"
grep -q '^Gots CLI v' <<<"$version" || fail "the bundled gots CLI doesn't start"
grep -q 'Comes with the Gots Mac app' <<<"$version" || fail "the bundled gots CLI doesn't know it is the app's"

ls "$BUNDLE"/dmg/*.dmg
