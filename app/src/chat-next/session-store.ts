/**
 * The chat's own device copy (ADR 0292): one session's transcript rows and the sidecars its thread
 * carries, written in one transaction so a turn's end never shows its rows beside the streamed copy
 * they replace.
 */
import Dexie from "dexie"

import type { LiveTurn, Unsent } from "@/lib/chat-records"
import { db, mainlessKey, type SessionRow, type SessionState } from "@/lib/db"
import { equal } from "@/lib/equal"
import { FLUSH_INTERVAL_MS } from "@/lib/freshness"
import { rowText } from "@/lib/row-text"
import { failureDetailsOf, failureMapsOf } from "@/lib/turn-failure"

import type { Row } from "./fold"
import { initial, type ThreadState } from "./state"

/** The position the first of a session's rows is held at; older rows added above count down from it. */
async function firstPos(session: string, set: SessionRow["set"]) {
  const first = await db.sessionRows
    .where("[session+set+pos]")
    .between([session, set, Dexie.minKey], [session, set, Dexie.maxKey])
    .first()
  return first?.pos ?? 0
}

/** A session's rows as one read gave them, in that read's order. */
export async function readRows(session: string, set: SessionRow["set"]) {
  const held = await db.sessionRows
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
 * changed, and drops the ones gone. The diff is against what this copy last wrote or loaded, so a
 * flush costs no read of the session, and a read that says nothing new touches the device not at all.
 *
 * A row's position is its place counted from `base`, the position of the first row written. Rows read
 * above the ones written (an older page) are given the positions before it, so the rows below keep
 * theirs and a page costs the device its own rows only. Returns the base the rows are now held from.
 */
async function saveRows(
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
  if (gone.length) await db.sessionRows.bulkDelete(gone as [string, string, number][])
  if (changed.length) await db.sessionRows.bulkPut(changed)
  return base
}

/**
 * A live turn read back from the device: the same turn, with the watch of the stretch it was thinking
 * left behind. Nothing after the page closed was watched, so that stretch is not measured across the
 * gap — it keeps its words, and reads as a stretch this device did not watch all of (ADR 0038).
 */
function resumedTurn(live: LiveTurn): LiveTurn {
  const { replay: _replay, ...held } = live
  if (!live.turn.thoughtAt) return held
  const { thoughtAt: _cut, ...turn } = live.turn
  return { ...held, turn }
}

const recordOf = (session: string, state: ThreadState): SessionState => {
  const failures = failureMapsOf(state.failures)
  return {
    session,
    agents: state.agents,
    partial: state.partial ? true : undefined,
    archived: state.archived ? true : undefined,
    standIn: state.standIn ? true : undefined,
    live: state.live,
    queue: state.queue,
    stats: state.stats,
    thinking: state.thinking,
    ...failures,
    unsent: state.unsent,
    steering: state.steering,
    started: state.started,
    answers: state.answers,
    clarifyForm: state.clarifyForm && {
      ...state.clarifyForm,
      taken: {
        form: state.clarifyForm.taken.form,
        ...(state.clarifyForm.taken.handed ? { handed: true as const } : {}),
      },
    },
  }
}

const sameRecord = (a: SessionState | undefined, b: SessionState) =>
  a !== undefined &&
  a.agents === b.agents &&
  Boolean(a.partial) === Boolean(b.partial) &&
  Boolean(a.archived) === Boolean(b.archived) &&
  Boolean(a.standIn) === Boolean(b.standIn) &&
  a.live === b.live &&
  a.queue === b.queue &&
  a.stats === b.stats &&
  a.thinking === b.thinking &&
  equal(a.failures, b.failures) &&
  equal(a.failureDetails, b.failureDetails) &&
  a.unsent === b.unsent &&
  a.steering === b.steering &&
  a.started === b.started &&
  a.answers === b.answers &&
  equal(a.clarifyForm, b.clarifyForm)

/** What the chat says, as the device holds it: the rows and the sidecars a page opened again draws. */
export async function loadSession(session: string): Promise<{
  state: ThreadState
  hasCopy: boolean
  record?: SessionState
}> {
  const [record, rows] = await Promise.all([
    db.sessionStates.get(session),
    readRows(session, "live"),
  ])
  const archived = record?.archived ? await readRows(session, "archive") : undefined
  const held = record?.live && resumedTurn(record.live)
  const state: ThreadState = {
    ...initial,
    status: "ready",
    rows,
    archived,
    standIn: record?.standIn,
    partial: record?.partial,
    agents: record?.agents,
    live: held,
    running: false,
    queue: record?.queue,
    stats: record?.stats,
    thinking: record?.thinking,
    failures: failureDetailsOf(record?.failures, record?.failureDetails),
    unsent: record?.unsent,
    steering: record?.steering,
    started: record?.started,
    answers: record?.answers,
    clarifyForm: record?.clarifyForm && {
      ...record.clarifyForm,
      taken: {
        form: record.clarifyForm.taken.form,
        ...(record.clarifyForm.taken.handed ? { handed: true as const } : {}),
        ...(record.clarifyForm.delivered ? { answeredPrompt: record.clarifyForm.delivered } : {}),
      },
    },
  }
  return {
    state,
    record,
    hasCopy: record !== undefined || rows.length > 0 || Boolean(archived?.length),
  }
}

/** The messages a bot with no Main yet couldn't be sent, kept until its Main comes. */
export async function readMainless(profileId: string): Promise<Unsent[]> {
  return (await db.sessionStates.get(mainlessKey(profileId)))?.unsent ?? []
}

export async function keepMainless(profileId: string, change: (rows: Unsent[]) => Unsent[]) {
  const session = mainlessKey(profileId)
  await db.transaction("rw", db.sessionStates, async () => {
    const unsent = change(await readMainless(profileId))
    if (unsent.length) await db.sessionStates.put({ session, unsent })
    else await db.sessionStates.delete(session)
  })
}

/** Moves those messages into the Main's own copy, now that it is here. */
export async function landMainless(profileId: string, session: string) {
  await db.transaction("rw", db.sessionStates, async () => {
    const waited = await readMainless(profileId)
    if (!waited.length) return
    const held = await db.sessionStates.get(session)
    await db.sessionStates.put({
      ...held,
      session,
      // What the host had to do first is done: it has made a Main.
      unsent: [...(held?.unsent ?? []), ...waited.map(({ todo: _done, ...row }) => row)],
    })
    await db.sessionStates.delete(mainlessKey(profileId))
  })
}

/**
 * One session's copy on this device: loaded once, then kept up to date with what the page says. A
 * write only touches what changed since the last one, and streamed words are written at most once
 * every `FLUSH_INTERVAL_MS`, while a tool call, a status change or the turn's end lands at once.
 */
export class SessionCopy {
  private written = {
    rows: [] as Row[],
    archived: undefined as Row[] | undefined,
    record: undefined as SessionState | undefined,
    bases: { live: 0, archive: 0 },
  }
  private loaded = false
  private active = false
  private next?: ThreadState
  private timer?: ReturnType<typeof setTimeout>
  private queue: Promise<void> = Promise.resolve()
  private readonly session: string

  constructor(session: string) {
    this.session = session
  }

  /** Reads this session's kept copy, and positions the next write against it. */
  async load(): Promise<{ state: ThreadState; hasCopy: boolean }> {
    // One transaction: the chat waits on this to draw, and each read alone waits its own turn.
    const [held, ...positions] = await db.transaction("r", db.sessionStates, db.sessionRows, () =>
      Promise.all([
        loadSession(this.session),
        firstPos(this.session, "live"),
        firstPos(this.session, "archive"),
      ]),
    )
    this.written = {
      rows: held.state.rows,
      archived: held.state.archived,
      record: held.record,
      bases: { live: positions[0], archive: positions[1] },
    }
    this.loaded = true
    this.active = held.hasCopy
    return held
  }

  /**
   * Marks this session visited: the host answered, or this device already held its copy. Until then a
   * chat whose first read failed writes nothing, so it still says it has no copy the next time.
   */
  confirm() {
    if (this.active) return
    this.active = true
    if (this.next) {
      this.queue = this.queue.then(() => this.flush()).catch(() => undefined)
    }
  }

  /**
   * Keeps what this page says now. `throttle` is for streamed words and thinking, which come many to
   * a second; everything else is written straight away.
   */
  keep(state: ThreadState, throttle = false) {
    if (!this.loaded) return
    this.next = state
    if (!this.active) return
    if (throttle) {
      if (this.timer !== undefined) return
      this.timer = setTimeout(() => {
        this.timer = undefined
        this.queue = this.queue.then(() => this.flush()).catch(() => undefined)
      }, FLUSH_INTERVAL_MS)
      return
    }
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    this.queue = this.queue.then(() => this.flush()).catch(() => undefined)
  }

  /** Lets the page that leaves write its last words before it goes. */
  end() {
    if (!this.loaded) return
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
      this.queue = this.queue.then(() => this.flush()).catch(() => undefined)
    }
  }

  /** Settles once every write asked for has landed, for a test or a page that waits on it. */
  async settled(): Promise<void> {
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
      this.queue = this.queue.then(() => this.flush()).catch(() => undefined)
    }
    await this.queue
  }

  private async flush() {
    const state = this.next
    if (!state) return
    const record = recordOf(this.session, state)
    const { rows, archived } = state
    if (
      rows === this.written.rows &&
      archived === this.written.archived &&
      sameRecord(this.written.record, record)
    )
      return
    const bases = { ...this.written.bases }
    await db.transaction("rw", db.sessionRows, db.sessionStates, async () => {
      if (rows !== this.written.rows)
        bases.live = await saveRows(this.session, "live", rows, this.written.rows, bases.live)
      if (archived && archived !== this.written.archived)
        bases.archive = await saveRows(
          this.session,
          "archive",
          archived,
          this.written.archived ?? [],
          bases.archive,
        )
      if (!sameRecord(this.written.record, record)) await db.sessionStates.put(record)
    })
    this.written = { rows, archived, record, bases }
  }
}
