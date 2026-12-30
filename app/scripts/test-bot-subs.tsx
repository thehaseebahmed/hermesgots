/**
 * A bot page's sub-screens: what the fourth and fifth segments of its address name, and what a
 * screen behind them goes back to. The point of these tests is that an id is opaque — a name a user
 * typed may hold anything a name may hold — and that nesting is the list's own declared shape, not
 * a slash someone parsed out of an id.
 */
import { test } from "node:test"
import assert from "node:assert/strict"

import { botSubject, botSubOf, botSubPath } from "@/lib/bot-subs"

/** The page whose rows each carry a screen of their own: the host's providers. */
const TAB = "llm-providers"

test("a sub-screen's address escapes its own segment", () => {
  assert.equal(
    botSubPath("bot-1", TAB, "key", "acme/tools"),
    `/settings/bots/bot-1/${TAB}/key/acme%2Ftools`,
  )
  assert.equal(
    botSubPath("bot-1", "mcps", "acme/tools"),
    "/settings/bots/bot-1/mcps/acme%2Ftools",
    "an id holding a slash stays one segment",
  )
})

test("a list's item is the fifth segment, escaped on its own", () => {
  assert.equal(
    botSubPath("bot-1", TAB, "key", "elevenlabs"),
    `/settings/bots/bot-1/${TAB}/key/elevenlabs`,
  )
})

test("the fifth segment names an item of the list the fourth named", () => {
  const sub = botSubOf(TAB, "key", "elevenlabs")
  assert.ok(sub, "the list has a page behind it")
  assert.equal(sub.id, "key", "the page is still the list's page")
  assert.equal(sub.item, "elevenlabs", "over that one provider")
  assert.equal(sub.title, "Edit Provider", "titled with what the screen does")
})

test("the list itself, with no fifth segment, is not an item", () => {
  assert.equal(botSubOf(TAB, "key"), undefined, "the bare list is no screen at all")
  const one = botSubOf(TAB, "key", "groq")
  assert.ok(one, "while one of its items is")
  assert.equal(one.holds, "items", "marked for the list it belongs to")
  assert.equal(one.item, "groq", "and named by its own id")
})

test("a page that holds no items has no page behind it", () => {
  const sub = botSubOf("mcps", "acme")
  assert.ok(sub, "the page's own item screen is still there")
  assert.equal(sub.item, undefined, "and no fifth segment names anything on it")
  assert.equal(sub.kind, "detail", "a pushed screen below 1024px and the pane's from it")
})

test("a page's own item id is decoded back out of its address", () => {
  const sub = botSubOf(TAB, "key", "acme%2Ftools")
  assert.equal(sub?.item, "acme/tools", "as the user spelled it")
})

test("an unknown fourth segment names nothing", () => {
  assert.equal(botSubOf(TAB, "nope"), undefined)
  assert.equal(botSubOf("overview", "name"), undefined, "a page with no sub-screens has none")
})

test("a host tab's edit is its own key, named by the host", () => {
  const sub = botSubOf("speech-to-text", "stt.local.model")
  assert.ok(sub, "the tab's rows are the host's keys")
  assert.equal(sub.id, "stt.local.model")
  assert.equal(sub.kind, "edit", "one key's form: pushed below 1024px, a card from it")
  assert.equal(sub.title, "Edit Model", "and the key's own name in the title")
})

test("the LLM Providers page holds a key for each provider it lists", () => {
  // The page's rows are the host's catalog, which this table can't read: any slug is an address,
  // and the page says in its own words that the host lists no such provider. The screen is titled
  // for what it does — a slug is not a name a reader knows, and the block it reads names whose key
  // it is — so every slot carries the same words whatever the leaf says.
  const sub = botSubOf("llm-providers", "key", "openai")
  assert.ok(sub, "a provider's key has a screen behind its address")
  assert.equal(sub.id, "key", "the page's own detail")
  assert.equal(sub.kind, "detail", "a pushed screen below 1024px and the pane's from it")
  assert.equal(sub.item, "openai", "over the provider the address names")
  assert.equal(sub.title, "Edit Provider", "titled with the verb the form performs")
  assert.equal(botSubOf("llm-providers", "key", ""), undefined, "an empty leaf names no provider")
  assert.equal(botSubOf("llm-providers", "key"), undefined, "the list itself is the page")
})

test("a page's subject names the bot, the page and the sub it holds", () => {
  assert.equal(botSubject("bot-1", "mcps", "acme"), "bot-1/mcps/acme")
  assert.equal(
    botSubject("bot-1", "mcps"),
    "bot-1/mcps/",
    "a page holding no sub keeps a key of its own, apart from the first sub's",
  )
})
