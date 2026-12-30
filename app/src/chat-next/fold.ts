import { steerWords } from "../lib/attachment-text.ts"
import {
  boundaryOf,
  isBackgroundNotice,
  isSeamScaffolding,
  seamDrawnContent,
  type SummaryRows,
} from "../lib/compaction-seam.ts"
import type { Attachment, MessageStats } from "../lib/db.ts"
import type { Mention } from "../lib/mention-marker.ts"
import { progressReminderNotes } from "../lib/progress-reminder.ts"
import type { CanvasPoint } from "../lib/point-marker.ts"
import { isRoutineRow, routineNoteOf } from "../lib/routine-message.ts"
import { appendThinking, watchedSpan, type ReasoningRun, type Watched } from "../lib/thinking.ts"
import { readRequest } from "../lib/request-text.ts"
import { checkReportOf, type CheckReport } from "../lib/check-report.ts"
import { rowText, rowWords, type RowContent } from "../lib/row-text.ts"

import type { Timing } from "../lib/reply-stats.ts"
import type { FailureDetail } from "../lib/turn-failure.ts"

/** A transcript row as `GET /api/sessions/{id}/messages` returns it; only what a turn is built from. */
export interface Row {
  id: number
  role: string
  content: RowContent
  tool_call_id?: string | null
  finish_reason?: string | null
  display_kind?: string | null
  tool_calls?: { id: string; function: { name: string; arguments: string } }[] | null
  /** When the host wrote the row, in Unix seconds. */
  timestamp?: number | null
  /** The model's thinking before the row's words and calls; some providers name it `reasoning_content`. */
  reasoning?: string | null
  reasoning_content?: string | null
}

export interface ToolCall {
  id: string
  name: string
  result?: string
  /** The call's arguments as the transcript holds them; a live call has only its `label`. */
  arguments?: string
  /** What the host says of a call while it runs: the argument it previews, cut short. */
  label?: string
  /** When the call was made and when its result came back, in ms, where the host or the stream said. */
  startedAt?: number
  endedAt?: number
  /** The thinking that came before this call, where it opens a stretch of its own. */
  thought?: string
  /** How long this device watched that stretch think, where it watched all of it (ADR 0038). */
  thoughtSpanMs?: number
}

/** A reply in the order the host wrote it: its words, then the run of calls it made, then more words. */
export type Part =
  | {
      kind: "text"
      text: string
      thought?: string
      thoughtSpanMs?: number
      /** When the host wrote this block, in ms, where its transcript row says. */
      at?: number
    }
  | { kind: "tools"; calls: ToolCall[] }
  /** The host compacted the conversation here; the rows above are summarised in what follows. */
  | { kind: "compaction"; row?: number; at?: number }
  /** A message the user sent while the reply ran, which the agent read after its calls. */
  | {
      kind: "steer"
      text: string
      files?: SentFile[]
      /** When the host wrote the steer's own row, in ms, where its transcript row says. */
      at?: number
      /** The send this device drew it for, which the host's answer settles it by; one folded from the transcript has none. */
      send?: string
    }
  /**
   * A progress reminder's note, drawn only behind *Show progress reminders*: the call it refused never
   * ran, so it stands as a row of its own rather than in the group beside it (ADR 0068).
   */
  | { kind: "reminder"; note: string }

/** A file a message carried, as its marker line names it: never its bytes. */
export interface SentFile {
  name: string
  type: string
  size: number
  image: boolean
  path?: string
  /** A photo the row's own hint named, never a file the user sent: drawn, never carried back. */
  host?: true
}

export interface Turn {
  /** The id of the row that opened the turn, where the transcript has it. */
  row?: number
  /** The send that drew this turn, while this device still draws it; a transcript's copy has none. */
  sendId?: string
  user: string
  /** When the turn began, in ms: its request's row, or else the row that opened it. */
  at?: number
  /** What the request carried, read off its marker lines, which are not the user's words. */
  files?: SentFile[]
  /** The elements of a canvas's page the user pointed at, read off the same marker lines. */
  points?: CanvasPoint[]
  /** The sessions and bots the request named, read off the same marker lines. */
  mentions?: Mention[]
  /** The host archived this turn's request when it compacted: what is left is the work, from the seam on. */
  carried?: boolean
  /** The request is in rows not read yet: the reply is drawn alone, and the turn is whole once they are. */
  cut?: boolean
  parts: Part[]
  /** A turn this device sent and watches from its start, which is what its stats are measured by. */
  timing?: Timing
  /** What the turn cost, measured as its run ended; only a turn measured so has any. */
  stats?: MessageStats
  /**
   * The model this device sent the turn with, where the chat had one picked: the thread names the
   * running turn by it until the host's own record reaches this device (ADR 0010). A transcript's
   * copy has none — the host keeps no model on a row.
   */
  model?: string
  /** Thinking a live turn has heard that no word or call has followed yet. */
  pendingThought?: string
  /**
   * When this device heard the first and the last delta of that stretch, by its own clock: what the
   * stretch's span is worked out from once it ends (ADR 0038). Only a stretch this device watched
   * has them.
   */
  thoughtAt?: Watched
  /** The host has written the reply's last row: an assistant row that makes no more calls and says why it stopped. */
  done: boolean
  /** The host gave up on the turn (`failed_turn`) and says so in its own words; it is over. */
  failed?: FailureDetail
  /** When the host gave up on the turn, in ms: its failed row, or the run's failing event. */
  failedAt?: number
  /** A reply the host started when a subagent finished: it answers no message of the user's. */
  wake?: boolean
  /** The app re-asked a failed turn's request here (ADR 0112): it draws no request of its own. */
  retry?: boolean
  /** A routine's message: the bot said it while working, a turn of its own (ADR 0081). */
  routine?: boolean
  /** The routine's name, from the wrapper Hermes wrote or a marked row's own header. */
  routineName?: string
  /** The cron job behind a routine's message, where the row names one. */
  routineJobId?: string
  /**
   * A canvas build's check report, which the host posts on the build's session as a user row: the
   * turn is the build answering it, and its request is drawn as the report's card, not a bubble.
   */
  check?: CheckReport
  /** The children whose results this wake turn carries, as the host names them. */
  delivered: string[]
}

/**
 * A user row's request as the thread keeps it, read once for the fold and for the turn this device
 * streams — so both copies of a turn carry the same words, files, points, mentions and retry flag
 * (ADR 0112).
 */
export function requestOf(
  content: string,
): Pick<Turn, "user" | "files" | "retry" | "points" | "mentions" | "check"> {
  const request = readRequest(content)
  const check = checkReportOf(request.text)
  return {
    ...(check ? { check } : {}),
    user: request.text,
    ...(request.attachments.length ? { files: request.attachments.map(sentFileOf) } : {}),
    ...(request.points.length ? { points: request.points } : {}),
    ...(request.mentions.length ? { mentions: request.mentions } : {}),
    ...(request.retry ? { retry: true as const } : {}),
  }
}

export const sentFileOf = ({ name, type, size, image, path, host }: Attachment): SentFile => ({
  name,
  type,
  size,
  image: Boolean(image),
  ...(path ? { path } : {}),
  ...(host ? { host } : {}),
})

export const askedByUser = (turn: Turn) => !turn.wake && !turn.retry && !turn.carried && !turn.check

/**
 * Whether a turn draws a request bubble: everything the user asked draws one, bar a cut turn, whose
 * request is in a page the thread has not read yet. One rule, since the two views and the markup the
 * tests read each asked it for themselves (ADR 0112).
 */
export const drawsRequest = (turn: Turn) =>
  askedByUser(turn) && !turn.cut && Boolean(turn.user || turn.files?.length || turn.points?.length)

/**
 * A transcript with the rows a compaction archived put back above it. The archive read holds the
 * live rows too, in the conversation's order rather than by id, so only the rows the live read lacks
 * are added, in the order the host gave them.
 */
export function withArchive(live: Row[], archive: Row[]): Row[] {
  const held = new Set(live.map((row) => row.id))
  const at = new Map(live.map((row, index) => [row.id, index]))
  const read = archive.map(readRow)
  const inArchive = new Map(read.map((row, index) => [row.id, index]))
  const above: ReadRow[] = []
  const after = new Map<number, ReadRow[]>()
  // A turn's request can be a live row (Hermes writes it again when it compacts mid-turn) while the
  // work it started before the compaction is archived: the archive lists that work right after the
  // request, and the work follows it here rather than ending up under an earlier turn.
  let request: number | undefined
  for (const row of read) {
    if (held.has(row.id)) {
      request = isRequest(row) ? row.id : undefined
    } else if (request !== undefined) {
      const work = after.get(request)
      if (work) work.push(row)
      else after.set(request, [row])
    } else above.push(row)
  }
  // The live read opens on the compaction's rows, which stand above that request; the archive has
  // them after the work, which is where the compaction happened. The live rows that follow the work
  // in the archive but come before the request in the live read move to just after the work.
  const moved = new Map<number, Row[]>()
  for (const [id, work] of after) {
    const last = inArchive.get(work.at(-1)!.id)!
    const rows: Row[] = []
    for (const row of read.slice(last + 1)) {
      if (!held.has(row.id) || (at.get(row.id) ?? Infinity) > (at.get(id) ?? -1)) break
      rows.push(row)
    }
    moved.set(
      id,
      rows.map((row) => live[at.get(row.id)!]),
    )
  }
  const gone = new Set([...moved.values()].flat().map((row) => row.id))
  return [
    ...above,
    ...live.flatMap((row) =>
      gone.has(row.id) ? [] : [row, ...(after.get(row.id) ?? []), ...(moved.get(row.id) ?? [])],
    ),
  ]
}

/** The live rows a compaction wrote its summary on, by the one rule a boundary is known by. */
const boundariesIn = (rows: Row[], summaries?: SummaryRows) =>
  rows.filter((row) => boundaryOf(readRow(row), summaries) !== undefined)

/**
 * The live boundaries the archive is from before, as a key: one read is owed for each. The host's
 * display order holds the live rows too, so an archive without a boundary they hold predates that
 * compaction. This device's own rows standing in answer for none, whatever ids they hold: a request
 * the host wrote again can be the row its summary is on.
 */
export const uncoveredKey = ({
  rows,
  archived,
  standIn,
  summaries,
}: {
  rows: Row[]
  archived?: Row[]
  standIn?: boolean
  summaries?: SummaryRows
}): string => {
  const held = new Set(standIn ? [] : archived?.map((row) => row.id))
  return boundariesIn(rows, summaries)
    .flatMap((row) => (held.has(row.id) ? [] : [row.id]))
    .join(",")
}

/**
 * The host's archive as it is kept: with the live boundaries its display order leaves out, where it
 * was read beside those rows, so it isn't taken for one from before them and read again each visit.
 * An archive sharing no live row was overtaken by a compaction, and stays uncovered.
 */
export function keptArchive(live: Row[], archive: Row[], summaries?: SummaryRows): Row[] {
  const held = new Set(archive.map((row) => row.id))
  if (!live.some((row) => held.has(row.id))) return archive
  const left = boundariesIn(live, summaries).filter((row) => !held.has(row.id))
  return left.length ? [...archive, ...left] : archive
}

/** What was drawn before a read took rows away, and which of it an earlier compaction archived. */
export interface Replaced {
  rows: Row[]
  archived?: Set<number>
}

/**
 * The rows this device drew before a compaction, standing in for the archive until the host's own
 * answer replaces them; undefined where the rows that took their place show no new compaction (an
 * undo took them, and what was undone stays gone).
 *
 * One read can bring an undo and a compaction both, and its rows don't say which took a message. An
 * undo takes the newest turns, so what stands above a row the host still has was not undone: the
 * rows stand in down to the last turn the live read carries or an earlier compaction archived, and
 * the host's archive says what became of any below it. None may be left, and the archive is owed all
 * the same.
 *
 * Hermes writes the newest messages again under new ids when it compacts, so a row the live read
 * already carries is not drawn twice: a request keeps its time, and gives its place to its copy so
 * the work under it stays under it, and a reply is matched by its words, newest first and once each,
 * unless it answers a request this device had not drawn: that one is new, whatever it says.
 * A repeated call needs nothing here, since the fold knows a call by its id.
 */
export function standInArchive(
  { rows, archived }: Replaced,
  live: Row[],
  summaries?: SummaryRows,
): Row[] | undefined {
  const before = new Set(rows.map((row) => row.id))
  if (!boundariesIn(live, summaries).some((row) => !before.has(row.id))) return undefined
  const times = new Set(live.flatMap((row) => (row.role === "user" ? [row.timestamp] : [])))
  const calls = new Set(live.flatMap((row) => (row.tool_calls ?? []).map((call) => call.id)))
  const last = rows.findLastIndex(
    (row) =>
      archived?.has(row.id) ||
      (row.role === "user" && row.timestamp !== undefined && times.has(row.timestamp)) ||
      row.tool_calls?.some((call) => calls.has(call.id)),
  )
  const next = rows.findIndex((row, at) => at > last && isRequest(readRow(row)))
  const drawn = last < 0 ? [] : rows.slice(0, next < 0 ? undefined : next)
  const asked = new Map<number, Row>()
  const replies = new Map<string, number>()
  const drawnAt = new Set(drawn.flatMap((row) => (row.role === "user" ? [row.timestamp] : [])))
  let fresh = false
  for (const row of live) {
    if (before.has(row.id)) continue
    if (row.role === "user" && typeof row.timestamp === "number") {
      asked.set(row.timestamp, row)
      if (isRequest(readRow(row))) fresh = !drawnAt.has(row.timestamp)
    }
    if (!fresh && row.role === "assistant" && !row.tool_calls?.length) {
      const words = rowText(row.content).trim()
      if (words) replies.set(words, (replies.get(words) ?? 0) + 1)
    }
  }
  const kept: Row[] = []
  for (const row of drawn.toReversed()) {
    const copy =
      row.role === "user" && typeof row.timestamp === "number"
        ? asked.get(row.timestamp)
        : undefined
    if (copy) {
      if (isRequest(readRow(copy))) kept.push(copy)
      continue
    }
    if (row.role === "assistant" && !row.tool_calls?.length) {
      const words = rowText(row.content).trim()
      const left = replies.get(words) ?? 0
      if (left) {
        replies.set(words, left - 1)
        continue
      }
    }
    kept.push(row)
  }
  return kept.reverse()
}

type ReadRow = Omit<Row, "content"> & { content: string }

const readRow = (row: Row): ReadRow => ({
  ...row,
  content: row.role === "tool" ? rowWords(row.content) : rowText(row.content),
})

const isScaffold = (row: ReadRow) =>
  row.display_kind === "hidden" ||
  row.display_kind === "model_switch" ||
  row.display_kind === "steer" ||
  RESTATED.test(row.content) ||
  isSeamScaffolding(row)

const isRequest = (row: ReadRow) =>
  row.role === "user" &&
  !isDelivery(row.content) &&
  !routineNoteOf(row.content) &&
  !isScaffold(row)

function pushCall(parts: Part[], call: ToolCall) {
  const last = parts.at(-1)
  if (last?.kind === "tools") last.calls.push(call)
  else parts.push({ kind: "tools", calls: [call] })
}

function pushSeam(parts: Part[], seam: Part) {
  if (parts.at(-1)?.kind !== "compaction") parts.push(seam)
}

/** The turn a row opens, before anything is folded into it: no request, dated by that row. */
const emptyTurn = (at?: number): Turn => ({
  user: "",
  parts: [],
  done: false,
  delivered: [],
  ...(at !== undefined ? { at } : {}),
})

/** A turn whose request the host archived: what is drawn from the summary on is the work it carried. */
const carriedTurn = (at?: number): Turn => ({ ...emptyTurn(at), done: true, carried: true })

/**
 * The line Hermes opens the active request's restatement with after a compaction. The request it
 * restates is already the turn above it, and what follows is the work carried forward.
 */
const RESTATED = /^\[STILL IN PROGRESS — [^\]]*\]/
/**
 * What Hermes leaves in a carried call's result where it pruned the output to save context: a
 * notice, or a one-line summary of the call (`[terminal] ran ... (2,204 chars result)`).
 */
export const PRUNED = /^\[(Old tool output cleared|Duplicate tool output|[a-z_]+\] )/

/** What Hermes writes in place of the user when a background subagent finishes. */
const DELEGATION = /^\[ASYNC DELEGATION/
/**
 * A row the host wrote for itself rather than for the user: a subagent's delivery, or its report of
 * a background process. Each starts a wake turn with no message of the user's, and none draws one.
 */
const isDelivery = (content: string) => DELEGATION.test(content) || isBackgroundNotice(content)
const CHILD = /^\[ASYNC DELEGATION COMPLETE — (\S+?)\]/

/**
 * The words the thread draws of a row, as a reader is told them: nothing for a row it shows nowhere —
 * scaffolding, a delivery whose wake turn carries none of the row's words, a summary on its own — a
 * compaction's merged row cut to the words it kept above its delimiter, a request's own words with
 * its markers peeled, and any other row's own words. Read by a list's line, so a row can only ever
 * say what the thread says, whatever the host stored.
 */
export const drawnWordsOf = (row: Row): string => {
  const drawn = readRow(row)
  if (drawn.role !== "user" && drawn.role !== "assistant") return ""
  const boundary = boundaryOf(drawn)
  if (boundary?.kind === "alone") return ""
  const kept = boundary ? { ...drawn, content: boundary.after } : drawn
  if (isScaffold(kept)) return ""
  if (kept.role !== "user") return routineNoteOf(kept.content)?.text ?? kept.content
  const content = seamDrawnContent(kept)
  const note = routineNoteOf(content)
  if (note) return note.text
  return isDelivery(content) ? "" : requestOf(content).user
}

const msOf = (row: Row) => (typeof row.timestamp === "number" ? row.timestamp * 1000 : undefined)

export interface FoldOptions {
  partial?: boolean
  showReminders?: boolean
  /** The record's summary rows: what says a hidden row is the boundary (`namesCompaction`). */
  summaries?: SummaryRows
}

/**
 * Cuts a transcript at each user row and folds the rows after it into that turn's ordered parts. A
 * delivery row is not the user's: it starts a wake turn, which the rows after it, up to the next
 * reply, belong to. The match is on the text, since Hermes marks the user's own first row with the
 * same `display_kind` it gives a notification. With `partial` the rows are the newest ones of a
 * transcript whose older rows are not read yet, so a reply before the first request is a turn whose
 * request is missing (`cut`) rather than a stray to drop.
 */
export function foldTurns(
  rows: Row[],
  { partial = false, showReminders = false, summaries }: FoldOptions = {},
): Turn[] {
  const turns: Turn[] = []
  const callOf = new Map<string, ToolCall>()
  const read = rows.map(readRow)
  const refusals = progressReminderNotes(read)
  // The refused calls already accounted for: a carried copy of a row must not draw its reminder twice.
  const noted = new Set<string>()
  /** The rows just read are a compaction, or the carried copy of work already drawn: the next reply may be the copy of one too. */
  let seamed = false
  /**
   * The divider a compaction left, waiting for the work it carried to be drawn above it. Hermes writes
   * the summary where the boundary is and re-emits the work above it afterwards under the times it had,
   * so the row after the summary is not the row written after the compaction.
   */
  let pending: Extract<Part, { kind: "compaction" }> | undefined
  const openSeam = () => {
    if (!pending) return
    const seam = pending
    pending = undefined
    let last = turns.at(-1)
    if (!last) turns.push((last = carriedTurn(seam.at)))
    pushSeam(last.parts, seam)
  }
  const writtenAfter = (row: Row) => {
    if (pending?.at === undefined) return true
    const at = msOf(row)
    return at === undefined || at > pending.at
  }
  /** The row that opened the last turn. */
  let openedBy: number | undefined
  const openTurn = (datedBy: Row, fields: Omit<Partial<Turn>, "at"> = {}) => {
    const turn: Turn = { ...emptyTurn(msOf(datedBy)), ...fields }
    turns.push(turn)
    openedBy = datedBy.id
    return turn
  }
  for (let row of read) {
    // What the host wrote after the compaction closes the reply above it.
    if (pending && !isScaffold(row) && writtenAfter(row)) openSeam()
    const boundary = boundaryOf(row, summaries)
    if (boundary) {
      seamed = true
      const at = msOf(row)
      openSeam()
      pending = { kind: "compaction", row: row.id, ...(at !== undefined ? { at } : {}) }
      // Its calls are the reply's own, made after the compaction: only the summary's words go, and a
      // row that kept the words it carried keeps them.
      if (boundary.kind === "alone" && !row.tool_calls?.length) continue
      row = { ...row, content: boundary.after }
    }
    if (row.role === "user") {
      // A steer is the user's, but it goes on the reply it steered rather than opening a turn.
      if (row.display_kind === "steer") {
        const at = msOf(row)
        turns.at(-1)?.parts.push({
          kind: "steer",
          text: steerWords(row.content),
          files: requestOf(row.content).files,
          ...(at !== undefined ? { at } : {}),
        })
        continue
      }
      // A model switch, a restatement, the task snapshot and the pruned-skills notice are the model's
      // input: the host stores no flag for them, so they are matched by kind and by their words.
      if (isScaffold(row)) continue
      const content = seamDrawnContent(row)
      // A routine's local delivery is a user note carrying Hermes's cron wrapper: it reads as the
      // bot's message, opens a turn of its own and keeps the routine's name and job.
      const note = routineNoteOf(content)
      if (note) {
        const turn = openTurn(row, {
          routine: true,
          row: row.id,
          done: true,
          ...(note.name ? { routineName: note.name } : {}),
          ...(note.jobId ? { routineJobId: note.jobId } : {}),
        })
        if (note.text) {
          const wrote = msOf(row)
          turn.parts.push({
            kind: "text",
            text: note.text,
            ...(wrote !== undefined ? { at: wrote } : {}),
          })
        }
        continue
      }
      if (isDelivery(content)) {
        const last = turns.at(-1)
        const wake =
          last?.wake && !last.done && last.parts.length === 0 ? last : openTurn(row, { wake: true })
        const child = CHILD.exec(content)?.[1]
        if (child) wake.delivered.push(child)
        continue
      }
      openTurn(row, { row: row.id, ...requestOf(content) })
      continue
    }
    // A routine's answer is the bot's own message, not the reply above it carrying on: it opens a
    // turn of its own, and the row folds into that one (ADR 0081). The turn is the routine row's, so
    // the message keeps the id the chip is matched to.
    const routine = isRoutineRow(row)
    const routineNote = routine ? routineNoteOf(row.content) : undefined
    if (routineNote) row = { ...row, content: routineNote.text }
    const opened =
      row.role === "assistant" && routine
        ? openTurn(row, {
            routine: true,
            row: row.id,
            ...(routineNote?.name ? { routineName: routineNote.name } : {}),
            ...(routineNote?.jobId ? { routineJobId: routineNote.jobId } : {}),
          })
        : undefined
    // Rows read newest first can open on a reply whose request is older still: it is drawn alone. A
    // reply the host carried across a compaction opens the turn its archived request left.
    const turn =
      turns.at(-1) ??
      (row.role === "assistant" && (partial || pending)
        ? openTurn(row, pending ? { carried: true } : { cut: true })
        : undefined)
    if (!turn) continue
    if (row.role === "tool") {
      const call = row.tool_call_id ? callOf.get(row.tool_call_id) : undefined
      // A carried copy of a call can hold the cleared notice where the original kept its output.
      if (call && !(call.result && PRUNED.test(row.content))) {
        call.result = row.content
        const at = msOf(row)
        if (at !== undefined) call.endedAt = at
      }
      continue
    }
    if (row.role !== "assistant") continue
    // A failed turn ends in a row of its own, with no finish reason: it is over, not still writing.
    if (row.display_kind === "failed_turn") {
      turn.done = true
      turn.failed = { text: row.content || "Hermes couldn't finish this reply." }
      const failedAt = msOf(row)
      if (failedAt !== undefined) turn.failedAt = failedAt
      continue
    }
    // After a compaction Hermes writes the work it carried forward again, under the ids it had: a
    // call already drawn is that call, and the first reply back is the one already given.
    const asked = row.tool_calls ?? []
    const drawn = asked.filter((one) => !refusals.has(one.id))
    const first = seamed
    seamed = false
    if (asked.length && asked.every((one) => callOf.has(one.id) || noted.has(one.id))) {
      seamed = true
      continue
    }
    // A routine's message the host carried across a compaction is the copy of one already drawn, so
    // it is skipped like any reply's copy; the turn it opened goes with it, empty.
    // The same words can also be a new reply ("Done." twice). A copy repeats its own turn, or was
    // written before the request it lands under; the answer to that request comes after it.
    const copied = opened !== undefined || (openedBy !== undefined && row.id < openedBy)
    if (
      first &&
      !asked.length &&
      row.content &&
      (copied ? turns : [turn]).some((one) => endsOn(one, row.content))
    ) {
      seamed = true
      if (opened && turns.at(-1) === opened) turns.pop()
      continue
    }
    turn.done = !asked.length && Boolean(row.finish_reason)
    // The row's thinking goes before whatever the row says or does first, so it follows the call
    // before it and is read with the words or the call it led to.
    let thought = row.reasoning ?? row.reasoning_content ?? undefined
    if (row.content || (thought && !drawn.length)) {
      const wrote = msOf(row)
      turn.parts.push({
        kind: "text",
        text: row.content,
        ...(thought ? { thought } : {}),
        ...(wrote !== undefined ? { at: wrote } : {}),
      })
      thought = undefined
    }
    const callAt = msOf(row)
    for (const one of asked) {
      const note = refusals.get(one.id)
      if (note !== undefined) {
        if (showReminders) {
          noted.add(one.id)
          turn.parts.push({ kind: "reminder", note })
        }
        continue
      }
      const call: ToolCall = {
        id: one.id,
        name: one.function.name,
        arguments: one.function.arguments,
        ...(callAt !== undefined ? { startedAt: callAt } : {}),
        ...(thought ? { thought } : {}),
      }
      thought = undefined
      callOf.set(call.id, call)
      pushCall(turn.parts, call)
    }
  }
  // A compaction the host has written nothing after yet closes the turn it fell in.
  openSeam()
  // Only the last turn can still be running. A copy Hermes carried across a compaction has lost the
  // reason its reply stopped, so an earlier turn is finished by what follows it.
  for (const turn of turns.slice(0, -1)) turn.done = true
  return turns
}

/** Where in a reply a part the stream never carries stood: the calls drawn above it and its words. */
interface Anchor {
  text: number
  calls: number
  part: Part
}

/**
 * What the transcript's copy of a turn holds that its stream cannot: the compactions it folded, and
 * the steers the user sent it (a stream carries an event for neither).
 */
function carriedOf(copy: Turn, live: Turn): Anchor[] {
  // A steer this device sent is already drawn at the point it was sent, and the copy's row for it is
  // the same fact: the two pair off, so a steer lands once whichever of them the thread is drawing.
  const own = live.parts.flatMap((part) => (part.kind === "steer" ? [part.text] : []))
  const anchors: Anchor[] = []
  let text = 0
  let calls = 0
  for (const part of copy.parts) {
    if (part.kind === "compaction") anchors.push({ text, calls, part })
    else if (part.kind === "steer") {
      const at = own.indexOf(part.text)
      if (at >= 0) own.splice(at, 1)
      else anchors.push({ text, calls, part })
    } else if (part.kind === "tools") calls += part.calls.length
    else if (part.kind === "text") text += part.text.length
  }
  return anchors
}

/**
 * The thinking a turn holds, in the runs the thread draws: each stretch rides the part it introduced,
 * with the span this device watched it take. A stretch no word or call has followed yet is the turn's
 * `pendingThought`, and it is measured only once the turn stops working — while `working`, it is still
 * thinking, and a span would say it was over (ADR 0038, ADR 0070).
 */
export function thinkingOf(
  turn: Turn,
  { working = false }: { working?: boolean } = {},
): ReasoningRun[] {
  let runs: ReasoningRun[] | undefined
  let after: string | undefined
  for (const part of turn.parts) {
    if (part.kind === "text" && part.thought) {
      runs = appendThinking(runs, after, part.thought, true, part.thoughtSpanMs)
      continue
    }
    if (part.kind !== "tools") continue
    for (const call of part.calls) {
      if (call.thought) runs = appendThinking(runs, after, call.thought, true, call.thoughtSpanMs)
      after = call.id
    }
  }
  return appendThinking(
    runs,
    after,
    turn.pendingThought ?? "",
    true,
    working ? undefined : watchedSpan(turn.thoughtAt),
  )
}

/**
 * A live turn as the transcript's copy of it draws: what the run wrote and no stream event carries —
 * the compactions it folded, the steers the user sent it — comes in at the point the copy says it
 * stood. A steer's row is written when the run read it, which can be well before the read that
 * brings it here, so one whose anchor the reply has already written past goes at the foot of the
 * reply instead of being dropped: the reader sees the steer as soon as the host has it, however far
 * the reply has run on.
 */
export function withCarried(live: Turn, copy: Turn): Turn {
  const carried = carriedOf(copy, live)
  if (!carried.length) return live
  const parts: Part[] = []
  let next = 0
  let text = 0
  let calls = 0
  const put = (part: Part) =>
    part.kind === "compaction" ? pushSeam(parts, part) : parts.push(part)
  const open = () => {
    while (next < carried.length && carried[next].text <= text && carried[next].calls <= calls)
      put(carried[next++].part)
  }
  open()
  for (const part of live.parts) {
    if (part.kind === "text") {
      parts.push(part)
      text += part.text.length
      open()
      continue
    }
    if (part.kind !== "tools") {
      parts.push(part)
      continue
    }
    open()
    const from = calls
    const to = from + part.calls.length
    const splits = carried
      .slice(next)
      .some((one) => one.calls > from && one.calls < to && one.text <= text)
    if (!splits) {
      parts.push(part)
      calls = to
      open()
      continue
    }
    for (const call of part.calls) {
      open()
      pushCall(parts, call)
      calls += 1
    }
  }
  open()
  while (next < carried.length) {
    if (carried[next].part.kind === "steer") parts.push(carried[next].part)
    next += 1
  }
  return { ...live, parts }
}

/** Where the reply holds the steer this device sent as `send`. */
const steerAt = (parts: Part[], send: string) =>
  parts.findIndex((part) => part.kind === "steer" && part.send === send)

/**
 * A steer the user just sent, standing in the reply where they sent it: putting it in the plugin's
 * queue and steering it there are round trips, and a file it carries is saved before both, so the
 * words and the files they went with are the reader's before the host has either. `withCarried`
 * pairs the transcript's row off against this part by its words, so the two never draw twice.
 */
export function withSteer(
  live: Turn,
  { send, text, files }: { send: string; text: string; files?: SentFile[] },
): Turn {
  const said = text.trim()
  if (!said || steerAt(live.parts, send) >= 0) return live
  const part: Part = {
    kind: "steer",
    text: said,
    send,
    at: Date.now(),
    ...(files?.length ? { files } : {}),
  }
  return { ...live, parts: [...live.parts, part] }
}

/**
 * The files the host saved for a steer this device drew, on that same part and never a second one.
 * A settle that finds no part leaves the turn alone: the read that dropped the live turn — a rejoin
 * replaying the run, a turn that ended before the answer — draws the steer from the transcript's row
 * instead, and appending the words here would put a steer the agent never read under another turn.
 */
export function settleSteer(
  live: Turn,
  { send, files }: { send: string; files: SentFile[] },
): Turn {
  const at = steerAt(live.parts, send)
  const found = live.parts[at]
  if (found?.kind !== "steer" || !files.length) return live
  const parts = [...live.parts]
  parts[at] = { ...found, files }
  return { ...live, parts }
}

/** Takes back a steer the host never took: the queue draws it, so the reply must not. */
export function withoutSteer(live: Turn, send: string): Turn {
  const at = steerAt(live.parts, send)
  if (at < 0) return live
  return { ...live, parts: [...live.parts.slice(0, at), ...live.parts.slice(at + 1)] }
}

/** Whether the reply a turn holds ended on these very words. */
function endsOn(turn: Turn, text: string): boolean {
  const last = turn.parts.findLast((part) => part.kind === "text")
  return last?.kind === "text" && last.text === text
}
