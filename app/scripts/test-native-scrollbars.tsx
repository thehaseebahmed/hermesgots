/**
 * jsdom has no layout, so this tier pins the marker and the words each strip wears; the widths the
 * browser draws are its own check (ADR 0019).
 */
import "./android-bridge.ts"
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"

import { markNativeScrollbars } from "@/lib/platform"

const { Chip, ChipRow } = await import("@/components/chip")
const { ConversationList } = await import("@/components/conversation-list")
const { botProfile, find, json, mount, seedSettings, settle, until } =
  await import("./component-kit.tsx")
const { db } = await import("@/lib/db")

/** The bridge a browser has no trace of: with it gone, `Capacitor` answers `web`. */
const withBrowser = <T,>(body: () => T): T => {
  const bridge = (globalThis as { androidBridge?: unknown }).androidBridge
  delete (globalThis as { androidBridge?: unknown }).androidBridge
  try {
    return body()
  } finally {
    ;(globalThis as { androidBridge?: unknown }).androidBridge = bridge
  }
}

test("a native boot marks the document, and a browser leaves it unmarked", (t) => {
  t.after(() => document.documentElement.removeAttribute("data-native"))
  markNativeScrollbars()
  assert.ok(document.documentElement.hasAttribute("data-native"), "the Android app marks the page")
  document.documentElement.removeAttribute("data-native")
  withBrowser(() => markNativeScrollbars())
  assert.equal(
    document.documentElement.hasAttribute("data-native"),
    false,
    "a browser keeps the bar the app draws",
  )
})

test("a strip of pills wears the one word that hides its bar in every engine", async () => {
  await mount(
    <ChipRow label="Filter chats">
      <Chip active onClick={() => {}}>
        All
      </Chip>
    </ChipRow>,
    async () => {
      const strip = find('[role="group"][aria-label="Filter chats"]')
      assert.ok(strip?.className.includes("no-scrollbar"), "the strip says no-scrollbar")
    },
  )
})

test("the sidebar's stacked pill rows draw no bar", async () => {
  await seedSettings({ onboarded: true, legacyChat: true })
  await db.profiles.clear()
  await db.profiles.bulkPut([botProfile("tests", { name: "Tests", hermesProfile: "tests" })])
  await settle()
  globalThis.fetch = (async (input: RequestInfo | URL) =>
    new URL(String(input)).pathname.endsWith("/plugins/gots/info")
      ? json({ name: "gots", features: ["chats"] })
      : new URL(String(input)).pathname.endsWith("/plugins/gots/chats")
        ? json({ object: "gots.chats", chats: {} })
        : json({})) as typeof fetch
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(find('nav[aria-label="Main"]')), "the sidebar")
      const scroller = find('nav[aria-label="Main"]')?.parentElement
      assert.ok(scroller?.className.includes("no-scrollbar"), "the rows scroll with no bar")
    },
  )
})
