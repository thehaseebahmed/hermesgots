/**
 * The rules an automation is built by, on the shapes the plugin sends: what a tool's schema asks
 * for, what a step still needs, whose results it may use and where its ways out may go.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  allowsOf,
  asText,
  fieldsOf,
  insertStep,
  looseOf,
  needOf,
  needsOf,
  newStep,
  pickedTool,
  placesOf,
  removeStep,
  targetsOf,
  usableBy,
} from "../src/lib/automation-plan.ts"

const on = (to) => [{ id: "on", name: "", to }]
const step = (id, kind, paths, more = {}) => ({ id, kind, title: id, paths, ...more })
const value = (v) => ({ from: "value", value: v })
const from = (id, field) => ({ from: "step", step: id, ...(field && { field }) })

const tool = (id, to, inputs = {}, more = {}) =>
  step(id, "tool", on(to), {
    bot: "coder",
    source: "mcp",
    server: "github",
    tool: "create_issue",
    inputs,
    ...more,
  })

const code = (id, to) => step(id, "code", on(to), { code: "return 1", inputs: {} })

/** list → if → (yes) each → [ask → back] → (done) repeat → [probe → back] → (done) end. */
const flow = () => ({
  id: "a",
  name: "Triage",
  on: false,
  when: { kind: "hand" },
  first: "list",
  needs: {},
  steps: [
    tool("list", "any", { title: value("x") }),
    step(
      "any",
      "if",
      [
        { id: "yes", name: "Yes", to: "each" },
        { id: "no", name: "No", to: "other" },
      ],
      { test: { left: from("list"), op: "not_empty" } },
    ),
    step(
      "each",
      "each",
      [
        { id: "each", name: "Each item", to: "ask" },
        { id: "done", name: "Done", to: "repeat" },
      ],
      { list: from("list") },
    ),
    step("ask", "ask", on("each"), { bot: "coder", words: "Is it small?", inputs: {} }),
    step(
      "repeat",
      "repeat",
      [
        { id: "again", name: "Repeat", to: "probe" },
        { id: "done", name: "Done", to: null },
      ],
      { test: { left: from("probe"), op: "is", right: value("ok") }, times: 5 },
    ),
    code("probe", "repeat"),
    code("other", "repeat"),
  ],
})

const schema = {
  type: "object",
  required: ["title", "count"],
  properties: {
    title: { type: "string", description: "The issue's title" },
    count: { type: "integer" },
    draft: { type: "boolean" },
    state: { type: "string", enum: ["open", "closed"] },
    meta: { type: "object", properties: { a: { type: "string" } } },
    tags: { type: "array", items: { type: "string" } },
    note: { type: ["string", "null"] },
  },
}

const catalogue = (groupState = "ready") => ({
  object: "list",
  code: true,
  bots: [
    {
      bot: "coder",
      name: "Coder",
      groups: [
        {
          source: "mcp",
          server: "github",
          label: "github",
          state: groupState,
          tools: groupState === "ready" ? [{ name: "create_issue", description: "", schema }] : [],
        },
      ],
    },
  ],
})

test("a schema becomes text, number, switch, select and JSON fields, the required ones marked", () => {
  assert.deepEqual(
    fieldsOf(schema).map((f) => [f.name, f.type, f.required]),
    [
      ["title", "text", true],
      ["count", "number", true],
      ["draft", "switch", false],
      ["state", "select", false],
      ["meta", "json", false],
      ["tags", "json", false],
      ["note", "text", false],
    ],
  )
  assert.deepEqual(fieldsOf(schema)[3].options, ["open", "closed"])
  assert.equal(fieldsOf(schema)[0].description, "The issue's title")
  assert.deepEqual(fieldsOf(undefined), [])
})

test("a tool step names the first required field it is missing", () => {
  const a = flow()
  const need = (inputs) => needOf(tool("list", "any", inputs), a, catalogue())
  assert.equal(need({}), "Needs title")
  assert.equal(need({ title: value("") }), "Needs title")
  assert.equal(need({ title: value("Bug") }), "Needs count")
  assert.equal(need({ title: value("Bug"), count: value(0) }), undefined)
  // Without the schema only the host can tell.
  assert.equal(needOf(tool("list", "any"), a, catalogue("not_read")), undefined)
  assert.equal(needOf(tool("list", "any", {}, { tool: "" }), a, catalogue()), "Pick a tool")
  assert.equal(
    needOf(tool("list", "any", {}, { tool: "gone" }), a, catalogue()),
    "This tool isn’t there now",
  )
})

test("picking a tool keeps its required names on the step", () => {
  const group = catalogue().bots[0].groups[0]
  const picked = pickedTool("coder", group, group.tools[0])
  assert.deepEqual(
    [picked.bot, picked.source, picked.server, picked.tool, picked.required],
    ["coder", "mcp", "github", "create_issue", ["title", "count"]],
  )
})

test("each other kind says what it needs", () => {
  const a = flow()
  const need = (s, c = catalogue()) => needOf(s, a, c)
  assert.equal(need(newStep("ask", { bot: "coder" })), "Say what to ask")
  assert.equal(need(newStep("ask", { bot: "" })), "Pick a bot")
  assert.equal(need(newStep("code")), "Needs code")
  assert.equal(
    need(code("probe", null), { ...catalogue(), code: false }),
    "This host can’t run code",
  )
  assert.equal(need(newStep("each")), "Needs a list")
  assert.equal(need(newStep("if")), "Needs something to check")
  assert.equal(
    need(newStep("repeat", { test: { left: value("a"), op: "is" } })),
    "Needs something to compare with",
  )
  assert.equal(need(newStep("if", { test: { left: value("a"), op: "empty" } })), undefined)
})

test("a step may use only the results every way to it has made", () => {
  const a = flow()
  const results = (id) => usableBy(a, id).results.map((s) => s.id)
  assert.deepEqual(results("list"), [])
  assert.deepEqual(results("any"), ["list"])
  assert.deepEqual(results("ask"), ["list"])
  // The No side skips the loop, and the two sides meet at the repeat.
  assert.deepEqual(results("probe"), ["list"])
  assert.deepEqual(results("other"), ["list"])
  assert.deepEqual(
    usableBy(a, "ask").items.map((s) => s.id),
    ["each"],
  )
  assert.deepEqual(usableBy(a, "probe").items, [])
  // A repeat checks after its body, so its test reads what the body made.
  assert.deepEqual(results("repeat"), ["list", "probe"])
  const straight = {
    ...a,
    steps: a.steps.map((s) =>
      s.id === "any" ? { ...s, paths: [s.paths[0], { id: "no", name: "No", to: null }] } : s,
    ),
  }
  assert.deepEqual(
    usableBy(straight, "probe").results.map((s) => s.id),
    ["list", "each"],
  )
})

test("what a repeat last returned is usable after it, an If's choice never", () => {
  const a = flow()
  a.steps.at(-3).paths[1].to = "after"
  a.steps.push(code("after", null))
  const results = (id) => usableBy(a, id).results.map((s) => s.id)
  assert.deepEqual(results("after"), ["list", "repeat", "probe"])
  assert.deepEqual(results("probe"), ["list"], "not inside its own body")
})

test("a step that reads a result it can't have says so", () => {
  const a = flow()
  assert.equal(
    needOf({ ...a.steps[3], inputs: { x: from("probe") } }, a, catalogue()),
    "Uses a step that doesn’t run before it",
  )
  assert.equal(
    needOf(
      tool("list", "any", { title: { from: "item", step: "each" }, count: value(1) }),
      a,
      catalogue(),
    ),
    "Uses a step that doesn’t run before it",
  )
})

test("the host's list of unfinished steps stands where the app can't tell", () => {
  const a = { ...flow(), needs: { list: "Needs repo" } }
  assert.deepEqual(needsOf(a, catalogue("not_read")), { list: "Needs repo" })
  assert.deepEqual(needsOf(flow(), catalogue()), { list: "Needs count" })
})

test("a new step goes into its path, and a loop or an If goes on to where the path went", () => {
  const a = flow()
  const loop = insertStep(a, "list", "on", newStep("each"))
  const made = loop.automation.steps.find((s) => s.id === loop.id)
  assert.equal(loop.automation.steps.find((s) => s.id === "list").paths[0].to, loop.id)
  assert.deepEqual(
    made.paths.map((p) => [p.id, p.to]),
    [
      ["each", loop.id],
      ["done", "any"],
    ],
  )
  const branch = insertStep(a, "when", null, newStep("if"))
  assert.equal(branch.automation.first, branch.id)
  assert.deepEqual(
    branch.automation.steps.find((s) => s.id === branch.id).paths.map((p) => p.to),
    ["list", "list"],
  )
  const inBody = insertStep(a, "ask", "on", newStep("code"))
  assert.equal(inBody.automation.steps.find((s) => s.id === inBody.id).paths[0].to, "each")
})

test("a removed step is passed over, and a step nothing leads to is kept and placed", () => {
  const a = removeStep(flow(), "ask")
  assert.equal(a.steps.find((s) => s.id === "each").paths[0].to, "each")
  const cut = removeStep(flow(), "any")
  assert.deepEqual(
    looseOf(cut).map((s) => s.id),
    ["other"],
  )
  const places = placesOf(flow())
  assert.ok(places.repeat.row > places.ask.row, "what follows a loop stands under its body")
  assert.equal(new Set(Object.values(places).map((p) => `${p.row}:${p.col}`)).size, 7)
})

test("a way out never closes a circle, except back to the loop it is in", () => {
  const a = flow()
  const ids = (from_, path) => targetsOf(a, from_, path).map((s) => s.id)
  assert.deepEqual(ids("ask", "on"), ["each"])
  assert.deepEqual(ids("any", "no"), ["each", "repeat", "other"])
  assert.deepEqual(ids("each", "each"), ["each", "ask"], "an empty body goes straight back")
  assert.deepEqual(ids("each", "done"), ["repeat", "other"])
})

test("turning on allows each bot's servers, built-in tools and questions", () => {
  const a = flow()
  a.steps.push(
    tool(
      "shell",
      null,
      {},
      { source: "builtin", server: undefined, tool: "terminal", bot: "homelab" },
    ),
    tool("more", null, {}, { tool: "add_label" }),
  )
  assert.deepEqual(allowsOf(a), [
    { bot: "coder", servers: ["github"], tools: [], asked: true },
    { bot: "homelab", servers: [], tools: ["terminal"], asked: false },
  ])
})

test("a result reads as text", () => {
  assert.equal(asText("<b>hi</b>"), "<b>hi</b>")
  assert.equal(asText({ a: 1 }), '{\n  "a": 1\n}')
  assert.equal(asText(0), "0")
  assert.equal(asText(undefined), "")
})
