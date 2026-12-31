/**
 * The Mac app's build is a set of files no test can run here: `tauri build` wants a Mac, a Rust
 * toolchain and Xcode, and this repository's gates run nowhere near one. What a run can hold is the
 * wiring those files depend on, because every one of these lines fails the same way at run time —
 * silently, in a window that opens and reaches nothing.
 *
 * The fields pinned here are the ones a rename or a tidy-up would break: the app's identity (the same
 * identifier as the Android project, so a Mac and a phone are one app), the build the window loads,
 * the origin the page asks its host from, and the permission that lets a link leave at all.
 * `docs/agents/desktop.md` says what the shell carries.
 */
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import test from "node:test"

const SHELL = new URL("../src-tauri/", import.meta.url)
const read = (name) => readFileSync(new URL(name, SHELL), "utf8")
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
const config = JSON.parse(read("tauri.conf.json"))
const cargo = read("Cargo.toml")

test("the Mac app is the same app as the phone's, at the same version", () => {
  // `dev.hermesgots` is the Android project's `appId` (app/capacitor.config.ts): one identity,
  // so a link, a device record and a sync group name the same app on both.
  assert.equal(config.identifier, "dev.hermesgots")
  assert.equal(config.productName, "Gots")
  assert.equal(config.version, pkg.version, "the bundle's version is package.json's")
})

test("the window loads the native build, whose service worker is off", () => {
  assert.equal(config.build.frontendDist, "../dist")
  // A service worker would serve the webview the previous build's assets, which is why the
  // `native` mode leaves it out (vite.config.ts) — the shell builds that mode, not the site's.
  assert.equal(config.build.beforeBuildCommand, "pnpm build:native")
  assert.match(pkg.scripts["build:native"], /vite build --mode native/)
  assert.equal(config.build.devUrl, "http://localhost:5173")
  // The development address is vite's own default port; a port set here would drift from it.
  const vite = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8")
  assert.doesNotMatch(
    vite,
    /\n\s*server:\s*\{/,
    "no dev-server port overrides the one the shell opens",
  )
})

test("a Mac is asked for the formats a download needs, on macOS 10.15 and later", () => {
  assert.deepEqual(config.bundle.targets, ["app", "dmg"])
  assert.equal(config.bundle.active, true)
  assert.equal(config.bundle.macOS.minimumSystemVersion, "10.15")
  // The self-signed build has no Team ID: with the hardened runtime on, library validation refuses
  // the bundled LiteRT dylibs and the microphone needs an entitlement (docs/agents/desktop.md).
  assert.equal(config.bundle.macOS.hardenedRuntime, false)
  for (const icon of config.bundle.icon) assert.ok(existsSync(new URL(icon, SHELL)), icon)
})

test("a host answered over plain HTTP is reachable from the webview", () => {
  // App Transport Security blocks a LAN, Tailscale or MagicDNS address served over http, which is how
  // every Hermes host answers unless its owner set TLS up — Android's project sets
  // `allowMixedContent` for the same reason. The plist is merged into the bundle because the config
  // names it.
  assert.equal(config.bundle.macOS.infoPlist, "Info.plist")
  const plist = read("Info.plist")
  assert.match(
    plist,
    /<key>NSAppTransportSecurity<\/key>\s*<dict>\s*<key>NSAllowsArbitraryLoadsInWebContent<\/key>\s*<true\/>\s*<\/dict>/,
    "the web view's own exemption, on its own",
  )
  // Two keys that look right and are not: from macOS 10.12 on the broad one is ignored as soon as a
  // narrower one is present (Apple's NSAllowsArbitraryLoads: "the value … is ignored—and the default
  // value of NO used instead"), and the local-networking one covers only unqualified, `.local` and IP
  // addresses, so a `host.tailnet.ts.net` host would stay blocked.
  assert.doesNotMatch(
    plist,
    /<key>NSAllowsArbitraryLoads<\/key>/,
    "not the key macOS 10.12+ ignores",
  )
  assert.doesNotMatch(plist, /<key>NSAllowsLocalNetworking<\/key>/, "not the LAN-only narrow key")
})

test("the crate is the app's own, and it carries the opener", () => {
  assert.match(cargo, /^name = "gots"$/m)
  assert.match(
    cargo,
    /^tauri = \{ version = "2\./m,
    "Tauri 2 is the shell this config is written for",
  )
  assert.match(cargo, /^tauri-plugin-opener = "2"$/m, "links leave through the opener plugin")
  assert.match(cargo, /^tauri-build = \{ version = "2\./m)
  // `main.rs` calls the library by the name the manifest gives it.
  const lib = cargo.match(/^name = "(gots_lib)"$/m)
  assert.ok(lib, "the library is named for the app")
  assert.match(read("src/main.rs"), new RegExp(`${lib[1]}::run\\(\\)`))
  assert.match(read("src/lib.rs"), /tauri_plugin_opener::init\(\)/, "registered, not only declared")
})

test("the window may open a link: the capability grants the plugin its default set", () => {
  // A registered plugin with no permission answers `plugin opener.open_url not allowed` at run time,
  // and the press in the page reads as a dead link.
  const capabilities = JSON.parse(read("capabilities/default.json"))
  assert.ok(capabilities.permissions.includes("core:default"))
  assert.ok(
    capabilities.permissions.includes("opener:default"),
    "opener:default allows http, https, mailto and tel",
  )
  assert.deepEqual(capabilities.windows, ["main"], "the window the config draws")
})

test("a gots:// link opens the app, which is how a server's sign-in comes back", () => {
  assert.deepEqual(config.plugins["deep-link"].desktop.schemes, ["gots"])
  assert.match(cargo, /^tauri-plugin-deep-link = "2"$/m)
  assert.match(read("src/lib.rs"), /tauri_plugin_deep_link::init\(\)/)
  const { permissions } = JSON.parse(read("capabilities/default.json"))
  assert.ok(permissions.includes("deep-link:default"), "the page may read the link it started with")
  // The provider needs a web address to return to, and the shell's own page isn't one.
  for (const name of ["macos.yml", "macos-release.yml"])
    assert.match(
      readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), "utf8"),
      /VITE_SITE_URL: \$\{\{ .*vars\.MEMENTO_SITE_URL \}\}/,
    )
})

test("the repository can build it without a Mac", () => {
  assert.ok(pkg.devDependencies["@tauri-apps/cli"], "the CLI the scripts call")
  // Dictation's runtime is fetched, not committed, so both start by fetching it.
  // Apple Speech's helper is built from source on the Mac, so both build it too, and the gots CLI
  // the bundle carries is built and staged (ADR 0345).
  assert.equal(
    pkg.scripts["desktop:build"],
    "pnpm desktop:litert && pnpm desktop:speech && pnpm desktop:cli && tauri build",
  )
  assert.equal(
    pkg.scripts["desktop:dev"],
    "pnpm desktop:litert && pnpm desktop:speech && pnpm desktop:cli && tauri dev",
  )
  assert.equal(pkg.scripts["desktop:litert"], "node scripts/fetch-litert.mjs")
  assert.equal(pkg.scripts["desktop:speech"], "node scripts/build-apple-speech.mjs")
  assert.equal(pkg.scripts["desktop:cli"], "node scripts/stage-cli.mjs")
})

test("hold to dictate: its overlay page, window, permissions and runtime are wired", async () => {
  // The overlay is a page of its own, so the build has to emit it and the window has to be allowed
  // the events that start and stop a take — and nothing more: it opens no links.
  const vite = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8")
  assert.match(vite, /hold: path\.resolve\(import\.meta\.dirname, "hold\.html"\)/)
  // Tauri's CLI sets this for the `beforeBuildCommand` it runs; the site's build leaves the page out.
  assert.match(vite, /\.\.\.\(process\.env\.TAURI_ENV_PLATFORM\s*\? \{ hold:/)
  assert.ok(existsSync(new URL("../hold.html", import.meta.url)))
  assert.match(
    read("src/dictation.rs"),
    /"hold\.html"/,
    "the window loads the page the build emits",
  )
  const hold = JSON.parse(read("capabilities/hold.json"))
  assert.deepEqual(hold.windows, ["hold"])
  assert.deepEqual(hold.permissions, ["core:default"])
  // Without a usage string macOS kills the app the moment the overlay asks for the mic.
  assert.match(
    read("Info.plist"),
    /<key>NSMicrophoneUsageDescription<\/key>\s*<string>[^<]+<\/string>/,
  )
  // A click-through window that floats over other apps' full-screen spaces needs the private API.
  assert.equal(config.app.macOSPrivateApi, true)
  assert.match(cargo, /"macos-private-api"/)
  // The bundle carries each file the fetch script pins, under the name the runtime loads.
  const { LITERT_FILES, LITERT_VERSION } = await import("./fetch-litert.mjs")
  assert.deepEqual(
    config.bundle.macOS.frameworks,
    Object.keys(LITERT_FILES).map((name) => `lib/${name}`),
  )
  const gradle = readFileSync(new URL("../android/app/build.gradle", import.meta.url), "utf8")
  assert.match(
    gradle,
    new RegExp(`litert:litert:${LITERT_VERSION.replaceAll(".", "\\.")}"`),
    "the phone's version",
  )
  assert.match(read("dictation/src/litert.rs"), /libLiteRt\.dylib/)
})

test("Apple Speech: its helper is built, bundled beside the binary and found there", async () => {
  const { NAMES, SOURCE } = await import("./build-apple-speech.mjs")
  assert.ok(existsSync(new URL(`../src-tauri/${SOURCE}`, import.meta.url)))
  // Tauri reads `externalBin` + "-<triple>": each architecture's build and the universal bundle.
  assert.deepEqual(config.bundle.externalBin, ["binaries/gots-speech"])
  assert.deepEqual(
    [...NAMES].sort(),
    ["aarch64-apple-darwin", "universal-apple-darwin", "x86_64-apple-darwin"]
      .map((triple) => `gots-speech-${triple}`)
      .sort(),
  )
  // A sidecar lands beside the app's binary with its triple dropped, which is where the shell looks.
  assert.match(read("src/dictation.rs"), /with_file_name\("gots-speech"\)/)
  assert.match(
    read("Info.plist"),
    /<key>NSSpeechRecognitionUsageDescription<\/key>\s*<string>[^<]+<\/string>/,
  )
})

test("this Mac as a host: the bundle carries the CLI, and the shell's commands are wired", async () => {
  const { STAGE_DIR, unwanted } = await import("./stage-cli.mjs")
  // The staged CLI lands in `Contents/Resources/cli`, where `local_host.rs` looks.
  assert.deepEqual(config.bundle.resources, { "cli/": "cli/" })
  assert.ok(STAGE_DIR.endsWith("/src-tauri/cli"))
  assert.match(read("src/local_host.rs"), /resource_dir\(\)[\s\S]*\.join\("cli"\)/)
  assert.match(read(".gitignore"), /^\/cli\/$/m, "the staged CLI is never committed")
  assert.deepEqual(unwanted("/nowhere"), [])
  // Every command the page calls is registered, with the folder picker's plugin always loaded.
  const lib = read("src/lib.rs")
  for (const command of [
    "local_host_state",
    "local_host_setup",
    "local_host_service",
    "local_host_add_project",
  ])
    assert.match(lib, new RegExp(`local_host::${command}\\b`), command)
  assert.match(lib, /\.plugin\(tauri_plugin_dialog::init\(\)\)/)
  assert.doesNotMatch(read("src/update.rs"), /tauri_plugin_dialog::init/, "loaded once")
  assert.match(cargo, /gots-local-host = \{ path = "local-host" \}/)
})


test("a Windows installer carries the runtime, and nothing of the Mac's", () => {
  const windows = JSON.parse(read("tauri.windows.conf.json"))
  // A Windows build makes one setup executable. The base file's `app` and `dmg` targets are macOS's,
  // and an array merge replaces the whole array rather than adding to it.
  assert.deepEqual(windows.bundle.targets, ["nsis"])
  // The Mac's sidecar and the CLI it stages have no Windows part. An empty array is how a sidecar
  // list is taken away, and `null` is how RFC 7396 takes a resource key away.
  assert.deepEqual(windows.bundle.externalBin, [])
  assert.equal(windows.bundle.resources["cli/"], null, "the merge drops the Mac's CLI")
  assert.equal(
    windows.bundle.resources["lib/libLiteRt.dll"],
    "lib/",
    "the runtime lands beside the installed exe, where the engine looks",
  )
})

test("the runtime is fetched for the system that builds", async () => {
  const { LITERT_FILES, WINDOWS_LITERT_FILES, LITERT_VERSION, filesFor } = await import(
    "./fetch-litert.mjs"
  )
  assert.equal(LITERT_VERSION, "2.4.1", "the version Android's Gradle pins")
  assert.deepEqual(Object.keys(LITERT_FILES), [
    "libLiteRt.dylib",
    "libLiteRtMetalAccelerator.dylib",
  ])
  assert.deepEqual(Object.keys(WINDOWS_LITERT_FILES), ["libLiteRt.dll"])
  for (const hash of Object.values(WINDOWS_LITERT_FILES)) assert.match(hash, /^[0-9a-f]{64}$/)
  assert.equal(filesFor("win32"), WINDOWS_LITERT_FILES)
  assert.equal(filesFor("darwin"), LITERT_FILES)
})


test("the Windows window grants the microphone, and asks for nothing else", () => {
  // WebView2 raises `PermissionRequested` for the microphone and keeps the answer in the webview's
  // profile, so one accidental Deny ends dictation with no way back inside the app. A native app asks
  // the operating system, not the webview: the shell answers Allow for the microphone alone.
  const lib = read("src/lib.rs")
  assert.match(lib, /on_permission_request/, "the builder registers an answer")
  assert.match(lib, /PermissionKind::Microphone\s*=>\s*PermissionResponse::Allow/)
  assert.match(lib, /_\s*=>\s*PermissionResponse::Default/, "every other kind is the webview's own")
  // Windows only: the Mac's webview asks macOS, and its answer must not change.
  assert.match(
    lib,
    /#\[cfg\(target_os = "windows"\)\][\s\S]{0,120}on_permission_request/,
    "Windows only: the Mac's answer is macOS's to give",
  )
})


test("the runtime fetch runs where it is the entry point, Windows included", async () => {
  // `"file://" + process.argv[1]` never equals a file URL on Windows, where that path is `C:\...`,
  // so the fetch silently did nothing there and the bundle was built without a runtime. The check is
  // a file URL now, and this holds the shape that broke.
  const { isEntry } = await import("./fetch-litert.mjs")
  const { fileURLToPath } = await import("node:url")
  assert.equal(isEntry(fileURLToPath(new URL("./fetch-litert.mjs", import.meta.url))), true)
  assert.equal(isEntry("/nowhere/else.mjs"), false)
  assert.equal(isEntry(undefined), false)
  const script = readFileSync(new URL("./fetch-litert.mjs", import.meta.url), "utf8")
  assert.doesNotMatch(script, /file:\/\/\$\{process\.argv\[1\]\}/, "the string form is the bug")
})

test("Windows hands a gots link to the window already open", () => {
  // Without it Windows starts a second Gots for every link, and the window that was waiting never
  // gets it.
  const windows = cargo.split("[target.'cfg(target_os = \"windows\")'.dependencies]")[1]
  assert.match(
    windows.split("\n[")[0],
    /^tauri-plugin-single-instance = \{ version = "2", features = \["deep-link"\] \}$/m,
  )
  const lib = read("src/lib.rs")
  // Its docs require it first, so a second launch ends before any other plugin starts.
  const [first] = lib.matchAll(/\.plugin\((tauri_plugin_\w+)/g)
  assert.equal(first[1], "tauri_plugin_single_instance")
})
