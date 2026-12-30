---
status: accepted
---

# A Windows app is the same shell on a second OS

The Mac app is one crate around the web build (ADR 0308), and Windows is the same crate around the
same build: one `app-next`, one page, one set of stores, and a shell whose per-platform facts are the
few its operating system forces. Nothing about the app forks. What differs is packaging, the origin
the webview reports, the answer a webview wants before the page may hear a microphone, the hook and
key table that hear the dictation key, the clipboard and the synthesized paste that type the words,
the reading of memory, and what closing the window does.

## What each platform carries

`app-next/src-tauri/tauri.conf.json` holds what both platforms share: the product name, the
identifier `dev.hermesgots`, the version its own `version` key carries, which a test holds equal to `app-next/package.json`'s, the
window, the icons, the
`native` build the window loads, and the deep link's scheme. Each platform's own file is merged over
it by Tauri's RFC 7396 merge — `json_patch::merge`, where an object merges key by key and an array
replaces the whole array:

- `tauri.macos.conf.json` does not exist. The Mac's facts stay in the base file, because moving them
  would change the bundle the Mac ships for no behaviour.
- `tauri.windows.conf.json` names the NSIS target, empties `externalBin` (the Mac's Apple Speech
  sidecar has no Windows part), carries the LiteRT runtime into `lib/` beside the installed exe, and
  sets the base file's `cli/` resource to `null`, which the merge drops.

Two arrays a second platform must replace, since a merge replaces an array whole: `bundle.targets`,
or a Windows build makes no installer at all, and `bundle.externalBin`, which names the Mac's Apple
Speech sidecar that no Windows build carries.

## The origin follows from the scheme

A Tauri window on Windows loads the page at `http://tauri.localhost` — Tauri's `useHttpsScheme`
defaults to false, and a `https` scheme would refuse the plain-HTTP host a Hermes answers over.
`*.localhost` is a trustworthy hostname in Chromium, so that origin is a secure context and
`navigator.mediaDevices` exists there: the page needs no Windows branch for the mic.

The host has to be told. `plugin/link.py`'s shell origins gain `http://tauri.localhost` beside the
Mac's `tauri://localhost`. A host linked before that line keeps the list it wrote, so its owner links
it again.

## The microphone is the shell's to grant

WebView2 raises `PermissionRequested` for the microphone and saves the answer in the webview's
profile, so one accidental Deny leaves dictation dead with no way back inside the app. A native app
asks the operating system, not the webview: the crate answers `Allow` for `PermissionKind::Microphone`
on Windows and `Default` for every other kind.

## What is unsigned, and what that costs

The installer carries no signature, so Windows shows "unknown publisher" and SmartScreen may hide the
Run button behind More info. Signing is a certificate and two workflow lines this repository does not
hold. The Mac's dmg is signed with this repository's own self-signed certificate and notarized by
nobody, so a download opens with a right-click Open for the same reason: no trust behind it.

## What it does not carry

No update feed (the Mac's is ADR 0311 and needs a key pair and a signed bundle), no tray icon, and no
`cli/`: this machine as a gots CLI host is the Mac's (ADR 0345). `docs/agents/desktop.md` lists the
rest, and `docs/agents/ci.md` says how the build is gated.
