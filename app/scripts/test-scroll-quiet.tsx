/**
 * The scrollbar's quiet rule, as a state machine: a scroll leaves no mark, 800ms of quiet marks the
 * element that scrolled, the next scroll clears the mark, a page's own scroll marks the element that
 * scrolls it, and one element's timer never clears another's mark. jsdom evaluates no `color-mix`, so
 * what the mark paints is not this file's: this tier pins which element carries `data-scroll-idle`
 * and when, and the bar's colours are the browser's check (ADR 0019).
 */
import assert from "node:assert/strict"
import test from "node:test"

import { SCROLL_IDLE_MS, startScrollQuiet } from "@/lib/scroll-quiet"

const IDLE = "data-scroll-idle"

/**
 * jsdom implements no `document.scrollingElement`, which a browser answers as the root of a
 * standards page — the element a page's own scroll is marked on.
 */
const page = document.documentElement
Object.defineProperty(document, "scrollingElement", { value: page, configurable: true })

/** A box a reader scrolls: on the page, so the document's one listener catches its scroll. */
function scrollBox() {
  const element = document.createElement("div")
  document.body.append(element)
  return element
}

const scroll = (at: Element | Document) => at.dispatchEvent(new Event("scroll"))

test("a scroller is marked idle 800ms after its last scroll, and the next scroll clears it", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const stop = startScrollQuiet(document)
  const box = scrollBox()
  t.after(() => {
    stop()
    box.remove()
  })
  scroll(box)
  assert.equal(box.hasAttribute(IDLE), false, "a scroll leaves no idle mark on the element")
  t.mock.timers.tick(SCROLL_IDLE_MS)
  assert.ok(box.hasAttribute(IDLE), "800ms of quiet marks the element that scrolled")
  scroll(box)
  assert.equal(box.hasAttribute(IDLE), false, "the next scroll clears the mark")
})

test("a scroll the document itself reports marks the page's scrolling element", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const stop = startScrollQuiet(document)
  t.after(() => {
    stop()
    page.removeAttribute(IDLE)
  })
  scroll(document)
  t.mock.timers.tick(SCROLL_IDLE_MS)
  assert.ok(page.hasAttribute(IDLE), "the page's own scroll marks the element that scrolls it")
})

test("one element's timer never clears another element's mark", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const stop = startScrollQuiet(document)
  const first = scrollBox()
  const second = scrollBox()
  t.after(() => {
    stop()
    first.remove()
    second.remove()
  })
  scroll(first)
  scroll(second)
  t.mock.timers.tick(SCROLL_IDLE_MS)
  assert.ok(first.hasAttribute(IDLE), "the first element went quiet and is marked")
  assert.ok(second.hasAttribute(IDLE), "the second element went quiet and is marked")
  scroll(first)
  t.mock.timers.tick(SCROLL_IDLE_MS)
  assert.ok(first.hasAttribute(IDLE), "the first element is idle again on its own timer")
  assert.ok(second.hasAttribute(IDLE), "the second element's mark was not touched")
})

test("the dispose takes the listener away, and any quiet it was timing with it", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const stop = startScrollQuiet(document)
  const box = scrollBox()
  t.after(() => box.remove())
  scroll(box)
  stop()
  t.mock.timers.tick(SCROLL_IDLE_MS)
  assert.equal(box.hasAttribute(IDLE), false, "the quiet a disposed rule was timing marks nothing")
  scroll(box)
  t.mock.timers.tick(SCROLL_IDLE_MS)
  assert.equal(box.hasAttribute(IDLE), false, "a scroll after dispose marks nothing")
})
