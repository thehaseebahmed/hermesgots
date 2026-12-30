/**
 * A host's settings page as it draws a read: a long pick searched down to what matches, and a key
 * the host opens only at start saying so under its pick and its edit.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import { HostSettingsView } from "@/components/host-settings"
import type { GeneralSettings } from "@/lib/general-settings"
import { click, find, mount, settle } from "./component-kit"

const BLOCK: GeneralSettings = {
  fields: [
    {
      key: "timezone",
      kind: "pick",
      section: "",
      searchable: true,
      restart: true,
      options: ["Europe/Amsterdam", "Europe/London", "Asia/Karachi"],
    },
    { key: "max_concurrent_sessions", kind: "number", section: "", restart: true },
  ],
  values: { timezone: "Europe/Amsterdam", max_concurrent_sessions: 8 },
  defaults: { max_concurrent_sessions: 4 },
}

const RESTART = "Applies when its Hermes restarts."

async function typeInto(input: Element | null, text: string) {
  assert.ok(input instanceof HTMLInputElement, "the field is on screen")
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

const radios = () =>
  [...document.querySelectorAll('[role="radio"]')].map((one) => one.textContent ?? "")

test("a long pick is searched, and Host default leaves while the words narrow it", async () => {
  const wrote: unknown[] = []
  await mount(
    <HostSettingsView
      name="Hermes"
      title="General"
      read={{ state: "read", block: BLOCK }}
      opened="timezone"
      onWrite={async (key, value) => {
        wrote.push([key, value])
        return true
      }}
      onRetry={() => undefined}
    />,
    async () => {
      await settle()
      assert.equal(radios().length, 4, "Host default and every option")
      assert.match(document.body.textContent ?? "", new RegExp(RESTART))
      await typeInto(find('[role="dialog"] input'), "europe")
      assert.equal(radios().length, 2, "only what matches")
      assert.ok(!radios().some((one) => one.includes("Host default")))
      await typeInto(find('[role="dialog"] input'), "mars")
      assert.equal(radios().length, 0)
      assert.match(document.body.textContent ?? "", /Nothing matches\./)
      await typeInto(find('[role="dialog"] input'), "karachi")
      await click(find('[role="radio"]'))
      assert.deepEqual(wrote, [["timezone", "Asia/Karachi"]])
    },
  )
})

test("an edit says the host opens the key at start, apart from a wrong number", async () => {
  await mount(
    <HostSettingsView
      name="Hermes"
      title="General"
      read={{ state: "read", block: BLOCK }}
      opened="max_concurrent_sessions"
      onWrite={async () => true}
      onRetry={() => undefined}
    />,
    async () => {
      await settle()
      assert.match(document.body.textContent ?? "", new RegExp(RESTART))
      await typeInto(find('[role="dialog"] input'), "lots")
      await act(async () => {
        find('[role="dialog"] form')?.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        )
      })
      assert.equal(find('[role="alert"]')?.textContent, "That isn’t a number.")
      assert.match(document.body.textContent ?? "", new RegExp(RESTART), "both lines show")
    },
  )
})
