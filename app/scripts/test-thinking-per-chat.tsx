/**
 * How hard a bot thinks belongs to the chat or coding session it was picked in: another chat and
 * another session keep the bot's own level, and a start box's pick rides the session it starts.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Conversation, type Profile } from "@/lib/db"
import { getSettings } from "@/lib/device-settings"
import { EFFORT_WORDS, THINKING_LEVELS } from "@/lib/thinking-level"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, until } from "./component-kit"

const HOST = "https://h.invalid"
const CHIP = 'button[aria-label^="Effort:"]'
const SLIDER = '[role="slider"][aria-label="Effort"]'

const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: `${HOST}/v1`,
  apiKey: "k",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const chat = (id: string, session: string, extra: Partial<Conversation> = {}): Conversation => ({
  id,
  profileId: "p1",
  hermesSessionId: session,
  title: id,
  createdAt: 1,
  updatedAt: 2,
  changedAt: 1,
  ...extra,
})

const PROJECTS = [
  {
    id: "gots",
    name: "Gots",
    created_at: (Date.now() - 86_400_000 * 30) / 1000,
    status: "ready",
    folders: [{ path: "/w/hermesgots", git: true, repo: "gotsfather/hermesgots", branch: "main" }],
  },
]

const realFetch = globalThis.fetch
afterEach(async () => {
  globalThis.fetch = realFetch
  await db.settings.clear()
  await db.conversations.clear()
  await db.profiles.clear()
})

/** The host: reads a bot level of High, takes runs, and answers the reads a session makes. */
function host({ projects = false }: { projects?: boolean } = {}) {
  const runs: Record<string, unknown>[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      })
    if (url.endsWith("/health")) return json({ status: "ok" })
    if (url.endsWith("/info"))
      return json({
        dictation: { ready: false },
        features: projects ? ["projects", "sessions"] : [],
      })
    if (method === "POST" && url.endsWith("/v1/runs")) {
      runs.push(JSON.parse(String(init?.body)))
      return json({ run_id: "r1" })
    }
    if (url.endsWith("/v1/runs/r1/events")) {
      const body = new ReadableStream<Uint8Array>({ start() {} })
      return new Response(body, { headers: { "Content-Type": "text/event-stream" } })
    }
    if (url.endsWith("/v1/capabilities"))
      return json({ features: { run_submission: true, run_events_sse: true, model_options: true } })
    if (url.includes("/api/plugins/gots/general"))
      return json({
        general: {
          fields: [
            {
              key: "agent.reasoning_effort",
              kind: "pick",
              section: "",
              options: ["", "low", "medium", "high", "xhigh"],
            },
          ],
          values: { "agent.reasoning_effort": "high" },
        },
      })
    if (url.includes("/api/plugins/gots/projects"))
      return json({ projects: projects ? PROJECTS : [] })
    if (url.includes("/messages?")) return json({ data: [] })
    if (url.endsWith("/runs/live")) return json({ run_ids: {} })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (method === "POST" && /\/api\/plugins\/gots\/sessions\/[^/]+\/workspace$/.test(url)) {
      const session = url.split("/sessions/")[1]?.split("/")[0] ?? ""
      return json({ workspace: { branch: "main", session_id: session }, instructions: "" })
    }
    if (method === "POST" && url.includes("/api/plugins/gots/")) return json({ ok: true })
    return json({}, 404)
  }) as typeof fetch
  return { runs }
}

const atRoute = (path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
    </Routes>
  </MemoryRouter>
)

const chip = () => find(CHIP)?.getAttribute("aria-label") ?? ""

async function pickLevel(words: string) {
  await until(() => find(CHIP) !== null, "the effort meter draws")
  await click(find(CHIP))
  await until(() => find(SLIDER) !== null, "the slider opens")
  const slider = find(SLIDER)
  const target = THINKING_LEVELS.findIndex((one) => EFFORT_WORDS[one] === words)
  const press = (key: string) =>
    act(async () => {
      slider?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
    })
  await press("Home")
  for (let step = 0; step < target; step += 1) await press("ArrowRight")
  await until(() => chip().includes(words), `the meter names ${words}`)
  // A press on the meter itself closes the card again.
  await click(find(CHIP))
}

async function type(text: string) {
  const input = find("form textarea") as HTMLTextAreaElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

/** Waits for the host to hold `count` runs: a send reads the device's store before it goes out. */
const sent = (fake: ReturnType<typeof host>, count = 1) =>
  until(() => fake.runs.length >= count, "the run reached the host")

async function submit(fake: ReturnType<typeof host>) {
  const before = fake.runs.length
  const form = find("form") as HTMLFormElement
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
  })
  await sent(fake, before + 1)
}

async function row(id: string, want: (chat: Conversation) => boolean): Promise<Conversation> {
  let found: Conversation | undefined
  for (let tries = 0; tries < 200; tries++) {
    found = await db.conversations.get(id)
    if (found && want(found)) break
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
  }
  assert.ok(found, `${id} row exists`)
  assert.ok(want(found), `${id} row holds the level`)
  return found
}

test("a pick in one chat leaves another chat on the bot's own level", async () => {
  await db.profiles.put(profile)
  await db.conversations.put(chat("c-a", "s-a"))
  await db.conversations.put(chat("c-b", "s-b"))
  const fake = host()
  await mount(atRoute("/bot/p1/threads/c-a"), async () => {
    await until(() => chip().includes("High"), "chat A shows the bot's own level")
    await pickLevel("Low")
    await row("c-a", (one) => one.thinking === "low")
    assert.equal("thinking" in (await getSettings()), false, "the device keeps no level of its own")
    await type("Hello A")
    await submit(fake)
    assert.deepEqual(
      (fake.runs.at(-1) as { model_options?: unknown } | undefined)?.model_options,
      { reasoning_effort: "low" },
      "chat A's run names the pick",
    )
  })
  await mount(atRoute("/bot/p1/threads/c-b"), async () => {
    await until(() => chip().includes("High"), "chat B still shows the bot's own level")
    await type("Hello B")
    await submit(fake)
    const run = fake.runs.at(-1) as { session_id?: string; model_options?: unknown } | undefined
    assert.equal(run?.session_id, "s-b", "chat B's run went out")
    assert.equal(run?.model_options, undefined, "with no level of its own")
    assert.equal((await db.conversations.get("c-a"))?.thinking, "low", "chat A keeps its pick")
  })
})

test("a coding session keeps its own level, apart from a chat", async () => {
  await db.profiles.put(profile)
  await db.conversations.put(chat("c-x", "s-x"))
  await db.conversations.put(chat("c-s", "s-s", { projectId: "gots" }))
  const fake = host()
  await mount(atRoute("/bot/p1/threads/c-s"), async () => {
    await until(() => chip().includes("High"), "the session shows the bot's own level")
    await pickLevel("Ultra")
    await row("c-s", (one) => one.thinking === "ultra")
    await type("Hello session")
    await submit(fake)
    assert.deepEqual(
      (fake.runs.at(-1) as { model_options?: unknown } | undefined)?.model_options,
      { reasoning_effort: "ultra" },
      "the session's run names its pick",
    )
  })
  await mount(atRoute("/bot/p1/threads/c-x"), async () => {
    await until(() => chip().includes("High"), "the chat next door keeps the bot's own level")
  })
})

test("a code start box's pick rides the session it starts", async () => {
  const codeBase = "https://code-h.invalid"
  await db.profiles.put({ ...profile, baseUrl: `${codeBase}/v1` })
  const fake = host({ projects: true })
  let made: Conversation | undefined
  await mount(atRoute("/bot/p1/code/new"), async () => {
    await until(
      () => find('textarea[aria-label="Start a code session"]') !== null,
      "the start draws",
    )
    await until(() => chip().includes("High"), "the start box shows the bot's own level")
    await pickLevel("Max")
    const box = find('textarea[aria-label="Start a code session"]') as HTMLTextAreaElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
        box,
        "Build it",
      )
      box.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await click(find('form button[type="submit"]'))
    for (let tries = 0; tries < 200; tries++) {
      made = (await db.conversations.toArray())[0]
      if (made) break
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    assert.equal(made?.thinking, "max", "the new session takes the start box's pick")
    await sent(fake)
    assert.deepEqual(
      (fake.runs.at(-1) as { model_options?: unknown } | undefined)?.model_options,
      { reasoning_effort: "max" },
      "and its first run names the pick",
    )
  })
  await mount(atRoute("/bot/p1/code/new"), async () => {
    await until(
      () => find('textarea[aria-label="Start a code session"]') !== null,
      "the start draws",
    )
    await until(() => chip().includes("High"), "the next start box is on the bot's own level again")
  })
})
