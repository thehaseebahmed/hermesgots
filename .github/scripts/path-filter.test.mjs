//   node --test .github/scripts/path-filter.test.mjs   (from the repository root)
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"

const SCRIPT = fileURLToPath(new URL("./path-filter.sh", import.meta.url))

/** Whether the diff in a temporary repository matches `patterns`. */
function matches(paths, patterns) {
  const dir = mkdtempSync(join(tmpdir(), "paths-"))
  const run = (...args) => execFileSync(args[0], args.slice(1), { cwd: dir, encoding: "utf8" })
  try {
    run("git", "init", "-q")
    run("git", "config", "user.name", "paths test")
    run("git", "config", "user.email", "paths@example.com")
    writeFileSync(join(dir, "seed"), "\n")
    run("git", "add", "-A")
    run("git", "commit", "-qm", "seed")
    for (const path of paths) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), "\n")
    }
    run("git", "add", "-A")
    run("git", "commit", "-qm", "change")
    const result = spawnSync("bash", [SCRIPT, "HEAD~1", "HEAD"], {
      cwd: dir,
      input: patterns.join("\n") + "\n",
      encoding: "utf8",
    })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trim()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe("a workflow's path filter", () => {
  it("matches a changed path against any pattern", () => {
    assert.equal(matches(["website/src/pages/index.astro"], ["^website/", "^docs/wiki/"]), "true")
    assert.equal(matches(["docs/wiki/quick-start.md"], ["^website/", "^docs/wiki/"]), "true")
  })

  it("stays false when nothing in the diff matches", () => {
    assert.equal(matches(["docs/adr/0001.md"], ["^website/", "^docs/wiki/"]), "false")
  })

  it("runs the gate when the base cannot be worked out", () => {
    const result = spawnSync("bash", ["-c", `printf '^website/\\n' | bash "${SCRIPT}" no-such-commit HEAD`], {
      cwd: tmpdir(),
      encoding: "utf8",
    })
    assert.equal(result.status, 0)
    assert.equal(result.stdout.trim(), "true")
  })
})
