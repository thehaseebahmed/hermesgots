/**
 * Settings' foot: the app version and build time sit under the list as a button, so a reader can
 * say which build the device runs and five quick taps can reveal Developer settings.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { SettingsList } from "@/screens/settings-place"
import { find, mount, settle } from "./component-kit"

const VERSION = "Gots v0.0.0 · test"

test("the settings list carries the build at its foot, as a card", async () => {
  await mount(<SettingsList onOpen={() => undefined} />, async () => {
    await settle()
    const list = find('section[aria-label="Settings"]')
    assert.ok(list, "the settings list is drawn")
    const foot = list.nextElementSibling
    assert.equal(foot?.tagName, "BUTTON", "the version sits at the foot of the list as a button")
    assert.ok(foot.textContent?.includes(VERSION), "naming this build")
    assert.match(foot.textContent ?? "", /Built /, "with the build time under it")
  })
})
