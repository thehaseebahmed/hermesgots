/**
 * Sheets layer: a sheet a sheet opens rises over the frame, over a scrim that dims the whole frame,
 * and closing it leaves the sheet below open. The same holds for the Previewer's frame (a phone's
 * Previewer and a changed file's viewer) and for the menu a sheet holds.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"
import { FolderIcon } from "lucide-react"

import { OptionsMenu } from "@/components/options-menu"
import { PageSheet } from "@/components/page-frame"
import { Presence } from "@/components/presence"
import { PanelFrame } from "@/components/previewer"
import { DeviceProvider, type Device } from "@/components/responsive"
import { AskOnce, BottomSheet, SheetRow } from "@/components/sheets"
import { click, find, leave, mount, settle } from "./component-kit"

const popup = (label: string) => find(`[role="dialog"][aria-label="${label}"]`)

/** Every scrim on screen, paired with whether it is drawn inside a sheet's own popup. */
const scrims = () =>
  [...document.querySelectorAll(".m-scrim")].map((scrim) => ({
    inSheet: [...document.querySelectorAll('[role="dialog"]')].some((popup) =>
      popup.contains(scrim),
    ),
  }))

/** The nearest ancestor carrying `data-closing`, as the CSS exit rules look for it. */
function closingAncestor(el: Element | null) {
  for (let node = el; node; node = node.parentElement)
    if (node.hasAttribute("data-closing")) return node
  return null
}

/** A sheet that opens a sheet, and a frame it opens, both as a screen draws them. */
function Board({ device, inner }: { device: Device; inner?: "sheet" | "frame" }) {
  const [outer, setOuter] = useState(true)
  const [deeper, setDeeper] = useState(false)
  return (
    <DeviceProvider device={device}>
      {outer && (
        <BottomSheet label="Outer" onClose={() => setOuter(false)}>
          <SheetRow icon={FolderIcon} title="Deeper" onClick={() => setDeeper(true)} />
          <Presence>
            {deeper &&
              (inner === "frame" ? (
                <PanelFrame label="Inner" onClose={() => setDeeper(false)}>
                  <button type="button">Deeper still</button>
                </PanelFrame>
              ) : (
                <BottomSheet label="Inner" onClose={() => setDeeper(false)}>
                  <button type="button">Deeper still</button>
                </BottomSheet>
              ))}
          </Presence>
        </BottomSheet>
      )}
    </DeviceProvider>
  )
}

for (const device of ["phone", "tablet"] as const) {
  test(`a ${device} sheet opens a second sheet over it`, async () => {
    await mount(<Board device={device} />, async () => {
      const outer = popup("Outer")
      assert.ok(outer, "the first sheet is open")
      await click(outer.querySelector("button"))
      const inner = popup("Inner")
      assert.ok(inner, "the second sheet is open")
      assert.ok(outer.isConnected, "the first sheet stays open under it")
      assert.equal(
        outer.contains(inner),
        false,
        "the second sheet is drawn over the frame, not inside the first sheet",
      )
      const all = scrims()
      assert.equal(all.length, 2, "each sheet keeps its own scrim")
      assert.ok(
        all.every((scrim) => !scrim.inSheet),
        "a scrim dims the frame, not the sheet it was opened from",
      )

      // Escape closes the top sheet only, and it plays its exit from the frame it lives in.
      await act(async () => {
        inner.dispatchEvent(
          new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        )
      })
      await settle()
      assert.ok(closingAncestor(popup("Inner")), "the second sheet keeps its exit animation")
      await leave()
      assert.equal(popup("Inner"), null, "the second sheet goes")
      assert.ok(popup("Outer"), "the first sheet is still open")
    })
  })
}

/** A thread's … menu on a phone, and a page it opens. */
function MenuBoard() {
  const [finish, setFinish] = useState(false)
  return (
    <DeviceProvider device="phone">
      <OptionsMenu label="Thread options" onClose={() => undefined}>
        <SheetRow icon={FolderIcon} title="Session settings" onClick={() => setFinish(true)} />
      </OptionsMenu>
      <Presence>
        {finish && (
          <PageSheet title="Session settings" onClose={() => setFinish(false)}>
            <button type="button">Resolve</button>
          </PageSheet>
        )}
      </Presence>
    </DeviceProvider>
  )
}

test("a phone menu opens the page over it", async () => {
  await mount(<MenuBoard />, async () => {
    const menu = popup("Thread options")
    assert.ok(menu, "the menu sheet is open")
    await click(menu.querySelector("button"))
    const page = popup("Session settings")
    assert.ok(page, "the page opens")
    assert.ok(menu.isConnected, "the menu stays open under it")
    assert.equal(page.contains(menu), false, "the menu is not drawn inside the page")
    assert.equal(
      menu.contains(page),
      false,
      "the page is drawn over the frame, not inside the menu",
    )
    // At one z-index the portals' order in the document is what puts the page on top.
    assert.ok(
      menu.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING,
      "the page's portal comes after the menu's, so it is drawn over it",
    )
  })
})

/**
 * A history whose `back()` lands in a later task even when something pushes an entry meanwhile, as
 * Chrome's does: jsdom drops that traversal when a push follows, so it cannot reproduce a menu
 * closing as the page it opened mounts.
 */
function queuedHistory() {
  const real = window.history
  const stack: { state: unknown }[] = [{ state: null }]
  let index = 0
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const step = (target: number) => {
    const timer = setTimeout(() => {
      timers.delete(timer)
      index = target
      window.dispatchEvent(new window.Event("popstate"))
    }, 0)
    timers.add(timer)
  }
  const history = {
    get state() {
      return stack[index].state
    },
    get length() {
      return stack.length
    },
    pushState(state: unknown) {
      stack.splice(index + 1)
      stack.push({ state })
      index = stack.length - 1
    },
    replaceState(state: unknown) {
      stack[index] = { state }
    },
    back() {
      if (index > 0) step(index - 1)
    },
    go(delta: number) {
      const target = Math.min(stack.length - 1, Math.max(0, index + delta))
      if (target !== index) step(target)
    },
  }
  Object.defineProperty(window, "history", { value: history, configurable: true, writable: true })
  return {
    restore() {
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
      Object.defineProperty(window, "history", { value: real, configurable: true, writable: true })
    },
  }
}

/** A thread menu whose row closes the menu and opens its page or confirmation in the same commit. */
function HandoffBoard({ kind }: { kind: "page" | "confirm" }) {
  const [menu, setMenu] = useState(true)
  const [page, setPage] = useState(false)
  const [confirm, setConfirm] = useState(false)
  return (
    <DeviceProvider device="phone">
      {menu && (
        <OptionsMenu label="Thread options" onClose={() => setMenu(false)}>
          <SheetRow
            icon={FolderIcon}
            title="Session settings"
            onClick={() => {
              setMenu(false)
              setPage(true)
            }}
          />
          <SheetRow
            icon={FolderIcon}
            title="Delete"
            onClick={() => {
              setMenu(false)
              setConfirm(true)
            }}
          />
        </OptionsMenu>
      )}
      <Presence>
        {page && (
          <PageSheet title="Session settings" onClose={() => setPage(false)}>
            <button type="button">Resolve</button>
          </PageSheet>
        )}
      </Presence>
      {kind === "confirm" && confirm && (
        <AskOnce
          title="Delete thread?"
          body="This can’t be undone."
          yes="Delete"
          no="Cancel"
          onYes={() => setConfirm(false)}
          onNo={() => setConfirm(false)}
        />
      )}
    </DeviceProvider>
  )
}

for (const kind of ["page", "confirm"] as const) {
  test(`a row closing its menu and opening a ${kind} leaves the ${kind} open`, async () => {
    const history = queuedHistory()
    try {
      await mount(<HandoffBoard kind={kind} />, async () => {
        const menu = popup("Thread options")
        assert.ok(menu)
        const row = [...(menu?.querySelectorAll("button") ?? [])].find((button) =>
          button.textContent?.includes(kind === "confirm" ? "Delete" : "Session settings"),
        )
        await click(row ?? null)
        const opened = () =>
          kind === "confirm" ? find('[role="alertdialog"]') : popup("Session settings")
        await leave()
        assert.ok(opened(), `the ${kind} stays open past the menu's queued history back`)
        if (kind === "page")
          assert.equal(closingAncestor(opened()), null, "the page is not on its way out")
      })
    } finally {
      history.restore()
    }
  })
}

test("a phone sheet opens the Previewer's frame over it", async () => {
  await mount(<Board device="phone" inner="frame" />, async () => {
    const outer = popup("Outer")
    assert.ok(outer, "the first sheet is open")
    await click(outer.querySelector("button"))
    const inner = popup("Inner")
    assert.ok(inner, "the Previewer's frame is open")
    assert.equal(
      outer.contains(inner),
      false,
      "the frame is drawn over the frame, not inside the sheet that opened it",
    )
    assert.ok(
      scrims().every((scrim) => !scrim.inSheet),
      "the frame's scrim dims the whole frame",
    )
  })
})
