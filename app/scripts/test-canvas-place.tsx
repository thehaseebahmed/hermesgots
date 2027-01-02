import { openPlaceWriter } from "./place-writer-kit"
/**
 * Canvas with a real bot: the host's records read into cards, its builds into versions, the faces
 * kept in step with what the host still has, and the place drawing its home (or saying the host
 * lacks Canvas).
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"

import { keepAnswer } from "@/lib/host-answers"
import { widgetSourceOf } from "@/lib/widget-snapshot"
import { widgetAuthKey } from "@/lib/widget-source"
import { setBoard, syncBoard, useBoard } from "@/lib/canvas-board"
import { inOrder, moveIn, orderKey, toFront } from "@/lib/canvas-order"
import { pictureStamp } from "@/lib/canvas-widget"
import { canvasOf, pageOf } from "@/lib/canvas-host"
import { shownCanvases, updatedLine } from "@/components/canvas-data"
import { ageWords, buildView, canvasView, historyOf } from "@/lib/canvas-view"
import { db, type Profile } from "@/lib/db"
import { getSettings } from "@/lib/device-settings"
import { canvasPlaceId } from "@/lib/place-order"
import { BotHubScreen } from "@/screens/bot-hub"
import { LineupScreen } from "@/screens/lineup-hub"
import { LINEUP_ID, setLayout } from "@/lib/layout-choice"
import { act, useState } from "react"
import { CanvasPage } from "@/components/canvas-frame"

import { click, find, installViewTransitions, mount, paste, settle, until } from "./component-kit"

const T = Date.now()
/** A page as the host keeps one: a document with a head, which is what a frame can draw. */
const PLANTS =
  "<!doctype html><html lang=en><head><title>Plants</title></head><body><p>Plants</p></body></html>"

const RECORD = {
  id: "c1",
  title: "Plant log",
  session_id: "s1",
  chat_id: "",
  version: 3,
  pinned: true,
  archived: false,
  vault: false,
  mark: "leaf",
  builds: true,
  foreign: false,
  at: T - 5 * 60_000,
  docs_at: 0,
  has_widget: true,
  widget: { sizes: ["2x2", "4x2"], default_size: "4x2", refresh_minutes: 0 },
}
const BUILDING = {
  ...RECORD,
  id: "c2",
  title: "Run tracker",
  has_widget: false,
  widget: null,
  build: { id: "b9", phase: "waiting", plan: "Add a chart", requests: ["Add a weekly widget"] },
}

test("a record off the host reads into a card, and a build in flight into its steps", () => {
  const c = canvasOf(RECORD)
  assert.ok(c)
  assert.equal(c.title, "Plant log")
  assert.deepEqual(c.widget, { sizes: ["2x2", "4x2"], defaultSize: "4x2", refreshMinutes: 0 })
  const view = canvasView(c, "p1", T)
  assert.equal(view.age, "5 min ago")
  assert.deepEqual(view.widget, { sizes: ["2x2", "4x2"], size: "4x2", refresh: 0 })
  assert.equal(view.build, undefined)

  const b = canvasOf(BUILDING)
  assert.deepEqual(buildView(b?.build), {
    phase: "waiting",
    plan: "Add a chart",
    ask: "Add a weekly widget",
    widget: true,
  })
  assert.equal(canvasOf({ title: "No id" }), undefined)
  assert.equal(canvasOf({ id: "x" })?.title, "Untitled")
  assert.equal(
    buildView(canvasOf({ ...RECORD, build: { id: "b", phase: "failed" } })?.build),
    undefined,
  )
})

test("a header says when the page or its data last changed, and nothing before a first version", () => {
  const line = (over: object) => {
    const c = canvasOf({ ...RECORD, ...over })
    assert.ok(c)
    return updatedLine(canvasView(c, "p1", T))
  }
  assert.equal(line({}), "Updated 5 min ago")
  assert.equal(line({ docs_at: T - 2 * 60_000 }), "Updated 2 min ago")
  assert.equal(line({ docs_at: T - 60 * 60_000 }), "Updated 5 min ago")
  assert.equal(line({ docs_at: T }), "Updated just now")
  assert.equal(line({ version: 0, build: BUILDING.build }), undefined)
})

test("a page carries its tools and grants, and only real grants", () => {
  const page = pageOf({
    ...RECORD,
    html: "<p>Hi</p>",
    tools: ["home.lights", 4],
    grants: [{ tool: "home.lights", allowed: true, at: 1 }, { allowed: true }],
    can_undo: true,
    kept_from: 2,
  })
  assert.ok(page)
  assert.deepEqual(page.tools, ["home.lights"])
  assert.deepEqual(page.grants, [{ tool: "home.lights", allowed: true, at: 1 }])
  assert.equal(page.keptFrom, 2)
})

test("History is the build at work, then every build newest first, kept versions in place", () => {
  const rows = [
    { id: "1", phase: "published" as const, requests: ["Make it"], version: 1, at: T - 3e6 },
    {
      id: "2",
      phase: "published" as const,
      requests: ["Bigger"],
      summary: "Bigger numbers",
      flag: "passing",
      version: 2,
      at: T - 2e6,
    },
    {
      id: "3",
      phase: "published" as const,
      requests: [],
      version: 3,
      restoredFrom: 2,
      at: T - 1e6,
    },
    { id: "3b", phase: "published" as const, requests: [], version: 3, at: T - 1e6 },
    { id: "4", phase: "failed" as const, requests: ["Oops"], at: T },
  ]
  const working = {
    id: "5",
    phase: "building" as const,
    requests: ["Make it blue"],
    at: T,
    session: "canvas-5",
  }
  const lines = (h: ReturnType<typeof historyOf>) =>
    h.map((r) => [r.kind, r.version ?? null, r.line, r.live ?? false])
  assert.deepEqual(lines(historyOf(rows, working, 2, T, 3)), [
    ["working", null, "Make it blue", false],
    ["failed", null, "Oops", false],
    ["version", 3, "Back to v2", true],
    ["version", 2, "Bigger numbers", false],
  ])
  assert.equal(historyOf(rows, working, 2, T, 3)[0]!.session, "canvas-5")
  // A version the host keeps with no build behind it stands in by its number, still newest first.
  assert.deepEqual(lines(historyOf(rows, undefined, 2, T, 4)), [
    ["failed", null, "Oops", false],
    ["version", 4, "A kept version", true],
    ["version", 3, "Back to v2", false],
    ["version", 2, "Bigger numbers", false],
  ])
})

test("a working build says how long it has been in its step, once that is a minute", () => {
  const now = 1_000_000_000
  const at = (since: number) =>
    historyOf(
      [],
      { id: "b", phase: "checking", activity: "Checking the fixes", requests: ["x"], since },
      0,
      now,
      1,
    )[0]?.sub
  assert.equal(at(now - 30_000), "Checking the fixes")
  assert.equal(at(now - 4 * 60_000), "Checking the fixes · 4 min")
})

test("ages read the way a card says them", () => {
  assert.equal(ageWords(0, T), "")
  assert.equal(ageWords(T - 10_000, T), "Just now")
  assert.equal(ageWords(T - 3 * 3_600_000, T), "3 h ago")
  assert.equal(ageWords(T - 30 * 3_600_000, T), "Yesterday")
  assert.equal(ageWords(T - 3 * 86_400_000, T), "3 days ago")
})

test("faces follow the host: a lost widget leaves, a size it no longer allows moves", () => {
  setBoard(() => [
    { bot: "p1", id: "c1", size: "4x4" },
    { bot: "p1", id: "gone", size: "2x2" },
    { bot: "p2", id: "c1", size: "2x2" },
  ])
  syncBoard("p1", [
    {
      id: "c1",
      title: "Plant log",
      archived: false,
      version: 3,
      widget: { sizes: ["2x2", "4x2"], refreshMinutes: 60 },
    },
  ])
  let board: ReturnType<typeof useBoard> = []
  setBoard((was) => {
    board = was
    return was
  })
  assert.deepEqual(board, [
    {
      bot: "p1",
      id: "c1",
      size: "2x2",
      title: "Plant log",
      sizes: ["2x2", "4x2"],
      version: 3,
      refresh: 60,
    },
    { bot: "p2", id: "c1", size: "2x2" },
  ])
  setBoard(() => [])
})

test("a canvas asked for as a widget waits for it, then shows it at the widget's own size", () => {
  const read = () => {
    let board: ReturnType<typeof useBoard> = []
    setBoard((was) => {
      board = was
      return was
    })
    return board
  }
  const asked = { bot: "p1", id: "c1", size: "2x2" as const, pending: true }
  setBoard(() => [asked, { bot: "p1", id: "gone", size: "2x2", pending: true }])
  const record = { id: "c1", title: "Plant log", archived: false, version: 0, widget: null }
  syncBoard("p1", [record])
  assert.deepEqual(read(), [asked], "kept while its widget is on its way, dropped with its canvas")
  syncBoard("p1", [
    {
      ...record,
      version: 1,
      widget: { sizes: ["2x2", "4x2"], refreshMinutes: 30, defaultSize: "4x2" },
    },
  ])
  assert.deepEqual(read(), [
    {
      bot: "p1",
      id: "c1",
      size: "4x2",
      title: "Plant log",
      sizes: ["2x2", "4x2"],
      version: 1,
      refresh: 30,
    },
  ])
  setBoard(() => [])
})

test("a widget's picture is drawn again on a new version, its own refresh, or Refresh now", () => {
  const hour = 3_600_000
  const at = pictureStamp(3, 60, 10 * hour)
  assert.equal(pictureStamp(3, 60, 10 * hour + 59 * 60_000), at)
  assert.notEqual(pictureStamp(3, 60, 11 * hour), at)
  assert.notEqual(pictureStamp(4, 60, 10 * hour), at)
  assert.notEqual(pictureStamp(3, 60, 10 * hour, 1), at)
  // Drawn by hand: time alone never draws it again.
  assert.equal(pictureStamp(3, 0, 0), pictureStamp(3, 0, 1000 * hour))
})

const profile = (base: string): Profile => ({
  id: "p1",
  name: "Hermes",
  baseUrl: `https://${base}.invalid/v1`,
  apiKey: "own",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
})

type Extra = (path: string, init?: RequestInit) => Response | undefined

function host(features: string[], canvases: unknown[] = [RECORD, BUILDING], extra?: Extra) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    const answered = extra?.(path, init)
    if (answered) return answered
    if (path === "/info") return new Response(JSON.stringify({ features }))
    if (path === "/canvases") return new Response(JSON.stringify({ canvases }))
    if (path.endsWith("/builds")) return new Response(JSON.stringify({ builds: [] }))
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
}

async function onCanvas(
  base: string,
  features: string[],
  run: () => Promise<void>,
  canvases?: unknown[],
  { at = "/bot/p1/canvas", extra }: { at?: string; extra?: Extra } = {},
) {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(features, canvases, extra)
  try {
    await db.profiles.bulkPut([profile(base)])
    await mount(
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        for (let i = 0; i < 4; i++) await settle()
        await run()
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    localStorage.clear()
  }
}

const main = () => find("main")?.textContent ?? ""

test("Canvas draws the host's canvases, the one waiting on a plan included", async () => {
  await onCanvas(
    "canvas",
    ["canvas", "canvas_builds", "canvas_widget_local", "canvas_gallery"],
    async () => {
      assert.equal(find('section[aria-label="Your board"]'), null, "no board of its own")
      assert.equal(find("[data-face]"), null, "every canvas is its card until one is chosen")
      assert.ok(
        ![...document.querySelectorAll("main button")].some(
          (b) => b.textContent?.trim() === "Gallery",
        ),
        "the Gallery is in the Marketplace, not on Canvas",
      )
      const list = find('section[aria-label="Canvases"]')?.textContent ?? ""
      assert.match(list, /Plant log/)
      assert.match(list, /Run tracker/)
      assert.doesNotMatch(main(), /doesn’t have Canvas yet/)
    },
  )
})

test("a canvas header's coin opens the bot profile with the face morph", async () => {
  const vt = installViewTransitions()
  try {
    await onCanvas(
      "canvas-coin",
      ["canvas"],
      async () => {
        await until(
          () => Boolean(find('button[aria-label="Hermes’s profile"]')),
          "the canvas header draws its profile coin",
        )
        const coin = find('button[aria-label="Hermes’s profile"]')
        assert.ok(coin.querySelector("[data-bot-face]"), "the coin is the face morph source")
        const mark = coin.parentElement?.querySelector("span.absolute")
        assert.match(mark?.className ?? "", /pointer-events-none/, "the canvas mark lets presses through")
        await click(coin)
        await settle()
        assert.ok(find('[aria-label="Profile sections"]'), "the profile opens")
        assert.equal(document.documentElement.dataset.morph, "face", "the move is a face morph")
        assert.equal(document.documentElement.dataset.morphDir, "forward", "forward opens it")
        await vt.endAll()
        assert.equal(document.documentElement.dataset.morph, undefined, "the flag clears")
      },
      [RECORD],
      { at: "/bot/p1/canvas/c1", extra: pageRead(RECORD) },
    )
  } finally {
    vt.restore()
  }
})

test("a canvas phone pill's title opens the profile and fills the pill's end", async () => {
  const vt = installViewTransitions()
  try {
    await onCanvas(
      "canvas-title",
      ["canvas"],
      async () => {
        await until(
          () => Boolean(find('button[aria-label="Plant log. Open Hermes’s profile"]')),
          "the canvas pill draws its profile title",
        )
        const title = find('button[aria-label="Plant log. Open Hermes’s profile"]')
        assert.ok(title.classList.contains("h-12"), "its box fills the pill's height")
        assert.ok(title.classList.contains("rounded-r-full"), "its right end follows the pill's border")
        assert.ok(title.classList.contains("pr-4"), "it owns the pill's right padding")
        assert.ok(title.classList.contains("-ml-0.5"), "it reaches the coin's press edge")
        assert.ok(title.classList.contains("pl-0.5"), "and keeps the words where they stood")
        const pill = title.parentElement!
        assert.match(pill.className, /rounded-full/, "the title sits in the header pill")
        assert.equal(pill.classList.contains("pr-4"), false, "the pill carries no right padding outside the title")
        assert.equal(pill.classList.contains("py-1.5"), false, "the pill carries no vertical padding outside the title")
        const coin = find('button[aria-label="Hermes’s profile"]')
        assert.ok(coin, "the coin keeps its own profile button")
        assert.ok(coin.contains(title) === false, "the two buttons do not nest")
        await click(title)
        await settle()
        assert.ok(find('[aria-label="Profile sections"]'), "the profile opens")
        assert.equal(document.documentElement.dataset.morph, "face", "the move is a face morph")
        await vt.endAll()
        assert.equal(document.documentElement.dataset.morph, undefined, "the flag clears")
      },
      [RECORD],
      { at: "/bot/p1/canvas/c1", extra: pageRead(RECORD) },
    )
  } finally {
    vt.restore()
  }
})

test("a host without Canvas says to update its plugin", async () => {
  await onCanvas("bare", [], async () => {
    assert.match(main(), /doesn’t have Canvas yet/)
    assert.equal(find('section[aria-label="Canvases"]'), null)
  })
})

test("what the host doesn't offer isn't shown: no widget button", async () => {
  await onCanvas("plain", ["canvas"], async () => {
    const list = find('section[aria-label="Canvases"]')?.textContent ?? ""
    assert.match(list, /Plant log/)
    assert.doesNotMatch(main(), /Gallery/)
  })
})

test("a bot's Canvas shows only its own canvases' widgets, not another bot's", async () => {
  setBoard(() => [{ bot: "p2", id: "c9", size: "2x2", title: "Rain gauge" }])
  try {
    await onCanvas(
      "none",
      ["canvas", "canvas_widget_local"],
      async () => {
        assert.equal(find("[data-face]"), null)
        assert.doesNotMatch(main(), /Rain gauge/)
        assert.match(main(), /No canvases yet\./)
        assert.equal(
          [...document.querySelectorAll("button")].some(
            (b) => b.textContent?.trim() === "A habit tracker",
          ),
          false,
          "no starters row on the empty home",
        )
      },
      [],
    )
  } finally {
    setBoard(() => [])
  }
})

async function typeInto(input: Element | null, text: string) {
  assert.ok(input instanceof HTMLTextAreaElement)
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
    set?.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

const startRadios = () => [
  ...document.querySelectorAll('[role="radiogroup"][aria-label="What to start"] [role="radio"]'),
]

/** A Canvas start's host: attachment saves under the session, then the canvas create. */
function startHost(
  wrote: { path: string; body: Record<string, unknown> }[],
  uploads: string[],
  id = "c9",
): Extra {
  return (path, init) => {
    if (path.startsWith("/sessions/") && path.includes("/attachments?name=")) {
      uploads.push(path)
      const session = path.split("/")[2]
      const name = new URLSearchParams(path.split("?")[1]).get("name") ?? ""
      return new Response(JSON.stringify({ path: `/uploads/${session}/${name}` }))
    }
    if (path === "/canvases" && init?.method === "POST") {
      const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>
      wrote.push({ path, body })
      return new Response(
        JSON.stringify({ canvas: { ...RECORD, id, title: String(body.prompt) } }),
        { status: 202 },
      )
    }
    return undefined
  }
}

test("Canvas starts a page from the bottom box, with ideas and files", async () => {
  const wrote: { path: string; body: Record<string, unknown> }[] = []
  await onCanvas(
    "startpage",
    ["canvas", "canvas_widget_local", "canvas_builds"],
    async () => {
      await openPlaceWriter()
      assert.deepEqual(
        startRadios().map((b) => b.textContent?.trim()),
        ["Page", "Widget"],
      )
      const box = find('textarea[aria-label="Make something…"]')
      assert.ok(box instanceof HTMLTextAreaElement)
      assert.equal(box.placeholder, "Make something…")

      await click(find('button[aria-label="Add files"]'))
      await settle()
      assert.match(document.body.textContent ?? "", /Ideas/)
      const idea = [...document.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "A habit tracker",
      )
      await click(idea ?? null)
      await settle()
      assert.equal((find("textarea") as HTMLTextAreaElement).value, "A habit tracker")

      const picker = find('input[type="file"][multiple]')
      assert.ok(picker instanceof HTMLInputElement)
      await act(async () => {
        Object.defineProperty(picker, "files", {
          configurable: true,
          value: [new File(["x"], "photo.jpg", { type: "image/jpeg" })],
        })
        picker.dispatchEvent(new Event("change", { bubbles: true }))
      })
      await settle()
      assert.match(document.body.textContent ?? "", /photo\.jpg/)
      await click(find('button[aria-label="Remove photo.jpg"]'))
      assert.doesNotMatch(document.body.textContent ?? "", /photo\.jpg/)

      await click(startRadios()[1])
      const widget = find('textarea[aria-label="Start a widget"]')
      assert.equal(widget?.getAttribute("placeholder"), "What should the widget show?")
      assert.equal((widget as HTMLTextAreaElement).value, "A habit tracker", "words stay")
      await click(startRadios()[0])
      await typeInto(find('textarea[aria-label="Make something…"]'), "A plant tracker")
      await click(find('form button[type="submit"]'))
      await settle()
      assert.deepEqual(wrote.at(-1), {
        path: "/canvases",
        body: {
          prompt: "A plant tracker",
          profile_id: "p1",
          body: { input: [{ role: "user", content: "A plant tracker" }] },
          builds: true,
        },
      })
    },
    [RECORD],
    {
      extra: (path, init) => {
        if (path === "/canvases" && init?.method === "POST") {
          const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>
          wrote.push({ path, body })
          return new Response(
            JSON.stringify({ canvas: { ...RECORD, id: "c2", title: body.prompt } }),
          )
        }
        return undefined
      },
    },
  )
})

test("Canvas start uploads a picked file before creating the canvas", async () => {
  const wrote: { path: string; body: Record<string, unknown> }[] = []
  const uploads: string[] = []
  await onCanvas(
    "startpick",
    ["canvas", "canvas_widget_local", "canvas_builds"],
    async () => {
      await openPlaceWriter()
      const picker = find('input[type="file"][multiple]')
      if (!(picker instanceof HTMLInputElement)) throw new Error("the canvas file picker")
      const file = new File(["x"], "photo.jpg", { type: "image/jpeg" })
      await act(async () => {
        Object.defineProperty(picker, "files", { configurable: true, value: [file] })
        picker.dispatchEvent(new Event("change", { bubbles: true }))
      })
      await until(
        () => Boolean(find('button[aria-label="Remove photo.jpg"]')),
        "the picked file is staged",
      )
      await typeInto(find('textarea[aria-label="Make something…"]'), "Make a chart")
      await click(find('form button[type="submit"]'))
      await until(() => wrote.length === 1, "the canvas start is posted")
      const sent = wrote[0].body
      const chatId = String(sent.chat_id ?? "")
      const path = `/uploads/gots-${chatId}/photo.jpg`
      assert.match(chatId, /^[A-Za-z0-9_-]{1,120}$/, "the start names its canvas chat")
      assert.equal(
        decodeURIComponent(uploads[0] ?? ""),
        `/sessions/gots-${chatId}/attachments?name=photo.jpg`,
      )
      assert.deepEqual(sent.files, [{ name: "photo.jpg", type: "image/jpeg", size: 1, path }])
      const body = sent.body as { input?: { content?: string }[] } | undefined
      const content = body?.input?.[0]?.content ?? ""
      assert.ok(content.startsWith("Make a chart\n"), "the reader's words start the turn")
      assert.ok(
        content.includes(
          `<attachment name="photo.jpg" type="image/jpeg" size="1" path="${path}" />`,
        ),
        "the first turn names the uploaded photo",
      )
    },
    [RECORD],
    { extra: startHost(wrote, uploads, "c9") },
  )
})

test("Canvas start uploads a pasted file and names it in the canvas's first turn", async () => {
  const wrote: { path: string; body: Record<string, unknown> }[] = []
  const uploads: string[] = []
  await onCanvas(
    "startpaste",
    ["canvas", "canvas_widget_local", "canvas_builds"],
    async () => {
      await openPlaceWriter()
      const file = new File(["hello"], "notes.txt", { type: "text/plain" })
      const event = await paste(find('textarea[aria-label="Make something…"]'), [file])
      assert.equal(event.defaultPrevented, true, "the start box takes the pasted file")
      await until(
        () => Boolean(find('button[aria-label="Remove notes.txt"]')),
        "the pasted file is staged",
      )
      await typeInto(find('textarea[aria-label="Make something…"]'), "A plant tracker")
      await click(find('form button[type="submit"]'))
      await until(() => wrote.length === 1, "the canvas start is posted")
      const sent = wrote[0].body
      const chatId = String(sent.chat_id ?? "")
      const path = `/uploads/gots-${chatId}/notes.txt`
      assert.match(chatId, /^[A-Za-z0-9_-]{1,120}$/, "the start names its canvas chat")
      assert.equal(
        decodeURIComponent(uploads[0] ?? ""),
        `/sessions/gots-${chatId}/attachments?name=notes.txt`,
      )
      assert.deepEqual(sent.files, [{ name: "notes.txt", type: "text/plain", size: 5, path }])
      const body = sent.body as { input?: { content?: string }[] } | undefined
      const content = body?.input?.[0]?.content ?? ""
      assert.match(
        content,
        new RegExp(
          `^A plant tracker\\n<attachment name="notes\\.txt" type="text/plain" size="5" path="${path}" />`,
        ),
      )
      assert.match(
        content,
        /not included in this message/,
        "the model is told the bytes stay on the host",
      )
    },
    [RECORD],
    { extra: startHost(wrote, uploads, "c10") },
  )
})

test("the empty home's start box pastes and picks files before creating the canvas", async () => {
  const wrote: { path: string; body: Record<string, unknown> }[] = []
  const uploads: string[] = []
  await onCanvas(
    "emptyfiles",
    ["canvas", "canvas_widget_local", "canvas_builds"],
    async () => {
      await until(() => /No canvases yet\./.test(main()), "the empty home")
      assert.equal(
        [...document.querySelectorAll("button")].some(
          (b) => b.textContent?.trim() === "Make a canvas",
        ),
        false,
        "there is no Make a canvas button",
      )
      assert.equal(find('textarea[aria-label="What should it be?"]'), null, "no New canvas sheet")
      await openPlaceWriter()
      await until(
        () => Boolean(find('textarea[aria-label="Make something…"]')),
        "the start box sits on the start page",
      )
      const field = find('textarea[aria-label="Make something…"]')
      const pastedFile = new File(["hello"], "notes.txt", { type: "text/plain" })
      const event = await paste(field, [pastedFile])
      assert.equal(event.defaultPrevented, true, "the start box takes the pasted file")
      await until(
        () => Boolean(find('button[aria-label="Remove notes.txt"]')),
        "the pasted file is staged",
      )
      const picker = find('input[type="file"][multiple]')
      if (!(picker instanceof HTMLInputElement)) throw new Error("the canvas file picker")
      const pickedFile = new File(["x"], "photo.jpg", { type: "image/jpeg" })
      await act(async () => {
        Object.defineProperty(picker, "files", { configurable: true, value: [pickedFile] })
        picker.dispatchEvent(new Event("change", { bubbles: true }))
      })
      await until(
        () => Boolean(find('button[aria-label="Remove photo.jpg"]')),
        "the picked file joins the pasted one",
      )
      await typeInto(find('textarea[aria-label="Make something…"]'), "A plant tracker")
      await click(find('form button[type="submit"]'))
      await until(() => wrote.length === 1, "the canvas start is posted")
      const sent = wrote[0].body
      const chatId = String(sent.chat_id ?? "")
      assert.match(chatId, /^[A-Za-z0-9_-]{1,120}$/, "the start names its canvas chat")
      assert.deepEqual(
        uploads.map((one) => new URLSearchParams(one.split("?")[1]).get("name")).sort(),
        ["notes.txt", "photo.jpg"],
      )
      assert.deepEqual(sent.files, [
        {
          name: "notes.txt",
          type: "text/plain",
          size: 5,
          path: `/uploads/gots-${chatId}/notes.txt`,
        },
        {
          name: "photo.jpg",
          type: "image/jpeg",
          size: 1,
          path: `/uploads/gots-${chatId}/photo.jpg`,
        },
      ])
      const body = sent.body as { input?: { content?: string }[] } | undefined
      const content = body?.input?.[0]?.content ?? ""
      assert.ok(content.includes(`name="notes.txt" type="text/plain" size="5"`))
      assert.ok(content.includes(`name="photo.jpg" type="image/jpeg" size="1"`))
    },
    [],
    { extra: startHost(wrote, uploads, "c11") },
  )
})

test("Canvas’s start box draws a disabled Send before any words are typed", async () => {
  await onCanvas(
    "startsend",
    ["canvas", "canvas_widget_local", "canvas_builds"],
    async () => {
      const box = find('[data-slot="composer-box"]')
      if (!box) throw new Error("the composer box")
      const send = box.querySelector('button[aria-label="Send"]') as HTMLButtonElement | null
      if (!send) throw new Error("Send stands in the row before any words are typed")
      assert.equal(send.disabled, true, "muted while the box is empty")
    },
    [RECORD],
  )
})

test("Canvas starts a widget from the bottom box with the widget prompt", async () => {
  const wrote: { path: string; body: Record<string, unknown> }[] = []
  await onCanvas(
    "startwidget",
    ["canvas", "canvas_widget_local", "canvas_builds"],
    async () => {
      await openPlaceWriter()
      await click(startRadios()[1])
      await typeInto(find('textarea[aria-label="Start a widget"]'), "This month’s total")
      await click(find('form button[type="submit"]'))
      await settle()
      assert.equal(wrote.at(-1)?.path, "/canvases")
      assert.equal(
        wrote.at(-1)?.body.prompt,
        "This month’s total. Add a home-screen widget view to this canvas.",
      )
    },
    [RECORD],
    {
      extra: (path, init) => {
        if (path === "/canvases" && init?.method === "POST") {
          const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>
          wrote.push({ path, body })
          return new Response(
            JSON.stringify({ canvas: { ...RECORD, id: "c2", title: String(body.prompt) } }),
          )
        }
        return undefined
      },
    },
  )
})

test("a Gallery canvas the store has moved past offers its newer version", async () => {
  const installed = {
    ...RECORD,
    id: "g1",
    title: "Tip splitter",
    foreign: true,
    source: { store: "s", slug: "tip", version: "1.0.0" },
  }
  const taken: string[] = []
  await onCanvas(
    "gallery",
    ["canvas", "canvas_gallery", "canvas_gallery_updates"],
    async () => {
      for (let i = 0; i < 4; i++) await settle()
      assert.match(main(), /Version 1\.2\.0 is in the Gallery\./)
      const update = [...document.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "Update",
      )
      assert.ok(update, "Update is offered")
      update.click()
      for (let i = 0; i < 4; i++) await settle()
      assert.deepEqual(taken, ["/canvases/g1/update"])
    },
    [installed],
    {
      at: "/bot/p1/canvas/g1",
      extra: (path, init) => {
        if (path.startsWith("/canvases/g1?"))
          return new Response(
            JSON.stringify({
              canvas: { ...installed, html: "<p>Tips</p>", tools: [], grants: [] },
            }),
          )
        if (path !== "/canvases/g1/update") return undefined
        if (init?.method === "POST") {
          taken.push(path)
          return new Response(JSON.stringify({ object: "gots.canvas", canvas: installed }))
        }
        return new Response(
          JSON.stringify({
            object: "gots.canvas_update",
            current: "1.0.0",
            listed: true,
            latest: "1.2.0",
          }),
        )
      },
    },
  )
})

const heading = () => {
  const h = find("main h1")
  if (!h) assert.fail("the page draws its heading")
  return { cls: h.className, parent: h.parentElement?.className ?? "" }
}
const HOME_HEADING = {
  cls: "truncate px-1 text-[22px] leading-tight font-semibold tracking-tight",
  parent: "min-w-0",
}

test("Canvas's heading is the shared home title while loading, loaded and missing", async () => {
  const seen: Record<string, { cls: string; parent: string }> = {}
  await onCanvas("canvas-heading-loaded", ["canvas"], async () => {
    seen.loaded = heading()
  })
  await onCanvas("canvas-heading-missing", [], async () => {
    seen.missing = heading()
  })
  const realFetch = globalThis.fetch
  globalThis.fetch = (() => new Promise(() => undefined)) as typeof fetch
  try {
    await db.profiles.bulkPut([profile("canvas-heading-loading")])
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/canvas"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        for (let i = 0; i < 4; i++) await settle()
        seen.loading = heading()
        assert.match(
          find("main h1")?.parentElement?.textContent ?? "",
          /0 canvases\./,
          "the stats line sits in Canvas's header while loading",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    localStorage.clear()
  }
  for (const state of ["loading", "missing", "loaded"])
    assert.deepEqual(seen[state], HOME_HEADING, `${state} Canvas draws the shared heading`)
})

/** The page the canvas's widget is given to draw. */
const drawnWidget = () =>
  document.querySelector<HTMLIFrameElement>("[data-local-widget] iframe")?.srcdoc ?? ""

test("a canvas shown as its widget is drawn from the widget's own page in the list", async () => {
  let requested = 0
  setBoard(() => [{ bot: "p1", id: "c1", size: "4x2", title: "Plant log" }])
  try {
    await onCanvas(
      "local-widgets",
      ["canvas", "canvas_builds", "canvas_widget_local"],
      async () => {
        await until(() => drawnWidget().includes("Two batches"), "the widget drew as the face")
        assert.ok(requested > 0)
        const face = find('section[aria-label="Canvases"] [data-face="4x2"]')
        assert.ok(face?.querySelector("[data-local-widget]"), "in place of the canvas's card")
        assert.ok(face?.querySelector('button[aria-label="Open Plant log"]'))
      },
      [RECORD],
      {
        extra: (path) => {
          if (path.includes("/widget/source")) {
            requested++
            return new Response(
              JSON.stringify({
                widget: {
                  id: "c1",
                  version: 3,
                  html: "<!doctype html><html lang=en><head></head><body>Two batches</body></html>",
                  foreign: false,
                  docs_at: 1,
                  partial: false,
                  documents: [
                    { collection: "plants", id: "a", at: 1, doc: { name: "Rose" } },
                    { collection: "plants", id: "b", at: 2, doc: { name: "Mint" } },
                  ],
                  widget: {},
                },
              }),
            )
          }
          return undefined
        },
      },
    )
  } finally {
    setBoard(() => [])
  }
})

test("saved faces stay on screen on a cold Canvas list failure", async () => {
  const owner = profile("canvas-list-unreachable")
  const saved = widgetSourceOf(
    {
      id: "c1",
      version: 3,
      html: "<!doctype html><html lang=en><head></head><body>One batch</body></html>",
      foreign: false,
      docs_at: 1,
      partial: false,
      documents: [{ collection: "plants", id: "a", at: 1, doc: { name: "Rose" } }],
      widget: {},
    },
    "c1",
  )
  assert.ok(saved)
  await keepAnswer(
    owner.baseUrl,
    "canvas-widget-source-whole",
    await widgetAuthKey(owner, "c1"),
    saved,
  )
  setBoard(() => [{ bot: "p1", id: "c1", size: "4x2", title: "Plant log" }])
  try {
    await onCanvas(
      "canvas-list-unreachable",
      ["canvas", "canvas_widget_local"],
      async () => {
        await until(
          () => Boolean(find("[data-local-widget]")?.textContent?.includes("Saved data")),
          "the saved widget draws with the host away",
        )
        await until(() => drawnWidget().includes("One batch"), "the saved page")
        assert.match(main(), /Couldn’t reach/)
        assert.ok(find('[aria-label="Saved widgets"] [data-face="4x2"]'))
      },
      [RECORD],
      {
        extra: (path) => {
          if (path === "/canvases" || path.includes("/widget/source"))
            throw new TypeError("Host unreachable")
          return undefined
        },
      },
    )
  } finally {
    setBoard(() => [])
    await db.hostAnswers.clear()
  }
})

test("a canvas whose host doesn't answer mid-check keeps its last page and its History", async () => {
  const owner = profile("canvas-checking-away")
  const checking = {
    ...RECORD,
    build: { id: "b2", session: "gots-canvas-b2", phase: "checking", requests: ["Make it blue"] },
  }
  const page = pageOf({ ...RECORD, html: PLANTS, tools: [], grants: [] })
  assert.ok(page)
  await keepAnswer(owner.baseUrl, "canvas-page", "c1", page)
  await keepAnswer(owner.baseUrl, "canvas-builds", "c1", [
    {
      id: "b1",
      phase: "published",
      requests: ["Make it green"],
      summary: "Made it green",
      version: 3,
      at: T - 60_000,
      session: "gots-canvas-b1",
    },
  ])
  try {
    await onCanvas(
      "canvas-checking-away",
      ["canvas", "canvas_builds"],
      async () => {
        await until(() => /Plant log/.test(main()), "the canvas opens")
        assert.doesNotMatch(main(), /Reading the canvas/, "its page is drawn, not waited on")
        await until(
          () => /Plants/.test(find("iframe[data-canvas-frame]")?.getAttribute("srcdoc") ?? ""),
          "the frame draws the last page read",
        )
        assert.doesNotMatch(main(), /can’t be drawn/)
        const history = [...document.querySelectorAll<HTMLElement>("main button")].find(
          (b) => b.textContent?.trim() === "History" || b.getAttribute("aria-label") === "History",
        )
        assert.ok(history)
        await click(history)
        const all = () => document.body.textContent ?? ""
        await until(() => /Made it green/.test(all()), "History keeps the builds it last read")
        assert.match(all(), /Make it blue/, "with the build at work over them")
      },
      [checking],
      {
        at: "/bot/p1/canvas/c1",
        extra: (path) => {
          if (path.startsWith("/canvases/c1")) throw new TypeError("Host busy")
          return undefined
        },
      },
    )
  } finally {
    await db.hostAnswers.clear()
  }
})

test("a new version loads out of sight behind the one on screen, then takes its place", async () => {
  const at = (v: number, words: string) =>
    pageOf({
      ...RECORD,
      version: v,
      html: PLANTS.replace("<p>Plants</p>", `<p>${words}</p>`),
      tools: [],
      grants: [],
    })!
  let show: (page: ReturnType<typeof at>) => void = () => {}
  function Swap() {
    const [page, setPage] = useState(() => at(1, "Green"))
    show = setPage
    return (
      <CanvasPage
        host={{ baseUrl: "https://swap.invalid/v1", apiKey: "k" }}
        page={page}
        pointing={false}
        onPoint={() => {}}
        onConsent={async () => false}
      />
    )
  }
  const frames = () => [
    ...document.querySelectorAll<HTMLIFrameElement>("iframe[data-canvas-frame]"),
  ]
  const words = (f: HTMLIFrameElement) => f.getAttribute("srcdoc") ?? ""
  // jsdom loads a srcdoc frame at once, so v2's own load is held back until the test lets it go.
  let holding = true
  const hold = (e: Event) => {
    const f = e.target as HTMLIFrameElement
    if (holding && f.tagName === "IFRAME" && /Blue/.test(words(f))) e.stopPropagation()
  }
  document.addEventListener("load", hold, true)
  await mount(<Swap />, async () => {
    await until(() => frames().length === 1 && /Green/.test(words(frames()[0]!)), "v1 draws")
    const first = frames()[0]!
    await act(async () => show(at(2, "Blue")))
    await until(() => frames().length === 2 && /Blue/.test(words(frames()[1]!)), "v2 loads too")
    assert.equal(frames()[0], first, "the frame on screen stays the same frame")
    const next = frames()[1]!
    assert.ok(next.hasAttribute("inert"), "the one loading is out of reach")
    assert.equal(next.getAttribute("aria-hidden"), "true")
    assert.ok(!first.hasAttribute("inert"))
    holding = false
    await act(async () => {
      next.dispatchEvent(new Event("load"))
    })
    await until(() => frames().length === 1, "once drawn, v2 takes the old one's place")
    assert.match(words(frames()[0]!), /Blue/)
    assert.ok(!frames()[0]!.hasAttribute("inert"), "and is in reach")
  }).finally(() => document.removeEventListener("load", hold, true))
})

test("the Widget button shows only with a widget, and Add widget starts the ask in the box", async () => {
  const plain = { ...RECORD, has_widget: false, widget: null }
  await onCanvas(
    "add-widget",
    ["canvas", "canvas_builds", "canvas_widget_local"],
    async () => {
      await until(() => Boolean(find('button[aria-label="Canvas options"]')), "the page opens")
      const header = find("main header")?.textContent ?? ""
      assert.doesNotMatch(header, /Widget/, "no widget, no Widget button")
      await click(find('button[aria-label="Canvas options"]')!)
      const add = [...document.querySelectorAll<HTMLElement>("button")].find(
        (b) => b.textContent?.trim() === "Add widget",
      )
      assert.ok(add, "the menu offers Add widget")
      await click(add)
      await until(
        () =>
          [...document.querySelectorAll("textarea")].some((t) =>
            t.value.startsWith("Add a home-screen widget to this canvas that shows:"),
          ),
        "the box holds the ask's start, for the reader to finish",
      )
    },
    [plain],
    {
      at: "/bot/p1/canvas/c1",
      extra: (path) =>
        path.startsWith("/canvases/c1?")
          ? new Response(
              JSON.stringify({
                canvas: { ...plain, html: PLANTS, tools: [], grants: [] },
              }),
            )
          : undefined,
    },
  )
})

test("an arranged order puts unplaced canvases first and moves a tile to where it was dropped", () => {
  const all = ["a", "b", "c", "d"].map((id) => ({ bot: "p1", id }))
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id)
  assert.deepEqual(ids(inOrder(all, ["p1/c", "p1/a"])), ["b", "d", "c", "a"])
  const shown = ["p1/a", "p1/b", "p1/c"]
  assert.deepEqual(moveIn(["p1/x"], shown, "p1/a", "p1/c"), ["p1/b", "p1/c", "p1/a", "p1/x"])
  assert.deepEqual(moveIn([], shown, "p1/c", "p1/a"), ["p1/c", "p1/a", "p1/b"])
  assert.deepEqual(toFront(["p1/x"], ["p1/a", "p1/b"], "p1/b"), ["p1/b", "p1/a", "p1/x"])
})

test("pinning puts a canvas first even when nothing has been arranged yet", () => {
  const all = ["a", "b", "c"].map((id) => ({
    ...canvasView(canvasOf({ ...RECORD, id })!, "p1", T),
  }))
  const shown = shownCanvases(all).map(orderKey)
  const order = toFront([], shown, "p1/b")
  const pinned = all.map((c) => (c.id === "b" ? { ...c, pinned: true } : c))
  assert.deepEqual(
    shownCanvases(pinned, order).map((c) => c.id),
    ["b", "a", "c"],
  )
})

test("Show as widget and Show as card in a canvas's menu, and none in its widget sheet", async () => {
  const faces = () => {
    let board: ReturnType<typeof useBoard> = []
    setBoard((was) => {
      board = was
      return was
    })
    return board.filter((t) => t.bot === "p1").map((t) => `${t.id}:${t.size}`)
  }
  const press = async (name: string, lead = false) => {
    const b = [...document.querySelectorAll<HTMLElement>("button, [role=switch]")].find(
      (x) =>
        x.textContent?.trim() === name ||
        x.getAttribute("aria-label") === name ||
        (lead && x.textContent?.trim().startsWith(name)),
    )
    assert.ok(b, `${name} is offered`)
    await click(b)
  }
  try {
    await onCanvas(
      "faces-menu",
      ["canvas", "canvas_builds", "canvas_widget_local"],
      async () => {
        await until(() => Boolean(find('button[aria-label="Canvas options"]')), "the page opens")
        await press("Canvas options")
        await press("Show as widget")
        assert.deepEqual(faces(), ["c1:4x2"], "it shows as its widget at its default size")
        await press("Canvas options")
        await press("Show as card")
        assert.deepEqual(faces(), [], "and as its card again")
        await press("Canvas options")
        await press("Widget", true)
        await until(() => Boolean(find('button[aria-label^="Resize"]')), "the widget sheet opens")
        assert.ok(
          ![...document.querySelectorAll("button, [role=switch]")].some(
            (x) => x.getAttribute("aria-label") === "Show as face",
          ),
          "the widget sheet holds no face switch",
        )
      },
      [RECORD],
      {
        at: "/bot/p1/canvas/c1",
        extra: (path) =>
          path.startsWith("/canvases/c1?")
            ? new Response(
                JSON.stringify({
                  canvas: { ...RECORD, html: "<p>Plants</p>", tools: [], grants: [] },
                }),
              )
            : undefined,
      },
    )
  } finally {
    setBoard(() => [])
  }
})

test("a wide screen's canvas menu leaves Widget to the header's button", async () => {
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0 }) as DOMRect
  const rows = () =>
    [...document.querySelectorAll("button, [role=menuitem]")].map((b) => b.textContent?.trim())
  try {
    await onCanvas(
      "wide-menu",
      ["canvas", "canvas_builds", "canvas_widget_local"],
      async () => {
        await until(() => Boolean(find('button[aria-label="Canvas options"]')), "the page opens")
        assert.equal(rows().filter((t) => t === "Widget").length, 1, "the header has Widget")
        await click(find('button[aria-label="Canvas options"]'))
        await until(() => rows().includes("Archive"), "the menu opens")
        assert.equal(rows().filter((t) => t?.startsWith("Widget")).length, 1, "only the header's")
      },
      [RECORD],
      {
        at: "/bot/p1/canvas/c1",
        extra: (path) =>
          path.startsWith("/canvases/c1?")
            ? new Response(
                JSON.stringify({
                  canvas: { ...RECORD, html: "<p>Plants</p>", tools: [], grants: [] },
                }),
              )
            : undefined,
      },
    )
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
  }
})

test("Add to sidebar puts a canvas at the foot of the bot's Places, and Remove from sidebar takes it out", async () => {
  const dock = () =>
    [...(find('nav[aria-label="Places"]')?.querySelectorAll("button") ?? [])].map((b) =>
      b.getAttribute("aria-label"),
    )
  const press = async (name: string) => {
    const b = [...document.querySelectorAll<HTMLElement>("button")].find(
      (x) => x.textContent?.trim() === name || x.getAttribute("aria-label") === name,
    )
    assert.ok(b, `${name} is offered`)
    await click(b)
  }
  const saved = async () => (await getSettings()).botPlaceOrders?.p1 ?? []
  try {
    await onCanvas(
      "places-menu",
      ["canvas", "canvas_builds"],
      async () => {
        await until(() => Boolean(find('button[aria-label="Canvas options"]')), "the page opens")
        await press("Canvas options")
        assert.ok(
          [...document.querySelectorAll("button")].some(
            (b) => b.textContent?.trim() === "Unpin from top",
          ),
          "the home's own pin stays its own row",
        )
        await press("Add to sidebar")
        const place = canvasPlaceId("p1", "c1")
        let order: string[] = []
        for (let i = 0; i < 40 && !order.includes(place); i++) {
          await settle()
          order = await saved()
        }
        assert.equal(order.at(-1), place, "it goes to the foot of the sidebar")
        assert.equal((await getSettings()).botPlacePinCounts?.p1 ?? 4, 4, "and no pin moves")
        // The open page is a nested screen, so the phone's dock is the home's.
        await press("Back to Main chat")
        await until(
          () => Boolean(find('nav[aria-label="Places"] button[data-more-toggle]')),
          "More",
        )
        assert.ok(!dock().slice(0, 4).includes("Plant log"), "the shortcuts stay as they were")
        await click(find('nav[aria-label="Places"] button[data-more-toggle]'))
        await until(() => Boolean(find('[data-more-place="canvas:p1/c1"]')), "More ends with it")
        await click(find('[data-more-place="canvas:p1/c1"]'))
        await until(() => Boolean(find('button[aria-label="Canvas options"]')), "it opens again")
        await press("Canvas options")
        await press("Remove from sidebar")
        for (let i = 0; i < 40 && order.includes(place); i++) {
          await settle()
          order = await saved()
        }
        assert.ok(!order.includes(place), "and Remove from sidebar takes it out")
      },
      [RECORD],
      {
        at: "/bot/p1/canvas/c1",
        extra: (path) =>
          path.startsWith("/canvases/c1?")
            ? new Response(
                JSON.stringify({
                  canvas: { ...RECORD, html: "<p>Plants</p>", tools: [], grants: [] },
                }),
              )
            : undefined,
      },
    )
  } finally {
    await db.settings.clear()
  }
})

test("in Lineup, Add to sidebar puts the canvas in Lineup's Places, and it opens from there", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(["canvas", "canvas_builds"], [RECORD], (path) =>
    path.startsWith("/canvases/c1?")
      ? new Response(
          JSON.stringify({ canvas: { ...RECORD, html: "<p>Plants</p>", tools: [], grants: [] } }),
        )
      : undefined,
  )
  setLayout("lineup")
  let at = ""
  function Where() {
    at = useLocation().pathname
    return null
  }
  const press = async (name: string) => {
    const b = [...document.querySelectorAll<HTMLElement>("button")].find(
      (x) => x.textContent?.trim() === name || x.getAttribute("aria-label") === name,
    )
    assert.ok(b, `${name} is offered`)
    await click(b)
  }
  const place = canvasPlaceId("p1", "c1")
  try {
    await db.profiles.bulkPut([
      profile("lineup-pin"),
      {
        ...profile("lineup-pin-2"),
        id: "p2",
        botId: "p2",
        name: "Scout",
        createdAt: 2,
      },
    ])
    await mount(
      <MemoryRouter initialEntries={["/all/canvas"]}>
        <Where />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
          <Route path="/all/*" element={<LineupScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        for (let i = 0; i < 4; i++) await settle()
        // A canvas opens from Lineup's Canvas, on its bot's own page.
        // Both bots' hosts answer the same list here; Hermes's card comes first.
        const card = () =>
          [...document.querySelectorAll("main button")].find((b) =>
            b.textContent?.includes("Plant log"),
          ) ?? null
        await until(() => Boolean(card()), "Lineup's Canvas lists it")
        await click(card())
        await until(() => Boolean(find('button[aria-label="Canvas options"]')), "the page opens")
        await press("Canvas options")
        await press("Add to sidebar")
        let lineup: string[] = []
        for (let i = 0; i < 40 && !lineup.includes(place); i++) {
          await settle()
          lineup = (await getSettings()).botPlaceOrders?.[LINEUP_ID] ?? []
        }
        assert.ok(lineup.includes(place), "Lineup's Places keep it")
        assert.ok(
          !((await getSettings()).botPlaceOrders?.p1 ?? []).includes(place),
          "and the bot's own Places don't",
        )
        assert.equal(lineup.at(-1), place, "at the foot of the sidebar")
        await press("Back to Canvas")
        await until(
          () => Boolean(find('nav[aria-label="Places"] button[data-more-toggle]')),
          "Lineup's places draw",
        )
        await click(find('nav[aria-label="Places"] button[data-more-toggle]'))
        await until(() => Boolean(find(`[data-more-place="${place}"]`)), "More ends with it")
        await click(find(`[data-more-place="${place}"]`))
        await until(() => at === "/bot/p1/canvas/c1", "it opens on its bot's Canvas")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    setLayout("lineup")
    await db.profiles.clear()
    await db.settings.clear()
    localStorage.clear()
  }
})

/** The menu's own row, on a phone's sheet and a wide screen's dropdown alike. */
const menuRow = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (b) => b.textContent?.trim() === name,
  ) ?? null

/** A wide screen's box, which jsdom measures as no width at all. */
function wideScreen() {
  const was = HTMLElement.prototype.getBoundingClientRect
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
  return () => {
    HTMLElement.prototype.getBoundingClientRect = was
  }
}

const pageRead =
  (record: unknown): Extra =>
  (path) =>
    path.startsWith(`/canvases/${(record as { id: string }).id}?`)
      ? new Response(JSON.stringify({ canvas: { ...(record as object), html: PLANTS, tools: [], grants: [] } }))
      : undefined

test("a canvas's settings open from its … menu on a wide screen, where the menu drops down", async () => {
  const restore = wideScreen()
  try {
    await onCanvas(
      "settings-desktop",
      ["canvas", "canvas_builds", "canvas_mark", "canvas_vault"],
      async () => {
        await until(() => Boolean(find('button[aria-label="Canvas options"]')), "the page opens")
        await click(find('button[aria-label="Canvas options"]'))
        await until(() => Boolean(menuRow("Settings")), "the menu offers Settings")
        await click(menuRow("Settings"))
        await until(() => Boolean(find('[role="dialog"][aria-label="Settings"]')), "the settings sheet opens")
        assert.equal(
          document.querySelectorAll('[role="menu"]').length,
          0,
          "the menu closed behind it",
        )
      },
      [RECORD],
      { at: "/bot/p1/canvas/c1", extra: pageRead(RECORD) },
    )
  } finally {
    restore()
    await db.settings.clear()
  }
})

test("a canvas's settings open from its … menu on a phone, where the menu rises as a sheet", async () => {
  try {
    await onCanvas(
      "settings-phone",
      ["canvas", "canvas_builds", "canvas_mark", "canvas_vault"],
      async () => {
        await until(() => Boolean(find('button[aria-label="Canvas options"]')), "the page opens")
        await click(find('button[aria-label="Canvas options"]'))
        await until(() => Boolean(menuRow("Settings")), "the menu offers Settings")
        await click(menuRow("Settings"))
        await until(() => Boolean(find('[role="dialog"][aria-label="Settings"]')), "the settings sheet opens")
      },
      [RECORD],
      { at: "/bot/p1/canvas/c1", extra: pageRead(RECORD) },
    )
  } finally {
    await db.settings.clear()
  }
})

/** Types into a one-line field, as a reader does, React's own value setter and all. */
async function typeInField(input: Element | null, text: string) {
  assert.ok(input instanceof HTMLInputElement, "the field is on screen")
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    set?.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

test("a canvas's header wears its bot coin with the canvas mark at the corner", async () => {
  const check = async (base: string) => {
    await onCanvas(
      base,
      ["canvas", "canvas_builds", "canvas_mark"],
      async () => {
        await until(() => Boolean(find('button[aria-label="Canvas options"]')), "the page opens")
        const header = find("main header")
        assert.ok(header, "the canvas header draws")
        const coins = header.querySelectorAll("svg.bc")
        assert.equal(coins.length, 1, "one bot coin in the header")
        const coin = coins[0]!
        const mark = header.querySelector("svg.lucide-leaf")
        assert.ok(mark, "the canvas mark draws")
        const corner = mark.closest("span.absolute")
        assert.ok(corner, "the canvas mark sits at a corner")
        const wrap = corner.parentElement
        assert.ok(wrap?.contains(coin), "the canvas mark shares the bot coin's wrapper")
        assert.ok(wrap?.classList.contains("relative"), "the wrapper places the corner mark")
        assert.match(corner.className, /\bright-/, "the mark sits at the right")
        assert.match(corner.className, /\bbottom-/, "the mark sits at the bottom")
      },
      [RECORD],
      { at: "/bot/p1/canvas/c1", extra: pageRead(RECORD) },
    )
  }
  await check("header-phone")
  const restore = wideScreen()
  try {
    await check("header-wide")
  } finally {
    restore()
    await db.settings.clear()
  }
})

test("a canvas's name changes in its settings sheet, and the host takes it", async () => {
  const sent: unknown[] = []
  // The host keeps the name it was given, so the read after the write answers with it.
  const record = { ...RECORD }
  try {
    await onCanvas(
      "rename",
      ["canvas", "canvas_builds", "canvas_mark"],
      async () => {
        await until(() => Boolean(find('button[aria-label="Canvas options"]')), "the page opens")
        assert.match(find("main header")?.textContent ?? "", /Plant log/, "the head names it")
        await click(find('button[aria-label="Canvas options"]'))
        await until(() => Boolean(menuRow("Settings")), "the menu offers Settings")
        assert.equal(menuRow("Rename"), null, "the menu carries no rename of its own")
        await click(menuRow("Settings"))
        await until(() => Boolean(find('input[aria-label="Canvas name"]')), "the settings sheet opens")
        const field = find('input[aria-label="Canvas name"]') as HTMLInputElement
        assert.equal(field.value, "Plant log", "the box starts on the name it has")
        await typeInField(field, "Herb log")
        await act(async () => {
          // React listens for focusout, which a reader's tap on Close or elsewhere sends.
          field.dispatchEvent(new Event("focusout", { bubbles: true }))
        })
        await settle()
        await until(
          () => (find("main header")?.textContent ?? "").includes("Herb log"),
          "the head takes the new name",
        )
        assert.deepEqual(sent, [{ title: "Herb log" }], "one write, naming it on the host")
      },
      [record],
      {
        at: "/bot/p1/canvas/c1",
        extra: (path, init) => {
          // The host takes a canvas's own fields at `POST /canvases/{id}`, and its page at the GET.
          if (init?.body && path === "/canvases/c1") {
            const body = JSON.parse(String(init.body))
            sent.push(body)
            Object.assign(record, body)
            return new Response(JSON.stringify({ canvas: { ...record } }))
          }
          return pageRead(record)(path, init)
        },
      },
    )
  } finally {
    await db.settings.clear()
  }
})
