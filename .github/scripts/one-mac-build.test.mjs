//   node --test .github/scripts/one-mac-build.test.mjs      (from the repository root)
//
// The Mac app has one build, on GitHub's macOS runner: every installed copy comes from the same
// job, so a build cannot come from two places with two sets of steps. A self-hosted fallback beside
// it doubles the steps, the anchors and the job the publish step waits on.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"
import { codeOf } from "./workflows.mjs"

const WORKFLOWS = new URL("../workflows/", import.meta.url)
const read = (name) => codeOf(readFileSync(new URL(name, WORKFLOWS), "utf8"))

/** Every job in a workflow: its id and its own block, split on the two-space keys under `jobs:`. */
function jobs(text) {
  const lines = text.split("\n")
  const start = lines.findIndex((line) => /^jobs:\s*$/.test(line))
  assert.ok(start >= 0, "the workflow declares no jobs")
  const found = []
  for (const line of lines.slice(start + 1)) {
    const match = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/)
    if (match) found.push({ id: match[1], lines: [] })
    else if (found.length) found[found.length - 1].lines.push(line)
  }
  return found.map(({ id, lines }) => ({ id, text: lines.join("\n") }))
}

describe("the Mac app has one build", () => {
  it("keeps one builder job in macos.yml", () => {
    assert.deepEqual(
      jobs(read("macos.yml")).map((job) => job.id),
      ["dmg", "latest"],
    )
  })

  it("keeps one builder job in macos-release.yml", () => {
    assert.deepEqual(
      jobs(read("macos-release.yml")).map((job) => job.id),
      ["changes", "release"],
    )
  })

  it("runs tauri build in one job of each workflow", () => {
    for (const [name, id] of [
      ["macos.yml", "dmg"],
      ["macos-release.yml", "release"],
    ]) {
      const builders = jobs(read(name)).filter((job) => /tauri build/.test(job.text))
      assert.deepEqual(
        builders.map((job) => job.id),
        [id],
        `${name} has another job that runs tauri build`,
      )
    }
  })

  it("runs no Mac job on a self-hosted runner", () => {
    for (const name of ["macos.yml", "macos-release.yml"])
      assert.doesNotMatch(read(name), /runs-on:\s*self-hosted\b/, name)
  })

  it("publishes the latest build from the dmg job alone", () => {
    const latest = jobs(read("macos.yml")).find((job) => job.id === "latest")
    assert.ok(latest, "macos.yml has no latest job")
    assert.match(latest.text, /^\s+needs: (?:dmg|\[dmg\])\s*$/m)
  })
})
