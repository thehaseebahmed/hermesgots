/**
 * A call's next question is raised on the run's status alone: the chat that answered the first
 * question must read it without being left and opened again.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { ChatDriver } from "@/chat-next/driver"
import { db } from "@/lib/db"
import { holdMain } from "./hold-main"

const HOST = "https://h.invalid"

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms))

const waitFor = async (ready: () => boolean, ms = 6_000) => {
  const until = Date.now() + ms
  while (!ready() && Date.now() < until) await wait()
}

const first = {
  event: "clarify.request",
  run_id: "r1",
  clarify_id: "cl1",
  prompt_id: "p1",
  execution_generation: 1,
  question: "Which environment?",
  choices: ["staging", "production"],
}
const second = {
  ...first,
  prompt_id: "p2",
  question: "Which services?",
  choices: ["api", "worker"],
}

const callRow = (
  id: number,
  questions: { question: string; choices?: string[] }[],
  options?: { offset?: number },
) => ({
  id: id + (options?.offset ?? 0),
  role: "assistant",
  content: "",
  timestamp: 2,
  tool_calls: [
    {
      id: "c1",
      type: "function",
      function: { name: "clarify", arguments: JSON.stringify({ questions }) },
    },
  ],
})

/** A host whose rows the test sets, whose status follows `statusOf`, and whose stream the test feeds. */
function rowsHost({
  rows = [],
  statusOf,
}: {
  rows?: unknown[]
  statusOf: (state: { answered: boolean }) => unknown
}) {
  const state = {
    statusReads: 0,
    answers: [] as string[],
    answered: false,
    stream: undefined as ReadableStreamDefaultController<Uint8Array> | undefined,
    emit(event: unknown) {
      state.stream?.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`))
    },
  }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (url.endsWith("/runs/live")) return json({ run_ids: {} })
    if (url.endsWith("/v1/runs/r1/events")) {
      return new Response(
        new ReadableStream({
          start(controller) {
            state.stream = controller
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    }
    if (url.endsWith("/v1/runs/r1")) {
      state.statusReads++
      return json({
        object: "hermes.run",
        run_id: "r1",
        status: "waiting_for_approval",
        clarify: statusOf(state),
      })
    }
    if (method === "POST" && url.endsWith("/v1/runs/r1/clarify")) {
      const body = JSON.parse(String(init?.body)) as { answer?: string }
      state.answers.push(body.answer ?? "")
      state.answered = true
      return json({ ok: true })
    }
    if (url.includes("/messages?")) {
      const query = new URL(url).searchParams
      const offset = Number(query.get("offset") ?? 0)
      const limit = Number(query.get("limit") ?? 50)
      const end = Math.max(0, rows.length - offset)
      return json({ data: rows.slice(Math.max(0, end - limit), end) })
    }
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (url.endsWith("/queue")) return json({ items: [], paused: false, started: [] })
    if (url.includes("/answers")) return json({ state: "none" })
    if (url.includes("/context")) return json({ compactions: [] })
    if (url.includes("/failure")) return json({}, 404)
    if (url.endsWith("/info")) return json({ features: [] })
    return json({}, 404)
  }) as typeof fetch
  return state
}

/** Opens a chat, starts a turn and sends the stream's first prompt. */
async function openFirst(host: ReturnType<typeof rowsHost>, prompt = first) {
  await holdMain()
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.open()
  await driver.send("ask")
  await waitFor(() => host.stream !== undefined)
  host.emit(prompt)
  await waitFor(() => driver.get().thread.waiting?.promptId === prompt.prompt_id)
  assert.equal(
    driver.get().thread.waiting?.promptId,
    prompt.prompt_id,
    "the prompt came off the stream",
  )
  return driver
}

/** A host that sends question 1 on the stream and keeps the next question on its status alone. */
function mutedHost({ staleStatus = false } = {}) {
  const state = { statusReads: 0, answers: [] as string[] }
  let answered = false
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (url.endsWith("/runs/live")) return json({ run_ids: {} })
    if (url.endsWith("/v1/runs/r1/events")) {
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(first)}\n\n`))
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    }
    if (url.endsWith("/v1/runs/r1")) {
      state.statusReads++
      return json({
        object: "hermes.run",
        run_id: "r1",
        status: "waiting_for_approval",
        clarify: answered && !staleStatus ? second : first,
      })
    }
    if (method === "POST" && url.endsWith("/v1/runs/r1/clarify")) {
      const body = JSON.parse(String(init?.body)) as { answer?: string }
      state.answers.push(body.answer ?? "")
      answered = true
      return json({ ok: true })
    }
    if (url.includes("/messages?")) return json({ data: [] })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (url.endsWith("/queue")) return json({ items: [], paused: false, started: [] })
    if (url.includes("/answers")) return json({ state: "none" })
    if (url.includes("/context")) return json({ compactions: [] })
    if (url.includes("/failure")) return json({}, 404)
    if (url.endsWith("/info")) return json({ features: [] })
    return json({}, 404)
  }) as typeof fetch
  return state
}

/** Opens a chat, sends a turn and answers question 1 of the call it asks. */
async function answerFirst() {
  await holdMain()
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.open()
  await driver.send("ask two")
  await waitFor(() => driver.get().thread.waiting?.promptId === "p1")
  assert.equal(driver.get().thread.waiting?.promptId, "p1", "the first prompt came off the stream")
  const taken = await driver.answer(driver.get().thread.waiting!, "staging", { text: "staging" })
  assert.equal(taken, true)
  assert.equal(driver.get().thread.waiting, undefined, "the answered prompt is gone")
  return driver
}

test("a status-only next question reaches the open chat", async () => {
  await db.conversations.clear()
  const host = mutedHost()
  const driver = await answerFirst()
  await waitFor(() => driver.get().thread.waiting?.promptId === "p2")
  assert.equal(driver.get().thread.waiting?.promptId, "p2", "question 2 came off the run's status")
  assert.deepEqual(host.answers, ["staging"])
  assert.ok(host.statusReads > 0, "the open chat read the run's status")
  driver.close()
})

test("a lagging status read does not raise the answered question again", async () => {
  await db.conversations.clear()
  const host = mutedHost({ staleStatus: true })
  const driver = await answerFirst()
  await waitFor(() => host.statusReads > 0)
  await wait(100)
  assert.ok(host.statusReads > 0, "the open chat read the run's status")
  assert.equal(driver.get().thread.waiting, undefined, "the answered prompt stayed gone")
  driver.close()
})

test("the next question arrives at once after an answer", async () => {
  await db.conversations.clear()
  const host = mutedHost()
  await holdMain()
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.open()
  await driver.send("ask two")
  await waitFor(() => driver.get().thread.waiting?.promptId === "p1")
  const at = Date.now()
  const taken = await driver.answer(driver.get().thread.waiting!, "staging", { text: "staging" })
  assert.equal(taken, true)
  await waitFor(() => driver.get().thread.waiting?.promptId === "p2", 2_000)
  assert.equal(driver.get().thread.waiting?.promptId, "p2", "question 2 came off the run's status")
  const took = Date.now() - at
  assert.ok(took < 1_200, `question 2 took ${took}ms, not the quiet-run wait`)
  driver.close()
})

test("a prompt whose wait ran out dismisses itself", async () => {
  await db.conversations.clear()
  const expiresAt = Date.now() + 250
  const expiring = { ...first, deadline_at: expiresAt / 1000 }
  const host = rowsHost({
    statusOf: () => (Date.now() >= expiresAt ? undefined : expiring),
  })
  const driver = await openFirst(host, expiring)
  assert.ok(driver.get().thread.waiting?.endsAt, "the prompt carries the deadline its wait ends on")
  await waitFor(() => driver.get().thread.waiting === undefined, 3_000)
  assert.equal(
    driver.get().thread.waiting,
    undefined,
    "the expired prompt left the screen on its own",
  )
  assert.ok(host.statusReads > 0, "the chat asked the run's status at the deadline")
  driver.close()
})

test("a clarify.responded expiry settles the prompt on screen", async () => {
  await db.conversations.clear()
  const host = rowsHost({ statusOf: () => first })
  const driver = await openFirst(host)
  host.emit({
    event: "clarify.responded",
    run_id: "r1",
    clarify_id: "cl1",
    outcome: "timed_out",
  })
  await waitFor(() => driver.get().thread.waiting === undefined, 1_500)
  assert.equal(driver.get().thread.waiting, undefined, "the responded event dismissed the prompt")
  driver.close()
})

test("a call's own set is read while a question waits and holds the dock between prompts", async () => {
  await db.conversations.clear()
  const set = [
    { question: "Which environment?", choices: ["staging", "production"] },
    { question: "Which services?", choices: ["api", "worker"] },
  ]
  const rows: unknown[] = [{ id: 1, role: "user", content: "ask two", timestamp: 1 }]
  const host = rowsHost({
    rows,
    statusOf: (s) => (s.answered ? second : first),
  })
  const driver = await openFirst(host)
  // The host writes the call's row a beat after the prompt goes out.
  rows.push(callRow(2, set))
  await waitFor(() => driver.get().thread.questionSet !== undefined, 2_000)
  assert.equal(driver.get().thread.questionSet?.length, 2, "the card names this call's own set")
  const taken = await driver.answer(driver.get().thread.waiting!, "staging", { text: "staging" })
  assert.equal(taken, true)
  assert.equal(
    driver.get().thread.between?.promptId,
    "p1",
    "the dock holds the card's place for the next question",
  )
  await waitFor(() => driver.get().thread.waiting?.promptId === "p2", 2_000)
  assert.equal(driver.get().thread.waiting?.promptId, "p2")
  assert.equal(driver.get().thread.between, undefined, "the next prompt takes over the held place")
  driver.close()
})

test("an older turn's set is not drawn as this call's", async () => {
  await db.conversations.clear()
  const oldSet = [
    { question: "Which environment?", choices: ["staging", "production"] },
    { question: "Which services?", choices: ["api", "worker"] },
    { question: "Which region?", choices: ["eu", "us"] },
    { question: "Which tier?", choices: ["free", "paid"] },
    { question: "Which branch?", choices: ["main", "next"] },
  ]
  const host = rowsHost({
    rows: [
      { id: 1, role: "user", content: "first turn", timestamp: 1 },
      callRow(2, oldSet),
      { id: 3, role: "assistant", content: "Done.", timestamp: 3 },
      { id: 4, role: "user", content: "ask two", timestamp: 4 },
    ],
    statusOf: () => first,
  })
  const driver = await openFirst(host)
  await wait(400)
  assert.equal(
    driver.get().thread.questionSet,
    undefined,
    "the older turn's five questions do not stand in for this call",
  )
  driver.close()
})
