import assert from "node:assert/strict"
import { execFile, execFileSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

import { CLI_VERSION } from "../src/model/types.ts"
import {
  installedFrom,
  readBuildInfo,
  versionLabel,
  versionReport,
} from "../src/version/version.ts"
import { buildCommit, writeBuildInfo } from "../scripts/build-info.mjs"

const cliDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

async function builtCopy(entry, info) {
  await mkdir(path.dirname(entry), { recursive: true })
  await writeFile(entry, "")
  if (info) await writeFile(path.join(path.dirname(entry), "build-info.json"), JSON.stringify(info))
}

test("the version reads as the app's About line: the version, then its commit", () => {
  assert.equal(versionLabel("0.1.0", { commit: "abc1234", builtAt: null }), "0.1.0 · abc1234")
  assert.equal(versionLabel("0.1.0", { commit: null, builtAt: null }), "0.1.0 · dev")
})

test("--version names the version, when it was built and where it came from", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "gots-version-"))
  try {
    const github = path.join(
      root,
      "lib",
      "node_modules",
      "@hermesgots",
      "cli",
      "cli",
      "dist",
      "main.js",
    )
    const builtAt = "2026-12-26T11:40:00.000Z"
    await builtCopy(github, { commit: "abc1234", builtAt })
    const report = versionReport(github, { locale: "en-GB", timeZone: "Europe/Amsterdam" })
    assert.equal(
      report,
      `Gots CLI v${CLI_VERSION} · abc1234\n` +
        `Built ${new Date(builtAt).toLocaleString("en-GB", { timeZone: "Europe/Amsterdam" })}\n` +
        "Installed from GitHub\n",
    )

    // A build that wrote no file (an older install) still names its version.
    const npm = path.join(root, "lib", "node_modules", "@hermesgots", "cli", "dist", "main.js")
    await builtCopy(npm)
    assert.deepEqual(readBuildInfo(path.dirname(npm)), {
      version: null,
      commit: null,
      builtAt: null,
    })
    assert.equal(versionReport(npm), `Gots CLI v${CLI_VERSION} · dev\nInstalled from npm\n`)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("where a copy came from is read from its path", () => {
  assert.equal(
    installedFrom("/home/me/.npm/_npx/ab12/node_modules/@hermesgots/cli/cli/dist/main.js"),
    "Runs through npx, from GitHub",
  )
  assert.equal(
    installedFrom("/home/me/.npm/_npx/ab12/node_modules/@hermesgots/cli/dist/main.js"),
    "Runs through npx, from npm",
  )
  assert.equal(
    installedFrom("/home/me/src/hermesgots/cli/dist/main.js"),
    "Runs from a checkout at /home/me/src/hermesgots",
  )
  assert.equal(
    installedFrom("/Users/me/Library/Application Support/dev.hermesgots/cli/current/dist/main.js"),
    "Comes with the Gots Mac app, which updates it",
  )
})

test("a build records CI's commit first, else git's, and when it ran", async () => {
  assert.equal(buildCommit(cliDir, { COMMIT_REF: "0123456789abcdef" }), "0123456")
  assert.equal(buildCommit(cliDir, { GITHUB_SHA: "fedcba9876543210" }), "fedcba9")
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: cliDir }).toString().trim()
  assert.equal(buildCommit(cliDir, {}), head.slice(0, 7))
  assert.equal(buildCommit(os.tmpdir(), {}), null)

  const dir = await mkdtemp(path.join(os.tmpdir(), "gots-build-info-"))
  try {
    const now = new Date("2026-12-26T11:40:00.000Z")
    await writeFile(path.join(dir, "package.json"), JSON.stringify({ version: "1.2.3" }))
    writeBuildInfo(dir, { COMMIT_REF: "abc1234def" }, now)
    assert.deepEqual(
      JSON.parse(await readFile(path.join(dir, "dist", "build-info.json"), "utf8")),
      { version: "1.2.3", commit: "abc1234", builtAt: now.toISOString() },
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("gots --version and -v print the report and exit 0", async () => {
  const main = path.join(cliDir, "src", "main.ts")
  for (const flag of ["--version", "-v"]) {
    const { stdout } = await promisify(execFile)(process.execPath, [
      "--experimental-strip-types",
      "--no-warnings",
      main,
      flag,
    ])
    assert.equal(
      stdout,
      `Gots CLI v${CLI_VERSION} · dev\nRuns from a checkout at ${path.resolve(cliDir, "..")}\n`,
      flag,
    )
  }
})

test("a build ignores an inherited GIT_DIR naming another repository", async () => {
  const other = await mkdtemp(path.join(os.tmpdir(), "gots-other-repo-"))
  try {
    const git = (...args) =>
      execFileSync("git", args, { cwd: other, env: { ...process.env, GIT_DIR: undefined } })
    git("init", "-q")
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x")
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: cliDir }).toString().trim()
    assert.equal(
      buildCommit(cliDir, { ...process.env, GIT_DIR: path.join(other, ".git") }),
      head.slice(0, 7),
    )
  } finally {
    await rm(other, { recursive: true, force: true })
  }
})
