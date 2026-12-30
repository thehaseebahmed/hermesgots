//   node --test .github/scripts/website-deploy-summary.test.mjs      (from the repository root)
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { after, describe, it } from "node:test"
import { fileURLToPath } from "node:url"

const SCRIPT = fileURLToPath(new URL("./website-deploy-summary.sh", import.meta.url))

const SITE = JSON.stringify({
  name: "hermesgots-website",
  ssl_url: "https://hermesgots.dev/",
  admin_url: "https://app.netlify.com/sites/hermesgots-website/",
})

/** A gh answer to the comment lookup: no comments yet, or one comment carrying the marker. */
const NO_COMMENTS = "[]"
const MARKED_COMMENTS = JSON.stringify([{ id: 42, body: "old<!-- website-deploy-preview -->" }])

const worlds = []
after(() => {
  for (const dir of worlds) rmSync(dir, { recursive: true, force: true })
})

/**
 * The base a run's world goes in: a directory its stubs can be executed from, since they run through
 * `PATH`. Memoised, because the answer cannot change mid-run. A sandbox whose `/tmp` is noexec is not
 * a broken test, so the last resort is the repository's own git directory: the checkout is
 * executable by definition, and scratch there never appears in `git status`.
 */
let base
function scratchBase() {
  if (base) return base
  const tried = []
  const gitDir = execFileSync("git", ["rev-parse", "--git-dir"], {
    cwd: fileURLToPath(new URL("../..", import.meta.url)),
    encoding: "utf8",
  }).trim()
  for (const dir of [process.env.RUNNER_TEMP, tmpdir(), join(gitDir, "website-summary-test")]) {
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
  throw new Error(`no exec-capable directory for the stubs (tried ${tried.join(", ")})`)
}

/**
 * A summary run's world: a stub `npx` answering `api getSite` out of `$STUB_SITE`, and a stub `gh`
 * answering the comment lookup out of `$STUB_COMMENTS` while recording every call it sees — all in a
 * directory of their own, so no run reaches the network. `ghStatus` makes the upsert fail; entries in
 * `unset` are taken out of the environment, the way a wiring bug leaves them out.
 */
function world({ site = SITE, comments = NO_COMMENTS, ghStatus = 0, unset = [] } = {}) {
  const dir = mkdtempSync(join(scratchBase(), "website-summary-"))
  worlds.push(dir)
  const bin = join(dir, "bin")
  mkdirSync(bin)
  const summary = join(dir, "summary.md")
  writeFileSync(summary, "")
  const npxArgv = join(dir, "npx-argv.txt")
  const ghArgv = join(dir, "gh-argv.txt")
  writeFileSync(
    join(bin, "npx"),
    [
      "#!/usr/bin/env bash",
      "printf '%s\\n' \"$@\" > \"$NPX_ARGV\"",
      'for arg in "$@"; do',
      '  if [ "$arg" = getSite ]; then printf \'%s\' "$STUB_SITE"; fi',
      "done",
      "exit 0",
      "",
    ].join("\n"),
  )
  writeFileSync(
    join(bin, "gh"),
    [
      "#!/usr/bin/env bash",
      "printf '%s\\n' \"$@\" >> \"$GH_ARGV\"",
      'for arg in "$@"; do',
      '  if [ "$arg" = --slurp ]; then printf \'%s\' "$STUB_COMMENTS"; fi',
      "done",
      'exit "${GH_STATUS:-0}"',
      "",
    ].join("\n"),
  )
  writeFileSync(npxArgv, "")
  writeFileSync(ghArgv, "")
  chmodSync(join(bin, "npx"), 0o755)
  chmodSync(join(bin, "gh"), 0o755)

  const env = {
    ...process.env,
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    NPX_ARGV: npxArgv,
    GH_ARGV: ghArgv,
    STUB_SITE: site,
    STUB_COMMENTS: comments,
    GH_STATUS: String(ghStatus),
    GITHUB_STEP_SUMMARY: summary,
    GITHUB_REPOSITORY: "thehaseebahmed/hermesgots",
    NETLIFY_AUTH_TOKEN: "not a real token",
    NETLIFY_SITE_ID: "not a real site id",
    GITHUB_REF_NAME: "main",
    GITHUB_SHA: "a1b2c3d4e5f6a7b8",
    HEAD_SHA: "f6e5d4c3b2a1f0e9",
    PR_NUMBER: "42",
    GH_TOKEN: "not a real token",
  }
  for (const name of unset) delete env[name]

  return {
    dir,
    summary,
    npxArgv,
    ghArgv,
    env,
    /** What the stub `npx` saw, and the calls the stub `gh` saw. */
    get npxCalled() {
      return readFileSync(npxArgv, "utf8")
    },
    get ghCalled() {
      return readFileSync(ghArgv, "utf8")
    },
  }
}

/** Runs the script for a kind; returns its status. */
function run(w, kind) {
  try {
    execFileSync("bash", [SCRIPT, kind], { env: w.env, encoding: "utf8" })
    return 0
  } catch (error) {
    return error.status
  }
}

describe("what a Deploy Website run made", () => {
  it("summarises a production deploy from the site's own API record", () => {
    const w = world({ unset: ["PR_NUMBER", "HEAD_SHA"] })
    assert.equal(run(w, "production"), 0)
    const summary = readFileSync(w.summary, "utf8")
    assert.match(summary, /Published the website/)
    assert.match(
      summary,
      /Live at https:\/\/hermesgots\.dev\//,
      "the live URL is the one the API answered with",
    )
    assert.match(summary, /sites\/hermesgots-website\/deploys/)
    assert.match(summary, /From `main` at `a1b2c3d`/)
    assert.equal(w.ghCalled, "", "a production deploy never comments")
    // The site was read through the pinned CLI, which is where URLs come from here.
    assert.match(w.npxCalled, /^netlify-cli@27\.12\.0$/m)
    assert.match(w.npxCalled, /^api$/m)
    assert.match(w.npxCalled, /^getSite$/m)
  })

  it("summarises a preview and posts the first comment", () => {
    const w = world({ comments: NO_COMMENTS })
    assert.equal(run(w, "preview"), 0)
    const summary = readFileSync(w.summary, "utf8")
    assert.match(summary, /Deployed a preview of the website/)
    assert.match(
      summary,
      /https:\/\/deploy-preview-42--hermesgots-website\.netlify\.app/,
      "the preview URL is the alias, built from the API's site name",
    )
    const calls = w.ghCalled
    assert.match(calls, /--paginate/, "the lookup pages over the PR's comments")
    assert.match(calls, /issues\/42\/comments/)
    assert.doesNotMatch(calls, /issues\/comments\//, "nothing existed to update, so nothing was updated")
    assert.match(calls, /^POST$/m, "one POST went out once there was nothing to update")
    assert.match(calls, /website-deploy-preview/, "the body carries its marker")
    assert.match(calls, /f6e5d4c/, "the body says what the preview is of")
  })

  it("updates the comment instead of posting a second one", () => {
    const w = world({ comments: MARKED_COMMENTS })
    assert.equal(run(w, "preview"), 0)
    const calls = w.ghCalled
    assert.match(calls, /PATCH/)
    assert.match(calls, /issues\/comments\/42/, "the marker named the comment to update")
    assert.doesNotMatch(calls, /^POST$/m)
  })

  it("costs the comment, never the step, when the upsert fails", () => {
    const w = world({ comments: NO_COMMENTS, ghStatus: 1 })
    assert.equal(run(w, "preview"), 0, "the deploy already happened; its summary still says where it is")
    assert.match(readFileSync(w.summary, "utf8"), /could not be posted/)
  })

  it("answers for a site the API will not", () => {
    const w = world({ site: "not json", unset: ["GH_TOKEN"] })
    assert.equal(run(w, "preview"), 0)
    const summary = readFileSync(w.summary, "utf8")
    assert.match(summary, /could not be read from the Netlify API/)
    assert.doesNotMatch(summary, /https:\/\//, "no URL is printed that was not read")
    assert.equal(w.ghCalled, "", "nothing was posted that carried no URL")
  })

  it("refuses a preview without a PR number, and a run without a kind", () => {
    assert.equal(run(world({ unset: ["PR_NUMBER"] }), "preview"), 2)
    assert.equal(run(world(), ""), 2)
    assert.equal(run(world(), "candidate"), 2)
    assert.equal(run(world(), "published"), 2)
  })

  it("refuses to answer for an unset site", () => {
    const w = world({ unset: ["NETLIFY_SITE_ID"] })
    assert.notEqual(run(w, "production"), 0, "a run without a site id has nowhere to deploy")
  })
})
