/**
 * The Android app's update feed (scripts/android-updates.mjs, ADR 0360) and the workflows that
 * publish it. What can break here breaks quietly, on every phone at once: a feed the manager can't
 * parse, an APK address that 404s, or a feed uploaded before the APK it names.
 */
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import { FEED, FEED_NAME, LATEST_FEED, buildFeed } from "./android-updates.mjs"
import { checkForUpdate, setUpdateChannel, setUpdateDeveloper, updateChannel } from "../src/lib/updates.ts"

const WORKFLOWS = new URL("../../.github/workflows/", import.meta.url)
const ANDROID = new URL("../android/app/src/main/", import.meta.url)
const NATIVE = new URL("java/dev/hermesgots/", ANDROID)
const SCRIPT = new URL("./android-updates.mjs", import.meta.url).pathname

const feedArgs = (out, overrides = {}) => {
  const values = {
    version: "0.2.0",
    code: "42",
    tag: "v0.2.0",
    apk: "gots_0.2.0_abc123_android.apk",
    ...overrides,
  }
  return [
    SCRIPT,
    "feed",
    out,
    "--version",
    values.version,
    "--code",
    values.code,
    "--tag",
    values.tag,
    "--apk",
    values.apk,
  ]
}

test("the two channels read android.json on the newest release and on the rolling latest tag", () => {
  assert.equal(FEED_NAME, "android.json")
  assert.equal(
    FEED,
    "https://github.com/thehaseebahmed/hermesgots/releases/latest/download/android.json",
  )
  assert.equal(
    LATEST_FEED,
    "https://github.com/thehaseebahmed/hermesgots/releases/download/latest/android.json",
  )
})

test("a feed carries the version, its numeric code, the APK address and its sha256", () => {
  const feed = buildFeed({
    version: "0.2.0",
    code: "42",
    tag: "v0.2.0",
    apk: "gots_0.2.0_abc123_android.apk",
    sha256: "a".repeat(64),
    date: new Date("2026-12-30T10:00:00Z"),
  })
  assert.deepEqual(feed, {
    version: "0.2.0",
    versionCode: 42,
    url: "https://github.com/thehaseebahmed/hermesgots/releases/download/v0.2.0/gots_0.2.0_abc123_android.apk",
    sha256: "a".repeat(64),
    pub_date: "2026-12-30T10:00:00.000Z",
  })
})

test("a feed without its parts, or with a code that isn't a positive whole number, is refused", () => {
  const base = {
    version: "0.2.0",
    code: "42",
    tag: "v0.2.0",
    apk: "gots.apk",
    sha256: "a".repeat(64),
  }
  for (const field of ["version", "tag", "apk", "sha256"]) {
    assert.throws(() => buildFeed({ ...base, [field]: "" }), undefined, `${field} missing`)
  }
  for (const code of ["0", "-1", "1.5", "nope", undefined]) {
    assert.throws(() => buildFeed({ ...base, code }), undefined, `code ${code}`)
  }
})

test("the CLI hashes the APK it is given and writes the feed", () => {
  const dir = mkdtempSync(join(tmpdir(), "android-updates-"))
  const apk = join(dir, "gots_0.2.0_abc123_android.apk")
  writeFileSync(apk, "apk bytes")
  const out = join(dir, "android.json")
  const run = spawnSync(process.execPath, feedArgs(out, { apk }), { encoding: "utf8" })
  assert.equal(run.status, 0, run.stderr)
  const feed = JSON.parse(readFileSync(out, "utf8"))
  assert.equal(feed.sha256, createHash("sha256").update("apk bytes").digest("hex"))
  assert.equal(feed.version, "0.2.0")
  assert.equal(feed.versionCode, 42)
  assert.equal(
    feed.url,
    "https://github.com/thehaseebahmed/hermesgots/releases/download/v0.2.0/gots_0.2.0_abc123_android.apk",
  )
})

test("the CLI prints the refusal and exits 1", () => {
  const dir = mkdtempSync(join(tmpdir(), "android-updates-"))
  const apk = join(dir, "gots.apk")
  writeFileSync(apk, "apk bytes")
  const run = spawnSync(process.execPath, feedArgs(join(dir, "android.json"), { code: "0", apk }), {
    encoding: "utf8",
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /positive whole build code/)
})

test("android.yml names the build and its code, and publishes the APK before its feed", () => {
  const workflow = readFileSync(new URL("android.yml", WORKFLOWS), "utf8")
  assert.match(workflow, /code=\$\(node "\$GITHUB_WORKSPACE\/\.github\/scripts\/build-code\.mjs"\)/)
  assert.match(workflow, /echo "version=\$version" >> "\$GITHUB_OUTPUT"/)
  assert.match(workflow, /echo "name=\$version-\$sha" >> "\$GITHUB_OUTPUT"/)
  assert.match(workflow, /echo "code=\$code" >> "\$GITHUB_OUTPUT"/)
  assert.match(workflow, /version: \$\{\{ steps\.version\.outputs\.version \}\}/)
  assert.match(workflow, /name: \$\{\{ steps\.version\.outputs\.name \}\}/)
  assert.match(workflow, /code: \$\{\{ steps\.version\.outputs\.code \}\}/)
  assert.match(workflow, /VERSION: \$\{\{ needs\.apk\.outputs\.version \}\}/)
  assert.match(
    workflow,
    /apk="gots_\$\{VERSION\}_\$\{GITHUB_SHA::6\}_android\.apk"/,
    "the install file is named for the app's version and the commit, as every install file is",
  )
  assert.doesNotMatch(
    workflow,
    /apk="gots_\$\{VERSION_NAME\}_/,
    "the version name already carries the commit, so naming the file with it repeats it",
  )
  assert.match(
    workflow,
    /android-updates\.mjs feed "\$feed" --version "\$VERSION_NAME" --code "\$VERSION_CODE" --tag latest --apk "\$out"/,
  )
  assert.match(
    workflow,
    /publish-latest\.sh --prune '\^gots_\.\*_android\\\.apk\$' "\$out" "\$feed"/,
    "the feed goes up last, after the APK it names",
  )
})

test("android-release.yml writes the feed after naming the APK and attaches it last", () => {
  const workflow = readFileSync(new URL("android-release.yml", WORKFLOWS), "utf8")
  assert.match(workflow, /echo "code=\$code" >> "\$GITHUB_OUTPUT"/)
  assert.match(
    workflow,
    /android-updates\.mjs feed "\$feed" --version "\$NAME" --code "\$CODE" --tag "\$TAG" --apk "\$APK"/,
  )
  assert.match(workflow, /echo "path=\$feed" >> "\$GITHUB_OUTPUT"/)
  const apkUpload = workflow.indexOf('gh release upload "$TAG" "$APK" --clobber')
  const feedUpload = workflow.indexOf('gh release upload "$TAG" "$FEED" --clobber')
  assert.ok(apkUpload > 0, "the APK is uploaded")
  assert.ok(feedUpload > apkUpload, "the feed is attached after the APK")
})

function fakeBridge(overrides = {}) {
  const calls = []
  return {
    calls,
    channel: async () => ({ channel: "latest" }),
    setChannel: async (options) => {
      calls.push(options)
    },
    setDeveloper: async (options) => {
      calls.push(options)
    },
    checkForUpdate: async () => ({ version: "0.2.0" }),
    ...overrides,
  }
}

test("the Android bridge's channel is read, parsed and refused where it names nothing", async () => {
  assert.equal(await updateChannel(fakeBridge()), "latest")
  assert.equal(
    await updateChannel(fakeBridge({ channel: async () => ({ channel: "stable" }) })),
    "stable",
  )
  assert.equal(
    await updateChannel(fakeBridge({ channel: async () => ({ channel: "beta" }) })),
    undefined,
  )
  assert.equal(await updateChannel(fakeBridge({ channel: async () => ({}) })), undefined)
  assert.equal(
    await updateChannel(
      fakeBridge({
        channel: async () => {
          throw new Error("refused")
        },
      }),
    ),
    undefined,
  )
})

test("setting and checking go to the Android bridge", async () => {
  const bridge = fakeBridge()
  await setUpdateChannel("latest", bridge)
  assert.deepEqual(bridge.calls, [{ channel: "latest" }])
  assert.equal(await checkForUpdate(bridge), "0.2.0")
  assert.equal(await checkForUpdate(fakeBridge({ checkForUpdate: async () => ({}) })), undefined)
})

test("Developer settings mirrors the updater flag to the Android bridge", async () => {
  const bridge = fakeBridge()
  await setUpdateDeveloper(true, bridge)
  await setUpdateDeveloper(false, bridge)
  assert.deepEqual(bridge.calls, [{ on: true }, { on: false }])
  assert.equal(await setUpdateDeveloper(true, undefined), undefined, "a browser has no updater")
})

test("the Android bridge's refusals reach the caller, and no bridge refuses", async () => {
  const refusing = fakeBridge({
    setChannel: async () => {
      throw new Error("no such channel")
    },
  })
  await assert.rejects(() => setUpdateChannel("latest", refusing), /no such channel/)
  const failing = fakeBridge({
    checkForUpdate: async () => {
      throw new Error("the update feed is unreadable")
    },
  })
  await assert.rejects(() => checkForUpdate(failing), /unreadable/)
  assert.equal(await updateChannel(undefined), undefined)
  await assert.rejects(() => setUpdateChannel("stable", undefined), /Updates are the app's/)
  await assert.rejects(() => checkForUpdate(undefined), /Updates are the app's/)
})

test("the Mac shell's answer comes first when both runtimes are present", async () => {
  const before = globalThis.__TAURI_INTERNALS__
  globalThis.__TAURI_INTERNALS__ = {
    invoke: async (command) =>
      command === "update_channel" ? "stable" : command === "check_for_update" ? null : null,
  }
  try {
    const bridge = fakeBridge()
    assert.equal(await updateChannel(bridge), "stable")
    assert.equal(await checkForUpdate(bridge), undefined)
    assert.deepEqual(bridge.calls, [], "the Android bridge was not asked")
  } finally {
    if (before === undefined) delete globalThis.__TAURI_INTERNALS__
    else globalThis.__TAURI_INTERNALS__ = before
  }
})

test("the Android plugin, activity, manifest and updater hold their contract", () => {
  const plugin = readFileSync(new URL("UpdatePlugin.kt", NATIVE), "utf8")
  assert.match(plugin, /@CapacitorPlugin\(name = "Updates"\)/)
  for (const method of ["channel", "setChannel", "setDeveloper", "checkForUpdate"]) {
    assert.match(plugin, new RegExp(`fun ${method}\\(call: PluginCall\\)`), method)
  }
  assert.match(plugin, /call\.reject\("no such channel"\)/)
  const activity = readFileSync(new URL("MainActivity.java", NATIVE), "utf8")
  assert.match(activity, /registerPlugin\(UpdatePlugin\.class\)/)
  assert.match(activity, /UpdateManager\.start\(this\)/)
  assert.match(activity, /UpdateManager\.attach\(this\)/)
  assert.match(activity, /UpdateManager\.detach\(this\)/)
  assert.match(activity, /UpdateManager\.promptIfReady\(this\)/)
  const manifest = readFileSync(new URL("AndroidManifest.xml", ANDROID), "utf8")
  assert.match(manifest, /android\.permission\.REQUEST_INSTALL_PACKAGES/)
  const paths = readFileSync(new URL("res/xml/file_paths.xml", ANDROID), "utf8")
  assert.match(paths, /<files-path name="updates" path="updates\/" \/>/)
  const manager = readFileSync(new URL("UpdateManager.kt", NATIVE), "utf8")
  assert.match(manager, /application\/vnd\.android\.package-archive/)
  assert.match(manager, /Settings\.ACTION_MANAGE_UNKNOWN_APP_SOURCES/)
  assert.match(manager, /private const val KEY_DEVELOPER = "developer"/, "Developer settings is mirrored")
  assert.match(manager, /fun activeChannel\(context: Context\): UpdateChannel/, "checks use the active channel")
  assert.match(manager, /readFeed\(activeChannel\(context\)\.feed\(\)\)/, "a check reads the active channel's feed")
  assert.match(manager, /fun setDeveloper\(context: Context, on: Boolean\)/, "the plugin can mirror the flag")
  const rules = readFileSync(new URL("UpdateRules.kt", NATIVE), "utf8")
  assert.ok(rules.includes(`"${FEED}"`), "Stable reads the feed the release publishes")
  assert.ok(rules.includes(`"${LATEST_FEED}"`), "Dev reads the feed the merge publishes")
  assert.match(rules, /fun active\(word: String\?, developer: Boolean\): UpdateChannel/)
  assert.match(rules, /if \(developer\) stored\(word\) else STABLE/, "hidden Developer settings follows Stable")
})

test("the Settings row asks the shared updates module, not a Mac-only one", () => {
  const row = readFileSync(
    new URL("../src/components/update-channel-row.tsx", import.meta.url),
    "utf8",
  )
  assert.match(row, /from "@\/lib\/updates"/)
  assert.doesNotMatch(row, /Capacitor\.isNativePlatform\(\)/)
  assert.ok(row.includes('"Check & install app updates"'))
  assert.ok(row.includes("useDeveloperShown"))
  assert.ok(row.includes('title: "Dev"'))
})

test("the Android page bridge reads the platform once, through the app's own rule", () => {
  const updates = readFileSync(new URL("../src/lib/updates.ts", import.meta.url), "utf8")
  assert.match(updates, /import \{ isNative \} from "\.\/platform\.ts"/)
  assert.doesNotMatch(updates, /Capacitor\.isNativePlatform\(\)/)
})

test("the hubs mirror Developer settings to the updater so Dev is active only while it is on", () => {
  const hook = readFileSync(
    new URL("../src/lib/use-updates-mirror.ts", import.meta.url),
    "utf8",
  )
  assert.match(hook, /developerShown\(await getSettings\(\)\)/)
  assert.match(hook, /void setUpdateDeveloper\(developer\)/)
  for (const hub of ["bot-hub.tsx", "lineup-hub.tsx"]) {
    const source = readFileSync(new URL(`../src/screens/${hub}`, import.meta.url), "utf8")
    assert.match(source, /useUpdatesMirror\(\)/, `${hub} runs the updater mirror`)
  }
  const desktop = readFileSync(new URL("../src/lib/desktop.ts", import.meta.url), "utf8")
  assert.match(desktop, /invoke\("set_update_developer", \{ on \}\)/)
})

test("a channel switch clears on the updater's own thread, and a failed launch keeps the build", () => {
  const manager = readFileSync(new URL("UpdateManager.kt", NATIVE), "utf8")
  const start = manager.indexOf("fun setChannel")
  const end = manager.indexOf("/** Checks the picked channel now")
  assert.ok(start >= 0 && end > start, "setChannel is where the check finds it")
  const switching = manager.slice(start, end)
  assert.match(switching, /submitCheck\(/, "the switch is queued on the single check thread")
  assert.doesNotMatch(
    switching,
    /clearPending\(/,
    "the caller's thread must not clear a pending build while a check holds it",
  )
  assert.match(manager, /private fun clearUpdates\(context: Context\)/, "a switch sweeps the channel's files")
  assert.match(manager, /private fun launch\(activity: Activity, intent: Intent\): Boolean/)
  assert.match(
    manager,
    /if \(!launch\(activity, installIntent\)\) return\s+clearPending\(activity, deleteFile = false\)/,
    "pending stays when the installer cannot start",
  )
})
