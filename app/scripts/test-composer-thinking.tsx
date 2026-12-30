/**
 * How hard the bot thinks, from the composer: the chip beside +, the ladder above it, and the level
 * in effect. The chip always names a level — the bot's own until the chat or code session picks
 * one — and a host that doesn't read a run's options draws no chip, since a control that changes
 * nothing is worse than no control (ADR 0351).
 */
import assert from "node:assert/strict"
import type { ReactNode } from "react"
import { useState } from "react"
import test, { afterEach } from "node:test"

import { db } from "@/lib/db"
import { getSettings } from "@/lib/device-settings"
import type { Thinking } from "@/lib/thinking-level"
import { Composer } from "@/components/composer"
import { DeviceProvider } from "@/components/responsive"
import { ThinkingChip, ThinkingPicker } from "@/components/thinking-chip"

import { click, find, mount, until } from "./component-kit.tsx"

const CHIP = 'button[aria-label^="How hard it thinks"]'
const ROW = '[role="menuitemradio"]'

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

const box = (chip: ReactNode) => <Composer botName="Hermes" value="" tools={chip} />

test("the chip names the level in effect, and a pick is the chat's own", async () => {
  host({ options: true, effort: "high" })
  let picked: Thinking | undefined
  function ChatBox() {
    const [level, setLevel] = useState<Thinking>()
    return box(
      <ThinkingChip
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
    await until(() => find(CHIP) !== null, "the thinking chip")
    await until(
      () => /High/.test(find(CHIP)?.getAttribute("aria-label") ?? ""),
      "the bot's own level, read off its settings",
    )
    assert.equal(find(ROW), null, "no list stands before it is asked for")

    await click(find(CHIP))
    await until(() => find(ROW) !== null, "the ladder above the chip")
    const rows = [...document.querySelectorAll(ROW)]
    assert.equal(rows.length, 8, "eight levels, and no row that means the bot's own")
    assert.equal(
      rows.filter((one) => one.getAttribute("aria-checked") === "true").length,
      1,
      "one level is ticked",
    )
    assert.match(
      rows.find((one) => one.getAttribute("aria-checked") === "true")?.textContent ?? "",
      /^High/,
      "and it is the one in effect",
    )

    const low = rows.find((one) => (one.textContent ?? "").startsWith("Low"))
    assert.ok(low, "Low is one of them")
    await click(low ?? null)
    await until(
      () => /Low/.test(find(CHIP)?.getAttribute("aria-label") ?? ""),
      "the chip to name the pick",
    )
    assert.equal(picked, "low", "and the chat to take the pick")
    assert.equal("thinking" in (await getSettings()), false, "the device keeps no level of its own")
  })
})

test("a bot that never set a level shows Hermes's own, and picks still ride", async () => {
  host({ options: true })
  await mount(box(<ThinkingChip server="http://level-plain.test" apiKey="k" />), async () => {
    await until(
      () => /Medium/.test(find(CHIP)?.getAttribute("aria-label") ?? ""),
      "the level Hermes runs when nothing is set",
    )
  })
})

test("a host that reads no options draws no chip", async () => {
  host({ options: false })
  await mount(box(<ThinkingChip server="http://level-off.test" apiKey="k" />), async () => {
    // A beat for the probe to answer, then nothing: the chip is how a host that can't take a level
    // is told apart from one that hasn't answered yet.
    await new Promise((resolve) => setTimeout(resolve, 150))
    assert.equal(find(CHIP), null, "no chip where the host ignores the field")
  })
})

test("the level chip stands on the controls' row before a word is typed", async () => {
  host({ options: true, effort: "high" })
  await mount(
    <Composer botName="Hermes" value="" tools={<ThinkingChip server="http://spread.test" apiKey="k" />} />,
    async () => {
      await until(() => find(CHIP) !== null, "the chip shows in the empty box")
      assert.ok(
        find("[data-slot='composer-controls']")?.contains(find(CHIP)),
        "on the row under the words",
      )
      assert.equal(document.querySelectorAll(CHIP).length, 1, "and one chip, not two")
    },
  )
})

test("the thinking picker opens a bottom sheet on a phone and a dropdown on desktop", async () => {
  await mount(
    <DeviceProvider device="phone">
      <Composer botName="Hermes" value="" tools={<ThinkingPicker level="medium" onPick={() => undefined} />} />
    </DeviceProvider>,
    async () => {
      assert.equal(find(CHIP)?.getAttribute("aria-haspopup"), "dialog", "phone opens a sheet")
      await click(find(CHIP))
      await until(() => find(ROW) !== null, "the sheet renders the levels")
      assert.ok(find('[role="dialog"][aria-label="How hard it thinks"]'), "in a bottom sheet dialog")
    },
  )
  await mount(
    <DeviceProvider device="desktop">
      <Composer botName="Hermes" value="" tools={<ThinkingPicker level="medium" onPick={() => undefined} />} />
    </DeviceProvider>,
    async () => {
      assert.equal(find(CHIP)?.getAttribute("aria-haspopup"), "menu", "desktop opens a dropdown")
      await click(find(CHIP))
      await until(() => find(ROW) !== null, "the dropdown renders the levels")
      assert.equal(find('[role="dialog"]'), null, "no dialog on desktop")
    },
  )
})
