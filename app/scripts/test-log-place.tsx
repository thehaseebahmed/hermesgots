/**
 * The chat log leaves the reader where they are while a tool row opens or folds, a row arrives, or
 * something above them changes height, and follows the end only once they are back at it. This DOM
 * has no layout, so the test stacks the rows itself and reports each change as the browser would.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act, useState } from "react"

import type { ChatDriver, ChatSnapshot } from "@/chat-next/driver"
import type { Turn } from "@/chat-next/fold"
import { readOnlySnapshot } from "@/chat-next/read-only"
import { BOTS } from "@/components/bots"
import { LiveChatLog } from "@/components/chat-log"
import { click, find, mount } from "./component-kit"
import { watchBoxes, type Watched } from "./test-observer"

const VIEW = 600
const ROW = 100
/** Longer than the log takes a change in height to be the reader's own tap. */
const AFTER_TAP = 450
const noop = () => undefined

let watching: Watched | undefined
let restore: (() => void) | undefined
afterEach(() => {
  restore?.()
  restore = undefined
  watching?.restore()
  watching = undefined
})

/** `turns` turns, a question and an answer each, the last of them made with a stretch of work. */
function chat(turns: number) {
  const at = Date.now() - 100_000
  let list = Array.from({ length: turns }, (_, n) => ({
    user: `Question ${n}`,
    at: at + n,
    done: true,
    parts: [
      ...(n === turns - 1
        ? [
            {
              kind: "tools",
              calls: [
                {
                  id: "c1",
                  name: "terminal",
                  arguments: JSON.stringify({ command: "echo hi" }),
                  startedAt: 1000,
                  endedAt: 2000,
                  result: JSON.stringify({ output: "hi", exit_code: 0 }),
                },
              ],
            },
          ]
        : []),
      { kind: "text", text: `Answer ${n}` },
    ],
  })) as unknown as Turn[]
  const make = (): ChatSnapshot => ({ ...readOnlySnapshot([]), read: true, turns: list })
  let snap = make()
  const listeners = new Set<() => void>()
  return {
    subscribe: (one: () => void) => {
      listeners.add(one)
      return () => listeners.delete(one)
    },
    get: () => snap,
    /** The bot answers once more, with nothing asked. */
    arrive() {
      list = [
        ...list,
        { ...list[0], user: "", at: Date.now(), parts: [{ kind: "text", text: "News" }] } as Turn,
      ]
      snap = make()
      for (const one of [...listeners]) one()
    },
  }
}

/**
 * Stacks the drawn rows at `ROW` px each, plus whatever `extra` adds to one, in a `VIEW` px scroller
 * that clamps as a browser's does. `changed` reports a new height, then the scroll a clamp fires.
 */
function layout() {
  const extra = new Map<string, number>()
  const watchers = new Set<() => void>()
  const real = {
    rect: Element.prototype.getBoundingClientRect,
    observer: globalThis.ResizeObserver,
  }
  const main = () => document.querySelector("main") as HTMLElement
  const rows = () => [...document.querySelectorAll<HTMLElement>("[data-row]")]
  const tallOf = (row: HTMLElement) => ROW + (extra.get(row.dataset.row!) ?? 0)
  const tall = () => rows().reduce((sum, row) => sum + tallOf(row), 0)
  let top = 0
  const clamp = (to: number) => Math.max(0, Math.min(to, tall() - VIEW))
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (this.tagName === "MAIN") return new DOMRect(0, 0, 390, VIEW)
    if (this.getAttribute("role") === "log") return new DOMRect(0, -top, 390, tall())
    const at = rows().findIndex((row) => row.firstElementChild === this)
    if (at < 0) return new DOMRect()
    const above = rows()
      .slice(0, at)
      .reduce((sum, row) => sum + tallOf(row), 0)
    return new DOMRect(0, above - top, 390, tallOf(rows()[at]))
  }
  globalThis.ResizeObserver = class {
    constructor(private readonly report: () => void) {}
    observe() {
      watchers.add(this.report)
    }
    unobserve() {}
    disconnect() {
      watchers.delete(this.report)
    }
  } as unknown as typeof ResizeObserver
  restore = () => {
    Element.prototype.getBoundingClientRect = real.rect
    globalThis.ResizeObserver = real.observer
  }
  const scrolled = () => main().dispatchEvent(new Event("scroll"))
  return {
    /** Gives the page's scroller its sizes, once it is mounted. */
    start() {
      Object.defineProperties(main(), {
        scrollTop: { configurable: true, get: () => top, set: (to: number) => (top = clamp(to)) },
        scrollHeight: { configurable: true, get: tall },
        clientHeight: { configurable: true, get: () => VIEW },
      })
      top = clamp(Infinity)
      return act(async () => void scrolled())
    },
    /** The reader scrolls by `px`. */
    scroll: (px: number) =>
      act(async () => {
        top = clamp(top + px)
        scrolled()
      }),
    /** The row `id` stands `px` taller than the rest from now on, the reader scrolling by `by` in the
     * same frame: a browser tells of the scroll first. */
    grow: (id: string, px: number, by = 0) =>
      act(async () => {
        extra.set(id, px)
        if (by) {
          top = clamp(top + by)
          scrolled()
        }
        const was = top
        top = clamp(top)
        for (const report of [...watchers]) report()
        if (top !== was) scrolled()
      }),
    /** Several rows change height in one frame. */
    growAll: (sizes: Record<string, number>) =>
      act(async () => {
        for (const [id, px] of Object.entries(sizes)) extra.set(id, px)
        for (const report of [...watchers]) report()
      }),
    /** Where the row `id` stands on screen. */
    at: (id: string) =>
      rows()
        .find((row) => row.dataset.row === id)!
        .firstElementChild!.getBoundingClientRect().top,
    top: () => top,
    fromEnd: () => tall() - VIEW - top,
  }
}

async function mountLog(driver: ReturnType<typeof chat>, body: () => Promise<void>) {
  await mount(
    <main>
      <LiveChatLog
        bot={BOTS[0]}
        driver={driver as unknown as ChatDriver}
        onOlder={noop}
        onEarlier={noop}
        onRetry={noop}
        onResend={noop}
        onRemove={noop}
        onSteerQueued={noop}
        onRemoveQueued={noop}
      />
    </main>,
    body,
  )
}

const HEAD = "[data-row] button[aria-expanded]:has(+ .work-fold)"
const rowOf = (selector: string) =>
  find(selector)!.closest<HTMLElement>("[data-row]")!.dataset.row!
const newest = () =>
  [...document.querySelectorAll<HTMLElement>("[data-row]")].at(-1)!.dataset.row!
const ids = () =>
  [...document.querySelectorAll<HTMLElement>("[data-row]")].map((row) => row.dataset.row!)
/** Waits until a change in height is no longer put down to the last tap. */
const folded = () =>
  act(async () => void (await new Promise((done) => setTimeout(done, AFTER_TAP))))

test("opening a tool row at the end keeps the row in place", async () => {
  const page = layout()
  await mountLog(chat(5), async () => {
    await page.start()
    const work = rowOf(HEAD)
    const was = page.at(work)
    await click(find(HEAD))
    for (const px of [200, 400, 600]) await page.grow(work, px)
    assert.equal(page.at(work), was, "the row's title stays where it was tapped")
    await folded()
    await page.grow(newest(), 50)
    assert.equal(page.at(work), was, "and new words leave it there")
  })
})

test("closing a tool row back to the end follows the end again", async () => {
  const page = layout()
  await mountLog(chat(5), async () => {
    await page.start()
    const work = rowOf(HEAD)
    await click(find(HEAD))
    await page.grow(work, 600)
    assert.equal(page.fromEnd(), 600, "the open row lets go of the end")
    await folded()
    await click(find(HEAD))
    for (const px of [300, 0]) await page.grow(work, px)
    await folded()
    await page.grow(newest(), 200)
    assert.equal(page.fromEnd(), 0, "new words are followed")
  })
})

test("opening a tool row that still leaves the end on screen keeps following it", async () => {
  const page = layout()
  await mountLog(chat(1), async () => {
    await page.start()
    const work = rowOf(HEAD)
    await click(find(HEAD))
    await page.grow(work, 50)
    await folded()
    await page.grow(newest(), 900)
    assert.equal(page.fromEnd(), 0, "new words are followed")
  })
})

test("a fold that shortens the chat does not start following", async () => {
  const page = layout()
  await mountLog(chat(5), async () => {
    await page.start()
    const work = rowOf(HEAD)
    await page.grow(work, 400)
    await page.scroll(-150)
    await page.grow(work, 0)
    assert.equal(page.fromEnd(), 0, "the shorter chat leaves the reader at its end")
    const was = page.top()
    await page.grow(newest(), 300)
    assert.equal(page.top(), was, "new words arrive below the reader")
    await page.scroll(300)
    await page.grow(newest(), 500)
    assert.equal(page.fromEnd(), 0, "scrolling back to the end follows it again")
  })
})

test("something above the reader changing height leaves their row in place", async () => {
  const page = layout()
  await mountLog(chat(12), async () => {
    await page.start()
    await page.scroll(-700)
    const all = ids()
    const reading = all.find((id) => page.at(id) >= 0)!
    const was = page.at(reading)
    await page.grow(all[1], 240)
    assert.equal(page.at(reading), was, "a picture landing above does not push it down")
    await page.grow(all[1], 80)
    assert.equal(page.at(reading), was, "nor does one shrinking pull it up")
  })
})

test("a row above changing height in the middle of a scroll moves the reader by the scroll alone", async () => {
  const page = layout()
  await mountLog(chat(12), async () => {
    await page.start()
    await page.scroll(-700)
    const all = ids()
    const reading = all.find((id) => page.at(id) >= 0)!
    const was = page.at(reading)
    await page.grow(all[1], 240, -10)
    assert.equal(page.at(reading), was + 10)
  })
})

test("a tap inside an open tool row keeps the row in place", async () => {
  const page = layout()
  await mountLog(chat(5), async () => {
    await page.start()
    const work = rowOf(HEAD)
    await click(find(HEAD))
    await folded()
    await page.scroll(10_000)
    const was = page.at(work)
    await click(find(".work-fold button"))
    await page.grow(work, 300)
    assert.equal(page.at(work), was)
  })
})

test("words arriving while a tool row opens are followed if the row left the end on screen", async () => {
  const page = layout()
  await mountLog(chat(1), async () => {
    await page.start()
    const work = rowOf(HEAD)
    await click(find(HEAD))
    await page.growAll({ [work]: 50, [newest()]: 900 })
    assert.equal(page.fromEnd(), 0)
  })
})

test("a row above shrinking near the end moves the reader by its height once", async () => {
  const page = layout()
  await mountLog(chat(12), async () => {
    await page.start()
    const above = ids()[1]
    await page.grow(above, 400)
    await page.scroll(-100)
    const reading = ids().find((id) => page.at(id) >= 0)!
    const was = page.at(reading)
    await page.grow(above, 250)
    assert.equal(page.at(reading), was)
  })
})

test("another chat opening in its place is not scrolled by the last chat's rows", async () => {
  const page = layout()
  const first = chat(12)
  const next = chat(12)
  function Page() {
    const [driver, setDriver] = useState(first)
    return (
      <main>
        <button onClick={() => setDriver(next)} />
        <LiveChatLog
          bot={BOTS[0]}
          driver={driver as unknown as ChatDriver}
          onOlder={noop}
          onEarlier={noop}
          onRetry={noop}
          onResend={noop}
          onRemove={noop}
          onSteerQueued={noop}
          onRemoveQueued={noop}
        />
      </main>
    )
  }
  await mount(<Page />, async () => {
    await page.start()
    await page.scroll(-700)
    const was = page.top()
    await click(find("main > button"))
    await page.grow(ids()[1], 240)
    assert.equal(page.top(), was)
  })
})

test("a new row leaves the rows on screen mounted", async () => {
  watching = watchBoxes()
  const driver = chat(60)
  await mountLog(driver, async () => {
    await watching!.see((at) => at === 1)
    const before = [...document.querySelectorAll<HTMLElement>("[data-row]")]
    assert.ok(before.length > 12, "the reader's run and the newest one are drawn")
    await act(async () => driver.arrive())
    assert.match(find('[role="log"]')!.textContent!, /News/, "the new row is drawn")
    const gone = before.filter((row) => !row.isConnected).map((row) => row.dataset.row)
    assert.deepEqual(gone, [], "no row on screen is drawn afresh")
  })
})
