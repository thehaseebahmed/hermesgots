//   node --test .github/scripts/workflow-deploys.test.mjs      (from the repository root)
//
// A deploy that ships a folder another job built must tell the Netlify CLI not to build first:
// without `--no-build` the CLI runs the resolved netlify.toml build command, and where that command
// writes the folder `--dir` names, the site serves bytes no gate made — which is how the candidate
// shipped `void 0` for both share addresses.
//
// A deploy written inline in a workflow is read command by command here. One written into a script
// or a composite action is held to naming the flag; that file's own test holds its argv. A deploy
// folded across lines without a `\` continuation is text this does not join.
import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import { codeOf, deployCommands, deploysIn, workflows } from "./workflows.mjs"

const NO_BUILD = /(?:^|\s)--no-build(?:\s|$)/
const SCRIPTS = fileURLToPath(new URL("./", import.meta.url))
const ACTIONS = fileURLToPath(new URL("../actions/", import.meta.url))

/** Every file here that can hold a deploy without being a workflow: a script, or an action. */
function writtenFiles() {
  const scripts = readdirSync(SCRIPTS)
    .filter((file) => file.endsWith(".sh"))
    .map((file) => join(SCRIPTS, file))
  const actions = existsSync(ACTIONS)
    ? readdirSync(ACTIONS, { recursive: true })
        .map((entry) => join(ACTIONS, String(entry)))
        .filter((path) => /action\.ya?ml$/.test(path))
    : []
  return [...scripts, ...actions]
}

describe("a Netlify deploy", () => {
  it("does not build before it uploads", () => {
    const deploys = deploysIn()
    assert.ok(deploys.length > 0, "no deploy in .github/workflows, so this gate checks nothing")
    const building = deploys
      .filter(({ command }) => !NO_BUILD.test(command))
      .map(({ name, command }) => `${name}: ${command}`)
    assert.deepEqual(building, [], "a deploy without --no-build runs netlify.toml's build first")
  })

  it("takes the app's functions when it ships the app", () => {
    const app = deploysIn().filter(({ command }) => /--dir=app-next\/dist\b/.test(command))
    assert.ok(app.length > 1, "both the candidate and promotion deploys ship app-next/dist")
    for (const { name, command } of app)
      assert.match(command, /--functions=app\/netlify\/functions\b/, `${name}: ${command}`)
  })

  it("no longer ships the deprecated app", () => {
    const old = deploysIn()
      .filter(({ command }) => /--dir=app\/dist\b/.test(command))
      .map(({ name, command }) => `${name}: ${command}`)
    assert.deepEqual(old, [], "a deploy still ships the old app's build")
  })

  it("is found in every workflow that names one, or the gate is not looking", () => {
    for (const { name, code } of workflows()) {
      if (!/netlify/i.test(code) || !/deploy/i.test(code)) continue
      assert.ok(deployCommands(code).length > 0, `${name} names a Netlify deploy but yields none`)
    }
  })

  it("is found however its launcher is spelt", () => {
    for (const text of [
      "npx --yes netlify-cli@27.12.0 deploy --dir=app/dist",
      "npx netlify-cli deploy --dir=app/dist",
      "npx netlify deploy --dir=app/dist",
      "pnpm exec netlify deploy --dir=app/dist",
      "pnpm --package=netlify-cli dlx netlify deploy --dir=app/dist",
      "./node_modules/.bin/netlify deploy --dir=app/dist",
      "node node_modules/netlify-cli/bin/run.js deploy --dir=app/dist",
    ])
      assert.equal(deployCommands(text).length, 1, text)
  })

  it("is not the CLI's other commands", () => {
    assert.deepEqual(deployCommands("npx --yes netlify-cli@27.12.0 api getSite --data '{}'"), [])
  })

  it("is not a deploy someone commented out", () => {
    assert.deepEqual(
      deployCommands("      # npx --yes netlify-cli@27.12.0 deploy --dir=app/dist"),
      [],
    )
  })

  it("is not a deploy another command only names", () => {
    assert.deepEqual(deployCommands(`      - run: echo "netlify deploy: candidate staged"`), [])
  })

  it("does not count a trailing comment that mentions the flag", () => {
    const [command] = deployCommands(
      "npx --yes netlify-cli@27.12.0 deploy --dir=app/dist # --no-build, like the others",
    )
    assert.equal(command, "netlify-cli@27.12.0 deploy --dir=app/dist")
  })

  it("keeps a '#' that is inside a quoted message", () => {
    const [command] = deployCommands(
      `npx --yes netlify-cli@27.12.0 deploy --dir=dist --message "PR #12" --no-build`,
    )
    assert.equal(command, `netlify-cli@27.12.0 deploy --dir=dist --message "PR #12" --no-build`)
  })

  it("keeps a flag written on a continuation line with its command", () => {
    const command = deployCommands(
      "npx --yes netlify-cli@27.12.0 deploy \\\n            --dir=app/dist \\\n            --no-build \\\n            --prod",
    )
    assert.equal(command.length, 1)
    assert.ok(NO_BUILD.test(command[0]), command[0])
  })
})

describe("a Netlify deploy a script or an action runs", () => {
  it("names the flag, since the argv is its own test's to hold", () => {
    for (const path of writtenFiles()) {
      const code = codeOf(readFileSync(path, "utf8"))
      if (deployCommands(code).length === 0) continue
      assert.match(code, /--no-build\b/, `${basename(path)} runs a Netlify deploy without --no-build`)
    }
  })
})
