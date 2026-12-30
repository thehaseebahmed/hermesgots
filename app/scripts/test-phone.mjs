/** A bot's phone as the app reads it, and where a finger on its picture lands. */
import assert from "node:assert/strict"
import test from "node:test"

import { phoneFrame, phoneRecord, pointOnPicture, withSizes } from "../src/lib/phone.ts"

test("an answer nobody can read is a phone not checked yet", () => {
  for (const body of [undefined, "no", { status: "lost", control: 3 }])
    assert.deepEqual(phoneRecord(body), { status: "unknown", held: false })
})

test("a pairing shows its code and the phone's own page", () => {
  const record = phoneRecord({
    status: "pairing",
    pairing: { user_code: "ABCD", verify_url: "https://pod.tail.ts.net/oauth/device?c=1" },
  })
  assert.deepEqual(record.pairing, {
    code: "ABCD",
    url: "https://pod.tail.ts.net/oauth/device?c=1",
  })
})

test("a paired phone says who drives it and what the bot is stuck on", () => {
  const record = phoneRecord({
    status: "ready",
    model: "Pixel 4",
    locked: false,
    control: "human",
    waiting: { message: "Unlock the phone.", session: "c1" },
  })
  assert.equal(record.held, true)
  assert.deepEqual(record.waiting, { message: "Unlock the phone.", session: "c1" })
})

test("a frame carries the picture's and the screen's sizes", () => {
  const frame = phoneFrame({
    id: "f1",
    image: "abc",
    width: 360,
    height: 780,
    screen_width: 1080,
    screen_height: 2340,
    control: "bot",
    blocked: null,
  })
  assert.equal(frame.image, "data:image/jpeg;base64,abc")
  assert.deepEqual(
    [frame.width, frame.screenWidth, frame.held, frame.blocked],
    [360, 1080, false, undefined],
  )
  assert.equal(phoneFrame({ image: "abc" }), undefined)
  const tap = withSizes({ type: "tap", x: 10, y: 20 }, frame)
  assert.deepEqual(tap, {
    type: "tap",
    x: 10,
    y: 20,
    width: 360,
    height: 780,
    screen_width: 1080,
    screen_height: 2340,
  })
  assert.deepEqual(withSizes({ type: "nav", action: "home" }, frame), {
    type: "nav",
    action: "home",
  })
})

test("a finger lands in the picture drawn to fit, and off it lands nowhere", () => {
  // A 360×780 picture in a 720×780 box stands in its middle, 180px from each side.
  const box = { width: 720, height: 780 }
  const picture = { width: 360, height: 780 }
  assert.deepEqual(pointOnPicture({ x: 360, y: 390 }, box, picture), { x: 180, y: 390 })
  assert.deepEqual(pointOnPicture({ x: 180, y: 0 }, box, picture), { x: 0, y: 0 })
  assert.equal(pointOnPicture({ x: 100, y: 100 }, box, picture), undefined)
  // Half the size: every pixel of the box is two of the picture.
  assert.deepEqual(pointOnPicture({ x: 90, y: 195 }, { width: 180, height: 390 }, picture), {
    x: 180,
    y: 390,
  })
})

test("a panned phone keeps the touch in the middle of its frame, never past an end", async () => {
  const { panOf } = await import("../src/lib/phone.ts")
  const screen = { width: 360, height: 780 }
  const box = 10 / 16
  assert.equal(panOf(0, screen, box), 0)
  assert.equal(panOf(1, screen, box), (780 / 360 - box) / (780 / 360))
  const middle = panOf(0.5, screen, box)
  assert.ok(Math.abs(middle * (780 / 360) + box / 2 - 0.5 * (780 / 360)) < 1e-9)
  assert.equal(panOf(0.5, { width: 1280, height: 800 }, box), 0)
})
