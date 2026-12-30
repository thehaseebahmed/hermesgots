/**
 * A bot's addresses as data: its profile leads, its settings pages are Advanced's, and every one of
 * them is built by one rule rather than typed by a screen.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  ADVANCED_SEGMENT,
  botAdvancedPath,
  botMainPath,
  botPath,
  botProfileTabPath,
  BOT_PAGES,
  botTabPath,
  profileTabOf,
  PROFILE_TABS,
} from "../src/lib/bot-tabs.ts"

test("a bot's own address is its profile", () => {
  assert.equal(botPath("bot-1"), "/settings/bots/bot-1")
  assert.equal(botMainPath("bot-1"), "/b/bot-1", "and its chat is the bot's own root")
})

test("a page's address hangs off the bot's, at the segment the page has always had", () => {
  assert.equal(botTabPath("bot-1", "general"), "/settings/bots/bot-1/general")
  assert.equal(botTabPath("bot-1", "speech-to-text"), "/settings/bots/bot-1/speech-to-text")
})

test("the settings pages are listed under Advanced, and only listed there", () => {
  assert.equal(ADVANCED_SEGMENT, "advanced")
  assert.equal(botAdvancedPath("bot-1"), "/settings/bots/bot-1/advanced")
  assert.equal(
    botAdvancedPath("bot-1").startsWith(`${botPath("bot-1")}/`),
    true,
    "one address under the bot's own",
  )
})

test("a tab's address names the tab, and all but the first take a segment", () => {
  assert.equal(PROFILE_TABS.length, 5, "five tabs, and one bar")
  assert.equal(botProfileTabPath("bot-1", "threads"), botPath("bot-1"), "the first is the profile's")
  for (const tab of PROFILE_TABS.slice(1)) {
    assert.equal(botProfileTabPath("bot-1", tab), `${botPath("bot-1")}/${tab}`)
  }
})

test("a segment reads back as its tab, and nothing else reads as one", () => {
  for (const tab of PROFILE_TABS) {
    assert.equal(profileTabOf(tab), tab, `${tab} reads back as itself`)
  }
  assert.equal(profileTabOf("general"), undefined, "a settings page is not a tab")
  assert.equal(profileTabOf(undefined), undefined, "and the bare address names none")
  assert.equal(profileTabOf("advanced"), undefined, "nor does the settings list")
})

test("no settings page stands at a profile tab's address", () => {
  // Both hang off the bot's own address, so a shared segment draws one of them where the other was
  // asked for: the Browser page and the Browser tab were the pair that met.
  for (const page of BOT_PAGES)
    assert.equal(profileTabOf(page.segment), undefined, `${page.segment} is a profile tab's segment`)
})

test("the capabilities are pages of their own, opened from the profile", async () => {
  const { CAPABILITY_PAGES, isCapability } = await import("../src/lib/bot-tabs.ts")
  const segments = BOT_PAGES.map((page) => page.segment)
  for (const tab of CAPABILITY_PAGES) assert.ok(segments.includes(tab), `${tab} is a page`)
  assert.equal(isCapability("web-browser"), true, "the browser is one")
  assert.equal(isCapability("general"), false, "and General stays Advanced's")
})
