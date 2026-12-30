/**
 * A hub's frame clips overflow. Android Chrome and WebView promote a full-height scroll box that no
 * ancestor clips to the page's root scroller; Blink's keyboard scroll-into-view then scrolls that
 * page to its bottom while the reader types in the composer that floats over it. A clipped frame
 * keeps the page out of the promotion.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { BOTS } from "@/components/bots"
import { Hub } from "@/components/hub"
import { DeviceProvider } from "@/components/responsive"
import { find, mount } from "./component-kit"

const CLIP = /\boverflow-(?:hidden|clip)\b/

/** The nearest clipping ancestor, up to the mounted frame. */
function clippingAncestor(node: Element | null): Element | null {
  for (let el = node; el && el !== document.body; el = el.parentElement) {
    if (CLIP.test(String(el.className))) return el
  }
  return null
}

for (const device of ["phone", "tablet", "desktop"] as const) {
  test(`a ${device} hub's frame clips its page's overflow`, async () => {
    await mount(
      <DeviceProvider device={device}>
        <Hub bot={BOTS[0]} onGo={() => undefined}>
          <p>page</p>
        </Hub>
      </DeviceProvider>,
      async () => {
        const main = find("main")
        assert.ok(main, "the hub draws its page")
        assert.ok(
          clippingAncestor(main),
          "the frame clips the page's overflow so it is never the page's root scroller",
        )
      },
    )
  })
}
