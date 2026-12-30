/**
 * The + button's menu: a bottom sheet on a phone, and a card standing beside its button on a
 * tablet or desktop, which leaves on Escape or a press elsewhere.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useRef, useState } from "react"

import { PlusSheet } from "@/components/sheets"
import { DeviceProvider, type Device } from "@/components/responsive"
import { setBackProgress } from "@/lib/back-gesture"
import { answerBackPress } from "@/lib/native"
import type { ModeControl, SessionMode } from "@/lib/session-work"
import { click, find, mount, settle, until } from "./component-kit"

function Board({
  device,
  onKey,
  mode,
}: {
  device: Device
  onKey?: (key: string) => void
  mode?: ModeControl
}) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(true)
  return (
    <DeviceProvider device={device}>
      <button
        ref={anchor}
        type="button"
        aria-label="Add a photo, file or skill"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        +
      </button>
      <button type="button">Elsewhere</button>
      {open && (
        <PlusSheet
          botName="Hermes"
          anchor={anchor}
          mode={mode}
          onClose={() => setOpen(false)}
          onKey={(key) => {
            onKey?.(key)
            setOpen(false)
          }}
        />
      )}
    </DeviceProvider>
  )
}

/** Gives the anchor button a box near the composer's foot and the menu a size to place by. */
function withBox() {
  const wasRect = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "getBoundingClientRect")
  const wasScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight")
  const wasWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth")
  const wasWide = Object.getOwnPropertyDescriptor(window, "innerWidth")
  const wasTall = Object.getOwnPropertyDescriptor(window, "innerHeight")
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 })
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 })
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.getAttribute("aria-label") === "Add a photo, file or skill")
      return {
        top: 700,
        bottom: 744,
        left: 20,
        right: 64,
        width: 44,
        height: 44,
        x: 20,
        y: 700,
        toJSON() {},
      } as DOMRect
    return {
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON() {},
    } as DOMRect
  }
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute("role") === "dialog" ? 240 : 0
    },
  })
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute("role") === "dialog" ? 380 : 0
    },
  })
  return () => {
    if (wasRect) Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", wasRect)
    else delete (HTMLElement.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect
    if (wasScroll) Object.defineProperty(HTMLElement.prototype, "scrollHeight", wasScroll)
    else delete (HTMLElement.prototype as { scrollHeight?: unknown }).scrollHeight
    if (wasWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", wasWidth)
    else delete (HTMLElement.prototype as { offsetWidth?: unknown }).offsetWidth
    if (wasWide) Object.defineProperty(window, "innerWidth", wasWide)
    else delete (window as { innerWidth?: unknown }).innerWidth
    if (wasTall) Object.defineProperty(window, "innerHeight", wasTall)
    else delete (window as { innerHeight?: unknown }).innerHeight
  }
}

const dialog = () => find('[role="dialog"][aria-label="Add to your message"]')
const anchor = () => find('[aria-label="Add a photo, file or skill"]')
const modeTabs = () =>
  [
    ...(dialog()?.querySelectorAll('[role="tablist"][aria-label="Mode"] [role="tab"]') ?? []),
  ] as HTMLElement[]

test("with a mode the + menu shows the Mode part, and without one it doesn't", async () => {
  const mode: ModeControl = { value: "auto", saving: false, onChange: async () => true }
  await mount(<Board device="phone" mode={mode} />, async () => {
    const menu = dialog()
    assert.doesNotMatch(menu?.textContent ?? "", /\bMode\b/, "no Mode heading above the switch")
    assert.deepEqual(
      modeTabs().map((tab) => tab.textContent),
      ["Plan", "Accept edits", "Auto"],
    )
    assert.equal(modeTabs()[2].getAttribute("aria-selected"), "true", "Auto is selected")
    assert.match(menu?.textContent ?? "", /Makes changes and runs commands without asking\./)
    const line = [...(menu?.querySelectorAll("p") ?? [])].find((p) =>
      p.textContent?.includes("Makes changes and runs commands without asking."),
    )
    assert.ok(line?.classList.contains("px-2"), "the line has a little padding on both sides")
    assert.ok(
      line?.classList.contains("justify-center") && line?.classList.contains("text-center"),
      "the line is centred under the switch",
    )
    assert.ok(
      line?.classList.contains("max-[379px]:min-h-9"),
      "the line keeps two lines of room on narrow phones so switching modes never moves the sheet",
    )
    assert.match(menu?.textContent ?? "", /Photos\s+Camera\s+Files/, "the tiles stay above")
    const tiles = [...(menu?.querySelectorAll("label") ?? [])]
    const switcher = menu?.querySelector('[role="tablist"][aria-label="Mode"]')
    assert.equal(tiles.length, 3, "the three tiles come first")
    assert.ok(
      tiles[2].compareDocumentPosition(switcher!) & Node.DOCUMENT_POSITION_FOLLOWING,
      "the switch sits under the tiles",
    )
    const skills = [...(menu?.querySelectorAll("button") ?? [])].find((b) =>
      b.textContent?.includes("Skills and commands"),
    )
    assert.ok(
      switcher!.compareDocumentPosition(skills!) & Node.DOCUMENT_POSITION_FOLLOWING,
      "and above the skill rows",
    )
    assert.ok(
      switcher?.parentElement?.classList.contains("py-2"),
      "with room above and below to stand apart",
    )
  })
  await mount(<Board device="phone" />, async () => {
    assert.equal(dialog()?.querySelector('[role="tablist"][aria-label="Mode"]'), null)
    assert.doesNotMatch(dialog()?.textContent ?? "", /Makes changes/)
  })
})

test("picking a mode moves the switch at once, spins while saving and slides back on failure", async () => {
  const calls: SessionMode[] = []
  let answer: (took: boolean) => void = () => {}
  function ModeSheet() {
    const [value, setValue] = useState<SessionMode>("auto")
    const [saving, setSaving] = useState(false)
    return (
      <DeviceProvider device="phone">
        <PlusSheet
          botName="Hermes"
          mode={{
            value,
            saving,
            onChange: (next) => {
              calls.push(next)
              setSaving(true)
              return new Promise((ok) => {
                answer = (took) => {
                  setSaving(false)
                  if (took) setValue(next)
                  ok(took)
                }
              })
            },
          }}
        />
      </DeviceProvider>
    )
  }
  await mount(<ModeSheet />, async () => {
    await click(modeTabs()[0])
    assert.deepEqual(calls, ["plan"], "the part calls onChange at once")
    assert.equal(modeTabs()[0].getAttribute("aria-selected"), "true", "the pick moves at once")
    assert.ok(
      modeTabs()[0].querySelector('[data-slot="spinner"]'),
      "the picked part shows a spinner before its word",
    )
    assert.ok(
      modeTabs()[1].hasAttribute("disabled") && modeTabs()[2].hasAttribute("disabled"),
      "the other parts disable while saving",
    )
    assert.ok(
      modeTabs()[1].classList.contains("opacity-50") &&
        modeTabs()[2].classList.contains("opacity-50"),
      "at 50%",
    )
    await click(modeTabs()[2])
    assert.deepEqual(calls, ["plan"], "taps are ignored while saving")
    await act(async () => answer(false))
    await settle()
    assert.equal(modeTabs()[2].getAttribute("aria-selected"), "true", "slides back to Auto")
    assert.equal(modeTabs()[0].querySelector('[data-slot="spinner"]'), null)
    assert.ok(!modeTabs()[1].hasAttribute("disabled"), "and the other parts take taps again")
    assert.ok(dialog(), "the menu stays open")
    await click(modeTabs()[1])
    assert.deepEqual(calls, ["plan", "accept_edits"])
    await act(async () => answer(true))
    await settle()
    assert.equal(modeTabs()[1].getAttribute("aria-selected"), "true", "stays on the pick that saved")
    assert.match(
      dialog()?.textContent ?? "",
      /Makes changes, and asks before running commands\./,
      "the line under the switch names it",
    )
    assert.ok(dialog(), "and the menu is still open")
  })
})

test("a saved change yields the switch to the mode the host answered", async () => {
  const calls: SessionMode[] = []
  let answer: (() => void) | undefined
  function HostDiffers() {
    const [value, setValue] = useState<SessionMode>("auto")
    const [saving, setSaving] = useState(false)
    return (
      <DeviceProvider device="phone">
        <PlusSheet
          botName="Hermes"
          mode={{
            value,
            saving,
            onChange: (next) => {
              calls.push(next)
              setSaving(true)
              return new Promise((ok) => {
                answer = () => {
                  setValue(next === "plan" ? "accept_edits" : next)
                  setSaving(false)
                  ok(true)
                }
              })
            },
          }}
        />
      </DeviceProvider>
    )
  }
  await mount(<HostDiffers />, async () => {
    await click(modeTabs()[0])
    assert.equal(modeTabs()[0].getAttribute("aria-selected"), "true", "the pick moves at once")
    assert.ok(modeTabs()[0].querySelector('[data-slot="spinner"]'))
    await act(async () => answer?.())
    await settle()
    assert.deepEqual(calls, ["plan"])
    assert.equal(
      modeTabs()[1].getAttribute("aria-selected"),
      "true",
      "the switch yields to the mode the host answered",
    )
    assert.equal(modeTabs()[0].querySelector('[data-slot="spinner"]'), null, "the spinner stops")
    assert.ok(!modeTabs()[2].hasAttribute("disabled"), "and the other parts are enabled again")
  })
})

test("on a phone the + menu rises from the bottom edge as a sheet", async () => {
  await mount(<Board device="phone" />, async () => {
    assert.ok(dialog()?.classList.contains("m-sheet"), "the phone's bottom sheet")
    assert.ok(!dialog()?.classList.contains("fixed"), "nothing stands beside the button")
    assert.match(dialog()?.textContent ?? "", /Photos\s+Camera\s+Files/, "the tiles are there")
    assert.ok(
      [...(dialog()?.querySelectorAll("button") ?? [])].some((b) =>
        b.textContent?.includes("Skills and commands"),
      ),
      "with the skills row",
    )
    assert.ok(
      ![...(dialog()?.querySelectorAll("button") ?? [])].some((b) =>
        b.textContent?.includes("Start a code session"),
      ),
      "and no Start a code session row",
    )
  })
})

test("an open sheet exposes Base UI's open state and closes on Escape", async () => {
  await mount(<Board device="phone" />, async () => {
    const sheet = dialog()
    assert.equal(sheet?.getAttribute("role"), "dialog")
    assert.equal(sheet?.getAttribute("data-open"), "", "the sheet says it is open")
    await act(async () => {
      (document.activeElement ?? sheet)?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      )
    })
    await settle()
    assert.equal(dialog(), null, "Escape closes the sheet")
  })
})

test("an open sheet takes a history entry so the browser's back closes it, not the page", async () => {
  window.history.replaceState(null, "")
  await mount(<Board device="phone" />, async () => {
    const marker = () => (window.history.state as Record<string, unknown> | null)?.gotsOverlay
    assert.ok(marker(), "the open sheet takes a history entry")
    await act(async () => {
      window.history.back()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await until(() => !dialog(), "browser back closes the sheet")
    assert.equal(marker(), undefined, "and steps off its own entry")
  })
  window.history.replaceState(null, "")
})

test("Android back closes the open sheet, then steps history, then arms exit", async () => {
  window.history.replaceState({ idx: 0 }, "")
  await mount(<Board device="phone" />, async () => {
    assert.ok(dialog(), "the sheet is open")
    let answer = ""
    await act(async () => {
      answer = answerBackPress()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await settle()
    assert.equal(answer, "popup", "the open sheet takes the press")
    assert.equal(dialog(), null, "the sheet closes")
    await until(
      () => (window.history.state as { gotsOverlay?: string } | null)?.gotsOverlay === undefined,
      "its history entry goes",
    )
  })
  window.history.replaceState({ idx: 1, key: "test" }, "")
  assert.equal(answerBackPress(), "history", "without an overlay the press steps history")
  window.history.replaceState({ idx: 0 }, "")
  assert.equal(answerBackPress(), "armed", "at the first entry the first press arms the exit")
  assert.equal(answerBackPress(), "leave", "and the second press leaves")
  window.history.replaceState(null, "")
})

test("predictive back progress drags the open phone sheet and clears on cancel", async () => {
  await mount(<Board device="phone" />, async () => {
    const sheet = dialog() as HTMLElement | null
    assert.ok(sheet, "the sheet is open")
    setBackProgress(0.4)
    assert.equal(sheet.getAttribute("data-back-gesture"), "", "the gesture marks the sheet")
    assert.equal(
      sheet.style.getPropertyValue("--drawer-swipe-movement-y"),
      "calc(0.4 * 100%)",
      "the sheet follows 40% of the way down",
    )
    setBackProgress(undefined)
    assert.equal(sheet.hasAttribute("data-back-gesture"), false, "a cancel clears the gesture")
    assert.equal(sheet.style.getPropertyValue("--drawer-swipe-movement-y"), "")
  })
})

for (const device of ["tablet", "desktop"] as const)
  test(`on a ${device} the + menu stands beside its button, and leaves on Escape or a press away`, async () => {
    const back = withBox()
    try {
      const keys: string[] = []
      await mount(<Board device={device} onKey={(key) => keys.push(key)} />, async () => {
        const menu = dialog()
        const positioner = menu?.parentElement
        assert.match(
          positioner?.getAttribute("style") ?? "",
          /position: fixed/,
          "a card standing beside its button, not a sheet",
        )
        assert.equal(positioner?.getAttribute("data-side"), "top", "it stands above +")
        assert.equal(positioner?.getAttribute("data-align"), "start", "aligned with +")
        assert.ok(!menu?.classList.contains("m-sheet"))
        assert.match(menu?.className ?? "", /\bw-\[380px\]/, "380 px wide for its one-line subtitles")
        assert.equal(menu?.getAttribute("data-open"), "", "the menu says it is open")
        assert.equal(document.activeElement, menu, "focus starts on the menu")
        assert.equal(anchor()?.getAttribute("aria-expanded"), "true", "+ says the menu is open")

        await click(dialog())
        await settle()
        assert.ok(dialog(), "a press inside keeps it open")

        await act(async () => {
          document.activeElement?.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
          )
        })
        await settle()
        assert.equal(dialog(), null, "Escape closes it")
        assert.equal(document.activeElement, anchor(), "and focus returns to +")

        await click(anchor())
        assert.ok(dialog(), "+ opens it again")
        await settle()
        const elsewhere = [...document.querySelectorAll("button")].find(
          (b) => b.textContent === "Elsewhere",
        )
        await click(elsewhere ?? null)
        assert.equal(dialog(), null, "a press outside closes it")

        await click(anchor())
        const row = [...(dialog()?.querySelectorAll("button") ?? [])].find((b) =>
          b.textContent?.includes("Skills and commands"),
        )
        await click(row ?? null)
        assert.deepEqual(keys, ["/"], "picking a row hands its key over")
        assert.equal(dialog(), null, "and closes the menu")
        assert.equal(document.activeElement, anchor(), "with focus back on +")
      })
    } finally {
      back()
    }
  })
