/**
 * The Rooms place over a faked host: the list of the rooms that seat this bot, a room's transcript
 * read from the host, a send that reaches it, the offline line, and New room only where the host can
 * make one. `useRoom` is driven alone where a room changes under it.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { useLiveQuery } from "dexie-react-hooks"
import { MemoryRouter, Route, Routes } from "react-router"

import { setLayout } from "@/lib/layout-choice"
import { db, type Profile } from "@/lib/db"
import { forgetPluginInfo } from "@/lib/plugin-info"
import { useRoom } from "@/lib/room"
import { LIFT_MS } from "@/lib/send-lift"
import { BotHubScreen } from "@/screens/bot-hub"
import { act, useState } from "react"
import { click, find, mount, settle, until, watchLifts } from "./component-kit"

// One bot at a time is what these screens show; Lineup, the default, has tests of its own.
setLayout("spotlight")

const T = Date.now()

// Each test has a host of its own, so one test's host going away is not the next one's.
let hostUrl = "https://host0.invalid/v1"

const profile = (id: string, name: string, hermesProfile: string): Profile => ({
  id,
  name,
  baseUrl: hostUrl,
  apiKey: "key",
  model: "",
  botId: id,
  hermesProfile,
  createdAt: T - 10_000,
  updatedAt: T - 10_000,
})

const MEMBERS = [
  { memberId: "m1", profile: "hermes", handle: "hermes", displayName: "Hermes" },
  { memberId: "m2", profile: "scout", handle: "scout", displayName: "Scout" },
]

const room = (id: string, title: string, members = MEMBERS) => ({
  id,
  profileId: "p1",
  hermesSessionId: `room-${id}`,
  title,
  createdAt: T - 120_000,
  updatedAt: T - 60_000,
  changedAt: 1,
  room: { id, members },
})

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  })

const PAGE = {
  room: { id: "r1", name: "Launch checklist", members: MEMBERS },
  events: [
    { seq: 1, kind: "message.user", eventId: "e1", text: "Split the checklist, please." },
    { seq: 2, kind: "message.member", eventId: "e2", memberId: "m2", text: "I'll take QA." },
  ],
  cursor: 2,
  latestSeq: 2,
  hasMore: false,
  working: false,
  activity: [],
  waiting: [],
  canStop: false,
  canSend: true,
}

const APPROVAL = {
  kind: "approval",
  memberId: "m2",
  taskId: "t1",
  generation: 0,
  requestId: "q1",
  command: "rm -rf /tmp/r1-marker",
}

/**
 * A host that seats rooms: its info, each room's page (r1 answers; any other room never does), and
 * every send it was handed. From then on, `down` fails everything, `unread` fails reads and `refuse`
 * fails sends.
 */
function host(features: string[], pages: Record<string, object> = { r1: PAGE }) {
  const sent: { room: string; body: Record<string, unknown> }[] = []
  const state = { down: false, refuse: false, unread: false }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length).split("?")[0] : ""
    if (path === "/info") return json({ features, rooms: { seatable: ["hermes", "scout"] } })
    if (state.down) throw new TypeError("Failed to fetch")
    const send = path.match(/^\/rooms\/([^/]+)\/send$/)
    if (send && init?.method === "POST") {
      sent.push({ room: send[1], body: JSON.parse(String(init.body)) })
      if (state.refuse) throw new TypeError("Failed to fetch")
      return json({ ok: true })
    }
    if (state.unread && init?.method !== "POST") throw new TypeError("Failed to fetch")
    const read = path.match(/^\/rooms\/([^/]+)$/)
    if (read && pages[read[1]]) return json(pages[read[1]])
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  return { sent, state }
}

async function seed() {
  hostUrl = `https://host${Number(/host(\d+)/.exec(hostUrl)![1]) + 1}.invalid/v1`
  await db.profiles.bulkPut([
    profile("p1", "Hermes", "hermes"),
    profile("p2", "Scout", "scout"),
    profile("p3", "Ledger", "ledger"),
  ])
  await db.conversations.bulkPut([
    {
      ...room("r1", "Launch checklist"),
      // The plugin's last look at the room, which its row says (ADR 0307).
      glance: {
        working: false,
        activity: [],
        last: { text: "I'll take QA.", memberId: "m2" },
      },
    },
    // A room that seats other bots is not this bot's.
    room("r2", "Budget", [
      { memberId: "m3", profile: "scout", handle: "scout", displayName: "Scout" },
      { memberId: "m4", profile: "ledger", handle: "ledger", displayName: "Ledger" },
    ]),
  ])
}

const at = (path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
    </Routes>
  </MemoryRouter>
)

const clear = async () => {
  await db.conversations.clear()
  await db.profiles.clear()
  await db.roomLog.clear()
  forgetPluginInfo()
}

test("Rooms lists the rooms that seat this bot, with their members, and New room", async () => {
  const realFetch = globalThis.fetch
  host(["rooms", "rooms_write"])
  await seed()
  try {
    await mount(at("/bot/p1/rooms"), async () => {
      await until(() => (find("main")?.textContent ?? "").includes("Launch checklist"), "listed")
      const page = find("main")?.textContent ?? ""
      assert.match(page, /Scout: I'll take QA\./, "the row says the last message and whose it was")
      assert.match(
        find('button[aria-label^="Room, Launch checklist"]')?.getAttribute("aria-label") ?? "",
        /Hermes, Scout/,
        "and still names its members in roster order",
      )
      assert.doesNotMatch(page, /Budget/, "a room without this bot is not listed")
      assert.ok(find('button[aria-label="New room"]'), "the host can make a room")
    })
  } finally {
    globalThis.fetch = realFetch
    await clear()
  }
})

test("a host that can't make rooms offers no New room", async () => {
  const realFetch = globalThis.fetch
  host(["rooms"])
  await seed()
  try {
    await mount(at("/bot/p1/rooms"), async () => {
      await until(() => (find("main")?.textContent ?? "").includes("Launch checklist"), "listed")
      await settle()
      assert.equal(find('button[aria-label="New room"]'), null)
    })
  } finally {
    globalThis.fetch = realFetch
    await clear()
  }
})

test("a room reads its transcript from the host, and keeps it on the device", async () => {
  const realFetch = globalThis.fetch
  const { sent } = host(["rooms", "rooms_write"])
  await seed()
  try {
    await mount(at("/bot/p1/rooms/r1"), async () => {
      await until(() => (document.body.textContent ?? "").includes("I'll take QA."), "the reply")
      const page = document.body.textContent ?? ""
      assert.match(page, /Split the checklist, please\./, "your own words")
      assert.match(page, /Scout/, "the member's name over its reply")
      assert.equal(await db.roomLog.where("roomId").equals("r1").count(), 2, "kept on the device")
      assert.ok(find('textarea[placeholder="Message the room"]'), "the room's box")
    })
    assert.equal(sent.length, 0, "nothing is sent unasked")
  } finally {
    globalThis.fetch = realFetch
    await clear()
  }
})

test("a room that left this device takes the reader back", async () => {
  const realFetch = globalThis.fetch
  host(["rooms", "rooms_write"])
  await seed()
  try {
    await mount(at("/bot/p1/rooms/gone"), async () => {
      await settle()
      await settle()
      assert.ok(!(find("main")?.textContent ?? "").includes("Message the room"))
    })
  } finally {
    globalThis.fetch = realFetch
    await clear()
  }
})

async function typeInto(input: Element | null, text: string) {
  assert.ok(input instanceof HTMLTextAreaElement)
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

test("a send reaches the room, and a read that fails after it says the host is away", async () => {
  const realFetch = globalThis.fetch
  const { sent, state } = host(["rooms", "rooms_write"])
  await seed()
  try {
    await mount(at("/bot/p1/rooms/r1"), async () => {
      await until(() => (document.body.textContent ?? "").includes("I'll take QA."), "the reply")
      await typeInto(find('textarea[placeholder="Message the room"]'), "QA first, then copy.")
      // The send lands, and the read it makes after it fails: the host went away.
      state.unread = true
      await click(find('button[aria-label="Send"]'))
      await until(() => sent.length === 1, "the send")
      await until(
        () => (document.body.textContent ?? "").includes("Can’t reach this room’s host."),
        "the offline line after a good read",
      )
      assert.equal(sent[0].room, "r1")
      assert.equal(sent[0].body.text, "QA first, then copy.")
      assert.equal(find('textarea[placeholder="Message the room"]'), null, "no box while away")
      assert.match(document.body.textContent ?? "", /I'll take QA\./, "what it holds stays drawn")
    })
  } finally {
    globalThis.fetch = realFetch
    await clear()
  }
})

test("a room message lifts from the box once", async () => {
  const realFetch = globalThis.fetch
  const said = "QA first, then copy."
  const pages: Record<string, object> = { r1: PAGE }
  const { sent } = host(["rooms", "rooms_write"], pages)
  await seed()
  const watch = watchLifts()
  try {
    await mount(at("/bot/p1/rooms/r1"), async () => {
      await until(() => (document.body.textContent ?? "").includes("I'll take QA."), "the reply")
      assert.deepEqual(watch.lifts, [], "the transcript it opens on keeps still")
      await typeInto(find('textarea[placeholder="Message the room"]'), said)
      pages.r1 = {
        ...PAGE,
        events: [{ seq: 3, kind: "message.user", eventId: "e3", text: said }],
        cursor: 3,
        latestSeq: 3,
      }
      await click(find('button[aria-label="Send"]'))
      await until(() => sent.length === 1, "the send")
      await until(
        () => (find("[data-room-log]")?.textContent ?? "").includes(said),
        "the message is drawn once the host has it",
      )
      await settle()
      assert.deepEqual(watch.lifts, [{ words: said, ms: LIFT_MS }])
    })
  } finally {
    watch.restore()
    globalThis.fetch = realFetch
    await clear()
  }
})

test("New room on a host that can't make rooms leaves for the list", async () => {
  const realFetch = globalThis.fetch
  host(["rooms"])
  await seed()
  try {
    await mount(at("/bot/p1/rooms/new"), async () => {
      for (let i = 0; i < 5; i += 1) await settle()
      assert.equal(find('textarea[placeholder="Say what the room is for"]'), null)
    })
  } finally {
    globalThis.fetch = realFetch
    await clear()
  }
})

/** `useRoom` over one room or another, switched by a button, drawing what a screen would. */
function Switching({ send }: { send?: string }) {
  const [id, setId] = useState("r1")
  const chat = useLiveQuery(() => db.conversations.get(id), [id])
  const [link] = useState(() => ({ baseUrl: hostUrl, apiKey: "key" }))
  const room = useRoom(chat, link)
  const ask = room.live.waiting.find((w) => w.kind === "approval")
  return (
    <div>
      <p data-asks>{ask && "command" in ask ? ask.command : ""}</p>
      <p data-names>{room.live.members.map((m) => m.displayName).join(", ")}</p>
      <button type="button" onClick={() => setId("r2")}>
        Other room
      </button>
      {send && (
        <button type="button" onClick={() => void room.send(send).catch(() => undefined)}>
          Send it
        </button>
      )}
    </div>
  )
}

test("a room's reading never draws in the next room, and its failed send isn't replayed there", async () => {
  const realFetch = globalThis.fetch
  const { sent, state } = host(["rooms", "rooms_write"], {
    r1: { ...PAGE, waiting: [APPROVAL] },
  })
  await seed()
  try {
    await mount(<Switching send="Same words" />, async () => {
      await until(() => find("[data-asks]")?.textContent === APPROVAL.command, "r1's approval")
      state.refuse = true
      await click(
        [...document.querySelectorAll("button")].find((b) => b.textContent === "Send it")!,
      )
      await until(() => sent.length === 1, "r1's failed send")
      await click(
        [...document.querySelectorAll("button")].find((b) => b.textContent === "Other room")!,
      )
      await settle()
      // r2's read never answers, so nothing of r1's reading may stand in for it.
      assert.equal(find("[data-asks]")?.textContent, "", "r1's approval is not in r2")
      assert.equal(find("[data-names]")?.textContent, "Scout, Ledger", "r2's own roster")
      await click(
        [...document.querySelectorAll("button")].find((b) => b.textContent === "Send it")!,
      )
      await until(() => sent.length === 2, "r2's send")
      assert.equal(sent[1].room, "r2")
      assert.notEqual(sent[1].body.event_id, sent[0].body.event_id, "a new message in r2")
    })
  } finally {
    globalThis.fetch = realFetch
    await clear()
  }
})
