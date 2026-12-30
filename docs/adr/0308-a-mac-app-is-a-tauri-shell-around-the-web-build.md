---
status: accepted
---

# A Mac app is a Tauri shell around the web build

Gots ships a site, an installable PWA and an Android app, and nothing that opens as a window on a
laptop. The Mac app is the web app itself in a Tauri 2 window: `app-next/src-tauri/` holds a crate of
about forty lines and one `tauri.conf.json`, the window loads the same `dist` the site builds — the
`native` mode, whose service worker is off, because a worker under the webview would serve the
previous build's assets — and every screen, store and rule of the app is the one the browser runs.

Three things made the shell the cheap route, and each of them is a fact about this app rather than
about Tauri:

- **Its native surface is small and already falls back.** `isNative()` is
  `Capacitor.isNativePlatform()`, which is false in a Tauri webview, so every Capacitor path takes
  the browser's: `window.open` for a link, the web's notifications, no back button. The one path that
  has no web fallback is a link — a webview draws no window of its own, so `window.open` and an
  `<a target="_blank">` both go nowhere. `lib/desktop.ts` is that one tie, and it is the whole of what
  the shell adds to the page.
- **Its host is chosen at run time, not at build time.** The manual link form takes a Hermes address
  and key, so the app inside a window links the way a browser tab does.
- **The router needs no rewrite.** Tauri's asset protocol falls back to `index.html` for a path it
  does not hold (`AssetResolver::get`, tauri 2.13.1), so `BrowserRouter` survives a reload on
  `/chats/…` where an earlier Tauri served it as a 404.

## The identity

The bundle's identifier is `dev.hermesgots`, the Android project's `appId`. One app, one name: a
`gots://` link, a device record and a push subject name the same thing on a Mac as on a phone. The
bundle's version is `package.json`'s, pinned by `app-next/scripts/test-desktop-config.mjs`.

## Plain HTTP is the case, not the exception

A Hermes host answers over `http://` on a LAN, Tailscale or MagicDNS address unless its owner set TLS
up. App Transport Security refuses that by default, so `app-next/src-tauri/Info.plist` carries the web view's own
exemption — `NSAllowsArbitraryLoadsInWebContent` — and the config merges it into the bundle; the same
exception Android's project makes with `allowMixedContent`. The key is that one and no other: from
macOS 10.12 on, `NSAllowsArbitraryLoads` is ignored (its value forced to `NO`) as soon as a narrower key
is present, and `NSAllowsLocalNetworking` covers only unqualified, `.local` and IP addresses, so a
`host.tailnet.ts.net` host would stay blocked. Without an exemption that bites, the window opens, draws
the app, and reaches nothing, which reads as a broken app rather than a refused request. The macOS
workflow reads the packaged plist back with `plutil` because that merge — and that key — is the one
thing no gate on Linux can see.

ATS is not the only gate. WebKit treats the shell's page, `tauri://localhost`, as a secure origin, so
a request from it to a plain `http://` host is mixed content, refused before it is sent unless WebKit
counts the host as a local address: a `192.168.x.x` or `localhost` host passes, while a MagicDNS name
is public to it and a Tailscale `100.x` address only counts as local on newer WebKit (readest#6639
traced exactly this in another Tauri app). So the plist exemption lets a LAN or loopback host over
plain HTTP through, and a host reached over Tailscale needs HTTPS (Tailscale Serve, a tunnel) — the
same rule the web build already has (`docs/self-hosting.md`). Routing every host request through a
native HTTP client would lift it, at the cost of the page's own `fetch` and event streams; that is a
later decision, not this one.

The profile's `API_SERVER_CORS_ORIGINS` is the other half: the page's origin inside the shell is
`tauri://localhost`, so that origin joins `APP_ORIGINS` in `plugin/link.py`. A host linked before
that line keeps the origins it wrote until it is linked again.

## What is unsigned, and what that costs

The dmg is unsigned. A download opens with a right-click Open, and the first launch says macOS
cannot verify it. That is the only build the repository can make without an Apple account, and it is
what the macOS workflow keeps. Signing is one step more and needs three secrets the repository does
not hold: `APPLE_CERTIFICATE` and `APPLE_CERTIFICATE_PASSWORD` (a Developer ID Application
certificate, exported as `.p12` and base64'd), and `APPLE_SIGNING_IDENTITY`. Notarization needs
`APPLE_ID`, `APPLE_PASSWORD` (an app-specific password) and `APPLE_TEAM_ID` as well. Tauri reads all
six by name, so the step is to set them and add `bundle.macOS.entitlements` — no code changes.

## What the Mac app does not carry, and why

Each of these is a Capacitor path with no desktop equivalent here, and each falls back rather than
breaking:

- **Account sign-in.** The account calls are relative to the page, `tauri://localhost` in the
  shell, so Netlify Identity reads as unavailable and no provider button works; a device linked to
  a host inherits that host's account instead (`account-session.ts`).
- **Push notifications.** macOS pushes go through APNs and a signed app; without one the app polls
  while it is open, as a browser tab does. A notification for a finished run therefore arrives when
  the app is open, which is the one place `AGENTS.md`'s "the app is the view, not the worker" already
  allows.
- **`gots://` deep links.** The sign-in return (`gots://auth`), a Server access handoff (`gots://mcp`)
  and the push reply links open nothing, because the bundle declares no URL scheme and
  `onAppLink` is a no-op off Android. The manual link form covers the one flow that matters to a new
  install; a file opened from the shelf (`blob:` in a new tab) is the visible remainder.
  *Amended by ADR 0324:* the bundle registers `gots`, and `onAppLink` hears it on the Mac too.
- **Bluetooth (the Charm screen), the Android back button, the tray, a menu-bar item.** Android's
  back button has no Mac equivalent; a Mac app has a menu bar of its own, and nothing in the app
  needs one yet.

Rejected: **Electron.** It would have carried the same web build, but it bundles a second Chromium
and a Node runtime — an app of well over 100 MB against Tauri's use of the system WKWebView — and the
app has no Node-side need. Rejected: **a Capacitor macOS target.** Capacitor has one, and it would
have been the same web build, but every native plugin this app installs (`PredictiveBack`, the
notification-channel settings, the share target, the Bluetooth bridge) is Android's, so the target
would start empty while costing a second native project to keep in step — where Tauri's shell is one
crate and one config. Rejected: **making the app the host.** The app stays the view; nothing about a
Mac window changes what `AGENTS.md` says about work that has to outlive it.

The build is CI's, not a developer's: Tauri does not cross-compile for macOS, so
`.github/workflows/macos.yml` builds a universal bundle (Apple Silicon and Intel) on `macos-latest` with
`pnpm exec tauri build --target universal-apple-darwin` and keeps the dmg as a run artifact. A Mac
with a toolchain builds the same universal bundle with that command, or one for its own architecture
with `pnpm desktop:build`.
