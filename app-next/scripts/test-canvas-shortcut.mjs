/**
 * A canvas's home-screen shortcut in app-next (ADR 0233): the link it opens for its bot, the address
 * the app reads it into with the flag that says it stands alone, and the mark its icon wears.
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

test("the shortcut link opens the bot's canvas with the standalone flag", () => {
  assert.equal(
    canvasShortcutPath("gots://canvas?id=c1&bot=p1"),
    "/bot/p1/canvas/c1?standalone=1",
    "the bot's canvas page, carrying the flag that says it is its own app",
  )
  assert.equal(
    canvasShortcutPath("gots://canvas?id=c%201&bot=p%202"),
    "/bot/p%202/canvas/c%201?standalone=1",
  )
  assert.equal(
    canvasShortcutPath("gots://canvas?id=a%2Fb&bot=p1"),
    "/bot/p1/canvas/a%2Fb?standalone=1",
    "an id that is not a plain word goes in whole",
  )
  assert.equal(
    canvasShortcutPath("gots://canvas?id=c1"),
    undefined,
    "an app-next shortcut names its bot, so one without a bot is no canvas's here",
  )
})

test("the flag marks the addresses that stand as their own app", () => {
  assert.equal(standsAlone(new URLSearchParams("?standalone=1")), true, "the shortcut's own flag")
  assert.equal(standsAlone(new URLSearchParams("point=1&standalone=1")), true, "beside another")
  assert.equal(standsAlone(new URLSearchParams("point=1")), false, "no flag, the app's own address")
  assert.equal(standsAlone(new URLSearchParams("")), false, "and an address with no query")
})

test("a standing that ends keeps the canvas and drops only the flag", () => {
  assert.equal(
    standinglessAddress("/bot/p1/canvas/c1", "?standalone=1"),
    "/bot/p1/canvas/c1",
    "the canvas alone",
  )
  assert.equal(
    standinglessAddress("/bot/p1/canvas/c1", "?point=1&standalone=1"),
    "/bot/p1/canvas/c1?point=1",
    "another parameter stays, and the ones beside it keep their order",
  )
  assert.equal(
    standinglessAddress("/bot/p1/canvas/c1", "?standalone=1&point=1"),
    "/bot/p1/canvas/c1?point=1",
  )
  assert.equal(
    standinglessAddress("/bot/p1/canvas/c1", "?point=1"),
    undefined,
    "an address that does not stand alone has no standing to end",
  )
  assert.equal(standinglessAddress("/bot/p1/canvas/c1", ""), undefined)
})

test("a link that is no canvas's is left to another handler", () => {
  assert.equal(canvasShortcutPath("gots://open?kind=chat&id=c1"), undefined, "the tray's link")
  assert.equal(canvasShortcutPath("gots://canvas"), undefined, "a canvas link with no canvas")
  assert.equal(
    canvasShortcutPath("https://example.com/canvas?id=c1&bot=p1"),
    undefined,
    "no web address",
  )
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
