/**
 * Component tests for Android home-screen widget pinning from `CanvasMenu` and
 * `CanvasWidgetPinSheet` (`CanvasWidgetPlugin` bridge).
 */
import "./android-bridge.ts"
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"

import { CanvasMenu } from "@/components/canvas-menu"
import type { Canvas } from "@/lib/canvases"
import { db } from "@/lib/db"

import { bridgeCalls, widgetPins } from "./android-bridge.ts"
import {
  atWidth,
  botProfile,
  click,
  find,
  findAll,
  findText,
  json,
  mount,
  seedSettings,
  until,
  wordsOf,
} from "./component-kit.tsx"

const BASE_CANVAS: Canvas = {
  id: "cw-pin-1",
  profileId: "bot-1",
  title: "Daily Habits",
  version: 2,
  pinned: false,
  archived: false,
  vault: false,
  at: 100,
  createdAt: 10,
  sessionId: "gots-chat-cwpin",
  chatId: "chat-cwpin",
  canUndo: true,
}

const WITH_WIDGET: Canvas = {
  ...BASE_CANVAS,
  widget: {
    sizes: ["2x2", "4x2"],
    defaultSize: "4x2",
    refreshMinutes: 30,
  },
}

const PNG_BLOB = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])], {
  type: "image/png",
})

async function seed() {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  const profile = botProfile("canvas-widget-menu")
  await db.profiles.put(profile)
  return profile
}

const drawn = () =>
  [...(find('[data-slot="dropdown-menu-content"]')?.children ?? [])].map((child) =>
    child.getAttribute("data-slot") === "dropdown-menu-separator" ? "—" : wordsOf(child),
  )

async function openMenu() {
  await until(() => Boolean(find('button[aria-label="Canvas options"]')), "the head's `…`")
  await click(find('button[aria-label="Canvas options"]')!)
  await until(() => findAll('[role="menuitem"]').length > 0, "the menu to open")
}

test("Add Widget to Home is omitted when host lacks canvas_widgets or canvas has no widget", async () => {
  atWidth(390)
  const profile = await seed()
  await mount(
    <MemoryRouter>
      <CanvasMenu
        canvas={WITH_WIDGET}
        profile={profile}
        widgetable={false}
        onUpdate={async () => {}}
        onRemove={async () => {}}
      />
    </MemoryRouter>,
    async () => {
      await openMenu()
      assert.deepEqual(drawn(), ["Add to Home", "—", "Pin", "Archive", "—", "Delete"])
    },
  )

  await mount(
    <MemoryRouter>
      <CanvasMenu
        canvas={BASE_CANVAS}
        profile={profile}
        widgetable
        onUpdate={async () => {}}
        onRemove={async () => {}}
      />
    </MemoryRouter>,
    async () => {
      await openMenu()
      assert.deepEqual(drawn(), ["Add to Home", "—", "Pin", "Archive", "—", "Delete"])
    },
  )
})

test("Add Widget to Home opens pin sheet, switches size, and calls CanvasWidget.pinWidget", async () => {
  atWidth(390)
  const profile = await seed()
  widgetPins.length = 0
  bridgeCalls.length = 0

  const seen: string[] = []
  const prevCreate = URL.createObjectURL
  const prevRevoke = URL.revokeObjectURL
  const prevFetch = globalThis.fetch
  URL.createObjectURL = () => "blob:mock-widget-pin"
  URL.revokeObjectURL = () => {}

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const method = (init?.method ?? "GET").toUpperCase()
    seen.push(`${method} ${url.pathname}${url.search}`)
    if (method === "GET" && url.pathname.endsWith("/canvases/cw-pin-1/widget/render")) {
      return new Response(PNG_BLOB, {
        status: 200,
        headers: { "Content-Type": "image/png" },
      })
    }
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch

  try {
    await mount(
      <MemoryRouter>
        <CanvasMenu
          canvas={WITH_WIDGET}
          profile={profile}
          mode="dark"
          exportable
          widgetable
          onUpdate={async () => {}}
          onRemove={async () => {}}
        />
      </MemoryRouter>,
      async () => {
        await openMenu()
        assert.deepEqual(drawn(), [
          "Add to Home",
          "Add Widget to Home",
          "Export",
          "—",
          "Pin",
          "Archive",
          "—",
          "Delete",
        ])

        await click(find('[data-bar-menu-item="widget"]')!)
        await until(() => Boolean(find("[data-widget-pin-image]")), "widget pin preview image")
        assert.ok(seen.some((s) => s.includes("size=4x2&mode=dark")))

        await click(findText("[data-canvas-widget-pin-sheet] button", "2×2"))
        await until(() => seen.some((s) => s.includes("size=2x2&mode=dark")), "2x2 dark preview")

        // Switching back to 4×2 and then 2×2 reuses cached Blobs instead of re-fetching.
        const rendersBeforeCacheCheck = seen.length
        await click(findText("[data-canvas-widget-pin-sheet] button", "4×2"))
        await until(() => Boolean(find("[data-widget-pin-image]")), "cached 4x2 preview")
        await click(findText("[data-canvas-widget-pin-sheet] button", "2×2"))
        await until(() => Boolean(find("[data-widget-pin-image]")), "cached 2x2 preview")
        assert.equal(seen.length, rendersBeforeCacheCheck)

        await click(find("[data-widget-pin-confirm]")!)
        await until(() => widgetPins.length === 1, "CanvasWidget.pinWidget called")
      },
    )
  } finally {
    globalThis.fetch = prevFetch
    URL.createObjectURL = prevCreate
    URL.revokeObjectURL = prevRevoke
  }

  assert.deepEqual(bridgeCalls, ["CanvasWidget.pinWidget"])
  const pin = widgetPins[0]
  assert.equal(pin.canvasId, "cw-pin-1")
  assert.equal(pin.botId, profile.id)
  assert.equal(pin.title, "Daily Habits")
  assert.equal(pin.size, "2x2")
  assert.deepEqual(pin.sizes, ["2x2", "4x2"])
  assert.equal(pin.refreshMinutes, 30)
  assert.equal(pin.previewMode, "dark")
  assert.equal(typeof pin.botRoot, "string")
  assert.ok(String(pin.botRoot).endsWith("/api/plugins/gots"))
  assert.ok(typeof pin.previewPng === "string" && String(pin.previewPng).startsWith("data:image/png;base64,"))
})
