/**
 * New canvas is a screen of its own, at `/canvas/new` (ADR 0234): the list's foot opens it, it draws
 * the app's one form for starting a canvas, and at the split widths it stands in the item lane beside
 * the list whose foot asked for it — the third of the family New chat and New session belong to
 * (ADR 0230). An empty Canvas list's item lane lands on it rather than drawing the form inside the
 * list.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db } from "@/lib/db"
import { CanvasNew, CanvasPage } from "@/routes/canvas"

import {
  Nav,
  atWidth,
  botProfile,
  click,
  composerField,
  find,
  json,
  missing,
  mount,
  nav,
  seedSettings,
  text,
  until,
} from "./component-kit.tsx"

/**
 * A case at a width, its seeds run first. `atWidth` hands back the runner rather than running it, so a
 * case that seeds its host has to call what it is given — `phone(body)` is `await atWidth(390, body)()`.
 */
const phone = (body: () => Promise<void>) => atWidth(390, body)()
const split = (body: () => Promise<void>) => atWidth(1280, body)()

/** A host with no canvas at all, which is the list a reader has left to open. */
function serveNone() {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) return json({ version: "0.114.0", features: ["canvas"] })
    if (url.pathname.endsWith("/canvases")) return json({ object: "gots.canvases", canvases: [] })
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
}

async function seed() {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.put(botProfile("canvas-new"))
}

/** The screen's field: the app's composer, which is the one a canvas's chat wears. */
const prompt = () => composerField()

/** Both of a canvas's addresses, so `/canvas/new` is read as the screen it is and never as an id. */
const routes = (start: string) => (
  <MemoryRouter initialEntries={[start]}>
    <Nav />
    <Routes>
      <Route path="/canvas" element={<CanvasPage />} />
      <Route path="/canvas/new" element={<CanvasNew />} />
      <Route path="/canvas/:id" element={<p data-canvas-id />} />
    </Routes>
  </MemoryRouter>
)

test("the foot's New opens the screen that makes one", async () => {
  serveNone()
  await seed()

  await phone(async () => {
    await mount(routes("/canvas"), async () => {
      await until(async () => Boolean(find("[data-new-menu]")), "the foot's New")
      await click(find("[data-new-menu]"))
      assert.equal(nav(), "PUSH:/canvas/new", "a phone steps onto the screen")
    })
  })
})

test("the screen draws the app's one form under a bar that names it", async () => {
  serveNone()
  await seed()

  await phone(async () => {
    await mount(routes("/canvas/new"), async () => {
      await until(async () => Boolean(prompt()), "the prompt")
      assert.equal(find("h1")?.textContent, "New canvas", "the bar's title is the screen's heading")
      assert.equal(
        find('button[aria-label="Back to Canvas"]')?.getAttribute("aria-label"),
        "Back to Canvas",
        "a phone's screen leads back to the list, with the step the press makes",
      )
      // The field, the picker above it and Send are the ones a canvas's own chat has, in the same
      // places: starting a canvas and editing one are the same surface with different work to do.
      assert.ok(find('[data-slot="composer-slot"]'), "the composer stands at the foot, as a chat's does")
      assert.ok(find('button[aria-label="Send"]'), "with the app's own Send")
      assert.ok(find('[aria-label^="Bot: "]'), "and the bot picked above it")
    })
  })
})

test("beside the list it stands in the item lane with nothing leading back", async () => {
  serveNone()
  await seed()

  // 1280 with the sidebar open: the list keeps its lane and the screen stands beside it.
  await split(async () => {
    await mount(routes("/canvas/new"), async () => {
      await until(async () => Boolean(prompt()), "the prompt beside the list")
      assert.ok(missing('[aria-label="Back to Canvas"]'), "the list is already on screen")
    })
  })
})

test("an empty list's item lane lands on the screen that makes one", async () => {
  serveNone()
  await seed()

  await split(async () => {
    await mount(routes("/canvas"), async () => {
      await until(async () => Boolean(prompt()), "the start screen in the lane")
      assert.equal(nav(), "REPLACE:/canvas/new", "a replacement, so back never asks for an item again")
    })
  })
})

/**
 * The phone's rule, which is Chat's: a list with nothing to open is still the list — it says it is
 * empty, and the foot is the way to the form — rather than hiding itself behind the screen that makes
 * one. Only the item lane, which has no list of its own to draw, lands on the form (ADR 0234).
 */
test("a phone's empty list is the list, and its foot opens the form", async () => {
  serveNone()
  await seed()

  await phone(async () => {
    await mount(routes("/canvas"), async () => {
      await until(async () => Boolean(find("[data-new-menu]")), "the foot's New")
      assert.equal(nav(), "POP:/canvas", "a phone lands on the list, not on the form")
      assert.match(text(), /No canvases yet\./, "and the list says it holds none")
      assert.ok(missing('textarea[aria-label="Message"]'), "no field stands where the list does")
    })
  })
})
