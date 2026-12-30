import Dexie from "dexie"
import type { LiveTurn, SessionDb, SessionRow, SessionState } from "@/lib/db"
import { equal } from "@/lib/equal"
import { FLUSH_INTERVAL_MS } from "@/lib/freshness"
import { rowText } from "@/lib/row-text"

import type { Row, Turn } from "./fold"
import { sendOf } from "./sends"
import { initial, reduce, type ThreadEvent, type ThreadState } from "./state"

/**
 * The one writer of a session's thread (ADR 0110). It holds the thread in memory, applies events in
 * the order they came, and writes to the device what the chat says: the rows, the archive, the
 * subagents, the streamed turn, and the form a call's card took. What the page is doing — loading,
 * running, waiting, failing — is kept here only, and starts over each time the store is made.
 */
export interface ThreadStore {
  get: () => ThreadState
  /** Settles once the device's copy of the thread is in memory: what `get` says before is nothing held. */
  loaded: () => Promise<void>
  /**
   * The turn the device held when the chat was opened — a turn this device sent whose send was still
   * on its way when the reader left. Its `sendId` is the message's, and it is the one thing that says
   * the message existed: a read of the host's rows takes the drawn turn with it, and this is what the
   * page keeps when the host turns out to have no run for it (`unsent`).
   *
   * It answers once. The page asks the host whether it has a run for the session more than once — on
   * the open, and again whenever the session moves — and an earlier answer must not be re-decided
   * against a turn the reader has sent since.
   */
  takeResumed: () => Turn | undefined
  /**
   * The rows the device held as the chat was opened: how many, and the last one's id. A read of the
   * host's rows that leaves these where they were has written nothing since — which is how a turn the
   * host never took is told from one it did, without guessing from its words.
   */
  openedRows: () => { count: number; last?: number }
  /** What the page is doing, as an object that changes only when one of its fields does. */
  doing: () => Doing
  subscribe: (listener: () => void) => () => void
  /**
   * `keep`, where given, is the caller's answer to "is this still wanted": it is read inside the
   * queue, where the event is applied, so a run that ended while the event waited writes nothing.
   */
  apply: (event: ThreadEvent, keep?: () => boolean) => Promise<void>
}

/**
 * What the page draws from, as one object that changes only when one of its fields does. It is the
 * page's reactivity selector, not the set the device keeps: `clarifyForm` is restored from the record
 * on open, and the rest start over with the store.
 */
export type Doing = Pick<
  ThreadState,
  "status" | "running" | "waiting" | "between" | "questionSet" | "clarifyForm" | "error"
>

const sameDoing = (a: Doing, b: ThreadState) =>
  a.status === b.status &&
  a.running === b.running &&
  a.waiting === b.waiting &&
  a.between === b.between &&
  a.questionSet === b.questionSet &&
  a.clarifyForm === b.clarifyForm &&
  a.error === b.error

const doingOf = ({
  status,
  running,
  waiting,
  between,
  questionSet,
  clarifyForm,
  error,
}: ThreadState): Doing => ({
  status,
  running,
  waiting,
  between,
  questionSet,
  clarifyForm,
  error,
})

/**
 * A live turn read back from the device: the same turn, with the watch of the stretch it was thinking
 * left behind. Nothing after the page closed was watched, so that stretch is not measured across the
 * gap — it keeps its words, and reads as a stretch this device did not watch all of (ADR 0038).
 */
function resumedTurn(live: LiveTurn): LiveTurn {
  // A replay copy belongs to the page that attached it: one held from before a reload is not typed again.
  const { replay: _replay, ...kept } = live
  if (!live.turn.thoughtAt) return kept
  const { thoughtAt: _cut, ...turn } = live.turn
  return { ...kept, turn }
}

/** The position the first of a session's rows is held at; older rows added above count down from it. */
async function firstPos(database: SessionDb, session: string, set: SessionRow["set"]) {
  const first = await database.sessionRows
    .where("[session+set+pos]")
    .between([session, set, Dexie.minKey], [session, set, Dexie.maxKey])
    .first()
  return first?.pos ?? 0
}

/** A session's rows as one read gave them, in that read's order. */
export async function readRows(database: SessionDb, session: string, set: SessionRow["set"]) {
  const held = await database.sessionRows
    .where("[session+set+pos]")
    .between([session, set, Dexie.minKey], [session, set, Dexie.maxKey])
    .toArray()
  return held.map((one) => one.row)
}

/**
 * Only what a turn is folded from, so a field the fold never reads is not kept or compared. A row's
 * words are kept as the text the app draws: the parts the host stores for a photo would otherwise sit
 * in this device's copy as the bytes of the photo, which nothing here draws.
 */
const kept = (row: Row): Row => ({
  id: row.id,
  role: row.role,
  content: rowText(row.content),
  tool_call_id: row.tool_call_id,
  finish_reason: row.finish_reason,
  display_kind: row.display_kind,
  tool_calls: row.tool_calls,
  timestamp: row.timestamp,
  reasoning: row.reasoning,
  reasoning_content: row.reasoning_content,
})

const sameRow = (a: Row, b: Row) =>
  a.role === b.role &&
  rowText(a.content) === rowText(b.content) &&
  a.tool_call_id === b.tool_call_id &&
  a.finish_reason === b.finish_reason &&
  a.display_kind === b.display_kind &&
  a.timestamp === b.timestamp &&
  a.reasoning === b.reasoning &&
  a.reasoning_content === b.reasoning_content &&
  JSON.stringify(a.tool_calls) === JSON.stringify(b.tool_calls)

/**
 * Writes what a read changed since the rows last written (`was`): the rows that are new, moved or
 * changed, and drops the ones gone. The diff is against what this store wrote or loaded, so a flush
 * costs no read of the session, and a read that says nothing new touches the device not at all.
 *
 * A row's position is its place counted from `base`, the position of the first row written. Rows read
 * above the ones written (an older page) are given the positions before it, so the rows below keep
 * theirs and a page costs the device its own rows only. Returns the base the rows are now held from.
 */
async function saveRows(
  database: SessionDb,
  session: string,
  set: SessionRow["set"],
  rows: Row[],
  was: Row[] = [],
  wasBase = 0,
): Promise<number> {
  const above = was.length ? rows.findIndex((row) => row.id === was[0].id) : -1
  const base = above > 0 ? wasBase - above : wasBase
  const before = new Map(was.map((row, at) => [row.id, { row, pos: wasBase + at }]))
  const changed = rows.flatMap((row, at): SessionRow[] => {
    const held = before.get(row.id)
    return held && held.pos === base + at && sameRow(held.row, row)
      ? []
      : [{ session, set, id: row.id, pos: base + at, row: kept(row) }]
  })
  const ids = new Set(rows.map((row) => row.id))
  const gone = was.filter((row) => !ids.has(row.id)).map((row) => [session, set, row.id])
  if (!changed.length && !gone.length) return base
  await database.transaction("rw", database.sessionRows, async () => {
    if (gone.length) await database.sessionRows.bulkDelete(gone as [string, string, number][])
    if (changed.length) await database.sessionRows.bulkPut(changed)
  })
  return base
}

const recordOf = (session: string, state: ThreadState): SessionState => ({
  session,
  agents: state.agents,
  partial: state.partial ? true : undefined,
  archived: state.archived ? true : undefined,
  live: state.live,
  queue: state.queue,
  stats: state.stats,
  thinking: state.thinking,
  failures: state.failures,
  unsent: state.unsent,
  steering: state.steering,
  started: state.started,
  answers: state.answers,
  // The form, without the prompt it last answered: the marker is the live page's guard, and a page
  // opened again has no way to know whether the host took an answer that was in flight (`TakenForm`).
  clarifyForm: state.clarifyForm && {
    ...state.clarifyForm,
    taken: {
      form: state.clarifyForm.taken.form,
      // Whether the plugin holds the answers is a fact about the host, which a page opened again
      // asks it rather than guessing (`readHeldAnswers`).
      ...(state.clarifyForm.taken.handed ? { handed: true as const } : {}),
    },
  },
})

const sameRecord = (a: SessionState | undefined, b: SessionState) =>
  a !== undefined &&
  a.agents === b.agents &&
  Boolean(a.partial) === Boolean(b.partial) &&
  Boolean(a.archived) === Boolean(b.archived) &&
  a.live === b.live &&
  a.queue === b.queue &&
  a.stats === b.stats &&
  a.thinking === b.thinking &&
  a.failures === b.failures &&
  a.unsent === b.unsent &&
  a.steering === b.steering &&
  a.started === b.started &&
  a.answers === b.answers &&
  equal(a.clarifyForm, b.clarifyForm)

function createStore(database: SessionDb, session: string, drop: () => void): ThreadStore {
  let state = initial
  let doing = doingOf(initial)
  // What the device holds, as last read or written; a flush writes only what moved since.
  let written = {
    rows: initial.rows,
    archived: initial.archived,
    record: undefined as SessionState | undefined,
    bases: { live: 0, archive: 0 },
  }
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | undefined
  /** The turn the record held as this store was made: a send this device made and has not heard back from. */
  let resumed: Turn | undefined
  /** The rows the device held as this store was made. */
  let opened: { count: number; last?: number } = { count: 0 }

  const loaded = (async () => {
    const positions = Promise.all([
      firstPos(database, session, "live"),
      firstPos(database, session, "archive"),
    ])
    const record = await database.sessionStates.get(session)
    const rows = await readRows(database, session, "live")
    const archived = record?.archived ? await readRows(database, session, "archive") : undefined
    const held = record?.live && resumedTurn(record.live)
    resumed = held?.turn
    opened = { count: rows.length, ...(rows.at(-1) ? { last: rows.at(-1)!.id } : {}) }
    state = {
      ...initial,
      rows,
      archived,
      partial: record?.partial,
      agents: record?.agents,
      live: held,
      // A turn this device is still sending, from a page the reader left, is a turn under way: the
      // host has yet to write a row of it, so a read of its rows must not take it for one that ended.
      running: Boolean(held?.turn.sendId !== undefined && sendOf(session)),
      queue: record?.queue,
      stats: record?.stats,
      thinking: record?.thinking,
      failures: record?.failures,
      unsent: record?.unsent,
      steering: record?.steering,
      started: record?.started,
      answers: record?.answers,
      // A form read back is handed the marker the host's own answer confirmed, and never the send in
      // flight it may have been carrying (`HeldForm.delivered`).
      clarifyForm: record?.clarifyForm && {
        ...record.clarifyForm,
        taken: {
          form: record.clarifyForm.taken.form,
          ...(record.clarifyForm.taken.handed ? { handed: true as const } : {}),
          ...(record.clarifyForm.delivered ? { answeredPrompt: record.clarifyForm.delivered } : {}),
        },
      },
    }
    written = {
      rows,
      archived,
      record,
      bases: {
        live: (await positions)[0],
        archive: (await positions)[1],
      },
    }
  })()

  let queue: Promise<void> = loaded.catch(() => undefined)
  const enqueue = (work: () => Promise<void>) => {
    const next = queue.then(work)
    // A write that fails leaves the device's copy behind; the next read writes it again.
    queue = next.catch(() => undefined)
    return next
  }

  async function flush() {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    const record = recordOf(session, state)
    const { rows, archived } = state
    if (
      rows === written.rows &&
      archived === written.archived &&
      sameRecord(written.record, record)
    )
      return
    // One transaction, so a turn's end never shows its rows beside the streamed copy they replace.
    const bases = { ...written.bases }
    await database.transaction("rw", database.sessionRows, database.sessionStates, async () => {
      if (rows !== written.rows)
        bases.live = await saveRows(database, session, "live", rows, written.rows, bases.live)
      if (archived && archived !== written.archived)
        bases.archive = await saveRows(
          database,
          session,
          "archive",
          archived,
          written.archived,
          bases.archive,
        )
      if (!sameRecord(written.record, record)) await database.sessionStates.put(record)
    })
    written = { rows, archived, record, bases }
  }

  return {
    get: () => state,
    loaded: () => loaded,
    openedRows: () => opened,
    takeResumed: () => {
      const turn = resumed
      resumed = undefined
      return turn
    },
    doing: () => doing,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        // Once nobody shows the thread, what is held in memory goes, written first; the next page
        // to open it starts from the device's copy, as a reload does.
        if (!listeners.size)
          void enqueue(async () => {
            if (listeners.size) return
            await flush()
            drop()
          })
      }
    },
    apply: (event, keep) =>
      enqueue(async () => {
        if (keep && !keep()) return
        const next = reduce(state, event)
        if (next === state) return
        state = next
        if (!sameDoing(doing, next)) {
          doing = doingOf(next)
          for (const listener of listeners) listener()
        }
        // Streamed words and thinking come many to a second; everything else is written as it happens.
        const streamed =
          event.type === "run" &&
          (event.event.event === "message.delta" || event.event.event === "reasoning.available")
        if (!streamed) await flush()
        else if (timer === undefined)
          timer = setTimeout(() => void enqueue(flush), FLUSH_INTERVAL_MS)
      }),
  }
}

const stores = new WeakMap<SessionDb, Map<string, ThreadStore>>()

/** The store of one session on one device's database, shared by every page that shows it. */
export function storeFor(database: SessionDb, session: string): ThreadStore {
  let bySession = stores.get(database)
  if (!bySession) stores.set(database, (bySession = new Map()))
  const held = bySession.get(session)
  if (held) return held
  const store = createStore(database, session, () => {
    if (bySession.get(session) === store) bySession.delete(session)
  })
  bySession.set(session, store)
  return store
}
