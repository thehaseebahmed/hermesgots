// The chat record shapes chat-next reads and writes, copied from app/src/lib/db.ts so a reply's
// rows keep the stored shape. Types only: the app keeps no message table yet.
import type { Part, Turn } from "@/chat-next/fold"
import type { CheckReport } from "@/lib/check-report"
import type { CanvasPoint } from "@/lib/point-marker"
import type { ReasoningRun } from "@/lib/thinking"

export type TodoStatus = "pending" | "in_progress" | "completed" | "cancelled"

export interface Todo {
  id: string
  content: string
  status: TodoStatus
  /** Another item's id, making this one its subtask. */
  parent?: string
  /** How far it sits under its parents, read from the transcript's parents; 0 when it is a root. */
  depth: number
}

/** A todo list's progress: a cancelled item counts for neither. */
export interface TodoProgress {
  done: number
  total: number
}

/** How deep a subtask may indent, the same cap the plugin and the app use. */
export const MAX_TODO_DEPTH = 3

export interface ToolEvent {
  toolCallId: string
  tool: string
  emoji?: string
  label: string
  /** `refused` is a call a hook or the reader turned back before it ran (ADR 0098). */
  status: "running" | "completed" | "failed" | "refused"
  startedAt: number
  endedAt?: number
  /** Length of the reply text when the tool started, so it renders where it happened. */
  contentOffset?: number
  /** What the call returned (a preview while streaming). */
  result?: string
  /**
   * How the call ended is not known yet: the run's stream completed it with an empty preview and
   * its result is still to come, or the thread's unfinished last turn holds no result row for it — a
   * held thread opened again is drawn from rows read while it was still under way.
   */
  unsettled?: true
  /**
   * The action the call's arguments named, lower-cased ("list", "ship") — or `spawn` where they set
   * a subagent to work. The transcript parse stamps both, where the arguments are in hand; a live
   * stream stamps only the control words the host's preview names, so a spawn's arrives with the
   * transcript. Absent on a call whose arguments named none, and on every row stored before it was
   * stamped — a delegation's card-or-row decision and a pull request's or cron call's words are read
   * from it (ADR 0053).
   */
  action?: string
  /** Why it failed, read from the whole result before it was clipped. */
  error?: string
  /** Lines a file edit added and removed, counted from the transcript (the stream's preview is cut short). */
  added?: number
  removed?: number
  /** The call made a new file. */
  created?: boolean
}

export type ApprovalChoice = "once" | "session" | "always" | "deny"

export interface ApprovalRequest {
  runId: string
  command?: string
  description?: string
  choices: ApprovalChoice[]
  /** Reply length and time when Hermes asked, so the thread can place the card where it happened. */
  contentOffset?: number
  requestedAt?: number
  /** Hermes's own time for the request, which tells one request from an identical later one. */
  askedAt?: number
  /** Set once the user answers (or the turn ends without an answer). */
  resolved?: ApprovalChoice | "expired"
}

export interface ClarifyQuestion {
  id: string
  question: string
  /** Pickable answers, the first one recommended; none for an open-ended question. */
  choices?: string[]
  multiSelect?: boolean
}

/** A choice or typed text per question id, a list for multi-select, null for a skipped one. */
export type ClarifyAnswers = Record<string, string | string[] | null>

/** The agent's questions (Hermes's `clarify` tool, served by the Gots plugin). */
export interface ClarifyRequest {
  runId: string
  clarifyId: string
  questions: ClarifyQuestion[]
  /** Set once the user answers (or the turn ends without an answer). */
  resolved?:
    | { answers: ClarifyAnswers; outcome: "submitted" | "cancelled" | "timed_out" | "undelivered" }
    | "expired"
}

export interface MessageStats {
  tokens: number
  estimated: boolean
  /** Left out when tools ran: the turn's time then includes tool execution. */
  tokensPerSecond?: number
  durationMs: number
  /** Hermes's prompt tokens for the turn, summed over every model call in it. */
  promptTokens?: number
  toolsUsed?: boolean
}

/** A photo or file the user added to a message. */
export interface Attachment {
  id: string
  name: string
  /** MIME type. */
  type: string
  size: number
  /** This file is a picture: the tile draws it as one, whatever road its bytes take. */
  image: boolean
  /**
   * A photo the host's row named and this thread draws: not a file the user attached, so it never
   * rides back out as a marker.
   */
  host?: true
  /** The file the user chose (or the scaled copy that stands in for it), on this device only: the
   * host's transcript doesn't keep it. */
  blob?: Blob
  /**
   * The bytes the model is sent in the message itself, where it is sent any: present means this
   * attachment rides inline. A photo scaled for the model carries the scaled copy, and one that
   * needed no scaling carries the file. The host keeps `blob`; this is only the part a request
   * carries and, for a photo a browser can't draw, the preview.
   */
  inline?: Blob
  /** A photo's own size, so a viewer can hold its box before it's read. */
  width?: number
  height?: number
  /** Where the Gots plugin saved it on the Hermes host. */
  path?: string
}

/** Something the user added to a reply while it ran, which Hermes handed the agent mid-turn. */
export interface Steer {
  id: string
  text: string
  /** The files it was sent with, where it carried any. */
  files?: Attachment[]
  /** Where in the reply's text it was sent, so it sits there in the thread. */
  contentOffset: number
  /** Calls drawn above it, as a compaction's seam counts them; absent before the app kept one. */
  toolsBefore?: number
  at: number
}

/** Where the host compacted the context inside a reply: the line the reply is drawn split at. */
export interface Seam {
  id: string
  /** The summary's own row, which the host's record of the compaction names. */
  row: number
  /** Where in the reply's text it fell, and how many of its calls had run, so it sits there. */
  contentOffset: number
  toolsBefore: number
  /** The summary row's own time, which is the time the host recorded the compaction at. */
  at: number
}

/** `queued` is a user message waiting for the current reply to finish. */
export type MessageStatus = "queued" | "streaming" | "done" | "error" | "stopped"

/**
 * A progress reminder a thread keeps behind *Show progress reminders* (`progress-reminder.ts`,
 * ADR 0068): the note the host wrote, in the place among the reply's parts the refused call held.
 * It is not a tool call — never in the group, never counted — so it is a row of its own.
 */
export interface ProgressReminder {
  /** The note exactly as the host wrote it, its pinned opening first. */
  note: string
  /** Length of the reply text when the refused call was made, so it renders where it happened. */
  contentOffset: number
  /** Calls drawn before it, which is what keeps it ahead of or behind a call of the same row. */
  toolsBefore: number
}

export interface Message {
  id: string
  conversationId: string
  role: "user" | "assistant"
  content: string
  attachments?: Attachment[]
  /** The elements of a canvas's page the message points at, read off its marker lines. */
  points?: CanvasPoint[]
  /**
   * The pre-runs shape of a reply's thinking: one string for the whole turn. Nothing writes it any
   * more — `chat.ts` and `history.ts` fill `reasoningRuns`, and a row that still carries this one is
   * folded into a single run at the top when it is read (`runsOf` in `thinking.ts`).
   */
  reasoning?: string
  /**
   * A reply's thinking, in runs: one per contiguous stretch between tool calls, anchored to the call
   * that broke it. Each run keeps the span this device watched it think, on this device only.
   */
  reasoningRuns?: ReasoningRun[]
  tools?: ToolEvent[]
  /**
   * Progress reminders folded in behind *Show progress reminders*, at the places their refused calls
   * held. Kept apart from `tools` so the group beside them counts only calls that ran (ADR 0068).
   */
  reminders?: ProgressReminder[]
  /**
   * A canvas build's check report. Such a row is `role: "user"` with empty `content`: the fold
   * (`chat-next/messages.ts`) derives it from the host's report row, and no host writes it.
   */
  checkReport?: CheckReport
  approval?: ApprovalRequest
  clarify?: ClarifyRequest
  /** A reply's steers, in order. */
  steers?: Steer[]
  /** The compactions that fell inside this reply, from the transcript. */
  seams?: Seam[]
  status: MessageStatus
  /** Latest `hermes.status` text while streaming, or the error text. */
  statusText?: string
  /** The model this device started the turn with, when the chat had one picked. Local only. */
  model?: string
  stats?: MessageStats
  createdAt: number
  /** The Hermes transcript row a user message was matched to, once the device has seen it. */
  hermesRowId?: number
  /**
   * A routine's message: the bot said it while working, not in a turn of this chat (ADR 0081). The
   * fold sets it from the row's display kind or its cron wrapper, and the line above it names the
   * routine and opens its run.
   */
  routine?: boolean
  /** The routine's name, from the cron wrapper the host wrote. */
  routineName?: string
  /** The cron job behind a routine's message, from the same wrapper. */
  routineJobId?: string
  /**
   * When that row was written, on the host's clock. A compaction re-emits the carried tail under fresh
   * row ids with their times untouched, so this, not the row id, is what identifies a turn the device
   * already holds when a later catch-up meets it again.
   */
  hermesAt?: number
  /** The run behind a reply and its last event seen, so a dropped stream can pick up again. */
  runId?: string
  runSeq?: number
  /** A queued message the Gots plugin holds, which starts it on the host when the run ends. */
  hostQueued?: boolean
  /** The plugin holds the queue until the user sends: a stopped or refused run came before it. */
  queuePaused?: boolean
}

/** A steer this device sent, as the reply draws it: the send it settles by is always named. */
export type SentSteer = Extract<Part, { kind: "steer" }> & {
  send: string
  /** How far the reply had gone at the press, in words and calls: where the steer stands in it. */
  reached?: { chars: number; calls: number }
}

/**
 * A message a send could not get to the host (ADR 0071): the words, the files that went with them,
 * and when they were first sent — which is where it stands in the thread. It belongs to this
 * device: never written to the host's transcript, and never synced.
 */
export interface Unsent {
  id: string
  text: string
  attachments: Attachment[]
  at: number
  /** What to do before it can go, where the app knows: updating the host. */
  todo?: string
}

/** A streamed turn: a new one after the transcript's, or the transcript's last one drawn again. */
export interface LiveTurn {
  turn: Turn
  replaces: boolean
  /**
   * A run joined from its start replays its events from nothing: until the replay holds as many calls
   * and as many words as the transcript's copy of the turn did when it joined, that copy stays drawn.
   */
  replay?: {
    calls: number
    chars: number
    /**
     * The turn as it stood at the join, where the transcript holds no copy of it — one this device
     * sent and the host has written no row for yet — drawn in that copy's place.
     */
    copy?: Turn
  }
}
