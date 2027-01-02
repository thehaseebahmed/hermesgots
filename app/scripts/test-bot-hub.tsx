/**
 * The hub with real bots: it opens on the bot in the address, a hold on the face (or the menu key)
 * opens Roster, a pick there switches bots, and a tap on the face opens the bot's profile. Chat,
 * Threads and the whole shell are there: Places, More and Search.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"
import {
  BrowserRouter,
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
} from "react-router"

import { setLayout } from "@/lib/layout-choice"
import { db, type Conversation, type Profile } from "@/lib/db"
import { answerKey } from "@/lib/host-answers"
import { mediaKey } from "@/lib/media-key"
import { SETUP_PROMPT } from "@/lib/browse"
import { saveSettings } from "@/lib/device-settings"
import { defaultFace, faceOf } from "@/lib/face"
import { faceType } from "@/lib/new-face"
import { hubBot, visitBot } from "@/lib/hub-bots"
import { DEFAULT_PLACE_ORDER, type HubPlaceId } from "@/lib/place-order"
import { moveNavigationPlace } from "@/lib/places-navigation"
import { answerBackPress } from "@/lib/native"
import { closeSearch, searchNow } from "@/lib/search-open"
import { BotHubScreen } from "@/screens/bot-hub"
import { LineupScreen } from "@/screens/lineup-hub"
import {
  absent,
  click,
  find,
  installViewTransitions,
  leave,
  mount,
  settle,
  until,
} from "./component-kit"

// One bot at a time is what these screens show; Lineup, the default, has tests of its own.
setLayout("spotlight")

/** Opens Roster the way a keyboard does: the menu key on the face, which a long press matches. */
async function openRoster(face: Element | null) {
  assert.ok(face, "the face is on screen")
  await act(async () => {
    face.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
  })
  await settle()
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })

const profile = (id: string, name: string, createdAt: number): Profile => ({
  id,
  name,
  baseUrl: `https://${id}.invalid/v1`,
  apiKey: "",
  model: "",
  botId: id,
  createdAt,
  updatedAt: createdAt,
})

// Hosts that never answer, so a test doesn't wait on the network.
globalThis.fetch = () => new Response(JSON.stringify({ error: "not found" }), { status: 404 })

test("switches bots from Roster on a phone", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1), profile("p2", "Scout", 2)])
  await mount(
    // No layout here, so the hub measures 0 px wide and draws a phone.
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      assert.ok(find('textarea[aria-label="Message Hermes"]'), "Hermes's chat is open")
      assert.ok(find('nav[aria-label="Places"]'), "the row of places is there")
      assert.ok(find('[aria-label="Search Hermes"]'), "so is search")
      assert.equal(
        find('[data-live-pill="idle"]')?.textContent,
        "Hermes",
        "the status pill shows the bot's name while it is idle",
      )
      const face = find('[aria-label^="Hermes,"]')
      assert.match(face?.getAttribute("aria-label") ?? "", /Tap for its profile\. Hold/)
      await openRoster(face)
      assert.ok(find('[role="dialog"][aria-label="Switch bots"]'), "Roster opens")
      const fold = find(".status-pill-away")
      assert.ok(fold?.hasAttribute("data-away"), "Roster folds the status pill away")
      assert.ok(fold?.hasAttribute("inert"), "the folded pill takes no press")
      const dialog = find('[role="dialog"][aria-label="Switch bots"]')
      const words = [...(dialog?.querySelectorAll("button") ?? [])].map((b) => b.textContent)
      assert.ok(!words.includes("Profile"), "Roster has no Profile button")
      assert.doesNotMatch(
        dialog?.textContent ?? "",
        /You're with/,
        "nor a second copy of the bot's name",
      )
      assert.ok(!words.includes("Manage"), "Manage isn't built yet")
      await click(find('[data-bot-id="p2"]'))
      await settle()
      assert.ok(find('textarea[aria-label="Message Scout"]'), "Scout's chat is open")
      await leave()
      absent('[role="dialog"][aria-label="Switch bots"]', "Roster closes on a pick")
    },
  )
  await db.profiles.clear()
})

test("the phone status pill shows the bot's name on every destination home", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  for (const page of ["canvas", "research", "meetings", "shelf"]) {
    await mount(
      <MemoryRouter initialEntries={[`/bot/p1/${page}`]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        assert.ok(find('[aria-label^="Hermes,"]'), `${page} draws the bot's face`)
        assert.equal(
          find('[data-live-pill="idle"]')?.textContent,
          "Hermes",
          `${page} shows the bot's name under the coin`,
        )
        assert.match(
          find(".m-page")?.getAttribute("class") ?? "",
          /pt-\[calc\(var\(--safe-top\)\+118px\)\]/,
          `${page} clears the status pill`,
        )
      },
    )
    await leave()
  }
  await db.profiles.clear()
})

/** Writes how the address last changed, so a test can tell a push from a replace. */
function NavigationType() {
  return <output data-nav={useNavigationType()} />
}

function Path() {
  return <output data-path>{useLocation().pathname}</output>
}

function FullAddress() {
  const place = useLocation()
  return <output data-full-address>{place.pathname + place.search}</output>
}

/** A phone's system back, as the router receives it. */
function StepBack() {
  const navigate = useNavigate()
  return (
    <button type="button" data-step-back onClick={() => navigate(-1)}>
      Step back
    </button>
  )
}

/** Browser Back and Forward controls over the real history, as the browser's own buttons drive it. */
function HistoryControls() {
  const navigate = useNavigate()
  return (
    <>
      <button type="button" data-history-back onClick={() => navigate(-1)}>
        History back
      </button>
      <button type="button" data-history-forward onClick={() => navigate(1)}>
        History forward
      </button>
    </>
  )
}

test("a switch replaces the address, so back leaves the app rather than stepping bots", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1), profile("p2", "Scout", 2)])
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <NavigationType />
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await openRoster(find('[aria-label^="Hermes,"]'))
      await click(find('[data-bot-id="p2"]'))
      await settle()
      assert.ok(find('textarea[aria-label="Message Scout"]'), "Scout's chat is open")
      assert.equal(find("[data-nav]")?.getAttribute("data-nav"), "REPLACE")
    },
  )
  await db.profiles.clear()
})

test("each sidebar place goes on top of the page it was tapped on, Chat too", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <NavigationType />
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      await click(find('nav[aria-label="Places"] button[aria-label="Canvas"]'))
      assert.equal(find("main h1")?.textContent, "Canvas", "the built Canvas place opened")
      assert.doesNotMatch(find("main")?.textContent ?? "", /not in this build/)
      assert.equal(find("[data-nav]")?.getAttribute("data-nav"), "PUSH", "pushed over Chat")
      absent('textarea[aria-label="Message Hermes"]', "no box on a page that isn't Chat")
      await click(find('nav[aria-label="Places"] button[aria-label="Research"]'))
      assert.match(find("main")?.textContent ?? "", /Research/)
      assert.equal(find("[data-nav]")?.getAttribute("data-nav"), "PUSH")
      await click(find('nav[aria-label="Places"] button[aria-label="Chat"]'))
      await settle()
      assert.ok(find('textarea[aria-label="Message Hermes"]'), "back on Hermes's chat")
      assert.equal(find("[data-nav]")?.getAttribute("data-nav"), "PUSH", "as a visit, so Back is Research")
    },
  )
  await db.profiles.clear()
})

async function openMorePlace(id: string) {
  await click(find('nav[aria-label="Places"] button[aria-label^="More"]'))
  await click(find(`[data-more-place="${id}"]`))
  await settle()
}

test("the phone keeps every destination in Places, not the thread drawer", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Routes><Route path="/bot/:botId/*" element={<BotHubScreen />} /></Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        const bar = find('nav[aria-label="Places"]')!
        assert.deepEqual([...bar.querySelectorAll("button")].map(b => b.getAttribute("aria-label")), [
          "Chat", "Canvas", "Research", "Meetings", "More",
        ])
        await click(find('button[aria-label^="Menu"]'))
        const menu = find('aside[aria-label="Menu"]')!
        assert.ok(menu)
        assert.equal(menu.querySelector('[aria-label="Workshop"]'), null)
        assert.equal(menu.querySelector('nav[aria-label="Places"]'), null)
        assert.equal(menu.querySelector('input[type="search"], [role="searchbox"]'), null)
        assert.ok(menu.querySelector('button[aria-label="Search"]'), "the menu offers Search")
        await act(async () => {
          menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
        })
        await leave()
        await openMorePlace("rooms")
        assert.match(find("main")?.textContent ?? "", /^Rooms/)
        assert.ok(find('nav[aria-label="Places"]'), "a More destination keeps the dock")
      },
    )
  } finally {
    await db.profiles.clear()
  }
})

test("Search in the phone menu closes it and opens Search", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Routes><Route path="/bot/:botId/*" element={<BotHubScreen />} /></Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await click(find('button[aria-label^="Menu"]'))
        const search = find('aside[aria-label="Menu"] button[aria-label="Search"]')
        assert.ok(search, "the phone menu has a Search ghost button")
        await click(search)
        await until(() => !find('aside[aria-label="Menu"]'), "the menu closes")
        assert.equal(searchNow().shown, true, "Search opens over the page")
        closeSearch()
      },
    )
  } finally {
    await db.profiles.clear()
  }
})

test("a host that doesn't answer reads as Offline, with no last-seen time made up", () => {
  assert.equal(hubBot(profile("p1", "Hermes", 1), false).status, "Offline")
  assert.equal(hubBot(profile("p1", "Hermes", 1), true).status, undefined)
})

/** The hub on Hermes, with Roster's New bot pressed. */
function newBotHub() {
  return (
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>
  )
}

test("New bot makes a bot on one of your linked hosts", async () => {
  const keyed = (p: Profile) => ({ ...p, apiKey: "k" })
  await db.profiles.bulkPut([
    keyed({ ...profile("p1", "Hermes", 1), face: defaultFace("host:https://p3.invalid/p/researcher") }),
    keyed({ ...profile("p2", "Scout", 2), baseUrl: "https://p1.invalid/p/scout/v1" }),
    keyed({ ...profile("p3", "Ada", 3), hostId: "host-3" }),
  ])
  localStorage.setItem(
    "gots-next:sync-server",
    JSON.stringify({ url: "https://p3.invalid", key: "k", group: "group-1" }),
  )
  const asked: { url: string; body: unknown }[] = []
  const docs = new Map<string, { etag: string; data: Record<string, unknown> }>()
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/api/plugins/gots/profiles")) {
      asked.push({ url, body: JSON.parse(String(init.body)) })
      return new Response(
        JSON.stringify({
          name: "researcher",
          linked: true,
          base_url: "https://p3.invalid/p/researcher",
          api_key: "new-key",
        }),
      )
    }
    if (url.includes("/sync/docs/")) {
      const doc = decodeURIComponent(url.split("/sync/docs/")[1])
      if (method === "GET") {
        const held = docs.get(doc)
        return held ? json(held) : new Response(null, { status: 404 })
      }
      if (method === "POST" || method === "PUT") {
        const body = JSON.parse(String(init?.body ?? "{}"))
        const etag = `e${docs.size + 1}`
        docs.set(doc, { etag, data: body.data })
        return json({ etag })
      }
      if (method === "DELETE") return new Response(null, { status: 204 })
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  try {
    await mount(newBotHub(), async () => {
      await openRoster(find('[aria-label^="Hermes,"]'))
      await click(find("[data-new-bot]"))
      await settle()
      const sheet = find('[role="dialog"][aria-label="New bot"]')
      assert.ok(sheet, "New bot opens")
      assert.doesNotMatch(sheet?.textContent ?? "", /npx|Run this/, "no bot is linked on its own")
      const hosts = [...document.querySelectorAll('[role="radio"]')].map((one) => one.textContent)
      assert.deepEqual(hosts, ["p1.invalid", "p3.invalid"], "one row a host, not a bot")
      const name = sheet!.querySelector("input") as HTMLInputElement
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          name,
          "researcher",
        )
        name.dispatchEvent(new Event("input", { bubbles: true }))
      })
      await click(find('[role="radio"]:nth-of-type(2)'))
      await act(async () => {
        find('[role="dialog"] form')!.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        )
      })
      await settle()
      assert.deepEqual(asked, [
        { url: "https://p3.invalid/api/plugins/gots/profiles", body: { name: "researcher" } },
      ])
      for (
        let tries = 0;
        tries < 100 && !(await db.profiles.get("host:https://p3.invalid/p/researcher"));
        tries += 1
      ) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 10))
        })
      }
      assert.equal(find('[role="alert"]'), null, "no error alert is shown")
      const saved = await db.profiles.get("host:https://p3.invalid/p/researcher")
      assert.ok(saved, "the new bot row is saved locally")
      assert.equal(saved.baseUrl, "https://p3.invalid/p/researcher/v1")
      assert.equal(saved.apiKey, "new-key")
      assert.equal(saved.name, "researcher")
      assert.equal(saved.hermesProfile, "researcher")
      assert.equal(saved.hostId, "host-3")
      assert.ok(saved.face, "the coin is reserved and saved with the bot row")
      const others = (await db.profiles.toArray()).filter(one => one.id !== saved.id)
      assert.ok(others.every(one => faceType(faceOf(one.face, one.id)) !== faceType(saved.face!)), "not the same coin as an existing bot")
      const bots = docs.get("bots")?.data as Record<string, { value?: { name?: string; face?: unknown } }> | undefined
      assert.equal(bots?.[saved.id]?.value?.name, "researcher", "the bots document gets the row")
      assert.deepEqual(bots?.[saved.id]?.value?.face, saved.face, "the exact reserved face syncs to other devices")
    })
  } finally {
    globalThis.fetch = realFetch
    localStorage.removeItem("gots-next:sync-server")
    await db.profiles.clear()
  }
})

test("with no linked host, New bot shows how to link one", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  await mount(newBotHub(), async () => {
    await openRoster(find('[aria-label^="Hermes,"]'))
    await click(find("[data-new-bot]"))
    await settle()
    assert.ok(find('[role="dialog"][aria-label="Link a host"]'), "it offers to link a host")
  })
  await db.profiles.clear()
})

const chat = (id: string, fields: Record<string, unknown>) => ({
  id,
  profileId: "p1",
  hermesSessionId: `gots-${id}`,
  title: "New chat",
  // Something was said in it, so it is a row.
  createdAt: Date.now() - 120_000,
  updatedAt: Date.now() - 60_000,
  changedAt: 1,
  ...fields,
})

test("a nav destination fades through and a drill-down keeps its slide", async () => {
  await saveSettings({ todayUnfolded: true })
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  await db.conversations.bulkPut([chat("car", { title: "Car insurance renewal" })])
  const root = document.documentElement
  const vt = installViewTransitions()
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await click(find('nav[aria-label="Places"] button[aria-label="Canvas"]'))
        assert.equal(root.dataset.page, "top", "a nav destination fades through")
        await openMorePlace("threads")
        await click(find('button[aria-label^="Chat, Car insurance renewal"]'))
        assert.equal(root.dataset.page, "forward", "a drill-down keeps its forward slide")
      },
    )
    await vt.endAll()
    delete root.dataset.page
    const before = vt.started
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await click(find('button[aria-label^="Menu"]'))
        await click([...document.querySelectorAll('aside[aria-label="Menu"] button')].find(b => b.textContent?.includes("Car insurance renewal")) ?? null)
        assert.equal(root.dataset.page, undefined, "the drawer path leaves the flag alone")
        assert.equal(vt.started, before, "the drawer path starts no transition")
      },
    )
  } finally {
    vt.restore()
    delete root.dataset.page
    root.style.removeProperty("--page-dir")
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("tabs and the bot switch slide in unison", async () => {
  await db.profiles.bulkPut([profile("ta", "Hermes", 1), profile("tb", "Scout", 2)])
  const root = document.documentElement
  const vt = installViewTransitions()
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/ta/profile"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        const upcoming = [
          ...document.querySelectorAll(
            '[role="tablist"][aria-label="Profile sections"] [role="tab"]',
          ),
        ].find((tab) => tab.textContent?.startsWith("Upcoming"))
        await click(upcoming ?? null)
        assert.equal(root.dataset.swap, "tabs", "a profile tab slides the body laterally")
        assert.equal(root.style.getPropertyValue("--swap-dir"), "1", "in the tab order's direction")
        const named = document.querySelector(".m-tab")
        assert.ok(named, "the tab body carries the swap name")
        if (!named) return
        assert.ok(
          named.closest("main") && named.classList.contains("flex-col"),
          "the named element is the profile tab body inside the page",
        )
        assert.ok(!named.closest('[role="tablist"]'), "not the tab pill itself")
        await vt.endAll()
        assert.equal(root.dataset.swap, undefined, "the swap flag resets when the transition ends")
        assert.equal(document.querySelector(".m-tab"), null, "and the body name is removed")
      },
    )

    await mount(
      <MemoryRouter initialEntries={["/bot/ta/chat"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await openRoster(find('[aria-label^="Hermes,"]'))
        await click(find('[data-bot-id="tb"]'))
        assert.equal(root.dataset.swap, "bot", "a bot switch fades the list and page through")
        absent('[role="dialog"][aria-label="Switch bots"]', "Roster leaves the tap to the switch")
        assert.ok(
          !(find("main")?.innerHTML ?? "").includes("animate-in"),
          "the new page does not run its own mount fade behind the switch",
        )
        assert.equal(
          root.style.getPropertyValue("--swap-dir"),
          "",
          "a bot switch has no lateral direction",
        )
        await vt.endAll()
        assert.equal(root.dataset.swap, undefined, "the bot swap flag resets when it ends")
        await settle()
        await openRoster(find('[aria-label^="Scout,"]'))
        await click(find('[data-bot-id="ta"]'))
        assert.equal(
          root.style.getPropertyValue("--swap-dir"),
          "",
          "a switch back still has no lateral direction",
        )
        await vt.endAll()
      },
    )
  } finally {
    vt.restore()
    delete root.dataset.swap
    root.style.removeProperty("--swap-dir")
    await db.profiles.clear()
  }
})

test("Roster's order lists bots and Alt+1 opens its first bot, not created-at or name order", async () => {
  await db.profiles.bulkPut([
    profile("a", "Ant", 1),
    profile("c", "Cat", 2),
    profile("b", "Bee", 3),
    profile("d", "Dog", 4),
  ])
  visitBot("d")
  visitBot("b")
  const root = document.documentElement
  const vt = installViewTransitions()
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/b/chat"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await openRoster(find('[aria-label^="Bee,"]'))
        const rows = [...document.querySelectorAll("[data-bot-id]")].map((el) =>
          el.getAttribute("data-bot-id"),
        )
        assert.deepEqual(
          rows,
          ["d", "a", "c"],
          "Roster lists the recent bot first, then the rest by name",
        )
        await click(find('[data-bot-id="d"]'))
        assert.equal(
          root.style.getPropertyValue("--swap-dir"),
          "",
          "the switch has no direction, whichever row was picked",
        )
        await vt.endAll()
      },
    )
  } finally {
    vt.restore()
    delete root.dataset.swap
    root.style.removeProperty("--swap-dir")
    await db.profiles.clear()
  }
})

test("Alt+1 opens the first bot in Roster's order", async () => {
  await db.profiles.bulkPut([
    profile("a", "Ant", 1),
    profile("c", "Cat", 2),
    profile("b", "Bee", 3),
    profile("d", "Dog", 4),
  ])
  visitBot("d")
  visitBot("b")
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      width: 1400,
      height: 900,
      top: 0,
      left: 0,
      right: 1400,
      bottom: 900,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/b/chat"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await act(async () => {
          window.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "1",
              code: "Digit1",
              altKey: true,
              bubbles: true,
              cancelable: true,
            }),
          )
        })
        await settle()
        assert.ok(
          find('textarea[aria-label="Message Dog"]'),
          "Alt+1 opens Dog, first in Roster's recent-first order",
        )
      },
    )
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.profiles.clear()
  }
})

test("a canvas card opens with forward motion", async () => {
  const canvas = {
    id: "c1",
    title: "Plant log",
    session_id: "s1",
    chat_id: "",
    version: 3,
    pinned: false,
    archived: false,
    vault: false,
    mark: "leaf",
    builds: true,
    foreign: false,
    at: Date.now() - 5 * 60_000,
    docs_at: 0,
    has_widget: false,
    widget: null,
  }
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://canvas-morph.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    if (path === "/info") return new Response(JSON.stringify({ features: ["canvas"] }))
    if (path === "/canvases") return new Response(JSON.stringify({ canvases: [canvas] }))
    if (path.startsWith("/canvases/"))
      return new Response(
        JSON.stringify({
          canvas: { ...canvas, html: "<p>Ok</p>", tools: [], grants: [] },
          builds: [],
        }),
      )
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  const root = document.documentElement
  const vt = installViewTransitions()
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/canvas"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(
          () =>
            [...document.querySelectorAll('section[aria-label="Canvases"] button')].some((b) =>
              b.textContent?.includes("Plant log"),
            ),
          "the canvas card draws",
        )
        const card =
          [...document.querySelectorAll('section[aria-label="Canvases"] button')].find((b) =>
            b.textContent?.includes("Plant log"),
          ) ?? null
        assert.ok(card && !card.classList.contains("m-morph"), "the canvas card is a plain card")
        await click(card)
        assert.equal(root.dataset.page, "forward", "a card opens forward")
        assert.equal(root.style.getPropertyValue("--page-dir"), "1", "forward moves in from the right")
        await vt.endAll()
        await click(find('button[aria-label="Back to Canvas"]'))
        assert.equal(root.dataset.page, "back", "Back keeps the backward slide")
      },
    )
  } finally {
    vt.restore()
    delete root.dataset.page
    root.style.removeProperty("--page-dir")
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})


test("a sidebar thread steps straight back to Main chat, with no unvisited list", async () => {
  await saveSettings({ todayUnfolded: true })
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  await db.conversations.bulkPut([chat("car", { title: "Car insurance renewal" })])
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <NavigationType />
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      await click(find('button[aria-label^="Menu"]'))
      const row = [...document.querySelectorAll('aside[aria-label="Menu"] button')].find((b) =>
        b.textContent?.includes("Car insurance renewal"),
      )
      await click(row ?? null)
      await settle()
      assert.match(find("h2")?.textContent ?? "", /Car insurance renewal/, "the thread opens")
      assert.equal(find("[data-nav]")?.getAttribute("data-nav"), "PUSH", "pushed over Chat")
      await click(find('button[aria-label="Back to Main chat"]'))
      await settle()
      assert.ok(find('textarea[aria-label="Message Hermes"]'), "Chat opens, not the thread")
      absent("h2", "with no thread's header")
      assert.equal(find("[data-nav]")?.getAttribute("data-nav"), "POP", "by going back")
    },
  )
  await db.conversations.clear()
  await db.profiles.clear()
})

test("Chat opens on the first press after a thread was opened over Threads", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  await db.conversations.bulkPut([chat("car", { title: "Car insurance renewal" })])
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <NavigationType />
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      await openMorePlace("threads")
      assert.equal(find("[data-nav]")?.getAttribute("data-nav"), "PUSH", "Threads opened over Chat")
      await click(find('button[aria-label^="Chat, Car insurance renewal"]'))
      assert.match(find("h2")?.textContent ?? "", /Car insurance renewal/, "the thread opens")
      assert.equal(find("[data-nav]")?.getAttribute("data-nav"), "PUSH", "pushed over the list")
      absent('nav[aria-label="Places"]', "an open thread keeps the phone dock out of its composer")
      await click(find('button[aria-label="Back to Threads"]'))
      await settle()
      await click(find('[data-quick-place="chat"]'))
      await settle()
      assert.ok(find('textarea[aria-label="Message Hermes"]'), "Chat opens on the first press")
      absent("h2", "with no thread's header")
    },
  )
  await db.conversations.clear()
  await db.profiles.clear()
})



test("starting a thread keeps Back and the composer without a phone Places dock", async () => {
  await db.profiles.put(profile("p1", "Hermes", 1))
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/new"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        assert.ok(find('button[aria-label^="Back to "]'))
        assert.ok(find("textarea"))
        absent('nav[aria-label="Places"]', "the phone dock stays off the new-thread screen")
      },
    )
  } finally {
    await db.profiles.clear()
  }
})

test("the phone gear opens Settings as a screen of its own", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      await click(find('button[aria-label^="Menu"]'))
      await click(find('aside[aria-label="Menu"] button[aria-label="Settings"]'))
      await settle()
      assert.equal(find("h1")?.textContent, "Settings", "Settings draws as its own screen")
      await until(() => !find('aside[aria-label="Menu"]'), "the menu closes")
      const page = () => find("main")?.textContent ?? ""
      assert.match(page(), /Hosts/, "the Settings list is on screen")
      assert.match(page(), /Appearance/)
      await click(find('button[aria-label="Back"]'))
      await settle()
      assert.ok(find('textarea[aria-label="Message Hermes"]'), "Back returns to Chat")

      await click(find('button[aria-label^="Menu"]'))
      await click(find('aside[aria-label="Menu"] button[aria-label="Settings"]'))
      await settle()
      await until(() => !find('aside[aria-label="Menu"]'), "the menu closes")
      const appearance = [...(find("main")?.querySelectorAll("button") ?? [])].find((b) =>
        b.textContent?.includes("Appearance"),
      )
      await click(appearance ?? null)
      await until(() => find("h1")?.textContent === "Appearance", "a section opens")
      await click(find('button[aria-label="Back"]'))
      await until(() => find("h1")?.textContent === "Settings", "Back returns to the Settings list")
      assert.equal(find('aside[aria-label="Menu"]'), null, "and not the menu")
    },
  )
  await db.conversations.clear()
  await db.profiles.clear()
})

test("Settings list and each option are pages with a directional slide", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  const root = document.documentElement
  const vt = installViewTransitions()
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/settings"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        const appearance = [...(find("main")?.querySelectorAll("button") ?? [])].find((b) =>
          b.textContent?.includes("Appearance"),
        )
        await click(appearance ?? null)
        assert.equal(root.dataset.page, "settings", "Settings opens with its own page pattern")
        assert.equal(root.style.getPropertyValue("--page-dir"), "1", "forward comes from the right")
        await vt.endAll()

        await until(() => find("h1")?.textContent === "Appearance", "the option page")
        await click(find('main [aria-label^="Back"]'))
        assert.equal(root.dataset.page, "settings", "Back keeps the Settings page pattern")
        assert.equal(root.style.getPropertyValue("--page-dir"), "-1", "Back comes from the left")
        await vt.endAll()
      },
    )
  } finally {
    vt.restore()
    delete root.dataset.page
    root.style.removeProperty("--page-dir")
    await db.profiles.clear()
  }
})

test("a sidebar item is top level, including Settings", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  const root = document.documentElement
  const vt = installViewTransitions()
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0 }) as DOMRect
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        assert.ok(find('aside[aria-label="Sidebar"]'), "a desktop draws the sidebar")
        await click(find('aside[aria-label="Sidebar"] button[aria-label="Settings"]'))
        assert.equal(root.dataset.page, "top", "Settings opens as a top-level page")
        await vt.endAll()
        await until(() => find("h1")?.textContent === "Settings", "the Settings list")
        await click(find('main [aria-label^="Back"]'))
        assert.equal(root.dataset.page, "top", "Back to Chat is a top-level change")
        await vt.endAll()
      },
    )
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
    vt.restore()
    delete root.dataset.page
    root.style.removeProperty("--page-dir")
    await db.profiles.clear()
  }
})

test("system back from Developer returns to the Settings list", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  await saveSettings({ developer: true })
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <StepBack />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await click(find('button[aria-label^="Menu"]'))
        await click(find('aside[aria-label="Menu"] button[aria-label="Settings"]'))
        await until(() => find("h1")?.textContent === "Settings", "the Settings list")
        const developer = [...(find("main")?.querySelectorAll("button") ?? [])].find((b) =>
          b.textContent?.includes("Developer"),
        )
        await click(developer ?? null)
        await until(() => find("h1")?.textContent === "Developer", "the Developer page")
        await click(find("[data-step-back]"))
        await settle()
        assert.equal(
          find("h1")?.textContent,
          "Settings",
          "system back returns to the Settings list",
        )
        await click(find("[data-step-back]"))
        await settle()
        assert.ok(find('textarea[aria-label="Message Hermes"]'), "the next back returns to Chat")
      },
    )
  } finally {
    await db.profiles.clear()
    await db.settings.clear()
  }
})







test("the Threads box opens the blank new thread screen with staged files, skills and mentions", async () => {
  const realFetch = globalThis.fetch
  const wrote: { url: string; body: unknown }[] = []
  const projects = [
    {
      id: "gots",
      name: "Gots",
      created_at: 1_760_000_000,
      status: "ready",
      folders: [{ path: "/w/hermesgots", git: true, repo: "gotsfather/hermesgots", branch: "main" }],
    },
  ]
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    if (init?.method === "POST" || init?.body) {
      wrote.push({
        url,
        body:
          typeof init?.body === "string"
            ? JSON.parse(init.body)
            : init?.body instanceof File
              ? init.body.name
              : {},
      })
      return new Response(JSON.stringify({ ok: true, id: "run-1" }))
    }
    if (path === "/info") return new Response(JSON.stringify({ features: ["sessions", "projects"] }))
    if (path === "/projects") return new Response(JSON.stringify({ projects }))
    if (path === "/skills")
      return new Response(
        JSON.stringify({
          data: [{ name: "plan", description: "Plans the work first", enabled: true }],
        }),
      )
    if (path === "/runs/live") return new Response(JSON.stringify({ sessions: {}, waiting: {} }))
    return new Response(JSON.stringify({}))
  }) as typeof fetch
  await db.profiles.bulkPut([
    {
      ...profile("p1", "Hermes", 1),
      baseUrl: "https://threads-compose.invalid/v1",
      apiKey: "own",
    },
  ])
  await db.conversations.bulkPut([chat("car", { title: "Car insurance renewal" })])
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<><Path /><BotHubScreen /></>} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        await settle()
        const listBox = () =>
          find('textarea[aria-label="Start a new thread with Hermes"]') as HTMLTextAreaElement | null
        const box = () => find("textarea") as HTMLTextAreaElement | null
        const type = async (next: string) => {
          const field = box()
          await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
              field,
              next,
            )
            field?.dispatchEvent(new Event("input", { bubbles: true }))
          })
          await settle()
        }
        assert.ok(listBox(), "the Threads list rests on its single row")
        // The row's + carries its intent: the blank new thread opens, with its own + menu open.
        await click(find('button[aria-label="Add a photo, file or skill"]'))
        await until(
          () => find("[data-path]")?.textContent === "/bot/p1/threads/new",
          "the row's + opens the blank new thread screen",
        )
        await until(
          () => Boolean(find('[role="dialog"][aria-label="Add to your message"]')),
          "the new thread's + menu opens there",
        )
        const sheet = find('[role="dialog"][aria-label="Add to your message"]')
        assert.ok(sheet, "the add sheet opens over the blank new thread")
        const input = [...sheet!.querySelectorAll("label")]
          .find((label) => label.textContent?.trim() === "Files")
          ?.querySelector("input") as HTMLInputElement
        const file = new File(["hello"], "notes.txt", { type: "text/plain" })
        Object.defineProperty(input, "files", { value: [file], configurable: true })
        await act(async () => {
          input.dispatchEvent(new Event("change", { bubbles: true }))
        })
        await settle()
        await until(
          () => !find('[role="dialog"][aria-label="Add to your message"]'),
          "picking a file closes +",
        )
        await until(
          () => Boolean(find('textarea[aria-label="Message Hermes"]')),
          "the blank new thread composer draws",
        )
        assert.ok(
          find('button[aria-label="Take notes.txt out"]'),
          "the picked file stages on the blank new thread",
        )
        await type("/")
        await until(
          () => Boolean(find('[role="listbox"][aria-label="Skills and commands"]')),
          "/ opens the skills menu in place",
        )
        await until(
          () => Boolean(find('[role="option"]')),
          "the skill row arrives",
        )
        await click(find('[role="option"]'))
        await settle()
        assert.equal(box()?.value, "/plan ")
        assert.equal(
          find('[data-slot="composer-marks"] [data-pick]')?.textContent,
          "/plan",
          "the picked skill is accented",
        )
        await type("ask @")
        await until(
          () =>
            [...document.querySelectorAll('[role="option"]')].some((one) =>
              one.textContent?.includes("Car insurance renewal"),
            ),
          "@ opens the mentions menu",
        )
        await click(
          [...document.querySelectorAll('[role="option"]')].find((one) =>
            one.textContent?.includes("Car insurance renewal"),
          ) ?? null,
        )
        await settle()
        assert.match(box()?.value ?? "", /ask @Car insurance renewal/)
        assert.equal(
          find('[data-slot="composer-marks"] [data-pick]')?.textContent,
          "@Car insurance renewal",
          "the mention is accented",
        )
        await act(async () => {
          find("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
        })
        await settle()
        await settle()
        await settle()
        const made = (await db.conversations.toArray()).find(
          (c: Conversation) => c.id !== "car",
        )
        assert.ok(made, "the first message starts the thread only once Send is pressed")
        assert.ok(
          wrote.some((w) => w.url.includes("/attachments?name=notes.txt")),
          "the staged file is saved with the message",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("the Threads page lists side chats only: no Code or Rooms pills, sessions or rooms", async () => {
  const realFetch = globalThis.fetch
  const hostJson = (body: unknown) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  // A host that offers sessions and projects, so the old Code session choice would have shown.
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/api/plugins/gots/info")) return hostJson({ features: ["sessions", "projects"] })
    if (url.includes("/api/plugins/gots/projects"))
      return hostJson({ projects: [{ id: "gots", name: "Gots", path: "/gots" }] })
    if (url.includes("/api/plugins/gots/runs/live")) return hostJson({ sessions: {}, waiting: {} })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  await db.profiles.bulkPut([{ ...profile("p1", "Hermes", 1), hermesProfile: "hermes" }])
  await db.conversations.bulkPut([
    chat("car", { title: "Car insurance renewal" }),
    chat("room1", {
      title: "Saturday plans",
      room: { members: [{ profile: "hermes", displayName: "Hermes" }] },
    }),
    chat("sess1", { title: "Fix the login bug", projectId: "gots" }),
  ])
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        await settle()
        const tabs = [
          ...document.querySelectorAll(
            '[role="tablist"][aria-label="Filter threads"] [role="tab"]',
          ),
        ].map((t) => t.textContent)
        assert.deepEqual(tabs, ["All", "Unread", "Archived", "Chats"], "no Rooms or Code pills")
        const page = find("main")?.textContent ?? ""
        assert.match(page, /Car insurance renewal/, "a side chat is listed")
        assert.doesNotMatch(page, /Saturday plans/, "a room is not listed")
        assert.doesNotMatch(page, /Fix the login bug/, "a code session is not listed")
        assert.equal(
          find('[role="radiogroup"][aria-label="What to start"]'),
          null,
          "the box offers no Code session choice even with sessions on the host",
        )
        assert.ok(find('textarea[aria-label="Start a new thread with Hermes"]'))
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

/** Gives a page a scroll it can't measure without layout, and scrolls it to `top`. */
async function scrollPage(page: HTMLElement, top: number) {
  Object.defineProperty(page, "scrollHeight", { configurable: true, value: 2000 })
  Object.defineProperty(page, "clientHeight", { configurable: true, value: 800 })
  await act(async () => {
    page.scrollTop = top
    page.dispatchEvent(new Event("scroll"))
  })
}

test("a list's box goes on a scroll down and comes back on a little scroll up; Main's never goes", async () => {
  await db.profiles.put(profile("p1", "Hermes", 1))
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        const page = find("main.m-page") as HTMLElement
        assert.ok(find("[data-start-box]"), "the Threads box is a start box")
        for (const top of [10, 60, 200]) await scrollPage(page, top)
        assert.ok(find("[data-foot-hidden]"), "scrolling down hides the box")
        await scrollPage(page, 185)
        absent("[data-foot-hidden]", "a little scroll up brings it back")
        for (const top of [200, 400]) await scrollPage(page, top)
        assert.ok(find("[data-foot-hidden]"))
        await scrollPage(page, 0)
        absent("[data-foot-hidden]", "the top shows it")
        // A layout that fills the page scrolls a box of its own inside it.
        const inner = page.appendChild(document.createElement("div"))
        await scrollPage(inner, 500)
        absent("[data-foot-hidden]", "a box first seen mid-list only says where it stands")
        await scrollPage(inner, 530)
        assert.ok(find("[data-foot-hidden]"), "scrolling the inner list down hides the box")
        await scrollPage(inner, 515)
        absent("[data-foot-hidden]", "a little scroll up in it brings the box back")
        // Coming into the box shows it, and leaving it starts the count again.
        await scrollPage(inner, 560)
        assert.ok(find("[data-foot-hidden]"))
        await act(async () => {
          find("[data-start-box] textarea")?.dispatchEvent(new Event("focusin", { bubbles: true }))
        })
        absent("[data-foot-hidden]", "focus brings the box back")
        await scrollPage(inner, 565)
        absent("[data-foot-hidden]", "and the next scroll down counts from there")
        inner.remove()
      },
    )
    await mount(
      <MemoryRouter initialEntries={["/bot/p1"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        const page = find("main.m-page") as HTMLElement
        for (const top of [10, 60, 200]) await scrollPage(page, top)
        absent("[data-foot-hidden]", "a chat's composer stays")
      },
    )
  } finally {
    await db.profiles.clear()
  }
})

test("the Threads page leaves the sidebar's day whole, before and after a thread opens", async () => {
  await saveSettings({ todayUnfolded: true })
  const realFetch = globalThis.fetch
  const midnight = new Date()
  midnight.setHours(24, 0, 0, 0)
  const job = {
    id: "brief",
    name: "Morning brief",
    enabled: true,
    schedule: { kind: "cron", expr: "0 8 * * *", display: "0 8 * * *" },
    next_run_at: new Date(Math.min(Date.now() + 60_000, midnight.getTime() - 1000)).toISOString(),
  }
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["cron_runs"] }))
    if (url.includes("/api/jobs")) return new Response(JSON.stringify({ jobs: [job] }))
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0 }) as DOMRect
  await db.profiles.bulkPut([{ ...profile("p1", "Hermes", 1), hermesProfile: "hermes" }])
  await db.conversations.bulkPut([
    chat("car", { title: "Car insurance renewal" }),
    chat("room1", {
      title: "Saturday plans",
      room: { members: [{ profile: "hermes", displayName: "Hermes" }] },
    }),
    chat("sess1", { title: "Fix the login bug", projectId: "gots" }),
  ])
  const render = (path: string) => (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>
  )
  try {
    await mount(render("/bot/p1/threads"), async () => {
      await settle()
      await settle()
      assert.ok(find('aside[aria-label="Sidebar"]'), "a desktop draws the sidebar")
      const side = find('aside[aria-label="Sidebar"]')?.textContent ?? ""
      assert.match(side, /Car insurance renewal/, "the list's side chat is there")
      assert.match(side, /Saturday plans/, "Threads doesn't narrow the sidebar to side chats")
      assert.match(side, /Fix the login bug/, "and the code session stays too")
      await until(
        () => /Morning brief/.test(find('aside[aria-label="Sidebar"]')?.textContent ?? ""),
        "and Later's routine",
      )
    })
    await mount(render("/bot/p1/threads/sess1"), async () => {
      await settle()
      await settle()
      await settle()
      const side = find('aside[aria-label="Sidebar"]')?.textContent ?? ""
      assert.match(side, /Car insurance renewal/, "side chats stay")
      assert.match(side, /Saturday plans/, "the room stays with a thread open")
      assert.match(side, /Fix the login bug/, "and so is the open code session")
      const current = [...document.querySelectorAll('aside[aria-label="Sidebar"] button[aria-current="page"]')]
      assert.ok(current.some((button) => !button.closest('nav[aria-label="Places"]') && button.textContent?.includes("Fix the login bug")), "the open session is marked as current")
      const place = current.filter((button) => button.closest('nav[aria-label="Places"]'))
      assert.deepEqual(place.map((button) => button.textContent?.trim()), ["Code"], "the active unpinned place is also marked")
    })
  } finally {
    globalThis.fetch = realFetch
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("overflow homes keep the hub header, Search, and the same Places dock", async () => {
  await db.profiles.put(profile("p1", "Hermes", 1))
  try {
    for (const page of ["threads", "projects", "code", "routines", "rooms"]) {
      await mount(
        <MemoryRouter initialEntries={[`/bot/p1/${page}`]}>
          <Routes><Route path="/bot/:botId/*" element={<BotHubScreen />} /></Routes>
        </MemoryRouter>,
        async () => {
          await settle()
          assert.ok(find('button[aria-label^="Menu"]'), `${page}: the thread drawer is available`)
          assert.ok(find('nav[aria-label="Places"] button[aria-label^="More"]'))
          assert.equal(document.querySelectorAll("main h1").length, 1)
          await click(find('button[aria-label^="Search "]'))
          assert.ok(searchNow().shown, `${page}: Search opens over it`)
          closeSearch()
        },
      )
    }
  } finally {
    await db.profiles.clear()
  }
})

test("a place home keeps its shared heading when its shortcut moves into More", async () => {
  const realFetch = globalThis.fetch
  const T = Date.now()
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/api/plugins/gots/info"))
      return json({ features: ["shelf", "canvas", "meetings", "research"] })
    if (url.includes("/api/plugins/gots/shelf"))
      return json({
        items: [
          {
            id: "a1",
            bot: "default",
            saved_by: "you",
            how: "app",
            kind: "read",
            url: null,
            file_name: null,
            source: "example.com",
            title: "Local-first software",
            why: "",
            take: "",
            summary: "",
            points: [],
            tags: [],
            note: null,
            minutes: 5,
            state: "ready",
            step: null,
            error: null,
            done: false,
            later_until: null,
            unread: false,
            session_id: null,
            created_at: T - 60_000,
            updated_at: T - 60_000,
            parts: [],
            used: [],
          },
        ],
        unavailable: null,
      })
    if (url.includes("/api/plugins/gots/canvases"))
      return json({
        canvases: [
          {
            id: "c1",
            title: "Plant log",
            session_id: "",
            chat_id: "",
            version: 1,
            pinned: false,
            archived: false,
            vault: false,
            mark: "leaf",
            builds: false,
            foreign: false,
            at: T - 60_000,
            docs_at: 0,
            has_widget: false,
            widget: null,
          },
        ],
      })
    if (url.includes("/api/plugins/gots/meetings"))
      return json({ meetings: [], unavailable: "" })
    if (url.includes("/api/plugins/gots/research"))
      return json({ missions: [], unavailable: "" })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  // A host of its own, so a read another test cached for p1's address is never reused here.
  await db.profiles.bulkPut([
    {
      ...profile("p1", "Hermes", 1),
      baseUrl: "https://place-home-heading.invalid/v1",
      apiKey: "own",
    },
  ])
  const homes: [HubPlaceId, string][] = [
    ["canvas", "Canvas"],
    ["research", "Research"],
    ["meetings", "Meetings"],
    ["shelf", "Shelf"],
  ]
  const mountAt = (page: string, body: () => Promise<void>) =>
    mount(
      <MemoryRouter initialEntries={[`/bot/p1/${page}`]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      body,
    )
  try {
    await saveSettings({ placeOrder: [...DEFAULT_PLACE_ORDER] })
    let shared = ""
    for (const page of ["threads", "projects", ...homes.map(([id]) => id)]) {
      await mountAt(page, async () => {
        await until(() => Boolean(find("main h1")), `${page}: the heading draws`)
        const h1 = find("main h1")!
        assert.equal(document.querySelectorAll("h1").length, 1, `${page}: one title`)
        if (page === "threads") shared = h1.className
        else
          assert.equal(
            h1.className,
            shared,
            `${page}: the home heading matches Threads' title class`,
          )
      })
    }
    assert.ok(shared, "Threads draws a title class to compare")
    for (const [page, title] of homes) {
      await saveSettings({ placeOrder: moveNavigationPlace(DEFAULT_PLACE_ORDER, page, 5) })
      await mountAt(page, async () => {
        await until(() => Boolean(find("main h1")), `${page}: the destination heading draws`)
        assert.equal(
          document.querySelectorAll("h1").length,
          1,
          `${page}: the destination draws one title`,
        )
        assert.equal(find("main h1")?.textContent, title)
        assert.equal(find("main h1")?.className, shared)
        assert.ok(find('nav[aria-label="Places"] button[aria-label^="More"]'))

      })
    }
  } finally {
    globalThis.fetch = realFetch
    await saveSettings({ placeOrder: [...DEFAULT_PLACE_ORDER] })
    await db.profiles.clear()
  }
})

test("the Threads box has no choice row", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  await db.conversations.bulkPut([chat("car", { title: "Car insurance renewal" })])
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/threads"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      assert.equal(
        find('[role="radiogroup"][aria-label="What to start"]'),
        null,
        "one way in has no row",
      )
      assert.ok(find('textarea[aria-label="Start a new thread with Hermes"]'))
    },
  )
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a page opens at its top, not where the last page was scrolled to", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      const scroller = find("main")!
      let top = 600
      Object.defineProperty(scroller, "scrollTop", {
        configurable: true,
        get: () => top,
        set: (to: number) => void (top = to),
      })
      await click(find('[aria-label^="Hermes,"]'))
      await settle()
      assert.ok(find('[aria-label="Profile sections"]'), "the profile opens")
      assert.equal(top, 0, "at its top")
    },
  )
  await db.profiles.clear()
})

test("More opens Projects, and the hub menu still opens Roster", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1), profile("p2", "Scout", 2)])
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      await openMorePlace("projects")
      assert.equal(find('textarea[aria-label="Message Hermes"]'), null, "Projects is open")
      await click(find('[data-quick-place="chat"]'))
      await settle()
      assert.ok(find('textarea[aria-label="Message Hermes"]'), "Back lands on Main chat")
      await click(find('[aria-label^="Menu"]'))
      await click(find('[aria-label$="Switch bots"]'))
      await leave()
      assert.ok(find('[role="dialog"][aria-label="Switch bots"]'), "Roster opens")
      await click(find('[data-bot-id="p2"]'))
      await settle()
      await leave()
      absent('[role="dialog"][aria-label="Switch bots"]', "Roster closes on a pick")
      absent('button[aria-label="Close"]', "nothing is left over the page")
    },
  )
  await db.profiles.clear()
})

test("a Gots CLI bot's profile draws User and Memory, its two CLAUDE.md files, and no Soul", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Claude", 1), baseUrl: "https://cli-files.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ runtime: "claude", features: ["profile_files"] }))
    if (url.endsWith("/api/plugins/gots/profile-files"))
      return new Response(
        JSON.stringify({
          files: [
            { id: "user", path: "~/.claude/CLAUDE.md", text: "I go by Sam.", modified: Date.now() },
            { id: "memory", path: "~/.gots/profiles/default/CLAUDE.md", text: "", modified: null },
          ],
        }),
      )
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await click(find('[aria-label^="Claude,"]'))
        await settle()
        const tiles = [...document.querySelectorAll("main button[aria-label]")]
          .map((b) => b.getAttribute("aria-label") ?? "")
          .filter((label) => /CLAUDE\.md/.test(label))
        assert.deepEqual(tiles, [
          "User, ~/.claude/CLAUDE.md, Edited today",
          "Memory, ~/.gots/profiles/default/CLAUDE.md, Not written yet",
        ])
        assert.doesNotMatch(find("main")?.textContent ?? "", /Soul/, "a CLI host keeps no Soul")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("a tap on the face opens its profile: files and models as the host offers, mute, and a new face", async () => {
  // Its own host and key, so no earlier test's unanswered /info stands in for this one.
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://profile.invalid/v1", apiKey: "own" },
    { ...profile("hidden", "Hidden twin", 2), disabled: true, face: defaultFace("p1") },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(
        JSON.stringify({
          features: ["profile_files", "host_model", "fallbacks", "skills", "mcps", "webbridge"],
        }),
      )
    if (url.endsWith("/api/plugins/gots/profile-files"))
      return new Response(
        JSON.stringify({
          files: [{ id: "soul", path: "SOUL.md", text: "Be brief.", modified: Date.now() }],
        }),
      )
    if (url.endsWith("/api/plugins/gots/fallbacks"))
      return new Response(JSON.stringify({ fallbacks: [] }))
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await click(find('[aria-label^="Hermes,"]'))
        await settle()
        const main = () => find("main")?.textContent ?? ""
        assert.ok(find('[aria-label="Profile sections"]'), "the profile opens on its tabs")
        assert.doesNotMatch(main(), /Its files/, "the file tiles carry no caption")
        assert.match(main(), /Edited today/, "the soul file says when it changed")
        assert.doesNotMatch(main(), /From its MCP servers/, "Tools has no subtext")
        assert.doesNotMatch(main(), /It may open web pages/, "Browser has no subtext")
        assert.match(main(), /Not written yet/, "a file the host hasn't written says so")
        assert.match(main(), /Fallback model/)
        const remove = [...document.querySelectorAll("main button")].find((b) =>
          b.textContent?.startsWith("Delete Hermes"),
        )
        assert.ok(remove?.hasAttribute("disabled"), "the only bot can't be deleted")
        assert.match(remove?.textContent ?? "", /It’s your only bot/)

        await click(find('[role="switch"][aria-label="Mute Hermes"]'))
        await settle()
        assert.equal((await db.profiles.get("p1"))?.muted, true, "muted here")

        await click(find('[aria-label="Change Hermes’s picture"]'))
        assert.ok(find('[role="radiogroup"][aria-label="Eyes"]'), "the face maker opens")
        const save = [...document.querySelectorAll("button")].find((b) => b.textContent === "Save")
        assert.ok(save?.hasAttribute("disabled"), "Save waits for a change")
        assert.match(document.body.textContent ?? "", /Hidden twin already looks like this/, "the maker sees a hidden bot's coin")
        await click([...document.querySelectorAll("button")].find(b => b.textContent?.trim() === "Shuffle") ?? null)
        assert.doesNotMatch(document.body.textContent ?? "", /Hidden twin already looks like this/, "shuffle avoids the hidden twin")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("the face morphs into the profile and back to chat", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  const doc = document as Document & { startViewTransition?: unknown }
  const ends: (() => void)[] = []
  let calls = 0
  doc.startViewTransition = (update: () => void | Promise<void>) => {
    calls += 1
    update()
    return { finished: new Promise<void>((resolve) => ends.push(resolve)) }
  }
  const root = document.documentElement
  const finish = async () => {
    await act(async () => {
      ends.shift()?.()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        const faces = () => document.querySelectorAll("[data-bot-face]").length
        assert.equal(faces(), 1, "the chat header's face is marked")
        await click(find('button[aria-label*="Tap for its profile"]'))
        await settle()
        assert.ok(find('[aria-label="Profile sections"]'), "the profile opens")
        assert.equal(calls, 1, "opening the profile runs in a view transition")
        assert.equal(root.dataset.morph, "face", "the move is a face morph")
        assert.equal(root.dataset.morphDir, "forward", "forward is the opening direction")
        assert.equal(faces(), 1, "the profile's face is the one marked face")
        await finish()
        assert.equal(root.dataset.morph, undefined, "the flag clears when the transition ends")

        await click(find('button[aria-label="Back"]'))
        await settle()
        assert.ok(find('button[aria-label*="Tap for its profile"]'), "back lands on chat")
        assert.equal(calls, 2, "back runs in a view transition")
        assert.equal(root.dataset.morph, "face", "back is a face morph too")
        assert.equal(root.dataset.morphDir, "back", "back runs backward")
        assert.equal(faces(), 1, "the chat header's face is the one marked face")
        await finish()
        assert.equal(root.dataset.morph, undefined, "the flag clears after back")
      },
    )
  } finally {
    delete doc.startViewTransition
    await db.profiles.clear()
  }
})

test("a place other than chat opens the profile with the face morph too", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  const doc = document as Document & { startViewTransition?: unknown }
  const ends: (() => void)[] = []
  let calls = 0
  doc.startViewTransition = (update: () => void | Promise<void>) => {
    calls += 1
    update()
    return { finished: new Promise<void>((resolve) => ends.push(resolve)) }
  }
  const root = document.documentElement
  const finish = async () => {
    await act(async () => {
      ends.shift()?.()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/canvas"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        const faces = () => document.querySelectorAll("[data-bot-face]").length
        assert.equal(faces(), 1, "the page header's face is marked")
        await click(find('button[aria-label*="Tap for its profile"]'))
        await settle()
        assert.ok(find('[aria-label="Profile sections"]'), "the profile opens")
        assert.equal(calls, 1, "opening the profile runs in a view transition")
        assert.equal(root.dataset.morph, "face", "a place's face morphs into the profile too")
        assert.equal(root.dataset.morphDir, "forward", "forward is the opening direction")
        assert.equal(faces(), 1, "the profile's face is the one marked face")
        await finish()
        assert.equal(root.dataset.morph, undefined, "the flag clears when the transition ends")

        await click(find('button[aria-label="Back"]'))
        await settle()
        assert.ok(find('button[aria-label*="Tap for its profile"]'), "back lands on the page it came from")
        assert.equal(calls, 2, "back runs in a view transition")
        assert.equal(root.dataset.morph, "face", "back is a face morph too")
        assert.equal(root.dataset.morphDir, "back", "back runs backward")
        assert.equal(faces(), 1, "the page header's face is the one marked face")
        await finish()
        assert.equal(root.dataset.morph, undefined, "the flag clears after back")
      },
    )
  } finally {
    delete doc.startViewTransition
    await db.profiles.clear()
  }
})

test("the coin in a thread header opens the profile with the face morph", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  await db.conversations.bulkPut([
    chat("car", { title: "Car insurance renewal" }),
    chat("sess1", { title: "Fix the login bug", projectId: "gots" }),
  ])
  const root = document.documentElement
  const vt = installViewTransitions()
  try {
    for (const path of ["/bot/p1/threads/car", "/bot/p1/threads/sess1"]) {
      await mount(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/bot/:botId/*" element={<BotHubScreen />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await settle()
          await settle()
          const faces = () => document.querySelectorAll("[data-bot-face]").length
          assert.equal(faces(), 1, `${path}: the header's coin is the one marked face`)
          assert.ok(
            find('button[aria-label="Hermes’s profile"]'),
            `${path}: the coin is a profile button`,
          )
          const before = vt.started
          await click(find('button[aria-label="Hermes’s profile"]'))
          await settle()
          assert.ok(find('[aria-label="Profile sections"]'), `${path}: the profile opens`)
          assert.equal(vt.started, before + 1, `${path}: opening runs in a view transition`)
          assert.equal(root.dataset.morph, "face", `${path}: the move is a face morph`)
          assert.equal(root.dataset.morphDir, "forward", `${path}: forward is the opening direction`)
          assert.equal(faces(), 1, `${path}: the profile's face is the one marked face`)
          await vt.endAll()
          assert.equal(root.dataset.morph, undefined, `${path}: the flag clears when it ends`)
          await click(find('button[aria-label="Back"]'))
          await settle()
          assert.ok(find("[data-thread-head]"), `${path}: back lands on the thread`)
          assert.equal(root.dataset.morph, "face", `${path}: back is a face morph too`)
          assert.equal(root.dataset.morphDir, "back", `${path}: back runs backward`)
          await vt.endAll()
        },
      )
    }
  } finally {
    vt.restore()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("the Chat shortcut from Threads returns to Main as a top-level page change", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  const doc = document as Document & { startViewTransition?: unknown }
  const ends: (() => void)[] = []
  let calls = 0
  doc.startViewTransition = (update: () => void | Promise<void>) => {
    calls += 1
    update()
    return { finished: new Promise<void>((resolve) => ends.push(resolve)) }
  }
  const root = document.documentElement
  const finish = async () => {
    await act(async () => {
      ends.shift()?.()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat", "/bot/p1/threads"]} initialIndex={1}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        assert.ok(find('button[aria-label*="Tap for its profile"]'), "Threads uses the hub header")
        await click(find('[data-quick-place="chat"]'))
        await settle()
        assert.ok(find('textarea[aria-label="Message Hermes"]'), "Back lands on Main chat")
        assert.equal(calls, 1, "Back runs in a view transition")
        assert.equal(root.dataset.page, "top", "a page over Chat leaves as any top-level page does")
        await finish()
        assert.equal(root.dataset.page, undefined, "the page flag clears after Back")
      },
    )
  } finally {
    delete doc.startViewTransition
    await db.profiles.clear()
  }
})

test("a profile holds its fallback row until the chain is read, and keeps a bot on another host to move to", async () => {
  await db.profiles.bulkPut([
    {
      ...profile("p1", "Hermes", 1),
      baseUrl: "https://held.invalid/v1",
      apiKey: "own",
      hostId: "h1",
    },
    {
      ...profile("p2", "Scout", 2),
      baseUrl: "https://held.invalid/v1",
      apiKey: "own",
      hostId: "h1",
    },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["fallbacks"] }))
    // The chain never comes: the row must not offer a choice made over nothing.
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/profile"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        const row = (start: string) =>
          [...document.querySelectorAll("main button")].find((b) =>
            b.textContent?.startsWith(start),
          )
        assert.ok(row("Fallback model")?.hasAttribute("disabled"), "no chain read, no chooser")
        const remove = row("Delete Hermes")
        assert.ok(remove?.hasAttribute("disabled"), "unlinking would take every bot")
        assert.match(remove?.textContent ?? "", /All your bots are on this host/)
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("Advanced settings is a page of its own, opened from the profile and stepping back to it", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://advanced.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["general_page", "push_ntfy"] }))
    if (url.includes("/api/plugins/gots/push/ntfy"))
      return new Response(JSON.stringify({ configured: false, topic: null, token_set: false }))
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/profile"]}>
      <NavigationType />
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      await click(
        [...document.querySelectorAll("main button")].find(
          (b) => b.textContent === "Advanced settings",
        ) ?? null,
      )
      await settle()
      const main = () => find("main")?.textContent ?? ""
      absent('[role="dialog"]', "Advanced settings is a page, not a popup")
      assert.match(main(), /Advanced settings/)
      const heading = find("main h1")
      assert.equal(heading?.textContent, "Advanced settings")
      assert.ok(
        heading?.parentElement?.querySelector(':scope > button[aria-label="Back"]'),
        "the title sits in the header bar beside Back",
      )
      assert.match(main(), /GotsntfyWhere it publishes for phones on ntfy/)
      assert.match(main(), /HermesGeneralLimits, session timeouts and updates/)
      assert.equal(find("[data-nav]")?.getAttribute("data-nav"), "PUSH", "a page is a step in")
      await click(find('main [aria-label="Back"]'))
      await settle()
      assert.equal(
        find("[data-nav]")?.getAttribute("data-nav"),
        "POP",
        "Back returns to the profile",
      )
      assert.ok(find('[aria-label="Profile sections"]'), "the Profile tab is back")
    },
  )
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("a deep-linked Advanced settings page still steps back through a page it opened", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://advanced-deep.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["push_ntfy"] }))
    if (url.includes("/api/plugins/gots/push/ntfy"))
      return new Response(JSON.stringify({ configured: false, topic: null, token_set: false }))
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/profile/advanced"]}>
      <StepBack />
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      const main = () => find("main")?.textContent ?? ""
      assert.match(main(), /Gotsntfy/, "a deep link opens Advanced settings")
      await click(
        [...document.querySelectorAll("main button")].find((b) => b.textContent?.startsWith("ntfy")) ??
          null,
      )
      await settle()
      assert.match(main(), /TopicNot set/, "ntfy opens from it")
      await click(find("[data-step-back]"))
      await settle()
      assert.match(main(), /Gotsntfy/, "the system back returns to Advanced settings")
      await click(find('main [aria-label="Back"]'))
      await settle()
      assert.ok(find('textarea[aria-label="Message Hermes"]'), "Back reaches Main, not an unvisited profile")
    },
  )
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("a page opened from Advanced settings names Advanced as its back target on a wide screen", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://advanced-wide.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["push_ntfy"] }))
    if (url.includes("/api/plugins/gots/push/ntfy"))
      return new Response(JSON.stringify({ configured: false, topic: null, token_set: false }))
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0 }) as DOMRect
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/profile/advanced"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await click(
          [...document.querySelectorAll("main button")].find((b) =>
            b.textContent?.startsWith("ntfy"),
          ) ?? null,
        )
        await settle()
        const back = find('[aria-label="Back to Advanced settings"]')
        assert.ok(back, "the back control names Advanced settings")
        await click(back)
        await settle()
        assert.match(find("main")?.textContent ?? "", /Gotsntfy/, "and returns to Advanced settings")
      },
    )
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("the bot connection editor writes the address and key", async () => {
  const oldBase = "https://unlinked-old.invalid/v1"
  const newBase = "https://unlinked-new.invalid/v1"
  const linkedBase = "https://linked-bot.invalid/v1"
  const at = Date.now()
  await db.hostAnswers.clear()
  await db.mediaCache.clear()
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: oldBase, apiKey: "old-key" },
    {
      ...profile("linked", "Linked", 2),
      baseUrl: linkedBase,
      apiKey: "linked-key",
      hostId: "host-1",
    },
    {
      ...profile("plain", "Plain", 3),
      baseUrl: "https://unlinked-plain.invalid/v1",
      apiKey: "",
    },
  ])
  await db.hostAnswers.bulkPut([
    {
      key: answerKey(oldBase, "meetings", "old"),
      host: oldBase,
      kind: "meetings",
      item: "old",
      body: { item: "old" },
      size: 12,
      at,
      usedAt: at,
    },
    {
      key: answerKey(linkedBase, "meetings", "linked"),
      host: linkedBase,
      kind: "meetings",
      item: "linked",
      body: { item: "linked" },
      size: 12,
      at,
      usedAt: at,
    },
  ])
  await db.mediaCache.bulkPut([
    {
      key: mediaKey(oldBase, "face/old"),
      blob: new Blob(["old"], { type: "image/png" }),
      type: "image/png",
      size: 3,
      at,
    },
    {
      key: mediaKey(linkedBase, "face/linked"),
      blob: new Blob(["linked"], { type: "image/png" }),
      type: "image/png",
      size: 6,
      at,
    },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return json({ features: ["push_ntfy"] })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  const untilTrue = async (check: () => boolean | Promise<boolean>, words: string) => {
    for (let tries = 0; tries < 200; tries += 1) {
      if (await check()) return
      await settle()
    }
    assert.ok(await check(), words)
  }
  const typeInto = async (input: Element | null, text: string) => {
    assert.ok(input instanceof HTMLInputElement, "the field is on screen")
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text)
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
  }
  const route = (id: string, path: string) => (
    <MemoryRouter initialEntries={[`/bot/${id}/profile/${path}`]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>
  )
  const row = (title: string) =>
    [...document.querySelectorAll("main button")].find((button) =>
      button.textContent?.includes(title),
    ) ?? null
  try {
    await mount(route("p1", "advanced"), async () => {
      await untilTrue(() => Boolean(row("Address")), "the unlinked bot's Address row draws")
      const address = row("Address")
      const key = row("API key")
      assert.ok(address?.textContent?.includes(oldBase), "Address shows the bot's base URL")
      assert.ok(key?.textContent?.includes("••••••••"), "a set API key reads masked")
      assert.ok(key?.textContent?.includes("API key"))
      await click(address)
      await untilTrue(() => Boolean(find("#host-address")), "the connection editor opens")
      assert.equal(find("main h1")?.textContent, "Connection", "the editor is titled Connection")
      const addressField = find("#host-address")
      assert.equal(
        addressField instanceof HTMLInputElement ? addressField.value : undefined,
        oldBase,
        "the address field opens at the bot's base URL",
      )
      const keyField = find("#host-api-key")
      assert.equal(
        keyField instanceof HTMLInputElement ? keyField.value : undefined,
        "",
        "the key field starts empty",
      )
      assert.equal(
        keyField?.getAttribute("placeholder"),
        "Leave blank to keep the current key",
      )
      await typeInto(addressField, `  ${newBase}  `)
      await typeInto(keyField, "new-key")
      const save = [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Save",
      )
      await click(save ?? null)
      await untilTrue(
        async () =>
          (await db.profiles.get("p1"))?.baseUrl === newBase &&
          (await db.profiles.get("p1"))?.apiKey === "new-key",
        "the row takes the new address and key",
      )
      const saved = await db.profiles.get("p1")
      assert.equal(saved?.id, "p1", "the row id stays the same")
      assert.equal(
        (await db.profiles.get("linked"))?.baseUrl,
        linkedBase,
        "another bot on its own row is untouched",
      )
      await untilTrue(
        () => find("main h1")?.textContent === "Advanced settings",
        "Save returns to Advanced settings",
      )
      await untilTrue(
        async () => (await db.hostAnswers.toArray()).every((one) => one.host !== oldBase),
        "host answers under the old address are forgotten",
      )
      assert.ok(
        (await db.hostAnswers.toArray()).some((one) => one.host === linkedBase),
        "another bot's cached answers stay",
      )
      await untilTrue(
        async () => (await db.mediaCache.toArray()).every((one) => one.key !== mediaKey(oldBase, "face/old")),
        "media under the old address is forgotten",
      )
      assert.deepEqual(
        (await db.mediaCache.toArray()).map((one) => one.key),
        [mediaKey(linkedBase, "face/linked")],
        "another bot's cached media stays",
      )
      const refreshed = row("Address")
      assert.ok(refreshed?.textContent?.includes(newBase), "the Advanced row shows the new address")
    })

    await mount(route("linked", "advanced"), async () => {
      await untilTrue(
        () => find("main h1")?.textContent === "Advanced settings",
        "the linked bot's Advanced settings opens",
      )
      const page = find("main")?.textContent ?? ""
      assert.doesNotMatch(page, /Address/, "a linked bot shows no Address row")
      assert.doesNotMatch(page, /API key/, "a linked bot shows no API key row")
    })

    await mount(route("plain", "connection"), async () => {
      await untilTrue(() => Boolean(find("#host-address")), "an unlinked bot with no key opens the connection page")
      assert.equal(find("main h1")?.textContent, "Connection")
      assert.equal(
        find('[aria-label="Back to Advanced settings"]'),
        null,
        "a phone names the back control simply Back",
      )
    })
    await mount(route("plain", "advanced"), async () => {
      await untilTrue(() => Boolean(row("API key")), "the unlinked no-key bot's API key row draws")
      assert.match(row("API key")?.textContent ?? "", /Not set/, "an unset key reads Not set")
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    await db.hostAnswers.clear()
    await db.mediaCache.clear()
  }
})

test("Advanced settings opens a host's settings page from its schema, and a switch writes there", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://settings.invalid/v1", apiKey: "own" },
  ])
  const general = (compress: boolean) => ({
    general: {
      fields: [
        { key: "timezone", kind: "string", section: "" },
        { key: "compression.enabled", kind: "boolean", section: "compression" },
        { key: "display.skin", kind: "select", section: "display", options: ["default", "ares"] },
      ],
      values: { "compression.enabled": compress },
      defaults: { timezone: "", "display.skin": "default" },
    },
  })
  const wrote: unknown[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["general_page"] }))
    if (url.endsWith("/api/plugins/gots/general")) {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body))
        wrote.push(body)
        return new Response(JSON.stringify(general(body.value)))
      }
      return new Response(JSON.stringify(general(true)))
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/profile"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      const row = [...document.querySelectorAll("main button")].find(
        (b) => b.textContent === "Advanced settings",
      )
      await click(row ?? null)
      const page = [...document.querySelectorAll("main button")].find((b) =>
        b.textContent?.startsWith("General"),
      )
      await click(page ?? null)
      await settle()
      const main = () => find("main")?.textContent ?? ""
      assert.match(main(), /Timezone/)
      assert.match(main(), /Compression/, "a section gets its caption")
      assert.match(main(), /Skin/)
      assert.ok(find('[role="switch"][aria-label="Enabled"]'), "a boolean is a switch")
      await click(find('[role="switch"][aria-label="Enabled"]'))
      await settle()
      assert.deepEqual(wrote, [{ key: "compression.enabled", value: false }])
    },
  )
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

const MARKET_HOST = (features: string[], items: unknown[]) => async (input: RequestInfo | URL) => {
  const url = new URL(String(input))
  const route = url.pathname.split("/api/plugins/gots")[1] ?? url.pathname
  if (route === "/info") return json({ version: "0.170.0", features })
  if (route === "/market/added") return json({ items, missing: [], jobs: [] })
  return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
}

const MARKET_ITEMS = [
  {
    id: "own:skill/pdf",
    kind: "skill",
    name: "PDF",
    does: "Reads PDFs",
    local: "pdf",
    on: true,
    switchable: true,
    removable: false,
  },
  {
    id: "own:notes",
    kind: "mcp",
    name: "Notes",
    does: "",
    local: "notes",
    on: true,
    state: "plugin",
    switchable: false,
    removable: false,
  },
]

test("profile Skills and Tools open Marketplace Installed with the kind and bot selected", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://profile-market.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = MARKET_HOST(
    ["skills", "mcps", "market", "market_installed", "market_skills", "market_mcp"],
    MARKET_ITEMS,
  ) as typeof fetch
  const screen = (place: string) => (
    <MemoryRouter initialEntries={[place]}>
      <FullAddress />
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        <Route path="/all/*" element={<LineupScreen />} />
      </Routes>
    </MemoryRouter>
  )
  const clickProfileRow = async (title: string) => {
    await until(
      () =>
        [...document.querySelectorAll("main button")].some((b) =>
          b.textContent?.startsWith(title),
        ),
      `${title} is on the profile`,
    )
    const row = [...document.querySelectorAll("main button")].find((b) =>
      b.textContent?.startsWith(title),
    )
    await click(row ?? null)
  }
  try {
    await mount(screen("/bot/p1/profile"), async () => {
      await clickProfileRow("Skills")
      await until(
        () => find("[data-full-address]")?.textContent === "/bot/p1/market/added?tab=skills",
        "Skills opens Installed on its kind",
      )
      await until(
        () => /PDF/.test(find("main")?.textContent ?? ""),
        "the skill is listed",
      )
      assert.doesNotMatch(find("main")?.textContent ?? "", /Notes/, "only skills are listed")
      const tab = [...document.querySelectorAll('[role="tab"]')].find(
        (one) => one.textContent === "Skills",
      )
      assert.equal(tab?.getAttribute("aria-selected"), "true", "Skills is the selected kind")
    })
    await mount(screen("/bot/p1/profile"), async () => {
      await clickProfileRow("Tools")
      await until(
        () => find("[data-full-address]")?.textContent === "/bot/p1/market/added?tab=mcp",
        "Tools opens Installed on its kind",
      )
      await until(
        () => /Notes/.test(find("main")?.textContent ?? ""),
        "the server is listed",
      )
      assert.doesNotMatch(find("main")?.textContent ?? "", /PDF/, "only servers are listed")
      const tab = [...document.querySelectorAll('[role="tab"]')].find(
        (one) => one.textContent === "MCP servers",
      )
      assert.equal(tab?.getAttribute("aria-selected"), "true", "MCP servers is the selected kind")
    })

    await db.profiles.bulkPut([
      { ...profile("p2", "Scout", 2), baseUrl: "https://profile-market2.invalid/v1", apiKey: "own" },
    ])
    await act(async () => setLayout("lineup"))
    await mount(screen("/all/chat"), async () => {
      const hermesRow = () =>
        [...document.querySelectorAll("button")].find((b) =>
          /Hermes/.test(b.getAttribute("aria-label") ?? b.textContent ?? ""),
        ) ?? null
      await until(() => Boolean(hermesRow()), "Hermes is listed")
      await click(hermesRow())
      await until(
        () => find("[data-full-address]")?.textContent === "/bot/p1/chat",
        "Hermes's chat opens",
      )
      await until(
        () =>
          [...document.querySelectorAll("button")].some((b) =>
            /^Hermes, .*Tap for its profile\.$/.test(b.getAttribute("aria-label") ?? ""),
          ),
        "the coin offers Hermes's profile",
      )
      await click(
        [...document.querySelectorAll("button")].find((b) =>
          /^Hermes, .*Tap for its profile\.$/.test(b.getAttribute("aria-label") ?? ""),
        ) ?? null,
      )
      await until(
        () => find("[data-full-address]")?.textContent === "/bot/p1/profile",
        "Hermes's profile opens",
      )
      await clickProfileRow("Skills")
      await until(
        () => find("[data-full-address]")?.textContent === "/all/market/added?tab=skills&bot=p1",
        "Lineup opens Installed with Hermes selected",
      )
      await until(
        () => Boolean(document.querySelector('button[aria-label="Installed on Hermes. Change"]')),
        "the bot filter shows Hermes",
      )
    })
  } finally {
    await act(async () => setLayout("spotlight"))
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("old profile Skills and Tools addresses redirect to Marketplace Installed", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://profile-old.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = MARKET_HOST(
    ["skills", "mcps", "market", "market_installed", "market_skills", "market_mcp"],
    MARKET_ITEMS,
  ) as typeof fetch
  const screen = (place: string) => (
    <MemoryRouter initialEntries={[place]}>
      <FullAddress />
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>
  )
  try {
    await mount(screen("/bot/p1/profile/skills"), async () => {
      await until(
        () => find("[data-full-address]")?.textContent === "/bot/p1/market/added?tab=skills",
        "the old skills address lands on Installed",
      )
      await until(
        () => /PDF/.test(find("main")?.textContent ?? ""),
        "the skill is listed",
      )
    })
    await mount(screen("/bot/p1/profile/tools"), async () => {
      await until(
        () => find("[data-full-address]")?.textContent === "/bot/p1/market/added?tab=mcp",
        "the old tools address lands on Installed",
      )
      await until(
        () => /Notes/.test(find("main")?.textContent ?? ""),
        "the server is listed",
      )
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("an older Marketplace plugin hides Skills and Tools", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://profile-oldmarket.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const route = new URL(String(input)).pathname.split("/api/plugins/gots")[1]
    if (route === "/info")
      return json({ features: ["skills", "mcps", "market", "market_skills", "market_mcp"] })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/profile"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        const rows = [...document.querySelectorAll("main button")].map((b) => b.textContent ?? "")
        assert.equal(
          rows.some((text) => text.startsWith("Skills") || text.startsWith("Tools")),
          false,
          "no Skills or Tools row on a plugin without the installed list shape",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("a profile with no Marketplace hides Skills and Tools", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://profile-oldplugin.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const route = new URL(String(input)).pathname.split("/api/plugins/gots")[1]
    if (route === "/info") return json({ features: ["skills", "skills_write", "mcps", "mcps_write"] })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/profile"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        const rows = [...document.querySelectorAll("main button")].map((b) => b.textContent ?? "")
        assert.equal(
          rows.some((text) => text.startsWith("Skills") || text.startsWith("Tools")),
          false,
          "no Skills or Tools row without the Marketplace",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("Providers shows the keys it holds on the profile, and its page replaces and removes one", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://keys.invalid/v1", apiKey: "own" },
  ])
  const llm = (anthropic: string | null) => ({
    llm: {
      providers: [
        { slug: "anthropic", label: "Anthropic", env: "ANTHROPIC_API_KEY", masked: anthropic },
        { slug: "openai", label: "OpenAI", env: "OPENAI_API_KEY", base_url_env: "OPENAI_BASE_URL" },
      ],
      endpoints: [],
    },
  })
  const wrote: unknown[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["llm_providers"] }))
    if (url.endsWith("/api/plugins/gots/llm-providers"))
      return new Response(JSON.stringify(llm("sk-a...4f2a")))
    if (url.endsWith("/api/plugins/gots/llm-providers/key")) {
      wrote.push(JSON.parse(String(init?.body)))
      return new Response(JSON.stringify(llm("sk-a...9b1c")))
    }
    if (url.endsWith("/api/plugins/gots/llm-providers/key/anthropic")) {
      wrote.push(init?.method)
      return new Response(JSON.stringify(llm(null)))
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/profile"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      const main = () => find("main")?.textContent ?? ""
      assert.match(main(), /AnthropicKey sk-a\.\.\.4f2a/, "a key it holds shows as its mask")
      assert.doesNotMatch(main(), /OpenAI/, "a provider with no key waits on the page")
      const every = [...document.querySelectorAll("main button")].find((b) =>
        b.textContent?.startsWith("Add new provider"),
      )
      await click(every ?? null)
      await settle()
      assert.match(main(), /OpenAINot set/)
      const anthropic = [...document.querySelectorAll("main button")].find((b) =>
        b.textContent?.startsWith("Anthropic"),
      )
      await click(anthropic ?? null)
      await settle()
      const save = () =>
        [...document.querySelectorAll('[role="dialog"] button')].find(
          (b) => b.textContent === "Save",
        ) as HTMLButtonElement | undefined
      const field = find('[role="dialog"] input[type="password"]') as HTMLInputElement
      const typeKey = async (text: string) =>
        act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
            field,
            text,
          )
          field.dispatchEvent(new Event("input", { bubbles: true }))
        })
      await typeKey("sk-a...4f2a")
      assert.equal(save()?.disabled, true, "its own mask is never sent back")
      await typeKey("sk-ant-new")
      await click(save() ?? null)
      await settle()
      assert.match(main(), /Key sk-a\.\.\.9b1c/)
      await leave()
      await click(
        [...document.querySelectorAll("main button")].find((b) =>
          b.textContent?.startsWith("Anthropic"),
        ) ?? null,
      )
      await click(
        [...document.querySelectorAll('[role="dialog"] button')].find(
          (b) => b.textContent === "Remove key",
        ) ?? null,
      )
      await click(
        [...document.querySelectorAll('[role="alertdialog"] button')].find(
          (b) => b.textContent === "Remove",
        ) ?? null,
      )
      await settle()
      assert.deepEqual(wrote, [{ target: "anthropic", key: "sk-ant-new" }, "DELETE"])
      assert.match(main(), /AnthropicNot set/)
    },
  )
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("Host STT on the profile is the host's own stt.enabled", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://hear.invalid/v1", apiKey: "own" },
  ])
  const stt = (on: boolean) => ({
    config: {
      fields: [{ key: "stt.enabled", kind: "boolean", section: "" }],
      values: { "stt.enabled": on },
      defaults: {},
    },
  })
  const wrote: unknown[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["stt_page"] }))
    if (url.endsWith("/api/plugins/gots/config/stt")) {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body))
        wrote.push(body)
        return new Response(JSON.stringify(stt(body.value)))
      }
      return new Response(JSON.stringify(stt(true)))
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/profile"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      const toggle = () => find('[role="switch"][aria-label="Host STT"]')
      assert.equal(toggle()?.getAttribute("aria-checked"), "true")
      await click(toggle())
      await settle()
      assert.deepEqual(wrote, [{ key: "stt.enabled", value: false }])
      assert.equal(toggle()?.getAttribute("aria-checked"), "false")
    },
  )
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("ntfy opens from Advanced settings, says the token is set without showing it, and saves a topic", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://ntfy-page.invalid/v1", apiKey: "own" },
  ])
  let held: Record<string, unknown> = { configured: false, topic: null, token_set: true }
  const wrote: unknown[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["push_ntfy"] }))
    if (url.includes("/api/plugins/gots/push/ntfy")) {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body))
        wrote.push(body)
        held = { ...held, ...body, configured: true }
      }
      return new Response(JSON.stringify(held))
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/profile"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      await click(
        [...document.querySelectorAll("main button")].find(
          (b) => b.textContent === "Advanced settings",
        ) ?? null,
      )
      await click(
        [...document.querySelectorAll("main button")].find((b) =>
          b.textContent?.startsWith("ntfy"),
        ) ?? null,
      )
      await settle()
      const main = () => find("main")?.textContent ?? ""
      assert.match(main(), /Access tokenSet/)
      assert.match(main(), /TopicNot set/)
      assert.match(main(), /https:\/\/ntfy\.sh/)
      await leave()
      await click(
        [...document.querySelectorAll("main button")].find((b) =>
          b.textContent?.startsWith("Topic"),
        ) ?? null,
      )
      const field = find('[role="dialog"] input[aria-label="Topic"]') as HTMLInputElement
      assert.ok(field.value.length > 10, "a fresh topic is one nobody can guess")
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          field,
          "hermes-alerts",
        )
        field.dispatchEvent(new Event("input", { bubbles: true }))
      })
      await click(
        [...document.querySelectorAll('[role="dialog"] button')].find(
          (b) => b.textContent === "Save",
        ) ?? null,
      )
      await settle()
      assert.deepEqual(wrote[0], { topic: "hermes-alerts" })
      assert.match(main(), /Topichermes-alerts/)
    },
  )
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("Browser asks before handing the bot your Chrome, then shows WebBridge's rows", async () => {
  await saveSettings({ developer: true, kimiWebBridge: true })
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://either.invalid/v1", apiKey: "own" },
  ])
  let held: Record<string, unknown> = { mode: "builtin", status: null }
  const wrote: unknown[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["webbridge"] }))
    if (url.endsWith("/api/plugins/gots/webbridge")) {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body))
        wrote.push(body)
        held = { ...held, ...body, status: { state: "daemon_down" } }
      }
      return new Response(JSON.stringify(held))
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/profile/web-browser"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      const main = () => find("main")?.textContent ?? ""
      assert.match(main(), /Browses withHermes/)
      assert.doesNotMatch(main(), /Kimi WebBridge/)
      await click(
        [...document.querySelectorAll("main button")].find((b) =>
          b.textContent?.startsWith("Browses with"),
        ) ?? null,
      )
      await click(find('[role="radio"][aria-checked="false"]'))
      await settle()
      assert.ok(find('[role="alertdialog"]'), "your Chrome is asked for first")
      assert.deepEqual(wrote, [])
      await click(
        [...document.querySelectorAll('[role="alertdialog"] button')].find(
          (b) => b.textContent === "Use Chrome",
        ) ?? null,
      )
      await settle()
      assert.deepEqual(wrote, [{ mode: "alongside" }])
      assert.match(main(), /WebBridge isn’t running on your computer/)
      assert.ok(find('[role="switch"][aria-label="Page scripts"]'))
    },
  )
  globalThis.fetch = realFetch
  await db.profiles.clear()
  await db.settings.clear()
})

test("a tab of your Chrome is taken over full screen, typed in, handed back, and closed from the list", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://chrome.invalid/v1", apiKey: "own" },
  ])
  const wrote: [string, unknown][] = []
  let tab: Record<string, unknown> | undefined = {
    tab: 7,
    url: "https://books.example/sign-in",
    title: "The Bookshop",
    lent: false,
    control: "bot",
    waiting: { message: "Sign in to the bookshop.", session: "c1" },
  }
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input))
    const route = pathname.split("/api/plugins/gots")[1]
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    if (route === "/info") return json({ features: ["browse"] })
    if (route === "/chats") return json({ chats: {} })
    if (init?.method === "POST") wrote.push([route, JSON.parse(String(init.body))])
    if (route === "/browse") return json({ mode: "alongside", status: "ready", tabs: tab ? [tab] : [] })
    if (route === "/browse/frame")
      return tab
        ? json({ ...tab, id: "f1", image: "AA==", width: 1265, height: 757 })
        : json({ error: { message: "That tab isn’t open any more.", code: "no_tab" } }, 404)
    if (route === "/browse/control") {
      const { control } = JSON.parse(String(init?.body))
      tab = { ...tab, control, ...(control === "bot" ? { waiting: null } : {}) }
      return json({})
    }
    if (route === "/browse/input") {
      const { action } = JSON.parse(String(init?.body))
      return json({ field: action.type === "fit" ? null : { label: "Password", secret: true } })
    }
    if (route === "/browse/close") {
      tab = undefined
      return json({})
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  const main = () => find("main")?.textContent ?? ""
  const button = (words: string) =>
    [...document.querySelectorAll("button, [role=menuitem]")].find(
      (b) => b.textContent === words || b.getAttribute("aria-label") === words,
    ) ?? null
  // A picture is measured before its page is asked to take the room it has, and jsdom lays nothing out.
  const room = { clientWidth: 390, clientHeight: 740 }
  const laid = Object.keys(room).map(
    (side) => [side, Object.getOwnPropertyDescriptor(Element.prototype, side)!] as const,
  )
  for (const [side, was] of laid)
    Object.defineProperty(Element.prototype, side, {
      ...was,
      get(this: Element) {
        return this.hasAttribute("data-browse-page")
          ? room[side as keyof typeof room]
          : was.get!.call(this)
      },
    })
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/profile/devices"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(() => /Sign in to the bookshop/.test(main()), "the tab it is stuck in is listed")
      await click(
        [...document.querySelectorAll("main button")].find((b) =>
          b.textContent?.startsWith("The Bookshop"),
        ) ?? null,
      )
      await until(() => Boolean(button("Take over")), "the tab opens")
      await until(() => Boolean(find("[data-browse-page]")), "its page is drawn")
      await click(button("More for this tab"))
      await until(() => Boolean(button("Zoom in")), "its menu opens")
      assert.equal(button("Type into the page"), null, "it is the bot’s")
      await click(button("Zoom in"))
      assert.deepEqual(wrote, [], "looking closer asks the page nothing")
      await click(button("Take over"))
      await until(() => Boolean(button("Hand back")), "the tab is yours")
      await until(() => wrote.length === 2, "the page takes the screen’s size")
      await click(button("More for this tab"))
      await until(() => Boolean(button("Type into the page")), "typing is offered")
      await click(button("Type into the page"))
      await until(() => Boolean(button("Next field")), "the keys are out")
      await click(button("Next field"))
      await until(() => Boolean(find('input[type="password"]')), "a password hides its words")
      await click(button("Hand back"))
      await until(() => Boolean(button("Take over")), "the bot has it back")
      assert.equal(find("[data-browse-page]")?.closest("section")?.textContent?.includes("Sign in to"), false, "nothing is waiting any more")
      assert.deepEqual(wrote, [
        ["/browse/control", { tab: 7, control: "human" }],
        ["/browse/input", { tab: 7, action: { type: "fit", width: 390, height: 740 } }],
        ["/browse/input", { tab: 7, action: { type: "key", key: "Tab" } }],
        ["/browse/control", { tab: 7, control: "bot" }],
      ])
      await click(button("Take over"))
      await until(() => Boolean(button("Hand back")), "yours again")
      assert.equal(button("Next field"), null, "the keys stay in until they are asked for")
      await click(button("Close the browser"))
      await until(() => Boolean(button("Close The Bookshop")), "the list again")
      await click(button("Close The Bookshop"))
      await until(() => /has no tabs open/.test(main()), "the closed tab leaves the list")
    },
  )
  for (const [side, was] of laid) Object.defineProperty(Element.prototype, side, was)
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("browse is the way into your Chrome, and one that isn't set up opens a chat that sets it up", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://bridge.invalid/v1", apiKey: "own" },
  ])
  const wrote: [string, unknown][] = []
  let browse = { mode: "builtin", status: null as string | null, tabs: [] }
  let bridge: Record<string, unknown> = { mode: "builtin", url: "http://127.0.0.1:10086", status: null }
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const body = init?.method === "POST" ? JSON.parse(String(init.body)) : undefined
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["webbridge", "browse"] }))
    if (url.endsWith("/api/plugins/gots/browse")) {
      if (body) {
        wrote.push(["browse", body])
        browse = { ...browse, ...body, status: "not_paired" }
        bridge = { ...bridge, mode: "builtin" }
      }
      return new Response(JSON.stringify(browse))
    }
    if (url.endsWith("/api/plugins/gots/webbridge")) {
      if (body) {
        wrote.push(["webbridge", body])
        bridge = { ...bridge, ...body, status: { state: "daemon_down" } }
        browse = { ...browse, mode: "builtin", status: null }
      }
      return new Response(JSON.stringify(bridge))
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  const main = () => find("main")?.textContent ?? ""
  const press = async (selector: string, words: string) =>
    click(
      [...document.querySelectorAll(selector)].find((b) => b.textContent?.startsWith(words)) ?? null,
    )
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/profile/web-browser"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(() => /Browses withHermes/.test(main()), "the page reads")
      await press("main button", "Browses with")
      await press('[role="radio"]', "Your Chrome only")
      await press('[role="alertdialog"] button', "Use Chrome")
      await until(() => /No Chrome is paired yet/.test(main()), "browse says what is missing")
      assert.doesNotMatch(main(), /Reaches it through|WebBridge/, "WebBridge is Developer’s")
      assert.equal(
        find('main a[aria-label="Learn more about browse"]')?.getAttribute("href"),
        "https://github.com/anomalyco/browse",
      )
      await press("main button", "Ask Hermes to set up")
      const box = () => find('textarea[aria-label="Message Hermes"]') as HTMLTextAreaElement | null
      await until(() => /browse install/.test(box()?.value ?? ""), "the setup waits in the box")
      assert.equal(box()?.value, SETUP_PROMPT)
      assert.deepEqual(wrote, [["browse", { mode: "browse" }]], "nothing is sent for you")
    },
  )
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("the Devices tab says what is missing, with one Ask button, over any past visits", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://unset.invalid/v1", apiKey: "own" },
  ])
  let sessions: unknown[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const route = new URL(String(input)).pathname.split("/api/plugins/gots")[1]
    const json = (body: unknown) => new Response(JSON.stringify(body))
    if (route === "/info") return json({ features: ["browse", "browser", "browser_sessions"] })
    if (route === "/browse") return json({ mode: "alongside", status: "not_installed", tabs: [] })
    if (route === "/browser/sessions") return json({ sessions })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  const main = () => find("main")?.textContent ?? ""
  const screen = () => (
    <MemoryRouter initialEntries={["/bot/p1/profile/devices"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>
  )
  await mount(screen(), async () => {
    await until(() => /browse isn’t installed on its host/.test(main()), "the card says what is missing")
    const asks = [...document.querySelectorAll("main button")].filter(
      (b) => b.textContent === "Ask Hermes to set up",
    )
    assert.equal(asks.length, 1, "one join press on the Browser card")
    assert.equal(
      find('main a[aria-label="Learn more about browse"]')?.getAttribute("href"),
      "https://github.com/anomalyco/browse",
    )
    await settle()
    assert.doesNotMatch(main(), /Open tabs|hasn’t browsed/, "nothing under the card while there is nothing to use")
  })
  sessions = [{ id: "s1", title: "Parcel news", url: "https://post.example/", at: "", browser: "builtin" }]
  await mount(screen(), async () => {
    await until(() => /Ask Hermes to set up.*Parcel news/.test(main()), "what it visited stays")
  })
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("the Devices tab draws one Pair a phone button after two re-renders", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://phone.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const route = new URL(String(input)).pathname.split("/api/plugins/gots")[1]
    const json = (body: unknown) => new Response(JSON.stringify(body))
    if (route === "/info")
      return json({ features: ["phone", "browse", "browser", "browser_sessions"] })
    if (route === "/phone") return json({ status: "not_paired", pairing: null, failed: null })
    if (route === "/browse") return json({ mode: "alongside", status: "not_installed", tabs: [] })
    if (route === "/browser/sessions") return json({ sessions: [] })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  let redraw = () => undefined
  function Screen() {
    const [n, setN] = useState(0)
    redraw = () => setN((value) => value + 1)
    return (
      <div data-redraw={n}>
        <MemoryRouter initialEntries={["/bot/p1/profile/devices"]}>
          <Routes>
            <Route path="/bot/:botId/*" element={<BotHubScreen />} />
          </Routes>
        </MemoryRouter>
      </div>
    )
  }
  const phones = () => ((find("main")?.textContent ?? "").match(/Pair a phone/g) ?? []).length
  await mount(<Screen />, async () => {
    await until(() => phones() > 0, "the Phone card is drawn")
    assert.equal(phones(), 1, "the Devices tab draws one Pair a phone button")
    for (let n = 0; n < 2; n += 1) {
      await act(async () => redraw())
      await settle()
      assert.equal(phones(), 1, "the Devices tab keeps one Pair a phone button")
    }
  })
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("the Devices tab leads with Browser and Chrome, and opens the browser settings back to Devices", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://devicetab.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const route = new URL(String(input)).pathname.split("/api/plugins/gots")[1]
    const json = (body: unknown) => new Response(JSON.stringify(body))
    if (route === "/info")
      return json({ features: ["webbridge", "browse", "browser", "browser_sessions", "phone"] })
    if (route === "/webbridge")
      return json({
        mode: "alongside",
        url: "http://127.0.0.1:10086",
        scripts: false,
        default_url: "http://127.0.0.1:10086",
        status: { state: "ready", version: "1.0.0", update: false },
      })
    if (route === "/browse")
      return json({
        mode: "alongside",
        status: "ready",
        tabs: [
          {
            tab: 7,
            url: "https://post.example/track",
            title: "Track a parcel",
            lent: false,
            control: "bot",
          },
        ],
      })
    if (route === "/phone")
      return json({
        status: "ready",
        model: "Pixel 4",
        locked: false,
        control: "bot",
        pairing: null,
        failed: null,
      })
    if (route === "/browser/sessions") return json({ sessions: [] })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  const main = () => find("main")?.textContent ?? ""
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/profile/devices"]}>
        <Path />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => /Connected via browse/.test(main()), "the browser card reads")
        assert.match(main(), /BrowserHermes & Your Chrome/, "the Browser row carries the mode")
        assert.match(main(), /ChromeConnected via browse/, "the Chrome row carries its way in")
        assert.match(main(), /PhonePixel 4Connected/, "the phone card reads")
        assert.match(main(), /Open tabs.*Track a parcel/, "its open tabs sit under the cards")
        const row = [...document.querySelectorAll("main button")].find((b) =>
          b.textContent?.startsWith("Browser"),
        )
        await click(row ?? null)
        await until(() => /Browses with/.test(main()), "the browser settings page opens")
        assert.equal(find("[data-path]")?.textContent, "/bot/p1/profile/web-browser")
        const back =
          find('button[aria-label="Back to Devices"]') ?? find('main [aria-label="Back"]')
        await click(back)
        await until(() => /Connected via browse/.test(main()), "Back returns to Devices")
        assert.equal(find("[data-path]")?.textContent, "/bot/p1/profile/devices")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("the old profile/browser address opens the Devices tab", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://olddevice.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const route = new URL(String(input)).pathname.split("/api/plugins/gots")[1]
    if (route === "/info")
      return json({ features: ["browse", "browser", "browser_sessions"] })
    if (route === "/browse") return json({ mode: "alongside", status: "ready", tabs: [] })
    if (route === "/browser/sessions") return json({ sessions: [] })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/profile/browser"]}>
        <Path />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(
          () => find("[data-path]")?.textContent === "/bot/p1/profile/devices",
          "the old address lands on Devices",
        )
        assert.match(find("main")?.textContent ?? "", /Connected via browse/)
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("the Devices tab still draws the built-in Browser when the host offers no WebBridge", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://builtinonly.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const route = new URL(String(input)).pathname.split("/api/plugins/gots")[1]
    if (route === "/info") return json({ features: ["browser", "browser_sessions"] })
    if (route === "/browser/sessions") return json({ sessions: [] })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/profile/devices"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        const main = () => find("main")?.textContent ?? ""
        await until(() => /Hermes’s browser/.test(main()), "the built-in browser row shows")
        await settle()
        assert.match(main(), /BrowserHermes’s browser/)
        assert.equal(
          [...document.querySelectorAll("main button")].filter((b) =>
            b.textContent?.startsWith("Browser"),
          ).length,
          0,
          "no settings row when the host has no WebBridge page",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("the Devices tab shows the browser joining through WebBridge and the phone's pairing code", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://joining.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const route = new URL(String(input)).pathname.split("/api/plugins/gots")[1]
    if (route === "/info")
      return json({ features: ["webbridge", "browse", "phone", "browser", "browser_sessions"] })
    if (route === "/webbridge")
      return json({
        mode: "webbridge",
        url: "http://127.0.0.1:10086",
        scripts: false,
        default_url: "http://127.0.0.1:10086",
        status: { state: "no_extension", version: null, update: false },
      })
    if (route === "/browse") return json({ mode: "builtin", status: null, tabs: [] })
    if (route === "/phone")
      return json({
        status: "pairing",
        pairing: {
          user_code: "KQ4M-7TXB-2WPA",
          verify_url: "https://droidpod.example/oauth/device",
        },
        failed: null,
      })
    if (route === "/browser/sessions") return json({ sessions: [] })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  const main = () => find("main")?.textContent ?? ""
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/profile/devices"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => /Chrome’s extension isn’t connected/.test(main()), "the browser state reads")
        assert.match(main(), /BrowserYour Chrome only/, "the mode is the Chrome-only one")
        assert.match(main(), /http:\/\/127\.0\.0\.1:10086/, "the address shows")
        assert.match(main(), /Through Kimi WebBridge/)
        assert.match(main(), /Waiting for you on the phone/)
        assert.match(main(), /KQ4M-7TXB-2WPA/, "the pairing code shows")
        const labels = [...document.querySelectorAll("main button")].map((b) => b.textContent)
        assert.ok(labels.includes("Approve on the phone"))
        assert.ok(labels.includes("Cancel"))
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("the Devices tab says when browse stopped and the phone isn't answering", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://notanswering.invalid/v1", apiKey: "own" },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const route = new URL(String(input)).pathname.split("/api/plugins/gots")[1]
    if (route === "/info")
      return json({ features: ["webbridge", "browse", "phone", "browser", "browser_sessions"] })
    if (route === "/webbridge")
      return json({
        mode: "builtin",
        url: "http://127.0.0.1:10086",
        scripts: false,
        default_url: "http://127.0.0.1:10086",
        status: { state: "unknown", version: null, update: false },
      })
    if (route === "/browse") return json({ mode: "alongside", status: "stopped", tabs: [] })
    if (route === "/phone") return json({ status: "unreachable", pairing: null, failed: null })
    if (route === "/browser/sessions") return json({ sessions: [] })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  const main = () => find("main")?.textContent ?? ""
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/profile/devices"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => /browse isn’t running on its host/.test(main()), "the browser state reads")
        assert.match(main(), /Run browse status there/)
        assert.match(main(), /The phone isn’t answering/)
        assert.match(main(), /BrowserHermes & Your Chrome/)
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("with Developer's switch on a bot may reach your Chrome through WebBridge, and may leave it with the switch off", async () => {
  await saveSettings({ developer: true, kimiWebBridge: true })
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://bridge.invalid/v1", apiKey: "own" },
  ])
  const wrote: [string, unknown][] = []
  let browse = { mode: "builtin", status: null as string | null, tabs: [] }
  let bridge: Record<string, unknown> = { mode: "builtin", url: "http://127.0.0.1:10086", status: null }
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const body = init?.method === "POST" ? JSON.parse(String(init.body)) : undefined
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["webbridge", "browse"] }))
    if (url.endsWith("/api/plugins/gots/browse")) {
      if (body) {
        wrote.push(["browse", body])
        browse = { ...browse, ...body, status: "not_paired" }
        bridge = { ...bridge, mode: "builtin" }
      }
      return new Response(JSON.stringify(browse))
    }
    if (url.endsWith("/api/plugins/gots/webbridge")) {
      if (body) {
        wrote.push(["webbridge", body])
        bridge = { ...bridge, ...body, status: { state: "daemon_down" } }
        browse = { ...browse, mode: "builtin", status: null }
      }
      return new Response(JSON.stringify(bridge))
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  const main = () => find("main")?.textContent ?? ""
  const press = async (selector: string, words: string) =>
    click(
      [...document.querySelectorAll(selector)].find((b) => b.textContent?.startsWith(words)) ?? null,
    )
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/profile/web-browser"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(() => /Browses withHermes/.test(main()), "the page reads")
      await press("main button", "Browses with")
      await press('[role="radio"]', "Your Chrome only")
      await press('[role="alertdialog"] button', "Use Chrome")
      await until(() => /No Chrome is paired yet/.test(main()), "browse says what is missing")
      assert.match(main(), /Reaches it throughbrowse/)
      await press("main button", "Reaches it through")
      await press('[role="radio"]', "Kimi WebBridge")
      await until(() => /WebBridge isn’t running/.test(main()), "WebBridge takes its place")
      await saveSettings({ kimiWebBridge: false })
      await settle()
      await press("main button", "Reaches it through")
      await press('[role="radio"]', "browse")
      await until(() => /No Chrome is paired yet/.test(main()), "browse is back")
      assert.ok(
        ![...document.querySelectorAll("main button")].some((b) =>
          b.textContent?.startsWith("Reaches it through"),
        ),
        "with nothing to choose between, the row goes",
      )
      assert.deepEqual(wrote, [
        ["browse", { mode: "browse" }],
        ["webbridge", { mode: "webbridge" }],
        ["browse", { mode: "browse" }],
      ])
    },
  )
  globalThis.fetch = realFetch
  await db.profiles.clear()
  await db.settings.clear()
})

test("Delegation leads with the Subagent model, and a pick writes the host's delegation", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://delegation.invalid/v1", apiKey: "own" },
  ])
  const wrote: unknown[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(
        JSON.stringify({ features: ["delegation_page", "delegation_model", "host_model"] }),
      )
    if (url.endsWith("/api/plugins/gots/delegation-settings"))
      return new Response(
        JSON.stringify({
          delegation: {
            fields: [{ key: "delegation.max_iterations", kind: "number", section: "" }],
            values: { "delegation.max_iterations": 250 },
            defaults: {},
          },
        }),
      )
    if (url.endsWith("/api/plugins/gots/delegation")) {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body))
        wrote.push(body)
        return new Response(JSON.stringify({ delegation: body.delegation }))
      }
      return new Response(JSON.stringify({ delegation: null, custom: false }))
    }
    if (url.includes("/api/model/options"))
      return new Response(
        JSON.stringify({
          model: "main-model",
          provider: "acme",
          providers: [{ slug: "acme", name: "Acme", models: ["main-model", "small-model"] }],
        }),
      )
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/profile"]}>
      <NavigationType />
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      const row = [...document.querySelectorAll("main button")].find(
        (b) => b.textContent === "Advanced settings",
      )
      await click(row ?? null)
      const page = [...document.querySelectorAll("main button")].find((b) =>
        b.textContent?.startsWith("Delegation"),
      )
      await click(page ?? null)
      await settle()
      assert.equal(find("[data-nav]")?.getAttribute("data-nav"), "PUSH", "a page is a step in")
      const main = () => find("main")?.textContent ?? ""
      assert.match(main(), /Subagent model\s*Same as Model/, "no pick reads as the bot's own")
      assert.ok(main().indexOf("Subagent model") < main().indexOf("Max iterations"), "it leads")
      const subagent = [...document.querySelectorAll("main button")].find((b) =>
        b.textContent?.startsWith("Subagent model"),
      )
      await click(subagent ?? null)
      await settle()
      const acme = [...document.querySelectorAll('[role="dialog"] button')].find((b) =>
        b.textContent?.includes("Acme"),
      )
      await click(acme ?? null)
      const small = [...document.querySelectorAll('[role="dialog"] button')].find((b) =>
        b.textContent?.includes("small-model"),
      )
      assert.ok(small, "the chooser lists the host's models")
      await click(small ?? null)
      await settle()
      assert.deepEqual(wrote, [{ delegation: { provider: "acme", model: "small-model" } }])
      assert.match(main(), /Subagent model\s*small-model/)
      await click(find('main [aria-label="Back"]'))
      await settle()
      assert.equal(find("[data-nav]")?.getAttribute("data-nav"), "POP", "Back steps out of it")
      assert.match(main(), /Advanced settings/)
      assert.match(main(), /DelegationSubagent limits and approvals/, "it returns to Advanced")
      await click(find('main [aria-label="Back"]'))
      await settle()
      assert.ok(find('[aria-label="Profile sections"]'), "and Back again returns to the profile")
    },
  )
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("Roster opens beside the sidebar without a notch", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1), profile("p2", "Scout", 2)])
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0 }) as DOMRect
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        assert.ok(find('aside[aria-label="Sidebar"]'), "a desktop draws the sidebar")
        await click(find('aside[aria-label="Sidebar"] button[aria-haspopup="dialog"]'))
        assert.ok(find('[role="dialog"][aria-label="Switch bots"]'), "Roster opens from the card")
        assert.ok(find('[data-roster-at="side"]'), "Roster opens beside the sidebar")
        absent("[data-roster-notch]", "no notch points at nothing")
        await click(find('main'))
        assert.ok(
          find('[role="dialog"][aria-label="Switch bots"]'),
          "Roster stays while it leaves",
        )
        await leave()
        absent('[role="dialog"][aria-label="Switch bots"]', "Roster closes after leaving")
      },
    )
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.profiles.clear()
  }
})

test("a sidebar opening resized to a phone keeps Roster's notch", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1), profile("p2", "Scout", 2)])
  let width = 1400
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width, height: 900, top: 0, left: 0, right: width, bottom: 900, x: 0, y: 0 }) as DOMRect
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await click(find('aside[aria-label="Sidebar"] button[aria-haspopup="dialog"]'))
        assert.ok(find('[data-roster-at="side"]'), "Roster opens beside the sidebar")
        absent("[data-roster-notch]", "with no notch")
        width = 390
        const face = find("[data-device]")
        const watcher = (
          globalThis as unknown as {
            __resizeObservers: { watching: Element[]; report: () => void }[]
          }
        ).__resizeObservers.find((one) => one.watching.includes(face!))
        assert.ok(watcher, "the screen watches its own width")
        await act(async () => watcher!.report())
        await settle()
        assert.ok(find('[role="dialog"][aria-label="Switch bots"]'), "Roster stays open")
        assert.ok(find("[data-roster-notch]"), "a phone shows the notch under its header face")
      },
    )
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.profiles.clear()
  }
})

test("a hold on the Chat face opens Roster under it with the notch", async () => {
  await db.profiles.bulkPut([profile("p1", "Hermes", 1), profile("p2", "Scout", 2)])
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0 }) as DOMRect
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        const face = find('button[aria-label*="Tap for its profile"]')
        assert.ok(face, "the Chat face is on screen")
        await openRoster(face)
        assert.ok(find('[role="dialog"][aria-label="Switch bots"]'), "Roster opens")
        const at = find('[data-roster-at="face"]')
        assert.ok(at, "Roster opens under the Chat face")
        assert.ok(at?.classList.contains("top-[94px]"), "12 px under the face, closer to the coin")
        assert.ok(at?.classList.contains("transition-[top]"), "and moves there with motion")
        assert.ok(at?.parentElement?.contains(find("main")), "in the chat column, not beside the sidebar")
        assert.ok(find("[data-roster-notch]"), "with the top notch")
        const fold = find(".status-pill-away")
        assert.ok(fold?.hasAttribute("data-away"), "the status pill folds away from under the face")
        assert.ok(fold?.hasAttribute("inert"), "and the folded pill takes no press")
      },
    )
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.profiles.clear()
  }
})


test("the profile lists speech-to-text keys under Providers, and its page writes a speech key", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://speech.invalid/v1", apiKey: "own" },
  ])
  let speechMask: string | null = "gsk-...7c11"
  const stt = () => ({
    providers: [
      { name: "groq", masked: speechMask, key_set: Boolean(speechMask), env: "GROQ_API_KEY" },
      { name: "openai", masked: null, key_set: false, env: "OPENAI_API_KEY", base_url: "" },
    ],
  })
  const wrote: unknown[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["llm_providers", "stt_keys"] }))
    if (url.endsWith("/api/plugins/gots/llm-providers"))
      return new Response(
        JSON.stringify({
          llm: {
            providers: [
              { slug: "groq", label: "Groq", env: "GROQ_API_KEY", masked: speechMask },
              { slug: "openai", label: "OpenAI", env: "OPENAI_API_KEY", masked: null },
            ],
            endpoints: [],
          },
        }),
      )
    if (url.endsWith("/api/plugins/gots/speech"))
      return new Response(JSON.stringify({ speech: { stt: stt() } }))
    if (url.endsWith("/api/plugins/gots/stt/key")) {
      const body = JSON.parse(String(init?.body))
      wrote.push(body)
      speechMask = "gsk-...9b1c"
      return new Response(JSON.stringify({ object: "gots.stt", stt: stt() }))
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/profile"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      await settle()
      const main = () => find("main")?.textContent ?? ""
      assert.match(main(), /Groq \(speech-to-text\)Key gsk-\.\.\.7c11/, "a speech key shows under Providers")
      assert.ok(
        [...document.querySelectorAll("main button")].some((b) =>
          b.textContent?.startsWith("Add new provider"),
        ),
        "the adding row is named Add new provider",
      )
      await click(
        [...document.querySelectorAll("main button")].find((b) =>
          b.textContent?.startsWith("Add new provider"),
        ) ?? null,
      )
      await settle()
      await settle()
      assert.match(main(), /Groq \(speech-to-text\)Key gsk-\.\.\.7c11/)
      assert.match(main(), /OpenAI \(speech-to-text\)Not set/)
      await click(
        [...document.querySelectorAll("main button")].find((b) =>
          b.textContent?.startsWith("Groq (speech-to-text)"),
        ) ?? null,
      )
      await settle()
      const field = find('[role="dialog"] input[type="password"]') as HTMLInputElement
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          field,
          "gsk-new",
        )
        field.dispatchEvent(new Event("input", { bubbles: true }))
      })
      await click(
        [...document.querySelectorAll('[role="dialog"] button')].find(
          (b) => b.textContent === "Save",
        ) ?? null,
      )
      await settle()
      assert.deepEqual(wrote, [{ provider: "groq", key: "gsk-new" }])
      assert.match(main(), /Groq \(speech-to-text\)Key gsk-\.\.\.9b1c/)
    },
  )
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("an upcoming routine on the profile opens its routine page", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://upcoming.invalid/v1", apiKey: "own" },
  ])
  const job = {
    id: "brief",
    name: "Morning brief",
    prompt: "Sum up my unread mail",
    skills: [],
    deliver: "gots",
    schedule: { kind: "cron", expr: "0 8 * * *", display: "0 8 * * *" },
    enabled: true,
    state: "scheduled",
    next_run_at: new Date(Date.now() + 3_600_000).toISOString(),
  }
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["cron_runs"] }))
    if (url.includes("/api/jobs")) return new Response(JSON.stringify({ jobs: [job] }))
    if (url.includes("/api/plugins/gots/cron/runs"))
      return new Response(JSON.stringify({ jobs: { brief: [] } }))
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  await mount(
  <MemoryRouter initialEntries={["/bot/p1/profile/upcoming"]}>
    <Routes>
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
    </Routes>
  </MemoryRouter>,
  async () => {
    await settle()
    await until(() => /Morning brief/.test(find("main")?.textContent ?? ""), "Upcoming lists the routine")
    await click(
      [...document.querySelectorAll("main button")].find((b) =>
        b.textContent?.startsWith("Morning brief"),
      ) ?? null,
    )
    await settle()
    await settle()
    assert.ok(find('section[aria-label="What it does"]'), "the routine's page opens")
    assert.match(find('section[aria-label="What it does"]')?.textContent ?? "", /Sum up my unread mail/)
    await click(find('button[aria-label="Back to Profile"]'))
    await settle()
    await settle()
    await until(
      () => Boolean(find('[aria-label="Profile sections"]')),
      "Back returns to the profile's Upcoming tab",
    )
    assert.match(find("main")?.textContent ?? "", /Morning brief/, "the Upcoming list is back")
  },
  )
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("Browser settings show a skeleton while loading, then open from the cache next time", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://browsercache.invalid/v1", apiKey: "own" },
  ])
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  let reads = 0
  const record = {
    mode: "builtin",
    url: "http://127.0.0.1:10086",
    scripts: false,
    default_url: "http://127.0.0.1:10086",
    status: { state: "unknown", version: null, update: false },
  }
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["webbridge"] }))
    if (url.endsWith("/api/plugins/gots/webbridge")) {
      reads += 1
      await gate
      return new Response(JSON.stringify(record))
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  const screen = () => (
    <MemoryRouter initialEntries={["/bot/p1/profile/web-browser"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>
  )
  try {
    await mount(screen(), async () => {
      await settle()
      assert.ok(find('[data-skeleton="web-browser"]'), "the browser page skeleton while its settings load")
      assert.doesNotMatch(find("main")?.textContent ?? "", /Hermes & Your Chrome/, "nothing loaded drawn before the answer")
      release()
      await until(() => !document.querySelector('[data-skeleton="web-browser"]'), "browser settings draw")
      assert.equal(reads, 1)
    })
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith("/api/plugins/gots/info"))
        return new Response(JSON.stringify({ features: ["webbridge"] }))
      if (url.endsWith("/api/plugins/gots/webbridge")) {
        reads += 1
        return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
      }
      return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
    }) as typeof fetch
    await mount(screen(), async () => {
      await settle()
      assert.equal(document.querySelector('[data-skeleton="web-browser"]'), null, "cached settings draw at once")
      absent('[data-skeleton="web-browser"]', "no skeleton over cached settings")
      assert.equal(reads, 1, "no second read inside the window")
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("a host with speech keys but no model-provider feature still opens Providers", async () => {
  await db.profiles.bulkPut([
    { ...profile("p1", "Hermes", 1), baseUrl: "https://stt-only.invalid/v1", apiKey: "own" },
  ])
  let llmCalls = 0
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["stt_keys"] }))
    if (url.endsWith("/api/plugins/gots/llm-providers")) {
      llmCalls += 1
      return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
    }
    if (url.endsWith("/api/plugins/gots/speech"))
      return new Response(
        JSON.stringify({
          speech: {
            stt: {
              providers: [
                { name: "groq", masked: "gsk-...7c11", key_set: true, env: "GROQ_API_KEY" },
                { name: "openai", masked: null, key_set: false, env: "OPENAI_API_KEY" },
              ],
            },
          },
        }),
      )
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/profile"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      await settle()
      const main = () => find("main")?.textContent ?? ""
      assert.match(main(), /GroqKey gsk-\.\.\.7c11/)
      await click(
        [...document.querySelectorAll("main button")].find((b) =>
          b.textContent?.startsWith("Add new provider"),
        ) ?? null,
      )
      await settle()
      await settle()
      assert.equal(llmCalls, 0, "no model-provider read on a host without that feature")
      assert.match(main(), /OpenAINot set/, "the Providers page opens with speech rows")
      assert.ok(find('h1, header'), "the Providers page frame draws")
    },
  )
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("an expired browser answer never hides a failed read", async () => {
  const held = {
    ...profile("stale", "Hermes", 1),
    baseUrl: "https://stale.invalid/v1",
    apiKey: "own",
  }
  await db.profiles.bulkPut([held])
  localStorage.setItem(
    "gots-next:webbridge:stale",
    JSON.stringify({
      baseUrl: held.baseUrl,
      at: 0,
      record: {
        mode: "builtin",
        url: "http://127.0.0.1:10086",
        scripts: false,
        default_url: "http://127.0.0.1:10086",
        status: { state: "unknown", version: null, update: false },
      },
    }),
  )
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return new Response(JSON.stringify({ features: ["webbridge"] }))
    if (url.endsWith("/api/plugins/gots/webbridge")) throw new TypeError("Failed to fetch")
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/stale/profile/web-browser"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        const main = () => find("main")?.textContent ?? ""
        assert.match(main(), /Failed to fetch/, "the failed read is said, not hidden by the stale copy")
        assert.ok(find('button[aria-label="Try again"]'), "a retry is offered")
        assert.doesNotMatch(main(), /Browses with/, "the stale settings are not shown as current")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    localStorage.removeItem("gots-next:webbridge:stale")
    await db.profiles.clear()
  }
})

const appearancePage = () =>
  [...(find("main")?.querySelectorAll("button") ?? [])].find((b) =>
    b.textContent?.includes("Appearance"),
  ) ?? null

async function openSettingsAppearance() {
  await click(find('button[aria-label^="Menu"]'))
  await click(find('aside[aria-label="Menu"] button[aria-label="Settings"]'))
  await until(() => !find('aside[aria-label="Menu"]'), "the menu closes")
  await click(appearancePage())
  await until(() => find("h1")?.textContent === "Appearance", "Appearance draws")
}

test("Android back runs the page transition its header Back runs", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = () => new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  window.history.replaceState(null, "", "/bot/p1/chat")
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  const root = document.documentElement
  delete root.dataset.page
  delete root.dataset.morph
  delete root.dataset.morphDir
  delete root.dataset.swap
  root.style.removeProperty("--page-dir")
  const vt = installViewTransitions()
  try {
    await mount(
      <BrowserRouter useTransitions={false}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </BrowserRouter>,
      async () => {
        await settle()
        await until(() => Boolean(find("textarea")), "chat loads")
        await openSettingsAppearance()
        await vt.endAll()

        let before = vt.started
        await click(find('main button[aria-label^="Back"]'))
        await until(() => window.location.pathname === "/bot/p1/settings", "header Back lands")
        assert.equal(vt.started - before, 1, "header Back starts a view transition")
        assert.equal(root.dataset.page, "settings", "header Back uses the Settings pattern")
        assert.equal(root.style.getPropertyValue("--page-dir"), "-1", "header Back slides backward")
        await vt.endAll()

        await click(appearancePage())
        await until(() => find("h1")?.textContent === "Appearance", "Appearance draws again")
        await vt.endAll()
        before = vt.started
        let answer = ""
        await act(async () => {
          answer = answerBackPress()
          await new Promise((resolve) => setTimeout(resolve, 0))
        })
        await settle()
        await until(() => window.location.pathname === "/bot/p1/settings", "Android back lands")
        assert.equal(answer, "history", "Android back steps history")
        assert.equal(vt.started - before, 1, "Android back starts the same view transition")
        assert.equal(root.dataset.page, "settings", "Android back uses the Settings pattern")
        assert.equal(root.style.getPropertyValue("--page-dir"), "-1", "Android back slides backward")
        await vt.endAll()
      },
    )
  } finally {
    vt.restore()
    delete root.dataset.page
    delete root.dataset.morph
    delete root.dataset.morphDir
    root.style.removeProperty("--page-dir")
    globalThis.fetch = realFetch
    await db.profiles.clear()
    window.history.replaceState(null, "", "/")
  }
})

test("browser Back and Forward animate their page transitions", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = () => new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  window.history.replaceState(null, "", "/bot/p1/chat")
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  const root = document.documentElement
  delete root.dataset.page
  delete root.dataset.morph
  delete root.dataset.morphDir
  delete root.dataset.swap
  root.style.removeProperty("--page-dir")
  const vt = installViewTransitions()
  try {
    await mount(
      <BrowserRouter useTransitions={false}>
        <HistoryControls />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </BrowserRouter>,
      async () => {
        await settle()
        await until(() => Boolean(find("textarea")), "chat loads")
        await openSettingsAppearance()
        await vt.endAll()

        let before = vt.started
        await click(find("[data-history-back]"))
        await until(() => window.location.pathname === "/bot/p1/settings", "browser Back lands")
        await settle()
        assert.equal(vt.started - before, 1, "browser Back starts a view transition")
        assert.equal(root.dataset.page, "settings", "browser Back keeps the Settings pattern")
        assert.equal(root.style.getPropertyValue("--page-dir"), "-1", "browser Back slides backward")
        await vt.endAll()

        before = vt.started
        await click(find("[data-history-forward]"))
        await until(
          () => window.location.pathname === "/bot/p1/settings/appearance",
          "browser Forward lands",
        )
        await settle()
        assert.equal(vt.started - before, 1, "browser Forward starts a view transition")
        assert.equal(root.dataset.page, "settings", "browser Forward keeps the Settings pattern")
        assert.equal(root.style.getPropertyValue("--page-dir"), "1", "browser Forward slides forward")
        await vt.endAll()

        await click(find("[data-history-back]"))
        await until(() => window.location.pathname === "/bot/p1/settings", "back to Settings")
        await vt.endAll()
        before = vt.started
        await click(find("[data-history-back]"))
        await until(() => window.location.pathname === "/bot/p1/chat", "back to Chat")
        await settle()
        assert.equal(vt.started - before, 1, "browser Back from Settings to Chat animates")
        assert.equal(root.dataset.page, "top", "browser Back to Chat fades through")
        await vt.endAll()

        before = vt.started
        await click(find("[data-history-forward]"))
        await until(() => window.location.pathname === "/bot/p1/settings", "forward to Settings")
        await settle()
        assert.equal(vt.started - before, 1, "browser Forward to Settings animates")
        assert.equal(root.dataset.page, "top", "browser Forward to Settings fades through")
        await vt.endAll()
      },
    )
  } finally {
    vt.restore()
    delete root.dataset.page
    delete root.dataset.morph
    delete root.dataset.morphDir
    root.style.removeProperty("--page-dir")
    globalThis.fetch = realFetch
    await db.profiles.clear()
    window.history.replaceState(null, "", "/")
  }
})

test("a browser Back keeps the old page until its transition takes the old snapshot", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = () => new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  window.history.replaceState(null, "", "/bot/p1/chat")
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  const root = document.documentElement
  delete root.dataset.page
  delete root.dataset.morph
  delete root.dataset.morphDir
  delete root.dataset.swap
  root.style.removeProperty("--page-dir")
  const vt = installViewTransitions()
  const doc = document as unknown as {
    startViewTransition?: (update: () => void | Promise<void>) => { finished: Promise<void> }
  }
  const synced = doc.startViewTransition
  let held: (() => void) | undefined
  const ends: (() => void)[] = []
  try {
    await mount(
      <BrowserRouter useTransitions={false}>
        <HistoryControls />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </BrowserRouter>,
      async () => {
        await settle()
        await until(() => Boolean(find("textarea")), "chat loads")
        await openSettingsAppearance()
        await vt.endAll()

        doc.startViewTransition = (update) => {
          held = () => void update()
          return { finished: new Promise<void>((resolve) => ends.push(resolve)) }
        }
        await click(find("[data-history-back]"))
        await until(() => Boolean(held), "browser Back starts a transition")
        assert.equal(window.location.pathname, "/bot/p1/settings", "the address has gone back")
        assert.equal(
          find("h1")?.textContent,
          "Appearance",
          "the old page stays until the transition snapshots it",
        )
        await act(async () => {
          held?.()
          await settle()
        })
        await until(() => find("h1")?.textContent === "Settings", "the new page draws after the old snapshot")
        for (const end of ends.splice(0)) end()
      },
    )
  } finally {
    doc.startViewTransition = synced
    vt.restore()
    delete root.dataset.page
    delete root.dataset.morph
    delete root.dataset.morphDir
    root.style.removeProperty("--page-dir")
    globalThis.fetch = realFetch
    await db.profiles.clear()
    window.history.replaceState(null, "", "/")
  }
})

test("Android back morphs the profile like the header Back button", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = () => new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  window.history.replaceState(null, "", "/bot/p1/chat")
  await db.profiles.bulkPut([profile("p1", "Hermes", 1)])
  const root = document.documentElement
  delete root.dataset.page
  delete root.dataset.morph
  delete root.dataset.morphDir
  delete root.dataset.swap
  root.style.removeProperty("--page-dir")
  const vt = installViewTransitions()
  try {
    await mount(
      <BrowserRouter useTransitions={false}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </BrowserRouter>,
      async () => {
        await settle()
        await until(() => Boolean(find("textarea")), "chat loads")
        await click(find('button[aria-label*="Tap for its profile"]'))
        await until(() => Boolean(find('[aria-label="Profile sections"]')), "profile draws")
        await vt.endAll()
        const before = vt.started
        await act(async () => {
          answerBackPress()
          await new Promise((resolve) => setTimeout(resolve, 0))
        })
        await settle()
        await until(() => window.location.pathname === "/bot/p1/chat", "Android back lands on chat")
        assert.equal(vt.started - before, 1, "Android back from Profile starts a view transition")
        assert.equal(root.dataset.morph, "face", "Android back morphs the face")
        assert.equal(root.dataset.morphDir, "back", "Android back morphs backward")
        await vt.endAll()
      },
    )
  } finally {
    vt.restore()
    delete root.dataset.page
    delete root.dataset.morph
    delete root.dataset.morphDir
    globalThis.fetch = realFetch
    await db.profiles.clear()
    window.history.replaceState(null, "", "/")
  }
})

/** The address the hub is on, drawn so a test can open it again as a reload would. */
function Address() {
  return <output data-address={useLocation().pathname} />
}

test("a host tapped in Settings › Hosts opens the host's page, and its address reopens it", async () => {
  const host = "https://routed-host.example.test:8642"
  const held: Profile = {
    ...profile("p1", "Hermes", 1),
    baseUrl: `${host}/v1`,
    apiKey: "own",
  }
  await db.profiles.bulkPut([held])
  let opened = ""
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/settings"]}>
        <Address />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        const hosts = [...(find("main")?.querySelectorAll("button") ?? [])].find((b) =>
          b.textContent?.includes("Hosts"),
        )
        await click(hosts ?? null)
        await until(() => find("[data-host]") !== null, "the Hosts page lists the host")
        await click(find(`[data-host="${host}"]`))
        await settle()
        await settle()
        assert.equal(
          find("[data-address]")?.getAttribute("data-address"),
          `/bot/p1/settings/hosts/${encodeURIComponent(host)}`,
          "the address names the host, so Back and reload stay on its page",
        )
        assert.match(
          find("main")?.textContent ?? "",
          /Bots on this host/,
          "the host's page opens rather than the bot's chat",
        )
        opened = find("[data-address]")?.getAttribute("data-address") ?? ""
      },
    )
    assert.ok(opened, "the host's own address was read")
    await mount(
      <MemoryRouter initialEntries={[opened]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        assert.match(
          find("main")?.textContent ?? "",
          /Bots on this host/,
          "opening that address draws the host's page again",
        )
      },
    )
  } finally {
    await db.profiles.clear()
  }
})
