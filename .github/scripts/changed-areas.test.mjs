//   node --test .github/scripts/changed-areas.test.mjs      (from the repository root)
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"

const SCRIPT = fileURLToPath(new URL("./changed-areas.sh", import.meta.url))

const ALL = ["app", "app-next", "plugin", "website", "native-next", "image", "ci"]

/** The areas the classifier reports for a repository whose second commit touches `paths`. */
function areasFor(paths) {
  const dir = mkdtempSync(join(tmpdir(), "areas-"))
  const run = (...args) => execFileSync(args[0], args.slice(1), { cwd: dir, encoding: "utf8" })
  const areas = (args) =>
    execFileSync("bash", [SCRIPT, ...args], { cwd: dir, encoding: "utf8" })
      .split("\n")
      .filter(Boolean)
  try {
    run("git", "init", "-q")
    run("git", "config", "user.name", "areas test")
    run("git", "config", "user.email", "areas@example.com")
    writeFileSync(join(dir, "seed"), "\n")
    run("git", "add", "-A")
    run("git", "commit", "-qm", "seed")
    if (paths === null) return areas(["no-such-a-commit", "HEAD"])
    for (const path of paths) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), "\n")
    }
    run("git", "add", "-A")
    run("git", "commit", "-qm", "change")
    return areas(["HEAD~1", "HEAD"])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe("what a diff touched", () => {
  it("runs everything when the base cannot be worked out at all", () => {
    assert.deepEqual(areasFor(null), ALL)
  })

  it("runs everything for a change to the CI itself", () => {
    assert.deepEqual(areasFor([".github/scripts/checks.sh"]), ALL)
  })

  it("runs the app for app source, and the plugin for the plugin", () => {
    assert.deepEqual(areasFor(["app/src/lib/chat.ts"]), ["app"])
    assert.deepEqual(areasFor(["plugin/plugin.yaml"]).sort(), ["ci", "plugin"])
  })

  it("runs the app's gates for the app, its Android project included", () => {
    assert.deepEqual(areasFor(["app-next/src/App.tsx"]), ["app-next"])
    assert.deepEqual(areasFor(["app-next/android/app/build.gradle"]), ["app-next", "native-next"])
    assert.deepEqual(areasFor(["app-next/capacitor.config.ts"]), ["app-next", "native-next"])
    assert.deepEqual(areasFor(["netlify.toml"]), ["app-next"])
  })

  it("runs the website for the site and for the wiki it is built from", () => {
    assert.deepEqual(areasFor(["website/src/pages/index.astro"]), ["website"])
    assert.deepEqual(areasFor(["docs/wiki/quick-start.md"]), ["website"])
  })

  it("runs nothing for a change no gate owns", () => {
    assert.deepEqual(areasFor(["docs/adr/0182-a-builds-version-code-is-when-it-was-built.md"]), [])
  })

  // A new top-level directory with no case is a diff that silently runs no job at all — the hook the
  // checks put in `.githooks/` is the one such path the checks themselves own.
  it("runs the CI's checks for the pre-commit hook", () => {
    assert.deepEqual(areasFor([".githooks/pre-commit"]), ["ci"])
  })

  // Every file the release gate reads has to run the CI too, or a change to it can change a release
  // verdict with nothing to catch it. The list is read out of the gate's own source, so a read added
  // there fails here until the classifier covers it.
  const reads = new Set(
    [
      ...readFileSync(new URL("./release.mjs", import.meta.url), "utf8").matchAll(
        /"(?:\.\.\/\.\.\/)?((?:app-next|app|plugin)\/[\w./-]+)"/g,
      ),
    ].map((match) => match[1]),
  )

  it("finds the files the release gate reads", () => {
    assert.ok(reads.size > 2, `read ${[...reads].join(", ")}`)
  })

  for (const path of reads) {
    it(`sends ${path}, which the release gate reads, to its own gates`, () => {
      const areas = areasFor([path])
      assert.ok(areas.includes("ci"), `${path} does not run the CI's tests (got ${areas.join(", ")})`)
      const own = path.startsWith("app-next/") ? "app-next" : path.startsWith("app/") ? "app" : "plugin"
      assert.ok(areas.includes(own), `${path} does not run its own area's gates (got ${areas.join(", ")})`)
    })
  }
})
