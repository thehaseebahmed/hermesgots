/**
 * The queue Hermes itself holds for a chat (`plugin/pending.py`): a turn a restart lost, and the
 * messages fenced behind it. The card replaces the composer, names what waits, and Discard frees it.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Conversation, type Profile } from "@/lib/db"
import { forgetPluginInfo } from "@/lib/plugin-info"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, missing, mount, settle, until } from "./component-kit"

const HOST = "https://pending.invalid"

const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: `${HOST}/v1`,
  apiKey: "key",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const chat: Conversation = {
  id: "c-main",
  profileId: "p1",
  hermesSessionId: "s-stuck",
  title: "Main",
  main: true,
  createdAt: 1,
  updatedAt: 1,
  changedAt: 1,
}

type Held = {
  items: { id: string; text: string }[]
  lost: string | null
  running: boolean
}

const held: Held = {
  items: [
    { id: "a", text: "a turn the server lost" },
    { id: "b", text: "the older message behind it" },
  ],
  lost: "a",
  running: false,
}

function host(
  queue: Held = held,
  { features = ["pending", "queue"], refuse = false }: { features?: string[]; refuse?: boolean } = {},
) {
  const seen: { method: string; path: string }[] = []
  let current: Held = queue
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    const method = init?.method ?? "GET"
    seen.push({ method, path: url.pathname })
    if (url.pathname.endsWith("/health")) return json({ status: "ok" })
    if (url.pathname.endsWith("/info")) return json({ dictation: { ready: false }, features })
    if (url.pathname.endsWith("/projects")) return json({ projects: [] })
    if (url.pathname.endsWith("/capabilities"))
      return json({ features: { run_submission: true, run_events_sse: true } })
    if (url.pathname.includes("/api/model/options"))
      return json({ model: "m", provider: "p", providers: [] })
    if (url.pathname.endsWith("/skills")) return json({ data: [] })
    if (url.pathname.endsWith("/messages"))
      return json({
        data: [
          { id: 1, role: "user", content: "the question that was answered", timestamp: 1 },
          { id: 2, role: "assistant", content: "And its answer.", timestamp: 2 },
        ],
      })
    if (url.pathname.endsWith("/runs/live")) return json({ run_ids: {} })
    if (url.pathname.endsWith("/agents")) return json({ agents: [] })
    if (url.pathname.endsWith("/queue")) return json({ items: [], sent: [], paused: false })
    if (/\/sessions\/[^/]+\/pending$/.test(url.pathname))
      return json({ object: "gots.pending", ...current })
    if (/\/sessions\/[^/]+\/pending\/[^/]+\/discard$/.test(url.pathname) && method === "POST") {
      if (refuse)
        return json(
          { error: { message: "That turn isn't waiting to be discarded any more." } },
          409,
        )
      current = { items: [], lost: null, running: false }
      return json({ object: "gots.pending.discarded", ...current })
    }
    return json({ error: { message: "no route" } }, 404)
  }) as typeof fetch
  return seen
}

const asks = (seen: { method: string; path: string }[], re: RegExp) =>
  seen.filter((one) => re.test(one.path))

const card = () => find("[data-discard-lost]")
const composer = () => find("textarea")

const screen = (
  <MemoryRouter initialEntries={["/bot/p1/chat"]}>
    <Routes>
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
    </Routes>
  </MemoryRouter>
)

afterEach(async () => {
  forgetPluginInfo()
  await db.profiles.clear()
  await db.conversations.clear()
})

test("a held queue replaces the composer and Discard frees it", async () => {
  const seen = host()
  await db.profiles.put(profile)
  await db.conversations.put(chat)
  await mount(screen, async () => {
    await settle()
    await until(() => Boolean(card()), "the paused-queue card")
    const words = document.body.textContent ?? ""
    assert.match(words, /This session’s queue is paused\./)
    assert.match(words, /a turn the server lost/)
    assert.match(words, /Lost when the server restarted/)
    assert.match(words, /the older message behind it/)
    assert.match(words, /Waiting/)
    assert.match(words, /Discard lost turn/)
    assert.ok(missing("textarea"), "nothing can be typed behind the lost turn")
    await click(card())
    await until(() => !card(), "the card gone")
    await until(() => Boolean(composer()), "the composer back")
    const posted = seen.filter((one) => one.method === "POST" && one.path.endsWith("/discard"))
    assert.deepEqual(
      posted.map((one) => one.path),
      ["/api/plugins/gots/sessions/s-stuck/pending/a/discard"],
      "the row the card named, on the chat's own session",
    )
  })
})

test("a moving queue keeps the composer", async () => {
  host({ items: [{ id: "b", text: "waiting its turn" }], lost: null, running: false })
  await db.profiles.put(profile)
  await db.conversations.put(chat)
  await mount(screen, async () => {
    await settle()
    await until(() => Boolean(composer()), "the composer")
    assert.ok(missing("[data-discard-lost]"))
  })
})

test("a host without the pending feature draws no card and is not asked", async () => {
  const seen = host(held, { features: ["queue"] })
  await db.profiles.put(profile)
  await db.conversations.put(chat)
  await mount(screen, async () => {
    await settle()
    await until(() => Boolean(composer()), "the composer")
    assert.ok(missing("[data-discard-lost]"))
  })
  assert.equal(asks(seen, /\/pending/).length, 0, "a host without the feature is not asked")
})

test("a refused discard keeps the card and says the host's words", async () => {
  host(held, { refuse: true })
  await db.profiles.put(profile)
  await db.conversations.put(chat)
  await mount(screen, async () => {
    await settle()
    await until(() => Boolean(card()), "the paused-queue card")
    await click(card())
    await settle()
    assert.ok(card(), "the card stays after a refusal")
    assert.match(
      document.body.textContent ?? "",
      /That turn isn't waiting to be discarded any more\./,
      "the host's own words are drawn with the card",
    )
  })
})
