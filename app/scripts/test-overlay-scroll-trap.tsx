/**
 * An open overlay traps scroll: its full-screen layer and its scrim are scroll containers that do
 * not scroll and contain overscroll, and every scroll box inside the overlay contains overscroll
 * too. Browser touch scrolling otherwise reaches the page behind the overlay.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useRef, useState, type ReactNode } from "react"

import { BOTS } from "@/components/bots"
import { MenuScreen } from "@/components/menu-screen"
import { PageSheet } from "@/components/page-frame"
import { Previewer } from "@/components/previewer"
import { DeviceProvider, type Device } from "@/components/responsive"
import { Roster } from "@/components/roster"
import { AskOnce, PlusSheet } from "@/components/sheets"
import type { PreviewFile } from "@/lib/preview-file"
import { find, mount } from "./component-kit"

const dialog = (label: string) =>
  find(`[role="dialog"][aria-label="${label}"], [role="alertdialog"][aria-label="${label}"]`)

const SCROLL_BOX = /\boverflow-(?:x-|y-)?(?:auto|scroll)\b/

/** The element itself and every descendant Tailwind makes scrollable on either axis. */
function scrollBoxes(root: Element): Element[] {
  return [root, ...root.querySelectorAll("*")].filter((node) =>
    SCROLL_BOX.test(String(node.className)),
  )
}

/**
 * The overlay's full-screen layer and every scrim trap scroll, and so does each scroll box inside it.
 * The layer never scrolls itself: a control focused in a sheet still rising from below its edge, or
 * any other scroll, leaves it at its top, or the sheet jumps past its place and sinks back.
 */
async function assertTrapped(overlay: Element | null, label: string): Promise<void> {
  if (!overlay) return assert.fail(`${label} is open`)
  const layer = overlay.parentElement
  if (!layer) return assert.fail(`${label} stands on a layer`)
  assert.ok(
    layer.classList.contains("overflow-hidden"),
    `${label}: the full-screen layer is a scroll container that does not scroll`,
  )
  assert.ok(
    layer.classList.contains("overscroll-contain"),
    `${label}: the full-screen layer contains its overscroll`,
  )
  for (const scrim of document.querySelectorAll(".m-scrim")) {
    assert.ok(
      scrim.classList.contains("overflow-hidden"),
      `${label}: the scrim is a scroll container that does not scroll`,
    )
    assert.ok(
      scrim.classList.contains("overscroll-contain"),
      `${label}: the scrim contains its overscroll`,
    )
  }
  for (const box of scrollBoxes(overlay))
    assert.ok(
      box.classList.contains("overscroll-contain"),
      `${label}: every scroll box inside it contains its overscroll`,
    )
  const control = overlay.querySelector<HTMLElement>("button, input, [tabindex]") ?? overlay
  await act(async () => {
    control.blur()
    layer.scrollTop = 240
    control.focus()
    await Promise.resolve()
  })
  assert.equal(layer.scrollTop, 0, `${label}: a focus inside it leaves the layer at its top`)
  await act(async () => {
    layer.scrollTop = 240
    layer.dispatchEvent(new Event("scroll"))
  })
  assert.equal(layer.scrollTop, 0, `${label}: a scroll leaves the layer at its top`)
}

const at = (device: Device, screen: ReactNode) => (
  <DeviceProvider device={device}>{screen}</DeviceProvider>
)

function PlusBoard() {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open] = useState(true)
  return (
    <>
      <button ref={anchor} type="button" aria-label="Add a photo, file or skill">
        +
      </button>
      {open && (
        <PlusSheet
          botName="Hermes"
          anchor={anchor}
          onClose={() => undefined}
          onKey={() => undefined}
        />
      )}
    </>
  )
}

const note: PreviewFile = {
  key: "plan",
  name: "launch-plan.md",
  type: "text/markdown",
  text: "# Launch plan",
}

test("a phone bottom sheet traps scroll at its layer, its scrim and its scroll box", async () => {
  await mount(at("phone", <PlusBoard />), async () => {
    await assertTrapped(dialog("Add to your message"), "the + sheet")
  })
})

test("a phone page sheet traps scroll at its layer, its scrim and its scroll box", async () => {
  await mount(
    at(
      "phone",
      <PageSheet title="Session settings" onClose={() => undefined}>
        <p>Body</p>
      </PageSheet>,
    ),
    async () => {
      const sheet = dialog("Session settings")
      await assertTrapped(sheet, "the page sheet")
      assert.ok(sheet && scrollBoxes(sheet).length > 0, "the page sheet body scrolls")
    },
  )
})

test("a phone Previewer sheet traps scroll at its layer, its scrim and its scroll boxes", async () => {
  await mount(
    at(
      "phone",
      <Previewer files={[note]} index={0} onIndex={() => undefined} onClose={() => undefined} />,
    ),
    async () => {
      const sheet = dialog("launch-plan.md")
      await assertTrapped(sheet, "the Previewer sheet")
      assert.ok(sheet && scrollBoxes(sheet).length > 0, "the Previewer body scrolls")
    },
  )
})

test("a phone alert traps scroll at its layer and its scrim", async () => {
  await mount(
    at(
      "phone",
      <AskOnce
        title="Forget this device?"
        body="This can't be undone."
        yes="Forget"
        no="Cancel"
        onYes={() => undefined}
        onNo={() => undefined}
      />,
    ),
    async () => {
      await assertTrapped(dialog("Forget this device?"), "the alert")
    },
  )
})

test("the phone sidebar drawer traps scroll at its layer, its scrim and its body", async () => {
  await mount(at("phone", <MenuScreen start="open" />), async () => {
    const drawer = find('aside[aria-label="Menu"]')
    await assertTrapped(drawer, "the sidebar drawer")
    assert.ok(drawer && scrollBoxes(drawer).length > 0, "the sidebar body scrolls")
  })
})

test("a wide screen's card traps scroll at its layer, its scrim and its scroll box", async () => {
  await mount(
    at(
      "desktop",
      <PageSheet title="Session settings" onClose={() => undefined}>
        <p>Body</p>
      </PageSheet>,
    ),
    async () => {
      const card = dialog("Session settings")
      await assertTrapped(card, "the card")
      assert.ok(card && scrollBoxes(card).length > 0, "the card body scrolls")
    },
  )
})

test("Roster's list contains its overscroll", async () => {
  await mount(
    at("phone", <Roster bots={[BOTS[0]]} current={BOTS[0]} recent={[]} noManage />),
    async () => {
      const roster = dialog("Switch bots")
      if (!roster) return assert.fail("Roster is open")
      const boxes = scrollBoxes(roster)
      assert.ok(boxes.length > 0, "Roster's list scrolls")
      for (const box of boxes)
        assert.ok(
          box.classList.contains("overscroll-contain"),
          "Roster's list contains its overscroll",
        )
    },
  )
})
