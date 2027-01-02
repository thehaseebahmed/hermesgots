//   node --test .github/scripts/release.test.mjs      (from the repository root)
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import { compareVersions, versionParts } from "../../app/src/lib/version-compare.ts"
import { decideRelease, releaseTags } from "./release.mjs"
import { workflows } from "./workflows.mjs"

const SCRIPT = fileURLToPath(new URL("./release.mjs", import.meta.url))

/** A repository state that cuts v0.2.0, for a test to spoil in one place. */
function state(over = {}) {
  return {
    tags: ["v0.1.0-beta"],
    commit: "0123456789abcdef0123456789abcdef01234567",
    commitsSince: 4,
    pluginMoved: false,
    appVersion: "0.2.0",
    pluginVersion: "0.47.0",
    minPluginVersion: "0.42.0",
    previous: { tag: "v0.1.0-beta", pluginVersion: "0.47.0" },
    siteUrl: "https://hermesgots.dev",
    ...over,
  }
}

/** The first release: no tag before it, so everything in it is new. */
const first = (over = {}) =>
  state({
    tags: ["latest"],
    previous: null,
    commitsSince: null,
    pluginMoved: true,
    appVersion: "0.1.0-beta",
    ...over,
  })

describe("the release decision", () => {
  it("names the release after the app's version", () => {
    const decision = decideRelease(state())
    assert.equal(decision.ok, true, decision.reason)
    assert.equal(decision.tag, "v0.2.0")
  })

  it("cuts the first release as v0.1.0-beta", () => {
    const decision = decideRelease(first())
    assert.equal(decision.ok, true, decision.reason)
    assert.equal(decision.tag, "v0.1.0-beta")
    assert.match(decision.notes, /first release/i)
  })

  it("refuses a version that is already a release, saying what to bump", () => {
    const decision = decideRelease(state({ appVersion: "0.1.0-beta" }))
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /v0\.1\.0-beta is already a release/)
    assert.match(decision.reason, /app\/package\.json/)
    assert.match(decision.reason, /never moved/)
  })

  it("refuses an app version that went backwards", () => {
    const previous = { tag: "v0.3.0", pluginVersion: "0.47.0" }
    const decision = decideRelease(state({ tags: ["v0.3.0"], previous }))
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /backwards/)
    assert.match(decision.reason, /v0\.3\.0/)
  })

  it("refuses an app version that can't name a release", () => {
    for (const appVersion of ["not-a-version", "0.2", "v0.2.0", " 0.2.0", "", undefined]) {
      const decision = decideRelease(state({ appVersion }))
      assert.equal(decision.ok, false, String(appVersion))
      assert.match(decision.reason, /app\/package\.json/)
    }
  })

  it("refuses a plugin that moved without its version", () => {
    const decision = decideRelease(state({ pluginMoved: true }))
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /plugin\/plugin\.yaml/)
    assert.match(decision.reason, /bump it/)
  })

  it("refuses a plugin version that went backwards", () => {
    const decision = decideRelease(state({ pluginMoved: true, pluginVersion: "0.46.0" }))
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /backwards/)
  })

  it("refuses a plugin version nothing can read, now or in the last release", () => {
    const now = decideRelease(state({ pluginMoved: true, pluginVersion: "unknown" }))
    assert.equal(now.ok, false)
    assert.match(now.reason, /plugin\/plugin\.yaml/)

    const previous = { tag: "v0.1.0-beta", pluginVersion: "unknown" }
    const before = decideRelease(state({ pluginMoved: true, previous }))
    assert.equal(before.ok, false)
    assert.match(before.reason, /can't read/)
  })

  it("refuses an app that needs a newer plugin than the release carries", () => {
    const decision = decideRelease(state({ minPluginVersion: "0.52.0" }))
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /0\.52\.0/)
    assert.match(decision.reason, /0\.47\.0/)
    assert.match(decision.reason, /MIN_PLUGIN_VERSION/)
  })
})

describe("the release's notes", () => {
  const row = (notes, name) => notes.split("\n").find((line) => line.startsWith(`| ${name} |`))

  it("name the release, its commit and its versions", () => {
    const { notes } = decideRelease(state())
    assert.match(notes, /^# v0\.2\.0$/m)
    assert.match(notes, /From `0123456` on/)
    assert.match(notes, /4 commits after the last release, v0\.1\.0-beta/)
    assert.match(notes, /0\.47\.0/)
    assert.match(notes, /0\.42\.0/)
    assert.match(notes, /hermesgots\.dev/)
  })

  it("leave out how to run a workflow again, which is the maintainer's to know", () => {
    assert.doesNotMatch(decideRelease(state()).notes, /gh workflow run/)
  })

  it("install the plugin at the full commit, the only --ref Hermes takes", () => {
    const { notes } = decideRelease(state())
    const install = notes.split("\n").find((line) => line.startsWith("hermes plugins install"))
    assert.match(install, / --ref 0123456789abcdef0123456789abcdef01234567$/)
  })

  it("name every platform's file", () => {
    const { notes } = decideRelease(state())
    assert.match(row(notes, "Android"), /installs over any older build/)
    assert.match(row(notes, "Mac"), /dmg/)
    assert.match(row(notes, "Windows"), /setup executable/)
  })

  it("say whether the plugin is new in this release", () => {
    const still = decideRelease(state())
    assert.match(row(still.notes, "Plugin"), /unchanged since v0\.1\.0-beta/)
    const moved = decideRelease(state({ pluginMoved: true, pluginVersion: "0.48.0" }))
    assert.match(row(moved.notes, "Plugin"), /new in this release/)
  })
})

describe("the tags a release is measured from", () => {
  it("counts version tags only, oldest first", () => {
    assert.deepEqual(
      releaseTags(["v0.10.0", "latest", "v0.2.0", "cli-v0.3.0", "v0.2.0-beta", "0.4.0", "nightly"]),
      ["v0.2.0-beta", "v0.2.0", "v0.10.0"],
    )
  })
})

describe("the order versions compare in", () => {
  const order = (one, other) => compareVersions(one, other)

  it("orders the versions the app's own test orders", () => {
    assert.ok(order("1.2.4-beta.1", "1.2.3") > 0)
    assert.equal(order("1.2.3-beta.2", "1.2.3"), -1, "1.2.3-beta.2 < 1.2.3")
    assert.equal(order("1.2.3", "1.2.4-beta.1"), -1, "1.2.3 < 1.2.4-beta.1")
    assert.ok(order("1.2.3-beta.2", "1.2.3-beta.1") > 0)
    assert.ok(order("1.2.3-beta.1", "1.2.3-beta") > 0)
    assert.ok(order("0.1.0", "0.1.0-beta") > 0)
    assert.ok(order("1.0.100", "1.0.99") > 0, "compared as numbers, not text")
    assert.equal(order("0.2.0", "0.2.0"), 0)
  })

  it("orders word prereleases by the word, not by the number after it", () => {
    assert.ok(order("1.2.3-rc.1", "1.2.3-beta.5") > 0)
    assert.equal(order("1.0.0-beta", "1.0.0-beta.2"), -1, "a shorter set is lower")
    assert.equal(order("1.0.0-alpha", "1.0.0-beta"), -1, "two words are not equal")
  })

  it("reads a version's parts, and nothing from one that isn't a version", () => {
    assert.deepEqual(versionParts("0.1.0-beta"), [0, 1, 0])
    assert.deepEqual(versionParts("v1.2.3"), [1, 2, 3])
    assert.equal(versionParts("1.2.3.4"), null)
    assert.equal(versionParts("nonsense"), null)
    assert.equal(order("nonsense", "1.2.3"), null)
  })
})

/** A throwaway repository: a release at v0.1.0, one at v0.2.0, and a plugin bump after them. */
function repository({ appVersion = "0.3.0", floor = "0.42.0" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "release-"))
  const run = (...args) => execFileSync(args[0], args.slice(1), { cwd: dir, encoding: "utf8" })
  run("git", "init", "-q")
  run("git", "config", "user.name", "release test")
  run("git", "config", "user.email", "release@example.com")
  mkdirSync(join(dir, "app/src/lib"), { recursive: true })
  mkdirSync(join(dir, "plugin"), { recursive: true })
  if (floor)
    writeFileSync(
      join(dir, "app/src/lib/plugin-version.ts"),
      `export const MIN_PLUGIN_VERSION = "${floor}"\n`,
    )
  const commit = (app, plugin) => {
    writeFileSync(join(dir, "app/package.json"), JSON.stringify({ version: app }))
    writeFileSync(join(dir, "plugin/plugin.yaml"), `version: "${plugin}"\n`)
    run("git", "add", "-A")
    run("git", "commit", "-qm", `${app} ${plugin}`)
  }
  commit("0.1.0", "0.47.0")
  run("git", "tag", "v0.1.0")
  commit("0.2.0", "0.48.0")
  run("git", "tag", "v0.2.0")
  commit(appVersion, "0.49.0")
  return { dir, run }
}

/** One run of the script in `cwd`: its exit code, what it printed, and the outputs a workflow reads. */
function cli(cwd, ...args) {
  const file = join(cwd, "github-output.txt")
  writeFileSync(file, "")
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ["--experimental-strip-types", SCRIPT, ...args],
    { cwd, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: file, GITHUB_STEP_SUMMARY: "" } },
  )
  return { status, stdout, stderr, outputs: readFileSync(file, "utf8") }
}

describe("the CLI", () => {
  it("cuts the app's version and writes the outputs the workflow reads", () => {
    const { status, stderr, outputs } = cli(repository().dir, "decide")
    assert.equal(status, 0, stderr)
    assert.equal(outputs, "tag=v0.3.0\n")
  })

  it("cuts a first release where the only tag is the rolling one", () => {
    const { dir, run } = repository({ appVersion: "0.1.0-beta" })
    run("git", "tag", "-d", "v0.1.0", "v0.2.0")
    run("git", "tag", "latest")
    const { status, stdout, stderr, outputs } = cli(dir, "decide")
    assert.equal(status, 0, stderr)
    assert.equal(outputs, "tag=v0.1.0-beta\n")
    assert.match(stdout, /first release/)
  })

  it("fails a version that is already a release, and names no tag", () => {
    const { status, stderr, outputs } = cli(repository({ appVersion: "0.2.0" }).dir, "decide")
    assert.equal(status, 1)
    assert.match(stderr, /already a release/)
    assert.equal(outputs, "")
  })

  it("fails a version older than the newest release", () => {
    const { status, stderr } = cli(repository({ appVersion: "0.1.5" }).dir, "decide")
    assert.equal(status, 1)
    assert.match(stderr, /backwards/)
  })

  it("refuses to decide when the app's plugin floor cannot be read", () => {
    const { status, stderr } = cli(repository({ floor: null }).dir, "decide")
    assert.equal(status, 1)
    assert.match(stderr, /plugin-version\.ts cannot be read/)
  })

  it("describes a release tag by the version it carries", () => {
    const { status, stderr, outputs } = cli(repository().dir, "describe", "--tag", "v0.1.0")
    assert.equal(status, 0, stderr)
    assert.equal(outputs, "tag=v0.1.0\napp_version=0.1.0\n")
  })

  it("describes the release on the head commit when no tag is named", () => {
    const { dir, run } = repository()
    run("git", "tag", "v0.3.0")
    run("git", "tag", "latest")
    const { status, stderr, outputs } = cli(dir, "describe")
    assert.equal(status, 0, stderr)
    assert.equal(outputs, "tag=v0.3.0\napp_version=0.3.0\n")
  })

  it("refuses to describe a head commit with no release on it", () => {
    const { status, stderr, outputs } = cli(repository().dir, "describe")
    assert.equal(status, 1)
    assert.match(stderr, /no release tag/)
    assert.equal(outputs, "")
  })

  it("refuses to describe a tag that isn't here, isn't a release, or isn't its app's version", () => {
    const { dir, run } = repository()
    run("git", "tag", "nightly")
    run("git", "tag", "v0.9.0")
    for (const tag of ["v0.4.0", "nightly", "v0.9.0"]) {
      const { status, stderr, outputs } = cli(dir, "describe", "--tag", tag)
      assert.equal(status, 1, tag)
      assert.match(stderr, new RegExp(tag.replaceAll(".", "\\.")))
      assert.equal(outputs, "", tag)
    }
  })
})

describe("the workflows a release runs", () => {
  const code = (name) => workflows().find((workflow) => workflow.name === name).code

  it("leave what a release tag looks like to the release script", () => {
    for (const workflow of workflows())
      assert.doesNotMatch(workflow.code, /\[0-9\]\{4\}/, `${workflow.name} looks for a dated tag`)
    for (const name of ["android-release.yml", "macos-release.yml"])
      assert.match(code(name), /release\.mjs describe/, name)
  })

  it("publish a full release, since the Mac's Stable feed is never a pre-release's", () => {
    assert.match(code("release.yml"), /gh release create/)
    assert.doesNotMatch(code("release.yml"), /--prerelease|--draft/)
  })

  it("publish the app everywhere it ships", () => {
    for (const name of ["deploy", "android-release", "macos-release", "windows"])
      assert.match(code("release.yml"), new RegExp(`gh workflow run ${name}\\.yml --ref "\\$TAG"`))
  })

  it("refresh LLMBenchmark's payload before the tag, without a key", () => {
    const release = code("release.yml")
    const refresh = release.indexOf("scripts/build-rankings.mjs")
    assert.ok(refresh > -1, "release.yml refreshes the shipped rankings payload")
    assert.ok(refresh < release.indexOf("git tag -a"), "the refresh commits before the tag")
    assert.match(release, /node --experimental-strip-types app\/scripts\/build-rankings\.mjs/)
    assert.doesNotMatch(release, /BENCHLM_DATA_KEY/, "the public rankings source needs no key")
    assert.doesNotMatch(release, /BENCHLM/, "release.yml no longer names BenchLM")
  })
})

describe("the weekly rankings job", () => {
  const rankings = workflows().find((workflow) => workflow.name === "rankings-match.yml").code

  it("keeps the weekly schedule and manual dispatch", () => {
    assert.ok(workflows().some((workflow) => workflow.name === "rankings-match.yml"))
    assert.equal(workflows().some((workflow) => workflow.name === "benchlm-match.yml"), false)
    assert.match(rankings, /schedule:/)
    assert.match(rankings, /cron: "0 3 \* \* 1"/)
    assert.match(rankings, /workflow_dispatch:/)
  })

  it("refreshes the rankings without a key and commits what moved", () => {
    assert.match(rankings, /node --experimental-strip-types scripts\/build-rankings\.mjs/)
    assert.doesNotMatch(rankings, /BENCHLM_DATA_KEY/, "the public rankings source needs no key")
    assert.doesNotMatch(rankings, /BENCHLM/, "the weekly job no longer names BenchLM")
    assert.match(rankings, /git add app\/src\/lib\/rankings-data\.ts/)
    assert.match(rankings, /git push/)
  })

  it("runs the coverage check and reports it without gating on unranked models", () => {
    assert.match(
      rankings,
      /scripts\/check-benchlm-matches\.mjs --report "\$RUNNER_TEMP\/rankings-report\.json"/,
    )
    assert.match(rankings, /GITHUB_STEP_SUMMARY|core\.summary/)
    assert.doesNotMatch(rankings, /benchlm-known-gaps/, "the old gap list is gone")
    assert.doesNotMatch(rankings, /if: steps\.check\.outcome == 'failure'.*\n.*coverage/i)
  })
})
