/**
 * Two sends close together share one log. Each lift glides the log through its scroller's jumps, so
 * the later one takes over: were both to answer a jump, the older rows would move twice as far.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { liftRow } from "@/lib/send-lift"

test("a second send during a lift glides the log once for each jump", () => {
  const realObserver = globalThis.ResizeObserver
  const watching = new Set<() => void>()
  globalThis.ResizeObserver = class {
    report: () => void
    constructor(report: () => void) {
      this.report = report
    }
    observe() {
      watching.add(this.report)
    }
    unobserve() {}
    disconnect() {
      watching.delete(this.report)
    }
  } as unknown as typeof ResizeObserver
  const scroller = document.createElement("main")
  scroller.innerHTML = "<div><p>First</p><p>Second</p></div>"
  document.body.append(scroller)
  const log = scroller.firstElementChild as HTMLElement
  let glides = 0
  const still = log.animate.bind(log)
  log.animate = (...args) => {
    glides += 1
    return still(...args)
  }
  try {
    for (const row of log.children)
      liftRow({ log, row, from: new DOMRect(0, 600, 358, 90), toEnd: () => undefined })
    glides = 0
    scroller.scrollTop = 96
    for (const report of [...watching]) report()
    assert.equal(glides, 1)
  } finally {
    globalThis.ResizeObserver = realObserver
    scroller.remove()
  }
})
