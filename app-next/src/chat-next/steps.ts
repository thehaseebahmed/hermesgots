/**
 * What each step of a reply's work shows when its block is open: a thought as its own words, a
 * command with what ran and what came back, an edit as its diff, a run of reads and searches folded
 * into one, a skill read as its name and text. Read from the call's own arguments and result, which Hermes's transcript keeps whole; a
 * live call has only the host's preview, so it shows what that preview says and no more. Pure, so
 * `scripts/test-chat-steps.mjs` drives it without a screen.
 */
import type { ToolEvent } from "../lib/db.ts"
import { readEnvelope } from "../lib/json-envelope.ts"
import { fileNameOf } from "../lib/media-kind.ts"
import { parseArgs } from "../lib/tool-calls.ts"
import { callOutcome, exitCode, kindOf } from "../lib/tools.ts"

import { PRUNED, type ToolCall } from "./fold.ts"

export type StepKind = "thought" | "command" | "edit" | "read" | "search" | "web" | "other"

/** One line of a diff: added, removed, context, or the gap between two hunks. */
export interface DiffLine {
  k: "add" | "del" | "ctx" | "gap"
  t: string
  /** Its line in the file: the old file's for a removed line, the new file's otherwise. A diff that
   * holds no line numbers, as two strings matched against each other, leaves it out. */
  n?: number
}

/** One step of a reply's work. */
export interface Step {
  kind: StepKind
  /** The step in plain words: "Read app.log", "Ran a command", or the thought itself. */
  t: string
  running?: boolean
  failed?: boolean
  /** What the call was given: the command it ran, the query it searched, the file it edited. */
  input?: string
  /** Where a command ran: the working directory it was given, when it was given one. */
  dir?: string
  /** What came back, line by line. */
  output?: string[]
  exit?: number
  /** Why it failed, in the tool's own words. */
  error?: string
  diff?: DiffLine[]
  added?: number
  removed?: number
  /** Hermes cleared the output to save room and kept only a summary. */
  trimmed?: boolean
  /** The live stream cut the result short; the rest comes when the reply ends. */
  partial?: boolean
  /** A folded run of reads and searches: each file's name or each search's words. */
  items?: string[]
  /** A skill the bot read (`skill_view`): its name, and its text where the result held it. */
  skill?: { name: string; text?: string; cut?: boolean }
}

/** The most lines of output or diff a step keeps, so one huge result can't weigh the chat down. */
export const MAX_LINES = 400
/** The most of a skill's text a step keeps; a longer skill shows this much and says it goes on. */
export const MAX_SKILL_CHARS = 40_000
/** A diff worked out in the app compares at most this many line pairs, else it shows old then new. */
const MAX_PAIRS = 250_000

const KIND_OF: Record<string, StepKind> = {
  ran: "command",
  read: "read",
  edited: "edit",
  created: "edit",
  code: "search",
  web: "web",
  browsed: "web",
}

/** "Exit 1" when a command failed, else nothing: the card and the panel word it the same. */
export const exitOf = (step: { exit?: number }) =>
  step.exit !== undefined && step.exit !== 0 ? `Exit ${step.exit}` : undefined

/** Text as lines: Windows line ends made plain, a trailing line break dropped, nothing as no lines. */
export const linesOf = (text: string) => {
  const lines = text.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n")
  return lines.length === 1 && lines[0] === "" ? [] : lines
}

/** The last `MAX_LINES` lines: a command's ending is the part that matters. */
const tail = (lines: string[]) => (lines.length > MAX_LINES ? lines.slice(-MAX_LINES) : lines)

const record = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

const text = (value: unknown) => (typeof value === "string" ? value : undefined)

/**
 * A unified diff as lines: file headers dropped, each later hunk opened by a gap, and "no newline"
 * markers left out.
 */
export function unifiedLines(diff: string): DiffLine[] {
  const out: DiffLine[] = []
  // Where the hunk starts in each file, from its `@@ -a,b +c,d @@` head; none until one is read.
  let old: number | undefined
  let now: number | undefined
  const at = (n: number | undefined) => (n === undefined ? {} : { n })
  for (const line of linesOf(diff)) {
    // A V4A patch's diff holds one file after another: the next file's header opens a gap.
    if (line.startsWith("--- ") && out.length && out.at(-1)?.k !== "gap") {
      out.push({ k: "gap", t: "" })
      continue
    }
    if (/^(diff --git |index |--- |\+\+\+ |\\ No newline)/.test(line)) continue
    if (line.startsWith("@@")) {
      if (out.length && out.at(-1)?.k !== "gap") out.push({ k: "gap", t: "" })
      const head = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line)
      old = head ? Number(head[1]) : undefined
      now = head ? Number(head[2]) : undefined
      continue
    }
    if (line.startsWith("+")) {
      out.push({ k: "add", t: line.slice(1), ...at(now) })
      if (now !== undefined) now++
    } else if (line.startsWith("-")) {
      out.push({ k: "del", t: line.slice(1), ...at(old) })
      if (old !== undefined) old++
    } else {
      out.push({ k: "ctx", t: line.startsWith(" ") ? line.slice(1) : line, ...at(now) })
      if (old !== undefined) old++
      if (now !== undefined) now++
    }
  }
  return out.slice(0, MAX_LINES)
}

/** The lines two texts differ by, matched line by line, for an edit whose result held no diff. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = linesOf(before)
  const b = linesOf(after)
  if (a.length * b.length > MAX_PAIRS)
    return [
      ...a.map((t) => ({ k: "del" as const, t })),
      ...b.map((t) => ({ k: "add" as const, t })),
    ].slice(0, MAX_LINES)
  // Longest common run of lines, from the end, so the walk below reads front to back. On a tie the
  // removed line comes first, as a unified diff writes it.
  const keep = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      keep[i][j] = a[i] === b[j] ? keep[i + 1][j + 1] + 1 : Math.max(keep[i + 1][j], keep[i][j + 1])
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ k: "ctx", t: a[i] })
      i++
      j++
    } else if (j < b.length && (i === a.length || keep[i][j + 1] > keep[i + 1][j])) {
      out.push({ k: "add", t: b[j++] })
    } else {
      out.push({ k: "del", t: a[i++] })
    }
  }
  return out.slice(0, MAX_LINES)
}

/**
 * An edit's lines: the patch's own diff (a V4A patch's covers every file it touched), else the strings
 * it swapped, else a written file's text.
 */
function editOf(
  call: ToolCall,
  args: Record<string, unknown> | undefined,
  failed: boolean,
): Partial<Step> {
  if (call.result && !PRUNED.test(call.result)) {
    const envelope = readEnvelope(call.result)
    const diff = text(envelope?.fields.diff)
    if (diff) return { diff: unifiedLines(diff), ...(envelope?.cut ? { partial: true } : {}) }
  }
  // A failed edit shows only what its own result says it changed: a V4A patch that applied some files.
  if (failed) return {}
  const before = text(args?.old_string)
  const after = text(args?.new_string)
  if (before !== undefined && after !== undefined) return { diff: lineDiff(before, after) }
  const content = text(args?.content)
  if (content !== undefined)
    return {
      diff: linesOf(content)
        .slice(0, MAX_LINES)
        .map((t, i) => ({ k: "add" as const, t, n: i + 1 })),
    }
  return {}
}

/**
 * One edit call's diff on its own, as a changed file's sheet lists its edits apart from the reply. A
 * call whose result says it failed shows only what that result says it changed, as in the reply.
 */
export function editDiffOf(call: ToolCall): DiffLine[] {
  const args = record(call.arguments === undefined ? undefined : parseArgs(call.arguments))
  const failed = callOutcome(call.name, call.result).state !== "ok"
  return editOf(call, args, failed).diff ?? []
}

const SKILL_TOOL = "skill_manage"
const SKILL_READ = "skill_view"

/** A SKILL.md's YAML frontmatter, which the skill's own name and the sheet's title already cover. */
const FRONTMATTER = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/

/**
 * The skill a `skill_view` call read: its name, and its SKILL.md text where the result held it. A
 * failed call's result is its error, never the skill; a live result cut short is marked partial.
 */
function skillReadOf(
  args: Record<string, unknown> | undefined,
  result: string | undefined,
  given: string | undefined,
  failed: boolean,
): Partial<Step> | undefined {
  const envelope = result ? readEnvelope(result) : undefined
  const name = text(args?.name) ?? text(envelope?.fields.name) ?? given
  if (!name) return undefined
  const raw = failed
    ? undefined
    : (text(envelope?.fields.content) ?? (envelope ? undefined : result?.trim() || undefined))
  const body = raw?.replace(FRONTMATTER, "").trim()
  if (!body) return { skill: { name } }
  const cut = body.length > MAX_SKILL_CHARS
  return {
    skill: { name, text: cut ? body.slice(0, MAX_SKILL_CHARS) : body, ...(cut ? { cut } : {}) },
    ...(envelope?.cut ? { partial: true } : {}),
  }
}

/**
 * A skill's edits as one diff: each operation of a batch (`operations`), or the call itself. A patch
 * is the strings it swapped; a new or rewritten SKILL.md and a written file are their text. Hermes's
 * skill tool returns no diff of its own, so these are read from what the call was given. Deletes and
 * removals change no lines and add none.
 */
function skillEditOf(args: Record<string, unknown> | undefined): Partial<Step> | undefined {
  if (!args) return undefined
  const ops = Array.isArray(args.operations)
    ? args.operations.map(record).filter((op): op is Record<string, unknown> => op !== undefined)
    : [args]
  const diff: DiffLine[] = []
  const files: string[] = []
  for (const op of ops) {
    const action = text(op.action)
    const before = text(op.old_string)
    const after = text(op.new_string)
    const written =
      action === "write_file"
        ? text(op.file_content)
        : action === "create" || action === "edit"
          ? text(op.content)
          : undefined
    const lines =
      action === "patch" && before !== undefined && after !== undefined
        ? lineDiff(before, after)
        : written !== undefined
          ? linesOf(written).map((t, i) => ({ k: "add" as const, t, n: i + 1 }))
          : undefined
    if (!lines?.length) continue
    if (diff.length) diff.push({ k: "gap", t: "" })
    diff.push(...lines)
    const name = text(op.name) ?? text(args.name)
    const file = text(op.file_path) ?? (action === "write_file" ? undefined : "SKILL.md")
    files.push([name, file].filter(Boolean).join("/"))
  }
  if (!diff.length) return undefined
  return {
    kind: "edit",
    diff: diff.slice(0, MAX_LINES),
    ...(files.length
      ? { input: files.length === 1 ? files[0] : `${files[0]} and ${files.length - 1} more` }
      : {}),
  }
}

/** What a command printed: the envelope's output, else the result as it came. */
function outputOf(result: string): Partial<Step> {
  const envelope = readEnvelope(result)
  if (!envelope) return { output: tail(linesOf(result)) }
  const out = text(envelope.fields.output) ?? text(envelope.fields.stdout) ?? ""
  return { output: tail(linesOf(out)), ...(envelope.cut ? { partial: true } : {}) }
}

/**
 * One call as a step: its words from `words`, and what it ran on and gave back from the call itself.
 * A running call shows only what it was given, since the host sends nothing more until it ends.
 */
export function callStep(call: ToolCall, tool: ToolEvent, words: string): Step {
  const kind = KIND_OF[kindOf(tool).id] ?? "other"
  const args = record(call.arguments === undefined ? undefined : parseArgs(call.arguments))
  const running = tool.status === "running"
  const step: Step = {
    kind,
    t: words,
    ...(running ? { running } : {}),
    ...(tool.status === "failed" ? { failed: true } : {}),
    ...(tool.error ? { error: tool.error } : {}),
  }
  const label = (tool.label ?? "").trim()
  const given = label && label !== tool.tool ? label : undefined
  const result = call.result
  const trimmed = !!result && PRUNED.test(result)
  if (trimmed) step.trimmed = true
  if (kind === "command") {
    step.input = text(args?.command) ?? text(args?.code) ?? given
    const dir = text(args?.workdir)
    if (dir) step.dir = dir
    if (result && !trimmed && !running) {
      Object.assign(step, outputOf(result))
      const exit = exitCode(result)
      if (exit !== undefined) step.exit = exit
    }
  } else if (kind === "edit") {
    step.input = text(args?.path) ?? given
    if (!running) Object.assign(step, editOf(call, args, tool.status === "failed"))
    if (tool.added !== undefined) step.added = tool.added
    if (tool.removed !== undefined) step.removed = tool.removed
    if (step.diff && step.added === undefined) {
      step.added = step.diff.filter((line) => line.k === "add").length
      step.removed = step.diff.filter((line) => line.k === "del").length
    }
  } else if (tool.tool === SKILL_TOOL && !running && tool.status !== "failed" && !trimmed) {
    const edit = skillEditOf(args)
    if (edit) Object.assign(step, edit)
    else if (given) step.input = given
  } else if (tool.tool === SKILL_READ) {
    const read = skillReadOf(
      args,
      trimmed || running ? undefined : result,
      given,
      tool.status === "failed",
    )
    if (read) Object.assign(step, read)
    else if (given) step.input = given
  } else if (given) {
    step.input = given
  }
  if (step.kind === "edit" && step.diff && step.added === undefined) {
    step.added = step.diff.filter((line) => line.k === "add").length
    step.removed = step.diff.filter((line) => line.k === "del").length
  }
  for (const key of ["input", "output", "diff"] as const)
    if (step[key] === undefined) delete step[key]
  if (step.output && !step.output.length) delete step.output
  return step
}

/** A stretch of thinking as a step: the thought in its own words. */
export function thoughtStep(thought: string): Step {
  return { kind: "thought", t: thought.trim() }
}

/** What a read or a search names in a folded run: a file's name, or the search's words. */
export function itemOf(step: Step): string {
  if (!step.input) return step.t
  return step.kind === "read" ? fileNameOf(step.input) : `“${step.input}”`
}
