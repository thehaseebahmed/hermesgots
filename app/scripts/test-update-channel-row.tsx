/**
 * Settings › Updates (ADR 0311, ADR 0360, ADR 0367): the app's choice between Stable, the releases,
 * and Dev, every merge — shown only while Developer settings is on. The row is the shell's or
 * bridge's answer — none where there's no channel to pick — and a pick goes to the native side
 * before the row says it.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { Toaster, toast } from "sonner"

import { UpdateChannelRow } from "@/components/update-channel-row"
import { DeviceProvider } from "@/components/responsive"
import { db } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import type { UpdateChannel } from "@/lib/updates"
import { click, find, mount, settle, until } from "./component-kit"

afterEach(async () => {
  await db.settings.clear()
})

const trigger = () => find('[aria-label^="Update channel"]')
const checkButton = () => find('[aria-label$="for updates"]')
const option = (words: string) =>
  [...document.querySelectorAll('[role="menuitemradio"]')].find((item) =>
    item.textContent?.startsWith(words),
  ) ?? null
const radio = (words: string) =>
  [...document.querySelectorAll('[role="radio"]')].find((item) =>
    item.textContent?.startsWith(words),
  ) ?? null
const developerOn = () => saveSettings({ developer: true })

test("no channel, no row: a browser or a Mac build that doesn't update itself", async () => {
  await mount(
    <UpdateChannelRow read={async () => undefined} write={async () => undefined} />,
    async () => {
      await settle()
      assert.equal(trigger(), null)
      assert.equal(checkButton(), null)
    },
  )
})

test("without Developer settings the row says the subtitle and draws no channel picker", async () => {
  await mount(
    <UpdateChannelRow read={async () => "latest"} write={async () => undefined} />,
    async () => {
      await until(() => checkButton() !== null, "the check button")
      const text = document.body.textContent ?? ""
      assert.ok(text.includes("Check & install app updates"))
      assert.ok(!text.includes("Which builds this phone installs"))
      assert.equal(trigger(), null, "the channel picker is hidden, even with a stored Dev")
      assert.equal(find('[role="dialog"][aria-label="Update channel"]'), null)
    },
  )
})

test("Developer settings brings the channel picker back with the stored channel", async () => {
  await developerOn()
  await mount(
    <UpdateChannelRow read={async () => "latest"} write={async () => undefined} />,
    async () => {
      await until(() => trigger() !== null, "the channel trigger")
      assert.equal(trigger()?.textContent, "Dev")
    },
  )
})

test("on a phone the channel trigger raises a bottom sheet, and a pick reaches the shell", async () => {
  await developerOn()
  const picked: UpdateChannel[] = []
  const read = async () => "stable" as const
  const write = async (channel: UpdateChannel) => {
    picked.push(channel)
  }
  await mount(<UpdateChannelRow read={read} write={write} />, async () => {
    await until(() => trigger() !== null, "the channel trigger")
    assert.equal(trigger()?.textContent, "Stable")
    assert.equal(
      trigger()?.getAttribute("aria-label"),
      "Update channel: Stable",
      "named with its pick",
    )
    assert.equal(trigger()?.getAttribute("aria-haspopup"), "dialog", "the phone opens a sheet")
    assert.equal(
      find('[role="dialog"][aria-label="Update channel"]'),
      null,
      "shut before the press",
    )
    await click(trigger())
    await until(
      () => find('[role="dialog"][aria-label="Update channel"]') !== null,
      "the channel sheet",
    )
    const sheet = find('[role="dialog"][aria-label="Update channel"]')
    assert.ok(sheet?.classList.contains("m-sheet"), "it rises from the phone's bottom edge")
    assert.equal(option("Dev"), null, "no dropdown menu on a phone")
    const radios = [...document.querySelectorAll('[role="radiogroup"] [role="radio"]')]
    assert.equal(radios.length, 2, "Stable and Dev as radio rows")
    assert.equal(radios[0].getAttribute("aria-checked"), "true", "the current channel is ticked")
    await click(radio("Dev"))
    await until(() => trigger()?.textContent === "Dev", "the new value")
    assert.deepEqual(picked, ["latest"])
    assert.equal(trigger()?.getAttribute("aria-label"), "Update channel: Dev")
    await until(
      () => find('[role="dialog"][aria-label="Update channel"]') === null,
      "the sheet closes on a pick",
    )
  })
})

for (const device of ["tablet", "desktop"] as const)
  test(`on a ${device} the channel trigger keeps its dropdown, and a pick reaches the shell`, async () => {
    await developerOn()
    const picked: UpdateChannel[] = []
    const read = async () => "stable" as const
    const write = async (channel: UpdateChannel) => {
      picked.push(channel)
    }
    await mount(
      <DeviceProvider device={device}>
        <UpdateChannelRow read={read} write={write} />
      </DeviceProvider>,
      async () => {
        await until(() => trigger() !== null, "the channel trigger")
        assert.equal(trigger()?.textContent, "Stable")
        assert.equal(trigger()?.getAttribute("aria-haspopup"), "menu", "a wide screen drops a menu")
        await click(trigger())
        await until(() => option("Dev") !== null, "the channel menu")
        await click(option("Dev"))
        await until(() => trigger()?.textContent === "Dev", "the new value")
        assert.deepEqual(picked, ["latest"])
        assert.equal(trigger()?.getAttribute("aria-label"), "Update channel: Dev")
      },
    )
  })

test("the check button asks the shell once, and is busy until it answers", async () => {
  let checks = 0
  let answer: (version: string | undefined) => void = () => undefined
  const check = () => {
    checks += 1
    return new Promise<string | undefined>((resolve) => {
      answer = resolve
    })
  }
  const button = () => find('[aria-label$="for updates"]')
  await mount(
    <UpdateChannelRow read={async () => "latest"} write={async () => undefined} check={check} />,
    async () => {
      await until(() => button() !== null, "the check button")
      assert.equal(button()?.getAttribute("aria-label"), "Check for updates")
      await click(button())
      await until(() => button()?.getAttribute("aria-busy") === "true", "checking")
      assert.equal(button()?.getAttribute("aria-label"), "Checking for updates")
      await click(button())
      assert.equal(checks, 1, "a second press while checking starts no second check")
      answer(undefined)
      await until(() => button()?.getAttribute("aria-busy") === "false", "the check's end")
      await click(button())
      assert.equal(checks, 2, "a check after the last one ended runs")
      answer("0.2.0")
    },
  )
})

test("a check says Up to date, or that it couldn't check", async () => {
  const said = () =>
    toast.getHistory().flatMap((one) => ("title" in one ? [String(one.title)] : []))
  const button = () => find('[aria-label$="for updates"]')
  let outcome: () => Promise<string | undefined> = async () => undefined
  await mount(
    <>
      <UpdateChannelRow
        read={async () => "stable"}
        write={async () => undefined}
        check={() => outcome()}
      />
      <Toaster />
    </>,
    async () => {
      await until(() => button() !== null, "the check button")
      await click(button())
      await until(() => said().includes("Up to date"), "Up to date")
      outcome = async () => {
        throw new Error("offline")
      }
      await click(button())
      await until(() => said().includes("Couldn't check for updates"), "the failure")
      outcome = async () => "0.2.0"
      const before = said().length
      await click(button())
      await until(() => button()?.getAttribute("aria-busy") === "false", "the check's end")
      await settle()
      assert.equal(said().length, before, "an install says nothing: the shell asks to restart")
    },
  )
})
