/**
 * A pop-up's heading, in the sheet form every phone gets: the header gives the heading room above it
 * rather than letting its box begin at the drag handle's bottom edge. Read as the class the shared
 * header carries, since a DOM without layout cannot measure the 16px — the browser pass in `e2e
 * canvas` measures the gap itself.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { useRef } from "react"

import { Popup, PopupContent, PopupHeader, PopupTitle, type PopupSize } from "@/components/popup"

import { atWidth, find, mount, wordsOf } from "./component-kit.tsx"

/** A pop-up as a screen draws one: a heading and one row, in whichever form the width picks. */
const Sheet = () => (
  <Popup open>
    <PopupContent>
      <PopupHeader>
        <PopupTitle>Options</PopupTitle>
      </PopupHeader>
      <div className="px-4 pb-4">A row</div>
    </PopupContent>
  </Popup>
)

/**
 * A pick made from a button, which a laptop draws as a menu beside it. `size` is what the caller
 * asked for, or nothing at all.
 */
const Anchored = ({ size }: { size?: PopupSize }) => {
  const anchor = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button type="button" ref={anchor}>
        Pick
      </button>
      <Popup open anchor={anchor}>
        <PopupContent size={size}>
          <PopupHeader>
            <PopupTitle>Options</PopupTitle>
          </PopupHeader>
          <div className="px-4 pb-4">A row</div>
        </PopupContent>
      </Popup>
    </>
  )
}

/** The open pop-up, its header and its heading. */
const popup = () => find("[data-popup-form]")
const header = () => find('[data-popup-form] [data-slot="sheet-header"]')
const heading = () => find('[data-popup-form] [data-slot="sheet-title"]')

test(
  "a sheet's header keeps 16px of room above its heading",
  atWidth(390, async () => {
    await mount(<Sheet />, async () => {
      assert.equal(
        popup()?.getAttribute("data-popup-form"),
        "sheet",
        "a phone draws the sheet form",
      )
      assert.equal(wordsOf(heading()), "Options", "the sheet's heading is drawn")

      const classes = header()?.classList ?? []
      assert.ok(
        classes.contains("pt-4"),
        "the sheet's header pads its top by the house's step (16px)",
      )
      assert.ok(
        !classes.contains("pt-0"),
        "and never takes the top padding away, which leaves the heading against the handle",
      )
    })
  }),
)

test(
  "a menu takes the narrow step beside its button, and a sheet keeps its 640px",
  atWidth(1024, async () => {
    await mount(<Anchored />, async () => {
      const classes = popup()?.classList ?? []
      assert.equal(
        popup()?.getAttribute("data-popup-form"),
        "menu",
        "a laptop draws a pick made from a button as a menu",
      )
      assert.ok(
        classes.contains("w-80"),
        "and it is the narrow step, 320px, when asked for nothing",
      )
      assert.ok(!classes.contains("w-96"), "rather than the 384px it used to take")
    })
  }),
)

test(
  "a caller's size still wins, in the menu and in the sheet",
  atWidth(1024, async () => {
    await mount(<Anchored size="xl" />, async () => {
      assert.ok(
        popup()?.classList.contains("w-[28rem]"),
        "a caller that asks for xl gets 448px, and the form's default does not override it",
      )
    })
  }),
)

test(
  "a sheet asked for nothing is the 640px a tablet may reach, not the narrower md",
  atWidth(768, async () => {
    await mount(<Sheet />, async () => {
      const classes = popup()?.classList ?? []
      assert.equal(
        popup()?.getAttribute("data-popup-form"),
        "sheet",
        "a tablet still gets the sheet",
      )
      assert.ok(classes.contains("max-w-[640px]"), "the sheet's own cap stands")
      assert.ok(!classes.contains("sm:max-w-md"), "and md is not the width a sheet defaults to")
    })
  }),
)
