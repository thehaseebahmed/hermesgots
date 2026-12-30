/**
 * A canvas's home-screen shortcut (ADR 0233): the link it opens, the path the app reads the link
 * into, and the mark its icon wears. The drawing itself is the page's (`shortcutIcon`), and the
 * plugin call is the phone's, so what is checked here is the rule both of them stand on.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  DEFAULT_MARK,
  canPinCanvas,
  canvasShortcutPath,
  shortcutMark,
  shortcutSvg,
  standinglessAddress,
  standsAlone,
} from "../src/lib/canvas-shortcut.ts"

test("a canvas's shortcut opens the canvas's own address, as its own app", () => {
  assert.equal(
    canvasShortcutPath("gots://canvas?id=c1"),
    "/canvas/c1?standalone=1",
    "the page, carrying the flag that says it is its own app",
  )
  assert.equal(canvasShortcutPath("gots://canvas?id=c%201"), "/canvas/c%201?standalone=1")
  assert.equal(
    canvasShortcutPath("gots://canvas?id=a%2Fb"),
    "/canvas/a%2Fb?standalone=1",
    "an id that is not a plain word goes in whole",
  )
})

test("the flag marks the addresses that stand as their own app", () => {
  assert.equal(standsAlone(new URLSearchParams("?standalone=1")), true, "the shortcut's own flag")
  assert.equal(standsAlone(new URLSearchParams("point=1&standalone=1")), true, "beside another")
  assert.equal(standsAlone(new URLSearchParams("point=1")), false, "no flag, the app's own address")
  assert.equal(standsAlone(new URLSearchParams("")), false, "and an address with no query")
})

test("a standing that ends keeps the canvas and drops only the flag", () => {
  assert.equal(standinglessAddress("/canvas/c1", "?standalone=1"), "/canvas/c1", "the page alone")
  assert.equal(
    standinglessAddress("/canvas/c1/edit", "?standalone=1"),
    "/canvas/c1/edit",
    "and the chat beside it",
  )
  assert.equal(
    standinglessAddress("/canvas/c1", "?point=1&standalone=1"),
    "/canvas/c1?point=1",
    "another parameter stays, and the ones beside it keep their order",
  )
  assert.equal(standinglessAddress("/canvas/c1", "?standalone=1&point=1"), "/canvas/c1?point=1")
  assert.equal(
    standinglessAddress("/canvas/c1", "?point=1"),
    undefined,
    "an address that does not stand alone has no standing to end",
  )
  assert.equal(standinglessAddress("/canvas/c1", ""), undefined)
})

test("a link that is no canvas's is left to another handler", () => {
  assert.equal(canvasShortcutPath("gots://open?kind=chat&id=c1"), undefined, "the tray's link")
  assert.equal(canvasShortcutPath("gots://canvas"), undefined, "a canvas link with no canvas")
  assert.equal(canvasShortcutPath("https://example.com/canvas?id=c1"), undefined, "no web address")
  assert.equal(canvasShortcutPath("not a url"), undefined)
  assert.equal(canvasShortcutPath(undefined), undefined)
})

test("the icon wears the canvas's mark, or the frame when it chose none", () => {
  assert.deepEqual(shortcutMark("heart"), { kind: "icon", name: "heart" })
  assert.deepEqual(shortcutMark("🎉"), { kind: "emoji", glyph: "🎉" })
  assert.deepEqual(shortcutMark(undefined), { kind: "icon", name: DEFAULT_MARK })
  assert.deepEqual(shortcutMark(""), { kind: "icon", name: DEFAULT_MARK })
  // A word is no mark, exactly as a row reads it: the frame stands rather than a word being drawn.
  assert.deepEqual(shortcutMark("Heart"), { kind: "icon", name: DEFAULT_MARK })
})

test("a mark becomes the SVG the plate draws, at lucide's own geometry", async () => {
  const heart = await shortcutSvg("heart")
  assert.match(heart, /^<svg /, "one standalone document")
  assert.match(heart, /stroke="#e2e8f0"/, "in the plate's light ink")
  assert.match(heart, /viewBox="0 0 24 24"/, "at lucide's own box, whatever the plate's size")
  // A name from a build that shipped an icon this one carries not still draws the canvas's own frame.
  const frame = await shortcutSvg("an-icon-this-build-lost")
  assert.equal(
    (frame.match(/<line/g) ?? []).length,
    4,
    "the frame is the four lines every unmarked canvas draws",
  )
})

test("the web cannot pin a shortcut, so its menu draws no row", () => {
  assert.equal(canPinCanvas(), false)
})
