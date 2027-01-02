/**
 * Settings › Developer: five quick taps on the version reveal it. Its Labs group holds the
 * Workflows feature flag, its Dictation group holds the
 * Smart Cleanup switch, its Composer group holds the Model selector switch, and its External
 * agents group holds the OpenAI & Anthropic agents switch.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"

import { db } from "@/lib/db"
import { getSettings, saveSettings } from "@/lib/device-settings"
import { DeveloperSettings } from "@/components/developer-settings"
import { SettingsList, SettingsPage } from "@/screens/settings-place"
import { click, find, mount, settle, until } from "./component-kit"

afterEach(async () => {
  await db.settings.clear()
})

const versionButton = () =>
  [...document.querySelectorAll("button")].find((one) => one.textContent?.includes("Gots v"))

const buttonNamed = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (one) => one.getAttribute("aria-label") === name || one.textContent?.trim() === name,
  )

const workflowSwitch = () => document.querySelector('[role="switch"][aria-label="Workflows"]')
const smartSwitch = () => document.querySelector('[role="switch"][aria-label="Smart Cleanup"]')
const modelSwitch = () => document.querySelector('[role="switch"][aria-label="Model selector"]')
const agentsSwitch = () =>
  document.querySelector('[role="switch"][aria-label="OpenAI & Anthropic agents"]')

test("four taps on the version reveal nothing, and the fifth unlocks Developer", async () => {
  const opened: string[] = []
  await mount(<SettingsList onOpen={(id) => opened.push(id)} />, async () => {
    await settle()
    assert.equal(buttonNamed("Developer"), undefined, "Developer is hidden on a fresh device")
    for (let tap = 0; tap < 4; tap++) await click(versionButton() ?? null)
    await settle()
    assert.equal(buttonNamed("Developer"), undefined, "four taps are not enough")
    await click(versionButton() ?? null)
    await until(() => Boolean(buttonNamed("Developer")), "the fifth tap reveals Developer")
  })
  const stored = await getSettings()
  assert.equal(stored.developer, true, "the unlock is kept on this device")
})

test("Developer is its own group at the end of Settings, above the version", async () => {
  await saveSettings({ developer: true })
  const opened: string[] = []
  await mount(<SettingsList onOpen={(id) => opened.push(id)} />, async () => {
    await until(() => Boolean(buttonNamed("Developer")), "the unlocked card lists Developer")
    const list = find('section[aria-label="Settings"]')
    assert.ok(list, "the settings card is drawn")
    assert.equal(list.querySelector("button[aria-label='Developer']"), null)
    const developer = [...(list.parentElement?.querySelectorAll("section") ?? [])].find((one) =>
      one.textContent?.includes("Developer"),
    )
    assert.ok(developer, "Developer stands in its own section")
    assert.ok(list.compareDocumentPosition(developer) & Node.DOCUMENT_POSITION_FOLLOWING)
    const foot = versionButton()
    assert.ok(foot?.textContent?.includes("Gots v"), "the version stays at the foot")
    if (!foot) return
    assert.ok(developer.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING)
    await click(buttonNamed("Developer") ?? null)
    assert.deepEqual(opened, ["developer"])
  })
})

test("the Developer page opens with Labs, whose Workflows switch writes its key and reads it back", async () => {
  await saveSettings({ developer: true })
  await mount(
    <SettingsPage section="developer" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(() => Boolean(workflowSwitch()), "the Workflows switch draws")
      const groups = [...document.querySelectorAll("h3")].map((one) => one.textContent)
      assert.equal(groups[0], "Labs", "Labs is the first group")
      assert.equal(workflowSwitch()?.getAttribute("aria-checked"), "false", "Workflows starts off")
      await click(workflowSwitch())
      await until(() => workflowSwitch()?.getAttribute("aria-checked") === "true", "Workflows turns on")
    },
  )
  assert.equal((await getSettings()).workflows, true, "the switch writes the workflows key")
  await mount(
    <SettingsPage section="developer" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(() => workflowSwitch()?.getAttribute("aria-checked") === "true", "a fresh mount reads Workflows on")
    },
  )
})

test("the Developer page has its Dictation group and the switch writes the key and reads it back", async () => {
  await saveSettings({ developer: true })
  await mount(
    <SettingsPage section="developer" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(() => document.querySelector("h1")?.textContent === "Developer", "the page opens")
      await until(() => Boolean(smartSwitch()), "the Smart Cleanup switch draws")
      const group = [...document.querySelectorAll("h3")].find(
        (one) => one.textContent === "Dictation",
      )
      assert.ok(group, "the Dictation group draws")
      assert.equal(smartSwitch()?.getAttribute("aria-checked"), "false", "Smart Cleanup starts off")
      await click(smartSwitch())
      await until(
        () => smartSwitch()?.getAttribute("aria-checked") === "true",
        "the switch turns on",
      )
    },
  )
  assert.equal((await getSettings()).smartCleanup, true, "the switch writes the stored key")
  await mount(
    <SettingsPage section="developer" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(
        () => smartSwitch()?.getAttribute("aria-checked") === "true",
        "a fresh mount reads the switch back on",
      )
    },
  )
})

test("the Developer page's Composer group holds the Model selector switch and writes its key", async () => {
  await saveSettings({ developer: true })
  await mount(
    <SettingsPage section="developer" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(() => Boolean(modelSwitch()), "the Model selector switch draws")
      const group = [...document.querySelectorAll("h3")].find(
        (one) => one.textContent === "Composer",
      )
      assert.ok(group, "the second group is called Composer")
      assert.equal(modelSwitch()?.getAttribute("aria-checked"), "false", "it starts off")
      await click(modelSwitch())
      await until(
        () => modelSwitch()?.getAttribute("aria-checked") === "true",
        "the switch turns on",
      )
    },
  )
  assert.equal((await getSettings()).composerModelPicker, true, "the switch writes the stored key")
  await mount(
    <SettingsPage section="developer" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(
        () => modelSwitch()?.getAttribute("aria-checked") === "true",
        "a fresh mount reads the switch back on",
      )
    },
  )
})

test("the Developer page's External agents switch writes the key and reads it back", async () => {
  await saveSettings({ developer: true })
  await mount(
    <SettingsPage section="developer" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(() => document.querySelector("h1")?.textContent === "Developer", "the page opens")
      await until(() => Boolean(agentsSwitch()), "the OpenAI & Anthropic agents switch draws")
      const group = [...document.querySelectorAll("h3")].find(
        (one) => one.textContent === "External agents",
      )
      assert.ok(group, "the third group is called External agents")
      assert.equal(
        agentsSwitch()?.getAttribute("aria-checked"),
        "false",
        "OpenAI & Anthropic agents start off",
      )
      await click(agentsSwitch())
      await until(
        () => agentsSwitch()?.getAttribute("aria-checked") === "true",
        "the switch turns on",
      )
    },
  )
  assert.equal(
    (await getSettings()).openaiAnthropicAgents,
    true,
    "the switch writes the stored key",
  )
  await mount(
    <SettingsPage section="developer" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(
        () => agentsSwitch()?.getAttribute("aria-checked") === "true",
        "a fresh mount reads the switch back on",
      )
    },
  )
})

test("the Developer page's Kimi WebBridge switch starts off and writes its key", async () => {
  await saveSettings({ developer: true })
  const bridge = () => document.querySelector('[role="switch"][aria-label="Kimi WebBridge"]')
  await mount(
    <SettingsPage section="developer" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(() => bridge()?.getAttribute("aria-checked") === "false", "it starts off")
      await click(bridge())
      await until(() => bridge()?.getAttribute("aria-checked") === "true", "it turns on")
    },
  )
  assert.equal((await getSettings()).kimiWebBridge, true)
})

test("a typed Developer address stays on Settings until Developer is unlocked", async () => {
  await mount(
    <SettingsPage section="developer" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(
        () => document.querySelector("h1")?.textContent === "Settings",
        "the locked address draws Settings",
      )
      assert.equal(smartSwitch(), null, "the locked Developer page draws no switch")
    },
  )
})

test("where the device runs Smart, with Smart Cleanup on, Smart model picks the engine behind Smart", async () => {
  const picked: string[] = []
  const row = () =>
    buttonNamed("Smart model") ??
    [...document.querySelectorAll("button")].find((one) =>
      one.textContent?.startsWith("Smart model"),
    )
  await mount(
    <DeveloperSettings
      settings={{ developer: true, smartCleanup: true, smartEngine: "muesli" }}
      onSmartCleanup={() => undefined}
      onWorkflows={() => undefined}
      smartEngines
      onSmartEngine={(engine) => picked.push(engine)}
      onComposerModelPicker={() => undefined}
      onOpenaiAnthropicAgents={() => undefined}
      onKimiWebBridge={() => undefined}
    />,
    async () => {
      await until(() => Boolean(row()), "the Smart model row draws")
      assert.ok(
        row()?.textContent?.includes("Muesli Cleanup 0.8B"),
        "the row shows the stored engine",
      )
      await click(row() ?? null)
      await until(
        () =>
          [...document.querySelectorAll("button")].some((one) =>
            one.textContent?.includes("Emberon-2 350M"),
          ),
        "the sheet lists the engines",
      )
      const chosen = [...document.querySelectorAll('button[aria-pressed="true"]')]
      assert.equal(chosen.length, 1)
      assert.ok(chosen[0]?.textContent?.includes("Muesli"), "the stored engine is the chosen one")
      const emberon = [...document.querySelectorAll("button")].find((one) =>
        one.textContent?.includes("Emberon-2 350M"),
      )
      assert.ok(emberon?.textContent?.includes("0.2 GB"), "each engine names its size")
      await click(emberon ?? null)
      assert.deepEqual(picked, ["emberon"])
    },
  )
})

test("Smart model hides in a browser and while Smart Cleanup is off", async () => {
  for (const [settings, phone] of [
    [{ developer: true, smartCleanup: true }, false],
    [{ developer: true, smartCleanup: false }, true],
  ] as const) {
    await mount(
      <DeveloperSettings
        settings={settings}
        onSmartCleanup={() => undefined}
        onWorkflows={() => undefined}
        smartEngines={phone}
        onSmartEngine={() => undefined}
        onComposerModelPicker={() => undefined}
        onOpenaiAnthropicAgents={() => undefined}
        onKimiWebBridge={() => undefined}
      />,
      async () => {
        await until(() => Boolean(smartSwitch()), "the panel draws")
        assert.equal(
          [...document.querySelectorAll("button")].some((one) =>
            one.textContent?.startsWith("Smart model"),
          ),
          false,
        )
      },
    )
  }
})
