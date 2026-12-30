/**
 * A list's place (ADR 0257): the scroll a list was left at comes back when the reader returns to the
 * entry they left it on, a list opened afresh starts at the top, and a list that never left the page
 * — a lane at a wide width — is left where the reader moved it. A DOM without layout clamps no
 * scroll, so the wait for rows to land is walked with a scroller told to hold what a list holds
 * before its rows arrive; the geometry of a real list is `pnpm e2e list-scroll`.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes, useNavigate } from "react-router"

import { useListScroll } from "@/lib/list-scroll"

import { absent, click, find, mount, settle } from "./component-kit.tsx"

/** A list of rows, and the two ways off it: what it opens, and the list opened again afresh. */
function List({ name }: { name: string }) {
  const ref = useListScroll(name)
  const navigate = useNavigate()
  return (
    <>
      <div ref={ref} data-scroller>
        <p>a row</p>
      </div>
      <button type="button" data-open onClick={() => navigate("/item")}>
        open
      </button>
      <button type="button" data-again onClick={() => navigate("/")}>
        open the list afresh
      </button>
    </>
  )
}

/** What the list opened: the one screen with a way back, and a press on the list's address. */
function Item() {
  const navigate = useNavigate()
  return (
    <>
      <button type="button" data-back onClick={() => navigate(-1)}>
        back
      </button>
      <button type="button" data-again onClick={() => navigate("/")}>
        open the list afresh
      </button>
    </>
  )
}

/** The list as the app's first entry, and what it opens above it: a phone's screen. */
const routed = (name: string) => (
  <MemoryRouter initialEntries={["/"]}>
    <Routes>
      <Route path="/" element={<List name={name} />} />
      <Route path="/item" element={<Item />} />
    </Routes>
  </MemoryRouter>
)

/** The list drawn beside the routes, as a wide screen's lane draws it: it is never unmounted. */
const laned = (name: string) => (
  <MemoryRouter initialEntries={["/"]}>
    <List name={name} />
    <Routes>
      <Route path="/" element={<p data-home />} />
      <Route path="/item" element={<Item />} />
    </Routes>
  </MemoryRouter>
)

const scroller = () => find("[data-scroller]") as HTMLElement | null

/** Scrolls the list as a reader does, so the place is recorded. */
async function scrollTo(top: number) {
  const box = scroller()
  assert.ok(box, "the list is on screen")
  await act(async () => {
    box.scrollTop = top
    box.dispatchEvent(new Event("scroll"))
  })
}

/** A gesture the reader makes on the list, which is how they take it over. */
async function wheel() {
  const box = scroller()
  assert.ok(box, "the list is on screen")
  await act(async () => {
    box.dispatchEvent(new window.WheelEvent("wheel", { bubbles: true }))
  })
}

/**
 * A page whose scrollers hold only `room` px, as a list holds nothing before its rows land: the
 * browser clamps a scroll to what the box can hold, and a DOM without layout never would.
 */
function holds(room: number) {
  const real = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")
  if (!real) throw new Error("the DOM has no scroll to hold")
  const tops = new WeakMap<Element, number>()
  const held = { room }
  Object.defineProperty(Element.prototype, "scrollTop", {
    configurable: true,
    get(this: Element) {
      return tops.get(this) ?? 0
    },
    set(this: Element, to: number) {
      tops.set(this, Math.min(to, held.room))
    },
  })
  return {
    held,
    restore: () => Object.defineProperty(Element.prototype, "scrollTop", real),
  }
}

test("a list comes back where the reader left it", async () => {
  await mount(routed("back"), async () => {
    await scrollTo(240)
    await click(find("[data-open]"))
    absent("[data-scroller]", "the list is unmounted while what it opened is on screen")
    await click(find("[data-back]"))
    assert.equal(scroller()?.scrollTop, 240, "the list it went back to is where it was left")
  })
})

test("a list opened afresh starts at the top", async () => {
  await mount(routed("fresh"), async () => {
    await scrollTo(240)
    await click(find("[data-open]"))
    // A press on the list's own address is a new entry, not the one the reader left.
    await click(find("[data-again]"))
    await settle()
    assert.equal(scroller()?.scrollTop, 0, "the list stands at its top")
  })
})

test("a list that never scrolled is left alone", async () => {
  await mount(routed("untouched"), async () => {
    await click(find("[data-open]"))
    await click(find("[data-back]"))
    // A list left at its top files a place of 0, which is the top: there is nothing to put back.
    assert.equal(scroller()?.scrollTop, 0, "a list never scrolled comes back at its top")
  })
})

test("a list that never left the page keeps the place the reader moved it to", async () => {
  await mount(laned("lane"), async () => {
    await scrollTo(300)
    await click(find("[data-open]"))
    // The lane is still there beside what it opened, and the reader scrolls it again.
    await scrollTo(600)
    await click(find("[data-back]"))
    assert.equal(
      scroller()?.scrollTop,
      600,
      "the lane keeps the place the reader scrolled it to",
    )
  })
})

test("a restore waits for the list to hold the place, and lands once it does", async () => {
  const hold = holds(0)
  try {
    await mount(routed("rows"), async () => {
      hold.held.room = 1000
      await scrollTo(240)
      // The rows are gone with the list: what comes back holds nothing yet.
      hold.held.room = 0
      await click(find("[data-open]"))
      await click(find("[data-back]"))
      await settle()
      assert.equal(scroller()?.scrollTop, 0, "the place is not there while the list holds nothing")
      hold.held.room = 1000
      await settle()
      assert.equal(scroller()?.scrollTop, 240, "and is put back once the rows have landed")
    })
  } finally {
    hold.restore()
  }
})

test("a reader's gesture ends a restore that is still waiting", async () => {
  const hold = holds(0)
  try {
    await mount(routed("gesture"), async () => {
      hold.held.room = 1000
      await scrollTo(240)
      hold.held.room = 0
      await click(find("[data-open]"))
      await click(find("[data-back]"))
      await settle()
      await wheel()
      // The rows land after the reader has taken the list over: the wait has ended, so nothing moves.
      hold.held.room = 1000
      await settle()
      assert.equal(scroller()?.scrollTop, 0, "the list stays where the reader left it")
    })
  } finally {
    hold.restore()
  }
})
