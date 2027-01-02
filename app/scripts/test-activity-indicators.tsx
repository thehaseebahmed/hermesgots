/**
 * In-app indicators for runs that end elsewhere: another bot's unread finished run shows on the face
 * and in Roster, and this bot's unread threads and code sessions show on the menu, places and Code.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { setLayout } from "@/lib/layout-choice"
import { db, type Conversation, type Profile } from "@/lib/db"
import { getSettings, saveSettings } from "@/lib/device-settings"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, settle, until } from "./component-kit"

// One bot at a time is what these screens show; Lineup, the default, has tests of its own.
setLayout("spotlight")

const T = Date.now()
const HOUR = 3_600_000

const profile = (id: string, name: string, createdAt: number): Profile => ({
  id,
  name,
  baseUrl: `https://${id}.invalid/v1`,
  apiKey: "key-" + id,
  model: "",
  botId: id,
  createdAt,
  updatedAt: createdAt,
})

const chat = (id: string, profileId: string, over: Partial<Conversation> = {}): Conversation => ({
  id,
  profileId,
  hermesSessionId: `s-${id}`,
  title: id,
  createdAt: T - 3 * HOUR,
  updatedAt: T - 2 * HOUR,
  changedAt: T - 2 * HOUR,
  readAt: T - 2 * HOUR,
  ...over,
})

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  })

/** A host map: each bot's `/health` and `/runs/live`, and a hanging read for everything else. */
function hosts(live: Record<string, unknown>) {
  return (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname === "/health") return json({ ok: true })
    if (url.pathname.endsWith("/runs/live")) {
      const host = url.host.split(".")[0]
      return json(live[host] ?? {})
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
}

async function openHub(path: string, body: () => Promise<void>) {
  await mount(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    body,
  )
}

async function openRoster(face: Element | null) {
  assert.ok(face, "the face is on screen")
  face.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
  await settle()
}

test("this bot's unread thread and code session count on the menu and mark their More destinations", async () => {
  const realFetch = globalThis.fetch
  const { botPlaceOrders, botPlacePinCounts } = await getSettings()
  const threadRuns = hosts({
    p1: { ended: { "s-side": T - 60_000, "s-work": T - 60_000 } },
  })
  globalThis.fetch = (input, init) =>
    new URL(String(input)).pathname === "/api/jobs"
      ? Promise.resolve(json({ jobs: [{ id: "brief", enabled: true, last_status: "error" }] }))
      : threadRuns(input, init)
  try {
    await db.profiles.clear()
    await db.conversations.clear()
    await db.profiles.put(profile("p1", "Hermes", 1))
    await db.conversations.bulkPut([chat("side", "p1"), chat("work", "p1", { projectId: "gots" })])
    await openHub("/bot/p1/chat", async () => {
      await until(
        () => Boolean(find('button[aria-label="Menu, 2 unread"]')),
        "the menu button counts the unread runs",
      )
      const menu = find('button[aria-label="Menu, 2 unread"]')
      assert.equal(menu?.parentElement?.textContent, "2", "and wears the count")
      await click(find('nav[aria-label="Places"] button[aria-label^="More"]'))
      const panel = find("#places-expanded-dock")!
      assert.ok(panel.querySelector('[aria-label="Threads: 1 unread"]'))
      assert.ok(panel.querySelector('[aria-label="Code: 1 unread"]'))
      await until(
        () => Boolean(panel.querySelector('[aria-label="Routines: 1 failing"]')),
        "the live routine failure appears in More",
      )
      assert.deepEqual(
        [...panel.querySelectorAll("[data-more-place]")].map((row) =>
          row.getAttribute("data-more-place"),
        ),
        ["routines", "threads", "code", "shelf", "projects", "rooms", "market"],
        "failing places come first, then unread, then the quiet places",
      )
      await click(find('button[aria-label="Edit places"]'))
      await click(find('button[aria-label="Pin Code"]'))
      assert.ok(find('[data-quick-place="code"]'), "pinning updates the live phone dock")
      assert.ok(
        (await getSettings()).botPlaceOrders?.p1?.slice(0, 4).includes("code"),
        "the shortcut is stored for this bot",
      )
    })
  } finally {
    await saveSettings({ botPlaceOrders, botPlacePinCounts })
    globalThis.fetch = realFetch
    await db.profiles.clear()
    await db.conversations.clear()
  }
})

test("an open thread counts unread work elsewhere on its Back button", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = hosts({
    p1: { ended: { "s-open": T - 60_000, "s-work": T - 60_000, "s-resolved": T - 60_000 } },
  })
  try {
    await db.profiles.clear()
    await db.conversations.clear()
    await db.profiles.put(profile("p1", "Hermes", 1))
    await db.conversations.bulkPut([
      chat("open", "p1"),
      chat("work", "p1", { projectId: "gots" }),
      chat("resolved", "p1", { projectId: "gots", resolvedAt: T - 90_000 }),
    ])
    await openHub("/bot/p1/threads/open", async () => {
      await until(
        () =>
          Boolean(
            find('button[aria-label="Back to Main chat"]')?.parentElement?.textContent?.includes(
              "1",
            ),
          ),
        "the thread bar counts unread work in the other session",
      )
      const back = find('button[aria-label="Back to Main chat"]')
      assert.equal(
        back?.parentElement?.querySelector("span.h-5")?.textContent,
        "1",
        "and wears the count on Back",
      )
      assert.match(
        back?.parentElement?.querySelector('[role="status"]')?.textContent ?? "",
        /1 new elsewhere/,
        "announced for screen readers",
      )
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    await db.conversations.clear()
  }
})

test("another bot with an unread finished run counts on the face and reads unread in Roster", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = hosts({
    p1: {},
    p2: { ended: { "s-scout": T - 60_000 } },
  })
  try {
    await db.profiles.clear()
    await db.conversations.clear()
    await db.profiles.bulkPut([profile("p1", "Hermes", 1), profile("p2", "Scout", 2)])
    await db.conversations.put(chat("scout", "p2"))
    await openHub("/bot/p1/chat", async () => {
      await until(
        () =>
          /other bot needs you or has news/.test(
            find('button[aria-label^="Hermes,"]')?.getAttribute("aria-label") ?? "",
          ),
        "the face counts the bot with news",
      )
      const face = find('button[aria-label^="Hermes,"]')
      assert.match(face?.getAttribute("aria-label") ?? "", /1 other bot needs you or has news/)
      assert.equal(face?.querySelector("span.h-5")?.textContent, "1", "the face wears the count")
      await openRoster(face)
      const roster = find('[role="dialog"][aria-label="Switch bots"]')
      assert.match(roster?.textContent ?? "", /1 unread/, "Roster row says what is unread")
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    await db.conversations.clear()
  }
})

test("a room's unread run counts for the bot it seats, not the one that carried the record", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = hosts({ shared: { ended: { "s-room": T - 60_000 } } })
  try {
    await db.profiles.clear()
    await db.conversations.clear()
    await db.profiles.bulkPut([
      {
        ...profile("p1", "Hermes", 1),
        hermesProfile: "hermes",
        baseUrl: "https://shared.invalid/v1",
      },
      {
        ...profile("p2", "Scout", 2),
        hermesProfile: "scout",
        baseUrl: "https://shared.invalid/v1",
      },
    ])
    await db.conversations.put(
      chat("room", "p1", {
        hermesSessionId: "s-room",
        room: { members: [{ profile: "scout" }] },
      }),
    )
    await openHub("/bot/p1/chat", async () => {
      await until(
        () =>
          /1 other bot needs you or has news/.test(
            find('button[aria-label^="Hermes,"]')?.getAttribute("aria-label") ?? "",
          ),
        "the seated bot has the room's news",
      )
      assert.ok(find('button[aria-label="Menu"]'), "the bot that is not seated counts nothing")
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    await db.conversations.clear()
  }
})

test("the desktop and tablet rows wear the dot for a place with unread runs", async () => {
  const realFetch = globalThis.fetch
  const rect = Element.prototype.getBoundingClientRect
  const old = await db.settings.get("device")
  globalThis.fetch = hosts({ p1: { ended: { "s-side": T - 60_000, "s-work": T - 60_000 } } })
  try {
    await db.profiles.clear()
    await db.conversations.clear()
    await db.settings.delete("device")
    await db.profiles.put(profile("p1", "Hermes", 1))
    await db.conversations.bulkPut([chat("side", "p1"), chat("work", "p1", { projectId: "gots" })])
    await saveSettings({
      placeOrder: [
        "threads",
        "code",
        "chat",
        "canvas",
        "research",
        "meetings",
        "shelf",
        "projects",
        "routines",
        "rooms",
      ],
    })
    for (const width of [1400, 1100]) {
      Element.prototype.getBoundingClientRect = function () {
        return {
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          right: width,
          bottom: 900,
          width,
          height: 900,
          toJSON: () => ({}),
        } as DOMRect
      }
      await openHub("/bot/p1/chat", async () => {
        await until(
          () =>
            [...document.querySelectorAll('nav[aria-label="Places"] button')].some(
              (button) =>
                (button.getAttribute("aria-label")?.startsWith("Threads") ||
                  button.textContent?.includes("Threads")) &&
                (width < 1280 || button.textContent?.includes("1 unread")) &&
                Boolean(button.querySelector("span.bg-info")),
            ),
          `the ${width} px row shows the Threads unread dot`,
        )
      })
    }
  } finally {
    Element.prototype.getBoundingClientRect = rect
    if (old) await db.settings.put(old)
    else await db.settings.delete("device")
    globalThis.fetch = realFetch
    await db.profiles.clear()
    await db.conversations.clear()
  }
})
