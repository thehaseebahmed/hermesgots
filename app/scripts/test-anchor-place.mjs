/**
 * Where an anchored panel lands beside its button: above a bottom composer, under a header's
 * button, flipped to the side with room, and kept inside the window.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { placeAnchored } from "../src/lib/anchor-place.ts"

globalThis.window = { innerWidth: 1280, innerHeight: 800 }

const panel = { scrollHeight: 240, offsetWidth: 320 }
const composerButton = { top: 700, bottom: 744, left: 20, right: 64 }

test("a bottom composer's menu opens above its button, left edges lined up", () => {
  const at = placeAnchored(composerButton, panel, { side: "above", align: "start" })
  assert.equal(at.up, true)
  assert.equal(at.top, 700 - 6 - 240, "standing 6px above the button")
  assert.equal(at.left, 20, "left edges lined up")
  assert.equal(at.maxHeight, 700 - 6 - 8, "with the room above its button")
})

test("a header menu opens under its button, right edges lined up", () => {
  const at = placeAnchored(
    { top: 20, bottom: 64, left: 1200, right: 1250 },
    { scrollHeight: 200, offsetWidth: 240 },
    { side: "below", align: "end" },
  )
  assert.equal(at.up, false)
  assert.equal(at.top, 70, "standing 6px under the button")
  assert.equal(at.right, 30, "right edges lined up")
  assert.equal(at.maxHeight, 800 - 64 - 6 - 8)
})

test("the panel flips to the side with room and stays inside the window", () => {
  const at = placeAnchored(
    { top: 700, bottom: 744, left: 1240, right: 1270 },
    { scrollHeight: 160, offsetWidth: 320 },
    { side: "below", align: "start" },
  )
  assert.equal(at.up, true, "no room below, so it opens above")
  assert.equal(at.top, 700 - 6 - 160)
  assert.equal(at.left, 1280 - 320 - 8, "clamped inside the right edge")
})
