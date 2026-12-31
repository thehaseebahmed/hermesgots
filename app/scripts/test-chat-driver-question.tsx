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
const second = { ...first, prompt_id: "p2", question: "Which services?", choices: ["api", "worker"] }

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
            controller.enqueue(
              new TextEncoder().encode(`data: ${JSON.stringify(first)}\n\n`),
            )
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
