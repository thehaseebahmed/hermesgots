/**
 * The frame a repository list scrolls in, mounted on its own: the box wears the radius and the
 * hairline, the `ul` inside it is the scroller, and the box clips what it holds so the engine's own
 * bar is cut by the corner instead of painted across it. Both repository lists draw this one frame,
 * which is why the claim lives here rather than twice in the sheets' files.
 *
 * Structure only. A DOM without layout measures nothing, so the corner itself — the bar running
 * inside the arc at 390 and 1024, at rest and scrolled — is `pnpm e2e screens`' shot.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { ScrollFrame } from "@/components/scroll-frame"

import { carries, find, mount } from "./component-kit.tsx"

const frame = () => find('[data-slot="scroll-frame"]')
const scroller = () => find('[data-slot="scroll-frame-list"]')
/** An element's classes as tokens, so a variant's substring is never read as the token itself. */
const classes = (element: Element | null) =>
  (element?.getAttribute("class") ?? "").split(/\s+/).filter(Boolean)
const radius = (element: Element | null) => classes(element).filter((one) => one.startsWith("rounded"))

const rows = (
  <>
    <li>mock-user/maze</li>
    <li>mock-user/engine</li>
  </>
)

test("the frame holds one list: the scroller is its child, and the rows stand inside it", async () => {
  await mount(
    <ScrollFrame className="max-h-64">{rows}</ScrollFrame>,
    async () => {
      const box = frame()
      assert.ok(box, "the frame is on screen")
      assert.equal(box.children.length, 1, "the frame holds one child, the scroller")
      assert.equal(
        box.firstElementChild?.getAttribute("data-slot"),
        "scroll-frame-list",
        "the frame's child is the scroller",
      )
      assert.equal(
        scroller()?.parentElement?.getAttribute("data-slot"),
        "scroll-frame",
        "the scroller's parent is the frame — the two are not one element",
      )
      assert.deepEqual(
        [...(scroller()?.children ?? [])].map((row) => row.tagName),
        ["LI", "LI"],
        "the rows are the scroller's own children",
      )
    },
  )
})

test("the frame wears the radius and clips, and the scroller inside wears neither", async () => {
  await mount(
    <ScrollFrame className="max-h-64">{rows}</ScrollFrame>,
    async () => {
      assert.deepEqual(
        radius(frame()),
        ["rounded-2xl"],
        "the frame carries the radius, so the corner the bar reaches is the frame's own arc",
      )
      assert.ok(
        carries(frame(), "overflow-hidden"),
        "the frame clips what it holds, so the engine's bar is cut by the arc instead of painted across it",
      )
      assert.ok(
        carries(scroller(), "overflow-y-auto"),
        "the inner list is the scroller, so the scrolling is the list's and not the frame's",
      )
      assert.ok(
        carries(scroller(), "flex-1"),
        "and it is the frame's flex part, so a box given a room to fill is filled by its rows rather than leaving dead space under them",
      )
      assert.deepEqual(
        radius(scroller()),
        [],
        "the scroller carries no radius of its own: a second arc inside the frame's would be a second corner",
      )
    },
  )
})

test("a caller's rounder box is the frame's radius, and still not the scroller's", async () => {
  await mount(
    <ScrollFrame className="max-h-60 rounded-3xl">{rows}</ScrollFrame>,
    async () => {
      assert.deepEqual(
        radius(frame()),
        ["rounded-3xl"],
        "the Edit sheet's rounder step lands on the frame, which is the box that clips",
      )
      assert.deepEqual(
        radius(scroller()),
        [],
        "the caller's radius never reaches the scroller, whatever the frame is given",
      )
    },
  )
})
