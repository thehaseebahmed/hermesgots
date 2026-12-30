/**
 * Settings › Appearance: the Settings row opens the page, the page draws three mode cards and two
 * theme cards, AMOLED and System start pressed, and a press changes each choice and the root.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { ThemeProvider } from "next-themes"
import type { ReactNode } from "react"

import { AppearanceSettings } from "@/components/appearance-settings"
import { click, mount, settle, until } from "./component-kit"
import { SettingsList, SettingsPage } from "@/screens/settings-place"
import { readThemeRecord } from "@/lib/theme"

function withModes(children: ReactNode) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      storageKey="gots-next:test-appearance"
      scriptProps={{ type: "application/json" }}
    >
      {children}
    </ThemeProvider>
  )
}

const buttons = () => [...document.querySelectorAll("button")]
const button = (name: string) => {
  const found = buttons().find((one) => one.textContent?.trim() === name)
  assert.ok(found, `the ${name} card is on screen`)
  return found
}
const pressed = (name: string) => button(name).getAttribute("aria-pressed")

test("Settings lists Appearance with its theme, and the page draws the mode and theme cards", async () => {
  localStorage.clear()
  const opened: string[] = []
  await mount(<SettingsList onOpen={(id) => opened.push(id)} />, async () => {
    await settle()
    const row = buttons().find((one) => one.textContent?.includes("Appearance"))
    assert.ok(row, "the Appearance row is in Settings")
    assert.match(row.textContent ?? "", /AMOLED/, "showing the theme in use")
    await click(row)
    assert.deepEqual(opened, ["appearance"])
  })
  await mount(
    <SettingsPage section="appearance" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await settle()
      assert.match(document.body.textContent ?? "", /Appearance/)
      const heading = document.querySelector("h1")
      assert.equal(heading?.textContent, "Appearance")
      assert.ok(
        heading?.parentElement?.querySelector(':scope > button[aria-label="Back"]'),
        "the title sits in the header bar beside Back",
      )
      assert.equal(document.querySelector('[role="group"][aria-label="Mode"]')?.children.length, 3)
      assert.equal(pressed("Light"), "false")
      assert.equal(pressed("Dark"), "false")
      assert.equal(pressed("System"), "true")
      assert.equal(pressed("AMOLED"), "true", "AMOLED is the default")
      assert.equal(pressed("Catppuccin"), "false")
      assert.match(button("AMOLED").className, /ring-2/, "the chosen card wears the ring")
      const themeRow = document.querySelector('section[aria-label="Theme"] > div')
      assert.equal(themeRow?.children.length, 2, "two theme cards today")
      assert.match(themeRow?.className ?? "", /grid-cols-3/, "the theme cards keep three columns")
      assert.deepEqual(
        [...(themeRow?.children ?? [])].map((one) => one.textContent?.trim()),
        ["AMOLED", "Catppuccin"],
        "the themes stand alphabetically",
      )
    },
  )
})

test("a press on Catppuccin applies the theme and keeps it", async () => {
  localStorage.clear()
  await mount(withModes(<AppearanceSettings />), async () => {
    await settle()
    await click(button("Catppuccin"))
    assert.equal(pressed("Catppuccin"), "true")
    assert.equal(pressed("AMOLED"), "false")
    assert.equal(document.documentElement.dataset.theme, "catppuccin")
    assert.equal(readThemeRecord().value, "catppuccin")
    await click(button("AMOLED"))
    assert.equal(document.documentElement.dataset.theme, "amoled")
    assert.equal(readThemeRecord().value, "amoled")
  })
})

test("a press on a mode card sets the mode and marks that card", async () => {
  localStorage.clear()
  await mount(withModes(<AppearanceSettings />), async () => {
    await settle()
    await click(button("Dark"))
    await until(() => pressed("Dark") === "true", "Dark becomes the chosen mode")
    assert.equal(pressed("System"), "false")
    assert.ok(
      document.documentElement.classList.contains("dark"),
      "next-themes puts dark on the root",
    )
  })
})