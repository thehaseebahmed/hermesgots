/**
 * A Gallery canvas's updates (`gallery.py`'s `check` and `update`, ADR 0181): a canvas installed
 * from the store asks its host whether the store has moved on, wears a notice naming the newer
 * version when it has, and Update asks the host to write it — after which the notice goes. A version
 * needing a newer plugin says so with nothing to press, and a host that doesn't advertise
 * `canvas_gallery_updates` is never asked.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db } from "@/lib/db"
import { CanvasView } from "@/routes/canvas"

import {
  atWidth,
  botProfile,
  click,
  find,
  json,
  missing,
  mount,
  seedSettings,
  settle,
  until,
} from "./component-kit.tsx"

const PAGE = `<!doctype html><html><head></head><body><p>Habits</p></body></html>`

interface Host {
  features: string[]
  installed: string
  latest: string
  needs?: string
  /** Whether the store still lists this canvas (`listed` false: it was renamed or dropped). */
  listed?: boolean
  /** The host refuses the update in these words, and with this code where it names one. */
  refuse?: { message: string; code?: string }
  version: number
  checks: number
  updates: number
}

const canvas = (host: Host, id: string) => ({
  id,
  title: "Habit tracker",
  session_id: `gots-${id}`,
  chat_id: `chat-${id}`,
  version: host.version,
  pinned: false,
  archived: false,
  vault: false,
  foreign: true,
  source: {
    store: "https://example.test",
    slug: "habit-tracker",
    version: host.installed,
    commit: "a".repeat(40),
  },
  at: host.version,
  created_at: 1,
  can_undo: host.version > 1,
  html: PAGE,
  tools: [],
  grants: [],
})

function serve(host: Host, id: string) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) return json({ version: "0.132.0", features: host.features })
    if (url.pathname.endsWith(`/canvases/${id}/update`)) {
      if (init?.method === "POST") {
        host.updates += 1
        if (host.refuse)
          return json(
            { error: { message: host.refuse.message, ...(host.refuse.code ? { code: host.refuse.code } : {}) } },
            409,
          )
        host.installed = host.latest
        host.version += 1
        return json({ object: "gots.canvas", canvas: canvas(host, id) })
      }
      host.checks += 1
      const moved = (host.listed ?? true) && host.latest !== host.installed
      return json({
        object: "gots.canvas_update",
        current: host.installed,
        listed: host.listed ?? true,
        ...(moved ? { latest: host.latest } : {}),
        ...(moved && host.needs ? { needs: host.needs } : {}),
      })
    }
    if (url.pathname.endsWith(`/canvases/${id}/builds`))
      return json({ object: "gots.canvas.builds", builds: [] })
    if (url.pathname.endsWith(`/canvases/${id}`))
      return json({ object: "gots.canvas", canvas: canvas(host, id) })
    if (/\/canvases$/.test(url.pathname))
      return json({ object: "gots.canvases", canvases: [canvas(host, id)] })
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
}

async function seed(connection: string) {
  await seedSettings()
  await db.profiles.clear()
  await db.profiles.put(botProfile(connection))
  await db.canvasCache.clear()
}

const screen = (id: string) => (
  <MemoryRouter initialEntries={[`/canvas/${id}`]}>
    <Routes>
      <Route path="/canvas/:id" element={<CanvasView />} />
    </Routes>
  </MemoryRouter>
)

const host = (over: Partial<Host> = {}): Host => ({
  features: ["canvas", "canvas_gallery", "canvas_gallery_updates"],
  installed: "1.0.0",
  latest: "1.1.0",
  version: 1,
  checks: 0,
  updates: 0,
  ...over,
})

test(
  "a Gallery canvas offers the store's newer version, and Update writes it",
  atWidth(390, async () => {
    const held = host()
    serve(held, "g-update")
    await seed("canvas-gallery-update")
    await mount(screen("g-update"), async () => {
      await until(() => find('[data-canvas-update-notice="1.1.0"]') !== null, "the notice")
      await click(find("[data-canvas-update]"))
      await until(() => held.updates === 1, "the update to be asked for")
      await until(() => find("[data-canvas-update-notice]") === null, "the notice to go")
      assert.equal(held.version, 2)
    })
  }),
)

test(
  "a version needing a newer plugin says so with nothing to press",
  atWidth(390, async () => {
    const held = host({ needs: "99.0.0" })
    serve(held, "g-needs")
    await seed("canvas-gallery-needs")
    await mount(screen("g-needs"), async () => {
      await until(() => find('[data-canvas-update-notice="1.1.0"]') !== null, "the notice")
      assert.match(find("[data-canvas-update-notice]")!.textContent ?? "", /needs plugin 99\.0\.0/)
      assert.ok(missing("[data-canvas-update]"), "no Update to press")
    })
  }),
)

test(
  "a host without the feature is never asked",
  atWidth(390, async () => {
    const held = host({ features: ["canvas", "canvas_gallery"] })
    serve(held, "g-absent")
    await seed("canvas-gallery-update-absent")
    await mount(screen("g-absent"), async () => {
      await until(() => find("iframe[data-canvas-frame]") !== null, "the canvas's frame")
      await settle()
      assert.equal(held.checks, 0)
      assert.ok(missing("[data-canvas-update-notice]"), "no notice")
    })
  }),
)

test(
  "an update refused for a fact that is gone takes the notice away",
  atWidth(390, async () => {
    const held = host({
      refuse: { message: "This canvas is already version 1.1.0.", code: "canvas_update_latest" },
    })
    serve(held, "g-refused")
    await seed("canvas-gallery-update-refused")
    await mount(screen("g-refused"), async () => {
      await until(() => find('[data-canvas-update-notice="1.1.0"]') !== null, "the notice")
      await click(find("[data-canvas-update]"))
      await until(() => held.updates === 1, "the update to be asked for")
      await until(() => find("[data-canvas-update-notice]") === null, "the notice to go")
      assert.equal(held.version, 1, "nothing was written")
    })
  }),
)

test(
  "an update refused for something that may clear keeps the notice",
  atWidth(390, async () => {
    const held = host({
      refuse: { message: "A build is working on this canvas. Update it once the build has finished." },
    })
    serve(held, "g-busy")
    await seed("canvas-gallery-update-busy")
    await mount(screen("g-busy"), async () => {
      await until(() => find('[data-canvas-update-notice="1.1.0"]') !== null, "the notice")
      await click(find("[data-canvas-update]"))
      await until(() => held.updates === 1, "the update to be asked for")
      await settle()
      assert.ok(find('[data-canvas-update-notice="1.1.0"]'), "the offer is still there")
      assert.equal(held.version, 1, "nothing was written")
    })
  }),
)

test(
  "a canvas the store no longer lists says so with nothing to press",
  atWidth(390, async () => {
    const held = host({ listed: false })
    serve(held, "g-unlisted")
    await seed("canvas-gallery-update-unlisted")
    await mount(screen("g-unlisted"), async () => {
      await until(() => find('[data-canvas-update-notice="unlisted"]') !== null, "the notice")
      assert.match(
        find("[data-canvas-update-notice]")!.textContent ?? "",
        /no longer in the Gallery/,
      )
      assert.ok(missing("[data-canvas-update]"), "no Update to press")
    })
  }),
)
