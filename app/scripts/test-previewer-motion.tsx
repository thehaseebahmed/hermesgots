/**
 * Switching files in the Previewer draws the next picture at once: no view transition runs, so a
 * photo never fades through the panel behind it. A note's Read/Write tabs keep the lateral swap.
 */
import assert from "node:assert/strict"
import { useState } from "react"
import test from "node:test"

import type { PreviewFile } from "@/lib/preview-file"
import { Previewer } from "@/components/previewer"
import { click, find, installViewTransitions, mount, settle } from "./component-kit"

const PICTURE = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#335"/></svg>`,
)}`

const pictures: PreviewFile[] = [
  { key: "harbor", name: "harbor.png", type: "image/png", src: PICTURE },
  { key: "map", name: "map.png", type: "image/png", src: PICTURE },
]

const note: PreviewFile = {
  key: "plan",
  name: "launch-plan.md",
  type: "text/markdown",
  text: "# Launch plan",
}

function TwoPictures() {
  const [index, setIndex] = useState(0)
  return <Previewer files={pictures} index={index} onIndex={setIndex} onClose={() => undefined} />
}

test("stepping to the next picture draws it at once, with no tab swap", async () => {
  const vt = installViewTransitions()
  try {
    await mount(<TwoPictures />, async () => {
      await settle()
      await click(find('button[aria-label="map.png"]'))
      assert.equal(vt.started, 0, "the step starts no view transition")
      assert.equal(document.querySelector(".m-tab"), null, "no body takes the swap name")
      assert.ok(find('[role="dialog"] img[alt="map.png"]'), "the next picture is drawn")
    })
  } finally {
    vt.restore()
  }
})

test("a note's Read and Write tabs keep the lateral swap", async () => {
  const vt = installViewTransitions()
  try {
    await mount(
      <Previewer
        files={[note]}
        index={0}
        onIndex={() => undefined}
        onClose={() => undefined}
        onSave={async () => undefined}
      />,
      async () => {
        await settle()
        const write = [...document.querySelectorAll('[role="tab"]')].find(
          (tab) => tab.textContent === "Write",
        )
        if (!write) return assert.fail("the note draws its Write tab")
        await click(write)
        assert.equal(vt.started, 1, "the tab change runs the tab swap")
        assert.ok(document.querySelector(".m-tab"), "the body takes the swap name")
        await vt.endAll()
        assert.equal(document.querySelector(".m-tab"), null, "the swap name resets after the swap")
      },
    )
  } finally {
    vt.restore()
  }
})
