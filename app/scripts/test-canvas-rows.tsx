/**
 * The Canvas list is rows, flat and in name order (ADR 0234): the app's one list anatomy, drawn as
 * Code's sessions and the dated lists draw theirs — the canvas's own mark on a 40px disc with its
 * bot's face on the corner, its name, one line saying where it is, and how long since it moved at the
 * row's end. A list is scanned by name, so the name is what orders it and the pin is a mark on the
 * row rather than a band above the rest.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db } from "@/lib/db"
import { CanvasPage, CanvasPane } from "@/routes/canvas"

import {
  Nav,
  atWidth,
  botProfile,
  click,
  find,
  findAll,
  json,
  missing,
  mount,
  nav,
  seedSettings,
  text,
  type,
  until,
} from "./component-kit.tsx"

/**
 * A case at a width, its seeds run first. `atWidth` hands back the runner rather than running it, so a
 * case that seeds its host has to call what it is given — `phone(body)` is `await atWidth(390, body)()`.
 */
const phone = (body: () => Promise<void>) => atWidth(390, body)()
const split = (body: () => Promise<void>) => atWidth(1280, body)()

/** A canvas a bot wrote a picture for, which no row draws: a list is scanned by name. */
const PICTURED = {
  id: "x1",
  title: "A pictured checklist",
  session_id: "gots-chat-x1",
  chat_id: "chat-x1",
  version: 3,
  pinned: false,
  archived: false,
  image: "data:image/svg+xml;base64,PHN2Zy8+",
  at: 20,
  created_at: 1,
}

const PLAIN = {
  id: "x2",
  title: "A canvas with no picture",
  session_id: "gots-chat-x2",
  chat_id: "chat-x2",
  version: 1,
  pinned: false,
  archived: false,
  at: 10,
  created_at: 2,
}

/** A canvas whose reader chose an icon for it, and pinned it. */
const MARKED = {
  id: "x3",
  title: "A marked checklist",
  session_id: "gots-chat-x3",
  chat_id: "chat-x3",
  version: 2,
  pinned: true,
  archived: false,
  mark: "heart",
  at: 30,
  created_at: 3,
}

/** A canvas whose bot has not written the first version yet. */
const BUILDING = {
  id: "x4",
  title: "A canvas being built",
  session_id: "gots-chat-x4",
  chat_id: "chat-x4",
  version: 0,
  pinned: false,
  archived: false,
  at: 40,
  created_at: 4,
}

/** A canvas whose build is waiting on the reader's OK, which is the list's one warning. */
const WAITING = {
  id: "x5",
  title: "A canvas without an OK",
  session_id: "gots-chat-x5",
  chat_id: "chat-x5",
  version: 1,
  pinned: false,
  archived: false,
  at: 50,
  created_at: 5,
  build: { session: "s-build", wait: true, plan: "# Plan" },
}

const ALL = [PICTURED, PLAIN, MARKED, BUILDING, WAITING]

function serveCanvases(canvases: readonly unknown[] = ALL) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) return json({ version: "0.114.0", features: ["canvas"] })
    if (url.pathname.endsWith("/canvases"))
      return json({ object: "gots.canvases", canvases })
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
}

async function seed() {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.put(botProfile("canvas-rows"))
}

const rows = () => findAll("[data-canvas-rows] a")
const row = (id: string) => find(`[data-canvas-rows] a[href="/canvas/${id}"]`)
const rowOf = (id: string) => row(id)?.closest("li") ?? null
const fields = () => findAll("input[type=search]")

test("a canvas is a row of the list, ordered by name", async () => {
  serveCanvases()
  await seed()

  await mount(
    <MemoryRouter initialEntries={["/canvas"]}>
      <CanvasPage />
    </MemoryRouter>,
    async () => {
      await until(async () => rows().length === ALL.length, "every canvas as a row")

      assert.deepEqual(
        rows().map((one) => one.getAttribute("href")),
        ["/canvas/x4", "/canvas/x2", "/canvas/x5", "/canvas/x3", "/canvas/x1"],
        "A to Z by name: the canvas being built, the one with no picture, the one without an OK, the marked one, the pictured one",
      )

      // The mark the reader chose is the row's disc, at the app's row size, in place of a picture.
      const mark = row("x3")?.querySelector("[data-slot='row-mark'] svg")
      assert.ok(mark, "the row's disc draws the canvas's own mark")
      assert.match(mark!.getAttribute("class") ?? "", /\blucide-heart\b/, "the heart it was given")

      // Whose canvas it is: the mark on the disc, the bot's face at its corner, the bot's name on the
      // row's line — and the canvas's own picture nowhere, since a row draws none (ADR 0234). x1 is
      // the fixture that carries one.
      assert.ok(row("x1")?.querySelector("[data-slot='row-mark'] svg"), "the disc draws the canvas's mark")
      const pictures = [...(row("x1")?.querySelectorAll("img") ?? [])].filter(
        (one) => one.getAttribute("src") === PICTURED.image,
      )
      assert.equal(pictures.length, 0, "the row draws no thumbnail of the canvas")
      assert.match(row("x1")?.textContent ?? "", /A bot/, "the line says which bot holds it")
      assert.match(row("x1")?.textContent ?? "", /\d/, "and how long since it moved")

      // A row names no version: the host keeps them and the app shows none (ADR 0232).
      assert.doesNotMatch(row("x1")?.textContent ?? "", /\bv\d+\b|version/i)

      // The pin is a mark at the row's end, and the build says itself on the line under the name.
      assert.ok(
        rowOf("x3")?.querySelector("[data-slot='row-pinned']"),
        "a pinned canvas wears its pin on its own row",
      )
      assert.match(row("x4")?.textContent ?? "", /Canvas is building…/, "a canvas with no page says so")

      // A build waiting for the reader is the one state the list warns about.
      assert.match(row("x5")?.textContent ?? "", /Waiting for your OK/, "the warning is the row's")
    },
  )
})

/**
 * One field at each width, and one only: below the laptop's the list draws it above the rows (the
 * foot's circle opens the same words), and from 1280 the bar holds it and the list draws none
 * (ADR 0145). What the words narrow is a canvas's title or its bot's name.
 */
test("the list narrows from one field, wherever the width puts it", async () => {
  serveCanvases()
  await seed()

  await phone(async () => {
    await mount(
      <MemoryRouter initialEntries={["/canvas"]}>
        <CanvasPage />
      </MemoryRouter>,
      async () => {
        await until(async () => rows().length === ALL.length, "the rows to narrow")
        assert.equal(fields().length, 1, "a phone draws the one field, above the rows")
        assert.ok(find("[data-search-toggle]"), "and the foot's circle opens the same words")

        await type(fields()[0]!, "pictured")
        await until(async () => rows().length === 1, "the row the title keeps")
        assert.equal(rows()[0]!.getAttribute("href"), "/canvas/x1")

        // The bot's name is the other half of a row's haystack: every canvas here is its bot's.
        await type(fields()[0]!, "a bot")
        await until(async () => rows().length === ALL.length, "the rows the bot's name keeps")

        await type(fields()[0]!, "nothing like this")
        await until(async () => rows().length === 0, "no row at all")
        assert.match(text(), /No canvases match\./, "and the search says so in its own words")
      },
    )
  })

  await split(async () => {
    // The lane the shell draws beside an open canvas, which is the list's only shape at this width:
    // `/canvas` there is the item lane's screen, and the list stands on its own.
    await mount(
      <MemoryRouter initialEntries={["/canvas/x1"]}>
        <CanvasPane pane={{ open: true, selected: "x1" }} />
      </MemoryRouter>,
      async () => {
        await until(async () => rows().length === ALL.length, "the rows at the laptop's width")
        assert.equal(fields().length, 1, "the bar holds the one field")
        assert.equal(find("#chats-search")?.getAttribute("aria-label"), "Search canvases")
        assert.ok(missing("[data-search-toggle]"), "the foot draws no second search")
        await type(fields()[0]!, "marked")
        await until(async () => rows().length === 1, "the row the words keep")
      },
    )
  })
})

/**
 * Where the Canvas list stands beside the item, a row's press takes that item's place: the canvas
 * swapped in is the lane's, so no rung is kept per canvas and back is the list's own (ADR 0130,
 * amended 2026-12-08). On a phone the page is a rung above the list, so the same press is a step.
 */
test("a row's press replaces the lane's canvas, and steps on a phone", async () => {
  serveCanvases()
  await seed()
  /** The screen at one width, with the lane's list and a bare address where the canvas lands. */
  const screen = (pane: boolean) => (
    <MemoryRouter initialEntries={["/canvas"]}>
      <Nav />
      <Routes>
        <Route
          path="/canvas"
          element={pane ? <CanvasPane pane={{ open: true }} /> : <CanvasPage />}
        />
        <Route path="/canvas/:id" element={<p data-arrived />} />
      </Routes>
    </MemoryRouter>
  )

  await phone(async () => {
    await mount(screen(false), async () => {
      await until(async () => rows().length === ALL.length, "the rows")
      await click(row("x1"))
      assert.equal(nav(), "PUSH:/canvas/x1", "a phone's row steps onto the page")
    })
  })

  // 1280 with the sidebar open: the list keeps its lane and an item stands beside it.
  await split(async () => {
    await mount(screen(true), async () => {
      await until(async () => rows().length === ALL.length, "the rows beside the lane")
      await click(row("x2"))
      assert.equal(
        nav(),
        "REPLACE:/canvas/x2",
        "the lane's row takes the canvas's place, adding no rung",
      )
    })
  })
})
