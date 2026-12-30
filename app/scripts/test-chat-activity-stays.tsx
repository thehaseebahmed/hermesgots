/**
 * What a bot is doing stays true on screen: the activity a reader opened stays until they close it,
 * and the pill under the bot's face says it works for as long as it does, a return to the app and to
 * the chat included.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes, useNavigate } from "react-router"

import { ChatDriver } from "@/chat-next/driver"
import { db, type Conversation, type Profile } from "@/lib/db"
import { parseLiveRuns, refreshRuns } from "@/lib/live-runs"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, settle, until } from "./component-kit"

const HOST = "https://h.invalid"
const T = Date.now()

const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: `${HOST}/v1`,
  apiKey: "k",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const chat = (id: string, more: Partial<Conversation> = {}): Conversation => ({
  id,
  profileId: "p1",
  hermesSessionId: `s-${id}`,
  title: id,
  createdAt: T - 60_000,
  updatedAt: T - 1_000,
  changedAt: T - 1_000,
  ...more,
})

const OLD = [
  { id: 1, role: "user", content: "Is the backup done?", timestamp: 1 },
  {
    id: 2,
    role: "assistant",
    content: "Yes, it finished at 3:12.",
    finish_reason: "stop",
    timestamp: 2,
  },
]
/** The same chat once a reply that ran the linter is written. */
const LINTED = [
  ...OLD,
  { id: 3, role: "user", content: "Check the build", timestamp: 3 },
  {
    id: 4,
    role: "assistant",
    content: "",
    timestamp: 4,
    tool_calls: [
      { id: "c3", function: { name: "terminal", arguments: '{"command":"pnpm lint"}' } },
    ],
  },
  { id: 5, role: "tool", tool_call_id: "c3", content: "ok", timestamp: 5 },
  { id: 6, role: "assistant", content: "All green.", finish_reason: "stop", timestamp: 6 },
]
const AT_REST = { sessions: {}, run_ids: {} }
/** A run begun after the last reply was over: Hermes has written no row for it yet. */
const RUNNING = { sessions: { "s-main": "running" }, run_ids: { "s-main": "r1" } }

/** A host whose newest run stream the test writes, drops and ends. */
function host() {
  const said = {
    live: AT_REST as Record<string, unknown>,
    /** The live-runs read fails, as every read does while a phone's network is still coming back. */
    dark: false,
    rows: OLD as unknown[],
    streams: 0,
    asks: 0,
    /** How often the bot's own chat was read, and what a read of it waits for. */
    reads: 0,
    held: undefined as Promise<void> | undefined,
  }
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/health")) return json({ status: "ok" })
    if (url.endsWith("/info")) return json({ features: [] })
    if (url.endsWith("/runs/live")) {
      said.asks += 1
      return said.dark ? json({}, 503) : json(said.live)
    }
    if (url.includes("/messages?")) {
      if (said.dark) return json({}, 503)
      if (!url.includes("s-main")) return json({ data: OLD })
      said.reads += 1
      await said.held
      return json({ data: said.rows })
    }
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (url.includes("/queue")) return json({ items: [] })
    if (init?.method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (/\/v1\/runs\/r\d\/events/.test(url)) {
      said.streams += 1
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            stream = controller
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    }
    if (/\/v1\/runs\/r\d$/.test(url)) return json({ status: "running" })
    return json({}, 404)
  }) as typeof fetch
  let seq = 0
  return {
    said,
    event: async (event: Record<string, unknown>) => {
      const line = `data: ${JSON.stringify({ run_id: "r1", seq: seq++, ...event })}\n\n`
      await act(async () => stream?.enqueue(new TextEncoder().encode(line)))
      await settle()
    },
    drop: () => act(async () => stream?.error(new TypeError("network error"))),
    end: async () => {
      await act(async () => stream?.close())
      await settle()
    },
    poll: async (next?: Record<string, unknown>) => {
      if (next) said.live = next
      await act(async () => refreshRuns(profile))
      await settle()
      await settle()
    },
  }
}

const command = (id: string, preview: string) => ({
  event: "tool.started",
  tool: "terminal",
  preview,
  tool_call_id: id,
})
const finished = (id: string) => ({
  event: "tool.completed",
  tool: "terminal",
  preview: "ok",
  tool_call_id: id,
})
const pill = () => find("[data-live-pill]")
const panel = () => find('[aria-label="Activity"]')

function Elsewhere() {
  const navigate = useNavigate()
  return (
    <button type="button" data-elsewhere onClick={() => navigate("/bot/p1/threads/other")}>
      Other thread
    </button>
  )
}

/** The bot's own chat, open on a host the test drives. */
async function openMain(body: (fake: ReturnType<typeof host>) => Promise<void>) {
  const realFetch = globalThis.fetch
  await db.conversations.clear()
  await db.profiles.clear()
  await db.sessionRows.clear()
  await db.sessionStates.clear()
  await db.profiles.put(profile)
  await db.conversations.bulkPut([chat("main", { main: true }), chat("other")])
  const fake = host()
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Elsewhere />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => /3:12/.test(find('[role="log"]')?.textContent ?? ""), "the chat is read")
        await body(fake)
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
    await db.sessionRows.clear()
    await db.sessionStates.clear()
  }
}

test("the open activity stays through the bot's words, its next steps and the reply's end", async () => {
  await openMain(async (fake) => {
    await fake.poll(RUNNING)
    await until(() => fake.said.streams === 1, "the run is followed")
    await fake.event(command("c1", "pnpm test"))
    await fake.event(finished("c1"))
    await fake.event({ event: "message.delta", delta: "First I ran the tests. " })
    await fake.event(command("c2", "pnpm build"))
    await until(() => pill()?.tagName === "BUTTON", "the pill opens the work")
    assert.match(
      find('[role="log"]')?.textContent ?? "",
      /3:12/,
      "the reply before keeps its place",
    )
    await click(pill())
    assert.match(panel()?.textContent ?? "", /pnpm build/)

    await fake.event(finished("c2"))
    await fake.event({ event: "message.delta", delta: "Now I am writing it up." })
    assert.ok(panel(), "the bot writing its words leaves the activity open")
    assert.match(panel()?.textContent ?? "", /pnpm build/, "on the steps it showed")

    await fake.event(command("c3", "pnpm lint"))
    assert.match(panel()?.textContent ?? "", /pnpm lint/, "the next steps show in it")
    await fake.event(finished("c3"))

    fake.said.rows = LINTED
    fake.said.live = AT_REST
    await fake.event({ event: "run.completed", output: "All green." })
    await fake.end()
    await until(() => /All green/.test(find('[role="log"]')?.textContent ?? ""), "the reply lands")
    assert.ok(panel(), "the reply's end leaves the activity open")
    assert.match(panel()?.textContent ?? "", /pnpm lint/)

    await click(find('[aria-label="Activity"] [aria-label="Close"], [aria-label="Close activity"]'))
    await until(() => !panel(), "the reader closes it")
  })
})

test("the open activity keeps its steps while a new turn has none yet", async () => {
  await openMain(async (fake) => {
    await fake.poll(RUNNING)
    await until(() => fake.said.streams === 1, "the run is followed")
    await fake.event(command("c3", "pnpm lint"))
    await until(() => pill()?.tagName === "BUTTON", "the pill opens the work")
    await click(pill())
    await fake.event(finished("c3"))
    fake.said.rows = LINTED
    await fake.event({ event: "run.completed", output: "All green." })
    await fake.end()
    await until(() => /All green/.test(find('[role="log"]')?.textContent ?? ""), "the reply lands")
    await fake.poll(AT_REST)

    await fake.poll({ ...RUNNING, run_ids: { "s-main": "r2" } })
    await until(() => fake.said.streams === 2, "the next run is followed")
    assert.equal(pill()?.textContent, "Working…", "the new turn has no step to show")
    assert.equal(pill()?.tagName, "SPAN", "so its pill opens nothing")
    assert.match(panel()?.textContent ?? "", /pnpm lint/, "the open steps stay")

    await fake.event({ ...command("c4", "pnpm build"), run_id: "r2" })
    assert.match(panel()?.textContent ?? "", /pnpm build/, "until the new turn has its own")
  })
})

test("the open activity goes with the chat it was opened in", async () => {
  await openMain(async (fake) => {
    await fake.poll(RUNNING)
    await until(() => fake.said.streams === 1, "the run is followed")
    await fake.event(command("c1", "pnpm test"))
    await until(() => pill()?.tagName === "BUTTON", "the pill opens the work")
    await click(pill())
    assert.ok(panel())
    await click(find("[data-elsewhere]"))
    await until(() => !panel(), "another thread does not show this chat's work")
  })
})

test("the pill says the bot thinks before its first call", async () => {
  await openMain(async (fake) => {
    await fake.poll(RUNNING)
    await until(() => fake.said.streams === 1, "the run is followed")
    assert.equal(pill()?.textContent, "Working…", "nothing is heard of the run yet")
    await fake.event({ event: "reasoning.available", text: "The build first, then the tests." })
    await until(() => pill()?.textContent === "Thinking…", "a thought under way counts")
    assert.equal(pill()?.getAttribute("data-live-pill"), "working")
  })
})

test("the pill says the bot works while it writes, and while only a helper is at work", async () => {
  await openMain(async (fake) => {
    assert.equal(pill()?.textContent, "Hermes", "at rest it names the bot")
    await fake.poll({ ...AT_REST, subagents: { "s-main": 1 } })
    assert.equal(pill()?.getAttribute("data-live-pill"), "working", "a helper at work counts")
    assert.equal(pill()?.textContent, "Working…")

    await fake.poll(RUNNING)
    await until(() => fake.said.streams === 1, "the run is followed")
    await fake.event(command("c1", "pnpm test"))
    assert.match(pill()?.textContent ?? "", /command/)
    await fake.event(finished("c1"))
    await fake.event({ event: "message.delta", delta: "The tests pass, and here is what I saw." })
    await fake.event({ event: "message.delta", delta: " More of it." })
    await until(() => pill()?.textContent === "Writing…", "words being written count")
    assert.equal(pill()?.getAttribute("data-live-pill"), "working")
  })
})

test("a run whose stream dropped with the network is followed again once the host answers", async () => {
  await openMain(async (fake) => {
    await fake.poll(RUNNING)
    await until(() => fake.said.streams === 1, "the run is followed")
    await fake.event({ event: "message.delta", delta: "Let me look." })
    // The phone comes back before its network does: the stream is dead and no read is answered.
    fake.said.dark = true
    await fake.drop()
    await settle()
    fake.said.dark = false
    // The host's answer is the one it gave before, since the run never stopped.
    await fake.poll()
    await until(() => fake.said.streams === 2, "the same answer is enough to join the run again")
    // The host sends the run again from its start, then goes on.
    await fake.event({ event: "message.delta", delta: "Let me look." })
    await fake.event(command("c9", "pnpm test"))
    await until(() => /command/.test(pill()?.textContent ?? ""), "and its work shows by the name")
  })
})

test("coming back to the app asks at once what the bots are doing", async () => {
  await openMain(async (fake) => {
    const realNow = Date.now
    let clock = realNow()
    Date.now = () => clock
    const previous = Object.getOwnPropertyDescriptor(document, "visibilityState")
    let state = "visible"
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
    const turn = (next: string) =>
      act(async () => {
        state = next
        document.dispatchEvent(new Event("visibilitychange"))
      })
    try {
      const before = fake.said.asks
      await turn("hidden")
      clock += 60_000
      fake.said.live = RUNNING
      await turn("visible")
      await settle()
      assert.ok(fake.said.asks > before, "the runs are read without waiting for the next poll")
      await until(() => pill()?.getAttribute("data-live-pill") === "working", "the pill follows")
    } finally {
      Date.now = realNow
      if (previous) Object.defineProperty(document, "visibilityState", previous)
      else delete (document as { visibilityState?: string }).visibilityState
    }
  })
})

/** Drives chats with no screen around them, on a device that holds the bot's chat and nothing of it. */
async function withDrivers(
  body: (
    fake: ReturnType<typeof host>,
    open: () => ChatDriver,
    wait: (ok: () => boolean, words: string) => Promise<void>,
  ) => Promise<void>,
) {
  const realFetch = globalThis.fetch
  await db.conversations.clear()
  await db.sessionRows.clear()
  await db.sessionStates.clear()
  await db.conversations.put(chat("main", { main: true }))
  try {
    await body(
      host(),
      () => new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }),
      async (ok, words) => {
        for (let i = 0; i < 100 && !ok(); i += 1) await new Promise((done) => setTimeout(done, 10))
        assert.ok(ok(), words)
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.sessionRows.clear()
    await db.sessionStates.clear()
  }
}

const newest = (driver: ChatDriver) => driver.get().turns.at(-1)
const calls = (driver: ChatDriver) =>
  (newest(driver)?.parts ?? []).flatMap((part) => (part.kind === "tools" ? part.calls : []))

test("a run begun elsewhere draws its work under the finished reply, not behind it", async () => {
  await withDrivers(async (fake, open, wait) => {
    fake.said.live = { ...RUNNING, ended: { "s-main": 2_500 } }
    const driver = open()
    await driver.open()
    await wait(() => fake.said.streams === 1, "the run is followed")
    await fake.event(command("c1", "pnpm build"))
    await wait(() => calls(driver).length === 1, "its first step is drawn at once")
    assert.equal(driver.get().turns.length, 2, "as a turn of its own")
    driver.close()
  })
})

test("a reply that reads as finished while its own run goes on is not drawn twice", async () => {
  await withDrivers(async (fake, open, wait) => {
    // The last run the host saw end is from before this turn was asked for.
    fake.said.live = { ...RUNNING, ended: { "s-main": 500 } }
    const driver = open()
    await driver.open()
    await wait(() => fake.said.streams === 1, "the run is followed")
    await fake.event({ event: "message.delta", delta: "Yes, it finished at 3:12." })
    assert.equal(driver.get().turns.length, 1)
    driver.close()
  })
})

test("a message sent before leaving a chat is still there, at work, on coming back", async () => {
  await withDrivers(async (fake, open, wait) => {
    const first = open()
    await first.open()
    await first.send("Check the build")
    await wait(() => fake.said.streams === 1, "the run is followed")
    await fake.event(command("c1", "pnpm build"))
    await wait(() => calls(first).length === 1, "its first step is drawn")
    first.close()
    await new Promise((done) => setTimeout(done, 50))

    // Hermes writes a turn's rows once its first round of calls is over, so the host still has none.
    fake.said.live = RUNNING
    const back = open()
    await back.open()
    await wait(() => fake.said.streams === 2, "the run is followed again")
    assert.equal(newest(back)?.user, "Check the build", "the message is still in the chat")
    assert.equal(back.get().turns.length, 2, "under the turn before it")
    await fake.event(command("c1", "pnpm build"))
    await wait(() => calls(back).length === 1, "and its work is drawn on it")
    assert.equal(back.get().turns[0].user, "Is the backup done?", "the turn before keeps its reply")
    back.close()
    await new Promise((done) => setTimeout(done, 50))

    // The run ended while the chat was closed and the host never wrote the message.
    fake.said.live = AT_REST
    const late = open()
    await late.open()
    await wait(() => late.get().turns.length === 1, "a turn nothing runs is the host's to say")
    late.close()
  })
})

test("an answer that lands while a chat still opens reads it no second time", async () => {
  await withDrivers(async (fake, open, wait) => {
    const first = open()
    await first.open()
    await first.send("Check the build")
    await wait(() => fake.said.streams === 1, "the run is followed")
    await fake.event(command("c1", "pnpm build"))
    await wait(() => calls(first).length === 1, "its first step is drawn")
    first.close()
    await new Promise((done) => setTimeout(done, 50))

    let release = () => {}
    fake.said.held = new Promise((done) => (release = done))
    fake.said.live = RUNNING
    const before = fake.said.reads
    const back = open()
    const opened = back.open()
    await wait(() => fake.said.reads === before + 1, "the open asks for the chat")
    // The poll's answer is from before the message was sent, so it names nothing at work.
    back.see(parseLiveRuns(AT_REST))
    await new Promise((done) => setTimeout(done, 50))
    assert.equal(fake.said.reads, before + 1, "the open's own read is the only one")
    release()
    await opened
    await wait(() => fake.said.streams === 2, "the run is followed again")
    assert.equal(newest(back)?.user, "Check the build", "and the message is still in the chat")
    back.close()
  })
})
