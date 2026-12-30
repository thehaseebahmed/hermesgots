/**
 * The Canvas Options widget section is gated on `canvas_widgets`, writes refresh intervals through
 * `onUpdate`, and renders/refreshes live PNGs from the host without leaking dead controls.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"

import { CanvasOptions } from "@/components/canvas-consent"
import type { Canvas, CanvasChanges } from "@/lib/canvases"
import { db } from "@/lib/db"

import {
  atWidth,
  botProfile,
  click,
  find,
  findText,
  json,
  missing,
  mount,
  seedSettings,
  until,
} from "./component-kit.tsx"

const BASE_CANVAS: Canvas = {
  id: "cw-1",
  profileId: "bot-1",
  title: "Daily Habits",
  version: 2,
  pinned: false,
  archived: false,
  vault: false,
  at: 100,
  createdAt: 10,
  sessionId: "gots-chat-cw1",
  chatId: "chat-cw1",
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
  const profile = botProfile("canvas-widget-options")
  await db.profiles.put(profile)
  return profile
}

test("Widget section is hidden when the host does not advertise canvas_widgets", async () => {
  atWidth(390)
  const profile = await seed()
  await mount(
    <MemoryRouter>
      <CanvasOptions
        open
        onOpenChange={() => {}}
        canvas={WITH_WIDGET}
        profile={profile}
        vaultable={false}
        markable={false}
        widgetable={false}
        onGrant={async () => true}
        onUpdate={async () => {}}
        onAddWidget={() => {}}
      />
    </MemoryRouter>,
    async () => {
      await until(() => find("[data-canvas-options]"))
      assert.ok(missing("[data-canvas-widget-section]"))
    },
  )
})

test("Canvas without a widget shows Add a widget and invokes onAddWidget on tap", async () => {
  atWidth(390)
  const profile = await seed()
  let added = 0
  let closed = false
  await mount(
    <MemoryRouter>
      <CanvasOptions
        open
        onOpenChange={(next) => {
          if (!next) closed = true
        }}
        canvas={BASE_CANVAS}
        profile={profile}
        vaultable={false}
        markable={false}
        widgetable
        onGrant={async () => true}
        onUpdate={async () => {}}
        onAddWidget={() => {
          added += 1
        }}
      />
    </MemoryRouter>,
    async () => {
      await until(() => Boolean(find("[data-canvas-widget-add]")), "Add a widget row")
      const section = find("[data-canvas-widget-section]")!
      assert.ok(!section.textContent?.includes("Widget"))
      await click(find("[data-canvas-widget-add]"))
      assert.equal(added, 1)
      assert.equal(closed, true)
    },
  )
})

test("Refresh interval picker writes widget_refresh_minutes through onUpdate", async () => {
  atWidth(390)
  const profile = await seed()
  const updates: CanvasChanges[] = []
  await mount(
    <MemoryRouter>
      <CanvasOptions
        open
        onOpenChange={() => {}}
        canvas={WITH_WIDGET}
        profile={profile}
        vaultable={false}
        markable={false}
        widgetable
        onGrant={async () => true}
        onUpdate={async (changes) => {
          updates.push(changes)
        }}
      />
    </MemoryRouter>,
    async () => {
      await until(() => Boolean(find("[data-canvas-widget-refresh]")), "Refresh interval row")
      const refreshRow = find("[data-canvas-widget-refresh]")!
      assert.ok(refreshRow.textContent?.includes("Every 30 minutes"))
      await click(refreshRow)
      await until(
        () => Boolean(find("[data-canvas-widget-refresh-picker]")),
        "Refresh interval picker",
      )
      const hourOption = findText("[data-canvas-widget-refresh-picker] button", "Every hour")
      assert.ok(hourOption)
      await click(hourOption)
      await until(() => updates.length === 1, "onUpdate called with widget_refresh_minutes")
      assert.deepEqual(updates, [{ widget_refresh_minutes: 60 }])
    },
  )
})

test("Widget preview fetches host PNG, switches size/mode, and refreshes on demand", async () => {
  atWidth(390)
  const profile = await seed()
  const seen: string[] = []
  const prevCreate = URL.createObjectURL
  const prevRevoke = URL.revokeObjectURL
  URL.createObjectURL = () => "blob:mock-widget-preview"
  URL.revokeObjectURL = () => {}

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const method = (init?.method ?? "GET").toUpperCase()
    seen.push(`${method} ${url.pathname}${url.search}`)
    if (method === "GET" && url.pathname.endsWith("/canvases/cw-1/widget/render")) {
      return new Response(PNG_BLOB, {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          ETag: '"abc123"',
          "X-Widget-Rendered-At": "1700000000000",
        },
      })
    }
    if (method === "POST" && url.pathname.endsWith("/canvases/cw-1/widget/refresh")) {
      return json({
        object: "gots.canvas.widget.render",
        canvas_id: "cw-1",
        size: "2x2",
        mode: "dark",
        version: 2,
        etag: "def456",
        rendered_at: 1700000001000,
      })
    }
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch

  try {
    await mount(
      <MemoryRouter>
        <CanvasOptions
          open
          onOpenChange={() => {}}
          canvas={WITH_WIDGET}
          profile={profile}
          mode="light"
          vaultable={false}
          markable={false}
          widgetable
          onGrant={async () => true}
          onUpdate={async () => {}}
        />
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find("[data-canvas-widget-preview-open]")), "Preview widget row")
        const previewRow = find("[data-canvas-widget-preview-open]")!
        assert.ok(previewRow.textContent?.includes("2×2, 4×2"))
        await click(previewRow)

        await until(() => Boolean(find("[data-widget-preview-image]")), "Widget preview image")
        const img = find("[data-widget-preview-image]") as HTMLImageElement
        assert.equal(img.getAttribute("src"), "blob:mock-widget-preview")
        assert.ok(seen.some((s) => s.includes("GET") && s.includes("size=4x2&mode=light")))

        await click(findText("[data-canvas-widget-preview] button", "2×2"))
        await until(
          () => seen.some((s) => s.includes("size=2x2&mode=light")),
          "2x2 light render request",
        )

        await click(findText("[data-canvas-widget-preview] button", "Dark"))
        await until(
          () => seen.some((s) => s.includes("size=2x2&mode=dark")),
          "2x2 dark render request",
        )

        await click(find("[data-widget-preview-refresh]"))
        await until(
          () => seen.some((s) => s.startsWith("POST ") && s.includes("/widget/refresh")),
          "widget refresh POST",
        )
      },
    )
  } finally {
    URL.createObjectURL = prevCreate
    URL.revokeObjectURL = prevRevoke
  }
})
