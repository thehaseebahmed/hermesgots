/**
 * A thread's turns as the rows the redesign's chat draws: your message, the work it set off as one
 * block per stretch of thinking and calls between its words, the bot's words, and a card for each
 * helper it set to work. A turn's row ids come from its place in the thread, so they hold from one
 * read to the next.
 */
import { browsesChrome, HANDOFF_TOOL, handOffOf } from "../lib/browse.ts"
import type { ToolEvent, Unsent } from "../lib/db.ts"
import { usesPhone } from "../lib/phone.ts"
import { formatThoughtSpan, thinkingLabel, type ReasoningRun } from "../lib/thinking.ts"
import { activityOf, kindOf, phrases, todoTarget, type Kind } from "../lib/tools.ts"
import { fileNameOf } from "../lib/media-kind.ts"
import { replyWords } from "../lib/speak.ts"
import { TODO_TOOLS } from "../lib/tool-preview.ts"
import { parseArgs } from "../lib/tool-calls.ts"
import { readEnvelope } from "../lib/json-envelope.ts"
import { routineRunAddress, routineRunFor, routineWhen } from "../lib/routine-message.ts"
import { oneLine } from "../lib/words.ts"

import { cardsByPart, type Card } from "./agents.ts"
import { drawsRequest, type SentFile, type ToolCall, type Turn } from "./fold.ts"
import { toolOf } from "./messages.ts"
import { callStep, itemOf, thoughtStep, type Step } from "./steps.ts"
import { subagentState, subagentWords } from "../lib/session-work.ts"
import { dateWords } from "../lib/format.ts"

export type { DiffLine, Step, StepKind } from "./steps.ts"

/** One run of a routine's job, as the line matches it to the note the bot wrote. */
export interface RoutineRunChoice {
  id: string
  session?: string
  /** When the run started, in ms. */
  at: number
}

/** What the chat read of the host's runs: one job's, or every job's for an unnamed marked row. */
export interface RoutineLookup {
  runs?: Record<string, RoutineRunChoice[]>
  all?: { id: string; name: string; runs: RoutineRunChoice[] }[]
}

/** The routine line a bot row draws above its words. */
export interface RoutineRow {
  name: string
  when?: string
  at?: number
  jobId?: string
  runId?: string
}

export type ChatRow =
  | { k: "day"; id: string; t: string }
  /**
   * Your message, and the files it carried. `at` is when you sent it, and `names` the threads and
   * bots it mentioned, which its bubble accents.
   */
  | { k: "me"; id: string; t: string; files?: SentFile[]; at?: number; names?: string[] }
  /** A message that never reached the host, with its row so it can be sent again or removed. */
  | { k: "unsent"; id: string; t: string; row: Unsent }
  /**
   * The bot's words. `at` is when the host wrote them, and `quote` the message's own words in full,
   * set on the row a reply ends on so that row is the one that offers to make it a thread.
   */
  | {
      k: "bot"
      id: string
      t: string
      caret?: boolean
      stopped?: boolean
      routine?: RoutineRow
      at?: number
      quote?: string
    }
  /**
   * One stretch of thinking and calls between the bot's words. Done, `title` says how long it worked
   * where every part of it was timed, `sub` how many steps it took and how many failed, and
   * `added`/`removed` the lines its edits changed.
   */
  | {
      k: "work"
      id: string
      title: string
      /** What it did, in a phrase: "Read 2 files, searched the web" and how long it took. */
      summary?: string
      sub?: string
      added?: number
      removed?: number
      steps: Step[]
      done: boolean
      stopped?: boolean
    }
  /** A sub-agent's card; `agent` is its own session on the host, once the host has listed it. */
  | { k: "helper"; id: string; t: string; sub: string; agent?: string; working?: boolean }
  /** A clarify call that has a result: the Receipt card drawn after its work block. */
  | { k: "asked"; id: string; call: ToolCall }
  /**
   * The tab of your Chrome the work row above it used, drawn live while that work goes on (`live`).
   * The view shows only to a reader who watched it live; a chat opened later draws nothing here.
   */
  | { k: "browsing"; id: string; live: boolean }
  /** The bot's phone, which the work row above it used, drawn live as `browsing` draws a tab. */
  | { k: "phoning"; id: string; live: boolean }
  /** The bot asked you to take a tab of your Chrome over; `open` until the chat has moved on. */
  | { k: "stuck"; id: string; tab: number; message: string; open: boolean }
  /** The host compacted the conversation here; the rows above are summarised in what follows. */
  | { k: "compaction"; id: string }
  /**
   * The host gave up on the turn: its words, the request to ask again, and the classified provider
   * failure's typed fields where the host kept them (Hermes 1.0.5+).
   */
  | {
      k: "failed"
      id: string
      t: string
      request: string
      /** When the host gave up, in ms: the age the row's symbols end on. */
      at?: number
      failureClass?: string
      retryable?: boolean
      resetsAt?: number
      attempts?: number
    }
  /** A message the plugin holds until the reply is over. */
  | { k: "queued"; id: string; t: string; pending?: boolean }
  /** What you answered a prompt with: "You allowed it once". */
  | { k: "answer"; id: string; t: string; deny?: boolean }

export interface RowsInput {
  turns: Turn[]
  /** The helper cards of each turn, as `cardsOf` matched them. */
  cards?: Card[][]
  /** Messages a send could not get to the host, drawn at the end. */
  unsent?: Unsent[]
  /** The last turn is still being written. */
  running?: boolean
  /** Turns you stopped, by their place in the thread. */
  stopped?: ReadonlySet<number>
  /** Where the first turn stands, so ids hold while older turns are read in above. */
  origin?: number
  /** Today, for the day lines. */
  now?: number
  /** What you answered the bot's prompts with, under the turn that asked. */
  answers?: AnswerMark[]
  /** Messages the plugin holds for after the reply, drawn at the very end. */
  queued?: { id: string; text: string; pending?: boolean }[]
  /**
   * The thinking this device watched, by the row that opened each turn (`ThreadState.thinking`, ADR
   * 0038): a transcript carries the thought but not how long it took.
   */
  thinking?: Record<string, ReasoningRun[]>
  /** The host's runs, for the routine line above a routine's words. */
  routine?: RoutineLookup
}

/**
 * A prompt's answer, tied to its turn by its place in the thread (`origin` plus its index), which
 * holds when the transcript replaces the live turn and as older turns are read in above.
 */
export interface AnswerMark {
  turn: number
  text: string
  deny?: boolean
  said?: string
  /** A clarify answer: its receipt card records it, so no answer line is drawn. */
  clarify?: boolean
}

const DAY = 86_400_000

/** "Today", "Yesterday", else the date. */
export function dayLabel(at: number, now: number): string {
  const day = (ms: number) => {
    const d = new Date(ms)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  }
  const gap = Math.round((day(now) - day(at)) / DAY)
  if (gap <= 0) return "Today"
  if (gap === 1) return "Yesterday"
  return dateWords(at, undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }),
  })
}

/** The kinds of call that work on a file, which a step names by the file. */
const FILE_KINDS = new Set(["read", "created", "edited"])

/** Whether a call is only to-do writes: todo_list/todo, or a tool_call bridge batch of them. */
function onlyTodoCall(call: ToolCall): boolean {
  if (TODO_TOOLS.has(call.name)) return true
  if (call.name !== "tool_call") return false
  const args = call.arguments === undefined ? undefined : parseArgs(call.arguments)
  if (args && typeof args === "object" && !Array.isArray(args)) {
    const record = args as Record<string, unknown>
    const entries = (Array.isArray(record.calls) ? record.calls : [record]).filter(
      (entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object",
    )
    return (
      entries.length > 0 &&
      entries.every((entry) => typeof entry.name === "string" && TODO_TOOLS.has(entry.name))
    )
  }
  return Boolean(call.label?.includes('"todos"'))
}

/** What a call ran on, as a step names it: a file's name, a todo call's count, else nothing. */
function targetOf(tool: ToolEvent, kind: Kind) {
  if (TODO_TOOLS.has(tool.tool)) return todoTarget(tool)
  const label = (tool.label ?? "").trim()
  if (!label || label === tool.tool || readEnvelope(label)) return ""
  return FILE_KINDS.has(kind.id) ? fileNameOf(label) : ""
}

/** The words a thread quotes: every block of the reply, in the order it was written. */
function replyTexts(turn: Turn): string[] {
  return turn.parts.flatMap((part) => (part.kind === "text" ? [part.text] : []))
}

/** One call in words: "Read backup.log", "Ran a command". `live` words it in the continuous. */
export function wordsOf(tool: ToolEvent, live = false): string {
  const kind = kindOf(tool)
  const target = targetOf(tool, kind)
  const doing = live || tool.status === "running"
  return target
    ? `${doing ? kind.doing : kind.verb} ${target}`
    : ((live ? phrases([tool], true)[0] : activityOf(tool)) ?? tool.tool)
}

/** "Ran 2 commands, read a file": the stretch's calls, each kind once. */
export function titleOf(tools: ToolEvent[]): string {
  const said = phrases(tools)
  if (!said.length) return "Working"
  const line = said.join(", ").toLowerCase()
  return line.charAt(0).toUpperCase() + line.slice(1)
}

export function chatRows({
  turns,
  cards = [],
  unsent = [],
  running = false,
  stopped = new Set(),
  origin = 0,
  now = Date.now(),
  answers = [],
  queued = [],
  thinking,
  routine,
}: RowsInput): ChatRow[] {
  const rows: ChatRow[] = []
  let lastDay: string | undefined
  const day = (at: number | undefined, id: string) => {
    if (at === undefined) return
    const t = dayLabel(at, now)
    if (t !== lastDay) rows.push({ k: "day", id: `${id}-day`, t })
    lastDay = t
  }
  turns.forEach((turn, at) => {
    const id = `t${origin + at}`
    const tail = at === turns.length - 1
    const live = tail && running && !turn.done
    // A turn you stopped: its last stretch of work and its words stopped there, also once the next
    // message has made it a finished turn.
    const halted = stopped.has(origin + at)
    const lastTools = turn.parts.findLastIndex((part) => part.kind === "tools")
    const lastText = turn.parts.findLastIndex((part) => part.kind === "text")
    // The last block of a reply a reader sees: a part holding only space draws no row, so the words a
    // thread quotes are the last of them with something in it.
    const lastWords = turn.parts.findLastIndex(
      (part) => part.kind === "text" && Boolean(part.text.trim()),
    )
    day(turn.at, id)
    const files = turn.files?.filter((file) => !file.host)
    if (drawsRequest(turn))
      rows.push({
        k: "me",
        id: `${id}-me`,
        t: turn.user,
        ...(turn.at !== undefined ? { at: turn.at } : {}),
        ...(files?.length ? { files } : {}),
        ...(turn.mentions?.length ? { names: turn.mentions.map((one) => one.name) } : {}),
      })
    const own = cards[at] ?? []
    const turnCards = cardsByPart(turn, own)
    const routineForTurn = routineLineOf(turn, routine, now)
    const turnAt = turn.at ?? 0
    const spanOf = spans(turn.row !== undefined ? thinking?.[turn.row] : undefined)
    let after: string | undefined
    let text = 0
    // The stretch being gathered: thinking and calls until words, a helper card, an answered clarify
    // or a steer end it.
    const open: { block?: Block } = {}
    const blocks = new Map<string, number>()
    const gather = (blockId: string, entry: Entry) => {
      if (!open.block) {
        const seen = blocks.get(blockId) ?? 0
        blocks.set(blockId, seen + 1)
        open.block = {
          id: seen ? `${blockId}-${seen + 1}` : blockId,
          entries: [],
          stopped: false,
        }
      }
      open.block.entries.push(entry)
    }
    const flush = (working = false) => {
      if (!open.block) return undefined
      const block = open.block
      delete open.block
      const work = workRow(block, working)
      rows.push(work)
      if (block.browses && work.k === "work")
        rows.push({ k: "browsing", id: `${block.id}-browsing`, live: !work.done })
      if (block.phones && work.k === "work")
        rows.push({ k: "phoning", id: `${block.id}-phoning`, live: !work.done })
      return block
    }
    turn.parts.forEach((part, index) => {
      const key = `${id}-${index}`
      const last = index === turn.parts.length - 1
      if (part.kind === "text") {
        if (part.thought?.trim())
          gather(`${key}-thought`, {
            step: thoughtStep(part.thought),
            ms: part.thoughtSpanMs ?? spanOf(part.thought, after),
          })
        text += part.text.length
        if (part.text.trim()) {
          flush()
          rows.push({
            k: "bot",
            id: key,
            t: part.text,
            ...(part.at !== undefined ? { at: part.at } : {}),
            ...(index === lastWords ? { quote: replyWords(replyTexts(turn)) } : {}),
            ...(routineForTurn && index === 0 ? { routine: routineForTurn } : {}),
            ...(live && last ? { caret: true } : {}),
            ...(halted && index === lastText ? { stopped: true } : {}),
          })
        }
      } else if (part.kind === "tools") {
        part.calls.forEach((call) => {
          if (call.thought?.trim())
            gather(key, {
              step: thoughtStep(call.thought),
              ms: call.thoughtSpanMs ?? spanOf(call.thought, after),
            })
          after = call.id
          const tool = toolOf(call, text, turnAt, { running: live, tail })
          // The to-do list is shown in the work panel (and the phone's pill), so its calls stay out.
          if (onlyTodoCall(call)) return
          gather(key, {
            step: callStep(call, tool, wordsOf(tool)),
            tool,
            ...(call.startedAt !== undefined ? { start: call.startedAt } : {}),
            ...(call.endedAt !== undefined ? { end: call.endedAt } : {}),
          })
          if (browsesChrome(call.name) && open.block) open.block.browses = true
          if (usesPhone(call.name) && open.block) open.block.phones = true
          if (call.name === "clarify" && call.result) {
            const block = flush()
            if (block) rows.push({ k: "asked", id: `${block.id}-asked-${call.id}`, call })
          }
          const handOff = call.name === HANDOFF_TOOL ? handOffOf(call.result) : undefined
          if (handOff) {
            const block = flush()
            if (block)
              rows.push({ k: "stuck", id: `${block.id}-stuck-${call.id}`, ...handOff, open: true })
          }
        })
        if (halted && index === lastTools && open.block) open.block.stopped = true
        const helpers = turnCards[index] ?? []
        if (helpers.length) flush()
        for (const [i, card] of helpers.entries()) rows.push(helperRow(`${key}-h${i}`, card))
      } else if (part.kind === "compaction") {
        flush()
        rows.push({ k: "compaction", id: key })
      } else if (part.kind === "steer" && part.text.trim()) {
        flush()
        rows.push({
          k: "me",
          id: key,
          t: part.text,
          ...(part.at !== undefined ? { at: part.at } : {}),
        })
      }
    })
    // Work still open at the end of a reply being written is the bot at work now.
    flush(live)
    // Helpers no call in the turn claims (a compaction carried the turn, or the call that set them to
    // work was refused) still get their cards, after the turn's own rows.
    const claimed = turnCards.reduce((n, list) => n + list.length, 0)
    for (const [i, card] of own.slice(claimed).entries()) rows.push(helperRow(`${id}-o${i}`, card))
    answers
      .filter((mark) => !mark.clarify && mark.turn === origin + at)
      .forEach((mark, n) => {
        if (mark.said) rows.push({ k: "me", id: `${id}-a${n}-said`, t: mark.said })
        rows.push({
          k: "answer",
          id: `${id}-a${n}`,
          t: mark.text,
          ...(mark.deny ? { deny: true } : {}),
        })
      })
    if (turn.failed) {
      const { text, failureClass, retryable, resetsAt, attempts } = turn.failed
      rows.push({
        k: "failed",
        id: `${id}-failed`,
        t: text,
        request: turn.user,
        ...(turn.failedAt !== undefined ? { at: turn.failedAt } : {}),
        ...(failureClass !== undefined ? { failureClass } : {}),
        ...(retryable !== undefined ? { retryable } : {}),
        ...(resetsAt !== undefined ? { resetsAt } : {}),
        ...(attempts !== undefined ? { attempts } : {}),
      })
    }
  })
  for (const row of unsent) {
    day(row.at, row.id)
    rows.push({ k: "unsent", id: row.id, t: row.text, row })
  }
  for (const item of queued)
    rows.push({
      k: "queued",
      id: `q-${item.id}`,
      t: item.text,
      ...(item.pending ? { pending: true } : {}),
    })
  return keepDividers(settleStuck(rows))
}

/** The routine line of a routine turn, matched to its run where the host's runs name one. */
function routineLineOf(
  turn: Turn,
  lookup: RoutineLookup | undefined,
  now: number,
): RoutineRow | undefined {
  if (!turn.routine) return undefined
  let name = turn.routineName
  let jobId = turn.routineJobId
  if (!name) {
    // A marked row from the pre-0210 plugin names no routine: find its job and run by time.
    if (turn.at === undefined) return undefined
    let hit: { id: string; name: string; run: RoutineRunChoice } | undefined
    for (const job of lookup?.all ?? []) {
      const run = routineRunFor(job.runs, turn.at)
      if (run && (!hit || run.at > hit.run.at)) hit = { id: job.id, name: job.name, run }
    }
    if (!hit?.name) return undefined
    return {
      name: hit.name,
      jobId: hit.id,
      runId: routineRunAddress(hit.run),
      at: hit.run.at,
      when: routineWhen(hit.run.at, now),
    }
  }
  const runs = jobId ? (lookup?.runs?.[jobId] ?? lookup?.all?.find((job) => job.id === jobId)?.runs) : undefined
  const run = runs && turn.at !== undefined ? routineRunFor(runs, turn.at) : undefined
  const at = run?.at ?? turn.at
  return {
    name,
    ...(jobId ? { jobId } : {}),
    ...(run ? { runId: routineRunAddress(run) } : {}),
    ...(at !== undefined ? { at, when: routineWhen(at, now) } : {}),
  }
}

/** Only the newest hand-off is still open, and only until you say something or give the tab back. */
function settleStuck(rows: ChatRow[]): ChatRow[] {
  let settled = false
  return rows
    .toReversed()
    .map((row) => {
      if (row.k === "me" || row.k === "queued") settled = true
      if (row.k !== "stuck") return row
      const open = !settled
      settled = true
      return { ...row, open }
    })
    .toReversed()
}

/**
 * A compaction divider stands between two drawn messages, and one stands in a gap. A divider with
 * nothing drawn above or below it is dropped; two in one gap keep the first.
 */
function keepDividers(rows: ChatRow[]): ChatRow[] {
  const side = (row: ChatRow) =>
    row.k === "me" || row.k === "bot" || row.k === "work" || row.k === "asked" || row.k === "stuck"
  const before: number[] = []
  let last = -1
  rows.forEach((row, at) => {
    before[at] = last
    if (side(row)) last = at
  })
  const after: number[] = []
  last = -1
  for (let at = rows.length - 1; at >= 0; at--) {
    after[at] = last
    if (side(rows[at])) last = at
  }
  const gaps = new Set<string>()
  return rows.filter((row, at) => {
    if (row.k !== "compaction") return true
    if (before[at] < 0 || after[at] < 0) return false
    const gap = `${before[at]}:${after[at]}`
    if (gaps.has(gap)) return false
    gaps.add(gap)
    return true
  })
}

/**
 * The span this device watched for a stretch of thinking, from the runs it kept for the turn: the run
 * after the same call that holds its words, else (a stream names calls by ids of its own) the first
 * untaken run that holds them. A run is used once, so two stretches never claim the same span.
 */
function spans(kept: ReasoningRun[] | undefined) {
  const taken = new Set<ReasoningRun>()
  return (thought: string, after: string | undefined): number | undefined => {
    if (!kept?.length) return undefined
    const words = thought.trim()
    const holds = (run: ReasoningRun) => !taken.has(run) && run.text.includes(words)
    const run =
      kept.find((one) => one.afterToolId === after && holds(one)) ?? kept.find((one) => holds(one))
    if (!run) return undefined
    taken.add(run)
    return run.spanMs
  }
}

function helperRow(id: string, card: Card): ChatRow {
  return {
    k: "helper",
    id,
    t: oneLine(card.goal, 80) ?? card.goal,
    sub: subagentWords(subagentState(card.status), card.agent?.model),
    ...(card.agent ? { agent: card.agent.id } : {}),
    ...(card.status === "running" || card.status === "starting" ? { working: true } : {}),
  }
}

/** One step gathered into a stretch, with the call behind it and when it ran, or the time its thinking took. */
interface Entry {
  step: Step
  tool?: ToolEvent
  ms?: number
  start?: number
  end?: number
}

interface Block {
  id: string
  entries: Entry[]
  stopped: boolean
  /** It used your Chrome, so the tab it was in is drawn under it while it works. */
  browses?: boolean
  /** It used the bot's phone, drawn under it the same way. */
  phones?: boolean
}

/** Reads and searches this many in a row fold into one step, so the commands and edits stand out. */
const FOLD_AT = 2

const quiet = (entry: Entry) =>
  (entry.step.kind === "read" || entry.step.kind === "search") &&
  !entry.step.running &&
  !entry.step.failed

/** The block's steps, each run of reads and searches folded into one that lists what they read. */
function foldSteps(entries: Entry[]): Step[] {
  const steps: Step[] = []
  for (let at = 0; at < entries.length; ) {
    let end = at
    while (end < entries.length && quiet(entries[end])) end++
    if (end - at >= FOLD_AT) {
      const run = entries.slice(at, end)
      steps.push({
        kind: "read",
        t: titleOf(run.flatMap((entry) => (entry.tool ? [entry.tool] : []))),
        items: run.map((entry) => itemOf(entry.step)),
      })
      at = end
    } else {
      steps.push(entries[at].step)
      at++
    }
  }
  return steps
}

/**
 * What an at-work stretch is on now, in one continuous phrase: the call still running, else the last
 * call it made between calls.
 */
function doingOf(entries: Entry[]): string {
  const running = entries.findLast((entry) => entry.tool?.status === "running")
  const tool = running?.tool ?? entries.findLast((entry) => entry.tool)?.tool
  return tool ? wordsOf(tool, true) : "Thinking…"
}

/**
 * A stretch as its work row. It is at work while a call in it runs, or while it is the end of a
 * reply still being written; a stretch you stopped is over whatever its calls say.
 */
function workRow({ id, entries, stopped }: Block, working: boolean): ChatRow {
  const tools = entries.flatMap((entry) => (entry.tool ? [entry.tool] : []))
  const thoughts = entries.filter((entry) => entry.step.kind === "thought")
  const busy = working || entries.some((entry) => entry.step.running)
  const done = !busy || stopped
  const timed = thoughts.every((entry) => entry.ms !== undefined)
  const ms = thoughts.reduce((sum, entry) => sum + (entry.ms ?? 0), 0)
  const worked = workedMs(entries)
  const title = stopped
    ? "Stopped"
    : done && worked !== undefined && tools.length
      ? `Worked for ${formatThoughtSpan(worked)}`
      : tools.length
        ? done
          ? titleOf(tools)
          : doingOf(entries)
        : thinkingLabel({ thinking: !done, spanMs: timed ? ms : undefined })
  const edits = entries.filter((entry) => entry.step.kind === "edit")
  const added = edits.reduce((sum, entry) => sum + (entry.step.added ?? 0), 0)
  const removed = edits.reduce((sum, entry) => sum + (entry.step.removed ?? 0), 0)
  const failed = entries.filter((entry) => entry.step.failed).length
  const n = entries.length
  // A simple chat's pill says what it did before it says how long: "Read 2 files · 9s".
  // In the past tense while a call still runs too: it is what a stretch is called once it is over.
  const did = titleOf(
    tools.map((tool) => (tool.status === "running" ? { ...tool, status: "completed" } : tool)),
  )
  const summary = done && worked !== undefined && tools.length
    ? `${did} · ${formatThoughtSpan(worked)}`
    : tools.length
      ? did
      : undefined
  const sub = [
    ...(tools.length ? [`${n} ${n === 1 ? "step" : "steps"}`] : []),
    ...(failed ? [`${failed} failed`] : []),
  ].join(" · ")
  return {
    k: "work",
    id,
    title,
    ...(summary ? { summary } : {}),
    ...(sub ? { sub } : {}),
    ...(added || removed ? { added, removed } : {}),
    steps: foldSteps(entries),
    done,
    ...(stopped ? { stopped: true } : {}),
  }
}

/**
 * How long a stretch worked: from its first call's start to its last call's end, with the thinking
 * before and after those calls added on. Unknown unless every call and that thinking were timed.
 */
function workedMs(entries: Entry[]): number | undefined {
  const calls = entries.filter((entry) => entry.tool)
  if (!calls.length || calls.some((entry) => entry.start === undefined || entry.end === undefined))
    return undefined
  const first = entries.indexOf(calls[0])
  const last = entries.indexOf(calls[calls.length - 1])
  const outside = entries.filter(
    (entry, i) => entry.step.kind === "thought" && (i < first || i > last),
  )
  if (outside.some((entry) => entry.ms === undefined)) return undefined
  const start = Math.min(...calls.map((entry) => entry.start ?? 0))
  const end = Math.max(...calls.map((entry) => entry.end ?? 0))
  return end - start + outside.reduce((sum, entry) => sum + (entry.ms ?? 0), 0)
}

/** One stretch of work as a chat lists it. */
export type WorkRowForChat = Extract<ChatRow, { k: "work" }>

/** What a chat's bot is on now: a line for the pill while it works, and the turn's newest work. */
export interface Doing {
  line?: string
  work?: WorkRowForChat
}

/**
 * What the bot is on, from the rows of the chat. The line names the call at work, and says as much
 * when there is none: a reply being written, thinking before a first call, a helper still going. The
 * work is the last turn's alone, so an older turn's steps never stand in for this one's.
 */
export function doingNow(
  rows: ChatRow[],
  { working, turn, last }: { working: boolean; turn: string; last?: Turn },
): Doing {
  const work = rows.findLast(
    (row): row is WorkRowForChat => row.k === "work" && row.id.startsWith(`${turn}-`),
  )
  if (!working) return { work }
  if (work && !work.done) return { line: work.title, work }
  if (last && !last.done) {
    if (last.pendingThought?.trim()) return { line: "Thinking…", work }
    const part = last.parts.at(-1)
    if (part?.kind === "text" && part.text.trim()) return { line: "Writing…", work }
  }
  return { line: "Working…", work }
}

/** A stretch that left the chat while it was at work, as it stood: nothing in it runs any more. */
export function settledWork(work: WorkRowForChat): WorkRowForChat {
  if (work.done) return work
  return {
    ...work,
    done: true,
    title: work.summary ?? thinkingLabel({ thinking: false }),
    steps: work.steps.map(({ running: _running, ...step }) => step),
  }
}

/**
 * Pairs a simple chat's work rows with the reply they made, and keeps only the last reply's: older
 * replies are prose, so the chat shows one work pill instead of one under every reply.
 */
export function withWork(rows: ChatRow[]) {
  const shown: { row: ChatRow; work?: WorkRowForChat }[] = []
  let pending: WorkRowForChat | undefined
  for (const row of rows) {
    if (row.k === "work") {
      pending = row
      continue
    }
    shown.push(row.k === "bot" ? { row, work: pending } : { row })
    // The live tab stands under its work, which is still the next reply's.
    if (row.k !== "browsing" && row.k !== "phoning") pending = undefined
  }
  const last = shown.findLastIndex(({ row }) => row.k === "bot")
  return shown.map(({ row, work }, at) => (at === last ? { row, work } : { row }))
}

/** A message on screen, and how many rows stood below it. */
export interface HeldRow {
  row: Extract<ChatRow, { k: "me" | "bot" }>
  below: number
}

/**
 * The row a message is drawn on once the host's archive has landed. Neither the row's id nor its
 * turn's says: both count places, which a turn put in above moves, and the host writes a request it
 * carried again under a new row. What was said stays, so the words find it; of two that say the same,
 * the one written at the same time, else the one as far from the end as it was.
 */
export function heldIn({ row, below }: HeldRow, rows: ChatRow[]): ChatRow | undefined {
  const same = rows.flatMap((one, at) =>
    one.k === row.k && one.t === row.t
      ? [{ one, off: Math.abs(rows.length - 1 - at - below) }]
      : [],
  )
  const dated = same.filter(({ one }) => row.at !== undefined && one.at === row.at)
  return (dated.length ? dated : same).toSorted((a, b) => a.off - b.off)[0]?.one
}
