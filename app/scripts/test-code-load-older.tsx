/**
 * Code on a device that has just signed in to an old account: the sessions of the last month stand,
 * and the ones the host still holds come in on Load older — after which the host holds nothing, so
 * the control leaves the list.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"

import { db } from "@/lib/db"
import { syncChatsOf } from "@/lib/sync"
import { CodePage } from "@/routes/code"
import { botProfile, findAll, json, mount, seedSettings, until } from "./component-kit.tsx"
import { spyToaster } from "./toaster-spy.ts"

const DAY = 86_400_000
const bot = botProfile("code-load-older", { id: "bot-older", name: "Older" })
/** A bot of its own for the press against a host that has gone: a window opened is opened for good. */
const away = botProfile("code-load-older-away", { id: "bot-away", name: "Away" })
const now = Date.now()

/** Whether the host answers at all: a phone can press while the laptop it works on is asleep. */
const host = { up: true }

/** The host's chat store, as its own table answers it: insertion order, the oldest session first. */
const store: Record<string, { at: number; value: Record<string, unknown> }> = {}

function session(id: string, daysAgo: number) {
  const at = now - daysAgo * DAY
  store[id] = {
    at,
    value: {
      title: `Session ${id}`,
      hermesSessionId: `${id}-hermes`,
      projectId: "p-1",
      createdAt: at,
      updatedAt: at + 1_000,
    },
  }
}

session("four-hundred-days", 400)
session("sixty-days", 60)
session("twenty-days", 20)
session("two-days", 2)

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input))
  const refused = json({ error: { message: "The host is away." } }, 503)
  if (url.pathname.endsWith("/plugins/gots/info"))
    return host.up ? json({ name: "gots", features: [] }) : refused
  if (url.pathname.endsWith("/plugins/gots/chats")) {
    if (!host.up) return refused
    const sent = JSON.parse(String(init?.body ?? "{}")) as { chats?: Record<string, unknown> }
    return json({ object: "gots.chats", chats: { ...sent.chats, ...store } })
  }
  return json({})
}) as typeof fetch

test("Code offers Load older for what the sync held, and the press brings the sessions in", async () => {
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.conversations.clear()
  await syncChatsOf([bot.id])

  await mount(
    <MemoryRouter>
      <CodePage />
    </MemoryRouter>,
    async () => {
      const rows = () => findAll("[data-slot=session-rows] li").map((li) => li.textContent ?? "")
      const control = () => findAll("[data-slot=load-older]")

      await until(async () => rows().length === 2, "the month's sessions")
      assert.ok(rows()[0].includes("Session two-days"), "the newest session leads")
      assert.ok(rows()[1].includes("Session twenty-days"), "and the month's next one follows")
      assert.equal(control().length, 1, "one control offers the rest")
      assert.ok(control()[0].textContent?.includes("Load older sessions"), "and says what it does")

      control()[0].click()
      await until(
        async () => rows().length === 4,
        "every session once the older ones are asked for",
      )
      const drawn = rows().join("\n")
      assert.ok(drawn.includes("Session sixty-days"), "the sixty-day session arrives")
      assert.ok(drawn.includes("Session four-hundred-days"), "and the year-old one")
      await until(async () => control().length === 0, "the control leaving once nothing is held")
    },
  )
})

test("a press against a host that has gone says so, and leaves the rows where they were", async () => {
  host.up = true
  await seedSettings({ developer: true, activeProfileId: away.id })
  await db.profiles.clear()
  await db.profiles.put(away)
  await db.conversations.clear()
  await syncChatsOf([away.id])
  const toaster = spyToaster()

  await mount(
    <MemoryRouter>
      <CodePage />
    </MemoryRouter>,
    async () => {
      const rows = () => findAll("[data-slot=session-rows] li").map((li) => li.textContent ?? "")
      const control = () => findAll("[data-slot=load-older]")
      await until(async () => control().length === 1, "the control offering the rest")

      // The host goes away between the list landing and the press: a laptop asleep, a key revoked.
      host.up = false
      control()[0].click()
      await until(async () => toaster.heard.length > 0, "the press saying it reached nothing")
      assert.equal(toaster.heard[0].tone, "error")
      assert.match(toaster.heard[0].text, /Couldn't reach the host/)
      assert.equal(rows().length, 2, "and the rows it had are still the rows it has")
      assert.equal(control().length, 1, "with the control still offered for another try")
    },
  )
  toaster.restore()
})
