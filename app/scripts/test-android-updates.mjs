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

const WORKFLOWS = new URL("../../.github/workflows/", import.meta.url)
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
  assert.match(workflow, /echo "name=\$version-\$sha" >> "\$GITHUB_OUTPUT"/)
  assert.match(workflow, /echo "code=\$code" >> "\$GITHUB_OUTPUT"/)
  assert.match(workflow, /name: \$\{\{ steps\.version\.outputs\.name \}\}/)
  assert.match(workflow, /code: \$\{\{ steps\.version\.outputs\.code \}\}/)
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
