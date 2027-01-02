/**
 * The Mac app's Hold to dictate card: the Key sheet records whatever keys are held and saves them
 * when the last one is let go, refuses a shortcut that would type, and pauses the saved one while it
 * listens; the overlay looks are pictures, pressed in place, and Resize sizes and fades the chosen one.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import { HoldCard, HoldKeyRecorder } from "@/components/hold-card"
import { HoldSettingsCard } from "@/components/hold-settings"
import { HoldOverlayView } from "@/components/hold-overlay-view"
import type { HoldBridge, HoldLook, HoldPermissions } from "@/lib/desktop-dictation"
import { HOLD_CARD, stageFit, zoomAfter, type HoldFrame, type HoldFrames } from "@/lib/hold-frame"
import type { LocalModelBridge } from "@/lib/local-model-bridge"
import { click, find, mount, settle, until } from "./component-kit"

const FRAMES: HoldFrames = {
  dune: { zoom: 0.5, transparency: 0 },
  compact: { zoom: 0.8, transparency: 0.2 },
}

const models: LocalModelBridge = {
  available: () => true,
  state: async () => undefined,
  download: async () => {},
  remove: async () => {},
  select: async () => {},
  setCleanup: async () => {},
  transcribe: async () => ({ text: "" }),
  clean: async (text) => ({ text }),
}

async function key(kind: "keydown" | "keyup", code: string) {
  await act(async () => {
    window.dispatchEvent(new window.KeyboardEvent(kind, { code, bubbles: true }))
  })
  await settle()
}

test("the Key sheet saves the keys held once the last is let go, and pauses the old one", async () => {
  const picked: string[][] = []
  const paused: boolean[] = []
  await mount(
    <HoldKeyRecorder
      chosen={["AltRight"]}
      onPick={(keys) => picked.push(keys)}
      onClose={() => {}}
      onRecording={(on) => paused.push(on)}
    />,
    async () => {
      assert.deepEqual(paused, [true], "the saved shortcut starts nothing while it listens")
      assert.match(find('[data-slot="hold-key-recorder"]')?.textContent ?? "", /Right ⌥/)
      await key("keydown", "ControlLeft")
      await key("keydown", "Space")
      assert.match(find('[data-slot="hold-key-recorder"]')?.textContent ?? "", /⌃\s*Space/)
      await key("keyup", "Space")
      assert.deepEqual(picked, [], "Control is still held")
      await key("keyup", "ControlLeft")
      assert.deepEqual(picked, [["ControlLeft", "Space"]])
    },
  )
  assert.deepEqual(paused, [true, false], "and listens again once the sheet is gone")
})

test("a shortcut that would type stays in the box with the reason", async () => {
  const picked: string[][] = []
  await mount(
    <HoldKeyRecorder
      chosen={["AltRight"]}
      onPick={(keys) => picked.push(keys)}
      onClose={() => {}}
    />,
    async () => {
      await key("keydown", "KeyD")
      await key("keyup", "KeyD")
      assert.deepEqual(picked, [])
      assert.match(find('[data-slot="hold-key-recorder"]')?.textContent ?? "", /Add a modifier/)
    },
  )
})

test("the overlay looks are two pictures side by side, and a press picks one", async () => {
  const looks: string[] = []
  await mount(
    <HoldCard
      settings={{ enabled: true, key: ["AltRight"], look: "dune" }}
      permissions={{ accessibility: true, inputMonitoring: true }}
      onToggle={() => {}}
      onAllow={() => {}}
      onPickKey={() => {}}
      onLook={(look) => looks.push(look)}
      onPickModel={() => {}}
      onPickCleanup={() => {}}
    />,
    async () => {
      const group = find('[role="group"][aria-label="Overlay"]')
      const cards = [...(group?.querySelectorAll("button[aria-pressed]") ?? [])]
      assert.deepEqual(
        cards.map((card) => [card.textContent, card.getAttribute("aria-pressed")]),
        [
          ["Dune", "true"],
          ["Compact", "false"],
        ],
      )
      await click(cards[1])
      assert.deepEqual(looks, ["compact"])
      // The line on when it works is under the card, not in it.
      const note = [...document.querySelectorAll("p")].find((p) =>
        p.textContent?.startsWith("Works while Gots is open"),
      )
      assert.ok(note && !note.closest(".rounded-3xl"))
    },
  )
})

test("AI Dictation off: the Bot row stands where Model and Cleanup were", async () => {
  const switched: boolean[] = []
  let pickedBot = 0
  const card = (localTranscription: boolean, problem?: string) => (
    <HoldCard
      settings={{ enabled: true, key: ["AltRight"], look: "dune" }}
      permissions={{ accessibility: true, inputMonitoring: true }}
      problem={problem}
      localTranscription={localTranscription}
      botName="Hermes"
      modelName="Cohere Transcribe 2 Nano"
      onToggle={() => {}}
      onAllow={() => {}}
      onPickKey={() => {}}
      onLook={() => {}}
      onPickModel={() => {}}
      onPickCleanup={() => {}}
      onLocalTranscription={(on) => switched.push(on)}
      onPickBot={() => (pickedBot += 1)}
    />
  )
  await mount(card(true), async () => {
    assert.ok(find('[aria-label="Model, Cohere Transcribe 2 Nano. Change model"]'))
    assert.ok(find('[aria-label^="Cleanup, "]'))
    assert.equal(find('[aria-label^="Transcription Bot, "]'), null)
    await click(find('[role="switch"][aria-label="On this device"]'))
    assert.deepEqual(switched, [false])
  })
  await mount(card(false), async () => {
    assert.equal(find('[aria-label^="Model, "]'), null)
    assert.equal(find('[aria-label^="Cleanup, "]'), null)
    await click(find('[aria-label="Transcription Bot, Hermes. Change bot"]'))
    assert.equal(pickedBot, 1)
    // The rows that are not about who hears a take stay.
    assert.ok(find('[aria-label^="Key, "]'))
  })
  // A Mac that runs no model of its own: no switch, and a bot hears every take.
  await mount(card(true, "Local transcription isn’t available on this Mac."), async () => {
    assert.equal(find('[role="switch"][aria-label="On this device"]'), null)
    assert.ok(find('[aria-label="Transcription Bot, Hermes. Change bot"]'))
    assert.ok(find('[role="switch"][aria-label="Hold to dictate"]'))
  })
})

test("Settings: Allow on Input Monitoring turns to Restart, and a grant clears the rows", async () => {
  let granted: HoldPermissions = { accessibility: false, inputMonitoring: false }
  const asked: string[] = []
  let restarts = 0
  const bridge: HoldBridge = {
    available: () => true,
    availability: async () => ({ available: true }),
    settings: async () => ({
      enabled: true,
      key: ["AltRight"],
      look: "dune",
      localTranscription: false,
    }),
    setSettings: async () => {},
    permissions: async () => granted,
    request: async (which) => void asked.push(which),
    recording: async () => {},
    restart: async () => void (restarts += 1),
    frames: async () => FRAMES,
    setFrame: async () => {},
    onFrames: async () => () => {},
  }
  const button = (row: string) =>
    [...document.querySelectorAll("div")]
      .find((one) => one.firstElementChild?.nextElementSibling?.textContent === row)
      ?.querySelector("button") ?? null
  await mount(<HoldSettingsCard bridge={bridge} modelBridge={models} />, async () => {
    await until(() => Boolean(button("Hear the key in other apps")), "the rows show")
    await click(button("Paste where you type"))
    await click(button("Hear the key in other apps"))
    assert.deepEqual(asked, ["accessibility", "inputMonitoring"])
    // Accessibility is read live, so its row keeps Allow; only Input Monitoring waits for a launch.
    assert.equal(button("Paste where you type")?.textContent, "Allow")
    assert.equal(button("Hear the key in other apps")?.textContent, "Restart")
    await click(button("Hear the key in other apps"))
    assert.equal(restarts, 1)
    // Accessibility switched on in System Settings: the poll sees it with no focus or click.
    granted = { accessibility: true, inputMonitoring: true }
    await act(async () => new Promise((resolve) => setTimeout(resolve, 2300)))
    await settle()
    assert.equal(button("Paste where you type"), null)
    assert.equal(button("Hear the key in other apps"), null)
  })
})

test("Settings: Resize opens in place and sizes and fades the look that is chosen", async () => {
  let look: HoldLook = "dune"
  const saved: [HoldLook, HoldFrame][] = []
  let hear: ((frames: HoldFrames) => void) | undefined
  let stopped = 0
  const bridge: HoldBridge = {
    available: () => true,
    availability: async () => ({ available: true }),
    settings: async () => ({ enabled: true, key: ["AltRight"], look, localTranscription: false }),
    setSettings: async (next) => void (look = next.look),
    permissions: async () => ({ accessibility: true, inputMonitoring: true }),
    request: async () => {},
    recording: async () => {},
    restart: async () => {},
    frames: async () => FRAMES,
    setFrame: async (which, frame) => void saved.push([which, frame]),
    onFrames: async (next) => {
      hear = next
      return () => void (stopped += 1)
    },
  }
  const press = async (element: Element | null, name: string) => {
    await act(async () => {
      element?.dispatchEvent(new window.KeyboardEvent("keydown", { key: name, bubbles: true }))
    })
    await settle()
  }
  const corner = () => find('[data-slot="hold-resize"] button[aria-label^="Resize, "]')
  const slider = () => find('[role="slider"][aria-label="Transparency"]')
  const toggle = () => find('[role="group"][aria-label="Overlay"] button[aria-expanded]')
  await mount(<HoldSettingsCard bridge={bridge} modelBridge={models} />, async () => {
    await until(() => Boolean(toggle()), "Resize is offered once the sizes are known")
    assert.equal(corner(), null, "closed until it is pressed")
    await click(toggle())
    await until(() => Boolean(corner()), "it opens in place")
    assert.equal(corner()?.getAttribute("aria-label"), "Resize, 50%")
    await press(corner(), "ArrowUp")
    await press(slider(), "ArrowRight")
    assert.deepEqual(saved, [
      ["dune", { zoom: 0.55, transparency: 0 }],
      ["dune", { zoom: 0.55, transparency: 0.1 }],
    ])

    // Any corner sizes it: the bottom left grows the card as it is pulled down and left.
    saved.length = 0
    const low = find('[data-corner="bottom-left"]') as HTMLElement
    low.setPointerCapture = () => {}
    for (const [kind, x, y] of [
      ["pointerdown", 100, 100],
      ["pointermove", 72, 102],
      ["pointerup", 72, 102],
    ] as const) {
      await act(async () => {
        low.dispatchEvent(
          new window.MouseEvent(kind, { clientX: x, clientY: y, bubbles: true, cancelable: true }),
        )
      })
    }
    await settle()
    // 28 px out on each side of a card 448 px wide at its full size.
    assert.deepEqual(saved, [["dune", { zoom: 0.675, transparency: 0.1 }]])

    // The other look has a size of its own.
    const compact = [...document.querySelectorAll("button[aria-pressed]")].find(
      (one) => one.textContent === "Compact",
    )
    await click(compact ?? null)
    await until(() => corner()?.getAttribute("aria-label") === "Resize, 80%", "Compact's own size")
    assert.equal(slider()?.getAttribute("aria-valuetext"), "20%")
    saved.length = 0
    await press(corner(), "ArrowDown")
    assert.deepEqual(saved, [["compact", { zoom: 0.75, transparency: 0.2 }]])

    // A corner dragged on the overlay itself, while a take shows, moves the picture here.
    await act(async () => hear?.({ ...FRAMES, compact: { zoom: 0.3, transparency: 0.2 } }))
    assert.equal(corner()?.getAttribute("aria-label"), "Resize, 30%")
    await click(toggle())
    assert.equal(corner(), null, "Done closes it")
  })
  await settle()
  assert.equal(stopped, 1, "and stops hearing with the card")
})

test("a dragged corner sizes the card about its bottom centre, inside its smallest and largest", () => {
  // 56 px out on each side of a 224 px card is half as much again.
  assert.equal(HOLD_CARD.dune.width * 0.5, 224)
  assert.ok(Math.abs(zoomAfter("dune", 0.5, 56, 0) - 0.75) < 1e-9)
  assert.ok(Math.abs(zoomAfter("compact", 0.5, 0, -12) - 0.75) < 1e-9, "straight up grows it too")
  assert.equal(zoomAfter("dune", 0.5, 900, 0), 1)
  assert.equal(zoomAfter("dune", 0.5, -900, 0), 0.25)
})

test("a narrow stage shrinks the card, never the room its corners' touch targets need", () => {
  // The stage on a 375 px phone, in the Mac's narrowest window, and with room to spare.
  for (const width of [297, 330, 564]) {
    const card = HOLD_CARD.dune.width * stageFit(width, 40)
    assert.ok((width - card) / 2 >= 40 - 1e-9, `${width} px leaves 40 px each side`)
  }
  assert.equal(stageFit(564, 40), 1)
  assert.equal(stageFit(0, 40), 1, "not measured yet")
})

test("the compact pill draws its newest readings and fades its surface, not its words", async () => {
  const levels = Array.from({ length: 32 }, (_, index) => index / 32)
  await mount(
    <HoldOverlayView look="compact" phase="listening" levels={levels} transparency={0.4} />,
    async () => {
      const card = find("[data-hold-card]") as HTMLElement
      const bars = [...card.querySelectorAll<HTMLElement>("[aria-live] > span")]
      assert.equal(bars.length, 22)
      assert.equal(bars.at(-1)?.style.height, `${4 + levels[31] * 20}px`)
      assert.match(card.getAttribute("style") ?? "", /var\(--card\) 60%/)
      assert.equal(card.style.opacity, "")
    },
  )
})
