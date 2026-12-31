import "./place-writer-kit"
/** The menu button's count in both layouts: a session the reader resolved adds nothing to it. */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Conversation, type Profile } from "@/lib/db"
import { setLayout } from "@/lib/layout-choice"
import { BotHubScreen } from "@/screens/bot-hub"
import { LineupScreen } from "@/screens/lineup-hub"
import { mount, settle, until } from "./component-kit"

const NOW = Date.now()
const MINUTE = 60_000

const profile = (id: string, name: string): Profile => ({
  id,
  name,
  baseUrl: `https://${id}.invalid/p/${id}/v1`,
  apiKey: "k",
  model: "",
  botId: id,
  hermesProfile: id,
  createdAt: 1,
  updatedAt: 1,
})
const chat = (id: string, more: object) =>
  ({
    id,
    profileId: "ada",
    title: id,
    hermesSessionId: `s-${id}`,
    createdAt: NOW - 90 * MINUTE,
    updatedAt: NOW - MINUTE,
    ...more,
  }) as Conversation

/** Read, resolved while its run was still going, and ended after both. */
const resolved = Array.from({ length: 6 }, (_, i) =>
  chat(`resolved ${i}`, {
    projectId: "p",
    readAt: NOW - 60 * MINUTE,
    resolvedAt: NOW - 50 * MINUTE,
  }),
)
const main = chat("main", { main: true })
const open = chat("open", { projectId: "p", readAt: NOW - 60 * MINUTE })
const ended = Object.fromEntries(
  [...resolved, main, open].map((one) => [one.hermesSessionId, NOW - 40 * MINUTE]),
)

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const { pathname } = new URL(input instanceof Request ? input.url : String(input))
  if (pathname.endsWith("/health")) return json({ status: "ok" })
  if (pathname.endsWith("/info")) return json({ version: "0.163.0", features: [] })
  if (pathname.endsWith("/runs/live"))
    return json(pathname.includes("/ada/") ? { sessions: {}, ended } : { sessions: {} })
  if (pathname.endsWith("/api/jobs")) return json({ jobs: [] })
  return json({ error: { message: "none" } }, 404)
}) as typeof fetch

const count = () => {
  const menu = [...document.querySelectorAll("button")]
    .map((one) => one.getAttribute("aria-label") ?? "")
    .find((label) => /^(Menu|Open the menu)/.test(label))
  return Number(/\d+/.exec(menu ?? "")?.[0] ?? 0)
}

async function badge(layout: "lineup" | "spotlight", at: string, expected: number) {
  await db.profiles.bulkPut([profile("ada", "Ada"), profile("ben", "Ben")])
  await db.conversations.clear()
  await db.conversations.bulkPut([...resolved, main, open])
  setLayout(layout)
  await mount(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/all/*" element={<LineupScreen />} />
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      // The open session's own end is what shows the runs have landed.
      await until(() => count() > 0, "the menu counts the open session")
      await settle()
      assert.equal(count(), expected)
    },
  )
}

test("every bot's menu counts the open session and Main, not what is resolved", () =>
  badge("lineup", "/all/threads", 2))

test("one bot's menu counts its open session, not what is resolved", () =>
  badge("spotlight", "/bot/ada/code", 1))
