/**
 * The Gallery (`gallery.py`, ADR 0180): the Canvas list's header icon opens the store's canvases as
 * the section's bot read them, an entry needing a newer plugin can't be pressed, and Install asks the
 * host for that slug on that bot and opens the foreign canvas it made. A host that doesn't advertise
 * `canvas_gallery` draws no icon.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes, useParams } from "react-router"

import { db } from "@/lib/db"
import { CanvasPage } from "@/routes/canvas"

import { botProfile, click, find, json, mount, seedSettings, until } from "./component-kit.tsx"

const ENTRIES = [
  {
    slug: "habit-tracker",
    title: "Habit tracker",
    summary: "Tick off a day.",
    category: "Personal",
    version: "1.0.0",
    size: 18_420,
    mark: null,
    image: null,
    requires: { plugin: "0.129.0" },
  },
  {
    slug: "kanban-board",
    title: "Kanban board",
    summary: "Drag a card.",
    category: "Work",
    version: "2.0.0",
    size: 31_800,
    mark: null,
    image: null,
    needs: "99.0.0",
    requires: { plugin: "99.0.0" },
  },
]

function host(features: string[]) {
  const installs: Record<string, unknown>[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.pathname.endsWith("/info")) return json({ version: "0.130.0", features })
    if (url.pathname.endsWith("/gallery"))
      return json({ object: "gots.gallery", canvases: ENTRIES })
    if (url.pathname.endsWith("/gallery/install") && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      installs.push(body)
      return json(
        {
          object: "gots.canvas",
          canvas: {
            id: "g1",
            title: "Habit tracker",
            version: 1,
            foreign: true,
            at: 5,
            created_at: 5,
          },
        },
        201,
      )
    }
    if (url.pathname.endsWith("/canvases")) return json({ object: "gots.canvases", canvases: [] })
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
  return { installs }
}

async function seed(name = "canvas-gallery") {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.put(botProfile(name))
}

function ScreenMarker() {
  const { id } = useParams()
  return <p data-canvas-screen>{`canvas ${id}`}</p>
}

const screen = () => (
  <MemoryRouter initialEntries={["/canvas"]}>
    <Routes>
      <Route path="/canvas" element={<CanvasPage />} />
      <Route path="/canvas/:id" element={<ScreenMarker />} />
    </Routes>
  </MemoryRouter>
)

test("the Gallery installs a store canvas on the section's bot and opens it", async () => {
  const { installs } = host(["canvas", "canvas_gallery"])
  await seed()
  await mount(screen(), async () => {
    await until(() => Promise.resolve(Boolean(find('[aria-label="Canvas options"]'))), "the bar's menu")
    await click(find('[aria-label="Canvas options"]'))
    await until(() => Promise.resolve(Boolean(find('[data-bar-menu-item="gallery"]'))), "the Gallery row")
    await click(find('[data-bar-menu-item="gallery"]'))
    await until(
      () => Promise.resolve(Boolean(find('[data-gallery-install="habit-tracker"]'))),
      "the Gallery's entries",
    )
    const blocked = find('[data-gallery-install="kanban-board"]') as HTMLButtonElement
    assert.ok(blocked.disabled, "an entry needing a newer plugin can't be pressed")
    assert.match(blocked.textContent ?? "", /Needs plugin 99\.0\.0/)

    await click(find('[data-gallery-install="habit-tracker"]'))
    await until(() => Promise.resolve(Boolean(find("[data-canvas-screen]"))), "the new canvas")
    assert.deepEqual(installs, [{ profile_id: "bot-1", slug: "habit-tracker" }])
    assert.match(find("[data-canvas-screen]")!.textContent ?? "", /canvas g1/)
  })
})

test("a host without the Gallery draws no icon for it", async () => {
  host(["canvas", "canvas_transfer"])
  await seed("canvas-gallery-absent")
  await mount(screen(), async () => {
    await until(() => Promise.resolve(Boolean(find('[aria-label="Canvas options"]'))), "the bar's menu")
    await click(find('[aria-label="Canvas options"]'))
    await until(() => Promise.resolve(Boolean(find('[data-bar-menu-item="import"]'))), "the import row")
    assert.ok(!find('[data-bar-menu-item="gallery"]'), "no Gallery row")
  })
})
