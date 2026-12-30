/**
 * The app's unread marker in both of its states: glowing, the state a row with news wears, and flat,
 * the same mark with its halo turned off. The marker is the app's own component so every surface
 * that reports news can wear one (`unread-dot.tsx`), and the story shows the pair on the sidebar's
 * surface where it was first used.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { UnreadDot } from "@/components/unread-dot"

import { mount, withReducedMotion } from "./component-kit.tsx"

const dot = () => document.querySelector("[data-unread]")
const GLOW = "shadow-[0_0_6px_1px_var(--info)]"
const FLAT_UNDER_PREFERENCE = "motion-reduce:shadow-none"

test("the marker is a small dot that glows unless it is asked not to", async () => {
  await mount(<UnreadDot />, async () => {
    assert.ok(dot(), "the marker is drawn")
    assert.ok(dot()?.classList.contains("size-2"), "a small dot")
    assert.ok(dot()?.classList.contains("bg-info"), "in the info blue an unread row wears")
    assert.ok(dot()?.classList.contains(GLOW), "with its soft glow")
    assert.equal(dot()?.getAttribute("aria-hidden"), "true", "the dot itself carries no words")
  })

  await mount(<UnreadDot glow={false} />, async () => {
    assert.ok(dot(), "the flat marker is drawn")
    assert.ok(!dot()?.classList.contains(GLOW), "and carries no glow")
  })
})

test("a reader who asked for reduced motion gets the flat variant", async () => {
  // The preference cannot be computed in a DOM without a stylesheet, so the test reads the class
  // that holds the promise: the glowing dot carries the reduced-motion shadow reset, which is what
  // turns it flat. The flat variant itself draws without either class.
  await withReducedMotion(async () =>
    mount(<UnreadDot />, async () => {
      assert.ok(dot(), "the marker is still drawn")
      assert.ok(dot()?.classList.contains(GLOW), "it is the glowing dot by default")
      assert.ok(
        dot()?.classList.contains(FLAT_UNDER_PREFERENCE),
        "and the preference drops the halo to the flat state",
      )
    }),
  )
})
