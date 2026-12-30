/**
 * A long list draws only the rows near the screen, and stands as tall as it would whole. This DOM
 * has no layout, so the test says what is near, as the browser's observer would.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import { mount } from "./component-kit"

const watched = new Map<Element, (near: boolean) => void>()
Object.assign(globalThis, {
  IntersectionObserver: class {
    own?: Element
    tell: (seen: { isIntersecting: boolean }[]) => void
    constructor(tell: (seen: { isIntersecting: boolean }[]) => void) {
      this.tell = tell
    }
    observe(own: Element) {
      this.own = own
      watched.set(own, (near) => this.tell([{ isIntersecting: near }]))
    }
    disconnect() {
      if (this.own) watched.delete(this.own)
    }
  },
})
const { NearRows } = await import("@/components/near-rows")

const HEIGHT = 64
const GAP = 4
const list = (count: number) => (
  <NearRows
    rows={Array.from({ length: count }, (_, at) => at)}
    row={(at) => (
      <button key={at} data-row={at}>
        {at}
      </button>
    )}
    height={() => HEIGHT}
    gap={GAP}
    className="flex flex-col gap-1"
  />
)
const drawn = () => document.querySelectorAll("[data-row]").length
const away = () => [...document.querySelectorAll<HTMLElement>("[data-rows-away]")]
/** Every part of the list as the browser reports it: near the screen, or not. */
const see = (near: (at: number) => boolean) =>
  act(async () => [...watched.values()].forEach((tell, at) => tell(near(at))))

test("a list of thousands draws the rows near the screen and keeps its height", async () => {
  await mount(list(2000), async () => {
    await see((at) => at === 0)
    const first = drawn()
    assert.ok(first > 0 && first < 100, `${first} of 2000 rows are drawn`)
    const rowsAway = 2000 - first
    const tall = away().reduce((sum, one) => sum + parseFloat(one.style.height), 0)
    assert.equal(
      tall,
      rowsAway * HEIGHT + (rowsAway - away().length) * GAP,
      "what is not drawn stands as tall as its rows and the gaps between them",
    )
    await see((at) => at === 3)
    assert.equal(document.querySelector('[data-row="0"]'), null, "rows left behind are let go")
    assert.ok(drawn() > 0, "and the ones scrolled to are drawn")
  })
})

test("a row the keyboard is on stays, however far the list is scrolled", async () => {
  await mount(list(200), async () => {
    await see((at) => at === 0)
    document.querySelector<HTMLElement>('[data-row="1"]')!.focus()
    await see(() => false)
    assert.equal(document.activeElement?.getAttribute("data-row"), "1")
  })
})
