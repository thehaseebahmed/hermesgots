/**
 * Search over real things: names from this device's rows and the lists its hosts last gave, words
 * inside from each host as it answers, and a chat opened at the words found, with Back to the search.
 */
import assert from "node:assert/strict"
import test, { afterEach, beforeEach } from "node:test"
import { act } from "react"
import { BrowserRouter, Route, Routes, useLocation } from "react-router"

import { HubShell } from "@/components/hub"
import { db, type Conversation, type Profile } from "@/lib/db"
import { keepAnswer } from "@/lib/host-answers"
import { HubMovesContext, useHubMoves } from "@/lib/hub-navigation"
import { setLayout } from "@/lib/layout-choice"
import { forgetPluginInfo } from "@/lib/plugin-info"
import { forgetReach } from "@/lib/reach"
import { hitsIn } from "@/lib/search-host"
import { askedBefore, noteOpened, openedLast } from "@/lib/search-open"
import { plainText, readersOf, thingsOf } from "@/lib/search-things"
import { hubBot } from "@/lib/hub-bots"
import { BotHubScreen } from "@/screens/bot-hub"
import { LineupScreen } from "@/screens/lineup-hub"
import { SearchOver } from "@/screens/search-over"
import { click, find, leave, mount, until } from "./component-kit"

const profile = (id: string, name: string, host = id): Profile => ({
  id,
  name,
  baseUrl: `https://${host}.invalid/p/${id}/v1`,
  apiKey: "k",
  model: "",
  botId: id,
  createdAt: id === "p1" ? 1 : 2,
  updatedAt: 1,
})
const P1 = profile("p1", "Hermes")
const P2 = profile("p2", "Scout")
const NOW = new Date(2026, 11, 24, 14, 30).getTime()

const chat = (id: string, title: string, more: Partial<Conversation> = {}): Conversation => ({
  id,
  profileId: "p1",
  hermesSessionId: `s-${id}`,
  title,
  createdAt: 1,
  updatedAt: NOW - 1000,
  changedAt: 1,
  titleEdited: true,
  ...more,
})

const row = (id: number, role: string, content: string) => ({ id, role, content, timestamp: id })
const ROWS = [
  row(1, "user", "Ask for a **heat pump** quote."),
  row(2, "assistant", "Two installers answered."),
  row(3, "user", "Which one is quieter?"),
  row(4, "assistant", "The Bries heat pump, at 38 dB."),
]

const asked: string[] = []
/** The hosts: the first looks inside, the second is on a plugin that can't. */
function hosts({ features = ["search"], down = false } = {}) {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (down) throw new TypeError("Failed to fetch")
    const first = url.host === "p1.invalid"
    if (url.pathname.endsWith("/info")) return json({ features: first ? features : [] })
    if (url.pathname.endsWith("/search")) {
      const words = url.searchParams.get("q")!
      asked.push(words)
      return json({
        query: words,
        cut: ["chat"],
        missed: [],
        hits: !"heat pump".startsWith(words)
          ? []
          : [
              {
                kind: "chat",
                id: "s-c1",
                title: "House",
                at: 4000,
                count: 2,
                text: "The Bries **heat pump**, at 38 dB.",
                by: "bot",
                before: { by: "you", text: "Which one is quieter?" },
                after: null,
              },
              { kind: "chat", id: "s-gone", title: "Not here", at: 1, count: 1, text: "heat pump" },
              {
                kind: "meeting",
                id: "m9",
                title: "Installer call",
                at: NOW,
                count: 1,
                text: "The heat pump needs two square metres.",
                second: 760,
              },
            ],
      })
    }
    if (url.pathname.includes("/api/sessions/")) return json({ data: ROWS, session_id: "s-c1" })
    if (url.pathname.endsWith("/health")) return json({ status: "ok" })
    return json({}, 404)
  }) as typeof fetch
}

const realFetch = globalThis.fetch
const realRect = HTMLElement.prototype.getBoundingClientRect
beforeEach(async () => {
  asked.length = 0
  localStorage.clear()
  forgetPluginInfo()
  forgetReach()
  setLayout("lineup")
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0 }) as DOMRect
  await db.profiles.bulkPut([P1, P2])
  await db.conversations.bulkPut([
    chat("c1", "House"),
    chat("c2", "Heat pump readings", { profileId: "p2", updatedAt: NOW - 5000 }),
  ])
  await keepAnswer(P2.baseUrl, "meetings", "list", {
    meetings: [{ id: "m1", title: "Heat pump visit", createdAt: NOW, duration: 1920 }],
    unavailable: "",
  })
  window.history.replaceState(null, "", "/all/threads")
})
afterEach(async () => {
  globalThis.fetch = realFetch
  HTMLElement.prototype.getBoundingClientRect = realRect
  await Promise.all([db.profiles.clear(), db.conversations.clear(), db.hostAnswers.clear()])
  await Promise.all([db.sessionRows.clear(), db.sessionStates.clear(), db.roomLog.clear()])
})

function Here() {
  return <output data-here>{useLocation().pathname}</output>
}

/** The hubs as `App.tsx` mounts them: one shell, with the moves between them held above both. */
function Hubs() {
  return (
    <HubMovesContext value={useHubMoves()}>
      <Here />
      <HubShell over={<SearchOver />}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
          <Route path="/all/*" element={<LineupScreen />} />
        </Routes>
      </HubShell>
    </HubMovesContext>
  )
}
const app = () => (
  <BrowserRouter>
    <Hubs />
  </BrowserRouter>
)

const field = () => find('[role="dialog"] input[type="search"]') as HTMLInputElement | null
const options = () =>
  [...document.querySelectorAll('[role="dialog"] [role="option"]')].map((o) => o.textContent ?? "")
const here = () => find("[data-here]")?.textContent

async function ctrlK() {
  await act(async () => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true }),
    )
  })
  await until(() => field() !== null, "Search is up")
}

async function type(text: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), text)
    field()!.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

test("names come from this device, and what is inside from each host that can look", async () => {
  hosts()
  await mount(app(), async () => {
    await ctrlK()
    await type("heat pu")
    assert.ok(
      options().some((o) => o.includes("Heat pump readings")),
      "a title is found at once",
    )
    await until(
      () => options().some((o) => o.includes("Heat pump visit") && o.includes("32 min")),
      "and a kept meeting",
    )
    await until(
      () => options().some((o) => o.includes("Installer call") && o.includes("12:40")),
      "the host's words land, a meeting's with when it was said",
    )
    assert.ok(
      !options().some((o) => o.includes("Not here")),
      "a chat not on this device is left out",
    )
    assert.match(find('[aria-label="Inside"]')?.textContent ?? "", /There’s more\. Another word/)
    assert.ok(!options().some((o) => o.includes("**")), "Markdown reads as words")
    assert.match(
      find('[role="dialog"] [role="status"]')?.textContent ?? "",
      /needs a newer Gots plugin\. Only names from Scout/,
    )
    assert.deepEqual(asked, ["heat pu"], "asked once, once the typing rests")
  })
})

test("a chat opens at the words found, and Back brings the search up as it was", async () => {
  hosts()
  await mount(app(), async () => {
    await ctrlK()
    await type("heat pump")
    await until(() => options().some((o) => o.startsWith("House")), "the host's words land")
    await click(
      [...document.querySelectorAll('[role="dialog"] [role="option"]')].find((o) =>
        o.textContent?.startsWith("House"),
      ) ?? null,
    )
    await until(() => here() === "/bot/p1/threads/c1", "the chat is open")
    await until(
      () => /2 of 2/.test(find('[aria-label="Found “heat pump”"]')?.textContent ?? ""),
      "it stands on the newest place",
    )
    await click(find('[aria-label="Found “heat pump”"] [aria-label="Earlier"]'))
    assert.match(find('[aria-label="Found “heat pump”"]')?.textContent ?? "", /1 of 2/)
    assert.deepEqual(askedBefore(), ["heat pump"])
    assert.deepEqual(openedLast(), ["/bot/p1/threads/c1"])
    await click(find('[aria-label="Back to Search"]'))
    await until(() => field()?.value === "heat pump", "Search is back with its words")
    assert.equal(here(), "/all/threads")
  })
})

test("with no host in reach, a chat this device keeps is looked through here", async () => {
  hosts({ down: true })
  await db.sessionRows.bulkPut(
    ROWS.map((one, pos) => ({ session: "s-c1", set: "live" as const, id: one.id, pos, row: one })),
  )
  await mount(app(), async () => {
    await ctrlK()
    await type("quieter")
    await until(
      () => options().some((o) => o.includes("Which one is quieter?")),
      "its words are found",
    )
    await type("quiet")
    assert.ok(find('[aria-label^="Hermes, offline"]'), "typing on doesn't bring its host back")
    assert.ok(options().some((o) => o.includes("Which one is quieter?")))
  })
})

test("a room's kept log is looked through on the device", async () => {
  hosts()
  await db.conversations.put(
    chat("r1", "Renovation", { room: { members: [{ memberId: "m", displayName: "Scout" }] } }),
  )
  await db.roomLog.bulkPut([
    { roomId: "r1", seq: 1, eventId: "e1", kind: "message.user", text: "Windows first?" },
    {
      roomId: "r1",
      seq: 2,
      eventId: "e2",
      kind: "message.member",
      memberId: "m",
      text: "Yes, windows save more.",
    },
  ])
  await mount(app(), async () => {
    await ctrlK()
    await type("windows")
    await until(
      () =>
        options().some((o) => o.includes("Renovation") && o.includes("Yes, windows save more.")),
      "the newest line is the one shown",
    )
  })
})

test("a place found is gone to, and Search leaves", async () => {
  hosts()
  await mount(app(), async () => {
    await ctrlK()
    await type("routin")
    await click(document.querySelector('[role="dialog"] [role="option"]'))
    await until(() => here() === "/all/routines", "a place opens")
    await leave()
    assert.equal(field(), null)
  })
})

test("a bot's things are named once per host where its host keeps them once", () => {
  const twin = { ...hubBot(P1), id: "p3", name: "Twin" }
  const bots = [hubBot(P1), twin]
  assert.deepEqual([...readersOf(bots)], ["p1"])
  const shelf = {
    items: [{ id: "x", title: "Old houses", created_at: NOW, take: "", summary: "" }],
  }
  const lists = new Map([
    ["p1", { shelf }],
    ["p3", { shelf }],
  ]) as unknown as Parameters<typeof thingsOf>[2]
  assert.deepEqual(
    thingsOf(bots, [], lists, NOW).map((thing) => thing.to),
    ["/bot/p1/shelf/x"],
  )
})

test("a host's answer is read field by field, and a page of one thing is what was opened last", () => {
  assert.deepEqual(
    hitsIn({ hits: [{ kind: "chat" }, { kind: "else", id: "1", text: "x" }, null] }),
    [],
  )
  assert.deepEqual(hitsIn("no"), [])
  assert.equal(plainText("# Quotes\n\n- **Bries** is `quiet`"), "Quotes Bries is quiet")
  localStorage.clear()
  for (const path of [
    "/bot/a/threads/new",
    "/bot/a/threads",
    "/all/threads",
    "/bot/a/canvas/c%20d",
  ])
    noteOpened(path)
  assert.deepEqual(openedLast(), ["/bot/a/canvas/c%20d"])
})
