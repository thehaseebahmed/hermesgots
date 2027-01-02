/**
 * Offline chats (ADR 0291, ADR 0292): a chat or code session this device opened reopens from its
 * kept transcript and sidecars with no network, asks its host nothing while offline, and a chat it
 * never opened says it has no copy instead of greeting the reader as a new chat.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { ChatDriver, type ChatSnapshot } from "@/chat-next/driver"
import { db, type Conversation, type Profile } from "@/lib/db"
import { forgetReach, noteAway, noteDevice } from "@/lib/reach"
import { BotHubScreen } from "@/screens/bot-hub"
import { find, mount, until } from "./component-kit"

const HOST = "https://offline-chat.example:8642"
const BASE = `${HOST}/v1`

const realFetch = globalThis.fetch

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: BASE,
  apiKey: "k",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const chat = (id: string, session: string, extra: Partial<Conversation> = {}): Conversation => ({
  id,
  profileId: "p1",
  hermesSessionId: session,
  title: `Thread ${id}`,
  createdAt: 1,
  updatedAt: 1,
  changedAt: 1,
  ...extra,
})

const AGENT = { id: "a1", goal: "Check the logs", started_at: 1, status: "running" }

const TWO_ROWS = [
  { id: 1, role: "user", content: "Fix the build.", timestamp: 1 },
  { id: 2, role: "assistant", content: "It is done.", finish_reason: "stop", timestamp: 2 },
]

/** A host answering a session's newest page and its sidecars. */
function answeringHost(rows: unknown[] = TWO_ROWS) {
  const asked: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    asked.push(url)
    if (url.includes("/messages?")) {
      const query = new URL(url).searchParams
      if (Number(query.get("offset") ?? 0) > 0) return json({ data: [] })
      return json({ data: rows })
    }
    if (url.endsWith("/runs/live")) return json({ run_ids: {} })
    if (url.endsWith("/agents")) return json({ agents: [AGENT] })
    if (url.endsWith("/queue"))
      return json({
        items: [{ id: "q1", text: "Also fix the tests.", attachments: [] }],
        paused: false,
        sent: [],
      })
    if (url.endsWith("/failure")) return json({})
    return json({}, 404)
  }) as typeof fetch
  return { asked }
}

/** A device with no network, and a host that answers nothing if it is asked. */
function offline() {
  let asked = 0
  forgetReach()
  noteDevice(false)
  globalThis.fetch = (async () => {
    asked += 1
    throw new TypeError("Failed to fetch")
  }) as typeof fetch
  return { asked: () => asked }
}

async function untilAsync(ok: () => Promise<boolean>, words: string, tries = 100) {
  for (let i = 0; i < tries && !(await ok()); i += 1)
    await new Promise((resolve) => setTimeout(resolve, 10))
  assert.ok(await ok(), words)
}

const hasTables = () => db.tables.some((table) => table.name === "sessionRows")

/** Waits for the device to keep this session, as its transcript write is queued. */
async function kept(session: string, rows: number, agents = 1) {
  if (!hasTables()) return false
  const states = db.table("sessionStates")
  const record = (await states.get(session)) as { agents?: unknown[] } | undefined
  return (
    (await db.table("sessionRows").count()) >= rows && Boolean(record) && (record?.agents?.length ?? 0) === agents
  )
}

async function seed(conversation: Conversation) {
  await db.profiles.put(profile)
  await db.conversations.put(conversation)
}

async function openOnline(id: string, session: string, rows = 2) {
  answeringHost()
  const driver = new ChatDriver("p1", { server: BASE, key: "k" }, id)
  await driver.open()
  await untilAsync(
    async () =>
      driver.get().thread.rows.length === rows &&
      Boolean(driver.get().thread.agents?.length) &&
      Boolean(driver.get().thread.queue?.items.length),
    "the online host answered the transcript and its sidecars",
  )
  if (hasTables()) await untilAsync(() => kept(session, rows), "the device kept the session", 30)
  driver.close()
  return driver
}

const summary = (snap: ChatSnapshot) => ({
  rows: snap.thread.rows.length,
  agents: snap.thread.agents?.length ?? 0,
  queue: snap.thread.queue?.items.length ?? 0,
})

/** A host whose transcript answer waits until the test lets it go, so opening can be seen mid-read. */
function heldHost(rows: unknown[] = TWO_ROWS) {
  let release: (() => void) | undefined
  let asked = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/messages?")) {
      asked += 1
      await new Promise<void>((resolve) => {
        release = resolve
      })
      return json({ data: rows })
    }
    if (url.endsWith("/runs/live")) return json({ run_ids: {} })
    if (url.endsWith("/agents")) return json({ agents: [AGENT] })
    if (url.endsWith("/queue")) return json({ items: [], paused: false, sent: [] })
    if (url.endsWith("/failure")) return json({})
    return json({}, 404)
  }) as typeof fetch
  return {
    asked: () => asked,
    release: () => release?.(),
  }
}

test.beforeEach(async () => {
  forgetReach()
  await db.conversations.clear()
  await db.profiles.clear()
  if (hasTables()) {
    await db.table("sessionRows").clear()
    await db.table("sessionStates").clear()
  }
})

test.afterEach(() => {
  globalThis.fetch = realFetch
  forgetReach()
})

test("a visited chat reopens with its rows and sidecars with no network", async () => {
  await seed(chat("c1", "s-c1"))
  const online = await openOnline("c1", "s-c1")
  assert.deepEqual(summary(online.get()), { rows: 2, agents: 1, queue: 1 })

  const net = offline()
  const reopened = new ChatDriver("p1", { server: BASE, key: "k" }, "c1")
  await reopened.open()
  try {
    assert.equal(reopened.get().thread.rows.length, 2, "the device kept the chat's transcript")
    assert.equal(reopened.get().thread.agents?.length, 1, "and its helper")
    assert.equal(reopened.get().thread.queue?.items.length, 1, "and its queued message")
    assert.equal(reopened.get().away, true, "the thread still says its host is away")
    assert.equal(net.asked(), 0, "nothing was asked of a host with no network")
  } finally {
    reopened.close()
  }
})

test("a visited code session reopens its transcript and work with no network", async () => {
  await seed(chat("c2", "s-c2", { projectId: "proj-1" }))
  const online = await openOnline("c2", "s-c2")
  assert.deepEqual(summary(online.get()), { rows: 2, agents: 1, queue: 1 })

  const net = offline()
  const reopened = new ChatDriver("p1", { server: BASE, key: "k" }, "c2")
  await reopened.open()
  try {
    assert.equal(reopened.get().thread.rows.length, 2, "the code session kept its transcript")
    assert.equal(reopened.get().thread.agents?.length, 1, "and its work's helpers")
    assert.equal(net.asked(), 0, "the offline code session asked its host nothing")
  } finally {
    reopened.close()
  }
})

test("opening a visited chat with no network asks its host nothing", async () => {
  await seed(chat("c3", "s-c3"))
  await openOnline("c3", "s-c3")

  const net = offline()
  const reopened = new ChatDriver("p1", { server: BASE, key: "k" }, "c3")
  await reopened.open()
  try {
    assert.equal(net.asked(), 0, "the device answered its own chat without a request")
  } finally {
    reopened.close()
  }
})

test("a chat this device never opened draws the chat skeleton", async () => {
  await seed(chat("c4", "s-c4"))
  offline()
  const screen = (
    <MemoryRouter initialEntries={["/bot/p1/threads/c4"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>
  )
  await mount(screen, async () => {
    await until(
      () => Boolean(find('[data-skeleton="chat"]')),
      "the chat skeleton stands in for a missing thread",
    )
    const skeleton = find('[data-skeleton="chat"]')
    assert.equal(skeleton?.getAttribute("role"), "status")
    assert.equal(
      skeleton?.querySelector(".sr-only")?.textContent,
      "This chat isn’t on your device yet.",
      "screen readers still hear why the chat has no rows",
    )
    assert.equal(find("[data-chat-greeting]"), null, "no new-chat greeting stands in for it")
    assert.equal(find('[role="log"]'), null, "the old sentence view is gone")
  })
})

test("a visited chat reopens and asks its host once even when it was held away", async () => {
  await seed(chat("c5", "s-c5"))
  await openOnline("c5", "s-c5")
  forgetReach()
  noteAway({ baseUrl: BASE })
  const host = answeringHost([
    ...TWO_ROWS,
    { id: 3, role: "assistant", content: "New reply.", finish_reason: "stop", timestamp: 3 },
  ])
  const reopened = new ChatDriver("p1", { server: BASE, key: "k" }, "c5")
  await reopened.open()
  try {
    assert.ok(host.asked.length > 0, "a user-opened chat asks the host once")
    await untilAsync(
      async () => reopened.get().thread.rows.length === 3,
      "the host's answer replaces the kept rows",
    )
    assert.equal(reopened.get().away, false, "and the answer clears the away state")
  } finally {
    reopened.close()
  }
})

test("a visited chat reads its host again when the network comes back", async () => {
  await seed(chat("c6", "s-c6"))
  await openOnline("c6", "s-c6")
  offline()
  const reopened = new ChatDriver("p1", { server: BASE, key: "k" }, "c6")
  await reopened.open()
  try {
    assert.equal(reopened.get().thread.rows.length, 2, "the kept transcript opens offline")
    const host = answeringHost([
      ...TWO_ROWS,
      { id: 3, role: "assistant", content: "New reply.", finish_reason: "stop", timestamp: 3 },
    ])
    noteDevice(true)
    await untilAsync(
      async () => reopened.get().thread.rows.length === 3,
      "the chat reads its host again when the network returns",
    )
    assert.ok(host.asked.length > 0, "the reconnected chat asked its host")
  } finally {
    reopened.close()
  }
})

test("an unvisited chat stays loading while its host answers online", async () => {
  await seed(chat("c7", "s-c7"))
  const host = heldHost()
  const driver = new ChatDriver("p1", { server: BASE, key: "k" }, "c7")
  const opening = driver.open()
  await untilAsync(async () => host.asked() > 0, "the host was asked for the chat")
  assert.equal(
    driver.get().thread.status,
    "loading",
    "an unvisited chat draws no empty thread before its host answers",
  )
  host.release()
  await opening
  try {
    assert.equal(driver.get().thread.rows.length, 2)
  } finally {
    driver.close()
  }
})

test("a visited chat draws its kept rows while its host answers online", async () => {
  await seed(chat("c8", "s-c8"))
  await openOnline("c8", "s-c8")
  const host = heldHost([
    ...TWO_ROWS,
    { id: 3, role: "assistant", content: "Fresh reply.", finish_reason: "stop", timestamp: 3 },
  ])
  const driver = new ChatDriver("p1", { server: BASE, key: "k" }, "c8")
  const opening = driver.open()
  await untilAsync(async () => host.asked() > 0, "the host was asked for the chat")
  assert.equal(driver.get().thread.rows.length, 2, "the kept rows stand while the host answers")
  host.release()
  await opening
  try {
    assert.equal(driver.get().thread.rows.length, 3, "the host's answer replaces them")
  } finally {
    driver.close()
  }
})

test("an unvisited chat draws the chat skeleton until its host answers", async () => {
  await seed(chat("c9", "s-c9"))
  const host = heldHost()
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/threads/c9"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(
        () => Boolean(find('[data-skeleton="chat"]')),
        "the chat skeleton shows while the host answers",
      )
      assert.equal(find("[data-chat-greeting]"), null, "no new-chat greeting stands in for it")
      assert.match(
        find('[data-skeleton="chat"]')?.textContent ?? "",
        /Reading this chat…/,
        "the skeleton is named for screen readers",
      )
      await until(() => host.asked() > 0, "the host was asked for the chat")
      host.release()
      await until(
        () => /Fix the build\./.test(find('[role="log"]')?.textContent ?? ""),
        "the transcript replaces the skeleton",
      )
      assert.equal(find('[data-skeleton="chat"]'), null, "the skeleton goes once the rows land")
    },
  )
})

test("a visited chat draws its kept rows with no skeleton while its host answers", async () => {
  await seed(chat("c10", "s-c10"))
  await openOnline("c10", "s-c10")
  const host = heldHost([
    ...TWO_ROWS,
    { id: 3, role: "assistant", content: "Fresh reply.", finish_reason: "stop", timestamp: 3 },
  ])
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/threads/c10"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(
        () => /Fix the build\./.test(find('[role="log"]')?.textContent ?? ""),
        "the kept rows draw while the host answers",
      )
      assert.equal(find('[data-skeleton="chat"]'), null, "a kept chat shows no skeleton")
      await until(() => host.asked() > 0, "the host was asked for the chat")
      host.release()
      await until(
        () => /Fresh reply\./.test(find('[role="log"]')?.textContent ?? ""),
        "the host's answer replaces the kept rows",
      )
    },
  )
})
