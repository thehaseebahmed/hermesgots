/**
 * Automations as the plugin sends them, and the rules the app builds them by: what a tool's schema
 * asks for, what a step still needs, whose results it may use and where its ways out may go.
 */
import { choiceOf, describeChoice } from "./schedule.ts"

export type Input =
  | { from: "value"; value: unknown }
  | { from: "step"; step: string; field?: string }
  | { from: "item"; step: string; field?: string }

export type Inputs = Record<string, Input>

export type TestOp = "is" | "is_not" | "contains" | "more" | "less" | "empty" | "not_empty"

export interface Test {
  left?: Input
  op: TestOp
  right?: Input
}

export interface Path {
  id: string
  name: string
  to: string | null
}

interface Base {
  id: string
  title: string
  paths: Path[]
}

export type Step = Base &
  (
    | {
        kind: "tool"
        bot: string
        source: "mcp" | "builtin"
        server?: string
        tool: string
        inputs: Inputs
        /** The required arguments' names, as the tool's schema had them when it was picked. */
        required: string[]
      }
    | { kind: "ask"; bot: string; words: string; inputs: Inputs }
    | { kind: "code"; code: string; inputs: Inputs }
    | { kind: "if"; test: Test }
    | { kind: "each"; list?: Input }
    | { kind: "repeat"; test: Test; times: number }
  )

export type StepKind = Step["kind"]
export type StepOf<K extends StepKind> = Extract<Step, { kind: K }>

/** Every field of every kind, for a change to one step. */
export type StepChange = Partial<
  Omit<StepOf<"tool">, "kind" | "id"> &
    Omit<StepOf<"ask">, "kind" | "id"> &
    Omit<StepOf<"code">, "kind" | "id"> &
    Omit<StepOf<"each">, "kind" | "id"> &
    Omit<StepOf<"repeat">, "kind" | "id">
>

export type When = { kind: "hand" } | { kind: "clock"; schedule: string }

export interface Automation {
  id: string
  name: string
  on: boolean
  when: When
  /** The first step's id, or "" with no steps. */
  first: string
  steps: Step[]
  /** The host's own list of unfinished steps. */
  needs: Record<string, string>
  next_at: number | null
  last_run: RunRow | null
  updated_at: number
}

export interface Tool {
  name: string
  description: string
  schema: unknown
}

export interface ToolGroup {
  source: "mcp" | "builtin"
  server?: string
  label: string
  state: "ready" | "not_read" | "failed"
  reason?: string
  tools: Tool[]
}

export interface Catalogue {
  object: string
  bots: { bot: string; name: string; groups: ToolGroup[] }[]
  /** False where the host has no JavaScript engine. */
  code: boolean
}

export interface RunRow {
  id: string
  automation_id: string
  set_off: "hand" | "clock"
  state: "running" | "done" | "failed" | "stopped"
  started_at: number
  ended_at: number | null
  error?: string
}

export interface RunStep {
  /** Its place in the run, which its whole result is asked for by. */
  seq: number
  step_id: string
  /** Which time this step ran, from 1. */
  round: number
  item?: unknown
  state: "running" | "done" | "failed"
  result: unknown
  /** `result` is only the start, as text. The host has the rest. */
  more?: boolean
  /** How many the result lists, where it is a list. */
  count?: number
  /** Too long for the host to keep whole. */
  cut: boolean
  error?: string
  went?: string
  started_at: number
  ended_at: number | null
}

export interface Run extends RunRow {
  steps: RunStep[]
  /** The automation as it ran. */
  automation: Automation
}

export interface Field {
  name: string
  label: string
  type: "text" | "number" | "switch" | "select" | "json"
  required: boolean
  description?: string
  options?: (string | number)[]
}

/** The ways out a step of each kind has, in the order they are drawn. */
const PATHS: Record<StepKind, [string, string][]> = {
  tool: [["on", ""]],
  ask: [["on", ""]],
  code: [["on", ""]],
  if: [
    ["yes", "Yes"],
    ["no", "No"],
  ],
  each: [
    ["each", "Each item"],
    ["done", "Done"],
  ],
  repeat: [
    ["again", "Repeat"],
    ["done", "Done"],
  ],
}

/** The way out the main line follows. */
const ONWARD: Record<StepKind, string> = {
  tool: "on",
  ask: "on",
  code: "on",
  if: "yes",
  each: "done",
  repeat: "done",
}

export const TEST_OPS: Record<TestOp, string> = {
  is: "is",
  is_not: "is not",
  contains: "contains",
  more: "is more than",
  less: "is less than",
  empty: "is empty",
  not_empty: "is not empty",
}

export const takesRight = (op: TestOp) => op !== "empty" && op !== "not_empty"

export const isLoop = (s: Step | undefined): s is StepOf<"each" | "repeat"> =>
  s?.kind === "each" || s?.kind === "repeat"

export const stepById = (a: Automation, id: string | null) => a.steps.find((s) => s.id === id)

export const onwardOf = (s: Step) => s.paths.find((p) => p.id === ONWARD[s.kind])

export const whenWords = (when: When) =>
  when.kind === "hand" ? "Manual trigger" : describeChoice(choiceOf(when.schedule))

/** A step of a kind before anything is filled in. Its ways out get their ends where it is put. */
export function newStep(kind: StepKind, more: StepChange = {}): Step {
  const fresh: Record<StepKind, object> = {
    tool: { title: "Run a tool", bot: "", source: "mcp", tool: "", inputs: {}, required: [] },
    ask: { title: "Ask a bot", bot: "", words: "", inputs: {} },
    code: { title: "Run code", code: "", inputs: {} },
    if: { title: "If", test: { op: "not_empty" } },
    each: { title: "For each item" },
    repeat: { title: "Repeat until", test: { op: "not_empty" }, times: 5 },
  }
  const paths = PATHS[kind].map(([id, name]) => ({ id, name, to: null }))
  return { id: "", kind, paths, ...fresh[kind], ...more } as Step
}

interface Schema {
  type?: string | string[]
  title?: string
  description?: string
  enum?: unknown[]
  properties?: Record<string, Schema>
  required?: string[]
}

function typeOf({ type, enum: options }: Schema): Field["type"] {
  if (options?.length && options.every((o) => typeof o === "string" || typeof o === "number"))
    return "select"
  const types = [type].flat().filter((t) => t !== "null")
  if (types.length !== 1) return "json"
  if (types[0] === "string") return "text"
  if (types[0] === "number" || types[0] === "integer") return "number"
  return types[0] === "boolean" ? "switch" : "json"
}

/** The fields a tool's form draws from the JSON Schema of its arguments. */
export function fieldsOf(schema: unknown): Field[] {
  const { properties = {}, required = [] } = (schema ?? {}) as Schema
  return Object.entries(properties).map(([name, property]) => {
    const type = typeOf(property)
    return {
      name,
      label: property.title ?? name,
      type,
      required: required.includes(name),
      ...(property.description && { description: property.description }),
      ...(type === "select" && { options: property.enum as (string | number)[] }),
    }
  })
}

/**
 * What picking a tool writes into its step. A switch it requires starts off, since off is already an
 * answer.
 */
export function pickedTool(bot: string, group: ToolGroup, tool: Tool) {
  const fields = fieldsOf(tool.schema)
  return {
    title: tool.name,
    bot,
    source: group.source,
    server: group.server,
    tool: tool.name,
    required: fields.filter((f) => f.required).map((f) => f.name),
    inputs: Object.fromEntries(
      fields
        .filter((f) => f.required && f.type === "switch")
        .map((f): [string, Input] => [f.name, { from: "value", value: false }]),
    ),
  }
}

export const groupOf = (step: StepOf<"tool">, tools?: Catalogue) =>
  tools?.bots
    .find((b) => b.bot === step.bot)
    ?.groups.find((g) => g.source === step.source && g.server === step.server)

export const toolOf = (step: StepOf<"tool">, tools?: Catalogue) =>
  groupOf(step, tools)?.tools.find((t) => t.name === step.tool)

const loopsAround = (a: Automation, id: string): Step[] =>
  a.steps.filter((s) => isLoop(s) && bodyOf(a, s.id).has(id))

/** The steps a loop goes round: what its first way leads to, until it comes back. */
function bodyOf(a: Automation, loop: string): Set<string> {
  const body = new Set<string>()
  const walk = (id: string | null) => {
    const step = stepById(a, id)
    if (!step || step.id === loop || body.has(step.id)) return
    body.add(step.id)
    step.paths.forEach((p) => walk(p.to))
  }
  walk(stepById(a, loop)?.paths[0].to ?? null)
  return body
}

/** A way back to the loop it is in, or a loop with nothing in it yet. */
export const isBack = (a: Automation, from: string, to: string) =>
  isLoop(stepById(a, to)) && (from === to || bodyOf(a, to).has(from))

/**
 * For each step, the steps every way to it goes through. A repeat stands twice, since it is entered
 * before its body and checked after it: `id` and `id#`.
 */
function dominators(a: Automation): Map<string, Set<string>> {
  const next = new Map<string, string[]>()
  for (const s of a.steps) {
    const body = s.kind === "repeat" ? bodyOf(a, s.id) : undefined
    for (const p of s.paths) {
      const froms = body ? (p.id === "again" ? [s.id, `${s.id}#`] : [`${s.id}#`]) : [s.id]
      for (const from of froms) {
        const to = stepById(a, p.to)
        if (!to) continue
        const backToRepeat = to.kind === "repeat" && (to.id === s.id || bodyOf(a, to.id).has(s.id))
        next.set(from, [...(next.get(from) ?? []), backToRepeat ? `${to.id}#` : to.id])
      }
    }
  }
  const order: string[] = []
  const reach = (node: string) => {
    if (order.includes(node)) return
    order.push(node)
    next.get(node)?.forEach(reach)
  }
  if (stepById(a, a.first)) reach(a.first)
  const dom = new Map(order.map((n) => [n, new Set(n === a.first ? [n] : order)]))
  for (let changed = true; changed;) {
    changed = false
    for (const node of order.slice(1)) {
      const before = order.filter((n) => next.get(n)?.includes(node)).map((n) => dom.get(n)!)
      const met = new Set(
        [...before[0]].filter((n) => before.every((set) => set.has(n))).concat(node),
      )
      if (met.size !== dom.get(node)!.size) {
        dom.set(node, met)
        changed = true
      }
    }
  }
  return dom
}

/** The steps whose result a step may read, and the loops whose current item it may. */
export function usableBy(a: Automation, id: string): { results: Step[]; items: Step[] } {
  const step = stepById(a, id)
  const items = loopsAround(a, id).filter((s) => s.kind === "each")
  const made = dominators(a).get(step?.kind === "repeat" ? `${id}#` : id)
  const results = a.steps.filter(
    (s) =>
      s.id !== id &&
      // A repeat has its result once it is through: its last body step's.
      made?.has(s.kind === "repeat" ? `${s.id}#` : s.id) &&
      // An If chooses a way and has no result of its own.
      s.kind !== "if" &&
      !items.some((item) => item.id === s.id),
  )
  return { results, items }
}

const isBlank = (input: Input | undefined) =>
  !input ||
  (input.from === "value"
    ? input.value === undefined || input.value === null || input.value === ""
    : !input.step)

function inputsOf(step: Step): (Input | undefined)[] {
  if (step.kind === "each") return [step.list]
  if (step.kind === "if" || step.kind === "repeat")
    return [step.test.left, takesRight(step.test.op) ? step.test.right : undefined]
  return Object.values(step.inputs)
}

function unfilled(step: Step, tools?: Catalogue): string | undefined {
  switch (step.kind) {
    case "tool": {
      if (!step.bot || !step.tool) return "Pick a tool"
      const tool = toolOf(step, tools)
      if (!tool)
        return groupOf(step, tools)?.state === "ready" ? "This tool isn’t there now" : undefined
      const missing = fieldsOf(tool.schema).find((f) => f.required && isBlank(step.inputs[f.name]))
      return missing && `Needs ${missing.label}`
    }
    case "ask":
      if (!step.bot) return "Pick a bot"
      return step.words.trim() ? undefined : "Say what to ask"
    case "code":
      if (tools?.code === false) return "This host can’t run code"
      return step.code.trim() ? undefined : "Needs code"
    case "each":
      return isBlank(step.list) ? "Needs a list" : undefined
    default:
      if (isBlank(step.test.left)) return "Needs something to check"
      return takesRight(step.test.op) && isBlank(step.test.right)
        ? "Needs something to compare with"
        : undefined
  }
}

/** What a step still needs before the automation can run, or nothing. */
export function needOf(step: Step, a: Automation, tools?: Catalogue): string | undefined {
  const need = unfilled(step, tools)
  if (need) return need
  const usable = usableBy(a, step.id)
  const lost = inputsOf(step).some(
    (input) =>
      input &&
      input.from !== "value" &&
      !usable[input.from === "step" ? "results" : "items"].some((s) => s.id === input.step),
  )
  return lost ? "Uses a step that doesn’t run before it" : undefined
}

/** Each unfinished step's need. The host's own list stands for a tool the app has no schema of. */
export function needsOf(a: Automation, tools?: Catalogue): Record<string, string> {
  return Object.fromEntries(
    a.steps.flatMap((s) => {
      const unknown = !tools || (s.kind === "tool" && !toolOf(s, tools))
      const need = needOf(s, a, tools) ?? (unknown ? a.needs[s.id] : undefined)
      return need ? [[s.id, need]] : []
    }),
  )
}

/** A line of steps: from one, always by its main way on, until the end or a step already drawn. */
export function lineFrom(a: Automation, id: string | null, known: string[] = []): Step[] {
  const line: Step[] = []
  let at = stepById(a, id)
  while (at && !known.includes(at.id) && !line.includes(at)) {
    line.push(at)
    at = stepById(a, onwardOf(at)?.to ?? null)
  }
  return line
}

export const spineOf = (a: Automation) => lineFrom(a, a.first)

/** Whether a run can get from one step to another without going back round a loop. */
function reaches(a: Automation, from: string, to: string, seen = new Set<string>()): boolean {
  if (from === to) return true
  if (seen.has(from)) return false
  seen.add(from)
  return Boolean(
    stepById(a, from)?.paths.some(
      (p) => p.to && !isBack(a, from, p.to) && reaches(a, p.to, to, seen),
    ),
  )
}

/** Steps nothing leads to, which a run would never reach. */
export const looseOf = (a: Automation) => a.steps.filter((s) => !reaches(a, a.first, s.id))

/**
 * Where a way out may point: never round in a circle, and never into or out of a loop, except back
 * to the loop it is in.
 */
export function targetsOf(a: Automation, from: string, path: string): Step[] {
  const step = stepById(a, from)
  if (!step) return a.steps
  const around = loopsAround(a, from)
  if (isLoop(step) && path === step.paths[0].id) around.push(step)
  const inner = around.reduce<Step | undefined>(
    (best, s) =>
      !best || loopsAround(a, s.id).length >= loopsAround(a, best.id).length ? s : best,
    undefined,
  )
  const scope = (loops: Step[]) =>
    loops
      .map((s) => s.id)
      .sort()
      .join()
  const loose = new Set(looseOf(a).map((s) => s.id))
  return a.steps.filter((to) => {
    if (to === inner) return true
    if (to.id === from || reaches(a, to.id, from)) return false
    return loose.has(to.id) || scope(loopsAround(a, to.id)) === scope(around)
  })
}

export const pointTo = (a: Automation, from: string, path: string, to: string | null) => ({
  ...a,
  steps: a.steps.map((s) =>
    s.id === from ? { ...s, paths: s.paths.map((p) => (p.id === path ? { ...p, to } : p)) } : s,
  ),
})

/** Puts a new step into a path, between the step it leaves and the one it went to. */
export function insertStep(
  a: Automation,
  from: string,
  path: string | null,
  made: Step,
): { automation: Automation; id: string } {
  let n = a.steps.length + 1
  while (stepById(a, `s${n}`)) n += 1
  const id = `s${n}`
  const at = a.steps.findIndex((s) => s.id === from)
  const to = at < 0 ? a.first || null : (a.steps[at].paths.find((p) => p.id === path)?.to ?? null)
  const paths = made.paths.map((p) => ({
    ...p,
    to: isLoop(made) && p.id === made.paths[0].id ? id : to,
  }))
  const { steps } = pointTo(a, from, path ?? "", id)
  steps.splice(at + 1, 0, { ...made, id, paths })
  return { automation: { ...a, first: at < 0 ? id : a.first, steps }, id }
}

/** Takes a step out; whatever led to it goes on to where it went. */
export function removeStep(a: Automation, id: string): Automation {
  const gone = stepById(a, id)
  const onward = (gone && onwardOf(gone)?.to) ?? null
  const next = onward === id ? null : onward
  return {
    ...a,
    first: a.first === id ? (next ?? "") : a.first,
    steps: a.steps
      .filter((s) => s.id !== id)
      .map((s) => ({ ...s, paths: s.paths.map((p) => (p.to === id ? { ...p, to: next } : p)) })),
  }
}

/** Where each step stands on the map: rows by how far in it is, a column to the side off the main line. */
export function placesOf(a: Automation): Record<string, { row: number; col: number }> {
  // What follows a loop also stands under the steps that go back to it.
  const below = (s: Step) =>
    s.paths.flatMap((p) => {
      if (!p.to) return []
      if (!isBack(a, s.id, p.to)) return [p.to]
      const after = onwardOf(stepById(a, p.to)!)?.to
      return after && p.to !== s.id ? [after] : []
    })
  const row: Record<string, number> = {}
  const walk = (id: string, depth: number, seen: string[]) => {
    const s = stepById(a, id)
    if (!s || seen.includes(s.id)) return
    row[s.id] = Math.max(row[s.id] ?? 0, depth)
    for (const to of below(s)) walk(to, row[s.id] + 1, [...seen, s.id])
  }
  walk(a.first, 1, [])
  const spine = spineOf(a)
  const taken = new Set<string>()
  let foot = Math.max(...Object.values(row), 0)
  const places: Record<string, { row: number; col: number }> = {}
  for (const s of [...spine, ...a.steps.filter((x) => !spine.includes(x))]) {
    // A step nothing leads to stands at the foot, so it is seen and can be linked.
    const loose = row[s.id] === undefined
    if (loose) foot += 1
    const r = loose ? foot : row[s.id]
    let col = loose || spine.includes(s) ? 0 : 1
    while (taken.has(`${r}:${col}`)) col += 1
    taken.add(`${r}:${col}`)
    places[s.id] = { row: r, col }
  }
  return places
}

export interface Allows {
  bot: string
  /** MCP servers, each with every tool on it, since a host allows a server and not a tool. */
  servers: string[]
  /** Built-in tools. */
  tools: string[]
  asked: boolean
}

/** What turning an automation on allows, bot by bot. */
export function allowsOf(a: Automation): Allows[] {
  const bots = new Map<string, Allows>()
  const of = (bot: string) => {
    const held = bots.get(bot) ?? { bot, servers: [], tools: [], asked: false }
    bots.set(bot, held)
    return held
  }
  const add = (list: string[], name: string) => {
    if (!list.includes(name)) list.push(name)
  }
  for (const s of a.steps) {
    if (s.kind === "ask" && s.bot) of(s.bot).asked = true
    if (s.kind !== "tool" || !s.bot || !s.tool) continue
    if (s.source === "mcp") add(of(s.bot).servers, s.server ?? "")
    else add(of(s.bot).tools, s.tool)
  }
  return [...bots.values()]
}

/** A result as the text it is shown as. */
export const asText = (value: unknown) =>
  value === undefined ? "" : typeof value === "string" ? value : JSON.stringify(value, null, 2)
