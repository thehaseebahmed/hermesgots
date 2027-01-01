import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { BrowserRouter, MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router"

import { setLayout } from "@/lib/layout-choice"
import { db, type Profile } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import { DEFAULT_PLACE_ORDER, canvasPlaceId } from "@/lib/place-order"
import { notePlaceCanvases } from "@/lib/place-canvases"
import { BotHubScreen } from "@/screens/bot-hub"
import { closeSearch, searchNow } from "@/lib/search-open"
import { click, find, mount, settle, until } from "./component-kit"

// One bot at a time is what these screens show; Lineup, the default, has tests of its own.
setLayout("spotlight")

function HistoryControls() {
  const navigate = useNavigate()
  return (
    <>
      <output data-address={useLocation().pathname + useLocation().search} />
      <button data-browser-back onClick={() => navigate(-1)}>
        Browser back
      </button>
      <button data-browser-forward onClick={() => navigate(1)}>
        Browser forward
      </button>
    </>
  )
}

const profile: Profile = {
  id: "history",
  name: "Hermes",
  baseUrl: "https://hub-history.invalid/v1",
  apiKey: "",
  model: "",
  botId: "hermes",
  createdAt: 1,
  updatedAt: 1,
}
const address = () => find("[data-address]")?.getAttribute("data-address")
const route = (page: string) => `/bot/history/${page}`
const at = (page: string) => until(() => address() === route(page), `the address is ${page}`)
const type = async (field: HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, value)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
const hub = () => (
  <MemoryRouter initialEntries={[route("chat")]}>
    <HistoryControls />
    <Routes>
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
    </Routes>
  </MemoryRouter>
)

globalThis.fetch = () => new Response(JSON.stringify({ error: "not found" }), { status: 404 })

test("page Back and browser Back both return to the page that opened the profile", async () => {
  await db.profiles.put(profile)
  try {
    await mount(hub(), async () => {
      await settle()
      await click(find('nav[aria-label="Places"] button[aria-label="Canvas"]'))
      await at("canvas")
      await click(find('button[aria-label*="Tap for its profile"]'))
      await at("profile")
      await click(find('main button[aria-label="Back"]'))
      assert.equal(
        address(),
        route("canvas"),
        "Back retraces Canvas → Profile instead of jumping to Chat",
      )
      await click(find("[data-browser-forward]"))
      await at("profile")
      await click(find("[data-browser-back]"))
      await at("canvas")
    })
  } finally {
    await db.profiles.clear()
  }
})

test("a sidebar selection goes on top of the page it was made on, so Back returns there", async () => {
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0 }) as DOMRect
  await db.profiles.put(profile)
  try {
    await mount(hub(), async () => {
      await settle()
      const side = 'aside[aria-label="Sidebar"]'
      assert.ok(find(side), "the desktop sidebar is drawn")
      await click(find(`${side} button[aria-label="Settings"]`))
      await at("settings")
      await click(
        [...document.querySelectorAll("main button")].find((b) =>
          b.textContent?.startsWith("Appearance"),
        ) ?? null,
      )
      await at("settings/appearance")
      await click(find(`${side} button[aria-label^="More"]`))
      await click(find(`${side} [data-more-place="threads"]`))
      await at("threads")
      await click(find("[data-browser-back]"))
      await at("settings/appearance")
      await click(find(`${side} button[aria-label="Settings"]`))
      await at("settings")
      await click(
        [...document.querySelectorAll("main button")].find((b) =>
          b.textContent?.startsWith("Appearance"),
        ) ?? null,
      )
      await at("settings/appearance")
      await click(find(`${side} button[aria-label="Search"]`) ?? null)
      assert.ok(searchNow().shown, "Search lies over the page")
      await at("settings/appearance")
      closeSearch()
    })
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.profiles.clear()
  }
})

test("a bot switch from Roster survives a deferred view transition", async () => {
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0 }) as DOMRect
  const documentApi = document as unknown as {
    startViewTransition?: (update: () => void | Promise<void>) => { finished: Promise<void> }
  }
  const realTransition = documentApi.startViewTransition
  documentApi.startViewTransition = (update) => {
    let finish = () => {}
    const finished = new Promise<void>((resolve) => (finish = resolve))
    setTimeout(async () => {
      try {
        await update()
      } finally {
        finish()
      }
    }, 250)
    return { finished }
  }
  window.history.replaceState(null, "", route("chat"))
  await db.profiles.bulkPut([
    profile,
    { ...profile, id: "second", name: "Scout", botId: "scout" },
  ])
  try {
    await mount(
      <BrowserRouter>
        <HistoryControls />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </BrowserRouter>,
      async () => {
        await settle()
        await at("chat")
        await click(find('aside[aria-label="Sidebar"] button[aria-haspopup="dialog"]'))
        await until(() => Boolean(find('[data-bot-id="second"]')), "Roster lists Scout")
        await click(find('[data-bot-id="second"]'))
        await until(
          () => address() === "/bot/second/chat",
          "the switch lands on Scout's chat",
        )
        await new Promise((resolve) => setTimeout(resolve, 120))
        await settle()
        assert.equal(address(), "/bot/second/chat", "a late overlay pop does not undo the switch")
        assert.equal(window.history.state?.gotsOverlay, undefined)
        assert.ok(find('textarea[aria-label="Message Scout"]'), "Scout's chat is still open")
      },
    )
  } finally {
    documentApi.startViewTransition = realTransition
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.profiles.clear()
    window.history.replaceState(null, "", "/")
  }
})

test("a direct-linked Settings page has Chat beneath it and survives Forward", async () => {
  await db.profiles.put(profile)
  try {
    await mount(
      <MemoryRouter initialEntries={[route("settings/appearance")]}>
        <HistoryControls />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await at("settings/appearance")
        await click(find("[data-browser-back]"))
        await at("chat")
        await click(find("[data-browser-forward]"))
        await at("settings/appearance")
        await click(find('main button[aria-label="Back"]'))
        await at("chat")
      },
    )
  } finally {
    await db.profiles.clear()
  }
})

test("a phone drawer selection consumes its browser entry before opening a page", async () => {
  window.history.replaceState(null, "", "/outside")
  window.history.pushState(null, "", route("chat"))
  await db.profiles.put(profile)
  try {
    await mount(
      <BrowserRouter>
        <HistoryControls />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
          <Route path="/outside" element={<p data-outside>Outside the app</p>} />
        </Routes>
      </BrowserRouter>,
      async () => {
        await at("chat")
        await click(find('button[aria-label^="Menu"]'))
        assert.ok(window.history.state.gotsOverlay, "the drawer owns a browser history entry")
        await click(find('aside[aria-label="Menu"] button[aria-label="Settings"]'))
        await at("settings")
        await until(() => !find('aside[aria-label="Menu"]'), "the drawer closes")
        await click(find("[data-browser-back]"))
        await at("chat")
        assert.equal(window.history.state.gotsOverlay, undefined, "no phantom drawer entry is left")
        await click(find("[data-browser-back]"))
        await until(() => Boolean(find("[data-outside]")), "the older browser entry is preserved")
      },
    )
  } finally {
    await db.profiles.clear()
    window.history.replaceState(null, "", "/")
  }
})

test("a routine run is a pushed page and browser Back returns to its routine", async () => {
  const realFetch = globalThis.fetch
  await db.profiles.put({ ...profile, baseUrl: "https://routine-history.invalid/v1" })
  const json = (body: unknown) => new Response(JSON.stringify(body))
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/info")) return json({ features: ["cron_runs"] })
    if (url.includes("/api/jobs"))
      return json({
        jobs: [
          {
            id: "brief",
            name: "Morning brief",
            prompt: "Read mail",
            enabled: true,
            schedule: { kind: "cron", expr: "0 8 * * *" },
          },
        ],
      })
    if (url.includes("/cron/runs"))
      return json({
        jobs: {
          brief: [
            {
              id: "run-1",
              session_id: "session-1",
              status: "completed",
              started_at: new Date().toISOString(),
            },
          ],
        },
      })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={[route("routines/brief")]}>
        <HistoryControls />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        const runButton = () =>
          [...document.querySelectorAll("main button")].find(
            (b) => b.textContent === "Open this run",
          )
        await until(() => Boolean(runButton()), "the routine's run can open")
        await click(runButton() ?? null)
        assert.equal(address(), route("routines/run/run-1"), "opening a run moves the address")
        await click(find("[data-browser-back]"))
        await at("routines/brief")
        await until(() => Boolean(runButton()), "browser Back restores the routine, not the run")
        await click(find("[data-browser-forward]"))
        await at("routines/run/run-1")
        await click(find('button[aria-label^="Back"]'))
        await at("routines/brief")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("a Shelf answer is addressable and browser Back and Forward restore it", async () => {
  const realFetch = globalThis.fetch
  await db.profiles.put({ ...profile, baseUrl: "https://shelf-history.invalid/v1" })
  const json = (body: unknown) => new Response(JSON.stringify(body))
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/info")) return json({ features: ["shelf", "shelf_ask"] })
    if (url.endsWith("/shelf/asks/ask-1") || url.endsWith("/shelf/ask"))
      return json({
        ask: {
          id: "ask-1",
          question: "What did I save?",
          state: "ready",
          error: null,
          answer: { text: "A useful answer", used: [], searched: 0 },
        },
      })
    if (url.endsWith("/shelf")) return json({ items: [] })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={[route("shelf")]}>
        <HistoryControls />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find('[data-place-launcher]')), "Shelf's compact launcher is ready")
        await click(find('[data-place-launcher] [data-slot="composer-field"]'))
        await until(() => Boolean(find("form textarea")), "Shelf's Ask box is ready")
        await type(find("form textarea") as HTMLTextAreaElement, "What did I save?")
        await click(find('form button[type="submit"]'))
        await at("shelf?ask=ask-1")
        await until(
          () => /A useful answer/.test(find("main")?.textContent ?? ""),
          "the linked answer is read",
        )
        await click(find("[data-browser-back]"))
        await at("shelf")
        assert.doesNotMatch(find("main")?.textContent ?? "", /A useful answer/)
        await click(find("[data-browser-forward]"))
        await at("shelf?ask=ask-1")
        await until(
          () => /A useful answer/.test(find("main")?.textContent ?? ""),
          "Forward restores the answer",
        )
        await click(find('main button[aria-label^="Back"]'))
        await at("shelf")
        await click(find("[data-browser-back]"))
        await at("chat")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    localStorage.clear()
  }
})

test("Back from a canvas opened from the sidebar returns to the page it was opened on", async () => {
  const canvas = {
    id: "budget",
    title: "AI usage",
    session_id: "s1",
    chat_id: "",
    version: 3,
    pinned: false,
    archived: false,
    vault: false,
    mark: "wallet",
    builds: true,
    foreign: false,
    at: Date.now(),
    docs_at: 0,
    has_widget: false,
    widget: null,
  }
  const place = canvasPlaceId("history", "budget")
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    const i = url.indexOf("/api/plugins/gots")
    const path = i >= 0 ? url.slice(i + "/api/plugins/gots".length) : new URL(url).pathname
    if (path === "/info") return new Response(JSON.stringify({ features: ["canvas"] }))
    if (path === "/canvases") return new Response(JSON.stringify({ canvases: [canvas] }))
    if (path.startsWith("/canvases/"))
      return new Response(
        JSON.stringify({ canvas: { ...canvas, html: "<p>Ok</p>", tools: [], grants: [] } }),
      )
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  await db.profiles.put({ ...profile, apiKey: "own" })
  await saveSettings({
    botPlaceOrders: { history: [...DEFAULT_PLACE_ORDER, place] },
    botPlacePinCounts: { history: 4 },
  })
  notePlaceCanvases("history", [{ id: "budget", title: "AI usage", mark: "wallet" }])
  try {
    await mount(
      <MemoryRouter initialEntries={[route("research")]}>
        <HistoryControls />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await click(find('nav[aria-label="Places"] button[data-more-toggle]'))
        await click(find(`[data-more-place="${place}"]`))
        await at("canvas/budget")
        await until(() => Boolean(find('main button[aria-label="Back to Research"]')), "its Back")
        await click(find('main button[aria-label="Back to Research"]'))
        await at("research")
        await click(find("[data-browser-forward]"))
        await at("canvas/budget")
        await click(find("[data-browser-back]"))
        await at("research")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    notePlaceCanvases("history", [])
    await db.settings.clear()
    await db.profiles.clear()
  }
})
