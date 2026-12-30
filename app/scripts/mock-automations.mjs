// The Gots plugin's automations (plugin/automations.py), for the mock Hermes server. They are the
// main profile's: a named profile's route answers 403 `not_default_profile`. A run goes on by the
// clock, one step every MOCK_STEP_MS, however often it is read. A step whose title or code holds
// "fail" fails. A For each goes through two items and a Repeat holds after its first round; an If
// takes Yes. It starts with one automation and one finished run.

const ROOT = "/api/plugins/gots/automations"
const STEP_MS = Number(process.env.MOCK_STEP_MS ?? 2500)
const BODY = { each: "each", repeat: "again" }
const ONWARD = { tool: "on", ask: "on", code: "on", if: "yes", each: "done", repeat: "done" }
const LONE = ["empty", "not_empty"]

const text = (title, description) => ({ type: "string", title, description })
const tool = (name, description, properties = {}, required = []) => ({
  name,
  description,
  schema: { type: "object", properties, required },
})

const CREATE_TICKET = tool(
  "create_ticket",
  "Open a ticket",
  { title: text("title", "The ticket's title") },
  ["title"],
)

const catalogue = [
  {
    bot: "default",
    name: "Hermes",
    groups: [
      {
        source: "mcp",
        server: "github",
        label: "github",
        state: "ready",
        tools: [
          tool(
            "list_issues",
            "Issues of a repository, newest first",
            {
              repo: text("repo", "owner/name"),
              state: { type: "string", enum: ["open", "closed"] },
            },
            ["repo"],
          ),
          tool(
            "create_issue",
            "Open an issue",
            { repo: text("repo", "owner/name"), title: text("title"), body: text("body") },
            ["repo", "title"],
          ),
        ],
      },
      { source: "mcp", server: "linear", label: "linear", state: "not_read", tools: [] },
      {
        source: "builtin",
        label: "Built in",
        state: "ready",
        tools: [
          tool("web_search", "Search the web", { query: text("query") }, ["query"]),
          tool("terminal", "Run a shell command", { command: text("command") }, ["command"]),
        ],
      },
    ],
  },
]

const RESULTS = {
  list_issues: [
    { number: 41, title: "The composer loses focus on rotate" },
    { number: 38, title: "Dark mode: the sheet's edge is too faint" },
  ],
  create_issue: { number: 42, url: "https://github.com/gotsfather/hermesgots/issues/42" },
  create_ticket: { id: "GOT-112", state: "Todo" },
  web_search: "Three results. The first: Hermes Agent 0.25 adds scheduled jobs.",
  terminal: "Filesystem      Size  Used Avail\n/dev/sda1       458G  212G  223G",
}

const automations = new Map()
const runs = []
let made = 0

const path = (id, name = "", to = null) => ({ id, name, to })

function seed() {
  const at = Date.now() - 3 * 60 * 60_000
  automations.set("triage", {
    id: "triage",
    name: "Triage new issues",
    on: true,
    when: { kind: "clock", schedule: "0 8 * * *" },
    first: "s1",
    steps: [
      {
        id: "s1",
        kind: "tool",
        title: "list_issues",
        bot: "default",
        source: "mcp",
        server: "github",
        tool: "list_issues",
        required: ["repo"],
        inputs: { repo: { from: "value", value: "gotsfather/hermesgots" } },
        paths: [path("on", "", "s2")],
      },
      {
        id: "s2",
        kind: "ask",
        title: "Sum them up",
        bot: "default",
        words: "Which of these matters most today?",
        inputs: { issues: { from: "step", step: "s1" } },
        paths: [path("on")],
      },
    ],
    updated_at: at,
  })
  runs.push({
    id: "run0",
    automation: automations.get("triage"),
    set_off: "clock",
    started_at: at,
  })
}
seed()

const known = (input, ids) =>
  Boolean(input) && (input.from === "value" ? (input.value ?? "") !== "" : ids.has(input.step))

function needOf(step, ids) {
  const inside = step.paths.find((p) => p.id === BODY[step.kind])
  if (inside && !inside.to) return "Add a step inside it"
  if (step.kind === "each") return known(step.list, ids) ? undefined : "Pick a list"
  if (step.kind === "if" || step.kind === "repeat") {
    const sides = LONE.includes(step.test.op) ? ["left"] : ["left", "right"]
    return sides.every((side) => known(step.test[side], ids)) ? undefined : "Say what to check"
  }
  if (step.kind === "code") return step.code.trim() ? undefined : "Write the code"
  if (!catalogue.some((b) => b.bot === step.bot)) return "Pick a bot"
  if (step.kind === "ask") return step.words.trim() ? undefined : "Say what to ask"
  if (!step.tool) return "Pick a tool"
  const missing = step.required.filter((name) => !known(step.inputs[name], ids))
  return missing.length ? `Needs ${missing.join(", ")}` : undefined
}

function needsOf({ steps }) {
  const ids = new Set(steps.map((s) => s.id))
  return Object.fromEntries(
    steps.flatMap((s) => {
      const need = needOf(s, ids)
      return need ? [[s.id, need]] : []
    }),
  )
}

const reaches = ({ steps }) =>
  steps.flatMap((s) =>
    s.kind === "ask"
      ? [`${s.bot}/ask`]
      : s.kind === "tool"
        ? [`${s.bot}/${s.source}/${s.source === "mcp" ? s.server : s.tool}`]
        : [],
  )

const resultOf = (step) =>
  step.kind === "tool"
    ? (RESULTS[step.tool] ?? "Done")
    : step.kind === "ask"
      ? "The composer losing focus: it happens on every rotate, so start there."
      : step.kind === "code"
        ? 2
        : step.kind === "if"
          ? true
          : null

const fails = (step) => /fail/i.test(`${step.title} ${step.code ?? ""}`)

/**
 * The entries a run of these steps will have, in the order they start. `from` and `to` are in steps
 * of the clock; a loop's own entry is open while its body runs.
 */
function planOf({ first, steps }) {
  const byId = new Map(steps.map((s) => [s.id, s]))
  const entries = []
  const rounds = {}
  let clock = 0
  let failed = false
  const walk = (id, loop, item) => {
    let at = byId.get(id)
    let last = null
    while (at && at.id !== loop && !failed) {
      rounds[at.id] = (rounds[at.id] ?? 0) + 1
      const entry = {
        step_id: at.id,
        round: rounds[at.id],
        ...(item !== undefined && { item }),
        from: clock,
        went: ONWARD[at.kind],
      }
      entries.push(entry)
      if (at.kind in BODY) {
        const body = at.paths.find((p) => p.id === BODY[at.kind]).to
        if (at.kind === "each") {
          const items = ["The composer loses focus", "The sheet's edge is too faint"]
          entry.result = items.map((one) => walk(body, at.id, one))
        } else entry.result = walk(body, at.id, item)
      } else {
        clock += 1
        failed = fails(at)
        entry.result = resultOf(at)
        if (at.kind === "if") entry.went = "yes"
      }
      entry.to = clock
      entry.failed = failed
      if (at.kind !== "if") last = entry.result
      at = byId.get(at.paths.find((p) => p.id === entry.went)?.to)
    }
    return last
  }
  walk(first)
  return { entries, length: clock, failed }
}

function stateOf(run) {
  const plan = planOf(run.automation)
  const now = run.stopped_at ?? Date.now()
  const passed = (now - run.started_at) / STEP_MS
  const over = passed >= plan.length
  const state = over ? (plan.failed ? "failed" : "done") : run.stopped_at ? "stopped" : "running"
  return { plan, passed, state }
}

function rowOf(run) {
  const { plan, state } = stateOf(run)
  return {
    id: run.id,
    automation_id: run.automation.id,
    set_off: run.set_off,
    state,
    error: state === "failed" ? "The step stopped with an error." : null,
    started_at: run.started_at,
    ended_at:
      state === "running"
        ? null
        : (run.stopped_at ?? run.started_at + Math.round(plan.length * STEP_MS)),
  }
}

function runOf(run) {
  const { plan, passed } = stateOf(run)
  const at = (tick) => run.started_at + Math.round(tick * STEP_MS)
  const { id, name, when, first, steps } = run.automation
  return {
    ...rowOf(run),
    automation: { id, name, when, first, steps },
    steps: plan.entries
      .filter((e) => e.from <= passed)
      .map(({ from, to, result, failed, went, ...entry }, seq) => {
        const ended = to <= passed
        const state = !ended ? "running" : failed ? "failed" : "done"
        return {
          ...entry,
          seq,
          state,
          result: state === "done" ? result : null,
          count: state === "done" && Array.isArray(result) ? result.length : null,
          cut: false,
          error: state === "failed" ? "The step stopped with an error." : null,
          went: state === "done" ? went : null,
          started_at: at(from),
          ended_at: ended ? at(to) : null,
        }
      }),
  }
}

const runsOf = (id) => runs.filter((r) => r.automation.id === id).toReversed()

/** The mock's timers all go at eight in the morning. */
const nextEight = () => {
  const at = new Date()
  if (at.getHours() >= 8) at.setDate(at.getDate() + 1)
  return at.setHours(8, 0, 0, 0)
}

function view(automation) {
  const last = runsOf(automation.id)[0]
  return {
    ...automation,
    needs: needsOf(automation),
    next_at: automation.on && automation.when.kind === "clock" ? nextEight() : null,
    last_run: last ? rowOf(last) : null,
  }
}

const bodyOf = ({ name, when, first, steps }) => ({ name, when, first, steps })

export async function handleAutomations(req, res, pathname, { named, json, readBody }) {
  if (pathname !== ROOT && !pathname.startsWith(`${ROOT}/`)) return false
  const answer = (body, status = 200) =>
    json(res, status, { object: "gots.automation", ...body }) ?? true
  const refuse = (status, message, code) =>
    json(res, status, { error: { message, ...(code && { code }) } }) ?? true
  if (named)
    return refuse(
      403,
      "Only the main profile opens this host's automations.",
      "not_default_profile",
    )
  const post = req.method === "POST"
  const body = post ? await readBody(req) : {}
  const route = pathname.slice(ROOT.length + 1).split("/")

  if (route[0] === "tools") {
    if (!post) return answer({ bots: catalogue, code: true })
    const group = catalogue
      .find((b) => b.bot === body.bot)
      ?.groups.find((g) => g.server === body.server)
    if (!group) return refuse(404, "This bot doesn't have that server switched on.")
    if (group.state === "not_read") Object.assign(group, { state: "ready", tools: [CREATE_TICKET] })
    return answer({ group })
  }
  if (route[0] === "runs") {
    const run = runs.find((r) => r.id === route[1])
    if (!run) return refuse(404, "This run is gone.")
    if (route[2] === "steps") return answer({ step: runOf(run).steps[Number(route[3])] })
    if (route[2] === "stop" && stateOf(run).state === "running") run.stopped_at = Date.now()
    return answer({ run: runOf(run) })
  }
  if (!route[0]) {
    if (!post) return answer({ automations: [...automations.values()].toReversed().map(view) })
    const automation = { ...bodyOf(body), id: `auto${++made}`, on: false, updated_at: Date.now() }
    automations.set(automation.id, automation)
    return answer({ automation: view(automation) }, 201)
  }

  const [id, action] = route
  const held = automations.get(id)
  if (!held) return refuse(404, "This automation is gone.")
  if (action === "runs") return answer({ runs: runsOf(id).map(rowOf) })
  if (action === "remove") {
    automations.delete(id)
    return answer({})
  }
  const stale = () => body.base !== held.updated_at
  const CHANGED = [409, "It was changed somewhere else.", "changed"]
  if (action === "on") {
    if (body.on && stale()) return refuse(...CHANGED)
    if (body.on && !held.first) return refuse(409, "Add a step first.")
    if (body.on && Object.keys(needsOf(held)).length) return refuse(409, "Finish its steps first.")
    const next = { ...held, on: body.on === true }
    automations.set(id, next)
    return answer({ automation: view(next) })
  }
  if (action === "run") {
    if (!held.on) return refuse(409, "Turn it on first.")
    if (runsOf(id).some((r) => stateOf(r).state === "running"))
      return refuse(409, "It is already running.")
    const run = {
      id: `run${runs.length}`,
      automation: held,
      set_off: "hand",
      started_at: Date.now(),
    }
    runs.push(run)
    return answer({ run: runOf(run) }, 202)
  }
  if (!post) return answer({ automation: view(held) })
  if (stale()) return refuse(...CHANGED)
  const allowed = new Set(reaches(held))
  const next = {
    ...held,
    ...bodyOf(body),
    updated_at: Math.max(Date.now(), held.updated_at + 1),
  }
  next.on =
    held.on &&
    Boolean(next.first) &&
    !Object.keys(needsOf(next)).length &&
    reaches(next).every((one) => allowed.has(one))
  automations.set(id, next)
  return answer({ automation: view(next) })
}
