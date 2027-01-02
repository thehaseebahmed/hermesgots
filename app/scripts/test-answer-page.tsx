/**
 * A routine's answer from the sidebar's inbox to a thread of its own: opening it reads it, its row
 * stays until the reader moves on, and the first message starts a thread over the answer.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"

import { db, type Profile } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"
import { absent, click, find, mount, settle, until } from "./component-kit"

const realFetch = globalThis.fetch
const realRect = HTMLElement.prototype.getBoundingClientRect
afterEach(async () => {
  globalThis.fetch = realFetch
  HTMLElement.prototype.getBoundingClientRect = realRect
  await db.conversations.clear()
  await db.profiles.clear()
  await db.hostAnswers.clear()
})

const T = Date.now()
const answer = (id: string, name: string, text: string, at: number) => ({
  id,
  job_id: `job-${id}`,
  run: `run-${id}`,
  name,
  text,
  at,
  read_at: null as number | null,
  chat_id: null as string | null,
})

/** A host with two unread answers. `takes` is whether it takes a run. */
function host(tag: string, takes = true) {
  const items = [
    answer("brief", "Morning brief", "**Three** pull requests wait.", T - 60_000),
    answer("fares", "Lisbon fares", "From 86 euros on Tuesday.", T - 120_000),
  ]
  const posted: string[] = []
  const unread = () => items.filter((one) => one.read_at === null)
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const path = url.pathname.replace("/api/plugins/gots", "")
    const body = init?.method === "POST" ? JSON.parse(String(init.body ?? "{}")) : undefined
    if (body) posted.push(path)
    const json = (value: unknown, status = 200) =>
      new Response(JSON.stringify(value), {
        status,
        headers: { "Content-Type": "application/json" },
      })
    if (path === "/info") return json({ features: ["routine_inbox", "cron_runs"] })
    if (path === "/api/jobs") return json({ jobs: [] })
    if (path === "/cron/runs") return json({ jobs: {} })
    if (path === "/runs/live") return json({ sessions: {}, run_ids: {} })
    if (path === "/inbox") {
      const run = url.searchParams.get("run")
      return json({ items: run ? items.filter((one) => one.run === run) : unread() })
    }
    if (path === "/inbox/read") {
      for (const one of items) if (body.ids.includes(one.id)) one.read_at ??= Date.now()
      return json({ items: unread() })
    }
    if (/^\/inbox\/[^/]+\/chat$/.test(path)) return json(body)
    if (path.endsWith("/messages")) return json({ data: [] })
    if (path === "/v1/runs")
      return takes ? json({ run_id: "r1", status: "started" }, 202) : json({}, 503)
    if (path.endsWith("/events"))
      return new Response(new ReadableStream({ start() {} }), {
        headers: { "Content-Type": "text/event-stream" },
      })
    return json({}, 404)
  }) as typeof fetch
  const profile: Profile = {
    id: "p1",
    name: "Hermes",
    baseUrl: `https://answer-${tag}.invalid/v1`,
    apiKey: "k",
    model: "",
    botId: "p1",
    createdAt: 1,
    updatedAt: 1,
  }
  return { items, posted, profile }
}

function Address() {
  return <output data-address={useLocation().pathname} />
}
const address = () => find("[data-address]")?.getAttribute("data-address") ?? ""

async function onDesktop(address: string, profile: Profile, body: () => Promise<void>) {
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0 }) as DOMRect
  await db.profiles.put(profile)
  await mount(
    <MemoryRouter initialEntries={[address]}>
      <Address />
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    body,
  )
}

const inbox = () => find('aside[aria-label="Sidebar"] section[aria-label="Inbox"]')
const row = (name: string) =>
  [...(inbox()?.querySelectorAll("button:not([aria-label])") ?? [])].find(
    (one) => one.textContent?.includes(name) && !one.closest("[inert]"),
  ) ?? null
const reply = () => find('textarea[aria-label="Reply to Hermes"]')

async function type(text: string) {
  const input = reply() as HTMLTextAreaElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}
async function submit() {
  await act(async () => {
    reply()
      ?.closest("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
  })
}

test("an answer opens from the sidebar read, and its row goes when another is opened", async () => {
  const { items, profile } = host("read")
  await onDesktop("/bot/p1/chat", profile, async () => {
    await until(() => Boolean(row("Morning brief")), "the inbox lists the answer")
    assert.match(row("Morning brief")?.textContent ?? "", /Three pull requests wait/)
    await click(row("Morning brief"))
    await until(() => Boolean(reply()), "the answer opens over a box")
    assert.match(find("main")?.textContent ?? "", /Three pull requests wait/)
    await until(() => items[0].read_at !== null, "opening it reads it on the host")
    await settle()
    assert.equal(row("Morning brief")?.getAttribute("aria-current"), "page", "its row stays")
    await click(row("Lisbon fares"))
    await until(() => !row("Morning brief"), "and goes once the reader moves on")
    assert.ok(row("Lisbon fares"))
    assert.equal((await db.conversations.toArray()).length, 0, "reading makes no thread")
  })
})

test("the first message starts a thread over the answer, in the page's place", async () => {
  const { posted, profile } = host("start")
  await onDesktop("/bot/p1/routines/run/run-brief", profile, async () => {
    await until(() => Boolean(reply()), "the answer's box")
    await type("Which one first?")
    await submit()
    await until(() => address().startsWith("/bot/p1/threads/"), "the thread opens")
    const [chat] = await db.conversations.toArray()
    assert.equal(address(), `/bot/p1/threads/${chat.id}`)
    assert.equal(chat.title, "Morning brief")
    const seeded = posted.indexOf("/inbox/brief/chat")
    assert.ok(seeded >= 0 && seeded < posted.indexOf("/v1/runs"), "the answer goes in first")
  })
})

test("a bot that can't be reached gives the words back and leaves no thread", async () => {
  const { profile } = host("away", false)
  await onDesktop("/bot/p1/routines/run/run-brief", profile, async () => {
    await until(() => Boolean(reply()), "the answer's box")
    await type("Which one first?")
    await submit()
    await until(
      () => (reply() as HTMLTextAreaElement | null)?.value === "Which one first?",
      "the words return to the box",
    )
    assert.equal(address(), "/bot/p1/routines/run/run-brief")
    assert.equal((await db.conversations.toArray()).length, 0)
  })
})

test("a run with no answer in the inbox keeps its read-only page", async () => {
  const { profile } = host("none")
  await onDesktop("/bot/p1/routines/run/run-other", profile, async () => {
    await until(() => /no longer on/.test(find("main")?.textContent ?? ""), "the run's own page")
    absent('textarea[aria-label="Reply to Hermes"]')
  })
})
