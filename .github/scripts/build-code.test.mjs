//   node --test .github/scripts/build-code.test.mjs      (from the repository root)
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import { buildCode } from "./build-code.mjs"
import { strayCodeIn, strayCodeLines, workflowFiles, workflows } from "./workflows.mjs"

const SCRIPT = fileURLToPath(new URL("./build-code.mjs", import.meta.url))

describe("the code a build takes", () => {
  it("is the whole minutes since the Unix epoch", () => {
    assert.equal(buildCode(new Date("2026-09-17T12:00:00Z")), 29827440)
  })

  it("is one more a minute later", () => {
    assert.equal(buildCode(new Date("2026-09-17T12:01:00Z")), 29827441)
  })

  it("is the same for two instants inside one minute", () => {
    const opening = buildCode(new Date("2026-09-17T12:00:00Z"))
    assert.equal(buildCode(new Date("2026-09-17T12:00:59.999Z")), opening)
  })

  it("accepts the greatest code Google Play allows, and refuses one past it", () => {
    assert.equal(buildCode(new Date(2100000000 * 60000)), 2100000000)
    assert.throws(() => buildCode(new Date(2100000001 * 60000)), /2100000001/)
  })
})

describe("who may set a workflow's version code", () => {
  it("finds every workflow file, not a list of two", () => {
    const files = workflowFiles()
    assert.ok(files.length > 2, `read ${files.length} workflows`)
    assert.ok(files.every((path) => /\.ya?ml$/.test(path)))
    assert.ok(files.some((path) => basename(path) === "android.yml"))
    assert.ok(files.some((path) => basename(path) === "android-release.yml"))
  })

  it("finds no workflow that sets a code of its own", () => {
    assert.deepEqual(strayCodeIn(), [])
  })

  it("takes every workflow's code from build-code.mjs", () => {
    const stamping = workflows().filter(({ code }) => /ANDROID_VERSION_(CODE|NAME)/.test(code))
    assert.ok(
      stamping.length > 0,
      "no workflow stamps a version at all: the audit's own selector stopped matching",
    )
    for (const { name, code } of stamping) {
      assert.match(code, /build-code\.mjs/, `${name} stamps a version code but never runs build-code.mjs`)
    }
  })

  it("catches a code set in a new workflow file, under either extension GitHub runs", () => {
    // GitHub runs both `.yml` and `.yaml`, so a guard that read only one leaves that file's own mint
    // outside every check — passing green while the number has a second owner.
    for (const file of ["brand-new.yml", "brand-new.yaml"]) {
      const dir = mkdtempSync(join(tmpdir(), "workflows-"))
      try {
        writeFileSync(
          join(dir, file),
          [
            "name: New",
            "jobs:",
            "  a:",
            "    steps:",
            '      - run: echo "ANDROID_VERSION_CODE=7" >> "$GITHUB_ENV"',
            "",
          ].join("\n"),
        )
        const caught = strayCodeIn(dir)
        assert.equal(caught.length, 1, `${file}: found ${JSON.stringify(caught)}`)
        assert.ok(caught[0].startsWith(`${file}: `), `${file}: ${caught[0]}`)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  })

  it("catches a code minted from run_number", () => {
    const doctored = 'echo "ANDROID_VERSION_CODE=${{ github.run_number }}" >> "$GITHUB_ENV"'
    assert.equal(strayCodeLines(doctored).length, 1)
  })

  it("does not count a whole-line comment that mentions the code", () => {
    assert.deepEqual(strayCodeLines("      # build-code.mjs sets ANDROID_VERSION_CODE for us"), [])
  })

  it("flags a trailing comment that mentions the code, rather than opening a hole", () => {
    assert.equal(strayCodeLines("      - run: node build-code.mjs # ANDROID_VERSION_CODE=1").length, 1)
  })
})

describe("the CLI", () => {
  const outside = (args) => {
    const env = { ...process.env }
    delete env.GITHUB_ENV
    let failure
    let stdout = ""
    try {
      stdout = execFileSync("node", [SCRIPT, ...args], { encoding: "utf8", env })
    } catch (error) {
      failure = error
      stdout = String(error.stdout ?? "")
    }
    return { failure, stdout }
  }

  it("appends the code to GITHUB_ENV and prints it", () => {
    const dir = mkdtempSync(join(tmpdir(), "build-code-"))
    const env = join(dir, "github-env")
    const out = execFileSync("node", [SCRIPT], {
      encoding: "utf8",
      env: { ...process.env, GITHUB_ENV: env },
    })
    const code = Number(out.trim())
    assert.ok(Number.isInteger(code), `printed ${JSON.stringify(out)}`)
    assert.match(readFileSync(env, "utf8"), new RegExp(`^ANDROID_VERSION_CODE=${code}$`, "m"))
  })

  it("prints the code with --print outside a workflow", () => {
    const { failure, stdout } = outside(["--print"])
    assert.equal(failure, undefined)
    assert.ok(Number.isInteger(Number(stdout.trim())), `printed ${JSON.stringify(stdout)}`)
  })

  it("prints without appending when --print is given, even with GITHUB_ENV set", () => {
    const dir = mkdtempSync(join(tmpdir(), "build-code-"))
    const env = join(dir, "github-env")
    try {
      const out = execFileSync("node", [SCRIPT, "--print"], {
        encoding: "utf8",
        env: { ...process.env, GITHUB_ENV: env },
      })
      assert.ok(Number.isInteger(Number(out.trim())), `printed ${JSON.stringify(out)}`)
      assert.equal(existsSync(env), false, "the flag appended to GITHUB_ENV anyway")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("refuses to run outside a workflow without --print", () => {
    const { failure, stdout } = outside([])
    assert.equal(failure?.status, 1)
    assert.match(stdout, /::error::/)
    assert.match(stdout, /GITHUB_ENV/)
    assert.match(stdout, /--print/)
  })
})
