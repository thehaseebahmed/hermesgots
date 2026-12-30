#!/usr/bin/env node
/**
 * The visual gate that runs before a pull request. It answers four questions about a diff, in the
 * order a reviewer asks them: which flows the change touches, which states each of those flows can
 * be in, where the captures of those states are, and whether every one of them arrived.
 *
 * The harness is `pnpm e2e`; this sits above it and starts no server of its own. `visual help`
 * lists the commands, and `.agents/skills/verify-gots/SKILL.md` is the procedure that uses them.
 */
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

import { FLOWS, MOCKS } from "../../../app/scripts/e2e/cli.mjs"

const here = dirname(fileURLToPath(import.meta.url))
// The skill sits at `.agents/skills/verify-gots/`, so the app it drives is three levels up and
// across: it works from any directory, which is why it lives here rather than in `app/scripts/`.
const repoDir = resolve(here, "../../..")
const appDir = resolve(repoDir, "app")
const invokedDirectly =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href

/**
 * The states a screen can be in that a change can break. A flow names the ones it captures in its
 * own `shot(...)` labels; `plan` reports the rest as owed, and the skill says to add the state the
 * screen can really reach or to record why it cannot. `rest` is the screen at rest, which every
 * capture shows.
 */
export const STATES = [
  { state: "rest", matches: null, why: "the screen at rest, with its content" },
  { state: "empty", matches: /empty|none|no-|zero|blank|nothing/i, why: "nothing to show yet" },
  {
    state: "loading",
    matches: /loading|skeleton|pending|waiting|slow/i,
    why: "a placeholder while the answer is out",
  },
  {
    state: "error",
    matches: /error|fail|refus|denied|broken|unavailable/i,
    why: "the host said no, or the request failed",
  },
  {
    state: "warning",
    matches: /warn|caution|notice|attention|alert/i,
    why: "it works, but something needs the reader",
  },
  {
    state: "limit",
    matches: /limit|max|cap|full|overflow|many|budget/i,
    why: "the most the screen will hold",
  },
  {
    state: "long",
    matches: /long|wrap|hyphen|truncat|deep|overflow/i,
    why: "text longer than its box",
  },
  { state: "dark", matches: /dark|night/i, why: "the dark theme" },
  { state: "phone", matches: /phone|390|mobile|narrow/i, why: "a phone's width" },
  { state: "tablet", matches: /tablet|1024|wide/i, why: "a tablet's width" },
]

/** The `shot(...)` labels a flow script captures, in the order it captures them. */
export function statesOf(source) {
  const labels = []
  for (const match of source.matchAll(/\bshot\(\s*[`"']([^`"']+)[`"']/g)) {
    // A label can be a template: `${look}-before` reads as `before`, which is the state it names.
    const label = match[1].replace(/\$\{[^}]*\}/g, "").replace(/^-+|-+$/g, "")
    if (label) labels.push(label)
  }
  return [...new Set(labels)]
}

/** The checklist states a flow's captures do not show. `rest` needs no capture of its own. */
export function owedStates(labels) {
  return STATES.filter(
    (entry) => entry.matches && !labels.some((label) => entry.matches.test(label)),
  ).map((entry) => entry.state)
}

/** The registry key a changed e2e script stands for, or null when the file is not a flow's. */
export function flowNameOf(file) {
  const match = /(?:^|\/)scripts\/e2e\/([a-z0-9-]+)\.mjs$/.exec(file)
  if (!match) return null
  return FLOWS[match[1]] ? match[1] : null
}

/**
 * The routes `App.tsx` mounts, each with the component that draws it. A route's component is what
 * a changed file under `routes/` is a change to, so this is how a screen's file reaches the flows
 * that drive its address.
 */
export function routesOfApp(source) {
  const modules = new Map()
  // `const CodePage = lazy(() => import("@/routes/code").then((m) => ({ default: m.CodePage })))`
  for (const match of source.matchAll(
    /const\s+(\w+)\s*=\s*lazy\(\s*\(\)\s*=>\s*import\("([^"]+)"\)/g,
  ))
    modules.set(match[1], match[2])
  // `import { ChatPage } from "@/routes/chat"` — a screen on the startup path, imported eagerly.
  for (const match of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*"([^"]+)"/g))
    for (const name of match[1].split(","))
      modules.set(name.trim().split(/\s+as\s+/).pop().trim(), match[2])

  const routes = []
  for (const match of source.matchAll(/<Route\s+path="([^"]+)"\s+element=\{<(\w+)/g))
    routes.push({ path: match[1], component: match[2], module: modules.get(match[2]) ?? null })
  return routes
}

/** The file a `@/...` module specifier points at, when the repository holds it. */
export function fileOfModule(specifier) {
  if (!specifier?.startsWith("@/")) return null
  for (const extension of [".tsx", ".ts"]) {
    const file = `app/src/${specifier.slice(2)}${extension}`
    if (existsSync(join(repoDir, file))) return file
  }
  return null
}

/** The address a route path stands for: its fixed leading segment, as a flow writes it. */
export function addressOf(path) {
  const fixed = path.split("/").filter((part) => part && !part.startsWith(":") && part !== "*")
  return fixed.length ? `/${fixed[0]}` : null
}

/**
 * The flows a diff touches, each with the evidence that named it. `named` is a fact about the
 * diff — the flow's own script changed, or a route the flow drives is mounted by a file the diff
 * changes. `mentioned` is weaker: the changed file's name appears in the flow's script, which is a
 * candidate to read by hand, not a verdict.
 */
export function candidates(files, { read, routes }) {
  const flows = new Map()
  const unmatched = []
  const take = (flow) => {
    if (!flows.has(flow)) flows.set(flow, { flow, named: [], mentioned: [] })
    return flows.get(flow)
  }

  for (const file of files) {
    const key = flowNameOf(file)
    if (key) take(key).named.push(`${file} (the flow's own script)`)
  }

  // A changed route file reaches every flow that drives the address it is mounted at.
  const routesByFile = new Map()
  for (const route of routes) {
    const file = fileOfModule(route.module)
    if (!file) continue
    if (!routesByFile.has(file)) routesByFile.set(file, [])
    routesByFile.get(file).push(route.path)
  }

  for (const file of files) {
    const paths = (routesByFile.get(file) ?? []).map(addressOf).filter(Boolean)
    if (!paths.length) continue
    for (const [name, flow] of Object.entries(FLOWS)) {
      const source = read(join(appDir, "scripts", flow.script))
      if (!source) continue
      const driven = paths.filter((path) => new RegExp(`${path}(?=["'\`/])`).test(source))
      if (driven.length)
        take(name).named.push(`${file} is mounted at ${driven.join(", ")}, which this flow drives`)
    }
  }

  for (const file of files) {
    if (file.startsWith(".agents/") || file.startsWith("docs/")) continue
    // A route's file reaches its flows by address, above; this is for the components a screen is
    // built from. Only a multi-word name counts: `item-list` names one component, while `project`
    // or `code` is a word the app says everywhere and would hand back most of the registry.
    if (file.startsWith("app/src/routes/")) continue
    const stem = /(?:^|\/)([a-z0-9-]+)\.(?:tsx?|mjs)$/.exec(file)?.[1]
    if (!stem?.includes("-")) continue
    let found = false
    for (const [name, flow] of Object.entries(FLOWS)) {
      const source = read(join(appDir, "scripts", flow.script))
      if (!source?.includes(stem)) continue
      found = true
      const entry = take(name)
      if (!entry.named.some((line) => line.startsWith(file))) entry.mentioned.push(`${file} → "${stem}"`)
    }
    if (!found) unmatched.push(file)
  }

  return {
    flows: [...flows.values()].filter((entry) => entry.named.length || entry.mentioned.length),
    unmatched,
  }
}

/**
 * What a capture directory holds, grouped by the flow that wrote it. A flow's run can be named for
 * its look (`failed-send-phone-dark`), so a file belongs to the longest registered flow name it
 * starts with. `-failed.png` is the shot the harness saves when a flow throws — unless the flow
 * captures a state called `failed` of its own, which `labelsOf` answers and which is a capture.
 */
export function indexShots(dir, { labelsOf } = {}) {
  const files = existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => name.endsWith(".png"))
        .map((name) => join(dir, name))
    : []
  const names = Object.keys(FLOWS).sort((a, b) => b.length - a.length)

  const captures = []
  const failed = []
  for (const file of files) {
    const base = file.slice(file.lastIndexOf("/") + 1, -".png".length)
    const flow = names.find((name) => base === name || base.startsWith(`${name}-`))
    if (/(^|-)failed$/.test(base) && !labelsOf?.(flow)?.includes("failed")) {
      failed.push(file)
      continue
    }
    if (!flow) continue
    const state = base === flow ? "rest" : base.slice(flow.length + 1)
    captures.push({ flow, state, file })
  }
  return { captures, failed }
}

/** Which of the flows a run was asked for left no capture at all. */
export function missingFlows(asked, captures) {
  return asked.filter((flow) => !captures.some((capture) => capture.flow === flow))
}

const help = `Usage: .agents/skills/verify-gots/visual <command> [options]   (or node this file)

The visual gate before a pull request: what the diff touches, what states it owes, where the
captures are, and whether every one of them arrived. It drives the e2e harness and starts nothing
of its own.

Commands:
  plan [--since <ref>]        The flows this diff touches, the states each captures, the ones it owes
  states <flow>...            One or more flows: what they capture, and the states they owe
  capture <flow>... [opts]    Run the flows, writing every shot they take into one directory
  check <dir> [--flows a,b]   Fail when a flow captured nothing or a capture is a failure shot;
                              writes <dir>/index.md, the sheet to look at the shots by
  doctor                      Is this instance worth driving? Read-only. Exit 0 when it is.

Options:
  --since <ref>    plan: the commit to diff against (default: the merge base with origin/main)
  --shots <dir>    capture: where the captures go (default: ${join(tmpdir(), "gots-verify")}/<run>)
  --flows a,b      check: the flows the run was asked for, so a silent one is caught
  --json           plan, states and check: the answer as JSON
  --keep           capture: leave the app and mocks running afterwards
  --jobs <n>       capture: run the flows in n parallel lanes (see pnpm e2e help)`

const args = process.argv.slice(2)
const option = (name) => {
  const at = args.indexOf(name)
  if (at < 0) return undefined
  const value = args[at + 1]
  args.splice(at, 2)
  return value
}
const flag = (name) => {
  const at = args.indexOf(name)
  if (at >= 0) args.splice(at, 1)
  return at >= 0
}
const json = flag("--json")
const since = option("--since")
const shots = option("--shots")
const flowsOption = option("--flows")
const keep = flag("--keep")
const jobs = option("--jobs")
const [command, ...rest] = args

function git(...args) {
  const result = spawnSync("git", args, { cwd: repoDir, encoding: "utf8" })
  return result.status === 0 ? result.stdout.trim() : null
}

/** The commit to read the diff against: what this branch left, not what it last committed. */
function baseRef() {
  if (since) return since
  for (const candidate of ["origin/main", "main", "HEAD~1"]) {
    const commit = git("rev-parse", "--verify", "--quiet", `${candidate}^{commit}`)
    if (commit) return candidate
  }
  return "HEAD"
}

function changedFiles(ref) {
  const out = git("diff", "--name-only", `${ref}...HEAD`)
  return out ? out.split("\n").filter(Boolean) : []
}

const readOrNull = (path) => {
  try {
    return readFileSync(path, "utf8")
  } catch {
    return null
  }
}

function flowSource(name) {
  const flow = FLOWS[name]
  return flow ? readOrNull(join(appDir, "scripts", flow.script)) : null
}

function plan() {
  const ref = baseRef()
  const files = changedFiles(ref)
  const routes = routesOfApp(readOrNull(join(appDir, "src/App.tsx")) ?? "")
  const { flows: found, unmatched } = candidates(files, { read: readOrNull, routes })

  const rows = found.map((entry) => {
    const labels = statesOf(flowSource(entry.flow) ?? "")
    return { ...entry, states: labels, owed: owedStates(labels) }
  })

  if (json) {
    console.log(JSON.stringify({ ref, files, flows: rows, unmatched }, null, 2))
    return 0
  }

  console.log(`diff ${ref}...HEAD — ${files.length} file${files.length === 1 ? "" : "s"}`)
  for (const file of files) console.log(`  ${file}`)

  if (!rows.length) {
    console.log(
      "\nNo flow mentions these files. Either the change draws nothing a user sees, or the screen it" +
        " changes has no flow yet: `pnpm e2e list` names them, and `.agents/skills/e2e-testing/`" +
        " says how to add one.",
    )
    return 0
  }

  const named = rows.filter((row) => row.named.length)
  const mentioned = rows.filter((row) => !row.named.length)

  if (named.length) {
    console.log("\nnamed by the diff")
    for (const row of named) {
      console.log(`  ${row.flow}`)
      for (const line of row.named) console.log(`      ${line}`)
    }
  }
  if (mentioned.length) {
    console.log("\nmentioned by the diff — read these before deciding; a name is not a verdict")
    for (const row of mentioned) {
      console.log(`  ${row.flow}`)
      for (const line of row.mentioned.slice(0, 3)) console.log(`      ${line}`)
      if (row.mentioned.length > 3) console.log(`      … ${row.mentioned.length - 3} more`)
    }
  }
  if (unmatched.length) {
    console.log("\nno flow mentions these — a component no flow names, or a screen with no flow yet")
    for (const file of unmatched) console.log(`  ${file}`)
  }

  console.log("\nstates")
  const width = Math.max(...rows.map((row) => row.flow.length))
  for (const row of rows) {
    console.log(`  ${row.flow.padEnd(width)}  captures: ${row.states.join(", ") || "nothing"}`)
    console.log(`  ${"".padEnd(width)}  owes:     ${row.owed.join(", ") || "nothing"}`)
  }
  console.log(
    "\nA state the screen can really reach is added to the flow before it is captured; one it" +
      " cannot is recorded as not applicable, with the reason.",
  )
  if (named.length > 6)
    console.log(
      `${named.length} flows drive these addresses. Capture the ones whose steps touch what` +
        " changed, and `pnpm e2e shot <path>` the screen at rest for the rest.",
    )
  return 0
}

function states(names) {
  if (!names.length) throw new Error("states needs a flow, or several: pnpm e2e list names them")
  const unknown = names.filter((name) => !FLOWS[name])
  if (unknown.length) throw new Error(`No flow named ${unknown.join(", ")}; see pnpm e2e list`)

  const rows = names.map((name) => {
    const labels = statesOf(flowSource(name) ?? "")
    return { flow: name, states: labels, owed: owedStates(labels) }
  })
  if (json) {
    console.log(JSON.stringify(rows, null, 2))
    return 0
  }
  for (const row of rows) {
    console.log(`${row.flow}`)
    console.log(`  captures: ${row.states.join(", ") || "nothing"}`)
    console.log(`  owes:     ${row.owed.join(", ") || "nothing"}`)
    for (const entry of STATES)
      if (row.owed.includes(entry.state)) console.log(`      ${entry.state} — ${entry.why}`)
  }
  return 0
}

function capture(names) {
  if (!names.length) throw new Error("capture needs a flow, or several: pnpm e2e list names them")
  const dir = resolve(shots ?? join(tmpdir(), "gots-verify", `run-${Date.now().toString(36)}`))
  mkdirSync(dir, { recursive: true })

  const command = ["e2e", ...names, "--shots", dir]
  if (keep) command.push("--keep")
  if (jobs) command.push("--jobs", jobs)
  console.log(`pnpm ${command.join(" ")}`)
  const result = spawnSync("pnpm", command, { cwd: appDir, stdio: "inherit" })
  console.log(`\ncaptures: ${dir}`)
  return result.status ?? 1
}

function check(dir) {
  if (!dir) throw new Error("check needs the capture directory a run wrote")
  const resolved = resolve(dir)
  mkdirSync(resolved, { recursive: true })
  const asked = flowsOption ? flowsOption.split(",").map((name) => name.trim()) : []
  const { captures, failed } = indexShots(resolved, {
    labelsOf: (flow) => (flow ? statesOf(flowSource(flow) ?? "") : []),
  })
  const missing = missingFlows(asked, captures)

  // The sheet is the list the agent looks at: one row per capture, with the verdict left to it.
  const rows = captures
    .slice()
    .sort((a, b) => a.flow.localeCompare(b.flow) || a.state.localeCompare(b.state))
    .map((capture) => `| ${capture.flow} | ${capture.state} | \`${capture.file}\` | | |`)
  const sheet = [
    `# Visual captures — ${resolved}`,
    "",
    `${captures.length} capture${captures.length === 1 ? "" : "s"} from ${new Set(captures.map((c) => c.flow)).size} flow${new Set(captures.map((c) => c.flow)).size === 1 ? "" : "s"}.`,
    "",
    "Every row is looked at before it counts. `Looked` is the state the shot shows; `Verdict` is",
    "`ok`, or what is wrong and what fixed it.",
    "",
    "| Flow | State | File | Looked | Verdict |",
    "|---|---|---|---|---|",
    ...rows,
    ...(failed.length
      ? ["", "## Failure shots", "", ...failed.map((file) => `- \`${file}\``)]
      : []),
    ...(missing.length ? ["", "## Flows with no capture", "", ...missing.map((f) => `- ${f}`)] : []),
    "",
  ].join("\n")
  writeFileSync(join(resolved, "index.md"), sheet)

  if (json) {
    console.log(JSON.stringify({ dir: resolved, captures, failed, missing }, null, 2))
  } else {
    for (const capture of captures) console.log(`  ${capture.flow}  ${capture.state}  ${capture.file}`)
    for (const file of failed) console.log(`  FAILED  ${file}`)
    for (const flow of missing) console.log(`  MISSING  ${flow} captured nothing`)
    console.log(
      `\n${captures.length} capture${captures.length === 1 ? "" : "s"}, ${failed.length} failure shot${failed.length === 1 ? "" : "s"}, ${missing.length} flow${missing.length === 1 ? "" : "s"} with none`,
    )
    console.log(`sheet: ${join(resolved, "index.md")}`)
  }
  return failed.length || missing.length ? 1 : 0
}

/** One read-only answer to "is this instance worth driving?", the question every capture rests on. */
async function doctor() {
  const app = process.env.APP_URL ?? "http://127.0.0.1:15173"
  let fail = 0

  const probe = async (label, url) => {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) })
      if (response.status < 500) return console.log(`ok    ${label} ${url} (HTTP ${response.status})`)
      console.log(`FAIL  ${label} ${url} (HTTP ${response.status})`)
    } catch {
      console.log(`FAIL  ${label} ${url} (no answer)`)
    }
    fail = 1
  }

  console.log("instance")
  await probe("app", `${app}/`)
  // Every mock the CLI declares, by the name a flow asks for it by, so a harness that grows a mock
  // does not leave this check reporting an instance that is whole when it is not.
  for (const [name, mock] of Object.entries(MOCKS))
    await probe(`mock-${name}`, `http://localhost:${mock.port}/health`)

  console.log("processes")
  const nodePids = (needle) => {
    const found = []
    for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
      try {
        if (readFileSync(`/proc/${pid}/comm`, "utf8").trim() !== "node") continue
        const cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ")
        if (!cmdline.includes(needle)) continue
        found.push(`${pid} cwd ${readlink(`/proc/${pid}/cwd`)}`)
      } catch {}
    }
    return found
  }
  const mocks = nodePids("mock-hermes.mjs")
  if (mocks.length) for (const line of mocks) console.log(`ok    mock ${line}`)
  else {
    console.log("FAIL  no mock-hermes process is up (pnpm e2e up starts one per mock)")
    fail = 1
  }
  const vite = nodePids("vite")
  if (vite.length) for (const line of vite) console.log(`ok    vite ${line}`)
  else console.log("note  no vite process (fine when --app points at an app started elsewhere)")

  console.log("toolchain")
  console.log(`ok    node ${process.version}`)
  try {
    const max = readFileSync("/sys/fs/cgroup/pids.max", "utf8").trim()
    const now = Number(readFileSync("/sys/fs/cgroup/pids.current", "utf8").trim())
    console.log(
      `note  threads: ${max === "max" ? "unlimited" : `${Number(max) - now} of ${max} free`} in this cgroup — a lane needs ~150 per browser`,
    )
  } catch {}

  const playwright =
    (process.env.PLAYWRIGHT_MODULE && existsSync(process.env.PLAYWRIGHT_MODULE)
      ? process.env.PLAYWRIGHT_MODULE
      : null) ??
    (existsSync(join(appDir, "node_modules/playwright/index.mjs"))
      ? join(appDir, "node_modules/playwright/index.mjs")
      : null) ??
    (() => {
      const root = spawnSync("npm", ["root", "-g"], { encoding: "utf8" })
      const path = root.status === 0 ? join(root.stdout.trim(), "playwright/index.mjs") : null
      return path && existsSync(path) ? path : null
    })()
  if (playwright) console.log(`ok    playwright ${playwright}`)
  else {
    console.log("FAIL  playwright not found (app/node_modules, npm root -g, or PLAYWRIGHT_MODULE)")
    fail = 1
  }
  const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(process.env.HOME ?? "", ".cache/ms-playwright")
  if (existsSync(browsers)) console.log(`ok    browsers ${browsers}`)
  else console.log("note  no browsers path found; a local Playwright needs its Chromium installed")

  console.log("run")
  console.log(`      APP_URL=${app} MOCK_URL=${process.env.MOCK_URL ?? `http://localhost:${MOCKS.live.port}`}`)
  console.log(`      artifacts ${process.env.GOTS_VERIFY_ARTIFACTS ?? join(tmpdir(), "gots-verify")}`)
  console.log(`      build ${git("rev-parse", "--short", "HEAD") ?? "?"} app ${readVersion()}`)
  return fail
}

function readlink(path) {
  try {
    return readlinkSync(path)
  } catch {
    return "?"
  }
}

function readVersion() {
  try {
    return JSON.parse(readFileSync(join(appDir, "package.json"), "utf8")).version
  } catch {
    return "?"
  }
}

if (invokedDirectly) {
  try {
    let code = 0
    if (!command || command === "help" || command === "--help") console.log(help)
    else if (command === "plan") code = plan()
    else if (command === "states") code = states(rest)
    else if (command === "capture") code = capture(rest)
    else if (command === "check") code = check(rest[0])
    else if (command === "doctor") code = await doctor()
    else throw new Error(`No command named ${command}; visual help`)
    process.exitCode = code
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
