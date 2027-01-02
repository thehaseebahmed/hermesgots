/**
 * Effort, from the composer: the meter beside +, the slider card above it, and the level in effect.
 * The meter always names a level — the bot's own until the chat or code session picks one — and a
 * host that doesn't read a run's options draws no meter, since a control that changes nothing is
 * worse than no control (ADR 0351).
 */
import assert from "node:assert/strict"
import type { ReactNode } from "react"
import { act, useState } from "react"
import test, { afterEach } from "node:test"

import { db } from "@/lib/db"
import { getSettings } from "@/lib/device-settings"
import type { Thinking } from "@/lib/thinking-level"
import { Composer } from "@/components/composer"
import { DeviceProvider } from "@/components/responsive"
import { EffortChip, EffortPicker, ThinkingMeter } from "@/components/thinking-meter"

import { click, find, mount, until } from "./component-kit.tsx"

const METER = 'button[aria-label^="Effort:"]'
const CARD = '[role="dialog"][aria-label="Effort"]'
const SLIDER = '[role="slider"][aria-label="Effort"]'

afterEach(async () => {
  await db.settings.clear()
})

/** A host that answers `/v1/capabilities`, with or without a run's options, and its General block. */
function host({ options, effort }: { options: boolean; effort?: string }) {
  const asked: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    asked.push(url.pathname)
    const body = url.pathname.endsWith("/v1/capabilities")
      ? {
          features: {
            run_submission: true,
            run_events_sse: true,
            ...(options ? { model_options: true } : {}),
          },
        }
      : url.pathname.endsWith("/general")
        ? {
            general: {
              fields: [
                {
                  key: "agent.reasoning_effort",
                  kind: "pick",
                  section: "",
                  options: ["", "low", "medium", "high", "xhigh"],
                },
              ],
              values: effort ? { "agent.reasoning_effort": effort } : {},
            },
          }
        : {}
    return new Response(JSON.stringify(body), {
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
  return { asked }
}

const box = (tools: ReactNode) => <Composer botName="Hermes" value="" tools={tools} />

const press = (key: string) =>
  act(async () => {
    find(SLIDER)?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    )
  })

test("the meter names the level in effect, and a pick is the chat's own", async () => {
  host({ options: true, effort: "high" })
  let picked: Thinking | undefined
  function ChatBox() {
    const [level, setLevel] = useState<Thinking>()
    return box(
      <EffortChip
        server="http://level.test"
        apiKey="k"
        level={level}
        onPick={(one) => {
          picked = one
          setLevel(one)
        }}
      />,
    )
  }
  await mount(<ChatBox />, async () => {
    await until(() => find(METER) !== null, "the effort meter")
    await until(
      () => /High/.test(find(METER)?.getAttribute("aria-label") ?? ""),
      "the bot's own level, read off its settings",
    )
    assert.equal(find(SLIDER), null, "no slider stands before it is asked for")

    await click(find(METER))
    await until(() => find(SLIDER) !== null, "the slider card above the meter")
    assert.equal(find(SLIDER)?.getAttribute("aria-valuenow"), "4", "the slider starts at High")
    await press("Home")
    await until(() => /None/.test(find(METER)?.getAttribute("aria-label") ?? ""), "None is picked")
    assert.equal(picked, "none")
    await press("ArrowRight")
    await press("ArrowRight")
    await until(() => /Low/.test(find(METER)?.getAttribute("aria-label") ?? ""), "Low is picked")
    assert.equal(picked, "low", "and the chat takes the pick")
    assert.equal("thinking" in (await getSettings()), false, "the device keeps no level of its own")
  })
})

test("a bot that never set a level shows Hermes's own, and picks still ride", async () => {
  host({ options: true })
  await mount(box(<EffortChip server="http://level-plain.test" apiKey="k" />), async () => {
    await until(
      () => /Medium/.test(find(METER)?.getAttribute("aria-label") ?? ""),
      "the level Hermes runs when nothing is set",
    )
  })
})

test("the effort meter keeps its word for wider screens and hides it at very narrow widths", async () => {
  await mount(<ThinkingMeter level="medium" />, async () => {
    const meter = find(METER)
    assert.ok(meter, "the meter is drawn")
    const word = [...meter.querySelectorAll("span")].find((one) => one.textContent === "Medium")
    assert.ok(word, "the level word sits beside the bars")
    assert.ok(word.classList.contains("hidden"), "the word leaves on a very narrow screen")
    assert.ok(word.classList.contains("min-[320px]:inline"), "and returns from 320 px")
    assert.equal(meter.getAttribute("aria-label"), "Effort: Medium", "the name still carries it")
  })
})

test("a host that reads no options draws no meter", async () => {
  host({ options: false })
  await mount(box(<EffortChip server="http://level-off.test" apiKey="k" />), async () => {
    // A beat for the probe to answer, then nothing: the meter is how a host that can't take a level
    // is told apart from one that hasn't answered yet.
    await new Promise((resolve) => setTimeout(resolve, 150))
    assert.equal(find(METER), null, "no meter where the host ignores the field")
  })
})

test("the effort meter stands on the controls' row before a word is typed", async () => {
  host({ options: true, effort: "high" })
  await mount(box(<EffortChip server="http://spread.test" apiKey="k" />), async () => {
    await until(() => find(METER) !== null, "the meter shows in the empty box")
    assert.ok(
      find("[data-slot='composer-controls']")?.contains(find(METER)),
      "on the row under the words",
    )
    assert.equal(document.querySelectorAll(METER).length, 1, "and one meter, not two")
  })
})

test("the effort picker opens a sheet on a phone and a popup on desktop", async () => {
  await mount(
    <DeviceProvider device="phone">
      <Composer
        botName="Hermes"
        value=""
        tools={<EffortPicker level="medium" onPick={() => undefined} />}
      />
    </DeviceProvider>,
    async () => {
      assert.equal(find(METER)?.getAttribute("aria-haspopup"), "dialog", "phone opens a sheet")
      await click(find(METER))
      await until(() => find(SLIDER) !== null, "the sheet renders the slider")
      assert.ok(find(CARD), "in a bottom sheet dialog")
    },
  )
  await mount(
    <DeviceProvider device="desktop">
      <Composer
        botName="Hermes"
        value=""
        tools={<EffortPicker level="medium" onPick={() => undefined} />}
      />
    </DeviceProvider>,
    async () => {
      await click(find(METER))
      await until(() => find(SLIDER) !== null, "the popup renders the slider")
      assert.ok(find(CARD), "in a popover dialog")
    },
  )
})
