export const DEFAULT_KEEPALIVE_MS = 10_000
export const EVENT_RETENTION_MS = 24 * 60 * 60 * 1000
export const DEFAULT_MAX_RUNNING_AGENTS = 4
export const DEFAULT_MAX_OPEN_STREAMS = 64
export const DEFAULT_MAX_CLIENT_QUEUE = 256
export const SKIPPED_ANSWER = "\u0000skipped"

export type RunStatus =
  "running" | "waiting_for_approval" | "completed" | "failed" | "cancelled" | "interrupted"

export type ApprovalChoice = "once" | "session" | "deny"

export interface Usage {
  input_tokens: number
  output_tokens: number
  total_tokens?: number
}

export interface Clock {
  now(): number
}

export const SYSTEM_CLOCK: Clock = {
  now: () => Date.now(),
}

export interface ToolCallRow {
  id: string
  function: {
    name: string
    arguments: string
  }
}

export interface TranscriptRow {
  id: number
  role: "user" | "assistant" | "tool"
  content: string
  tool_call_id?: string
  tool_calls?: ToolCallRow[]
  finish_reason?: string
  display_kind?: string
  /** What a marked row is about: a routine's answer names its job, its run and the key of the two. */
  display_metadata?: Record<string, unknown>
  reasoning?: string
  timestamp: number
}

export interface PendingApproval {
  event: "approval.request"
  kind: "approval"
  run_id: string
  prompt_id: string
  execution_generation: number
  command: string
  description?: string
  choices: ApprovalChoice[]
}

export interface PendingClarify {
  event: "clarify.request"
  kind: "clarify"
  run_id: string
  prompt_id: string
  execution_generation: number
  question: string
  choices: string[]
  multi_select: boolean
}

export type PendingControl = PendingApproval | PendingClarify

export interface GotsRunEventBase {
  event: string
  run_id: string
  seq: number
  timestamp: number
}

export interface GotsMessageDeltaEvent extends GotsRunEventBase {
  event: "message.delta"
  delta: string
}

export interface GotsReasoningEvent extends GotsRunEventBase {
  event: "reasoning.available"
  text: string
}

export interface GotsToolStartedEvent extends GotsRunEventBase {
  event: "tool.started"
  tool: string
  tool_call_id: string
  preview?: string
}

export interface GotsToolCompletedEvent extends GotsRunEventBase {
  event: "tool.completed"
  tool: string
  tool_call_id: string
  error?: boolean
  preview?: string
}

export interface GotsApprovalRequestEvent
  extends Omit<GotsRunEventBase, "event">, PendingApproval {}

export interface GotsApprovalSettledEvent extends GotsRunEventBase {
  event: "approval.settled"
  prompt_id: string
  execution_generation: number
  choice?: string
}

export interface GotsClarifyRequestEvent extends Omit<GotsRunEventBase, "event">, PendingClarify {}

export interface GotsClarifySettledEvent extends GotsRunEventBase {
  event: "clarify.settled"
  prompt_id: string
  execution_generation: number
  answer?: string
  cancelled?: boolean
}

export interface GotsRunTerminalEvent extends GotsRunEventBase {
  event: "run.completed" | "run.failed" | "run.cancelled" | "run.interrupted"
  output?: string
  error?: string
  usage?: Usage
  completed?: boolean
  interrupted?: boolean
}

export type GotsRunEvent =
  | GotsMessageDeltaEvent
  | GotsReasoningEvent
  | GotsToolStartedEvent
  | GotsToolCompletedEvent
  | GotsApprovalRequestEvent
  | GotsApprovalSettledEvent
  | GotsClarifyRequestEvent
  | GotsClarifySettledEvent
  | GotsRunTerminalEvent

export interface SessionMeta {
  schema: number
  sessionId: string
  agentSessionId?: string
  title?: string
  nextRowId: number
  createdAt: number
  updatedAt: number
  /**
   * Routine answers written into this chat since its last turn. Claude Code's own session never saw
   * them, so the next turn's prompt carries them ahead of what the user asked.
   */
  routineNotes?: RoutineNote[]
}

export interface RoutineNote {
  name: string
  text: string
}

export interface RunMeta {
  schema: number
  runId: string
  profile: string
  sessionId: string
  status: RunStatus
  output: string
  error?: string
  usage?: Usage
  idempotencyKey?: string
  childPid?: number
  childPidStart?: string
  startedAt: number
  endedAt?: number
  lastSeq: number
  eventsPruned?: boolean
}

export interface LiveRunsPayload {
  sessions: Record<string, "running" | "waiting_for_approval">
  run_ids: Record<string, string>
  waiting: Record<
    string,
    { kind: "approval"; command: string } | { kind: "question"; count: number }
  >
  ended: Record<string, number>
  now: number
  subagents: Record<string, number>
  /** The background jobs at work in each chat, which don't make it busy. */
  jobs: Record<string, Array<{ id: string; description: string; started_at: number }>>
  waking: Record<string, number>
  ran_out: Record<string, { kind: "question" | "approval"; at: number }>
}

/**
 * A message part this host can't hand Claude Code: an inline image or file. Files reach it saved on
 * the host first, named by an `<attachment>` line in the words (`POST sessions/{id}/attachments`).
 */
export class UnsupportedAttachmentError extends Error {
  constructor(message = "This host takes a photo or file saved with the message, not inline.") {
    super(message)
    this.name = "UnsupportedAttachmentError"
  }
}

export class InvalidRunInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "InvalidRunInputError"
  }
}

// An `<attachment>` line names a file the app saved on this host first; it rides in the words, so
// Claude Code reads the path and opens the file with its own tools.
function extractContentText(content: unknown): string {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) {
    throw new InvalidRunInputError("Run input content must be text")
  }
  const chunks: string[] = []
  for (const part of content) {
    if (!part || typeof part !== "object") {
      throw new InvalidRunInputError("Invalid content part")
    }
    const rec = part as Record<string, unknown>
    if (rec.type !== "text") {
      throw new UnsupportedAttachmentError()
    }
    if (typeof rec.text !== "string") {
      throw new InvalidRunInputError("Text content part requires a string text field")
    }
    chunks.push(rec.text)
  }
  return chunks.join("\n")
}

/**
 * Extracts the newest user message text from `POST /v1/runs`, ignoring Hermes `instructions`,
 * keeping `<attachment>` lines and refusing inline image or file parts clearly.
 */
export function parseRunInput(body: Record<string, unknown>): string {
  const input = body.input
  let text: string
  if (typeof input === "string") {
    text = extractContentText(input)
  } else if (Array.isArray(input)) {
    let lastUser: Record<string, unknown> | undefined
    for (let i = input.length - 1; i >= 0; i--) {
      const msg = input[i]
      if (msg && typeof msg === "object" && (msg as { role?: unknown }).role === "user") {
        lastUser = msg as Record<string, unknown>
        break
      }
    }
    if (!lastUser) {
      throw new InvalidRunInputError("Run input must contain a user message")
    }
    text = extractContentText(lastUser.content)
  } else {
    throw new InvalidRunInputError("Run input must be a string or message array")
  }
  if (!text.trim()) {
    throw new InvalidRunInputError("Run input cannot be empty")
  }
  return text
}

// What the app adds under a message's words for its files (`app-next/src/lib/attachment-text.ts`):
// a marker line per file, `[screenshot]` where a photo rode inline, and one sentence after them.
const ATTACHMENT_LINE = /^<attachment((?:\s+[a-z]+="[^"]*")*)\s*\/>$/
const SCREENSHOT_LINE = /^\[screenshot(?: detail=(?:low|high|auto))?\]$/
const NOT_INLINED =
  "The content of each file is not included in this message: open it on the host and extract the text yourself."

/**
 * A chat's title from its first message: the first line the user wrote, or, where they sent only
 * files, the first file's name, as the app's `splitAttachments` reads the same message.
 */
export function titleFromOpener(text: string): string {
  let firstFile: string | undefined
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line === NOT_INLINED || SCREENSHOT_LINE.test(line)) continue
    const marker = ATTACHMENT_LINE.exec(line)
    if (marker) {
      const name = /\sname="([^"]*)"/.exec(marker[1])?.[1]
      firstFile ??= name
        ?.replace(/&quot;/g, '"')
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&")
      continue
    }
    return line.slice(0, 80)
  }
  return firstFile?.trim().slice(0, 80) || "New chat"
}

export function pageTranscriptRows(
  rows: TranscriptRow[],
  order: string | undefined,
  limitRaw: number,
  offsetRaw: number,
): TranscriptRow[] {
  const limit = Math.max(1, Math.min(500, Math.trunc(limitRaw)))
  const offset = Math.max(0, Math.trunc(offsetRaw))
  if (order === "latest" || order === undefined) {
    const end = Math.max(0, rows.length - offset)
    const start = Math.max(0, end - limit)
    return rows.slice(start, end)
  }
  return rows.slice(offset, offset + limit)
}

export function isTerminalRunStatus(status: RunStatus): boolean {
  return (
    status === "completed" ||
    status === "failed" ||
    status === "cancelled" ||
    status === "interrupted"
  )
}

export function isTerminalEventName(eventName: string): boolean {
  return (
    eventName === "run.completed" ||
    eventName === "run.failed" ||
    eventName === "run.cancelled" ||
    eventName === "run.interrupted"
  )
}
