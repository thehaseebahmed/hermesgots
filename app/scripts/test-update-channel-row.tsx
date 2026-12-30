/**
 * Settings › Updates (ADR 0311, ADR 0360): the app's choice between Stable, the releases, and
 * Latest, every merge. The row is the shell's or bridge's answer — none where there's no channel to
 * pick — and a pick goes to the native side before the row says it.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { Toaster, toast } from "sonner"

import { UpdateChannelRow } from "@/components/update-channel-row"
import type { UpdateChannel } from "@/lib/updates"
import { click, find, mount, settle, until } from "./component-kit"

const trigger = () => find('[aria-label^="Update channel"]')
const option = (words: string) =>
  [...document.querySelectorAll('[role="menuitemradio"]')].find((item) =>
    item.textContent?.startsWith(words),
  ) ?? null

test("no channel, no row: a browser or a Mac build that doesn't update itself", async () => {
  await mount(
    <UpdateChannelRow read={async () => undefined} write={async () => undefined} />,
    async () => {
      await settle()
      assert.equal(trigger(), null)
    },
  )
})

test("on a phone the row says which builds this phone installs", async () => {
  await mount(
    <UpdateChannelRow read={async () => "stable"} write={async () => undefined} phone />,
    async () => {
      await until(() => trigger() !== null, "the channel dropdown")
      const text = document.body.textContent ?? ""
      assert.ok(text.includes("Which builds this phone installs"))
      assert.ok(!text.includes("Which builds this Mac installs"))
    },
  )
})

test("the row's dropdown says the channel, and a pick reaches the shell", async () => {
  const picked: UpdateChannel[] = []
  const read = async () => "stable" as const
  const write = async (channel: UpdateChannel) => {
    picked.push(channel)
  }
  await mount(<UpdateChannelRow read={read} write={write} />, async () => {
    await until(() => trigger() !== null, "the channel dropdown")
    assert.equal(trigger()?.textContent, "Stable")
    assert.equal(
      trigger()?.getAttribute("aria-label"),
      "Update channel: Stable",
      "named with its pick",
    )
    await click(trigger())
    await until(() => option("Latest") !== null, "the channel menu")
    await click(option("Latest"))
    await until(() => trigger()?.textContent === "Latest", "the new value")
    assert.deepEqual(picked, ["latest"])
    assert.equal(trigger()?.getAttribute("aria-label"), "Update channel: Latest")
  })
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
