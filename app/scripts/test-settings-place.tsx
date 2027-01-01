/**
 * Settings' foot: the app version and build time sit under the list as a button, so a reader can
 * say which build the device runs and five quick taps can reveal Developer settings.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { pressTarget } from "@/lib/press"
import { SettingsList } from "@/screens/settings-place"
import { find, mount, settle } from "./component-kit"

const VERSION = "Gots v0.0.0 · test"

const versionButton = () =>
  [...document.querySelectorAll("button")].find((one) => one.textContent?.includes(VERSION))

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

test("the Settings version taps without a press layer or a sound", async () => {
  await mount(<SettingsList onOpen={() => undefined} />, async () => {
    await settle()
    const foot = versionButton()
    assert.ok(foot, "the version is on screen")
    assert.equal(pressTarget(foot), undefined, "a tap on the version lights nothing")
    assert.equal(foot.getAttribute("data-sound"), "none", "a tap on the version sounds nothing")
  })
})
