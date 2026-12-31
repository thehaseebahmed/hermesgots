/**
 * The agent's to-do list for a chat, read locally from the transcript rows the app already has
 * (`todosOf`), with the progress and each item's depth worked out here the way `plugin/todos.py`
 * states them. Nothing is read from the plugin's todos route or from a run's cut preview.
 */
import {
  MAX_TODO_DEPTH,
  type Todo,
  type TodoProgress,
  type TodoStatus,
} from "../lib/chat-records.ts"
import { describeCall, parseArgs } from "../lib/tool-calls.ts"
import { TODO_TOOLS } from "../lib/tool-preview.ts"

export interface SessionTodos {
  revision: number
  items: Todo[]
  /** The list's progress: how many are done of those that still count, cancelled items leaving both. */
  progress?: TodoProgress
}

const TODO_STATUSES: ReadonlySet<TodoStatus> = new Set<TodoStatus>([
  "pending",
  "in_progress",
  "completed",
  "cancelled",
])

const isTodoStatus = (value: unknown): value is TodoStatus => TODO_STATUSES.has(value as TodoStatus)

/** Reads a `todo_list` result (`{ todos, revision }`), or null when it isn't one. */
export function parseTodos(value: unknown): SessionTodos | null {
  const body = value as { todos?: unknown; revision?: unknown } | null
  if (!body || !Array.isArray(body.todos)) return null
  const items: Todo[] = []
  for (const raw of body.todos) {
    const id = raw?.id
    if ((typeof id !== "string" && typeof id !== "number") || typeof raw?.content !== "string")
      continue
    const status: unknown = raw.status
    if (!isTodoStatus(status)) continue
    const parent = raw.parent
    items.push({
      id: String(id),
      content: raw.content,
      status,
      ...(typeof parent === "string" || typeof parent === "number"
        ? { parent: String(parent) }
        : {}),
      depth: 0,
    })
  }
  setDepths(items)
  const revision = typeof body.revision === "number" && body.revision >= 0 ? body.revision : 0
  return { revision, items, progress: progressOf({ items }) }
}

/** Each item sits as deep under its parents as the chain reaches, capped and safe on loops. */
function setDepths(items: Todo[]) {
  const parents = new Map(items.map((item) => [item.id, item.parent]))
  for (const item of items) {
    let depth = 0
    const seen = new Set([item.id])
    let parent = item.parent
    while (parent && parents.has(parent) && !seen.has(parent) && depth < MAX_TODO_DEPTH) {
      seen.add(parent)
      depth += 1
      parent = parents.get(parent)
    }
    item.depth = depth
  }
}

/** A transcript row as the messages route returns it: only what the list's reader needs. */
export interface TodoRow {
  role: string
  content?: unknown
  tool_call_id?: string | null
  tool_name?: string | null
  tool_calls?:
    | {
        id?: string
        call_id?: string
        function: { name: string; arguments?: unknown }
      }[]
    | null
}

/** The newest to-do list in a transcript, or null when no todo call wrote one. */
export function todosOf(rows: readonly TodoRow[]): SessionTodos | null {
  let calls = new Map<string, boolean>()
  let found: SessionTodos | null = null
  for (const row of rows) {
    if (row.role === "user" || row.role === "system") {
      calls = new Map()
      continue
    }
    if (row.role === "assistant") {
      calls = new Map()
      for (const call of row.tool_calls ?? []) {
        const id = call?.id ?? call?.call_id
        if (id) calls.set(id, writesTodos(call))
      }
      continue
    }
    if (row.role !== "tool" || !row.tool_call_id || calls.get(row.tool_call_id) !== true) continue
    const parsed = readResult(row.content)
    if (parsed) found = parsed
  }
  return found
}

/** Whether a transcript tool call invoked the todo tool, including the tool_call bridge. */
function writesTodos(call: { function: { name: string; arguments?: unknown } }): boolean {
  const name = call.function?.name ?? ""
  if (TODO_TOOLS.has(name)) return true
  if (name !== "tool_call") return false
  const described = describeCall(name, parseArgs(call.function.arguments))
  return TODO_TOOLS.has(described.name)
}

/** A tool row's result as a list, or null when the row isn't a readable todo write. */
function readResult(content: unknown): SessionTodos | null {
  if (typeof content !== "string" || !content.includes('"todos"')) return null
  try {
    return parseTodos(JSON.parse(content))
  } catch {
    return null
  }
}

/** A working Code row's steps: the list's progress and the item in progress, or none without items. */
export function stepsOf(todos: Pick<SessionTodos, "items" | "progress"> | undefined) {
  if (!todos) return undefined
  const progress = progressOf(todos)
  if (!progress.total) return undefined
  return { ...progress, now: todos.items.find((item) => item.status === "in_progress")?.content }
}

/** A list's progress: how many are done of those that still count, cancelled items leaving both. */
export function progressOf(todos: Pick<SessionTodos, "items" | "progress">): TodoProgress {
  if (todos.progress) return todos.progress
  const counted = todos.items.filter((item) => item.status !== "cancelled")
  return {
    done: counted.filter((item) => item.status === "completed").length,
    total: counted.length,
  }
}
