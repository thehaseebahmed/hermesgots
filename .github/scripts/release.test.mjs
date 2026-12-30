//   node --test .github/scripts/release.test.mjs      (from the repository root)
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import { compareVersions, versionParts } from "../../app-next/src/lib/version-compare.ts"
import { decideRelease, previousRelease, releaseTags, shippedPaths } from "./release.mjs"

const SCRIPT = fileURLToPath(new URL("./release.mjs", import.meta.url))

/** A repository state that cuts v2026.09.17, for a test to spoil in one place. */
function state(over = {}) {
  return {
    date: "2026.09.17",
    today: "2026.09.17",
    tags: ["v2026.09.10"],
    commit: "abc1234",
    commitsSince: 4,
    moved: { app: true, plugin: false },
    appVersion: "0.2.0",
    pluginVersion: "0.47.0",
    minPluginVersion: "0.42.0",
    previous: { tag: "v2026.09.10", appVersion: "0.1.0-beta", pluginVersion: "0.47.0" },
    siteUrl: "https://hermesgots.dev",
    ...over,
  }
}

describe("the release decision", () => {
  it("cuts the date the repository moved at", () => {
    const decision = decideRelease(state())
    assert.equal(decision.ok, true)
    assert.equal(decision.tag, "v2026.09.17")
    assert.deepEqual(decision.moved, { app: true, plugin: false })
  })

  it("refuses a date that is not shaped like one", () => {
    for (const date of ["2026-09-17", "2026.9.7", "17.09.2026", "", "today"]) {
      const decision = decideRelease(state({ date }))
      assert.equal(decision.ok, false, date)
      assert.match(decision.reason, /2026\.09\.17/)
    }
  })

  it("refuses a date no calendar has", () => {
    const decision = decideRelease(state({ date: "2026.02.31" }))
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /not a day any calendar has/)
  })

  it("refuses a date in the future", () => {
    const decision = decideRelease(state({ date: "2026.09.18" }))
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /future/)
  })

  it("refuses a date that is already a release", () => {
    const decision = decideRelease(state({ tags: ["v2026.09.10", "v2026.09.17"] }))
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /v2026\.09\.17/)
    assert.match(decision.reason, /never moved/)
  })

  it("refuses a date nothing moved at, naming the release before it", () => {
    const decision = decideRelease(state({ moved: { app: false, plugin: false } }))
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /nothing to release/i)
    assert.match(decision.reason, /v2026\.09\.10/)
  })

  it("refuses an app that moved without its version", () => {
    const decision = decideRelease(state({ appVersion: "0.1.0-beta" }))
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /app-next\/package\.json/)
    assert.match(decision.reason, /0\.1\.0-beta/)
  })

  it("refuses an app version that went backwards", () => {
    const decision = decideRelease(
      state({ appVersion: "0.1.0", previous: { ...state().previous, appVersion: "0.3.0" } }),
    )
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /backwards/)
    assert.match(decision.reason, /older than the one before it/)
  })

  it("reads a word prerelease the way the app does, not by its trailing number", () => {
    const forward = decideRelease(
      state({
        appVersion: "1.2.3-rc.1",
        previous: { ...state().previous, appVersion: "1.2.3-beta.5" },
      }),
    )
    assert.equal(forward.ok, true, forward.reason)

    const backward = decideRelease(
      state({
        appVersion: "1.2.3-beta.5",
        previous: { ...state().previous, appVersion: "1.2.3-rc.1" },
      }),
    )
    assert.equal(backward.ok, false)
    assert.match(backward.reason, /backwards/)
  })

  it("refuses a release whose previous version it cannot read", () => {
    const decision = decideRelease(
      state({ previous: { ...state().previous, appVersion: "unknown" } }),
    )
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /can't read/)
  })

  it("refuses a version nothing can read, rather than passing the check silently", () => {
    const app = decideRelease(state({ appVersion: "not-a-version" }))
    assert.equal(app.ok, false)
    assert.match(app.reason, /app-next\/package\.json/)

    const plugin = decideRelease(
      state({ moved: { app: false, plugin: true }, pluginVersion: "unknown" }),
    )
    assert.equal(plugin.ok, false)
    assert.match(plugin.reason, /plugin\/plugin\.yaml/)
  })

  it("refuses a plugin that moved without its version", () => {
    const decision = decideRelease(
      state({ moved: { app: false, plugin: true }, pluginVersion: "0.47.0" }),
    )
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /plugin\/plugin\.yaml/)
  })

  it("refuses an app that needs a newer plugin than the release carries", () => {
    const decision = decideRelease(state({ minPluginVersion: "0.52.0" }))
    assert.equal(decision.ok, false)
    assert.match(decision.reason, /0\.52\.0/)
    assert.match(decision.reason, /0\.47\.0/)
    assert.match(decision.reason, /MIN_PLUGIN_VERSION/)
  })

  it("cuts a plugin-only release, and says the app was left alone", () => {
    const decision = decideRelease(
      state({
        moved: { app: false, plugin: true },
        appVersion: "0.1.0-beta",
        pluginVersion: "0.48.0",
      }),
    )
    assert.equal(decision.ok, true)
    assert.deepEqual(decision.moved, { app: false, plugin: true })
    assert.match(decision.notes, /plugin\/plugin\.yaml|0\.48\.0/)
    assert.match(decision.notes, /--ref v2026\.09\.17/)
    assert.doesNotMatch(decision.notes, /promote=true/)
  })

  it("cuts the first release, where everything has moved", () => {
    const decision = decideRelease(
      state({
        tags: [],
        previous: null,
        commitsSince: null,
        moved: { app: true, plugin: true },
        pluginVersion: "0.48.0",
      }),
    )
    assert.equal(decision.ok, true)
    assert.match(decision.notes, /first release/i)
  })

  it("writes notes that name the release, its commit, its versions and how to recover", () => {
    const decision = decideRelease(state())
    assert.equal(decision.ok, true)
    assert.match(decision.notes, /v2026\.09\.17/)
    assert.match(decision.notes, /abc1234/)
    assert.match(decision.notes, /0\.2\.0/)
    assert.match(decision.notes, /0\.47\.0/)
    assert.match(decision.notes, /0\.42\.0/)
    assert.match(decision.notes, /--ref v2026\.09\.17/)
    assert.match(decision.notes, /gh workflow run deploy\.yml --ref v2026\.09\.17 -f promote=true/)
    assert.match(decision.notes, /hermesgots\.dev/)
  })

  it("says the APK installs over any older build, and names no code", () => {
    const decision = decideRelease(state())
    assert.equal(decision.ok, true)
    const row = decision.notes.split("\n").find((line) => line.startsWith("| Android |"))
    assert.match(row, /installs over any older build/)
    assert.doesNotMatch(decision.notes, /version code/i)
  })

  it("names the Mac build when the app moved, and the carried feed when it didn't", () => {
    const moved = decideRelease(state())
    const mac = moved.notes.split("\n").find((line) => line.startsWith("| Mac |"))
    assert.match(mac, /dmg/)
    const still = decideRelease(
      state({ moved: { app: false, plugin: true }, appVersion: "0.1.0-beta", pluginVersion: "0.48.0" }),
    )
    assert.equal(still.ok, true, still.reason)
    const app = still.notes.split("\n").find((line) => line.startsWith("| App |"))
    assert.match(app, /no Mac build/)
    assert.match(app, /carried forward/)
    assert.equal(still.notes.split("\n").find((line) => line.startsWith("| Mac |")), undefined)
  })

  it("names the Windows installer when the app moved, and no row when it didn't", () => {
    const moved = decideRelease(state())
    assert.equal(moved.ok, true, moved.reason)
    const windows = moved.notes.split("\n").find((line) => line.startsWith("| Windows |"))
    assert.match(windows, /setup executable/)
    assert.match(windows, /attached below/)
    const still = decideRelease(
      state({ moved: { app: false, plugin: true }, appVersion: "0.1.0-beta", pluginVersion: "0.48.0" }),
    )
    assert.equal(still.ok, true, still.reason)
    const app = still.notes.split("\n").find((line) => line.startsWith("| App |"))
    assert.match(app, /no Windows installer/)
    assert.equal(still.notes.split("\n").find((line) => line.startsWith("| Windows |")), undefined)
  })
})

describe("what a release ships", () => {
  it("ships the app for the app", () => {
    assert.deepEqual(shippedPaths(["app-next/src/lib/chat.ts"]), { app: true, plugin: false })
    assert.deepEqual(shippedPaths(["app-next/android/app/build.gradle"]), { app: true, plugin: false })
  })

  it("ships the plugin for the plugin", () => {
    assert.deepEqual(shippedPaths(["plugin/plugin.yaml"]), { app: false, plugin: true })
    assert.deepEqual(shippedPaths(["app-next/package.json", "plugin/community.py"]), {
      app: true,
      plugin: true,
    })
  })

  it("ships nothing for documentation, the website, the CI or the site config", () => {
    const nothing = { app: false, plugin: false }
    assert.deepEqual(shippedPaths([]), nothing)
    assert.deepEqual(shippedPaths(["app/src/lib/chat.ts"]), nothing)
    assert.deepEqual(shippedPaths(["README.md"]), nothing)
    assert.deepEqual(shippedPaths(["docs/adr/0004-a-release-is-a-dated-tag-on-main.md"]), nothing)
    assert.deepEqual(shippedPaths(["website/src/pages/index.astro"]), nothing)
    assert.deepEqual(shippedPaths([".github/workflows/release.yml"]), nothing)
    // It belongs in the app's gates, which is where `changed-areas.sh` puts it — not in a release.
    assert.deepEqual(shippedPaths(["netlify.toml"]), nothing)
  })
})

describe("the tags a release is measured from", () => {
  it("counts dated tags only", () => {
    assert.deepEqual(releaseTags(["v2026.09.10", "v1.2.3", "nightly", "v2026.09.02"]), [
      "v2026.09.02",
      "v2026.09.10",
    ])
  })

  it("takes the newest dated tag before the one being cut", () => {
    const tags = ["v2026.09.10", "v2026.09.02", "v2026.08.20"]
    assert.equal(previousRelease(tags, "v2026.09.17"), "v2026.09.10")
    assert.equal(previousRelease(tags, "v2026.09.02"), "v2026.08.20")
    assert.equal(previousRelease(tags, "v2026.01.01"), null)
    assert.equal(previousRelease([], "v2026.01.01"), null)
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

/**
 * A throwaway repository: a release at v2026.09.16, a plugin-only release at v2026.09.17, and a plugin
 * bump after it that no date has been cut for yet.
 */
function repository({ appVersion = "0.2.0", floor = "0.42.0", previousHasApp = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "release-"))
  const run = (...args) => execFileSync(args[0], args.slice(1), { cwd: dir, encoding: "utf8" })
  run("git", "init", "-q")
  run("git", "config", "user.name", "release test")
  run("git", "config", "user.email", "release@example.com")
  mkdirSync(join(dir, "app-next/src/lib"), { recursive: true })
  mkdirSync(join(dir, "plugin"), { recursive: true })
  const app = () => {
    writeFileSync(join(dir, "app-next/package.json"), JSON.stringify({ version: appVersion }))
    if (floor)
      writeFileSync(join(dir, "app-next/src/lib/plugin-version.ts"), `export const MIN_PLUGIN_VERSION = "${floor}"\n`)
  }
  if (previousHasApp) app()
  const plugin = (version) =>
    writeFileSync(join(dir, "plugin/plugin.yaml"), `version: "${version}"\n`)
  const commit = (pluginVersion) => {
    plugin(pluginVersion)
    run("git", "add", "-A")
    run("git", "commit", "-qm", pluginVersion)
  }
  commit("0.47.0")
  run("git", "tag", "v2026.09.16")
  if (!previousHasApp) app()
  commit("0.48.0")
  run("git", "tag", "v2026.09.17")
  commit("0.49.0")
  return dir
}

describe("the CLI", () => {
  it("describes what a release tag moved, and the release before it", () => {
    const out = execFileSync(process.execPath, ["--experimental-strip-types", SCRIPT, "describe", "--tag", "v2026.09.17"], {
      cwd: repository(),
      encoding: "utf8",
    })
    assert.match(out, /^tag=v2026\.09\.17$/m)
    assert.match(out, /^previous=v2026\.09\.16$/m)
    assert.match(out, /^app=false$/m)
    assert.match(out, /^plugin=true$/m)
    assert.match(out, /^app_version=0\.2\.0$/m)
  })

  it("refuses a tag that moved the app whose version is not a version", () => {
    let failure
    try {
      execFileSync(
        process.execPath,
        ["--experimental-strip-types", SCRIPT, "describe", "--tag", "v2026.09.16"],
        { cwd: repository({ appVersion: "0.2" }), encoding: "utf8" },
      )
    } catch (error) {
      failure = error
    }
    assert.equal(failure?.status, 1)
    assert.match(String(failure?.stderr), /is not a version/)
  })

  it("still describes a plugin-only tag whose app version is not a version", () => {
    // No APK is built for a tag that didn't move the app, so its package.json names nothing a release
    // needs: refusing here would block a plugin release over a file nothing publishes.
    const out = execFileSync(
      process.execPath,
      ["--experimental-strip-types", SCRIPT, "describe", "--tag", "v2026.09.17"],
      { cwd: repository({ appVersion: "0.2" }), encoding: "utf8" },
    )
    assert.match(out, /^app=false$/m)
    assert.match(out, /^app_version=0\.2$/m)
  })

  it("refuses to decide when the app's plugin floor cannot be read", () => {
    let failure
    try {
      execFileSync(process.execPath, ["--experimental-strip-types", SCRIPT, "decide", "--date", "2026.09.18"], {
        cwd: repository({ floor: null }),
      })
    } catch (error) {
      failure = error
    }
    assert.equal(failure?.status, 1)
    assert.match(String(failure?.stderr), /plugin-version\.ts cannot be read/)
  })

  it("cuts a release whose previous tag predates app-next's package.json", () => {
    const dir = repository({ previousHasApp: false })
    const outputs = join(dir, "github-output.txt")
    execFileSync(process.execPath, ["--experimental-strip-types", SCRIPT, "decide", "--date", "2026.09.18"], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, GITHUB_OUTPUT: outputs },
    })
    const written = readFileSync(outputs, "utf8")
    assert.match(written, /^tag=v2026\.09\.18$/m)
    assert.match(written, /^plugin=true$/m)
  })

  it("cuts a date and writes the outputs the workflow reads", () => {
    const dir = repository()
    const outputs = join(dir, "github-output.txt")
    execFileSync(process.execPath, ["--experimental-strip-types", SCRIPT, "decide", "--date", "2026.09.18"], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, GITHUB_OUTPUT: outputs },
    })
    const written = readFileSync(outputs, "utf8")
    assert.match(written, /^tag=v2026\.09\.18$/m)
    assert.match(written, /^app=false$/m)
    assert.match(written, /^plugin=true$/m)
    assert.match(written, /^plugin_version=0\.49\.0$/m)
  })

  it("fails a date that is already a release, saying so", () => {
    let failure
    try {
      execFileSync(process.execPath, ["--experimental-strip-types", SCRIPT, "decide", "--date", "2026.09.17"], { cwd: repository() })
    } catch (error) {
      failure = error
    }
    assert.equal(failure?.status, 1)
    assert.match(String(failure?.stderr), /already a release/)
  })
})
