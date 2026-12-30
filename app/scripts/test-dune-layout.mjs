/** The Dune transcript's geometry: whole lines only, and clear of the composer's footer controls. */
import assert from "node:assert/strict"
import test from "node:test"

import { DICTATION_FOOTER_INSET, duneFit, duneLayout, duneMoundHeight } from "../src/lib/dune-layout.ts"

const SIZES = [
  { name: "small phone", s: 0.82, w: 280 },
  { name: "phone", s: 342 / 390, w: 342 },
  { name: "tablet", s: 1.1, w: 512 },
]

test("the dune box fits standalone with a gutter and cap, and fills a composer's width", () => {
  assert.deepEqual(duneFit(358, { gutter: 8 }), { s: 342 / 390, w: 342 })
  assert.deepEqual(duneFit(640, { gutter: 24 }), { s: 1.1, w: 560 })
  assert.deepEqual(duneFit(358, { gutter: 8, fill: true }), { s: 358 / 390, w: 358 })
  assert.deepEqual(duneFit(640, { gutter: 24, fill: true }), { s: 1.1, w: 640 })
})

test("the transcript viewport is a whole number of text lines, so scrolling never cuts the top line", () => {
  for (const size of SIZES) {
    for (const footer of [0, DICTATION_FOOTER_INSET]) {
      const layout = duneLayout(size.s, size.w, footer)
      assert.ok(layout.lines >= 1, `${size.name}: at least one line fits`)
      assert.ok(
        Math.abs(layout.textHeight - layout.lines * layout.lineHeight) < 0.001,
        `${size.name} (footer ${footer}): the viewport is ${layout.textHeight} px, not ${layout.lines} whole lines of ${layout.lineHeight} px`,
      )
    }
  }
})

test("with the composer footer the transcript ends above the controls, and the box keeps four lines", () => {
  for (const size of SIZES) {
    const layout = duneLayout(size.s, size.w, DICTATION_FOOTER_INSET)
    const inside = layout.h - 2 - layout.textTop - layout.textHeight
    assert.ok(
      inside >= DICTATION_FOOTER_INSET - 0.01,
      `${size.name}: the transcript keeps only ${inside.toFixed(1)} px below it, short of the footer's ${DICTATION_FOOTER_INSET} px`,
    )
    assert.ok(
      layout.h >= 2 + layout.textTop + layout.textHeight + DICTATION_FOOTER_INSET - 0.01,
      `${size.name}: the box is ${layout.h} px tall and crops the reserved footer space`,
    )
    assert.equal(layout.lines, 4, `${size.name}: four whole lines fit above the controls`)
  }
})

test("the dune's heap stands one text line shorter at every level, so its peak keeps clear of the last line", () => {
  for (const size of SIZES) {
    const { h } = duneLayout(size.s, size.w, DICTATION_FOOTER_INSET)
    for (const level of [0.2, 0.7, 1]) {
      for (const rise of [0.5, 1]) {
        const before = rise * h * (0.085 + 0.43 * level)
        const now = duneMoundHeight(size.s, h, level, rise)
        assert.ok(
          Math.abs(before - now - 20.5 * size.s * rise) < 0.001,
          `${size.name} at level ${level}: the heap is ${(before - now).toFixed(2)} px shorter, not one line`,
        )
      }
    }
    assert.equal(duneMoundHeight(size.s, h, 0, 1), 0, `${size.name}: at rest the heap is gone`)
    assert.ok(duneMoundHeight(size.s, h, 1, 1) >= 0, `${size.name}: the heap never turns negative`)
  }
})
