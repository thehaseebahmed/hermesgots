/**
 * A canvas's `…` in the Android app (ADR 0233): Add to Home stands above the marks, and its
 * press hands the phone the canvas's id and name with the icon the page drew — the canvas's own mark,
 * or the frame it never chose another for.
 *
 * `android-bridge` stands in for the phone, so the row is drawn and the call it makes is read. The
 * page's own PNG drawing is the rules' unit test (`test-canvas-shortcut.mjs`); here the 2D context is
 * a stub, so one press can be read from the menu to the bridge.
 */
import "./android-bridge.ts"
import assert from "node:assert/strict"
import test from "node:test"

import { CanvasMenu } from "@/components/canvas-menu"
import type { Canvas, CanvasChanges } from "@/lib/canvases"

import { bridgeCalls, homePins } from "./android-bridge.ts"
import { click, find, findAll, mount, until, wordsOf } from "./component-kit.tsx"

const CANVAS: Canvas = {
  id: "c1",
  profileId: "bot-1",
  title: "A tip calculator",
  version: 3,
  pinned: false,
  archived: false,
  vault: false,
  at: 5,
  createdAt: 1,
  sessionId: "gots-chat-1",
  chatId: "chat-1",
  canUndo: false,
  mark: "🎉",
}

/** The PNG the stubbed page draws, so the call can be read whole. */
const PAINTED = "data:image/png;base64,iVBORw0KGgo="

/** What the stub was asked to draw: an emoji is words, a lucide mark is an image. */
const painted = { text: 0, image: 0 }

// jsdom has no canvas: the plate is a stub, and what it returns is what the phone is handed.
const context = {
  createLinearGradient: () => ({ addColorStop() {} }),
  fillStyle: "",
  font: "",
  textAlign: "",
  textBaseline: "",
  beginPath() {},
  moveTo() {},
  lineTo() {},
  quadraticCurveTo() {},
  closePath() {},
  fill() {},
  fillText() {
    painted.text += 1
  },
  drawImage() {
    painted.image += 1
  },
}
const plate = document.createElement("canvas").constructor.prototype
Object.defineProperty(plate, "getContext", { configurable: true, value: () => context })
Object.defineProperty(plate, "toDataURL", { configurable: true, value: () => PAINTED })
// A mark that is a lucide icon is drawn from an SVG image: jsdom never loads one, so the stub loads
// the moment it is given a source.
class Loaded {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  set src(_source: string) {
    queueMicrotask(() => this.onload?.())
  }
}
Object.defineProperty(globalThis, "Image", { configurable: true, value: Loaded })

const drawn = () =>
  [...(find('[data-slot="dropdown-menu-content"]')?.children ?? [])].map((child) =>
    child.getAttribute("data-slot") === "dropdown-menu-separator" ? "—" : wordsOf(child),
  )

async function open() {
  await until(() => Boolean(find('button[aria-label="Canvas options"]')), "the head's `…`")
  await click(find('button[aria-label="Canvas options"]')!)
  await until(() => findAll('[role="menuitem"]').length > 0, "the menu to open")
}

test("the menu pins the open canvas with its own mark", async () => {
  homePins.length = 0
  bridgeCalls.length = 0
  painted.text = 0
  painted.image = 0
  await mount(
    <CanvasMenu canvas={CANVAS} onUpdate={async () => {}} onRemove={async () => {}} />,
    async () => {
      await open()
      assert.deepEqual(
        drawn(),
        ["Add to Home", "—", "Pin", "Archive", "—", "Delete"],
        "the home-screen row stands above the marks, with the delete still the group that ends things",
      )
      await click(find('[data-bar-menu-item="home"]')!)
      await until(() => homePins.length > 0, "the pin to reach the phone")
    },
  )
  assert.deepEqual(
    homePins,
    [{ id: "c1", label: "A tip calculator", icon: PAINTED }],
    "the canvas's id, its name and the icon the page drew",
  )
  assert.deepEqual(bridgeCalls, ["HomeShortcut.pin"], "one call, through the app's own plugin")
  assert.deepEqual(
    painted,
    { text: 1, image: 0 },
    "the emoji was drawn as its own glyph, not the frame every unmarked canvas draws",
  )
})

test("a canvas with no mark still pins, wearing the app's frame", async () => {
  homePins.length = 0
  painted.text = 0
  painted.image = 0
  const plain: Canvas = { ...CANVAS, mark: undefined }
  await mount(
    <CanvasMenu
      canvas={plain}
      onUpdate={async (_changes: CanvasChanges) => {}}
      onRemove={async () => {}}
    />,
    async () => {
      await open()
      await click(find('[data-bar-menu-item="home"]')!)
      await until(() => homePins.length > 0, "the pin to reach the phone")
    },
  )
  assert.equal(homePins[0].label, "A tip calculator")
  assert.equal(homePins[0].icon, PAINTED, "an unmarked canvas still carries an icon of its own")
  assert.deepEqual(
    painted,
    { text: 0, image: 1 },
    "the frame was drawn as lucide's geometry, not an emoji that happened to be there",
  )
})
