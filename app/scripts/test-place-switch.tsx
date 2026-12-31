/**
 * Switching place goes by way of the bot's Main chat, so back always has it to return to. Nobody
 * sees that stop, so it draws no chat: with a long one, every switch paid for the whole of it.
 */
import { countRenders } from "./component-renders.mjs"

import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"

import { db } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, until } from "./component-kit"

const HOST = "https://h.invalid"
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
globalThis.fetch = (async (input: RequestInfo | URL) =>
  String(input).includes("/messages?")
    ? json({ data: [{ id: 1, role: "user", content: "Hello there", timestamp: 1 }] })
    : json({}, 404)) as typeof fetch

const Address = () => <output data-address={useLocation().pathname} />
const at = (path: string) =>
  until(() => find("[data-address]")?.getAttribute("data-address") === path, `the page is ${path}`)
const place = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (one) => (one.getAttribute("aria-label") ?? one.textContent)?.trim() === name,
  ) ?? null

test("a switch between places draws no chat on its way", async () => {
  await db.profiles.put({
    id: "p1",
    name: "Hermes",
    baseUrl: `${HOST}/v1`,
    apiKey: "k",
    model: "",
    botId: "p1",
    createdAt: 1,
    updatedAt: 1,
  })
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    title: "Main",
    main: true,
    hermesSessionId: "s1",
    createdAt: 1,
    updatedAt: 2,
    changedAt: 2,
  })
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <Address />
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(() => document.body.textContent!.includes("Hello there"), "the chat is open")
      await click(place("Canvas"))
      await at("/bot/p1/canvas")
      const log = countRenders("ChatLog")
      await click(place("Research"))
      await at("/bot/p1/research")
      assert.equal(log(), 0, `the chat was drawn ${log()} times`)

      // The count moves when the chat does show, or a counter that never counts would pass above.
      await click(place("Chat"))
      await at("/bot/p1/chat")
      await until(() => log() > 0, "the chat draws when it is the page")
    },
  )
})
