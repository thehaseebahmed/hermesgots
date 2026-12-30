/**
 * The widget sheet's grid: a tap on a cell of the 4×4 the widget can take sizes it to reach that
 * cell, the corner's arrow keys step through the sizes, and a size the widget isn't made for is framed dashed. The drag itself
 * is geometry, which jsdom can't measure.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"

import { WidgetResizeGrid } from "@/components/widget-resize-grid"
import type { WidgetSize } from "@/lib/widget-sizes"
import { click, find, mount, settle } from "./component-kit"

function Harness({ start, made }: { start: WidgetSize; made: WidgetSize[] }) {
  const [size, setSize] = useState(start)
  return (
    <WidgetResizeGrid size={size} made={made} onSize={setSize}>
      {(at) => <span data-face={at} />}
    </WidgetResizeGrid>
  )
}

const drawn = () => find("[data-widget-size]")?.getAttribute("data-widget-size")
const corner = () => find('button[aria-label^="Resize"]') as HTMLButtonElement
const press = async (key: string) => {
  await act(async () => {
    corner().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
  })
  await settle()
}

test("a tap on a cell sizes the widget to reach it", async () => {
  await mount(<Harness start="2x2" made={["2x2", "4x2", "4x4"]} />, async () => {
    assert.equal(drawn(), "2x2")
    await click(find('[data-cell="4x2"]'))
    assert.equal(drawn(), "4x2")
    assert.ok(find('[data-face="4x2"]'), "the face is drawn at the new size")
    await click(find('[data-cell="4x4"]'))
    assert.equal(drawn(), "4x4")
    await click(find('[data-cell="1x1"]'))
    assert.equal(drawn(), "2x2")
  })
})

test("every cell's tap lands on a size that covers it", async () => {
  const want: Record<string, string> = {
    "3x1": "4x2",
    "3x2": "4x2",
    "1x3": "4x4",
    "2x3": "4x4",
    "4x3": "4x4",
    "1x4": "4x4",
    "2x2": "2x2",
  }
  await mount(<Harness start="2x2" made={["2x2", "4x2", "4x4"]} />, async () => {
    for (const [cell, size] of Object.entries(want)) {
      await click(find(`[data-cell="${cell}"]`))
      assert.equal(drawn(), size, `tap ${cell}`)
    }
  })
})

test("the corner's arrow keys step through the sizes", async () => {
  await mount(<Harness start="2x2" made={["2x2", "4x2", "4x4"]} />, async () => {
    await press("ArrowRight")
    assert.equal(drawn(), "4x2")
    await press("ArrowDown")
    assert.equal(drawn(), "4x4")
    await press("ArrowUp")
    assert.equal(drawn(), "4x2")
    await press("ArrowLeft")
    assert.equal(drawn(), "2x2")
    assert.equal(corner().getAttribute("aria-label"), "Resize, 2×2")
  })
})

test("a size the widget isn't made for is framed dashed", async () => {
  await mount(<Harness start="2x2" made={["2x2"]} />, async () => {
    assert.equal(find(".border-dashed"), null)
    await click(find('[data-cell="4x4"]'))
    assert.ok(find(".border-dashed"), "an unmade size is framed dashed")
  })
})
