/**
 * A canvas that stands on its own is a visit, not the app (ADR 0233). A tap on a canvas's home-screen
 * icon opens the page alone: no head, no list, no drawer, and a press that arms the exit rather than
 * stepping into the app behind it. The reader uses it, leaves the app, and opens the app again — and
 * what opens must be the app. The phone keeps the page it was showing, so a standing that outlived the
 * visit leaves the reader on a chrome-less canvas with no door back into the app, and nothing short of
 * a force close gets them out.
 *
 * `android-bridge` stands in for the phone: Capacitor reads the platform off the page as its module
 * loads, so the phone is stood in for before anything imports the app's copy of it.
 */
import "./android-bridge.ts"
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router"

import { CanvasShortcutLinks } from "@/components/canvas-shortcut-links"
import { db } from "@/lib/db"
import { CanvasView } from "@/routes/canvas"

import { appEvents } from "./android-bridge.ts"
import {
  atWidth,
  botProfile,
  click,
  find,
  json,
  labelled,
  missing,
  mount,
  seedSettings,
  until,
} from "./component-kit.tsx"

const PAGE = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Tip</title></head>
  <body><h1>Tip</h1></body>
</html>`

/** The canvas as its host answers it: one record, one page. */
const CANVAS = {
  id: "c1",
  title: "A tip calculator",
  session_id: "gots-chat-1",
  chat_id: "chat-1",
  version: 3,
  pinned: true,
  hidden: false,
  at: 5,
  created_at: 1,
  html: PAGE,
  tools: [],
}

function serveCanvas() {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) return json({ version: "0.113.0", features: ["canvas"] })
    if (/\/canvases\/[^/]+$/.test(url.pathname))
      return json({ object: "gots.canvas", canvas: CANVAS })
    return json({ error: { message: "This host answers nothing here." } }, 404)
  }) as unknown as typeof fetch
}

/** The canvas's pinned record, and the bot that holds it: one canvas, pinned to the sidebar. */
async function seed() {
  await seedSettings()
  await db.profiles.clear()
  await db.profiles.put(botProfile("canvas"))
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.put({
    id: "chat-1",
    profileId: "bot-1",
    title: CANVAS.title,
    titleEdited: true,
    hermesSessionId: "gots-chat-1",
    createdAt: 1,
    updatedAt: 2,
    changedAt: 2,
    canvasId: CANVAS.id,
  })
}

/** The address the app is standing on, as the shell reads it. */
function Here() {
  const { pathname, search } = useLocation()
  return <span data-here>{`${pathname}${search}`}</span>
}

/**
 * The app leaving the screen, and the app coming back the way a reader's phone does both.
 */
async function hide() {
  await act(async () => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true })
    document.dispatchEvent(new Event("visibilitychange"))
  })
}

async function away() {
  await hide()
  await act(async () => {
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true })
    document.dispatchEvent(new Event("visibilitychange"))
  })
}

const here = () => document.querySelector("[data-here]")?.textContent ?? ""

/** The shortcut tapped again — the link the phone hands the running app — as a reader's own press. */
function Again() {
  const navigate = useNavigate()
  return (
    <button type="button" data-again onClick={() => void navigate("/canvas/c1?standalone=1")}>
      Tap the icon
    </button>
  )
}

/**
 * The reported journey: a pinned canvas's own icon opens it as an app of its own, the reader leaves,
 * and the app is opened again. What stands on screen is the app — the canvas still drawn, with the
 * head that leads out of it — rather than the page alone for the life of the process.
 */
test(
  "a canvas that stood on its own is the app again when the app opens again",
  atWidth(390, async () => {
    serveCanvas()
    await seed()
    await mount(
      <MemoryRouter initialEntries={["/canvas/c1?standalone=1"]}>
        <Routes>
          <Route path="/canvas/:id" element={<CanvasView />} />
        </Routes>
        <CanvasShortcutLinks />
        <Here />
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(document.querySelector("iframe[data-canvas-frame]")), "the canvas")
        assert.equal(here(), "/canvas/c1?standalone=1", "the shortcut opened the canvas alone")
        assert.ok(missing("header"), "with no head over the page")

        // The reader leaves, and opens the app again.
        await away()
        await until(() => here() !== "/canvas/c1?standalone=1", "the standing to end")

        assert.equal(here(), "/canvas/c1", "the app stands on the canvas, not on the shortcut")
        assert.ok(
          labelled("button", "Back to Canvas"),
          "and the head that leads back into the app is drawn",
        )
      },
    )
  }),
)

/**
 * A tap on the icon while the app is in the background sets the standing again, and the reader leaves
 * once more straight away — the case the app's own one-second window between two edges would swallow
 * if only one of them was ever re-armed.
 */
test(
  "a standing set again after the app came back still ends",
  atWidth(390, async () => {
    serveCanvas()
    await seed()
    await mount(
      <MemoryRouter initialEntries={["/canvas/c1?standalone=1"]}>
        <Routes>
          <Route path="/canvas/:id" element={<CanvasView />} />
        </Routes>
        <CanvasShortcutLinks />
        <Here />
        <Again />
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(document.querySelector("iframe[data-canvas-frame]")), "the canvas")

        await away()
        await until(() => here() === "/canvas/c1", "a leave soon after the last one to end it")

        // The reader taps the canvas's icon again, then leaves again inside the app's own window.
        await click(find("[data-again]"))
        await until(() => here() === "/canvas/c1?standalone=1", "the shortcut's standing again")
        await hide()
        await until(() => here() === "/canvas/c1", "and the next leave to end it too")
      },
    )
  }),
)

/**
 * The phone's own two edges are what the app reads a leave from when the webview reports no
 * visibility of its own, so both are asked for: the page's hidden is the other.
 */
test("the app asks the phone for both of its edges", async () => {
  await import("@/lib/wake")
  assert.ok(appEvents.includes("pause"), "the phone's own leave")
  assert.ok(appEvents.includes("resume"), "and its own return")
})
