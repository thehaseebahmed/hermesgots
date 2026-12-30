//   node --test .github/scripts/publish-latest.test.mjs      (from the repository root)
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { after, describe, it } from "node:test"
import { fileURLToPath } from "node:url"

const SCRIPT = fileURLToPath(new URL("./publish-latest.sh", import.meta.url))
const MAC = "^(Gots_.*_universal\\.app\\.tar\\.gz(\\.sig)?|gots_.*_macos\\.dmg|Gots_latest_universal\\.dmg)$"
const ANDROID = "^gots_.*_android\\.apk$"

const worlds = []
after(() => worlds.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

/**
 * A `gh` that keeps the `latest` release's assets in a file and logs every call, so a run is judged
 * by what the release holds afterwards and the order the calls came in.
 */
function world(assets) {
  const dir = mkdtempSync(join(tmpdir(), "publish-latest-"))
  worlds.push(dir)
  const state = join(dir, "assets")
  writeFileSync(state, assets === null ? "" : assets.join("\n") + (assets.length ? "\n" : ""))
  if (assets === null) writeFileSync(join(dir, "missing"), "")
  const gh = join(dir, "gh")
  writeFileSync(
    gh,
    `#!/usr/bin/env bash
echo "$*" >> "${dir}/calls"
case "$1 $2" in
  "release view")
    [ -e "${dir}/missing" ] && exit 1
    if [ "$4" = --json ]; then cat "${state}"; fi ;;
  "release create") rm -f "${dir}/missing" ;;
  "release upload")
    name=$(basename "$4"); grep -vxF "$name" "${state}" > "${state}.new" || true
    echo "$name" >> "${state}.new"; mv "${state}.new" "${state}" ;;
  "release delete-asset")
    grep -vxF "$4" "${state}" > "${state}.new" || true; mv "${state}.new" "${state}" ;;
esac
`,
  )
  chmodSync(gh, 0o755)
  const run = (...args) =>
    execFileSync("bash", [SCRIPT, ...args], {
      env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}`, GITHUB_SHA: "abc123def" },
      encoding: "utf8",
    })
  const held = () => readFileSync(state, "utf8").split("\n").filter(Boolean).sort()
  const calls = () => readFileSync(join(dir, "calls"), "utf8").split("\n").filter(Boolean)
  return { run, held, calls, file: (name) => join(dir, name) }
}

describe("publish-latest.sh", () => {
  it("replaces one platform's previous build and leaves the other platform's files", () => {
    const w = world([
      "Gots_0.1.0-beta.main.149_universal.app.tar.gz",
      "Gots_0.1.0-beta.main.149_universal.app.tar.gz.sig",
      "gots_0.1.0-beta_111111_macos.dmg",
      "mac.json",
      "gots_0.1.0-beta_111111_android.apk",
    ])
    w.run("--prune", ANDROID, w.file("gots_0.1.0-beta_222222_android.apk"))
    assert.deepEqual(w.held(), [
      "Gots_0.1.0-beta.main.149_universal.app.tar.gz",
      "Gots_0.1.0-beta.main.149_universal.app.tar.gz.sig",
      "gots_0.1.0-beta_111111_macos.dmg",
      "gots_0.1.0-beta_222222_android.apk",
      "mac.json",
    ])
  })

  it("uploads in the order given, the feed last, before deleting anything", () => {
    const w = world(["Gots_latest_universal.dmg", "gots_0.1.0-beta_111111_android.apk"])
    const files = [
      "Gots_0.1.0-beta.main.150_universal.app.tar.gz",
      "Gots_0.1.0-beta.main.150_universal.app.tar.gz.sig",
      "gots_0.1.0-beta_222222_macos.dmg",
      "mac.json",
    ]
    w.run("--prune", MAC, ...files.map(w.file))
    const actions = w.calls().filter((call) => /^release (upload|delete-asset)/.test(call))
    assert.deepEqual(
      actions.map((call) => call.split(" ").slice(0, 2).join(" ") + " " + call.split(" ")[3].split("/").pop()),
      [...files.map((name) => `release upload ${name}`), "release delete-asset Gots_latest_universal.dmg"],
    )
    assert.ok(w.held().includes("gots_0.1.0-beta_111111_android.apk"))
  })

  it("makes the pre-release when there is none yet", () => {
    const w = world(null)
    w.run("--prune", ANDROID, w.file("gots_0.1.0-beta_222222_android.apk"))
    const create = w.calls().find((call) => call.startsWith("release create latest"))
    assert.ok(create, "no release create")
    assert.match(create, /--prerelease --latest=false --target abc123def/)
    assert.deepEqual(w.held(), ["gots_0.1.0-beta_222222_android.apk"])
  })

  it("refuses to run without a prune pattern or a file", () => {
    const w = world([])
    assert.throws(() => w.run(w.file("x.apk")), /prune pattern and at least one file/)
    assert.throws(() => w.run("--prune", ANDROID), /prune pattern and at least one file/)
  })
})
