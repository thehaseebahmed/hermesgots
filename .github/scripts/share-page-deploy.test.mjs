//   node --test .github/scripts/share-page-deploy.test.mjs      (from the repository root)
//
// The share page's deploy is one call for both kinds, so both are driven here through a stub `npx`
// that records what it was handed and where: production publishes and a merge stages, and neither
// runs at all without the share site.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"

const SCRIPT = fileURLToPath(new URL("./share-page-deploy.sh", import.meta.url))
const worlds = []
after(() => {
  for (const dir of worlds) rmSync(dir, { recursive: true, force: true })
})

/**
 * The directory a run's world goes in: one whose files can be executed, since the stub `npx` runs
 * through `PATH`. A sandbox whose `/tmp` is noexec is not a broken test, so the repository's own git
 * directory is the last resort — a checkout is executable, and scratch there never shows in
 * `git status`. Memoised, because the answer cannot change mid-run.
 */
let base
function scratchBase() {
  if (base) return base
  const gitDir = execFileSync("git", ["rev-parse", "--git-dir"], {
    cwd: fileURLToPath(new URL("../..", import.meta.url)),
    encoding: "utf8",
  }).trim()
  const tried = []
  for (const dir of [process.env.RUNNER_TEMP, tmpdir(), join(gitDir, "share-page-deploy-test")]) {
    if (!dir) continue
    const probe = join(dir, `probe-${process.pid}`)
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(probe, "#!/bin/sh\nexit 0\n")
      chmodSync(probe, 0o755)
      execFileSync(probe)
      base = dir
      return base
    } catch {
      tried.push(dir)
    } finally {
      rmSync(probe, { force: true })
    }
  }
  throw new Error(`no exec-capable directory for the stub (tried ${tried.join(", ")})`)
}

/** A run's world: a built page, a stub `npx` first on `PATH`, and nothing else a caller exported. */
function world() {
  const dir = mkdtempSync(join(scratchBase(), "share-page-deploy-"))
  worlds.push(dir)
  const bin = join(dir, "bin")
  const page = join(dir, "share", "dist")
  mkdirSync(bin)
  mkdirSync(page, { recursive: true })
  writeFileSync(join(page, "share.html"), "<html></html>")
  const argv = join(dir, "npx-argv.txt")
  const cwd = join(dir, "npx-cwd.txt")
  writeFileSync(
    join(bin, "npx"),
    [
      "#!/usr/bin/env bash",
      'printf \'%s\\n\' "$@" > "$NPX_ARGV"',
      'pwd > "$NPX_CWD"',
      "exit 0",
      "",
    ].join("\n"),
  )
  chmodSync(join(bin, "npx"), 0o755)
  const env = {
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    HOME: process.env.HOME,
    NPX_ARGV: argv,
    NPX_CWD: cwd,
  }
  const run = (args, vars = {}) => {
    let failure
    let said = ""
    try {
      said = execFileSync("bash", [SCRIPT, ...args], {
        cwd: dir,
        env: { ...env, ...vars },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      })
    } catch (error) {
      failure = error
      said = `${error.stdout ?? ""}${error.stderr ?? ""}`
    }
    return {
      failed: Boolean(failure),
      status: failure?.status,
      said,
      argv: existsSync(argv) ? readFileSync(argv, "utf8").split("\n").filter(Boolean) : null,
      cwd: existsSync(cwd) ? readFileSync(cwd, "utf8").trim() : null,
      page,
    }
  }
  return { dir, page, run }
}

const deployed = (result) => {
  assert.equal(result.failed, false, result.said)
  return result.argv
}

test("production publishes the page, with the pin both kinds hold", () => {
  const { run, page } = world()
  const argv = deployed(run(["production", page], { NETLIFY_SITE_ID: "share-site", GITHUB_SHA: "abc123" }))
  assert.deepEqual(argv.slice(0, 2), ["--yes", "netlify-cli@27.12.0"])
  assert.deepEqual(argv.slice(2, 4), ["deploy", "--dir=."])
  assert.ok(argv.includes("--prod"), argv.join(" "))
  assert.ok(argv.includes("--no-build"), argv.join(" "))
  assert.equal(argv[argv.indexOf("--message") + 1], "abc123 share page")
})

test("a merge stages the same page under the candidate alias, and publishes nothing", () => {
  const { run, page } = world()
  const argv = deployed(run(["candidate", page], { NETLIFY_SITE_ID: "share-site", GITHUB_SHA: "abc123" }))
  assert.deepEqual(argv.slice(0, 2), ["--yes", "netlify-cli@27.12.0"])
  assert.ok(argv.includes("--no-build"), argv.join(" "))
  assert.equal(argv[argv.indexOf("--alias") + 1], "candidate")
  assert.ok(!argv.includes("--prod"), "a staging deploy must not publish")
  assert.equal(argv[argv.indexOf("--message") + 1], "abc123 share page candidate")
})

test("the CLI runs in the page's own directory, outside the checkout", () => {
  const { run, page } = world()
  const result = run(["candidate", page], { NETLIFY_SITE_ID: "share-site", GITHUB_SHA: "abc123" })
  deployed(result)
  // mkdtemp may hand back a symlinked path (`/var` for `/private/var`), so the page's own name is
  // what is compared: the CLI must not be in the checkout it was called from.
  assert.ok(result.cwd.endsWith("/share/dist"), result.cwd)
})

test("neither kind runs without the share site, and says which secret is missing", () => {
  for (const kind of ["production", "candidate"]) {
    const { run, page } = world()
    const result = run([kind, page])
    assert.equal(result.failed, true)
    assert.equal(result.status, 1)
    assert.match(result.said, /NETLIFY_SHARE_SITE_ID/)
    assert.equal(result.argv, null, "the CLI must not be reached")
  }
})

test("a kind it doesn't have, or a directory with no page, is a usage error", () => {
  const { run, page, dir } = world()
  for (const [args, said] of [
    [[], /production\|candidate/],
    [["preview", page], /production\|candidate/],
    [["candidate", join(dir, "nothing")], /no built page/],
  ]) {
    const result = run(args, { NETLIFY_SITE_ID: "share-site", GITHUB_SHA: "abc123" })
    assert.equal(result.failed, true)
    assert.equal(result.status, 2, result.said)
    assert.match(result.said, said)
  }
})
