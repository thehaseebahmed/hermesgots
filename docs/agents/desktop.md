# The desktop apps

A Tauri 2 window around `app`'s web build, on macOS and on Windows. The decisions and what they
do not carry are [ADR 0308](../adr/0308-a-mac-app-is-a-tauri-shell-around-the-web-build.md) for the Mac
and [ADR 0347](../adr/0347-a-windows-app-is-the-same-shell-on-a-second-os.md) for Windows; this file is
how each is built, and what to check when the window opens and reaches nothing.

## Building it

```bash
cd app
rustup target add aarch64-apple-darwin x86_64-apple-darwin   # a universal bundle needs both
pnpm desktop:litert   # LiteRT's dylibs into src-tauri/lib/
pnpm desktop:speech   # Apple Speech's Swift helper into src-tauri/binaries/
pnpm desktop:cli      # the gots CLI the bundle carries, into src-tauri/cli/ (desktop:dev and desktop:build run all three first)
pnpm desktop:dev      # vite on :5173 in a window, reloading as the page does
pnpm desktop:build    # Gots.app and Gots.dmg for this Mac's architecture
pnpm exec tauri build --target universal-apple-darwin        # both, which is what CI ships (after the two above)
```

It wants Xcode's command-line tools and a Rust toolchain (Tauri's own prerequisites page has the
rest). The bundle lands in `app/src-tauri/target/release/bundle/` — or
`app/src-tauri/target/universal-apple-darwin/release/bundle/` for the universal build — under `macos/`
and `dmg/`.

No Linux gate builds it, since Tauri does not cross-compile for macOS:
`.github/workflows/macos.yml` builds the universal bundle on `macos-latest` (`docs/agents/ci.md`).
It runs on a push to `main` that touches the
app, on a pull request only where it changes the Mac app's own code (`docs/agents/ci.md` lists the paths), and by
hand on any branch, and keeps the dmg as `gots-macos-dmg`, which is what anyone downloads.

## Building it on Windows

```powershell
cd app
pnpm desktop:litert   # LiteRT's runtime, libLiteRt.dll, into src-tauri/lib/
pnpm desktop:build    # Gots_<version>_x64-setup.exe
```

`desktop:dev` and `desktop:build` run `desktop:litert`, `desktop:speech` and `desktop:cli` first; on
Windows the last two say what they are and return: Apple Speech is macOS 26's own model, and the CLI is
the Mac's own host (ADR 0345). The bundle is `src-tauri/target/release/bundle/nsis/`, and the config it is built from is
`src-tauri/tauri.windows.conf.json`, merged over `tauri.conf.json`: the NSIS target, no sidecar, the
runtime at `lib/`, and no `cli/`. It wants Rust with the MSVC toolchain, and the WebView2 runtime that
Windows 10 and 11 carry.

`.github/workflows/windows.yml` is the build: a pull request that touches the app packages the
installer, and a merge to `main` packages it again and keeps it as `gots-windows-installer`. The
installer is unsigned, so a download shows "unknown publisher" and SmartScreen may hide the Run button
behind More info. A release attaches it beside the Mac's files, and the release's notes carry a
Windows row naming it (ADR 0347).

## The one tie to the page

`app/src/lib/desktop.ts`. A Tauri webview draws no window of its own, so a `window.open` and an
`<a target="_blank">` both go nowhere:

- `openLink` (`app/src/lib/open-link.ts`) asks `isDesktop()` and hands the address to the shell's opener
  plugin, which opens it in the browser.
- The opener plugin already opens a plain click on a drawn `target="_blank"` http, https, mailto or
  tel link (its default `open_js_links_on_click`, a bubble listener on `window`). `handleDesktop()`,
  called once at boot from `app/src/main.tsx`, adds a capture-phase listener that takes the same
  press first and stops it, for two cases the plugin's does not cover: a link with a handler of its
  own (a code row's, which opens the same address through `openLink`) would otherwise open twice, and
  a Cmd-click, which the plugin skips, would otherwise go nowhere.
- A press with no target — a `Link`, a route the page pushes — stays the page's. Do not send one
  through the shell.

`gots://` links come the other way. `tauri.conf.json` registers the scheme, and `onDesktopLink` hands
each address to `onAppLink` (`app/src/lib/native.ts`), the one listener the Android app uses too. A
server's sign-in comes back through one (ADR 0324), and so does a Hermes sign-in (ADR 0365). macOS
reads the scheme from the installed bundle, so `desktop:dev` never receives one; it hands a link to
the app already running. Windows starts a second process for a link, so `tauri-plugin-single-instance`,
registered first and on Windows alone, hands it to the open window and brings that forward. The NSIS
installer registers the scheme from `tauri.conf.json`.

`isNative()` stays false in the shell, so every Capacitor path keeps its browser fallback; a change
that needs a *Mac* native call is a new line in `desktop.ts` and a command in `app/src-tauri/src/lib.rs`.

## Hold to dictate

[ADR 0310](../adr/0310-the-mac-app-dictates-with-a-held-key-and-the-phones-models.md) is the decision;
`app/docs/specs/dictation.md` is what it draws. The parts:

- **Dictation on the Mac and on Android is one feature, kept in sync** (ADR 0341). A change to either
  side's models, Smart engines, prompts, rules, settings or defaults lands on both in the same pull
  request, or the pull request says why one side can't have it. What differs is only what the platform
  forces: the held key and overlay for the Bubble, Apple Speech, Metal. The crate's tests read
  `LocalSttModels.kt`, `SmartTurn.kt`, the prompt files and `pass_cases.txt`, so a change to those on
  one side alone fails.
- `app/src-tauri/dictation/` is the engine, a crate of its own: the model catalogue and download
  store, the LiteRT calls (loaded at run time: `libLiteRt.dylib` out of the Mac's Frameworks,
  `libLiteRt.dll` out of a Windows bundle's `lib/`), the TDT decoder and tokenizer, Smart cleanup
  through llama.cpp (feature `smart`; `metal` on Apple Silicon, the CPU on Windows), SmartPass, and the
  hold state machine. Its tests run anywhere:
  `cargo test --manifest-path app/src-tauri/dictation/Cargo.toml --no-default-features`.
  `tests/litert_pipeline.rs` runs the real runtime over stand-in graphs that
  `scripts/make-stand-in-models.py` writes; it needs `GOTS_LITERT_DIR` (a folder holding the Linux
  `libLiteRt.so` from the same release) and `GOTS_STAND_IN_MODELS`, and skips without them.
- `app/src-tauri/src/mac.rs` is the macOS side: the event tap (active, so it can keep the shortcut from the app in front, when Accessibility is allowed; listen-only where only Input Monitoring is), the clipboard, the
  focused-element check and ⌘V, the permission prompts and the overlay window's level.
  `app/src-tauri/src/dictation.rs` is the commands the page calls and the overlay window.
- `app/src-tauri/src/win.rs` is the Windows side of those same names, compiled as `crate::mac` on
  that system so `dictation.rs` keeps one set of call sites: a low-level keyboard hook
  (`WH_KEYBOARD_LL`) on a thread of its own, whose callback only answers whether the app in front may
  see the key and leaves the hold to a clock thread, so a take starts when time has passed rather
  than in the hook's way; the Win32 clipboard and a synthesized Ctrl+V; the program in front named
  with no icon; and both permissions reported as allowed, because Windows asks nothing of a desktop
  app for a low-level hook or a synthesized key (ADR 0347). `dictation/src/keys.rs`
  holds the Windows virtual-key code of each key the page can record, beside the Mac's codes in
  `hold.rs`. The overlay takes no click, so the app in front keeps the caret, and closing the window
  minimises it rather than hiding it, which on Windows would leave it with no taskbar button.
- `app/hold.html` and `app/src/hold/` are the overlay page; `app/src/lib/desktop-dictation.ts`
  is the page's side of the commands, and `liveLocalModelBridge` sends the model sheet and the
  composer's local takes to it on a Mac.
- **Dictation test** (ADR 0343) calls `dictation_test_clean`, `dictation_test_hear` and
  `dictation_test_done`, the phone's `testClean`, `testHear` and `testDone`. Each names its model, so
  none touches what the Mac dictates with, and a time never includes loading the model.
- `llama-cpp-2` is pinned to a git revision: the llama.cpp in its newest release refuses Coot Scribe's
  GGUF, and that failure only ever showed as takes landing as heard. No gate builds the `smart`
  feature with real weights, so after moving the pin run the four models by hand, on Linux or a Mac:
  `GOTS_SMART_MODELS=<folder of the GGUFs> cargo test --release --manifest-path app/src-tauri/dictation/Cargo.toml smart::tests -- --nocapture`.
- LiteRT's dylibs are not committed: `app/scripts/fetch-litert.mjs` fetches them by hash into
  `src-tauri/lib/`, the bundle's `macOS.frameworks` copies them into `Contents/Frameworks`, and CI
  fails a bundle without them. Bump the version with Android's Gradle pin, and both hashes with it.
- Local Transcription off sends a held take to the device's dictation bot's host as a hosted `Take`
  (ADR 0313); the switch is `localTranscription` in `hold.json`, and `holdLocal` reads it for the
  overlay and the composer alike.
- Apple Speech (ADR 0313) is `app/src-tauri/apple-speech/gots-speech.swift`, a helper process
  rather than Swift linked into the app. `pnpm desktop:speech` (`scripts/build-apple-speech.mjs`)
  builds it with Xcode's `swiftc` into `src-tauri/binaries/` under the three names `externalBin` asks
  for, and the bundle puts it in `Contents/MacOS/gots-speech`, where `dictation.rs` looks.
  `dictation/src/apple.rs` runs it (`status`, `install`, and one long-lived `serve` reading
  `{"wav": path}` lines); its tests drive a shell-script stand-in, so they run on Linux. Try it by
  hand with `Gots.app/Contents/MacOS/gots-speech status`. It needs Xcode 26's SDK to call
  SpeechAnalyzer; built with an older one, it answers that it can't.
- When a held key works only inside Gots's own windows: the tap was made without a grant macOS
  counts, which hears only Gots's own events (seen on a real Mac, 2026-12-24). Allow Accessibility (it takes effect at once), or
  restart Gots after allowing Input Monitoring, which macOS reads once a launch.
- When a held key does nothing: Input Monitoring is missing (the card shows Allow), the app was
  signed with another certificate and macOS forgot the grant while still showing it on (remove Gots
  from both lists with the minus button and allow it again; see **Signing**), or the
  Mac cannot load the runtime (the card says so).

## This Mac as a host

[ADR 0345](../adr/0345-the-mac-app-makes-this-mac-a-gots-cli-host.md) is the decision. The parts:

- `app/scripts/stage-cli.mjs` (`pnpm desktop:cli`) builds `cli/` and installs its production
  dependencies flat into `src-tauri/cli/` (git-ignored), leaving out the Agent SDK's per-platform
  Claude Code binaries and every type declaration and source map; `bundle.resources` copies it to
  `Contents/Resources/cli`, and `check-mac-bundle.sh` runs it there.
- `app/src-tauri/local-host/` is the work, a crate of its own like `dictation/`, with its effects
  behind two traits so its tests need no Mac programs or network:
  `cargo test --manifest-path app/src-tauri/local-host/Cargo.toml` (on Linux it needs OpenSSL's
  headers, since `native-tls` builds on `openssl-sys` there; a Mac uses Security.framework, and
  `macos.yml` runs it there). It keeps the pinned Node
  (`node.rs`: one release, both architectures' SHA-256, unpacked by `/usr/bin/tar`), the app's copy
  of the CLI in its data folder (`copy.rs`, replaced when `dist/build-info.json` differs), the login
  shell's `PATH` (`shell_path.rs`, since an app opened from the Finder has launchd's short one), and
  Tailscale Serve on port 8443 (`tailscale.rs`, which never replaces what else serves there).
- `app/src-tauri/src/local_host.rs` is the commands the page calls — `local_host_state`,
  `local_host_setup` (which sends each step as `local-host://step`), `local_host_migrate`,
  `local_host_migration_done`, `local_host_service` and `local_host_add_project` (the folder
  picker, so the dialog plugin loads in every build) — and the launch refresh that moves a host's
  service onto a new build's CLI and Node. That refresh also resumes a `migration.json` left
  `running` from its first unfinished step.
- A manually installed `gots` on `PATH` shows as **Gots CLI** · **Manually installed** · **Click
  here to migrate** in Settings › Hosts. The dialog closes before `local_host_migrate` runs the
  journaled Node, Cli, Link, Service, Uninstall and Path steps (`local-host/src/migration.rs`,
  `shim.rs`). Uninstall removes only an npm or `install.sh` package (`node_modules`, not `_npx` or a
  checkout); Path writes the `gots` shim over the old entry where it sits, else the first writable
  login-PATH folder, else `~/.local/bin`. Every fresh setup writes the same shim after Service. A
  finished shell run is `awaiting_link`; app boot links its address and key and calls
  `local_host_migration_done`. A failed step stays on the row with its error for a retry
  (ADR 0353).
- `app/src/lib/desktop-local-host.ts` is the page's side, and `app/src/components/this-mac.tsx`
  draws first run's **Use this Mac** step and Settings › Hosts' **This Mac** group, including the
  migration row, dialog and live step labels. The address and key the shell answers go through
  `linkHostFromEntry`, so this Mac becomes the sync server or joins the device's group exactly as a
  scanned QR code would.
- When **Use this Mac** fails: the alert carries the CLI's or Tailscale's own words. `gots logs` in a
  terminal shows whether the service answers, and `launchctl print gui/$(id -u)/dev.hermesgots.cli`
  shows what it runs: the app's copy is
  `~/Library/Application Support/dev.hermesgots/cli/current/dist/main.js` on
  `…/dev.hermesgots/node/node-v<version>-darwin-<arch>/bin/node`.

## When the window reaches nothing

Four separate refusals, in this order:

1. **App Transport Security refused the request.** The bundle's `Info.plist` carries
   `NSAppTransportSecurity.NSAllowsArbitraryLoadsInWebContent` — the web view's own exemption, merged in
   because `app/src-tauri/tauri.conf.json` names the file under `bundle.macOS.infoPlist`. `plutil -p
   "Gots.app/Contents/Info.plist" | grep -A4 TransportSecurity` says whether the packaged app carries
   it. Do not "fix" this with `NSAllowsArbitraryLoads` (from macOS 10.12 on it is ignored once any
   narrower key is present) or `NSAllowsLocalNetworking` (unqualified, `.local` and IP addresses only,
   so a `host.tailnet.ts.net` host stays blocked) — `app/scripts/test-desktop-config.mjs` refuses both.
2. **WebKit refused it as mixed content.** `tauri://localhost` is a secure origin, so a plain
   `http://` host that WebKit does not count as a local address — a MagicDNS name, and a Tailscale
   `100.x` address on older WebKit — is refused before the request leaves, whatever the plist says
   (ADR 0308). Give that host HTTPS (Tailscale Serve, a tunnel), as the web build already needs.
3. **The host does not allow the page's origin.** The page inside the Mac's shell is
   `tauri://localhost` and inside the Windows one `http://tauri.localhost`, and `plugin/link.py`'s
   `APP_ORIGINS` writes both into the profile's `API_SERVER_CORS_ORIGINS` when a host is linked. A host
   linked before those origins existed has to be linked again.
4. **The address is not what the Mac can reach.** A `localhost` host is the Mac; a Tailscale or LAN
   address is what a phone would have used.

The first two refusals are the Mac's alone: WebView2 has no App Transport Security and serves the page
from a `*.localhost` origin, which it counts as secure, so a plain-HTTP host reaches it. The third is
the Windows refusal that matters — `http://tauri.localhost` must be in the host's
`API_SERVER_CORS_ORIGINS`, and a host linked before that line existed refuses the window until its
owner links it again. The fourth is the Mac's reach: a `localhost` host is the Mac, and a Tailscale or
LAN address is what a phone would have used.

## Updates

The app updates itself from the repository's GitHub releases, without the App Store
([ADR 0311](../adr/0311-the-mac-app-updates-itself-from-github-releases.md)). `src-tauri/src/update.rs`
checks its channel's feed thirty seconds after launch, every six hours and when the channel
changes, installs that build over the bundle on disk, and then asks *Restart* or *Later* in a native
dialog. Settings › This device › Updates (`components/update-channel-row.tsx`, through the shell's
`update_channel`, `set_update_channel`, `set_update_developer` and `check_for_update` commands) picks
the channel while Developer settings is on (ADR 0367), and its check button checks and installs at
once: **Stable**, the newest release, or **Dev** (stored as `latest`), `mac.json` on the rolling
`latest` pre-release, whose Mac files every merge's `macos.yml` run replaces. Off Developer settings
the updater follows Stable while `update-channel` stays stored, and `useUpdatesMirror` keeps the
shell's `update-developer` flag in step. The Android app shares the same row and two channels, through
`src/lib/updates.ts` and its own `android.json` feeds (ADR 0360).

`macos-release.yml` builds and attaches the release's Mac files when `release.yml` dispatches
it, or for an earlier release when it is run with `-f tag=v0.1.0-beta`; `app/scripts/mac-updates.mjs`
writes the build's updater config and the feed. The updater needs its own key pair, which has nothing to do with Apple. Make it once:

```bash
cd app
pnpm exec tauri signer generate -w ~/.tauri/gots-updater.key
```

Then set, on the repository: the private key file's contents as the secret
`TAURI_SIGNING_PRIVATE_KEY`, its password as `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, and the public key
(`~/.tauri/gots-updater.key.pub`) as the variable `TAURI_UPDATER_PUBKEY`. A lost private key means no
installed app accepts another update, so keep a copy outside GitHub. Until the variable is set, every
build skips the updater, and `macos-release.yml` refuses to run.

## Signing

Every build is signed with one self-signed certificate, `scripts/mac-signing.sh`'s. macOS keeps an
Accessibility or Input Monitoring grant for the bundle's identifier and the certificate it was signed
with, so the same certificate on every build is what lets a grant survive an update. An ad hoc
signature changes on every build: macOS then forgets the grant while System Settings still shows Gots
switched on, the Hold to dictate card keeps saying Allow, and `tccutil reset … dev.hermesgots` finds
nothing to reset. Make the certificate once, on a Mac or Linux (it needs only `openssl`; the
signing itself runs on CI's Mac):

```bash
app/scripts/mac-signing.sh make ~/gots-signing
```

and store what it prints as the secrets `MAC_SIGNING_CERTIFICATE` and
`MAC_SIGNING_CERTIFICATE_PASSWORD`. Keep the folder outside GitHub: a new certificate makes every Mac
allow Gots once more. `macos.yml` imports it into a keychain of its own and hands its hash to `tauri
build` as `APPLE_SIGNING_IDENTITY`, then fails a bundle whose designated requirement names no
certificate; without the secret it signs with a throwaway certificate, and `macos-release.yml` refuses
to run. A self-signed certificate doesn't satisfy Gatekeeper, so a download still opens with a
right-click Open, and the hardened runtime is off (`bundle.macOS.hardenedRuntime`), as notarization
is the only thing that needs it.

A Developer ID replaces it: Tauri reads six names from the environment.

| Name | What it is |
| --- | --- |
| `APPLE_CERTIFICATE` | a Developer ID Application certificate exported as `.p12`, base64'd |
| `APPLE_CERTIFICATE_PASSWORD` | that export's password |
| `APPLE_SIGNING_IDENTITY` | its common name, `Developer ID Application: …` |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | the account and an app-specific password, for notarization |

Set them on the workflow in place of the self-signed step, turn the hardened runtime back on with the
microphone's `com.apple.security.device.audio-input` entitlement, and add `bundle.macOS.entitlements`
where a capability needs one (push does, since APNs needs the aps-environment entitlement). Moving to
it makes every Mac allow Gots once more. `docs/wiki/build-settings.md` lists every secret the CI reads, which
is where a new name is added in the same pull request.

## What it does not carry

Each is a Capacitor path with no desktop equivalent, and each falls back rather than breaking:

- **Account sign-in.** The account calls are relative to the page, which is `tauri://localhost` in
  the shell, so Netlify Identity reads as unavailable and no provider button works. A device linked
  to a host inherits that host's account instead.
- **Push notifications.** macOS pushes need APNs and a signed app; without one the app polls while
  it is open, as a browser tab does.
- **Bluetooth (the Charm screen)**, the Android back button, a tray or menu-bar item.
- **The Bubble.** Hold to dictate is the Mac's way into other apps; it needs the app open, with its
  window closed or not.
- **A file opened in a new tab** (a shelf item the Previewer can't draw): `window.open` with a
  `blob:` address draws nothing in a webview, and the shell's opener takes http, https, mailto and
  tel only.