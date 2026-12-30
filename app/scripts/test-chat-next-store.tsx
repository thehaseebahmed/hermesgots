/**
 * What chat-next keeps on the device (ADR 0110): the rows a read gave and the turn being streamed,
 * written only where they moved, while what the page is doing starts over each time the thread is
 * opened again.
 */
import assert from "node:assert/strict"
import test from "node:test"

import type { RunEvent } from "@/chat-next/api"
import type { Row } from "@/chat-next/fold"
import { readRows, storeFor } from "@/chat-next/store"
import { threadTurns } from "@/chat-next/state"
import { db, deleteConversation, type SessionDb } from "@/lib/db"
import { FLUSH_INTERVAL_MS } from "@/lib/freshness"
import { deviceDatabase } from "./chat-next-devices.tsx"

const user = (id: number, content: string): Row => ({ id, role: "user", content })
const reply = (id: number, content: string): Row => ({
  id,
  role: "assistant",
  content,
  finish_reason: "stop",
})
const run = (event: Omit<RunEvent, "seq">, seq = 1): RunEvent => ({ seq, ...event }) as RunEvent

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Counts every row the database is asked to write, so a read that moved nothing can be told apart. */
function countWrites(database: SessionDb) {
  const writes = { rows: 0, states: 0 }
  database.sessionRows.hook("creating", () => void writes.rows++)
  database.sessionRows.hook("updating", () => void writes.rows++)
  database.sessionRows.hook("deleting", () => void writes.rows++)
  database.sessionStates.hook("creating", () => void writes.states++)
  database.sessionStates.hook("updating", () => void writes.states++)
  return writes
}

/** A store kept open, the way a page showing the thread keeps it. */
function opened(database: SessionDb, session: string) {
  const store = storeFor(database, session)
  const leave = store.subscribe(() => {})
  return { store, leave }
}

test("a read keeps its rows in the host's order, and a read that moved nothing writes nothing", async () => {
  const database = deviceDatabase()
  const writes = countWrites(database)
  const { store, leave } = opened(database, "s-order")
  // A compaction's re-emitted rows carry newer ids above older ones: the order is the read's.
  const rows = [user(9, "carried"), reply(10, "Kept."), user(3, "older id, later place")]
  await store.apply({ type: "transcript", rows })
  assert.deepEqual(
    (await readRows(database, "s-order", "live")).map((row) => row.id),
    [9, 10, 3],
  )
  const after = { ...writes }
  await store.apply({ type: "transcript", rows: rows.map((row) => ({ ...row })) })
  assert.deepEqual(writes, after, "the same rows again write nothing")
  await store.apply({ type: "transcript", rows: [...rows, reply(11, "More.")] })
  assert.equal(writes.rows, after.rows + 1, "one new row is one write")
  leave()
})

test("a row the host no longer gives is dropped, and one that changed is written again", async () => {
  const database = deviceDatabase()
  const { store, leave } = opened(database, "s-gone")
  await store.apply({ type: "transcript", rows: [user(1, "one"), reply(2, "First.")] })
  await store.apply({ type: "transcript", rows: [user(1, "one"), reply(2, "First, edited.")] })
  assert.deepEqual(
    (await readRows(database, "s-gone", "live")).map((row) => row.content),
    ["one", "First, edited."],
  )
  await store.apply({ type: "transcript", rows: [reply(2, "First, edited.")] })
  assert.deepEqual(
    (await readRows(database, "s-gone", "live")).map((row) => row.id),
    [2],
  )
  leave()
})

test("streamed words reach the device at the flush's pace, a tool call at once", async () => {
  const database = deviceDatabase()
  const { store, leave } = opened(database, "s-stream")
  await store.apply({ type: "transcript", rows: [] })
  await store.apply({ type: "sent", user: "go" })
  const held = () => database.sessionStates.get("s-stream")
  assert.equal((await held())?.live?.turn.user, "go", "the turn sent is kept at once")

  await store.apply({ type: "run", event: run({ event: "message.delta", delta: "Hal" }) })
  assert.deepEqual((await held())?.live?.turn.parts, [], "a word waits for the flush")
  await sleep(FLUSH_INTERVAL_MS * 2)
  assert.deepEqual((await held())?.live?.turn.parts, [{ kind: "text", text: "Hal" }])

  await store.apply({
    type: "run",
    event: run({ event: "tool.started", tool: "terminal", tool_call_id: "c1" }, 2),
  })
  const parts = (await held())?.live?.turn.parts ?? []
  assert.equal(parts.at(-1)?.kind, "tools", "a call is kept as it starts")
  leave()
})

test("a thread opened again starts from the device's copy, running and waiting on nothing", async () => {
  const database = deviceDatabase()
  const first = opened(database, "s-again")
  await first.store.apply({ type: "transcript", rows: [user(1, "go")] })
  await first.store.apply({ type: "attach", run: "run_1" })
  await first.store.apply({
    type: "run",
    event: run({
      event: "approval.request",
      run_id: "r1",
      prompt_id: "p1",
      command: "rm -rf build",
      choices: ["once", "deny"],
    }),
  })
  await first.store.apply({ type: "run", event: run({ event: "message.delta", delta: "Hm" }, 2) })
  assert.equal(first.store.doing().running, true)
  assert.equal(first.store.doing().waiting?.kind, "approval")
  // The page closes mid-run: nothing ends the stream for it.
  first.leave()
  await sleep(FLUSH_INTERVAL_MS * 2)

  const again = opened(database, "s-again")
  assert.notEqual(again.store, first.store, "nobody held the thread, so it is read from the device")
  // Any event waits for the store to read what the device holds.
  await again.store.apply({ type: "answered" })
  assert.equal(again.store.doing().running, false, "a run left behind holds no read back")
  assert.equal(
    again.store.doing().waiting,
    undefined,
    "nor answers a prompt the host may have settled",
  )
  assert.deepEqual(
    again.store.get().live?.turn.parts,
    [{ kind: "text", text: "Hm" }],
    "what was streamed is still drawn until the host's transcript replaces it",
  )
  again.leave()
})

test("a thread opened again does not replay the copy a closed page was typing over", async () => {
  const database = deviceDatabase()
  const first = opened(database, "s-replay")
  await first.store.apply({ type: "transcript", rows: [user(1, "go"), reply(2, "Half")] })
  await first.store.apply({ type: "attach", run: "run_1" })
  assert.ok(first.store.get().live?.replay, "a run joined from its start replays over the copy")
  first.leave()
  await sleep(FLUSH_INTERVAL_MS * 2)

  const again = opened(database, "s-replay")
  await again.store.apply({ type: "answered" })
  assert.equal(again.store.get().live?.replay, undefined, "the replay belonged to the closed page")
  again.leave()
})

test("an answer given here is on the device, so a thread reopened mid-call still reads it", async () => {
  const database = deviceDatabase()
  const first = opened(database, "s-answer")
  await first.store.apply({ type: "sent", user: "go" })
  await first.store.apply({ type: "attach", run: "run_1" })
  const played = (store = first.store) => async (event: RunEvent) =>
    store.apply({ type: "run", event })
  const play = played()
  await play(run({ event: "tool.started", tool: "clarify", tool_call_id: "c1" }))
  await play(
    run(
      {
        event: "clarify.request",
        run_id: "run_1",
        prompt_id: "p1",
        execution_generation: 1,
        question: "Tea?",
        choices: ["yes", "no"],
      },
      2,
    ),
  )
  await play(run({ event: "tool.completed", tool: "clarify", tool_call_id: "c1", preview: "" }, 3))
  await first.store.apply({
    type: "answered",
    answer: { question: "Tea?", choicesOffered: ["yes", "no"], value: "yes" },
  })
  // The page closes with the call still running: the host has written no result row for it.
  first.leave()
  await sleep(FLUSH_INTERVAL_MS * 2)

  const again = opened(database, "s-answer")
  assert.notEqual(again.store, first.store, "nobody held the thread, so it is read from the device")
  const replay = played(again.store)
  await again.store.apply({ type: "attach", run: "run_1" })
  await replay(run({ event: "tool.started", tool: "clarify", tool_call_id: "c1" }))
  await replay(run({ event: "tool.completed", tool: "clarify", tool_call_id: "c1", preview: "" }, 2))
  const answers = threadTurns(again.store.get())
    .flatMap((turn) => turn.parts)
    .flatMap((part) => (part.kind === "tools" ? part.calls : []))
    .flatMap((call) => (call.result ? (JSON.parse(call.result).responses ?? []) : []))
  assert.deepEqual(
    answers.map((one: { user_response: string }) => one.user_response),
    ["yes"],
    "the answer the page gave is drawn on the call its replay rebuilt",
  )
  again.leave()
})

test("a form a call's card took is kept on the device, so a chat opened again owes no answers", async () => {
  const database = deviceDatabase()
  const first = opened(database, "s-form")
  await first.store.apply({ type: "sent", user: "go" })
  await first.store.apply({ type: "attach", run: "run_1" })
  // The card is drawn on a prompt, so that is the state the form is taken in: its run is the form's.
  await first.store.apply({
    type: "waiting",
    waiting: {
      kind: "question",
      run: "run_1",
      promptId: "p1",
      generation: 1,
      question: "Tea?",
      choices: ["yes", "no"],
      multiSelect: false,
    },
  })
  const taken = {
    form: {
      q0: { choices: ["yes"], other: "", usingOther: false },
      q1: { choices: ["no"], other: "", usingOther: false },
    },
    answeredPrompt: "q0",
  }
  const held = { run: "run_1", key: "call:Tea?", taken }
  await first.store.apply({ type: "clarify-form", key: "call:Tea?", taken })
  assert.deepEqual(first.store.doing().clarifyForm, held, "the thread holds the form it was given")
  // The phone steps out mid-call: the page goes while the run, and its call, are still going.
  first.leave()
  await sleep(FLUSH_INTERVAL_MS * 2)

  const again = opened(database, "s-form")
  await again.store.apply({ type: "attach", run: "run_1" })
  assert.deepEqual(
    again.store.doing().clarifyForm,
    { run: "run_1", key: "call:Tea?", taken: { form: taken.form } },
    "the form the reader gave ahead is read back from the device, under the run that asked it — and with no marker, since no answer was confirmed before the page went",
  )
  again.leave()

  // A marker the host did confirm is handed back on the take, which is what lets a chat opened again
  // skip the question it already answered rather than sending it twice.
  await database.sessionStates.update("s-form", {
    clarifyForm: {
      run: "run_1",
      key: "call:Tea?",
      taken: { form: taken.form },
      delivered: "q0",
    },
  })
  const resumed = opened(database, "s-form")
  await resumed.store.apply({ type: "attach", run: "run_1" })
  assert.equal(
    resumed.store.doing().clarifyForm?.taken.answeredPrompt,
    "q0",
    "the confirmed marker comes back on the form a reopened chat draws",
  )
  resumed.leave()
})

test("deleting a chat deletes what chat-next kept of its session", async () => {
  const session = "gots-delete-me"
  await db.conversations.put({
    id: "c-delete",
    profileId: "p",
    title: "Delete me",
    createdAt: 1,
    updatedAt: 1,
    changedAt: 1,
    hermesSessionId: session,
  } as never)
  const { store, leave } = opened(db, session)
  await store.apply({ type: "transcript", rows: [user(1, "go"), reply(2, "Gone soon.")] })
  await store.apply({ type: "earlier", rows: [user(1, "go")] })
  await store.apply({ type: "agents", agents: [] })
  leave()
  await sleep(10)
  await deleteConversation("c-delete")
  assert.equal(
    await db.sessionRows.where("[session+set+id]").between([session], [session, []]).count(),
    0,
    "both reads of its rows",
  )
  assert.equal(await db.sessionStates.get(session), undefined, "and its state")
})

test("a flush costs the device no read of the session, however long the thread", async () => {
  const database = deviceDatabase()
  const { store, leave } = opened(database, "s-reads")
  const rows = Array.from({ length: 200 }, (_, at) => user(at + 1, `message ${at}`))
  await store.apply({ type: "transcript", rows })
  // Watched from here on: the diff is against what the store wrote, so nothing is read back.
  let reads = 0
  const where = database.sessionRows.where.bind(database.sessionRows)
  database.sessionRows.where = ((...args: Parameters<typeof where>) => {
    reads++
    return where(...args)
  }) as typeof where
  await store.apply({ type: "transcript", rows: [...rows, reply(201, "One more.")] })
  await store.apply({ type: "transcript", rows: [...rows, reply(201, "One more, changed.")] })
  assert.equal(reads, 0)
  assert.equal(
    (await readRows(database, "s-reads", "live")).at(-1)?.content,
    "One more, changed.",
    "and the device still holds the newest",
  )
  leave()
})
