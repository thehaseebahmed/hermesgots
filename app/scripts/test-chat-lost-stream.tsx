/**
 * An open chat whose run the host still works but keeps no event stream for. Hermes drops a live
 * run's stream minutes after nobody watches it, so its events route answers 404 `run_not_found`
 * while `/runs/live` goes on naming the run. The chat then lives on the poll: what the bot writes,
 * what it asks and what was queued behind it land on the next answer, and the box still stops it.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Conversation, type Profile } from "@/lib/db"
import { refreshRuns } from "@/lib/live-runs"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, settle, until } from "./component-kit"

const T = Date.now()
const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: "https://lost-stream.invalid/v1",
  apiKey: "k",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const ASKED = { id: 1, role: "user", content: "Move the repositories", timestamp: 1 }
const call = (id: number, command: string) => [
  {
    id,
    role: "assistant",
    content: "",
    tool_calls: [
      {
        id: `call-${id}`,
        type: "function",
        function: { name: "terminal", arguments: JSON.stringify({ command }) },
      },
    ],
    timestamp: id,
  },
  {
    id: id + 1,
    role: "tool",
    content: "ok",
    tool_call_id: `call-${id}`,
    tool_name: "terminal",
    timestamp: id + 1,
  },
]
const said = (id: number, content: string, finish_reason = "stop") => ({
  id,
  role: "assistant",
  content,
  finish_reason,
  timestamp: id,
})
/** Words the bot writes on its way, over the call they come with. */
const PROGRESS = "The gallery is across."
const MOVED_ON = [{ ...call(4, "git push")[0], content: PROGRESS }, call(4, "git push")[1]]
const DONE = "Both repositories are across."

const QUESTION = {
  prompt_id: "q1",
  execution_generation: 1,
  question: "Which repository goes first?",
  choices: ["The gallery", "The app"],
}

/** The host as a test moves it on: every request is answered from what it holds then. */
class Host {
  rows: unknown[] = [ASKED, ...call(2, "git fetch")]
  /** The run `/runs/live` names for the session, if any. */
  run?: string = "r1"
  ended?: number
  asks?: typeof QUESTION
  queued: { id: string; text: string }[] = []
  sent: { id: string; text: string; run_id: string; run_status: string }[] = []
  posts: string[] = []
  streams: string[] = []
  /** Holds the next transcript read until it resolves, to end the run while one is on its way. */
  hold?: Promise<void>

  live() {
    const running = this.run ? { s1: this.asks ? "waiting_for_approval" : "running" } : {}
    return {
      sessions: running,
      run_ids: this.run ? { s1: this.run } : {},
      waiting: this.asks ? { s1: { kind: "question", count: 1 } } : {},
      ended: this.ended ? { s1: this.ended } : {},
    }
  }

  fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const { pathname: path } = new URL(url)
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      })
    if (init?.method === "POST") {
      this.posts.push(path)
      if (path.endsWith("/queue")) {
        const item = { id: "m1", text: String(JSON.parse(String(init.body)).text) }
        this.queued.push(item)
        return json({ item })
      }
      if (path.endsWith("/clarify")) this.asks = undefined
      return json({ ok: true })
    }
    if (path.endsWith("/info")) return json({ features: ["projects", "sessions", "todos"] })
    if (path.endsWith("/runs/live")) return json(this.live())
    if (path.endsWith("/projects")) return json({ projects: [] })
    if (path.endsWith("/messages")) {
      const rows = this.rows
      const hold = this.hold
      this.hold = undefined
      await hold
      return json({ data: rows })
    }
    if (path.endsWith("/agents")) return json({ agents: [] })
    if (path.endsWith("/queue")) return json({ items: this.queued, paused: false, sent: this.sent })
    if (path.endsWith("/events")) {
      this.streams.push(path.split("/").at(-2) ?? "")
      if (path.endsWith("/v1/runs/r1/events"))
        return json({ error: { message: "Run not found: r1", code: "run_not_found" } }, 404)
      return new Response(new ReadableStream({ start() {} }), {
        headers: { "Content-Type": "text/event-stream" },
      })
    }
    if (path.endsWith("/v1/runs/r1"))
      return json({
        run_id: "r1",
        status: this.asks ? "waiting_for_approval" : "running",
        ...(this.asks ? { clarify: this.asks } : {}),
      })
    return json({}, 404)
  }) as typeof fetch
}

const chat = () => find("main")?.textContent ?? ""
const button = (label: string) => find(`form button[aria-label="${label}"]`)

/** Asks the host for its runs now, as the poll does every ten seconds. */
async function poll() {
  await act(async () => refreshRuns(profile))
  await settle()
  await settle()
}

async function type(words: string) {
  const box = find("form textarea") as HTMLTextAreaElement | null
  assert.ok(box, "the box is on screen")
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, words)
    box.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

/** Opens the chat on a run the host no longer streams, and waits until the chat has found that out. */
async function openChat(host: Host, body: () => Promise<void>) {
  const realFetch = globalThis.fetch
  globalThis.fetch = host.fetch
  await db.conversations.clear()
  await db.profiles.clear()
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Move the repositories",
    createdAt: T - 3_600_000,
    updatedAt: T - 1_000,
    changedAt: T - 1_000,
  } as Conversation)
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/c1"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => host.streams.includes("r1"), "the chat asked for the run's stream")
        await settle()
        await poll()
        await body()
        assert.equal(
          host.streams.filter((run) => run === "r1").length,
          1,
          "the lost stream is asked for once, not on every poll",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
}

test("what the bot writes shows while its run goes on without a stream", async () => {
  const host = new Host()
  await openChat(host, async () => {
    assert.ok(!chat().includes(PROGRESS), "nothing is written yet")
    host.rows = [...host.rows, ...MOVED_ON]
    await poll()
    assert.ok(chat().includes(PROGRESS), "the words show with the run still going")
    assert.ok(find('main [role="status"]'), "and the chat still says it works")
  })
})

test("the box stops a run the host cannot stream, and sends again once it ends", async () => {
  const host = new Host()
  await openChat(host, async () => {
    await click(button("Stop Hermes"))
    assert.deepEqual(
      host.posts.filter((path) => path.endsWith("/stop")),
      ["/v1/runs/r1/stop"],
      "the host is told to stop the run it names",
    )
    host.run = undefined
    host.ended = Date.now()
    await poll()
    assert.equal(button("Stop Hermes"), null, "nothing is left to stop")
    assert.ok(button("Send"), "the box sends again")
  })
})

test("a question asked while the stream is lost can be answered", async () => {
  const host = new Host()
  await openChat(host, async () => {
    host.asks = QUESTION
    await poll()
    await until(
      () => Boolean(document.body.textContent?.includes(QUESTION.question)),
      "the question is on screen",
    )
    const choice = [...document.querySelectorAll("button")].find((one) =>
      one.textContent?.includes(QUESTION.choices[0]),
    )
    await click(choice ?? null)
    if (!host.posts.some((path) => path.endsWith("/clarify")))
      await click(
        [...document.querySelectorAll("button")].find((one) =>
          /^(Send|Answer|Continue|Done)/.test(
            one.getAttribute("aria-label") ?? one.textContent ?? "",
          ),
        ) ?? null,
      )
    assert.ok(host.posts.includes("/v1/runs/r1/clarify"), "the host has the answer")
  })
})

test("a second question shows once the first is answered on another device", async () => {
  const host = new Host()
  await openChat(host, async () => {
    host.asks = QUESTION
    await poll()
    host.asks = { ...QUESTION, prompt_id: "q2", question: "And after that?" }
    await poll()
    await until(
      () => Boolean(document.body.textContent?.includes("And after that?")),
      "the second question is on screen",
    )
    assert.ok(!document.body.textContent?.includes(QUESTION.question), "in the first one's place")
  })
})

test("words typed while the stream is lost wait for the run, then start the next", async () => {
  const host = new Host()
  await openChat(host, async () => {
    await type("Then tidy up")
    await click(button("Send next"))
    assert.deepEqual(
      host.queued.map((item) => item.text),
      ["Then tidy up"],
      "the host holds them behind the run",
    )
    assert.ok(!host.posts.includes("/v1/runs"), "no second run was started over the first")
    host.rows = [...host.rows, said(6, DONE)]
    host.sent = host.queued.map((item) => ({ ...item, run_id: "r2", run_status: "running" }))
    host.queued = []
    host.run = "r2"
    host.ended = Date.now()
    await poll()
    await until(() => host.streams.includes("r2"), "the chat follows the run they started")
    assert.ok(chat().includes(DONE), "the first run's reply is there")
    assert.equal(chat().split("Then tidy up").length - 1, 1, "and the words are drawn once")
  })
})

test("a reply that lands while an older read is on its way is not missed", async () => {
  const host = new Host()
  await openChat(host, async () => {
    let release = () => {}
    host.hold = new Promise((resolve) => (release = resolve))
    await poll()
    host.rows = [...host.rows, said(4, DONE)]
    host.run = undefined
    host.ended = Date.now()
    await poll()
    release()
    await until(() => chat().includes(DONE), "the finished reply shows")
  })
})
