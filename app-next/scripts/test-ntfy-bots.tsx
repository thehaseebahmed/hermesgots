/**
 * Settings › Notifications' ntfy bots: with two hosts serving bots, one card per host headed by its
 * name, bots A–Z inside it and each row's own status; with one host, the single "Bots on ntfy" card.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { db, type Profile } from "@/lib/db"
import { NtfyBots } from "@/screens/settings-place"
import { mount, settle, until } from "./component-kit"

const bot = (id: string, name: string, baseUrl: string): Profile => ({
  id,
  name,
  baseUrl,
  apiKey: "own",
  model: "",
  botId: id,
  createdAt: 1,
  updatedAt: 1,
})

const sections = () => [...document.querySelectorAll("section")]

test("the ntfy bots are grouped under each host that serves them, with their status", async () => {
  await db.profiles.bulkPut([
    bot("p1", "Zed", "https://two.example/v1"),
    bot("p2", "Scout", "https://one.example/v1"),
    bot("p3", "Hermes", "https://two.example/v1"),
    bot("p4", "Ada", "https://one.example/v1"),
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("one.example") && url.includes("/api/plugins/gots/push/ntfy"))
      return new Response(JSON.stringify({ configured: true, joined: true }))
    if (url.includes("two.example") && url.includes("/api/plugins/gots/push/ntfy"))
      return new Response(JSON.stringify({ configured: false, joined: false }))
    return new Promise(() => undefined)
  }) as typeof fetch
  try {
    await mount(<NtfyBots />, async () => {
      await settle()
      await until(
        () => document.body.textContent?.includes("one.example") === true,
        "the hosts' cards draw",
      )
      const drawn = sections()
      assert.equal(drawn.length, 2, "one card per host")
      assert.deepEqual(
        drawn.map((one) => one.querySelector("h3")?.textContent),
        ["one.example", "two.example"],
        "the host names head the cards A–Z",
      )
      assert.match(drawn[0]?.textContent ?? "", /AdaOn/, "the first host's bots sort A–Z")
      assert.match(drawn[0]?.textContent ?? "", /ScoutOn/)
      assert.match(drawn[1]?.textContent ?? "", /HermesNo target set/, "status stays on each row")
      assert.match(drawn[1]?.textContent ?? "", /ZedNo target set/)
      assert.equal(
        [...(drawn[0]?.querySelectorAll("span.block.text-base") ?? [])]
          .map((one) => one.textContent)
          .join(""),
        "AdaScout",
        "bots on one host sit together",
      )
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("a device whose bots share one host keeps the single Bots on ntfy card", async () => {
  await db.profiles.bulkPut([
    bot("p1", "Hermes", "https://one.example/v1"),
    bot("p2", "Scout", "https://one.example/p/scout/v1"),
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes("/push/ntfy"))
      return new Response(JSON.stringify({ configured: true, joined: false }))
    return new Promise(() => undefined)
  }) as typeof fetch
  try {
    await mount(<NtfyBots />, async () => {
      await settle()
      await until(
        () => document.body.textContent?.includes("ScoutNot on this phone") === true,
        "both bots' states settle",
      )
      const drawn = sections()
      assert.equal(drawn.length, 1, "one card for one host")
      assert.equal(drawn[0]?.querySelector("h3")?.textContent, "Bots on ntfy", "as it was")
      assert.doesNotMatch(
        drawn[0]?.textContent ?? "",
        /one\.example/,
        "no host caption on one host",
      )
      assert.match(drawn[0]?.textContent ?? "", /HermesNot on this phone/)
      assert.match(drawn[0]?.textContent ?? "", /ScoutNot on this phone/)
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})
