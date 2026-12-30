/**
 * Settings › Notifications' Notification Categories row and page: on ntfy the renamed row opens the
 * app's own screen of feature groups and category toggles, and a toggle writes the device setting.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { click, mount, settle, until } from "./component-kit"

// Make the app's own platform check read this webview as Android before its modules load, with a
// Firebase build so both Delivery transports are offered.
;(globalThis as { androidBridge?: Record<string, never> }).androidBridge = {}
;(globalThis as { __HERMES_ENV__?: Record<string, unknown> }).__HERMES_ENV__!.VITE_FIREBASE = "1"
const nativeCalls: [string, string][] = []
;(globalThis as { Capacitor?: unknown }).Capacitor = {
  Plugins: {},
  PluginHeaders: [
    {
      name: "App",
      methods: [
        { name: "addListener", rtype: "promise" },
        { name: "removeListener", rtype: "promise" },
      ],
    },
    { name: "NotificationSettings", methods: [{ name: "open", rtype: "promise" }] },
  ],
  nativePromise: async (plugin: string, method: string) => {
    nativeCalls.push([plugin, method])
    return {}
  },
}

test("the Notification Categories row opens the app's page on ntfy", async () => {
  const { db } = await import("@/lib/db")
  const { saveSettings } = await import("@/lib/device-settings")
  const { SettingsPage } = await import("@/screens/settings-place")
  await db.settings.clear()
  await saveSettings({ pushTransport: "ntfy", ntfyOn: false })
  const opened: string[] = []
  try {
    await mount(
      <SettingsPage
        section="notifications"
        onOpen={(id: string) => opened.push(id)}
        onBack={() => undefined}
      />,
      async () => {
        await settle()
        await until(
          () =>
            [...document.querySelectorAll("button")].some((one) =>
              one.textContent?.includes("Notification Categories"),
            ),
          "the Notification Categories row draws",
        )
        const text = document.body.textContent ?? ""
        assert.doesNotMatch(text, /Kinds of notification/, "the old name is gone")
        assert.doesNotMatch(text, /Questions and approvals/, "categories are behind the row")
        const row = [...document.querySelectorAll("button")].find((one) =>
          one.textContent?.includes("Notification Categories"),
        )
        assert.ok(row, "the row is a button")
        if (!row) return
        assert.match(row.textContent ?? "", /Notification Categories/)
        await click(row)
        assert.deepEqual(opened, ["notification-categories"])
      },
    )
  } finally {
    await db.settings.clear()
  }
})

test("the Notification Categories row redirects to Android's settings on Firebase", async () => {
  const { db } = await import("@/lib/db")
  const { setAccount } = await import("@/lib/account-state")
  const { saveSettings } = await import("@/lib/device-settings")
  const { SettingsPage } = await import("@/screens/settings-place")
  setAccount({ status: "signed-in", accountId: "acc-1", user: {} as never })
  await db.settings.clear()
  await saveSettings({
    pushTransport: "firebase",
    fcm: { device: "phone", on: false },
    ntfyOn: false,
  })
  nativeCalls.length = 0
  try {
    await mount(
      <SettingsPage section="notifications" onOpen={() => undefined} onBack={() => undefined} />,
      async () => {
        await settle()
        await until(
          () =>
            [...document.querySelectorAll("button")].some((one) =>
              one.textContent?.includes("Notification Categories"),
            ),
          "the Notification Categories row draws",
        )
        const row = [...document.querySelectorAll("button")].find((one) =>
          one.textContent?.includes("Notification Categories"),
        )
        assert.ok(row, "the row is a button")
        if (!row) return
        assert.match(row.textContent ?? "", /In your phone's settings/)
        await click(row)
        await until(
          () =>
            nativeCalls.some(
              ([plugin, method]) => plugin === "NotificationSettings" && method === "open",
            ),
          "tapping the row opens Android's notification settings",
        )
      },
    )
  } finally {
    setAccount({ status: "loading" })
    await db.settings.clear()
  }
})

test("the Notification Categories page lists the groups and its toggles write", async () => {
  const { db } = await import("@/lib/db")
  const { getSettings, saveSettings } = await import("@/lib/device-settings")
  const { SettingsPage } = await import("@/screens/settings-place")
  await db.settings.clear()
  await saveSettings({ pushTransport: "ntfy", ntfyOn: false })
  try {
    await mount(
      <SettingsPage
        section="notification-categories"
        onOpen={() => undefined}
        onBack={() => undefined}
      />,
      async () => {
        await settle()
        await until(
          () => document.querySelector("h1")?.textContent === "Notification Categories",
          "the page opens",
        )
        assert.deepEqual(
          [...document.querySelectorAll("h3")].map((one) => one.textContent),
          ["Threads", "Code", "Routines", "Research"],
          "the feature groups are the settings groups",
        )
        assert.match(
          document.body.textContent ?? "",
          /4 of 4 on/,
          "the Threads group counts its on rows",
        )
        const toggle = () => document.querySelector('[role="switch"][aria-label="Routine ran"]')
        assert.ok(toggle(), "a category row carries a setting toggle")
        assert.equal(toggle()?.getAttribute("aria-checked"), "true")
        await click(toggle())
        await until(
          () => toggle()?.getAttribute("aria-checked") === "false",
          "the toggle turns off",
        )
        assert.equal(
          (await getSettings()).pushCategories?.routine_message,
          false,
          "the toggle writes the device category setting",
        )
      },
    )
  } finally {
    await db.settings.clear()
  }
})
