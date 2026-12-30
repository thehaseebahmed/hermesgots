import type {
  Attachment,
  Message,
  MessageStats,
  ProgressReminder,
  Seam,
  Steer,
  ToolEvent,
  Unsent,
} from "../lib/db.ts"
import { actionOf, spawnStamp } from "../lib/spawn.ts"
import { NOT_SENT } from "../lib/words.ts"
import { clip, describeCall, parseArgs, writeStats } from "../lib/tool-calls.ts"
import { anchoredKept, runsWithSpans, type ReasoningRun } from "../lib/thinking.ts"
import { actionOfPreview, settleTool } from "../lib/tools.ts"
import type { CanvasPoint } from "../lib/point-marker.ts"
import { readRequest } from "../lib/request-text.ts"

import { drawsRequest, thinkingOf, type Part, type ToolCall, type Turn } from "./fold.ts"

/**
 * A thread's turns as the rows the app's message components draw (ADR 0110): the user's request,
 * then the reply with its words, its calls where they were made, its steers and its compactions.
 * Nothing here is stored; the ids are the turn's place in the thread, counted from `origin` (the
 * place the first turn holds, which older turns read later put below zero), so a row keeps its id
 * from one read to the next and the components' memos hold, and the scroller keeps the reader's
 * place while turns are added above.
 */
export function messagesOf(
  chat: string,
  turns: Turn[],
  options: {
    streaming?: boolean
    /** That turn is the host's still, or its run holds a prompt: a call with no result is running. */
    inFlight?: boolean
    stats?: Record<string, MessageStats>
    /** The thinking this device watched for a turn, by the row that opened it (ADR 0038). */
    thinking?: Record<string, ReasoningRun[]>
    origin?: number
  } = {},
): Message[] {
  return turns.flatMap((turn, at) => {
    const index = (options.origin ?? 0) + at
    const tail = at === turns.length - 1 && !turn.done
    const live = Boolean(options.streaming) && tail
    const running = tail && Boolean(options.streaming || options.inFlight)
    // What a turn cost: as it was just measured, else as the device kept it with the row that opened it.
    const stats = turn.stats ?? (turn.row !== undefined ? options.stats?.[turn.row] : undefined)
    // The thinking this device watched for it, which a transcript may not carry at all.
    const kept = turn.row !== undefined ? options.thinking?.[turn.row] : undefined
    // The page hands back the very turn it drew where nothing in it moved, so its rows are too.
    const key = `${turnId(chat, index)}-${live}-${running}-${tail}`
    const held = drawn.get(turn)
    if (held?.key === key && held.stats === stats && held.kept === kept) return held.rows
    const rows = rowsOf(chat, turnId(chat, index), turn, { live, running, tail }, stats, kept)
    drawn.set(turn, { key, stats, kept, rows })
    return rows
  })
}

/** The id a turn's rows are drawn under, from where it stands in the thread. */
export const turnId = (chat: string, index: number) => `${chat}-${index}`

/** The id of the reply row a turn draws, which is where its failure and Retry are drawn. */
export const replyId = (chat: string, index: number) => `${turnId(chat, index)}-a`

/**
 * A message's own words and the points it named, from the text as the host holds it: a bubble draws
 * no retry marker, no attachment marker, no mention and no point — a mention needs no chip, since
 * its name is already in the words — and the markers sit under the words in the order a send writes
 * them — attachments last, so they go first, then the mentions, then the points.
 */
export function messageParts(text: string): { text: string; points: CanvasPoint[] } {
  const request = readRequest(text)
  return { text: request.text, points: request.points }
}

/** A not-sent row's words and points. */
export const heldParts = (row: Unsent) => messageParts(row.text)

/**
 * A message a send could not get to the host, as the app's own rows draw it: the words and the
 * files the user left in the thread, in the shape the current screen writes for one that didn't go
 * — a user message with the error status and "Not sent" beside it (ADR 0071). The reason a host gave
 * for a refusal is the chat's own error, so nothing here carries it.
 */
export function heldMessage(chat: string, row: Unsent): Message {
  const { text, points } = heldParts(row)
  return {
    id: row.id,
    conversationId: chat,
    role: "user",
    content: text,
    ...(points.length ? { points } : {}),
    ...(row.attachments.length ? { attachments: row.attachments } : {}),
    status: "error",
    statusText: NOT_SENT,
    createdAt: row.at,
  }
}

const drawn = new WeakMap<
  Turn,
  { key: string; stats?: MessageStats; kept?: ReasoningRun[]; rows: Message[] }
>()

function rowsOf(
  chat: string,
  id: string,
  turn: Turn,
  { live, running, tail }: { live: boolean; running: boolean; tail: boolean },
  stats?: MessageStats,
  kept?: ReasoningRun[],
): Message[] {
  const createdAt = turn.at ?? 0
  const rows: Message[] = []
  if (turn.check && !turn.cut)
    rows.push({
      id: `${id}-c`,
      conversationId: chat,
      role: "user",
      content: "",
      checkReport: turn.check,
      status: "done",
      createdAt,
    })
  if (drawsRequest(turn))
    rows.push({
      id: `${id}-u`,
      conversationId: chat,
      role: "user",
      content: turn.user,
      ...(turn.points?.length ? { points: turn.points } : {}),
      ...(turn.files?.length
        ? {
            attachments: turn.files.map((file, at): Attachment => ({
              id: `${id}-f${at}`,
              ...file,
            })),
          }
        : {}),
      status: "done",
      createdAt,
    })
  let content = ""
  const tools: ToolEvent[] = []
  const steers: Steer[] = []
  const seams: Seam[] = []
  const reminders: ProgressReminder[] = []
  for (const part of turn.parts) {
    if (part.kind === "text") {
      if (part.text) content = content ? `${content}\n\n${part.text}` : part.text
    } else if (part.kind === "tools")
      for (const call of part.calls) {
        tools.push(toolOf(call, content.length, createdAt, { running, tail }))
      }
    else if (part.kind === "steer")
      steers.push({
        id: `${id}-s${steers.length}`,
        text: part.text,
        ...(part.files?.length
          ? {
              files: part.files.map((file, at): Attachment => ({
                id: `${id}-s${steers.length}-f${at}`,
                ...file,
              })),
            }
          : {}),
        contentOffset: content.length,
        toolsBefore: tools.length,
        at: createdAt,
      })
    else if (part.kind === "reminder")
      reminders.push({ note: part.note, contentOffset: content.length, toolsBefore: tools.length })
    else
      seams.push({
        id: `${id}-c${seams.length}`,
        row: part.row ?? -1,
        contentOffset: content.length,
        toolsBefore: tools.length,
        at: part.at ?? createdAt,
      })
  }
  // The turn's own runs, else the ones kept for it (ADR 0038).
  const runs = thinkingOf(turn, { working: live })
  const thinking = runs.length
    ? runsWithSpans(runs, kept)
    : anchoredKept(kept, callIds(turn.parts))
  if (
    live ||
    content ||
    tools.length ||
    seams.length ||
    reminders.length ||
    thinking?.length ||
    turn.failed
  )
    rows.push({
      id: `${id}-a`,
      conversationId: chat,
      role: "assistant",
      content,
      ...(tools.length ? { tools } : {}),
      ...(reminders.length ? { reminders } : {}),
      ...(thinking?.length ? { reasoningRuns: thinking } : {}),
      ...(steers.length ? { steers } : {}),
      ...(seams.length ? { seams } : {}),
      ...(stats && !live ? { stats } : {}),
      // The model this device sent the turn with, where the host's record hasn't named it yet.
      ...(turn.model ? { model: turn.model } : {}),
      status: live ? "streaming" : turn.failed ? "error" : "done",
      ...(turn.failed && !live ? { statusText: turn.failed.text } : {}),
      // A routine's message wears the line of the run that wrote it, matched to the row it landed at
      // (ADR 0081): the fold kept that row on the turn, since a routine's turn has no request.
      ...(turn.routine ? { routine: true } : {}),
      ...(turn.routine && turn.routineName ? { routineName: turn.routineName } : {}),
      ...(turn.routine && turn.routineJobId ? { routineJobId: turn.routineJobId } : {}),
      ...(turn.routine && turn.row !== undefined ? { hermesRowId: turn.row } : {}),
      createdAt,
    })
  return rows
}

/** The ids of every call a reply's parts draw, which is what a kept stretch's anchor is answered by. */
function callIds(parts: Part[]): Set<string> {
  return new Set(
    parts.flatMap((part) => (part.kind === "tools" ? part.calls.map((call) => call.id) : [])),
  )
}

/** A call as a tool row: named and worded as the transcript's parse words it, timed where it can be. */
export function toolOf(
  call: ToolCall,
  offset: number,
  turnAt: number,
  { running, tail }: { running: boolean; tail: boolean },
): ToolEvent {
  const args = call.arguments === undefined ? undefined : parseArgs(call.arguments)
  // A streamed call has only the host's preview, which already names what the call is about.
  const described =
    args === undefined
      ? { name: call.name, label: call.label ?? "", args: undefined }
      : describeCall(call.name, args)
  const action =
    args === undefined
      ? actionOfPreview(call.name, call.label)
      : (actionOf(described.args) ?? spawnStamp(described.name, described.args))
  const stats = writeStats(described.name, described.args)
  const startedAt = call.startedAt ?? turnAt
  const tool: ToolEvent = {
    toolCallId: call.id,
    tool: described.name,
    label: clip(described.label) || described.name,
    status: call.result === undefined && running ? "running" : "completed",
    startedAt,
    ...(call.result !== undefined || !running ? { endedAt: call.endedAt ?? startedAt } : {}),
    // Not yet known how it ended, in the thread's unfinished last turn: the stream completed it with
    // an empty preview and the result is still to come — whether or not the host still lists the run
    // — or the rows hold no result for it. A turn that has ended says how every call of it ended.
    ...(tail && (call.result === "" || (!running && call.result === undefined))
      ? { unsettled: true as const }
      : {}),
    contentOffset: offset,
    ...(action ? { action } : {}),
    ...stats,
    ...(stats ? { created: true } : {}),
  }
  if (call.result) settleTool(tool, call.result)
  return tool
}
