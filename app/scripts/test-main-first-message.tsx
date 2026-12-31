/**
 * The first message to a bot whose Main this device doesn't hold yet: it waits for the Main its host
 * names and lands there, or stays not sent. It never starts a thread (ADR 0361).
 */
import assert from "node:assert/strict"
import test, { afterEach, beforeEach } from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { ChatDriver } from "@/chat-next/driver"
import { db } from "@/lib/db"
import { forgetPluginInfo } from "@/lib/plugin-info"
import { forgetReach } from "@/lib/reach"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, until } from "./component-kit"

const HOST = "https://h.invalid"
const connection = { server: `${HOST}/v1`, key: "k" }
const MAIN = {
  "main-p1": {
    at: 1,
    value: { title: "Main", hermesSessionId: "s-main", createdAt: 1, updatedAt: 1, main: true },
  },
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms))
/** Types into the box as the browser does: the native setter, then the event React listens for. */
const typeWords = (words: string) =>
  act(async () => {
    const box = find("form textarea") as HTMLTextAreaElement
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!.call(
      box,
      words,
    )
    box.dispatchEvent(new window.Event("input", { bubbles: true }))
  })

const realFetch = globalThis.fetch
let drivers: ChatDriver[] = []
beforeEach(async () => {
  await db.profiles.put({
    id: "p1",
    name: "Ada",
    baseUrl: connection.server,
    apiKey: connection.key,
    model: "",
    botId: "p1",
    createdAt: 1,
    updatedAt: 1,
  })
})
afterEach(async () => {
  for (const driver of drivers) driver.close()
  drivers = []
  globalThis.fetch = realFetch
  forgetReach()
  forgetPluginInfo()
  await Promise.all([
    db.conversations.clear(),
    db.profiles.clear(),
    db.sessionRows.clear(),
    db.sessionStates.clear(),
  ])
})

/** A host whose chat list answers as `chats` says; the sessions its runs were started in. */
function host(
  chats: () => Promise<Response> | Response,
  { runtime, rows = [] }: { runtime?: string; rows?: unknown[] } = {},
) {
  const runs: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/v1/runs")) {
      runs.push(JSON.parse(String(init?.body)).session_id)
      return json({ run_id: "r1" })
    }
    if (url.endsWith("/events"))
      return new Response(new ReadableStream({ start() {} }), {
        headers: { "Content-Type": "text/event-stream" },
      })
    if (url.endsWith("/runs/live")) return json({ run_ids: {} })
    if (url.endsWith("/info")) return json({ features: [], runtime })
    if (url.includes("/messages")) return json({ data: rows })
    if (url.endsWith("/api/plugins/gots/chats")) return chats()
    return json({}, 404)
  }) as typeof fetch
  return runs
}

function driverOf() {
  const driver = new ChatDriver("p1", connection)
  drivers.push(driver)
  return driver
}
const chatIds = async () => (await db.conversations.toArray()).map((chat) => chat.id)
const asked = (driver: ChatDriver, words: string) =>
  driver.get().turns.filter((turn) => JSON.stringify(turn).includes(words)).length

test("a message sent before the list answers lands in the Main", async () => {
  let answer: () => void = () => {}
  const gate = new Promise<void>((resolve) => (answer = resolve))
  const runs = host(async () => {
    await gate
    return json({ chats: MAIN })
  })
  const driver = driverOf()
  const opened = driver.open()
  await driver.setThinking("high")
  const sent = driver.send("First words")
  await wait()
  assert.deepEqual(await chatIds(), [], "nothing is made while the host is asked")
  answer()
  assert.equal(await sent, true)
  await Promise.race([opened, wait(100)])
  assert.deepEqual(runs, ["s-main"])
  assert.deepEqual(await chatIds(), ["main-p1"], "no thread")
  assert.equal(asked(driver, "First words"), 1, "the message is drawn once")
  const main = await db.conversations.get("main-p1")
  assert.equal(main?.thinking, "high", "a level picked before the Main came is the Main's")
  assert.equal(driver.get().thinking, "high")
})

test("a message sent to a Main that comes with it stays drawn over an older copy", async () => {
  const older = [{ id: 1, role: "user", content: "Older words", timestamp: 1 }]
  // This device read the Main before and lost its record, so a copy of it is still kept.
  await db.conversations.put({
    ...MAIN["main-p1"].value,
    id: "main-p1",
    profileId: "p1",
    changedAt: 1,
  })
  let chats: object = {}
  const runs = host(() => json({ chats }), { rows: older })
  const before = driverOf()
  await before.open()
  before.close()
  await wait(100)
  await db.conversations.clear()

  const driver = driverOf()
  await driver.open()
  assert.equal(driver.get().noMain, true)
  chats = MAIN
  assert.equal(await driver.send("First words"), true)
  await wait(100)
  assert.deepEqual(runs, ["s-main"])
  assert.equal(driver.get().noMain, false)
  assert.equal(asked(driver, "First words"), 1)
})

test("a message to a host that names no Main stays not sent and makes no chat", async () => {
  const runs = host(() => json({ chats: {} }), { runtime: "claude" })
  const driver = driverOf()
  await driver.open()
  assert.equal(await driver.send("First words"), false)
  assert.deepEqual(runs, [])
  assert.deepEqual(await chatIds(), [])
  const { unsent, error } = driver.get().thread
  assert.equal(unsent?.[0].text, "First words")
  assert.equal(error, "Update gots on h.invalid to use this chat.")
})

test("a host whose list fails is not called out of date", async () => {
  host(() => json({}, 500), { runtime: "claude" })
  const driver = driverOf()
  await driver.open()
  assert.equal(await driver.send("First words"), false)
  assert.deepEqual(await chatIds(), [])
  assert.equal(driver.get().thread.error, "This host didn't take the message.")
})

test("the bot chat screen's first message waits for the Main, and Try again lands in it", async () => {
  let chats: object = {}
  const runs = host(() => json({ chats }), { runtime: "claude" })
  const screen = (
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>
  )
  const text = () => document.body.textContent ?? ""
  await mount(screen, async () => {
    await until(() => Boolean(find("form textarea")), "the box is drawn")
    await typeWords("First words")
    await click(find('button[aria-label="Send"]')!)
    await until(() => text().includes("Update gots on h.invalid"), "it says what to update")
    assert.deepEqual(await chatIds(), [], "no thread")
    chats = MAIN
    const again = [...document.querySelectorAll("button")].find((one) =>
      /Try again/.test(one.textContent + (one.getAttribute("aria-label") ?? "")),
    )
    await click(again!)
    await until(() => runs.length > 0, "the message goes")
    assert.deepEqual(runs, ["s-main"])
    assert.deepEqual(await chatIds(), ["main-p1"])
  })
})
