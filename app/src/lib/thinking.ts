/**
 * A reply's thinking, kept in runs: one per contiguous stretch of thinking between tool calls, each
 * anchored to the call that broke it. `thinkingRows` is the one rule for the runs a reply has, and
 * `workTimeline` the one rule for where each of them reads: inside the work row that holds its call,
 * between the calls it fell between (ADR 0202). `statusLineOf` is the one rule for the line the live
 * cluster ends on — the thought or the work row, then the status line (ADR 0070). The rules here are
 * pure and reach nothing, so `scripts/test-thinking.mjs` drives them without a screen; the ingest
 * that fills them in is `chat.ts`, and the thread that draws them is `message-item.tsx`. See ADR
 * 0038, ADR 0049 and ADR 0070.
 */

/** One stretch of a reply's thinking, and the tool call it followed. */
export type ReasoningRun = {
  text: string
  /** The call this run's thinking follows; undefined for the run at the top of a reply. */
  afterToolId?: string
  /** How long this device watched the run think, in ms. Kept on the reply's row, never synced. */
  spanMs?: number
}

/** A run being watched: its first delta and its last, so its span is the thinking and nothing else. */
type Watching = Watched & { span?: number }

export type Watched = { firstAt: number; lastAt: number }

/**
 * The watch a delta at `at` leaves: the first one opens it, and each later one moves its last, so the
 * span is the thinking and nothing after it counts. The one place both screens' watches are kept, so
 * neither can count the waiting after a stretch as more of it.
 */
export function noteWatched(watched: Watched | undefined, at: number): Watched {
  return { firstAt: watched?.firstAt ?? at, lastAt: at }
}

/**
 * How long a stretch was watched thinking: its first delta to its last, and never less than nothing.
 * Nothing after the last delta counts, so the wait for a call's result is not thinking, and a device
 * whose clock went backwards claims no time rather than a negative span.
 */
export function watchedSpan(watched: Watched | undefined): number | undefined {
  return watched ? Math.max(0, watched.lastAt - watched.firstAt) : undefined
}

/**
 * How many replies' spans are kept. A reply keeps a handful of runs, so counting replies rather than
 * entries is what a long session actually needs, and evicting a whole reply at once never leaves a
 * span closing against another run's first delta.
 */
const KEEP_SPANS = 2_000

/** The replies being watched, in the order they started, each with its runs by index. */
const watching = new Map<string, Map<number, Watching>>()

export function formatThoughtSpan(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

export function thinkingLabel({ thinking, spanMs }: { thinking: boolean; spanMs?: number }) {
  if (thinking) return "Thinking…"
  if (typeof spanMs === "number") return `Thought for ${formatThoughtSpan(spanMs)}`
  return "Thought it through"
}

/**
 * Adds a piece of thinking to a reply's runs: the piece grows the last run when it continues the
 * same stretch (`afterToolId` is the same call), and opens a new run after a tool call. A whole
 * block is a paragraph of its own; a delta joins on. `spanMs` is how long this device watched the
 * piece think, where it watched all of it, and it lands on the run the piece belongs to (ADR 0038).
 * Nothing empty ever becomes a run, and the array given is never touched, so a row already flushed
 * can't be rewritten under it.
 */
export function appendThinking(
  runs: ReasoningRun[] | undefined,
  afterToolId: string | undefined,
  text: string,
  wholeBlock: boolean,
  spanMs?: number,
): ReasoningRun[] {
  const kept = runs ?? []
  if (!text) return kept
  const last = kept.at(-1)
  if (last && last.afterToolId === afterToolId) {
    const grown = wholeBlock ? `${last.text}\n\n${text}` : last.text + text
    const next = kept.slice()
    // A stretch that continues the run adds its time to it, and a continuation nobody watched takes
    // the run's span away: a sum over a stretch this device missed would claim less than it took.
    const span = last.spanMs === undefined || spanMs === undefined ? undefined : last.spanMs + spanMs
    const { spanMs: _watched, ...rest } = last
    next[next.length - 1] = { ...rest, text: grown, ...(span !== undefined ? { spanMs: span } : {}) }
    return next
  }
  const opened: ReasoningRun = {
    text,
    ...(afterToolId === undefined ? {} : { afterToolId }),
    ...(spanMs !== undefined ? { spanMs } : {}),
  }
  return [...kept, opened]
}

/** Whether a run has no words to draw: a blank delta or a block of whitespace is not a run. */
const blank = (run: ReasoningRun) => !/\S/.test(run.text)

/**
 * The runs a stored reply carries. A row from before runs kept its thinking in one string: it folds
 * into a single run at the top, so nothing written earlier has to be migrated to be drawn. A run with
 * no words is dropped here rather than by each reader, so what counts runs and what draws them agree.
 */
export function runsOf(message: {
  reasoningRuns?: ReasoningRun[]
  reasoning?: string
}): ReasoningRun[] {
  const runs = message.reasoningRuns ?? (message.reasoning ? [{ text: message.reasoning }] : [])
  return runs.some(blank) ? runs.filter((run) => !blank(run)) : runs
}

/**
 * One row as the thread draws it: its words, the key it keeps across redraws, and the truth its
 * label reads from. A row is always a run: nothing empty is ever a run (`runsOf` drops it), so a
 * turn whose model has said nothing draws no row at all — the status line says the turn is working
 * until a word of thinking arrives (ADR 0070).
 */
export type RunPart = {
  key: string
  text: string
  /** How long this device watched the stretch think, where it watched all of it. */
  spanMs?: number
  /** The row says the turn is thinking right now, so it turns a loader beside its word. */
  thinking: boolean
  /** The call this stretch follows; absent on the run at the top of a reply, and on a merged row. */
  afterToolId?: string
}

/**
 * The rows a reply's thinking is drawn as, from the runs it already has: the last run still
 * thinking while the reply works, and the run after the model's last call marked where that call
 * left the model quiet. A turn with no word of thinking yet draws no row — not even an empty one
 * behind its last call — so the status line says that first moment, and no row of the cluster ever
 * stands below the tool row it is about (ADR 0070).
 */
export function thinkingRows(message: {
  reasoningRuns?: ReasoningRun[]
  reasoning?: string
  content: string
  status?: string
  /** The host's own word for what the turn is doing while it has one. */
  statusText?: string
  /** An approval or a question is waiting on the reader: the turn waits, it does not think. */
  waiting?: boolean
  tools?: { status?: string; contentOffset?: number; toolCallId: string }[]
}): RunPart[] {
  const runs = runsOf(message)
  const working = message.status === "streaming" && !message.content
  const parts: RunPart[] = runs.map((run, index) => ({
    ...run,
    key: `run-${index}`,
    // A span is stamped exactly when its run ends, so a run carrying one has no words still
    // arriving: the label reads what it measured, wherever the row is drawn.
    thinking: index === runs.length - 1 && working && run.spanMs === undefined,
  }))
  const last = message.tools?.at(-1)
  const running = message.tools?.some((tool) => tool.status === "running")
  const quiet =
    working || (last !== undefined && (last.contentOffset ?? 0) >= message.content.length)
  if (message.status !== "streaming" || running || !quiet || message.waiting || message.statusText)
    return parts
  const live = parts.at(-1)
  if (last && live?.afterToolId === last.toolCallId && live.spanMs === undefined)
    live.thinking = true
  return parts
}

/**
 * One thing a work row's list holds, in the order it happened: a call, or a thought that fell
 * between two. The call is an index into the tools the row was handed, so this rule reaches no tool
 * and the row draws the call it already holds.
 */
export type WorkItem = { kind: "call"; index: number } | { kind: "thought"; run: RunPart }

/**
 * The list a work row opens, read from the calls it groups and the thinking runs among them
 * (ADR 0202): the thoughts that opened the reply, a call, the thoughts that followed it, and so on
 * to the last thing it did. The one place the order of calls and thinking is decided, so no row can
 * show a thought above a call it followed, and nothing has to be threaded back through a rendered
 * list.
 *
 * A run anchored to a call this row doesn't draw follows the last call it does draw — a stream names
 * its breaks with ids of its own, and a transcript draws the host's — and a row handed no call at
 * all opens on its thinking, which is what a reply that only thought draws.
 */
export function workTimeline(
  tools: readonly { toolCallId: string }[],
  runs: readonly RunPart[],
): WorkItem[] {
  const known = new Set(tools.map((tool) => tool.toolCallId))
  const last = tools.at(-1)?.toolCallId
  const top: RunPart[] = []
  const under = new Map<string, RunPart[]>()
  for (const run of runs) {
    const anchor = run.afterToolId
    if (!anchor) top.push(run)
    else {
      const at = known.has(anchor) ? anchor : last
      if (at === undefined) top.push(run)
      else {
        const batch = under.get(at)
        if (batch) batch.push(run)
        else under.set(at, [run])
      }
    }
  }
  const items: WorkItem[] = top.map((run) => ({ kind: "thought", run }))
  tools.forEach((tool, index) => {
    items.push({ kind: "call", index })
    for (const run of under.get(tool.toolCallId) ?? []) items.push({ kind: "thought", run })
  })
  return items
}

/**
 * What a row may claim of the thinking it holds: the sum of its runs' spans, and only where every
 * one of them was watched — a sum over a stretch nobody watched would claim less time than the
 * thinking took. `undefined` leaves the row saying "Thought it through".
 */
export function thoughtSpan(runs: readonly { spanMs?: number }[]): number | undefined {
  if (!runs.length) return undefined
  return runs.every((run) => typeof run.spanMs === "number")
    ? runs.reduce((sum, run) => sum + (run.spanMs ?? 0), 0)
    : undefined
}

/**
 * The word a work row says while its thinking still arrives — the row's own, never one of the status
 * line's rotating ones (ADR 0070), and in sentence case like every other word the thread says
 * (ADR 0087). The one home for it, so the row, the tests and the browser flow that read it cannot
 * drift apart.
 */
export const THINKING_WORD = "Thinking"

/**
 * Whether a reply draws a status line at all. A reply whose error is shown, or that the host
 * stopped, draws none — its error or "Stopped" stands where the line would — so the count of
 * subagents at work goes to the thread's foot instead of a line that is not there.
 */
export const drawsFootLine = (status?: string) => status !== "error" && status !== "stopped"

/** Whether a message is the reply that draws the count on its own line, and not the thread's foot. */
export const carriesCount = (message: { role?: string; status?: string }) =>
  message.role === "assistant" && drawsFootLine(message.status)

/** What a reply's line is decided from, read off the reply's own row. */
export type ReplyFacts = {
  status?: string
  /** An approval or a question waits on the reader: the turn waits, it does not work. */
  waiting?: boolean
  /** A call of this reply runs, and its own row says so. */
  runningCall?: boolean
  /** A work row that holds only thinking already says the turn is thinking (ADR 0202). */
  thinks?: boolean
  /** What the turn is doing, as the app words it, while it is still working. */
  activity?: string
}

/**
 * A reply's own facts, as the app reads them off its row: whether a prompt holds it, whether a call
 * still runs, whether a work row that holds only thinking says the turn is thinking, and the activity
 * its words come from — which the caller words, since `format.ts` owns them and this rule reaches
 * nothing. Absent where the turn is no longer working, which no line reads.
 */
export function replyFacts(
  message: {
    status?: string
    approval?: { resolved?: unknown }
    clarify?: { resolved?: unknown }
    tools?: { status?: string; contentOffset?: number; toolCallId: string }[]
    reasoningRuns?: ReasoningRun[]
    reasoning?: string
    content: string
    statusText?: string
  },
  activity?: string,
): ReplyFacts {
  return {
    status: message.status,
    waiting:
      Boolean(message.approval && !message.approval.resolved) ||
      Boolean(message.clarify && !message.clarify.resolved),
    runningCall: Boolean(message.tools?.some((tool) => tool.status === "running")),
    thinks: !message.tools?.length && thinkingRows(message).some((run) => run.thinking),
    activity,
  }
}

/**
 * The thread's one live row, and what it says (ADR 0076): the last reply's own line, decided by the
 * rule a single reply uses (`statusLineOf`), and where the thread has no reply to speak for, the
 * count of subagents at work alone without a loader, its own row as it always was.
 *
 * A thread the device holds is never this row's subject: no row of it says the thread is still
 * being read (ADR 0084), so this one speaks only for the reply.
 */
export function threadLineOf(input: {
  /** How many subagents the session has at work. */
  running: number
  /** The last reply's facts, where the thread has a reply that draws a line at all. */
  reply?: ReplyFacts
}): FootLine | undefined {
  if (input.reply)
    return statusLineOf({ ...input.reply, count: input.running, countShown: input.running > 0 })
  return input.running > 0 ? { count: "alone", countLoader: false } : undefined
}

/** Where the count of subagents at work sits, once it is the status line's own (ADR 0070). */
export type FootCount = "suffix" | "alone" | "none"

/** The status line a reply's live cluster ends on: its words and where the count rides them. */
export type FootLine = {
  /** The line's words before the count; absent when it says nothing but the count. */
  text?: string
  /** The count at work: riding the words, alone on the line, or not drawn at all. */
  count: FootCount
  /** Whether the count turns its own loader, in the info blue, because it alone keeps the line live. */
  countLoader: boolean
}

/**
 * The status line a reply draws, or none at all — the one rule for what the foot of a reply says
 * (ADR 0070). It says nothing while a work row that holds only thinking says the turn is thinking, and
 * nothing while a call runs save the count of subagents at work; the wait words take the busy words'
 * place and keep the line live. A reply that failed or was stopped draws no line. The count is the line's
 * own: a suffix on its words while the turn works or waits, and its only words once the turn is
 * done and its subagents still run — turning its loader in the blue only then, when it alone is
 * what the line is for.
 */
export function statusLineOf(input: {
  status?: string
  /** An approval or a question waits on the reader: the line says what the reader must do. */
  waiting?: boolean
  /** A call of this reply runs, and its own row says so. */
  runningCall?: boolean
  /** A work row that holds only thinking already says the turn is thinking (ADR 0202). */
  thinks?: boolean
  /** What the turn is doing, as the app words it, while it is still working. */
  activity?: string
  /** How many subagents are at work, where this reply draws them at all. */
  count?: number
  /** Whether this reply draws the count, rather than leaving it to the thread's foot. */
  countShown?: boolean
}): FootLine | undefined {
  // A broken or stopped reply wears its error or "Stopped" where the line would stand.
  if (!drawsFootLine(input.status)) return undefined
  const working = input.status === "streaming"
  const words =
    working && (input.waiting || !(input.runningCall || input.thinks)) ? input.activity : undefined
  const shown = Boolean(input.countShown) && (input.count ?? 0) > 0
  const count: FootCount = !shown ? "none" : words ? "suffix" : "alone"
  if (!words && count === "none") return undefined
  // The line's loader turns for its words; the count's turns only when the count is all it says.
  return { ...(words ? { text: words } : {}), count, countLoader: count === "alone" && !working }
}

/** A delta or a block of this run arrived: the span starts at the first one and ends at the last. */
export function noteRunThinking(id: string, index: number, at = Date.now()) {
  let runs = watching.get(id)
  if (!runs) {
    if (watching.size >= KEEP_SPANS) {
      const oldest = watching.keys().next().value
      if (oldest !== undefined) watching.delete(oldest)
    }
    runs = new Map()
    watching.set(id, runs)
  }
  const entry = runs.get(index)
  if (!entry) return void runs.set(index, noteWatched(undefined, at))
  // A run already closed takes nothing more: the wait after its last delta is not thinking.
  if (entry.span === undefined) Object.assign(entry, noteWatched(entry, at))
}

/**
 * The run's thinking ended — a tool call started, the answer began, or the turn finished. Answers
 * the span once, and never counts the wait after the last delta as thinking.
 */
export function closeRun(id: string, index: number): number | undefined {
  const entry = watching.get(id)?.get(index)
  if (!entry || entry.span !== undefined) return undefined
  const span = watchedSpan(entry)
  if (span === undefined) return undefined
  entry.span = span
  return span
}

/** Drops what was measured for a reply whose runs are replaced wholesale and start again. */
export function forgetRuns(id: string) {
  watching.delete(id)
}

/**
 * A replay of a reply's runs as the thread draws them: the transcript's own, with the spans this
 * device measured carried onto the runs whose words sit unchanged in the same place; and, where the
 * transcript holds no runs at all — a host that keeps none of the words — the runs this device
 * watched, which are then the only record of them (ADR 0038).
 */
export function runsWithSpans(
  runs: ReasoningRun[] | undefined,
  kept: ReasoningRun[] | undefined,
): ReasoningRun[] | undefined {
  if (!runs?.length) return kept
  const carried = carrySpans(runs, kept) ?? runs
  // A stream names the call it broke a stretch on by an id of its own — a transcript draws the host's
  // — so a stretch whose anchor answers nothing is matched by the words it alone holds, which is what
  // says two runs are the same one when the call between them cannot.
  return carried.some((run) => run.spanMs === undefined) ? byWords(carried, kept) : carried
}

/** The runs with a span this device kept, for the ones whose words match and whose own span it lacks. */
function byWords(
  runs: ReasoningRun[],
  kept: ReasoningRun[] | undefined,
): ReasoningRun[] {
  if (!kept?.length) return runs
  const taken = new Set<ReasoningRun>()
  return runs.map((run) => {
    if (run.spanMs !== undefined) return run
    const match = kept.find((one) => !taken.has(one) && one.text === run.text)
    const span = match?.spanMs
    if (match) taken.add(match)
    return span === undefined ? run : { ...run, spanMs: span }
  })
}

/**
 * The runs this device kept, with the anchor of a call the reply doesn't draw dropped: a live stretch
 * is anchored to the call the stream broke it on, and a stream's call ids are its own — a transcript
 * draws the host's — so an anchor no call of this reply answers leaves the stretch to be placed where
 * an unbroken one goes, rather than after a call it never followed (ADR 0038).
 */
export function anchoredKept(
  kept: ReasoningRun[] | undefined,
  calls: ReadonlySet<string>,
): ReasoningRun[] | undefined {
  if (!kept) return undefined
  return kept.map((run) =>
    run.afterToolId && !calls.has(run.afterToolId)
      ? { text: run.text, ...(run.spanMs !== undefined ? { spanMs: run.spanMs } : {}) }
      : run,
  )
}

/**
 * A transcript's runs, each keeping the span this device measured for the same run — the same words
 * after the same call. The transcript has no timings, so a run whose text moved keeps none rather
 * than wearing a number measured for another stretch. Two runs with no call between them are told
 * apart by their place among the unanchored ones, since nothing else tells them apart.
 */
export function carrySpans(
  runs: ReasoningRun[] | undefined,
  local: ReasoningRun[] | undefined,
): ReasoningRun[] | undefined {
  if (!runs) return undefined
  if (!local?.length) return runs
  const top = local.filter((run) => !run.afterToolId)
  let among = 0
  return runs.map((run) => {
    const kept = run.afterToolId
      ? local.find((one) => one.afterToolId === run.afterToolId && one.text === run.text)
      : top[among++]
    if (!kept || kept.text !== run.text || typeof kept.spanMs !== "number") return run
    return { ...run, spanMs: kept.spanMs }
  })
}
