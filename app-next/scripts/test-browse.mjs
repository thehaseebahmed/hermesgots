/** Your Chrome's tabs as the app reads them, and where a finger on the picture lands in the page. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  addressOf,
  browseField,
  browseFrame,
  browseRecord,
  clampView,
  dragView,
  fillView,
  fitView,
  handOffOf,
  lookAt,
  pointIn,
  zoomView,
} from "../src/lib/browse.ts"

const PAGE = { width: 1200, height: 800 }
const TALL = { width: 300, height: 400 }

test("an answer nobody can read is a bot that doesn't use your Chrome", () => {
  for (const body of [undefined, "no", { mode: "both", status: 3, tabs: "x" }])
    assert.deepEqual(browseRecord(body), { mode: "builtin", status: "unknown", tabs: [] })
})

test("a tab says who drives it and what the bot is stuck on", () => {
  const { tabs } = browseRecord({
    mode: "browse",
    status: "ready",
    tabs: [
      {
        tab: 4,
        title: "Shop",
        url: "https://s.example/",
        lent: false,
        control: "bot",
        waiting: { message: "Sign in.", session: "c1" },
      },
      { tab: 5, control: "human", lent: true, waiting: null },
      { title: "no number" },
    ],
  })
  assert.deepEqual(tabs[0].waiting, { message: "Sign in.", session: "c1" })
  assert.deepEqual([tabs[1].held, tabs[1].lent, tabs[1].waiting], [true, true, undefined])
  assert.equal(tabs.length, 2)
})

test("an unchanged picture comes with no image, and a field says whether it hides its words", () => {
  const body = { tab: 4, id: "a", image: null, width: 1265, height: 757 }
  assert.equal(browseFrame(body).image, undefined)
  assert.match(browseFrame({ ...body, image: "AA==" }).image, /^data:image\/jpeg;base64,AA==$/)
  assert.equal(browseFrame({ tab: 4 }), undefined)
  assert.deepEqual(browseField({ field: { label: "Password", secret: true } }), {
    label: "Password",
    multiline: false,
    secret: true,
  })
  assert.equal(browseField({ field: null }), undefined)
})

test("a typed address gets https, and only the web is an address", () => {
  assert.equal(addressOf(" shop.example/a "), "https://shop.example/a")
  assert.equal(addressOf("localhost:3000"), "http://localhost:3000")
  assert.equal(addressOf("http://a.example"), "http://a.example")
  for (const typed of ["", "javascript:alert(1)", "file:///etc/passwd", "chrome://settings"])
    assert.equal(addressOf(typed), undefined, typed)
})

test("only a hand-off the host took is one", () => {
  assert.deepEqual(handOffOf('{"waiting":true,"tab":7,"message":"Sign in."}'), {
    tab: 7,
    message: "Sign in.",
  })
  for (const result of [undefined, "oops", '{"error":"no","code":"no_tab"}'])
    assert.equal(handOffOf(result), undefined)
})

test("a tap lands on the page pixel under it, whole page or close up", () => {
  const fit = fitView(TALL, PAGE)
  assert.deepEqual(fit, { scale: 0.25, x: 0, y: 100 })
  assert.deepEqual(pointIn(fit, { x: 150, y: 200 }, PAGE), { x: 600, y: 400 })
  assert.equal(pointIn(fit, { x: 150, y: 50 }, PAGE), undefined, "above the page")
  const near = { scale: 0.5, x: -150, y: 0 }
  assert.deepEqual(pointIn(near, { x: 0, y: 0 }, PAGE), { x: 300, y: 0 })
})

test("zooming keeps the point under the finger, and never goes past the page's edges", () => {
  const at = { x: 100, y: 200 }
  const from = { scale: 0.5, x: -150, y: 0 }
  const near = zoomView(from, 1, at, TALL, PAGE)
  assert.deepEqual(pointIn(near, at, PAGE), pointIn(from, at, PAGE))
  assert.equal(zoomView(from, 0.01, at, TALL, PAGE).scale, 0.25)
  assert.equal(zoomView(from, 99, at, TALL, PAGE).scale, 3)
  assert.deepEqual(clampView({ scale: 0.5, x: 90, y: -900 }, TALL, PAGE), {
    scale: 0.5,
    x: 0,
    y: 0,
  })
})

test("a page you hold fills the width, and a keyboard leaves the field you tapped in sight", () => {
  const phone = { width: 390, height: 740 }
  assert.deepEqual(fillView(phone, phone), { scale: 1, x: 0, y: 0 })
  const half = { width: 390, height: 300 }
  assert.equal(fillView(half, phone).y, 0)
  assert.equal(fillView(half, phone, { x: 200, y: 400 }).y, -250)
  assert.equal(fillView(half, phone, { x: 200, y: 730 }).y, -440, "never past the page’s end")
  assert.deepEqual(lookAt({ scale: 2, x: 0, y: 0 }, { x: 200, y: 400 }, half, phone), {
    scale: 2,
    x: -205,
    y: -650,
  })
})

test("a drag moves the picture first and scrolls the page with what is left", () => {
  const fit = fitView(TALL, PAGE)
  assert.deepEqual(dragView(fit, 0, -50, TALL, PAGE), { view: fit, scroll: 200 })
  const near = { scale: 1, x: 0, y: -100 }
  assert.deepEqual(dragView(near, -20, 30, TALL, PAGE), {
    view: { scale: 1, x: -20, y: -70 },
    scroll: -0,
  })
  assert.equal(dragView(near, 0, 150, TALL, PAGE).scroll, -50)
})
