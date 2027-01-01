/**
 * The Mac app's update feed (scripts/mac-updates.mjs, ADR 0311). What can break here breaks quietly,
 * on every Mac at once: a feed the updater can't parse, a bundle address that 404s, or a build that
 * asks for signed artifacts without the key to sign them.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import {
  FEED,
  LATEST_FEED,
  MAC_TARGETS,
  buildConfig,
  buildFeed,
  mainVersion,
} from "./mac-updates.mjs"

test("a build with no key is the plain app, which doesn't update itself", () => {
  assert.deepEqual(buildConfig(undefined), {})
  assert.deepEqual(buildConfig("  "), {})
  assert.deepEqual(
    buildConfig(undefined, { artifacts: true }),
    {},
    "no unsigned update bundle asked for",
  )
})

test("a key brings the feed, and only a release asks for the signed bundle", () => {
  const plain = buildConfig("KEY\n")
  assert.deepEqual(plain.plugins.updater, { pubkey: "KEY", endpoints: [FEED] })
  assert.equal(plain.bundle, undefined)
  assert.equal(buildConfig("KEY", { artifacts: true }).bundle.createUpdaterArtifacts, true)
})

test("the feed is the newest release's latest.json, on HTTPS", () => {
  // The updater refuses plain HTTP in a release build, and `latest/download` follows whichever
  // release is newest.
  assert.equal(
    FEED,
    "https://github.com/thehaseebahmed/hermesgots/releases/latest/download/latest.json",
  )
})

test("one universal bundle answers both kinds of Mac", () => {
  const feed = buildFeed({
    version: "0.2.0",
    tag: "v0.2.0",
    bundle: "Gots_0.2.0_universal.app.tar.gz",
    signature: "SIG\n",
    date: new Date("2026-12-24T10:00:00Z"),
  })
  assert.equal(feed.version, "0.2.0")
  assert.equal(feed.pub_date, "2026-12-24T10:00:00.000Z")
  assert.deepEqual(Object.keys(feed.platforms), MAC_TARGETS)
  for (const target of MAC_TARGETS) {
    assert.deepEqual(feed.platforms[target], {
      url: "https://github.com/thehaseebahmed/hermesgots/releases/download/v0.2.0/Gots_0.2.0_universal.app.tar.gz",
      signature: "SIG",
    })
  }
})

test("a feed without its signature is refused, since the updater would refuse every Mac", () => {
  assert.throws(() =>
    buildFeed({ version: "0.2.0", tag: "v0.2.0", bundle: "b.tar.gz", signature: "" }),
  )
})

test("the shell registers the updater only when the build carries its config", () => {
  const update = readFileSync(new URL("../src-tauri/src/update.rs", import.meta.url), "utf8")
  assert.match(update, /contains_key\("updater"\)/)
  const lib = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8")
  assert.match(lib, /update::start\(app\.handle\(\)\)/, "started at boot, not only declared")
})

test("the overlay names package.json's version, which the feed announces", async () => {
  // A release's feed takes its version from package.json (release.mjs); the bundle must report the
  // same one, or the shell's any-other-version rule reinstalls it on every check.
  const { execFileSync } = await import("node:child_process")
  const { mkdtempSync } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
  const out = join(mkdtempSync(join(tmpdir(), "mac-updates-")), "config.json")
  const script = new URL("./mac-updates.mjs", import.meta.url).pathname
  const run = (...args) => {
    execFileSync(process.execPath, [script, "config", out, ...args], {
      env: { ...process.env, TAURI_UPDATER_PUBKEY: "KEY" },
      stdio: "ignore",
    })
    return JSON.parse(readFileSync(out, "utf8"))
  }
  assert.equal(run("--artifacts").version, pkg.version, "a release")
  assert.equal(
    run("--artifacts", "--main-build", "9").version,
    mainVersion(pkg.version, 9),
    "a merge",
  )
})

test("a merge's build is a version of its own, still the app's", () => {
  assert.equal(mainVersion("0.1.0-beta", 512), "0.1.0-beta.main.512")
  assert.equal(
    mainVersion("0.2.0", "7"),
    "0.2.0-main.7",
    "a plain version gains a pre-release part",
  )
  assert.throws(() => mainVersion("0.2.0", undefined))
  assert.equal(buildConfig("KEY", { version: "0.2.0-main.7" }).version, "0.2.0-main.7")
  assert.equal(
    buildConfig(undefined, { version: "0.2.0-main.7" }).version,
    undefined,
    "no key, the plain app",
  )
})

test("the shell reads the same two feeds the workflows publish", () => {
  // update.rs picks the feed by channel at run time; a feed renamed on one side alone is a Mac that
  // checks an address nothing writes to.
  const update = readFileSync(new URL("../src-tauri/src/update.rs", import.meta.url), "utf8")
  assert.ok(update.includes(`"${FEED}"`), "Releases")
  assert.ok(update.includes(`"${LATEST_FEED}"`), "Dev")
})

test("the shell follows Dev only while Developer settings is on, and registers the mirror command", () => {
  const update = readFileSync(new URL("../src-tauri/src/update.rs", import.meta.url), "utf8")
  assert.match(update, /with_file_name\("update-developer"\)/, "the flag is its own file")
  assert.match(update, /fn developer_enabled\(app: &AppHandle\) -> bool/)
  assert.match(update, /fn active_channel\(app: &AppHandle\) -> Channel/)
  assert.match(update, /if developer_enabled\(app\) \{\s*stored_channel\(app\)\s*\} else \{\s*Channel::Stable\s*\}/)
  assert.match(update, /pub fn set_update_developer\(/)
  assert.match(update, /channel: Mutex::new\(active_channel\(app\)\)/, "boot checks use the active channel")
  const lib = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8")
  assert.match(lib, /update::set_update_developer,/, "the page's mirror command is registered")
})
