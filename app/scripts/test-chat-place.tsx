/**
 * Chat with a bot whose host this test plays: a message goes out as a run, the reply streams in
 * with the caret, and the host's transcript is what the turn is once the run ends. A send the host
 * can't take stays in the thread as not sent, and Try again sends it.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test, { afterEach } from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"

import { setAccount } from "@/lib/account-state"
import { forgetCommunity } from "@/lib/community"
import { countDay, invitationDue } from "@/lib/leaderboard-invitation"
import { db, type Conversation, type Profile } from "@/lib/db"
import { getSettings, saveSettings } from "@/lib/device-settings"
import { forgetModelMenus } from "@/lib/use-model-menu"
import { refreshRuns } from "@/lib/live-runs"
import { forgetReach, noteAnswer } from "@/lib/reach"
import { LIFT_MS } from "@/lib/send-lift"
import { REDUCED_FADE_MS } from "@/lib/motion"
import { DAY_PARTS, dayPartGreetings } from "@/lib/start-greeting"
import { BotHubScreen } from "@/screens/bot-hub"
import { ComposerSteps } from "@/components/composer-steps"
import { click, find, leave, mount, paste, settle, watchLifts } from "./component-kit"

const HOST = "https://h.invalid"

// Each test plays its own host and devices; these put the real ones back after it, so no test runs
// through an earlier one's fakes.
const realFetch = globalThis.fetch
const realMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices")
const realRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder
const realClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
const realAudio = (globalThis as { Audio?: unknown }).Audio
afterEach(async () => {
  globalThis.fetch = realFetch
  forgetReach()
  await db.settings.clear()
  forgetModelMenus()
  if (realMedia) Object.defineProperty(navigator, "mediaDevices", realMedia)
  else delete (navigator as { mediaDevices?: unknown }).mediaDevices
  if (realClipboard) Object.defineProperty(navigator, "clipboard", realClipboard)
  else delete (navigator as { clipboard?: unknown }).clipboard
  ;(globalThis as { Audio?: unknown }).Audio = realAudio
  ;(globalThis as { MediaRecorder?: unknown }).MediaRecorder = realRecorder
})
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

type ChatRecord = { at: number; value?: { main?: boolean } }
/** The Main a host names for a device that holds none. */
const HOST_MAIN = {
  at: 1,
  value: { title: "Main", hermesSessionId: "gots-main", createdAt: 1, updatedAt: 1, main: true },
}

/** The host: answers the reads, takes a run, and streams it when the test says. */
function host({
  liveDictation = false,
  liveStart,
  holdFinish = false,
  refuse = false,
  refuseSteer = false,
  delivered = false,
  holdOffset,
  holdRun = false,
  modelOptions = true,
  hangModelOptions = false,
  thinking = false,
  features,
  runtime,
  projects,
  rows: initialRows = [] as unknown[],
}: {
  liveDictation?: boolean
  liveStart?: () => Promise<boolean>
  /** Hold the live finish answer until the test lets it go, so the tidying wait can be read. */
  holdFinish?: boolean
  refuse?: boolean
  refuseSteer?: boolean
  delivered?: boolean
  holdOffset?: number
  /** Hold the run's answer until the test lets it go, so it can leave the thread mid-send. */
  holdRun?: boolean
  /** Leave the host's `/api/model/options` route out, as an older host does. */
  modelOptions?: boolean
  /** Never answer the `/api/model/options` read. */
  hangModelOptions?: boolean
  /** Whether the host reads a run's options, so the thinking chip is offered. */
  thinking?: boolean
  /** What `/info` advertises, for screens behind a plugin feature such as Code. */
  features?: string[]
  /** The runtime a Gots CLI host names in `/info`; absent for Hermes. */
  runtime?: "claude" | "codex"
  /** What `/api/plugins/gots/projects` lists. */
  projects?: unknown[]
  rows?: unknown[]
} = {}) {
  const seen: string[] = []
  const bodies: Record<string, unknown> = {}
  const speaks: string[] = []
  let rows: unknown[] = initialRows
  let push: ((line: string) => void) | undefined
  let end: (() => void) | undefined
  let releaseHeld: (() => void) | undefined
  let releaseRun: (() => void) | undefined
  let releaseFinish: (() => void) | undefined
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    seen.push(`${method} ${url.replace(HOST, "")}`)
    if (url.endsWith("/health")) return json({ status: "ok" })
    // A real host's list always holds a Main: the device's own where it has one, else the host's.
    if (method === "POST" && url.endsWith("/api/plugins/gots/chats")) {
      const { chats } = JSON.parse(String(init?.body)) as { chats: Record<string, ChatRecord> }
      const held = Object.values(chats).some((one) => one.value?.main)
      return json({ chats: held ? chats : { ...chats, "main-p1": HOST_MAIN } })
    }
    if (url.endsWith("/info"))
      return json({
        dictation: {
          ready: true,
          ...(liveDictation
            ? {
                provider: { name: "openai", cloud: true },
                live: { provider: "openai", rate: 16000 },
              }
            : {}),
        },
        ...(features ? { features } : {}),
        ...(runtime ? { runtime } : {}),
      })
    if (url.endsWith("/api/plugins/gots/projects")) return json({ projects: projects ?? [] })
    if (method === "POST" && url.endsWith("/dictation/warm")) return json({ ok: true })
    if (method === "POST" && url.endsWith("/dictations")) {
      bodies.dictationHistory = JSON.parse(String(init?.body))
      return json({ ok: true })
    }
    if (method === "POST" && url.endsWith("/live/start")) {
      return (await liveStart?.()) === false
        ? json({ error: { message: "Unavailable" } }, 503)
        : json({ provider: "openai" })
    }
    if (method === "POST" && url.includes("/live/frame?"))
      return json({
        index: Number(new URL(url).searchParams.get("index")),
        text: "turn the heating",
      })
    if (method === "POST" && url.endsWith("/live/finish")) {
      if (holdFinish) await new Promise<void>((resolve) => (releaseFinish = resolve))
      return json({
        text: "turn the heating down",
        heard: "turn the heating down",
        ms: 250,
        provider: "openai",
        model: "gpt-live-transcribe",
        level: "none",
        cleaned: false,
      })
    }
    if (method === "POST" && /\/dictation\/[^/]+\/piece\?/.test(url)) return json({ ok: true })
    if (method === "POST" && /\/dictation\/[^/]+\/confirm$/.test(url)) {
      bodies.confirm = JSON.parse(String(init?.body))
      return json({ text: "turn the heating down", heard: "turn the heating down", ms: 900 })
    }
    if (method === "POST" && url.endsWith("/speak")) {
      bodies.speak = String(init?.body)
      speaks.push(String(init?.body))
      return new Response(new Blob(["sound"], { type: "audio/mpeg" }))
    }
    if (url.endsWith("/v1/capabilities"))
      return json({
        features: {
          run_submission: true,
          run_events_sse: true,
          ...(thinking ? { model_options: true } : {}),
        },
      })
    if (url.includes("/api/model/options")) {
      if (hangModelOptions)
        return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
      return modelOptions
        ? json({
            model: "deepseek-v3.2",
            provider: "deepseek",
            providers: [
              { slug: "anthropic", name: "Anthropic", models: ["claude-opus-4-5"] },
              { slug: "deepseek", name: "DeepSeek", models: ["deepseek-v3.2"] },
              { slug: "gone", name: "Gone", models: ["x"], authenticated: false },
            ],
          })
        : json({ error: { message: "No model options route" } }, 404)
    }
    if (url.endsWith("/skills"))
      return json({
        data: [
          { name: "plan", description: "Plans the work first", enabled: true },
          { name: "old", enabled: false },
        ],
      })
    if (method === "POST" && /\/attachments\?name=/.test(url))
      return json({ path: `/uploads/${new URL(url).searchParams.get("name")}` })
    if (url.includes("/messages?")) {
      const query = new URL(url).searchParams
      const offset = Number(query.get("offset") ?? 0)
      const limit = Number(query.get("limit") ?? 50)
      const end = Math.max(0, rows.length - offset)
      const data = rows.slice(Math.max(0, end - limit), end)
      if (offset === holdOffset) await new Promise<void>((resolve) => (releaseHeld = resolve))
      return json({ data })
    }
    if (url.includes("/cron/runs")) {
      const jobId = new URL(url).searchParams.get("job_id")
      if (jobId !== "job-a") return json({ error: { message: "No such job." } }, 404)
      const started = new Date(Date.now() - 10 * 60_000).toISOString()
      const finished = new Date(Date.now() - 9 * 60_000).toISOString()
      return json({
        object: "cron_runs",
        jobs: {
          "job-a": [
            {
              id: "exec-1",
              job_id: "job-a",
              source: "tick",
              status: "completed",
              claimed_at: started,
              started_at: started,
              finished_at: finished,
              error: null,
              delivery_outcome: "delivered",
              session_id: "run-session",
            },
          ],
        },
      })
    }
    if (url.endsWith("/runs/live")) return json({ run_ids: {} })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (method === "POST" && url.endsWith("/v1/runs")) {
      if (refuse) throw new TypeError("Failed to fetch")
      if (holdRun) await new Promise<void>((resolve) => (releaseRun = resolve))
      bodies.run = JSON.parse(String(init?.body))
      return json({ run_id: "r1" })
    }
    if (method === "POST" && /\/v1\/runs\/r1\/(approval|clarify)$/.test(url)) {
      bodies[url.replace(HOST, "")] = JSON.parse(String(init?.body))
      if (delivered) return json({ error: { message: "not_found", code: "not_found" } }, 409)
      return json({ ok: true })
    }
    if (method === "POST" && /\/api\/plugins\/gots\/runs\/r1\/(approval|clarify)$/.test(url)) {
      bodies[url.replace(HOST, "")] = JSON.parse(String(init?.body))
      return json({ ok: true })
    }
    if (method === "POST" && /\/sessions\/[^/]+\/queue$/.test(url)) {
      const sent = JSON.parse(String(init?.body))
      bodies.queue = sent
      // The plugin's outbox.add requires the run body's input to be a non-empty message list.
      const input = (sent.body as { input?: unknown } | undefined)?.input
      if (!Array.isArray(input) || !input.length)
        return json({ error: { message: "body.input must hold the message" } }, 400)
      return json({ item: { id: "i1", text: sent.text, attachments: [] } })
    }
    if (method === "POST" && /\/queue\/i1\/steer$/.test(url)) {
      if (refuseSteer) return json({ error: "no" }, 409)
      return json({ ok: true })
    }
    if (url.endsWith("/v1/runs/r1/events")) {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const bytes = new TextEncoder()
          push = (line) => controller.enqueue(bytes.encode(`data: ${line}\n\n`))
          end = () => controller.close()
        },
      })
      return new Response(body, { headers: { "Content-Type": "text/event-stream" } })
    }
    return json({}, 404)
  }) as typeof fetch
  return {
    seen,
    bodies,
    speaks,
    setRows: (next: unknown[]) => (rows = next),
    release: () => {
      releaseHeld?.()
      releaseHeld = undefined
    },
    releaseRun: () => {
      releaseRun?.()
      releaseRun = undefined
    },
    releaseFinish: () => {
      releaseFinish?.()
      releaseFinish = undefined
    },
    event: async (event: Record<string, unknown>) => {
      await act(async () => push?.(JSON.stringify({ run_id: "r1", ...event })))
      await settle()
    },
    end: async () => {
      await act(async () => end?.())
      await settle()
    },
  }
}

/** Types into the composer as a person would, so React hears it. */
async function type(text: string) {
  const input = find("form textarea") as HTMLTextAreaElement
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
    set?.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

async function submit() {
  const form = find("form") as HTMLFormElement
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
  })
  await settle()
}

const screen = (
  <MemoryRouter initialEntries={["/bot/p1/chat"]}>
    <Routes>
      <Route path="/bot/:botId/routines/:routine" element={<Where />} />
      <Route path="/bot/:botId/routines/run/:run" element={<Where />} />
      <Route path="/routines/run/:id" element={<Where />} />
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
    </Routes>
  </MemoryRouter>
)

/** Mounts the hub at one address. */
const atRoute = (path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
    </Routes>
  </MemoryRouter>
)

/** Waits for the chat a first send makes. */
const chatsMade = () => db.conversations.filter((chat) => !chat.main).toArray()
async function madeChats(): Promise<Conversation[]> {
  let rows: Conversation[] = []
  for (let tries = 0; tries < 300; tries++) {
    rows = await chatsMade()
    if (rows.length) break
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
  }
  return rows
}

/** The Code board's project, as its host lists it. */
const CODE_PROJECT = {
  id: "gots",
  name: "Gots",
  created_at: (Date.now() - 86_400_000 * 30) / 1000,
  status: "ready",
  folders: [{ path: "/w/hermesgots", git: true, repo: "gotsfather/hermesgots", branch: "main" }],
}

/** A bot on its own host, so the plugin info cache can hold features another case didn't. */
const codeProfile: Profile = { ...profile, baseUrl: `${HOST}/code/v1` }

/** Opens the model chooser from the pill and picks one model. */
async function pickModel(provider: string, model: string) {
  const pill = () => find('[aria-label^="Model:"]')
  await until(
    () => (pill()?.getAttribute("aria-label") ?? "").startsWith("Model: "),
    "the composer draws the model pill",
  )
  await click(pill())
  const sheet = () => find('[role="dialog"][aria-label="Model"]')
  await until(() => sheet() !== null, "the model chooser opens")
  const row = (text: string) =>
    [...(sheet()?.querySelectorAll("button") ?? [])].find((one) =>
      one.textContent?.includes(text),
    ) ?? null
  await until(() => row(provider) !== null, "the host's providers are listed")
  await click(row(provider))
  await until(() => row(model) !== null, "the provider's models are listed")
  await click(row(model))
  await until(
    () => (pill()?.getAttribute("aria-label") ?? "").startsWith(`Model: ${model}`),
    "the pill names the pick",
  )
}

/** Where a test's tap landed, with the navigation state it carried. */
function Where() {
  const here = useLocation()
  return <p data-slot="where">{`${here.pathname}|${JSON.stringify(here.state)}`}</p>
}

const log = () => find('[role="log"]')?.textContent ?? ""

const wrapped = (name: string, job: string, text: string) =>
  `Cronjob Response: ${name}\n(job_id: ${job})\n-------------\n\n${text}\n\n` +
  `To stop or manage this job, send me a new message (e.g. "stop reminder ${name}").`

test("a wrapper note draws the routine line and opens its run", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c-main",
    profileId: "p1",
    hermesSessionId: "s-main",
    title: "Main",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  })
  host({
    rows: [
      {
        id: 1,
        role: "user",
        display_kind: "internal_notification",
        content: wrapped("Morning brief", "job-a", "Main is green."),
        timestamp: (Date.now() - 9 * 60_000) / 1000,
      },
    ],
  })
  await mount(screen, async () => {
    await settle()
    const line = () => find('[data-slot="routine-line"]') as HTMLElement | null
    await until(() => line() !== null)
    assert.equal(
      log().includes("Cronjob Response"),
      false,
      "the wrapper is stripped from the words",
    )
    assert.match(log(), /Morning brief/)
    assert.match(log(), /Main is green\./)
    assert.equal(
      document.querySelectorAll('[role="log"] .bg-muted').length,
      0,
      "no bubble of yours is drawn",
    )
    const button = line() as HTMLElement
    assert.equal(button.tagName, "BUTTON")
    assert.match(
      button.getAttribute("aria-label") ?? "",
      /^Morning brief, routine run at .+\. Open run$/,
    )
    assert.ok(button.querySelector("svg.lucide-chevron-right"))
    await until(() => (button.getAttribute("aria-label") ?? "").includes("Open run"))
    await click(button)
    await until(() => find('[data-slot="where"]') !== null)
    const path = (find('[data-slot="where"]')?.textContent ?? "").split("|")[0]
    assert.equal(path, "/bot/p1/routines/run/run-session", "the tap opens the bot's run page")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a routine line with no run opens the routine's page", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c-main",
    profileId: "p1",
    hermesSessionId: "s-main",
    title: "Main",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  })
  host({
    rows: [
      {
        id: 1,
        role: "user",
        display_kind: "internal_notification",
        content: wrapped("Morning brief", "job-b", "Main is green."),
        timestamp: (Date.now() - 6 * 60_000) / 1000,
      },
    ],
  })
  await mount(screen, async () => {
    await settle()
    const line = () => find('[data-slot="routine-line"]') as HTMLElement | null
    await until(() => line() !== null)
    const button = line() as HTMLElement
    await until(() => (button.getAttribute("aria-label") ?? "").endsWith(". Open routine"))
    await click(button)
    await until(() => find('[data-slot="where"]') !== null)
    assert.equal(
      find('[data-slot="where"]')?.textContent?.split("|")[0],
      "/bot/p1/routines/job-b",
      "the tap opens the routine's page",
    )
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("sends a message, streams the reply, and settles on the host's transcript", async () => {
  await db.profiles.put(profile)
  const fake = host()
  await mount(screen, async () => {
    await settle()
    assert.ok(
      DAY_PARTS.some((part) => dayPartGreetings(part).includes(find("h1")?.textContent ?? "")),
      "an empty chat greets you from the day's variations",
    )
    assert.equal(
      [...document.querySelectorAll("button")].filter((b) =>
        /backup finish|calendar today|garage at 5/.test(b.textContent ?? ""),
      ).length,
      0,
      "the empty chat offers no starter suggestions",
    )
    assert.equal(find('button[aria-label$="steps done"]'), null, "no Steps in an empty chat")
    await type("Is the backup done?")
    await submit()
    assert.ok(fake.seen.includes("POST /v1/runs"), "the message went out as a run")
    assert.match(log(), /Is the backup done\?/)
    assert.ok(find('[aria-label="Stop Hermes"]'), "the button stops it while it works")
    await fake.event({ event: "message.delta", seq: 0, delta: "Yes, at 3:12." })
    assert.match(log(), /Yes, at 3:12\./, "the reply streams in")
    assert.ok(find('[role="status"]'), "the status line shows while it works")
    fake.setRows([
      { id: 1, role: "user", content: "Is the backup done?", timestamp: 1 },
      { id: 2, role: "assistant", content: "Yes, at 3:12.", finish_reason: "stop", timestamp: 2 },
    ])
    await fake.event({ event: "run.completed", seq: 1 })
    await fake.end()
    assert.equal(find('[role="status"]'), null, "the status line goes when the turn ends")
    assert.match(log(), /Yes, at 3:12\./)
    const chats = await db.conversations.where("profileId").equals("p1").toArray()
    assert.equal(chats.length, 1, "the first message made the bot's chat")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("the status line's orb follows what the bot is doing", async () => {
  await db.profiles.put(profile)
  const fake = host()
  await mount(screen, async () => {
    await settle()
    await type("Is the backup done?")
    await submit()
    const line = () => find('[role="status"][data-look]')
    const shape = () => line()?.getAttribute("data-look")
    assert.equal(shape(), "working", "a fresh turn starts on the working orb")
    assert.ok(
      line()?.parentElement?.classList.contains("mt-4"),
      "the status line sits a doubled gap below the chat",
    )
    await fake.event({ event: "reasoning.available", seq: 0, text: "Weighing the log" })
    assert.equal(shape(), "reasoning", "thinking walks the reasoning orb")
    await fake.event({
      event: "tool.started",
      seq: 1,
      tool: "terminal",
      preview: "pnpm test",
      tool_call_id: "c1",
    })
    assert.equal(shape(), "working-gyro", "a command spins the gyro")
    await fake.event({
      event: "tool.completed",
      seq: 2,
      tool: "terminal",
      preview: "ok",
      tool_call_id: "c1",
    })
    await fake.event({
      event: "tool.started",
      seq: 3,
      tool: "read_file",
      preview: "app.log",
      tool_call_id: "c2",
    })
    assert.equal(shape(), "searching", "a file read searches with the lens")
    await fake.event({
      event: "tool.completed",
      seq: 4,
      tool: "read_file",
      preview: "ok",
      tool_call_id: "c2",
    })
    await fake.event({
      event: "tool.started",
      seq: 5,
      tool: "web_search",
      preview: "plumber",
      tool_call_id: "c3",
    })
    assert.equal(shape(), "searching-lighthouse", "a web search sweeps the lighthouse")
    await fake.event({
      event: "tool.completed",
      seq: 6,
      tool: "web_search",
      preview: "ok",
      tool_call_id: "c3",
    })
    await fake.event({ event: "message.delta", seq: 7, delta: "Yes, at 3:12." })
    assert.equal(shape(), "working", "writing returns to the working orb")
    assert.ok(
      line()?.querySelector("svg circle"),
      "the status line draws the orb, not the coin face",
    )
    fake.setRows([
      { id: 1, role: "user", content: "Is the backup done?", timestamp: 1 },
      { id: 2, role: "assistant", content: "Yes, at 3:12.", finish_reason: "stop", timestamp: 2 },
    ])
    await fake.event({ event: "run.completed", seq: 8 })
    await fake.end()
    assert.equal(line(), null, "the orb goes at the turn's end")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a message the host can't take stays as not sent, and Try again sends it", async () => {
  await db.profiles.put(profile)
  const fake = host({ refuse: true })
  await mount(screen, async () => {
    await settle()
    await type("Turn the heating down")
    await submit()
    assert.match(log(), /Turn the heating down/)
    assert.match(log(), /Not sent/)
    assert.match(
      find('[role="log"] button[aria-label="Try again"] svg')?.getAttribute("class") ?? "",
      /lucide-play/,
      "Try again is a play symbol",
    )
    assert.match(
      find('[role="log"] button[aria-label="Remove"] svg')?.getAttribute("class") ?? "",
      /lucide-trash-2/,
      "Remove is a trash symbol",
    )
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      fake.seen.push(`${init?.method ?? "GET"} ${String(input).replace(HOST, "")}`)
      return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
    }) as typeof fetch
    await click(find('[role="log"] button[aria-label="Try again"]'))
    assert.equal(
      fake.seen.filter((line) => line === "POST /v1/runs").length,
      3,
      "the send, its one replay with the same key, and Try again",
    )
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

const button = (text: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === text) ?? null

test("a chat shows its to-do list from the transcript with no plugin route", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Move",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  })
  const todo = {
    revision: 2,
    todos: [
      { id: "1", content: "Pack", status: "completed" },
      { id: "2", content: "Move", status: "in_progress" },
    ],
  }
  const rowsWithTodos = (list: typeof todo) => [
    { id: 1, role: "user", content: "Plan the move", timestamp: 1 },
    {
      id: 2,
      role: "assistant",
      content: "",
      timestamp: 2,
      tool_calls: [
        {
          id: "c1",
          type: "function",
          function: { name: "todo_list", arguments: JSON.stringify({ todos: list.todos }) },
        },
      ],
    },
    {
      id: 3,
      role: "tool",
      content: JSON.stringify(list),
      tool_call_id: "c1",
      tool_name: "todo_list",
      timestamp: 3,
    },
    { id: 4, role: "assistant", content: "On it.", finish_reason: "stop", timestamp: 4 },
  ]
  const fake = host({ rows: rowsWithTodos(todo) })
  await mount(screen, async () => {
    await settle()
    const steps = find('button[aria-label="1 of 2 steps done"]')
    assert.ok(steps, "the phone composer shows the Steps count from the transcript")
    assert.ok(steps.closest('[data-slot="composer-box"]')?.querySelector("textarea"))
    assert.match(steps.textContent ?? "", /^Steps\s*1\/2$/, "show the count once, after Steps")
    assert.equal(steps.getAttribute("aria-expanded"), "false")
    const fold = () => document.getElementById(steps.getAttribute("aria-controls")!)
    const rows = () =>
      [...(fold()?.querySelectorAll("li") ?? [])].map((row) => row.lastElementChild?.textContent)
    assert.ok(fold(), "the list folds inside a mounted track")
    assert.equal(fold()?.getAttribute("data-open"), "false", "the tasks start folded")
    assert.ok(fold()?.hasAttribute("inert"), "the folded list takes no press")
    assert.deepEqual(rows(), [], "the rows stay out until the Steps row is tapped")
    await click(steps)
    assert.equal(steps.getAttribute("aria-expanded"), "true")
    assert.equal(fold()?.getAttribute("data-open"), "true")
    assert.equal(fold()?.hasAttribute("inert"), false)
    assert.deepEqual(
      rows(),
      todo.todos.map((item) => item.content),
    )
    assert.equal(find('[role="dialog"]'), null, "Steps expands inline, not in the activity sheet")
    await type("Keep going")
    await submit()
    assert.ok(
      fold()?.querySelector('[role="img"][aria-label="In progress"]'),
      "the active task has a status that assistive technology can read",
    )
    fake.setRows(
      rowsWithTodos({
        revision: 3,
        todos: todo.todos.map((item) => ({ ...item, status: "completed" })),
      }),
    )
    await fake.event({ event: "tool.completed", seq: 0, tool: "todo_list", tool_call_id: "next" })
    await until(
      () => steps.getAttribute("aria-label") === "2 of 2 steps done",
      "the Steps row updates after the host writes the new list",
      400,
    )
    assert.equal(steps.getAttribute("aria-expanded"), "true", "updates keep the list expanded")
    await click(steps)
    assert.equal(fold()?.getAttribute("data-open"), "false")
    assert.ok(fold()?.hasAttribute("inert"), "the closing list takes no press")
    assert.deepEqual(
      rows(),
      todo.todos.map((item) => item.content),
      "the rows stay while the list folds shut",
    )
    await leave()
    assert.deepEqual(rows(), [], "the rows go once the fold has closed")
    await fake.event({ event: "run.completed", seq: 1 })
    await fake.end()
    assert.ok(!fake.seen.some((line) => line.includes("/todos")), "the plugin route is not read")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("the Steps above the composer fold open and shut without moving the chat", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    title: "Backups",
    hermesSessionId: "s1",
    main: true,
    createdAt: 1,
    updatedAt: 2,
    changedAt: 2,
  })
  const todos = [
    { id: "1", content: "Pack", status: "completed" },
    { id: "2", content: "Move", status: "in_progress" },
    { id: "3", content: "Unpack", status: "pending" },
    { id: "4", content: "Rest", status: "pending" },
  ]
  const rows = [
    ...Array.from({ length: 120 }, (_, i) => ({
      id: i + 1,
      role: i % 2 ? "assistant" : "user",
      content: `Line ${i}`,
      timestamp: i + 1,
      ...(i % 2 ? { finish_reason: "stop" } : {}),
    })),
    {
      id: 200,
      role: "assistant",
      content: "",
      timestamp: 200,
      tool_calls: [
        {
          id: "tc1",
          type: "function",
          function: { name: "todo_list", arguments: JSON.stringify({ todos }) },
        },
      ],
    },
    {
      id: 201,
      role: "tool",
      content: JSON.stringify({ revision: 1, todos }),
      tool_call_id: "tc1",
      tool_name: "todo_list",
      timestamp: 201,
    },
    { id: 202, role: "assistant", content: "On it.", finish_reason: "stop", timestamp: 202 },
  ]
  host({ rows })
  try {
    await mount(screen, async () => {
      await settle()
      await settle()
      const steps = await (async () => {
        for (let i = 0; i < 100; i += 1) {
          const found = find('button[aria-label="1 of 4 steps done"]')
          if (found) return found as HTMLElement
          await settle()
        }
        return null
      })()
      assert.ok(steps, "steps row drawn")
      const fold = () =>
        document.getElementById(steps.getAttribute("aria-controls")!) as HTMLElement
      assert.equal(fold()?.dataset.slot, "composer-steps-fold", "the list folds inside a track")
      assert.match(fold().className, /work-fold/, "the fold is the app's animated fold")
      assert.equal(fold().getAttribute("data-open"), "false")
      assert.ok(fold().hasAttribute("inert"), "the closed list takes no press")
      assert.deepEqual([...fold().querySelectorAll("li")], [], "its rows stay out while closed")

      const main = find("main") as HTMLElement
      const logBox = find('[role="log"]') as HTMLElement
      let top = 0
      const padding = () => Number.parseFloat(main.style.paddingBottom) || 0
      // This DOM has no layout: the composer's foot carries the list's height, and the page's
      // scrollHeight carries the foot's measured padding.
      let foldHeight = 0
      Object.defineProperty(fold(), "offsetHeight", {
        configurable: true,
        get: () => foldHeight,
      })
      Object.defineProperty(main, "scrollHeight", {
        configurable: true,
        get: () => 4000 + padding(),
      })
      Object.defineProperty(main, "clientHeight", { configurable: true, get: () => 600 })
      Object.defineProperty(main, "scrollTop", {
        configurable: true,
        get: () => top,
        set: (to: number) => {
          top = to
        },
      })
      main.getBoundingClientRect = () => ({ top: 0, bottom: 600 }) as DOMRect
      logBox.getBoundingClientRect = () => ({ top: 4000 - top, bottom: 4000 - top }) as DOMRect
      const foot = find(".m-foot") as HTMLElement
      const footBase = 140
      Object.defineProperty(foot, "offsetHeight", {
        configurable: true,
        get: () => footBase + foldHeight,
      })
      const watchers = (
        globalThis as unknown as {
          __resizeObservers: { watching: Element[]; report: () => void }[]
        }
      ).__resizeObservers
      const footWatch = watchers.find((one) => one.watching.includes(foot))
      const mainWatch = watchers.find((one) => one.watching.includes(main))
      assert.ok(footWatch && mainWatch, "the foot and the page are watched")
      const report = async (one: typeof footWatch) => {
        await act(async () => one!.report())
        await settle()
      }
      await report(footWatch)
      top = 4000 + padding() - 600
      await act(async () => {
        main.dispatchEvent(new Event("scroll"))
      })
      await settle()
      const pinned = top
      assert.equal(top, 4000 + padding() - 600, "the reader starts at the chat's end")
      const padded = padding()

      foldHeight = 160
      await click(steps)
      assert.match(fold().textContent ?? "", /Pack/)
      assert.equal(fold().getAttribute("data-open"), "true")
      assert.equal(fold().hasAttribute("inert"), false)
      await report(footWatch)
      assert.equal(padding(), padded, "the expanded list does not pad the page")
      await report(mainWatch)
      assert.equal(top, pinned, "opening the Steps leaves the chat where it was")

      await click(steps)
      assert.equal(fold().getAttribute("data-open"), "false")
      assert.ok(fold().hasAttribute("inert"), "the closing list takes no press")
      assert.match(fold().textContent ?? "", /Pack/, "its rows stay while it folds")
      await report(footWatch)
      await report(mainWatch)
      assert.equal(padding(), padded, "the closing list does not pad the page")
      assert.equal(top, pinned, "closing the Steps leaves the chat where it was")
      await leave()
      foldHeight = 0
      await report(footWatch)
      assert.equal(top, pinned, "the chat stays put once the fold has closed")
      assert.deepEqual([...fold().querySelectorAll("li")], [], "the rows go once it has closed")
    })
  } finally {
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("reduced motion removes the folded composer Steps rows at once", async () => {
  const wasReduced = (globalThis as { __reducedMotion?: boolean }).__reducedMotion
  ;(globalThis as { __reducedMotion?: boolean }).__reducedMotion = true
  try {
    await mount(
      <ComposerSteps
        todos={{
          items: [{ id: "1", content: "Pack", status: "completed", depth: 0 }],
        }}
      />,
      async () => {
        const steps = find('button[aria-label="1 of 1 step done"]') as HTMLButtonElement
        const fold = () =>
          document.getElementById(steps.getAttribute("aria-controls")!) as HTMLElement
        await click(steps)
        assert.match(fold().textContent ?? "", /Pack/)
        await click(steps)
        assert.equal(fold().getAttribute("data-open"), "false")
        assert.deepEqual(
          [...fold().querySelectorAll("li")],
          [],
          "the rows go at once without a fold to wait for",
        )
      },
    )
  } finally {
    if (wasReduced === undefined)
      delete (globalThis as { __reducedMotion?: boolean }).__reducedMotion
    else (globalThis as { __reducedMotion?: boolean }).__reducedMotion = wasReduced
  }
})

test("a side thread's turn carries the todo_list hint, and a queued one does", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "car",
    profileId: "p1",
    hermesSessionId: "gots-car",
    title: "Car insurance renewal",
    main: true,
    createdAt: 1,
    updatedAt: 2,
    changedAt: 1,
  })
  const fake = host()
  await mount(screen, async () => {
    await settle()
    await type("Which one is cheaper?")
    await submit()
    const run = fake.bodies.run as { session_id: string; instructions?: string }
    assert.equal(run.session_id, "gots-car")
    assert.match(run.instructions ?? "", /todo_list/, "the turn asks the agent to keep its list")
    await type("And the excess?")
    await submit()
    const queued = fake.bodies.queue as { body: { instructions?: string } }
    assert.match(queued.body.instructions ?? "", /todo_list/, "so does a queued one")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a command waiting on your OK takes the composer's place, and your answer goes to the host", async () => {
  await db.profiles.put(profile)
  const fake = host()
  await mount(screen, async () => {
    await settle()
    await type("Clean the build")
    await submit()
    await fake.event({
      event: "approval.request",
      seq: 0,
      prompt_id: "a1",
      execution_generation: 2,
      command: "rm -rf dist",
      choices: ["once", "session", "deny"],
    })
    assert.ok(find('[aria-label="Hermes wants to run a command"]'), "the card docks")
    assert.equal(find("form textarea"), null, "the composer steps aside")
    assert.match(log(), /Hermes needs your OK below/)
    assert.match(
      document.body.textContent ?? "",
      /rm -rf dist/,
      "with no plain words, the command shows",
    )
    assert.equal(button("Always allow"), null, "an answer the host doesn't offer isn't drawn")
    await click(button("Allow once"))
    await settle()
    assert.deepEqual(fake.bodies["/v1/runs/r1/approval"], {
      request_id: "a1",
      execution_generation: 2,
      choice: "once",
    })
    assert.match(log(), /You allowed it once/)
    assert.ok(find("form textarea"), "the composer is back")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("an answer refused for a delivered turn falls through to the plugin route", async () => {
  await db.profiles.put(profile)
  const fake = host({ delivered: true })
  await mount(screen, async () => {
    await settle()
    await type("Clean the build")
    await submit()
    await fake.event({
      event: "approval.request",
      seq: 0,
      prompt_id: "a1",
      execution_generation: 2,
      command: "rm -rf dist",
      choices: ["once", "deny"],
    })
    await click(button("Allow once"))
    await settle()
    assert.deepEqual(fake.bodies["/api/plugins/gots/runs/r1/approval"], { choice: "once" })
    assert.match(log(), /You allowed it once/)
    await fake.event({
      event: "clarify.request",
      seq: 1,
      prompt_id: "q1",
      execution_generation: 2,
      question: "Open it as a draft?",
      choices: ["Yes", "No"],
    })
    assert.match(log(), /Hermes has a question for you below/)
    await click(button("Yes"))
    await settle()
    assert.deepEqual(fake.bodies["/api/plugins/gots/runs/r1/clarify"], {
      clarify_id: "q1",
      answers: { q1: "Yes" },
      outcome: "submitted",
    })
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a question answered in your own words draws its receipt instead of an answer line", async () => {
  await db.profiles.put(profile)
  const fake = host()
  await mount(screen, async () => {
    await settle()
    await type("Open a PR")
    await submit()
    await fake.event({ event: "tool.started", seq: 0, tool: "clarify", tool_call_id: "c1" })
    await fake.event({
      event: "clarify.request",
      seq: 1,
      prompt_id: "q1",
      question: "Open it as a draft?",
      choices: ["Yes", "No"],
    })
    assert.match(log(), /Hermes has a question for you below/)
    await click(button("Answer in my own words"))
    const input = find("form textarea") as HTMLTextAreaElement
    assert.equal(input.placeholder, "Answer Hermes in your own words")
    await type("As a draft, with tests")
    await submit()
    assert.deepEqual(fake.bodies["/v1/runs/r1/clarify"], {
      request_id: "q1",
      execution_generation: 0,
      answer: "As a draft, with tests",
    })
    const text = log()
    assert.match(text, /Hermes asked/)
    assert.match(text, /Open it as a draft\?/)
    assert.match(text, /As a draft, with tests/)
    assert.match(text, /Instead of/)
    assert.doesNotMatch(text, /You answered in your own words/)
    assert.ok(find("figure"), "the receipt card draws in the log")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a question whose wait ran out sends its question and the answer as a message", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "GIF",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  })
  const question = "Record a demo GIF for the PR?"
  const choices = ["Yes", "No"]
  const fake = host({
    rows: [
      { id: 1, role: "user", content: "Open the PR", timestamp: 1 },
      {
        id: 2,
        role: "assistant",
        content: "",
        timestamp: 2,
        tool_calls: [
          {
            id: "c1",
            type: "function",
            function: {
              name: "clarify",
              arguments: JSON.stringify({ questions: [{ question, choices }] }),
            },
          },
        ],
      },
      {
        id: 3,
        role: "tool",
        tool_call_id: "c1",
        tool_name: "clarify",
        timestamp: 3,
        content: JSON.stringify({
          responses: [
            { question, choices_offered: choices, status: "unanswered", user_response: null },
          ],
          outcome: "timed_out",
        }),
      },
      {
        id: 4,
        role: "assistant",
        content: "I'll leave the GIF out.",
        finish_reason: "stop",
        timestamp: 4,
      },
    ],
  })
  await mount(screen, async () => {
    await settle()
    await until(() => find("[data-asked-card]") !== null, "the timed-out question draws its card")
    assert.match(log(), /No answer/)
    await click(button("Yes"))
    await click(button("Send"))
    await settle()
    const run = fake.bodies.run as { input?: { role: string; content: string }[] } | undefined
    assert.deepEqual(
      run?.input,
      [{ role: "user", content: `Q1. ${question}\nA1. Yes` }],
      "the answer goes to the bot as a numbered pair of the question and the answer",
    )
    assert.match(log(), /Open the PR/)
    assert.match(
      log(),
      /Record a demo GIF for the PR\?[^]*Yes/,
      "your message draws under the card",
    )
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a message sent while the bot works waits as next, or goes into the reply right now", async () => {
  await db.profiles.put(profile)
  const fake = host({ refuseSteer: true })
  await mount(screen, async () => {
    await settle()
    await type("Back up the photos")
    await submit()
    await type("And the videos")
    assert.match(document.body.textContent ?? "", /Hermes is busy\. Send it/, "the edge asks how")
    assert.ok(find('[aria-label="Send next"]'))
    await submit()
    assert.equal((fake.bodies.queue as { text: string }).text, "And the videos")
    assert.deepEqual((fake.bodies.queue as { body: { input: unknown } }).body.input, [
      { role: "user", content: "And the videos" },
    ])
    assert.match(log(), /Next up, after Hermes finishes/, "it waits as next")
    assert.match(
      find('[role="log"] button[aria-label="Send now"] svg')?.getAttribute("class") ?? "",
      /lucide-play/,
      "Send now is a play symbol",
    )
    assert.match(
      find('[role="log"] button[aria-label="Remove"] svg')?.getAttribute("class") ?? "",
      /lucide-trash-2/,
      "Remove is a trash symbol",
    )
    await type("Skip the screenshots")
    await click(button("Right now"))
    assert.ok(find('[aria-label="Send now"]'))
    await submit()
    assert.ok(
      fake.seen.some((line) => line.endsWith("/queue/i1/steer")),
      "it asked to steer",
    )
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("/ lists the bot's skills, and a pick goes into the message", async () => {
  await db.profiles.put(profile)
  host()
  await mount(screen, async () => {
    await settle()
    await type("/")
    await settle()
    const menu = find('[aria-label="Skills and commands"]')
    assert.ok(menu, "the menu opens")
    assert.match(menu?.textContent ?? "", /planPlans the work first/)
    assert.doesNotMatch(menu?.textContent ?? "", /old/, "a skill switched off isn't offered")
    await click(button("planPlans the work first"))
    const field = find("form textarea") as HTMLTextAreaElement
    assert.equal(field.value, "/plan ")
    const marked = find('[data-slot="composer-marks"] [data-pick]')
    assert.equal(marked?.textContent, "/plan", "the picked skill is accented in the field")
    assert.ok(marked?.classList.contains("text-(--hub-fg)"), "with the bot's accent")
    assert.ok(field.classList.contains("text-transparent"), "and the field draws the marked words")
    await leave()
    assert.equal(find('[aria-label="Skills and commands"]'), null, "the menu closes")
    await type("run /plan and /nope now")
    await settle()
    assert.deepEqual(
      [...document.querySelectorAll('[data-slot="composer-marks"] [data-pick]')].map(
        (one) => one.textContent,
      ),
      ["/plan"],
      "only the matched skill is accented, not the rest of the words",
    )
    await type("/")
    await settle()
    assert.ok(find('[aria-label="Skills and commands"]'), "a / opens it again")
    assert.equal(find('[data-slot="composer-marks"]'), null, "an unmatched token is plain")
    await type("")
    await leave()
    assert.equal(find('[aria-label="Skills and commands"]'), null, "taking the / out closes it")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a picked @ thread is accented in the message text", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "home",
    profileId: "p1",
    hermesSessionId: "gots-home",
    title: "Home",
    main: true,
    createdAt: 1,
    updatedAt: 3,
    changedAt: 1,
  })
  await db.conversations.put({
    id: "car",
    profileId: "p1",
    hermesSessionId: "gots-car",
    title: "Car insurance renewal",
    createdAt: 1,
    updatedAt: 2,
    changedAt: 1,
  })
  host()
  await mount(screen, async () => {
    await settle()
    await type("ask @")
    await settle()
    const option = () =>
      [...document.querySelectorAll('[role="option"]')].find((one) =>
        one.textContent?.includes("Car insurance renewal"),
      )
    await until(() => Boolean(option()))
    await click(option() ?? null)
    const field = find("form textarea") as HTMLTextAreaElement
    assert.equal(field.value, "ask @Car insurance renewal ")
    const marked = find('[data-slot="composer-marks"] [data-pick]')
    assert.equal(marked?.textContent, "@Car insurance renewal", "the reference is accented")
    assert.ok(marked?.classList.contains("text-(--hub-fg)"), "with the bot's accent")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a file picked from + is saved on the host and named in the message", async () => {
  await db.profiles.put(profile)
  const fake = host()
  let sent: Record<string, unknown> | undefined
  const answer = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST" && String(input).endsWith("/v1/runs"))
      sent = JSON.parse(String(init.body))
    return answer(input, init)
  }) as typeof fetch
  await mount(screen, async () => {
    await settle()
    await click(find('[aria-label="Add a photo, file or skill"]'))
    const sheet = find('[role="dialog"][aria-label="Add to your message"]')
    assert.ok(sheet, "the sheet opens")
    const input = [...sheet!.querySelectorAll("label")]
      .find((label) => label.textContent?.trim() === "Files")
      ?.querySelector("input") as HTMLInputElement
    const file = new File(["hello"], "notes.txt", { type: "text/plain" })
    Object.defineProperty(input, "files", { value: [file], configurable: true })
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }))
    })
    await settle()
    assert.match(find('[aria-label="Files in your message"]')?.textContent ?? "", /notes\.txt/)
    await type("Summarise this")
    await submit()
    assert.ok(fake.seen.some((line) => line.includes("/attachments?name=notes.txt")))
    const sentInput = ((sent?.input as { content: string }[] | undefined) ?? [])[0]?.content ?? ""
    assert.match(String(sentInput), /Summarise this\n<attachment name="notes\.txt"/)
    assert.match(String(sentInput), /path="\/uploads\/notes\.txt"/)
    assert.match(log(), /notes\.txt/, "your bubble names the file")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a pasted file stages in the chat composer and rides the next send", async () => {
  await db.profiles.put(profile)
  const fake = host()
  let sent: Record<string, unknown> | undefined
  const answer = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST" && String(input).endsWith("/v1/runs"))
      sent = JSON.parse(String(init.body))
    return answer(input, init)
  }) as typeof fetch
  await mount(screen, async () => {
    await settle()
    const field = find("form textarea") as HTMLTextAreaElement
    const file = new File(["hello"], "notes.txt", { type: "text/plain" })
    const event = await paste(field, [file])
    assert.equal(event.defaultPrevented, true, "the composer takes the pasted file")
    assert.match(find('[aria-label="Files in your message"]')?.textContent ?? "", /notes\.txt/)
    assert.equal(
      fake.seen.some((line) => line.includes("/v1/runs")),
      false,
      "a paste sends nothing",
    )
    await type("Summarise this")
    await submit()
    assert.ok(fake.seen.some((line) => line.includes("/attachments?name=notes.txt")))
    const sentInput = ((sent?.input as { content: string }[] | undefined) ?? [])[0]?.content ?? ""
    assert.match(String(sentInput), /Summarise this\n<attachment name="notes\.txt"/)
    assert.match(String(sentInput), /path="\/uploads\/notes\.txt"/)
    assert.match(log(), /notes\.txt/, "your bubble names the file")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a chat's stored pick sends no model while the switch is off", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c-pick-off",
    profileId: "p1",
    hermesSessionId: "gots-pick-off",
    title: "Pick",
    modelChoice: { provider: "anthropic", model: "claude-opus-4-5" },
    createdAt: 1,
    updatedAt: 2,
    changedAt: 1,
  })
  await saveSettings({ developer: true })
  const fake = host()
  await mount(screen, async () => {
    await settle()
    await type("Check the backup")
    await submit()
    const run = fake.bodies.run as Record<string, unknown>
    assert.ok(fake.seen.includes("POST /v1/runs"), "the message went out as a run")
    assert.equal(run.model, undefined, "the stored pick names no model while the switch is off")
    assert.equal(run.provider, undefined, "and no provider")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a chat's stored pick names the model while the switch is on", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c-pick-on",
    profileId: "p1",
    hermesSessionId: "gots-pick-on",
    title: "Pick",
    main: true,
    modelChoice: { provider: "anthropic", model: "claude-opus-4-5" },
    createdAt: 1,
    updatedAt: 2,
    changedAt: 1,
  })
  await saveSettings({ developer: true, composerModelPicker: true })
  const fake = host()
  await mount(screen, async () => {
    await settle()
    await type("Check the backup")
    await submit()
    const run = fake.bodies.run as Record<string, unknown>
    assert.equal(run.model, "claude-opus-4-5", "the stored pick rides the run")
    assert.equal(run.provider, "anthropic", "with its provider")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("no model pill sits in the composer until the Model selector switch is on", async () => {
  await db.profiles.put(profile)
  await saveSettings({ developer: true })
  host()
  await mount(screen, async () => {
    await settle()
    assert.equal(find('[aria-label^="Model:"]'), null)
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("the Developer switch shows the composer's model pill, and a pick rides the chat's run", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c-choose",
    profileId: "p1",
    hermesSessionId: "gots-choose",
    title: "Choose",
    main: true,
    createdAt: 1,
    updatedAt: 2,
    changedAt: 1,
  })
  await saveSettings({ developer: true, composerModelPicker: true })
  const fake = host()
  await mount(screen, async () => {
    await settle()
    const pill = () => find('[aria-label^="Model:"]')
    await until(
      () => (pill()?.getAttribute("aria-label") ?? "").startsWith("Model: deepseek-v3.2"),
      "the pill names the bot's own model in the controls row",
    )
    const controls = find('[data-slot="composer-controls"]')
    assert.ok(
      pill() && controls?.contains(pill()),
      "the pill stands in the composer controls row beside +",
    )
    await click(pill())
    const sheet = () => find('[role="dialog"][aria-label="Model"]')
    await until(() => sheet() !== null, "the model chooser sheet opens")
    const row = (text: string) =>
      [...(sheet()?.querySelectorAll("button") ?? [])].find((one) =>
        one.textContent?.includes(text),
      ) ?? null
    await until(() => row("Anthropic") !== null, "the host's providers are listed")
    await click(row("Anthropic"))
    await until(() => row("claude-opus-4-5") !== null, "Anthropic's models are listed")
    await click(row("claude-opus-4-5"))
    await until(
      () => (pill()?.getAttribute("aria-label") ?? "").startsWith("Model: claude-opus-4-5"),
      "the pill names the pick",
    )
    let stored: Conversation | undefined
    for (let tries = 0; tries < 100; tries++) {
      stored = await db.conversations.get("c-choose")
      if (stored?.modelChoice?.model === "claude-opus-4-5") break
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    assert.deepEqual(
      stored?.modelChoice,
      { provider: "anthropic", model: "claude-opus-4-5" },
      "the pick is kept on this chat",
    )
    await type("Check the backup")
    await submit()
    const run = fake.bodies.run as Record<string, unknown>
    assert.equal(run.model, "claude-opus-4-5", "the chat's run names the pick")
    assert.equal(run.provider, "anthropic", "with its provider")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("choosing the bot's own model clears this chat's pick to the empty marker", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c-own",
    profileId: "p1",
    hermesSessionId: "gots-own",
    title: "Own",
    main: true,
    modelChoice: { provider: "anthropic", model: "claude-opus-4-5" },
    createdAt: 1,
    updatedAt: 2,
    changedAt: 1,
  })
  await saveSettings({ developer: true, composerModelPicker: true })
  const fake = host()
  await mount(screen, async () => {
    await settle()
    const pill = () => find('[aria-label^="Model:"]')
    await until(
      () => (pill()?.getAttribute("aria-label") ?? "").startsWith("Model: claude-opus-4-5"),
      "the pill names the chat's stored pick",
    )
    await click(pill())
    const sheet = () => find('[role="dialog"][aria-label="Model"]')
    await until(() => sheet() !== null, "the model chooser sheet opens")
    const own = [...(sheet()?.querySelectorAll("button") ?? [])].find((one) =>
      (one.textContent ?? "").includes("Hermes’s own"),
    )
    assert.ok(own, "the bot's own row stands above the providers")
    await click(own ?? null)
    await until(
      () => (pill()?.getAttribute("aria-label") ?? "").startsWith("Model: deepseek-v3.2"),
      "the pill names the bot's own model again",
    )
    let stored: Conversation | undefined
    for (let tries = 0; tries < 100; tries++) {
      stored = await db.conversations.get("c-own")
      if (stored?.modelChoice?.model === "") break
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    assert.deepEqual(
      stored?.modelChoice,
      { provider: "", model: "" },
      "the chat keeps the empty marker, not no field",
    )
    await type("Check the backup")
    await submit()
    const run = fake.bodies.run as Record<string, unknown>
    assert.equal(run.model, undefined, "the run names no model")
    assert.equal(run.provider, undefined, "and no provider")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("the model selector hides the effort meter and carries the thinking levels", async () => {
  await db.profiles.put(profile)
  await saveSettings({ developer: true, composerModelPicker: true })
  const fake = host({ thinking: true })
  await mount(screen, async () => {
    await settle()
    const pill = () => find('[aria-label^="Model:"]')
    await until(
      () => (pill()?.getAttribute("aria-label") ?? "").startsWith("Model: deepseek-v3.2"),
      "the model pill draws",
    )
    await until(
      () => fake.seen.some((line) => line.includes("/v1/capabilities")),
      "the host is asked whether it reads run options",
    )
    await settle()
    assert.equal(
      find('button[aria-label^="Effort:"]'),
      null,
      "the effort meter is hidden while the model selector stands",
    )
    assert.equal(
      pill()?.firstElementChild?.getAttribute("data-provider-mark"),
      "deepseek",
      "the model pill starts with the model's provider mark",
    )
    assert.equal(
      /LLMBenchmark|BenchLM|score/i.test(pill()?.getAttribute("aria-label") ?? ""),
      false,
      "and the pill names no score",
    )
    assert.doesNotMatch(pill()?.textContent ?? "", /LLMBenchmark|BenchLM|50/, "nor shows a score")
    await click(pill())
    const sheet = () => find('[role="dialog"][aria-label="Model"]')
    await until(() => sheet() !== null, "the model chooser sheet opens")
    assert.equal(
      /LLMBenchmark|BenchLM/.test(sheet()?.textContent ?? ""),
      false,
      "no model scores in the chooser",
    )
    assert.equal(
      [...sheet()!.querySelectorAll("[aria-label]")].some((one) =>
        /LLMBenchmark|BenchLM/.test(one.getAttribute("aria-label") ?? ""),
      ),
      false,
      "nor in any model row's name",
    )
    const thinkingRow = [...sheet()!.querySelectorAll("button")].find((one) =>
      (one.getAttribute("aria-label") ?? "").startsWith("Effort:"),
    )
    assert.ok(thinkingRow, "the selector carries the Effort row")
    assert.equal(
      thinkingRow?.getAttribute("aria-label"),
      "Effort: Medium",
      "and names the bot's own level",
    )
    await click(thinkingRow ?? null)
    await until(
      () => sheet()?.querySelector('[role="menuitemradio"]') !== null,
      "the thinking levels open inside the selector",
    )
    const low = [...(sheet()?.querySelectorAll('[role="menuitemradio"]') ?? [])].find((one) =>
      (one.textContent ?? "").startsWith("Low"),
    )
    await click(low ?? null)
    await leave()
    assert.equal(
      find('[role="dialog"][aria-label="Model"]'),
      null,
      "choosing a level closes the selector",
    )
    assert.equal(
      "thinking" in (await getSettings()),
      false,
      "the device keeps no thinking level of its own",
    )
    await type("Check the backup")
    await submit()
    const run = fake.bodies.run as Record<string, unknown>
    assert.deepEqual(
      run.model_options,
      { reasoning_effort: "low" },
      "the next run carries the level from the selector",
    )
    let made: Conversation | undefined
    for (let tries = 0; tries < 100; tries++) {
      made = (await db.conversations.toArray())[0]
      if (made?.thinking === "low") break
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    assert.equal(
      made?.thinking,
      "low",
      "the new chat keeps the thinking level picked in the selector",
    )
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("with the model selector off, the effort meter stays beside +", async () => {
  await db.profiles.put(profile)
  await saveSettings({ developer: true })
  const fake = host({ thinking: true })
  await mount(screen, async () => {
    await settle()
    await until(
      () => fake.seen.some((line) => line.includes("/v1/capabilities")),
      "the host is asked whether it reads run options",
    )
    await until(() => find('button[aria-label^="Effort:"]') !== null, "the effort meter draws")
    assert.ok(
      find('[data-slot="composer-controls"]')?.contains(find('button[aria-label^="Effort:"]')),
      "the effort meter stands in the controls row beside +",
    )
    assert.equal(find('[aria-label^="Model:"]'), null, "and no model pill draws")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("the model selector keeps the effort meter hidden when the host lists no models", async () => {
  await db.hostAnswers.clear()
  await db.profiles.put(profile)
  await saveSettings({ developer: true, composerModelPicker: true })
  const fake = host({ thinking: true, modelOptions: false })
  await mount(screen, async () => {
    await settle()
    await until(
      () => fake.seen.some((line) => line.includes("/v1/capabilities")),
      "the host is asked whether it reads run options",
    )
    await until(
      () => fake.seen.some((line) => line.includes("/api/model/options")),
      "the host is asked for its models",
    )
    await new Promise((resolve) => setTimeout(resolve, 120))
    assert.equal(
      find('[aria-label^="Model:"]'),
      null,
      "no model pill where the host lists no models",
    )
    assert.equal(
      find('button[aria-label^="Effort:"]'),
      null,
      "and the effort meter stays hidden while the selector is on",
    )
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a host whose model options route never answers draws no pill", async () => {
  await db.hostAnswers.clear()
  await db.profiles.put(profile)
  await saveSettings({ developer: true, composerModelPicker: true })
  const fake = host({ hangModelOptions: true })
  await mount(screen, async () => {
    await settle()
    await until(
      () => fake.seen.some((line) => line.includes("/api/model/options")),
      "the host is asked for its models",
    )
    assert.equal(
      find('[aria-label^="Model:"]'),
      null,
      "a host that never answers its models draws no pill",
    )
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a new chat's own row keeps the empty marker when its first send makes the chat", async () => {
  await db.profiles.put(profile)
  await saveSettings({ developer: true, composerModelPicker: true })
  host()
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/threads/new"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      const pill = () => find('[aria-label^="Model:"]')
      await until(() => pill() !== null, "the model pill draws on a new thread")
      await click(pill())
      const sheet = () => find('[role="dialog"][aria-label="Model"]')
      await until(() => sheet() !== null, "the model chooser sheet opens")
      const own = [...(sheet()?.querySelectorAll("button") ?? [])].find((one) =>
        (one.textContent ?? "").includes("Hermes’s own"),
      )
      assert.ok(own, "the bot's own row stands above the providers")
      await click(own ?? null)
      await type("Check the backup")
      await submit()
      const rows = await madeChats()
      assert.equal(rows.length, 1, "the first send made the chat")
      assert.deepEqual(
        rows[0].modelChoice,
        { provider: "", model: "" },
        "the created chat keeps the empty marker",
      )
    },
  )
  await db.conversations.clear()
  await db.profiles.clear()
})

test("the Threads launcher keeps model selection in its new-thread writer and starts on that pick", async () => {
  await db.hostAnswers.clear()
  await db.profiles.put(profile)
  await saveSettings({ developer: true, composerModelPicker: true })
  const fake = host()
  try {
    await mount(atRoute("/bot/p1/threads"), async () => {
      await settle()
      await until(() => !!find("[data-start-box] textarea"), "the compact launcher loads")
      assert.equal(
        find('[aria-label^="Model:"]'),
        null,
        "model controls stay in the expanded writer",
      )
      await click(find("[data-start-box] textarea"))
      await settle()
      const pill = () => find('[aria-label^="Model:"]')
      await until(
        () => (pill()?.getAttribute("aria-label") ?? "").startsWith("Model: deepseek-v3.2"),
        "the Threads list box draws the model pill",
      )
      const controls = find('[data-slot="composer-controls"]')
      assert.ok(pill() && controls?.contains(pill()), "the pill stands in the controls row")
      assert.equal(
        find('[aria-label^="Effort:"]'),
        null,
        "the effort meter hides while the selector is on",
      )
      await pickModel("Anthropic", "claude-opus-4-5")
      await type("Check the backup")
      await submit()
      const rows = await madeChats()
      assert.equal(rows.length, 1, "the first send made the chat")
      assert.deepEqual(
        rows[0].modelChoice,
        { provider: "anthropic", model: "claude-opus-4-5" },
        "the created chat keeps the pick",
      )
      await until(() => fake.bodies.run !== undefined, "the run went out")
      const run = fake.bodies.run as Record<string, unknown>
      assert.equal(run.model, "claude-opus-4-5", "the run names the pick")
      assert.equal(run.provider, "anthropic", "with its provider")
    })
  } finally {
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a start without a pick creates a chat with no modelChoice", async () => {
  await db.hostAnswers.clear()
  await db.profiles.put(profile)
  await saveSettings({ developer: true, composerModelPicker: true })
  const fake = host()
  try {
    await mount(atRoute("/bot/p1/threads"), async () => {
      await settle()
      await until(() => !!find("[data-start-box] textarea"), "the compact launcher loads")
      assert.equal(
        find('[aria-label^="Model:"]'),
        null,
        "model controls stay in the expanded writer",
      )
      await click(find("[data-start-box] textarea"))
      await settle()
      await until(() => find('[aria-label^="Model:"]') !== null, "the model pill draws")
      await type("Plain start")
      await submit()
      const rows = await madeChats()
      assert.equal(rows.length, 1, "the first send made the chat")
      assert.equal(rows[0].modelChoice, undefined, "a start that never picked writes no pick")
      await until(() => fake.bodies.run !== undefined, "the run went out")
    })
  } finally {
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("the Code launcher keeps model selection in its native start writer and starts on that pick", async () => {
  await db.hostAnswers.clear()
  await db.profiles.put(codeProfile)
  await saveSettings({ developer: true, composerModelPicker: true })
  const fake = host({
    features: ["projects", "sessions", "todos", "prs_batch"],
    projects: [CODE_PROJECT],
  })
  try {
    await mount(atRoute("/bot/p1/code"), async () => {
      await settle()
      await until(() => !!find("[data-start-box] textarea"), "the compact launcher loads")
      assert.equal(
        find('[aria-label^="Model:"]'),
        null,
        "model controls stay in the expanded writer",
      )
      await click(find("[data-start-box] textarea"))
      await settle()
      await settle()
      await settle()
      await pickModel("Anthropic", "claude-opus-4-5")
      await type("Fix the login bug")
      await submit()
      const rows = await madeChats()
      assert.equal(rows.length, 1, "the first send made the chat")
      assert.equal(rows[0].projectId, "gots", "the chat is a session in its project")
      assert.deepEqual(
        rows[0].modelChoice,
        { provider: "anthropic", model: "claude-opus-4-5" },
        "the created chat keeps the pick",
      )
      await until(() => fake.bodies.run !== undefined, "the run went out")
      const run = fake.bodies.run as Record<string, unknown>
      assert.equal(run.model, "claude-opus-4-5", "the run names the pick")
      assert.equal(run.provider, "anthropic", "with its provider")
    })
  } finally {
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("the New code session box draws the model pill and starts its chat on the pick", async () => {
  await db.hostAnswers.clear()
  await db.profiles.put(codeProfile)
  await saveSettings({ developer: true, composerModelPicker: true })
  const fake = host({
    features: ["projects", "sessions", "todos", "prs_batch"],
    projects: [CODE_PROJECT],
  })
  try {
    await mount(atRoute("/bot/p1/code/new"), async () => {
      await settle()
      await settle()
      await settle()
      await pickModel("Anthropic", "claude-opus-4-5")
      await type("Fix the login bug")
      await submit()
      const rows = await madeChats()
      assert.equal(rows.length, 1, "the first send made the chat")
      assert.equal(rows[0].projectId, "gots", "the chat is a session in its project")
      assert.deepEqual(
        rows[0].modelChoice,
        { provider: "anthropic", model: "claude-opus-4-5" },
        "the created chat keeps the pick",
      )
      await until(() => fake.bodies.run !== undefined, "the run went out")
      const run = fake.bodies.run as Record<string, unknown>
      assert.equal(run.model, "claude-opus-4-5", "the run names the pick")
      assert.equal(run.provider, "anthropic", "with its provider")
    })
  } finally {
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a host with no model options route draws no pill", async () => {
  await db.hostAnswers.clear()
  await db.profiles.put(profile)
  await saveSettings({ developer: true, composerModelPicker: true })
  const fake = host({ modelOptions: false })
  await mount(screen, async () => {
    await settle()
    await until(
      () => fake.seen.some((line) => line.includes("/api/model/options")),
      "the host is asked for its models",
    )
    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.equal(find('[aria-label^="Model:"]'), null, "no pill where the host lists no models")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a reply ends on Copy, Read it aloud and Make it a thread, then how long ago it was written", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Backup",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  })
  // Half a minute into the minute, so a clock read a few seconds late still says five.
  const sent = Math.floor(Date.now() / 1000) - 5 * 60 - 30
  const fake = host()
  fake.setRows([
    { id: 1, role: "user", content: "Is the backup done?", timestamp: sent },
    {
      id: 2,
      role: "assistant",
      content: "Yes, at 3:12.",
      finish_reason: "stop",
      timestamp: sent,
    },
  ])
  const written: string[] = []
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        written.push(text)
      },
    },
  })
  await mount(screen, async () => {
    await settle()
    const row = find('[data-slot="reply-actions"]')
    assert.ok(row, "the reply ends on its symbols")
    assert.deepEqual(
      [...(row?.querySelectorAll("button") ?? [])].map((one) => one.getAttribute("aria-label")),
      ["Copy this text", "Read it aloud", "Make it a thread"],
      "Copy, Read it aloud, then the thread symbol",
    )
    assert.equal(row?.querySelector("time")?.textContent, "5m ago", "and the age at its end")
    await click(row?.querySelector('button[aria-label="Copy this text"]') ?? null)
    assert.deepEqual(written, ["Yes, at 3:12."])
    await click(row?.querySelector('button[aria-label="Read it aloud"]') ?? null)
    assert.equal(fake.bodies.speak, "Yes, at 3:12.")
    await click(row?.querySelector('button[aria-label="Make it a thread"]') ?? null)
    await settle()
    assert.match(
      (find("textarea") as HTMLTextAreaElement | null)?.value ?? "",
      /> Yes, at 3:12\./,
      "the thread opens quoting the message",
    )
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("on a Gots CLI host a reply ends on Copy and Make it a thread, with no Read it aloud", async () => {
  // Its own host path, so the plugin info another case cached doesn't answer for it.
  await db.profiles.put({ ...profile, baseUrl: `${HOST}/cli/v1` })
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Backup",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  })
  const fake = host({ runtime: "claude", features: ["chats", "continuous_talk"] })
  fake.setRows([
    { id: 1, role: "user", content: "Is the backup done?", timestamp: 1 },
    { id: 2, role: "assistant", content: "Yes, at 3:12.", finish_reason: "stop", timestamp: 2 },
  ])
  await mount(screen, async () => {
    await settle()
    await until(
      () => fake.seen.some((one) => one.endsWith("/info")),
      "the chat read what the host offers",
    )
    await settle()
    const labels = () =>
      [...document.querySelectorAll('[data-slot="reply-actions"] button')].map((one) =>
        one.getAttribute("aria-label"),
      )
    await until(() => labels().length > 0, "the reply ends on its symbols")
    assert.deepEqual(
      labels(),
      ["Copy this text", "Make it a thread"],
      "Copy and the thread symbol, with no Read it aloud",
    )
    assert.equal(find('[aria-label="Read it aloud"]'), null, "nothing in the chat reads aloud")
    assert.equal(find('[aria-label="Start a call"]'), null, "and the composer offers no call")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("on a Gots CLI host that lists speak a reply offers Read it aloud", async () => {
  // Its own host path, so the plugin info another case cached doesn't answer for it.
  await db.profiles.put({ ...profile, baseUrl: `${HOST}/cli-speaks/v1` })
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Backup",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  })
  const fake = host({ runtime: "claude", features: ["chats", "speak"] })
  fake.setRows([
    { id: 1, role: "user", content: "Is the backup done?", timestamp: 1 },
    { id: 2, role: "assistant", content: "Yes, at 3:12.", finish_reason: "stop", timestamp: 2 },
  ])
  await mount(screen, async () => {
    await settle()
    await until(
      () => fake.seen.some((one) => one.endsWith("/info")),
      "the chat read what the host offers",
    )
    await settle()
    const labels = () =>
      [...document.querySelectorAll('[data-slot="reply-actions"] button')].map((one) =>
        one.getAttribute("aria-label"),
      )
    await until(() => labels().length > 0, "the reply ends on its symbols")
    assert.deepEqual(
      labels(),
      ["Copy this text", "Read it aloud", "Make it a thread"],
      "the CLI host that lists speak offers Read it aloud",
    )
    const row = find('[data-slot="reply-actions"]')
    await click(row?.querySelector('button[aria-label="Read it aloud"]') ?? null)
    assert.equal(fake.bodies.speak, "Yes, at 3:12.", "the press speaks the block")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("your own message ends on its age, Read it aloud and Copy, and offers no thread", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Backup",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  })
  // Half an hour into the hour, so a clock read a few seconds late still says two.
  const sent = Math.floor(Date.now() / 1000) - 2 * 60 * 60 - 30 * 60
  host().setRows([
    { id: 1, role: "user", content: "Is the backup done?", timestamp: sent },
    {
      id: 2,
      role: "assistant",
      content: "Yes, at 3:12.",
      finish_reason: "stop",
      timestamp: sent + 1,
    },
  ])
  await mount(screen, async () => {
    await settle()
    const row = find('[data-slot="my-actions"]')
    assert.ok(row, "your message ends on its own row")
    assert.equal(row?.firstElementChild?.tagName, "TIME", "the age comes first")
    assert.equal(row?.querySelector("time")?.textContent, "2h ago")
    assert.deepEqual(
      [...(row?.querySelectorAll("button") ?? [])].map((one) => one.getAttribute("aria-label")),
      ["Read it aloud", "Copy this text"],
      "the reply's row reversed, with no thread symbol",
    )
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("/thread in Main starts a side thread off screen and leaves a card where it was said", async () => {
  await db.profiles.put(profile)
  const fake = host()
  fake.setRows([{ id: 1, role: "assistant", content: "Here whenever you need me.", timestamp: 1 }])
  await mount(screen, async () => {
    await settle()
    await type("/thread Plan my Lisbon weekend")
    await submit()
    assert.equal(
      (find("form textarea") as HTMLTextAreaElement).value,
      "",
      "the words leave the box",
    )
    const card = [...document.querySelectorAll("button")].find((one) =>
      /Plan my Lisbon weekend/.test(one.textContent ?? ""),
    )
    assert.ok(card, "a card lands where the message was said")
    assert.match(card.textContent ?? "", /side thread/, "and says it runs there")
    assert.doesNotMatch(
      document.querySelector('[role="log"]')?.textContent ?? "",
      /^\/thread Plan my Lisbon weekend$/m,
      "Main shows no message for it",
    )
    assert.ok(
      fake.seen.some((line) => line.startsWith("POST") && line.endsWith("/v1/runs")),
      "and the prompt runs on the host",
    )
    // The card opens the thread once the chat has its id, and its Back returns to Main.
    const ready = [...document.querySelectorAll("button")].find((one) =>
      /Plan my Lisbon weekend/.test(one.textContent ?? ""),
    )
    assert.equal(
      ready?.hasAttribute("aria-disabled"),
      false,
      "the card is tappable once the chat exists",
    )
    await click(ready ?? null)
    await settle()
    assert.ok(
      find('button[aria-label="Back to Main chat"]'),
      "a thread opened from Main's card goes back to Main",
    )
    assert.equal(
      [...document.querySelectorAll('[role="log"] button')].filter((one) =>
        /side thread/.test(one.textContent ?? ""),
      ).length,
      0,
      "Main's cards stay in Main, not in the thread they opened",
    )
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a reply block copies and reads aloud its words through the host's voice", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Backup",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  })
  const fake = host()
  fake.setRows([
    { id: 1, role: "user", content: "Is the backup done?", timestamp: 1 },
    { id: 2, role: "assistant", content: "Yes, at 3:12.", finish_reason: "stop", timestamp: 2 },
  ])
  const written: string[] = []
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        written.push(text)
      },
    },
  })
  await mount(screen, async () => {
    await settle()
    const row = find('[data-slot="reply-actions"]')
    const copy = row?.querySelector('button[aria-label="Copy this text"]')
    assert.ok(copy, "the reply block offers Copy")
    await click(copy)
    assert.deepEqual(written, ["Yes, at 3:12."])
    const speak = row?.querySelector('button[aria-label="Read it aloud"]')
    assert.ok(speak, "the reply block offers Read it aloud")
    await click(speak)
    assert.equal(fake.bodies.speak, "Yes, at 3:12.")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("reading a second reply aloud speaks it while the first is still playing", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Backup",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  })
  const sent = Math.round(Date.now() / 1000) - 60
  const fake = host()
  fake.setRows([
    { id: 1, role: "user", content: "First question", timestamp: sent },
    {
      id: 2,
      role: "assistant",
      content: "First answer.",
      finish_reason: "stop",
      timestamp: sent + 1,
    },
    { id: 3, role: "user", content: "Second question", timestamp: sent + 2 },
    {
      id: 4,
      role: "assistant",
      content: "Second answer.",
      finish_reason: "stop",
      timestamp: sent + 3,
    },
  ])
  class FakeAudio {
    src = ""
    paused = true
    onended: (() => void) | null = null
    onerror: (() => void) | null = null
    async play() {
      this.paused = false
    }
    pause() {
      this.paused = true
    }
  }
  ;(globalThis as { Audio?: unknown }).Audio = FakeAudio
  await mount(screen, async () => {
    await settle()
    const rows = [...document.querySelectorAll('[role="log"] [data-slot="reply-actions"]')]
    assert.equal(rows.length, 2, "each reply ends on its own row")
    await click(rows[0].querySelector('button[aria-label="Read it aloud"]'))
    await settle()
    assert.deepEqual(fake.speaks, ["First answer."])
    await click(rows[1].querySelector('button[aria-label="Read it aloud"]'))
    await settle()
    assert.deepEqual(
      fake.speaks,
      ["First answer.", "Second answer."],
      "the second press speaks instead of stopping the first",
    )
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

/** A device with a mic that records "voice" each time it stops. */
function mic() {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
  })
  class FakeRecorder {
    static isTypeSupported = (type: string) => type === "audio/webm"
    state = "inactive"
    mimeType = "audio/webm"
    ondataavailable?: (event: { data: Blob }) => void
    onstop?: () => void
    private listeners: (() => void)[] = []
    start() {
      this.state = "recording"
    }
    stop() {
      this.state = "inactive"
      this.ondataavailable?.({ data: new Blob(["voice"], { type: "audio/webm" }) })
      this.onstop?.()
      for (const one of this.listeners) one()
    }
    addEventListener(_: string, listener: () => void) {
      this.listeners.push(listener)
    }
  }
  ;(globalThis as { MediaRecorder?: unknown }).MediaRecorder = FakeRecorder
}

/** The audio context a live take reads samples from, with one frame the test can feed. */
function liveAudio() {
  const realAudio = globalThis.AudioContext
  const realGetContext = window.HTMLCanvasElement.prototype.getContext
  Object.defineProperty(window.HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    writable: true,
    value: () => null,
  })
  let capture: ((event: unknown) => void) | undefined
  class FakeAudio {
    sampleRate = 16000
    destination = {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor() {
      return {
        connect() {},
        disconnect() {},
        set onaudioprocess(fn: ((event: unknown) => void) | undefined) {
          capture = fn
        },
      }
    }
    createAnalyser() {
      return { fftSize: 512, getByteTimeDomainData() {} }
    }
    async close() {}
    async resume() {}
  }
  globalThis.AudioContext = FakeAudio as unknown as typeof AudioContext
  const push = async (level: number, samples = 4096) => {
    await act(async () => {
      capture?.({ inputBuffer: { getChannelData: () => new Float32Array(samples).fill(level) } })
    })
    await settle()
  }
  return {
    feed: () => push(0.1, 4000),
    speak: () => push(0.1),
    push: (level: number) => push(level),
    restore: () => {
      globalThis.AudioContext = realAudio
      window.HTMLCanvasElement.prototype.getContext = realGetContext
    },
  }
}

const voiceBar = () => find('[role="group"][aria-label="Talking to the bot"]')
const inBar = (label: string) => voiceBar()?.querySelector(`[aria-label="${label}"]`) ?? null

test("the mic opens the voice bar, and Stop puts the host's words in the box", async () => {
  await db.profiles.put(profile)
  const fake = host()
  mic()
  await mount(screen, async () => {
    await settle()
    await click(find('[aria-label="Talk"]'))
    await settle()
    assert.ok(voiceBar(), "the voice bar takes the box's place")
    assert.ok(inBar("Cancel") && inBar("Send"), "it has Cancel and Send")
    await click(inBar("Stop"))
    await settle()
    assert.ok(fake.seen.some((line) => /dictation\/[^/]+\/piece\?index=0/.test(line)))
    assert.deepEqual(fake.bodies.confirm, { pieces: 1 })
    assert.equal(voiceBar(), null, "the box comes back")
    assert.equal((find("form textarea") as HTMLTextAreaElement).value, "turn the heating down")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

const hostPracticeScreen = (lineup = false) => (
  <MemoryRouter
    initialEntries={[
      {
        pathname: "/bot/p1/threads/new",
        state: {
          practice: "host-stt",
          hubTrail: { root: lineup ? "/all/chat" : "/bot/p1/chat", depth: 2, backTo: "Profile" },
        },
      },
    ]}
  >
    <Routes>
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
    </Routes>
  </MemoryRouter>
)

test("Host STT guide opens the real unsent new-thread composer and records only when asked", async () => {
  await db.profiles.bulkPut([
    profile,
    { ...profile, id: "p2", botId: "p2", name: "Scout", baseUrl: "https://scout.invalid/v1" },
  ])
  const fake = host()
  mic()
  // The user's existing device setting can be on. The host walkthrough must still test the host.
  const globalShell = globalThis as { __TAURI_INTERNALS__?: unknown }
  const realShell = globalShell.__TAURI_INTERNALS__
  const native: string[] = []
  globalShell.__TAURI_INTERNALS__ = {
    invoke: async (command: string) => {
      native.push(command)
      if (command === "dictation_state")
        return {
          recommended: "nano",
          selected: "nano",
          models: [{ id: "nano", phase: "ready" }],
          cleanup: "normal",
        }
      if (command === "hold_settings")
        return { enabled: false, key: ["AltRight"], look: "dune", localTranscription: true }
      if (command === "dictation_set_smart_switch") return undefined
      throw new Error(command)
    },
  }
  try {
    await mount(hostPracticeScreen(true), async () => {
      await until(() => Boolean(find("[data-setup-tip]")), "Host STT practice appears")
      assert.ok(find('[data-setup-anchor="host-stt-mic"]'))
      assert.match(find("[data-setup-tip]")?.textContent ?? "", /Try dictation/)
      assert.equal((find("form textarea") as HTMLTextAreaElement).value, "")
      assert.ok(
        find('textarea[aria-label="Message Hermes"]'),
        "the selected bot’s new-thread composer is open, including in Lineup",
      )
      assert.equal(voiceBar(), null, "the guide does not turn the mic on")
      assert.ok(
        !fake.seen.some((line) => /POST .*dictation.*(?:piece|confirm|live)/.test(line)),
        fake.seen.join("; "),
      )
      await click(find('[data-setup-anchor="host-stt-mic"]'))
      await settle()
      assert.ok(voiceBar(), "host mic starts, even with local model enabled")
      assert.ok(find('[data-setup-anchor="host-stt-stop"]'))
      assert.equal(inBar("Send"), null, "a practice recording can only become draft text")
      await click(inBar("Stop"))
      await until(
        () =>
          (find("form textarea") as HTMLTextAreaElement | null)?.value === "turn the heating down",
        "the host’s final transcript appears in the actual composer",
      )
      assert.match(find("[data-setup-tip]")?.textContent ?? "", /You’ve dictated a draft/)
      assert.ok(
        fake.seen.some((line) => /dictation\/[^/]+\/piece\?index=0/.test(line)),
        fake.seen.join("; "),
      )
      assert.deepEqual(fake.bodies.confirm, { pieces: 1 })
      assert.ok(
        !fake.seen.some((line) => /POST https:\/\/scout.invalid.*dictation/.test(line)),
        "no recording reaches the other bot",
      )
      assert.ok(
        !fake.seen.some(
          (line) =>
            line === "POST /v1/runs" || (line.startsWith("POST") && line.endsWith("/dictations")),
        ),
        fake.seen.join("; "),
      )
      assert.equal(await db.conversations.count(), 0, "no chat exists until it is sent")
      // Other mounted settings hooks may read the model; the take itself must never use it.
      assert.ok(!native.includes("dictation_transcribe"), native.join("; "))
      const done = Array.from(document.querySelectorAll("[data-setup-tip] button")).find(
        (b) => b.textContent === "Done",
      )
      await click(done ?? null)
      await until(() => !find("[data-setup-tip]"), "the guide closes")
      assert.equal((find("form textarea") as HTMLTextAreaElement).value, "turn the heating down")
    })
  } finally {
    globalShell.__TAURI_INTERNALS__ = realShell
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("leaving the Host STT guide cancels a recording and restores the ordinary new-thread controls", async () => {
  await db.profiles.put(profile)
  const fake = host()
  mic()
  await mount(hostPracticeScreen(), async () => {
    await until(() => Boolean(find("[data-setup-tip]")), "Host STT practice appears")
    await click(find('[data-setup-anchor="host-stt-mic"]'))
    await settle()
    assert.ok(voiceBar())
    await click(find('[aria-label="Exit setup guide"]'))
    await until(() => !find("[data-setup-tip]") && !voiceBar(), "both guide and recorder close")
    assert.equal(find('[data-setup-anchor="host-stt-mic"]'), null)
    assert.equal((find("form textarea") as HTMLTextAreaElement).value, "")
    assert.ok(!fake.seen.some((line) => line.endsWith("/confirm") || line === "POST /v1/runs"))
    await click(find('[aria-label="Talk"]'))
    await settle()
    assert.ok(inBar("Send"), "normal dictation is back")
    await click(inBar("Cancel"))
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("selected live cloud provider uses the real Dune and immediately permits another take", async () => {
  await db.profiles.put(profile)
  let allowLive!: () => void
  const liveStart = new Promise<void>((resolve) => {
    allowLive = resolve
  })
  let failLive = false
  const fake = host({
    liveDictation: true,
    liveStart: async () => {
      await liveStart
      return !failLive
    },
  })
  mic()
  const audio = liveAudio()
  try {
    await mount(screen, async () => {
      await settle()
      await click(find('[aria-label="Talk"]'))
      await settle()
      assert.ok(
        find('[data-slot="local-dictation"]'),
        "cloud gets the Dune before the remote session answers",
      )
      assert.ok(
        fake.seen.some((line) => /\/live\/start$/.test(line)),
        fake.seen.join("; "),
      )
      await act(async () => allowLive())
      await audio.feed()
      assert.ok(
        voiceBar()?.textContent?.includes("heating"),
        "partial transcript appears before Stop",
      )
      await click(inBar("Stop"))
      await settle()
      assert.equal((find("form textarea") as HTMLTextAreaElement).value, "turn the heating down")
      await click(find('[aria-label="Talk"]'))
      await settle()
      assert.ok(
        find('[data-slot="local-dictation"]'),
        "the live take uses Dune on words already in the box",
      )
      assert.equal(
        find('[aria-label="Transcript"]')?.textContent,
        "turn the heating down",
        "the landed words show muted in Dune",
      )
      await click(inBar("Cancel"))
      await settle()
      assert.equal(voiceBar(), null)
      assert.equal(
        (find("form textarea") as HTMLTextAreaElement).value,
        "turn the heating down",
        "Cancel keeps the landed words",
      )
      assert.equal(fake.seen.filter((line) => /\/live\/start$/.test(line)).length, 2)
      assert.equal(fake.seen.filter((line) => /\/live\/finish$/.test(line)).length, 1)
      assert.equal(fake.seen.filter((line) => /^POST .*\/dictations$/.test(line)).length, 1)
      assert.equal((fake.bodies.dictationHistory as { provider?: string }).provider, "openai")
      assert.equal(
        (fake.bodies.dictationHistory as { model?: string }).model,
        "gpt-live-transcribe",
      )
      assert.ok(
        !fake.seen.some((line) => /\/piece\?/.test(line)),
        "successful stream does not send its backup",
      )
      // A genuine session failure can switch to the upload UI and finish the retained recording.
      failLive = true
      await click(find('[aria-label="Talk"]'))
      await settle()
      assert.ok(find('[data-slot="voice-bar"]'), "actual live failure falls back to upload")
      await click(inBar("Stop"))
      await settle()
      assert.equal(fake.seen.filter((line) => /\/piece\?/.test(line)).length, 1)
      assert.equal(fake.seen.filter((line) => /^POST .*\/dictations$/.test(line)).length, 2)
    })
  } finally {
    audio.restore()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("words in the box keep the mic beside Send, and Stop lands them at the caret", async () => {
  await db.profiles.put(profile)
  host()
  mic()
  await mount(screen, async () => {
    await settle()
    await type("Before after")
    assert.ok(find('[aria-label="Talk"]'), "the mic stays on screen with words in the box")
    assert.ok(find('[aria-label="Send"]'), "Send is beside it")
    const field = find("form textarea") as HTMLTextAreaElement
    field.focus({ preventScroll: true })
    field.setSelectionRange(7, 7)
    await click(find('[aria-label="Talk"]'))
    await settle()
    const kept = find("form textarea") as HTMLTextAreaElement | null
    assert.ok(kept, "the words field stays in the box while the take runs")
    assert.equal(kept.value, "Before after", "the old words stay visible")
    assert.ok(voiceBar(), "the voice bar sits under the field")
    const bar = voiceBar() as HTMLElement
    assert.ok(bar.className.includes("min-h-[50px]"), "the bar takes only the controls row")
    const row = [...(bar.firstElementChild?.children ?? [])]
    assert.equal(row.length, 3, "Cancel, the waveform/status, and stop/send share one row")
    assert.equal(row[1]?.getAttribute("aria-live"), "polite", "the waveform sits between them")
    assert.ok(bar.textContent?.includes("0:0"), "the elapsed clock sits beside the waveform")
    await click(inBar("Stop"))
    await settle()
    assert.equal(voiceBar(), null, "the box comes back")
    const landed = find("form textarea") as HTMLTextAreaElement
    assert.equal(landed.value, "Before turn the heating down after", "the words land at the caret")
    assert.equal(document.activeElement, landed, "and the field takes focus again")
    assert.equal(
      landed.selectionStart,
      "Before turn the heating down ".length,
      "with the caret after the dictated words",
    )
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a live take draws the old words muted in Dune and lands the new words at the caret", async () => {
  await db.profiles.put(profile)
  host({ liveDictation: true })
  mic()
  const audio = liveAudio()
  try {
    await mount(screen, async () => {
      await settle()
      await type("Before after")
      const field = find("form textarea") as HTMLTextAreaElement
      field.focus({ preventScroll: true })
      field.setSelectionRange(7, 7)
      await click(find('[aria-label="Talk"]'))
      await settle()
      assert.ok(find('[data-slot="local-dictation"]'), "the live take uses Dune")
      assert.equal(find("form textarea"), null, "Dune stands in the box while the live take runs")
      assert.equal(
        find('[aria-label="Transcript"]')?.textContent,
        "Before after",
        "the old words show before any new words arrive",
      )
      assert.deepEqual(
        [...document.querySelectorAll("[data-old-words]")].map((one) => one.textContent),
        ["Before", "after"],
        "the words that were there are muted in Dune",
      )
      await audio.speak()
      await until(
        () => find('[aria-label="Transcript"]')?.textContent?.includes("turn the heating") ?? false,
        "streamed words land in the Dune transcript",
      )
      const transcript = find('[aria-label="Transcript"]')?.textContent ?? ""
      assert.ok(transcript.includes("Before turn the heating after"), transcript)
      assert.deepEqual(
        [...document.querySelectorAll("[data-old-words]")].map((one) => one.textContent),
        ["Before", "after"],
        "only the old words are muted",
      )
      await click(inBar("Stop"))
      await until(
        () =>
          (find("form textarea") as HTMLTextAreaElement | null)?.value ===
          "Before turn the heating down after",
        "the final words land at the caret",
      )
      assert.equal(find("[data-old-words]"), null, "the words return to normal once the take lands")
    })
  } finally {
    audio.restore()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("cancelling a take on existing words puts them back where they stood", async () => {
  await db.profiles.put(profile)
  host({ liveDictation: true })
  mic()
  const audio = liveAudio()
  try {
    await mount(screen, async () => {
      await settle()
      await type("Before after")
      const field = find("form textarea") as HTMLTextAreaElement
      field.focus({ preventScroll: true })
      field.setSelectionRange(7, 7)
      await click(find('[aria-label="Talk"]'))
      await settle()
      await audio.speak()
      await until(
        () => find('[aria-label="Transcript"]')?.textContent?.includes("turn the heating") ?? false,
        "the take streamed into Dune",
      )
      await click(inBar("Cancel"))
      await settle()
      assert.equal(voiceBar(), null)
      const kept = find("form textarea") as HTMLTextAreaElement
      assert.equal(kept.value, "Before after", "the old words are back as they were")
      assert.equal(kept.selectionStart, 7, "and the caret is back where the take started")
      assert.equal(find("[data-old-words]"), null)
    })
  } finally {
    audio.restore()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a local take shows old words in Dune and lands the phone’s words at the caret", async () => {
  await db.profiles.put(profile)
  host()
  mic()
  const audio = liveAudio()
  const globalShell = globalThis as { __TAURI_INTERNALS__?: unknown }
  const realShell = globalShell.__TAURI_INTERNALS__
  let asks = 0
  globalShell.__TAURI_INTERNALS__ = {
    invoke: async (command: string) => {
      if (command === "dictation_state")
        return {
          recommended: "nano",
          selected: "nano",
          models: [
            { id: "nano", phase: "ready" },
            { id: "smart", phase: "missing" },
          ],
          cleanup: "normal",
        }
      if (command === "hold_settings")
        return { enabled: false, key: ["AltRight"], look: "dune", localTranscription: true }
      if (command === "dictation_transcribe")
        return { text: asks++ === 0 ? "turn the heating" : "" }
      if (command === "dictation_set_smart_switch") return undefined
      throw new Error(command)
    },
  }
  try {
    await mount(screen, async () => {
      await settle()
      await type("Before after")
      const field = find("form textarea") as HTMLTextAreaElement
      field.focus({ preventScroll: true })
      field.setSelectionRange(7, 7)
      await click(find('[aria-label="Talk"]'))
      await settle()
      assert.ok(find('[data-slot="local-dictation"]'), "the local take uses Dune")
      assert.equal(find("form textarea"), null, "Dune stands in the box while the take runs")
      assert.deepEqual(
        [...document.querySelectorAll("[data-old-words]")].map((one) => one.textContent),
        ["Before", "after"],
        "the words already in the box are muted in Dune",
      )
      for (let i = 0; i < 5; i++) await audio.push(0.1)
      await audio.push(0)
      await until(
        () => find('[aria-label="Transcript"]')?.textContent === "Before turn the heating after",
        "the phone’s words stream between the old words in Dune",
      )
      assert.deepEqual(
        [...document.querySelectorAll("[data-old-words]")].map((one) => one.textContent),
        ["Before", "after"],
      )
      await click(inBar("Stop"))
      await until(
        () =>
          (find("form textarea") as HTMLTextAreaElement | null)?.value ===
          "Before turn the heating after",
        "the final words land at the caret",
      )
      assert.equal(find("[data-old-words]"), null)
    })
  } finally {
    audio.restore()
    globalShell.__TAURI_INTERNALS__ = realShell
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("Send on the voice bar sends the words straight to the bot", async () => {
  await db.profiles.put(profile)
  const fake = host()
  mic()
  await mount(screen, async () => {
    await settle()
    await click(find('[aria-label="Talk"]'))
    await settle()
    await click(inBar("Send"))
    await settle()
    assert.ok(
      fake.seen.some((line) => line === "POST /v1/runs"),
      "the words went as a message",
    )
    assert.equal((find("form textarea") as HTMLTextAreaElement).value, "")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("the host tidies a live take and the corner reads Tidying", async () => {
  await db.profiles.put(profile)
  const fake = host({ liveDictation: true, holdFinish: true })
  mic()
  const audio = liveAudio()
  try {
    await mount(screen, async () => {
      await settle()
      await click(find('[aria-label="Talk"]'))
      await settle()
      await audio.feed()
      assert.ok(voiceBar()?.textContent?.includes("heating"), "the streamed words are on screen")
      await click(inBar("Send"))
      await until(
        () => fake.seen.some((line) => /\/live\/finish$/.test(line)),
        "the host tidies the take",
      )
      const box = find('[data-slot="local-dictation"]')
      const stage = box?.querySelector('[data-status="stage"]')
      assert.equal(stage?.getAttribute("data-on"), "1")
      assert.equal(stage?.textContent?.trim(), "Tidying", "the wait names the tidy")
      assert.match(box?.textContent ?? "", /heating/, "the streamed words stay")
      await act(async () => fake.releaseFinish())
      await settle()
      await until(
        () => fake.seen.some((line) => line === "POST /v1/runs"),
        "the words went as a message",
      )
      assert.equal((find("form textarea") as HTMLTextAreaElement).value, "")
    })
  } finally {
    audio.restore()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("Cancel drops the take on the host and asks it for no words", async () => {
  await db.profiles.put(profile)
  const fake = host()
  mic()
  await mount(screen, async () => {
    await settle()
    await click(find('[aria-label="Talk"]'))
    await settle()
    await click(inBar("Cancel"))
    await settle()
    assert.equal(voiceBar(), null)
    assert.equal(fake.bodies.confirm, undefined, "nothing was written down")
    assert.ok(
      fake.seen.some((line) => /^DELETE .*\/dictation\//.test(line)),
      "the take is dropped",
    )
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

/** Holds the mic down, moves the clock past the hold, and lets go `x` px to the side. */
async function holdMic(x: number, tick: (ms: number) => void) {
  const talk = find('[aria-label="Talk"]')
  assert.ok(talk, "the mic is on screen")
  await act(async () => {
    talk.dispatchEvent(
      new window.PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "touch",
        clientX: 1,
        clientY: 1,
      }),
    )
  })
  await settle()
  tick(1000)
  await act(async () => {
    window.dispatchEvent(
      new window.PointerEvent("pointerup", { pointerType: "touch", clientX: 1 + x, clientY: 1 }),
    )
  })
  await settle()
}

for (const [name, x] of [
  ["holding the mic talks until you let go", 0],
  ["sliding away from a held mic drops the take", 200],
] as const) {
  test(name, async () => {
    await db.profiles.put(profile)
    const fake = host()
    mic()
    const realNow = Date.now
    let clock = realNow()
    Date.now = () => clock
    try {
      await mount(screen, async () => {
        await settle()
        await holdMic(x, (ms) => (clock += ms))
        assert.equal(voiceBar(), null, "letting go ends the take")
        if (x === 0) {
          assert.deepEqual(fake.bodies.confirm, { pieces: 1 }, "letting go writes it down")
          assert.equal(
            (find("form textarea") as HTMLTextAreaElement).value,
            "turn the heating down",
          )
        } else {
          assert.equal(fake.bodies.confirm, undefined, "nothing was written down")
          assert.equal((find("form textarea") as HTMLTextAreaElement).value, "")
        }
      })
    } finally {
      Date.now = realNow
    }
    await db.conversations.clear()
    await db.profiles.clear()
  })
}

test("leaving Chat for another page drops the take, so the mic isn't left on", async () => {
  await db.profiles.put(profile)
  const fake = host()
  mic()
  const place = (name: string) =>
    [...document.querySelectorAll('nav[aria-label="Places"] button')].find(
      (b) => b.getAttribute("aria-label") === name || b.textContent?.includes(name),
    ) ?? null
  await mount(screen, async () => {
    await settle()
    await click(find('[aria-label="Talk"]'))
    await settle()
    assert.ok(voiceBar(), "the voice bar is open")
    await click(place("Canvas"))
    await settle()
    assert.ok(
      fake.seen.some((line) => /^DELETE .*\/dictation\//.test(line)),
      "the take is dropped when leaving Chat",
    )
    await click(place("Chat"))
    await settle()
    assert.equal(voiceBar(), null, "Chat comes back with the box, not the voice bar")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

/** A chat on the host of `count` rows, oldest first, already the bot's chat on this device. */
async function pagedChat(fake: ReturnType<typeof host>, count = 50) {
  // This device has never opened it: the copy an earlier test left would answer for its older rows.
  // A chat's last write lands over a few ticks after its test ends; wait for it, or it lands after
  // the clear and stands a later test in for rows its host never wrote.
  let held = ""
  for (let tick = 0; tick < 40; tick += 1) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    const now = `${await db.sessionRows.count()}:${await db.sessionStates.count()}`
    if (now === held) break
    held = now
  }
  await db.sessionRows.clear()
  await db.sessionStates.clear()
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    title: "Backups",
    hermesSessionId: "s1",
    main: true,
    createdAt: 1,
    updatedAt: 2,
    changedAt: 2,
  })
  fake.setRows(
    Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      role: i % 2 ? "assistant" : "user",
      content: `Line ${i}`,
      timestamp: i + 1,
      ...(i % 2 ? { finish_reason: "stop" } : {}),
    })),
  )
}

const longChat = (fake: ReturnType<typeof host>) => pagedChat(fake)

/** Waits until `ok` holds, giving the page's own async reads time to land. */
async function until(ok: () => boolean, words = "the condition held", attempts = 100) {
  for (let i = 0; i < attempts && !ok(); i += 1) await settle()
  assert.ok(ok(), words)
}

/** Makes the page as tall as `height` for each scroller, since this DOM has no layout. */
function tall(height: number) {
  const was = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight")
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get: () => height,
  })
  const client = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight")
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get: () => 600,
  })
  return () => {
    for (const [key, desc] of [
      ["scrollHeight", was],
      ["clientHeight", client],
    ] as const)
      if (desc) Object.defineProperty(HTMLElement.prototype, key, desc)
      else delete (HTMLElement.prototype as Record<string, unknown>)[key]
  }
}

test("a chat keeps reading older pages until it reaches the top", async () => {
  const fake = host()
  await pagedChat(fake, 120)
  const back = tall(4000)
  try {
    await mount(screen, async () => {
      await settle()
      await settle()
      assert.match(log(), /Line 119/, "the newest page is drawn first")
      await until(() => /Line 0/.test(log()))
      assert.ok(
        fake.seen.some((line) => line.includes("/messages?") && line.includes("offset=50")),
        "the next older page was read",
      )
      assert.ok(
        fake.seen.some((line) => line.includes("/messages?") && line.includes("offset=100")),
        "the last older page was read",
      )
      assert.ok(
        !fake.seen.some((line) => line.includes("/messages?") && line.includes("offset=150")),
        "the short page ends the walk",
      )
    })
  } finally {
    back()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a small loader sits above the rows while older pages are still loading", async () => {
  const fake = host({ holdOffset: 50 })
  await pagedChat(fake, 120)
  const back = tall(4000)
  try {
    await mount(screen, async () => {
      await settle()
      await until(() => Boolean(find("[data-loading-older]")))
      assert.match(log(), /Line 119/)
      const loader = find("[data-loading-older]")
      const box = find('[role="log"]') as HTMLElement
      const children = [...box.children]
      const rowsAt = children.findIndex((one) => /Line 119/.test(one.textContent ?? ""))
      const loaderAt = children.indexOf(loader!)
      assert.ok(loaderAt >= 0 && loaderAt < rowsAt, "the loader stands above the rows")
      assert.ok(
        loader?.classList.contains("absolute"),
        "the loader sits over the log rather than in its flow",
      )
      await act(async () => fake.release())
      await until(() => /Line 0/.test(log()))
      await until(() => find("[data-loading-older]") === null)
      assert.equal(find("[data-loading-older]"), null, "the loader goes once the chat is whole")
    })
  } finally {
    back()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a first page that doesn't fill the screen reads the next one in on its own", async () => {
  const fake = host()
  await longChat(fake)
  const back = tall(300)
  try {
    await mount(screen, async () => {
      await settle()
      await settle()
      assert.ok(
        fake.seen.some((line) => line.includes("/messages?") && line.includes("offset=50")),
        "the next page is read",
      )
    })
  } finally {
    back()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

/** A thread the host opens with one row, and a live answer the test moves as the host would. */
test("a run started elsewhere joins the open chat and shows it working", async () => {
  const T = Date.now()
  const chat: Conversation = {
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Nightly build",
    projectId: "proj",
    createdAt: T - 60_000,
    updatedAt: T - 1_000,
    changedAt: T - 1_000,
  }
  let live: Record<string, unknown> = { sessions: {}, run_ids: {} }
  let rows: unknown[] = [{ id: 1, role: "user", content: "Run the build", timestamp: 1 }]
  let push: ((line: string) => void) | undefined
  let end: (() => void) | undefined
  let streams = 0
  const seen: string[] = []
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    seen.push(`${method} ${url.replace(HOST, "")}`)
    if (url.endsWith("/info")) return json({ features: ["projects", "sessions", "todos"] })
    if (url.endsWith("/runs/live")) return json(live)
    if (url.includes("/projects")) return json({ projects: [] })
    if (url.includes("/messages?")) return json({ data: rows })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (url.endsWith("/todos")) return json({ todos: [] })
    if (url.includes("/queue")) return json({ items: [] })
    if (url.includes("/prs")) return json({ prs: {} })
    if (url.endsWith("/v1/runs/r1/events")) {
      streams += 1
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            const bytes = new TextEncoder()
            push = (line) => controller.enqueue(bytes.encode(`data: ${line}\n\n`))
            end = () => controller.close()
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    }
    if (url.endsWith("/v1/runs/r1")) return json({ status: "running" })
    return json({}, 404)
  }) as typeof fetch
  const poll = async (next: Record<string, unknown>) => {
    live = next
    await act(async () => refreshRuns(profile))
    await settle()
    await settle()
  }
  const waitFor = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i += 1) {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    assert.ok(ok(), "the condition held")
  }
  await db.conversations.clear()
  await db.profiles.clear()
  await db.profiles.put(profile)
  await db.conversations.put(chat)
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/c1"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        await settle()
        assert.match(log(), /Run the build/)
        assert.equal(find('[role="status"]'), null, "nothing works yet")

        // The host counts a sub-agent at work with no run in flight: the sidebar reads working.
        await poll({ sessions: {}, run_ids: {}, subagents: { s1: 1 } })
        assert.ok(find('[role="status"]'), "the working sign shows while a sub-agent works")

        // A background job keeps the session working too, with no run in flight.
        await poll({
          sessions: {},
          run_ids: {},
          jobs: { s1: [{ id: "b1", description: "Run the dev server" }] },
        })
        assert.ok(find('[role="status"]'), "the working sign shows while a background job runs")

        // A run starts elsewhere: the poll names it, and the open chat follows it.
        await poll({ sessions: { s1: "running" }, run_ids: { s1: "r1" } })
        await waitFor(() => streams === 1)
        await act(async () =>
          push?.(JSON.stringify({ event: "message.delta", seq: 0, delta: "Checking" })),
        )
        await settle()
        assert.match(log(), /Checking/)
        assert.ok(find('[role="status"]'), "the working sign stays while it runs")
        rows = [
          { id: 1, role: "user", content: "Run the build", timestamp: 1 },
          {
            id: 2,
            role: "assistant",
            content: "The build passed.",
            finish_reason: "stop",
            timestamp: 2,
          },
        ]
        await act(async () => push?.(JSON.stringify({ event: "run.completed", seq: 1 })))
        await act(async () => end?.())
        await settle()
        assert.match(log(), /The build passed\./)
        assert.equal(
          find('[role="status"]'),
          null,
          "the sign goes at the run's end, though the poll still names it",
        )

        await poll({ sessions: {}, run_ids: {} })
        assert.equal(find('[role="status"]'), null, "the sign stays gone once nothing works")
      },
    )
    assert.ok(
      seen.some((line) => line.endsWith("/v1/runs/r1/events")),
      "the run was followed",
    )
  } finally {
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

/**
 * A run the host keeps no stream for still works. Hermes drops a live run's event stream minutes
 * after nobody watches it and keeps its status, so `/runs/live` names the run while its events
 * route answers 404 `run_not_found`. The chat must read that as "this run cannot be streamed",
 * not as the run's end: the sidebar, which reads the same answer, goes on saying Working.
 */
test("a run the host cannot stream keeps the chat working, as the sidebar says", async () => {
  const T = Date.now()
  const chat: Conversation = {
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Merge GitHub stacks",
    projectId: "proj",
    createdAt: T - 3_600_000,
    updatedAt: T - 1_000,
    changedAt: T - 1_000,
  }
  const rows = [
    { id: 1, role: "user", content: "Merge the stacks", timestamp: 1 },
    {
      id: 2,
      role: "assistant",
      content: "",
      tool_calls: [
        { id: "call-1", type: "function", function: { name: "terminal", arguments: "{}" } },
      ],
      timestamp: 2,
    },
    { id: 3, role: "tool", content: "ok", tool_name: "terminal", timestamp: 3 },
  ]
  let live: Record<string, unknown> = { sessions: { s1: "running" }, run_ids: { s1: "r1" } }
  let streams = 0
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/info")) return json({ features: ["projects", "sessions", "todos"] })
    if (url.endsWith("/runs/live")) return json(live)
    if (url.includes("/projects")) return json({ projects: [] })
    if (url.includes("/messages?")) return json({ data: rows })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (url.endsWith("/todos")) return json({ todos: [] })
    if (url.includes("/queue")) return json({ items: [] })
    if (url.includes("/prs")) return json({ prs: {} })
    if (url.endsWith("/v1/runs/r1/events")) {
      streams += 1
      return json({ error: { message: "Run not found: r1", code: "run_not_found" } }, 404)
    }
    if (url.endsWith("/v1/runs/r1")) return json({ status: "running" })
    return json({}, 404)
  }) as typeof fetch
  const poll = async (next: Record<string, unknown>) => {
    live = next
    await act(async () => refreshRuns(profile))
    await settle()
    await settle()
  }
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      width: 1400,
      height: 900,
      top: 0,
      left: 0,
      right: 1400,
      bottom: 900,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect
  await db.conversations.clear()
  await db.profiles.clear()
  await db.profiles.put(profile)
  await db.conversations.put(chat)
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/c1"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        await settle()
        await poll(live)
        const section = (name: string) =>
          find(`aside[aria-label="Sidebar"] section[aria-label="${name}"]`)?.textContent ?? ""
        assert.match(
          section("Working"),
          /Merge GitHub stacks/,
          "the sidebar says the session works",
        )
        assert.equal(streams, 1, "the chat asked for the run's stream")
        assert.ok(find('main [role="status"]'), "the chat says it works, as the sidebar does")
        // The host's answer moves (a helper appears, then goes) while the stream stays gone.
        await poll({ sessions: { s1: "running" }, run_ids: { s1: "r1" }, subagents: { s1: 1 } })
        await poll({ sessions: { s1: "running" }, run_ids: { s1: "r1" } })
        assert.ok(find('main [role="status"]'), "the chat still says it works")
        assert.equal(streams, 1, "the dead stream is asked for once, not on every poll")
      },
    )
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("new content follows the reader at the bottom, and leaves them alone scrolled up", async () => {
  const fake = host()
  await longChat(fake)
  const back = tall(4000)
  try {
    await mount(screen, async () => {
      await settle()
      await settle()
      const main = find("main") as HTMLElement
      let top = main.scrollTop
      Object.defineProperty(main, "scrollTop", {
        configurable: true,
        get: () => top,
        set: (to: number) => {
          top = to
        },
      })
      const logBox = find('[role="log"]')
      const watchers = (
        globalThis as unknown as {
          __resizeObservers: { watching: Element[]; report: () => void }[]
        }
      ).__resizeObservers
      const watcher = watchers.find((one) => one.watching.includes(logBox!))
      assert.ok(watcher, "the log is watched for its own growth")
      const scrollerWatch = watchers.find((one) => one.watching.includes(main))
      assert.ok(scrollerWatch, "the scroller is watched for its own box")
      const scrollTo = async (next: number) => {
        top = next
        await act(async () => {
          main.dispatchEvent(new Event("scroll"))
        })
        await settle()
      }
      const grow = async () => {
        await act(async () => watcher!.report())
        await settle()
      }

      await scrollTo(3400)
      await grow()
      assert.equal(top, 3400, "at the bottom, new content scrolls to the scroller's end")

      // The scroller's own box changed after the follow ran (a footer or padding moved its end):
      // its observer follows the true end again.
      top = 3300
      await act(async () => scrollerWatch!.report())
      await settle()
      assert.equal(top, 3400, "a change to the scroller's box follows its end again")

      await scrollTo(3360)
      await grow()
      assert.equal(top, 3360, "scrolled up, new content leaves the reader where they are")

      await scrollTo(3400)
      await grow()
      assert.equal(top, 3400, "back at the bottom, it follows again")

      await scrollTo(2000)
      await type("Show me the end")
      await submit()
      await settle()
      assert.equal(top, 3400, "sending a message follows the message you sent")
    })
  } finally {
    back()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a queued scroll event after content grows during a run keeps following the end", async () => {
  const fake = host()
  await longChat(fake)
  try {
    await mount(screen, async () => {
      await settle()
      await settle()
      const main = find("main") as HTMLElement
      let height = 4000
      let top = 3400
      Object.defineProperty(main, "scrollHeight", {
        configurable: true,
        get: () => height,
      })
      Object.defineProperty(main, "clientHeight", {
        configurable: true,
        get: () => 600,
      })
      Object.defineProperty(main, "scrollTop", {
        configurable: true,
        get: () => top,
        set: (to: number) => {
          top = to
        },
      })
      // Start at the bottom, then grow the log as the new message commits so follow() writes a new
      // scrollTop (3500).
      await act(async () => {
        main.dispatchEvent(new Event("scroll"))
      })
      await settle()
      await type("Stream something long")
      height = 4100
      await submit()
      assert.equal(top, 3500, "sending advances scrollTop to the new end")
      // More content arrives before the browser delivers the scroll event queued by that follow(),
      // so the event fires while scrollTop is still at the lastTop follow() wrote.
      height = 4200
      await act(async () => {
        main.dispatchEvent(new Event("scroll"))
      })
      await settle()
      assert.equal(top, 3600, "the queued scroll event at the old scrollTop follows the new end")
      assert.equal(
        find('[aria-label="Scroll to end"]'),
        null,
        "Scroll to end stays hidden while following the run",
      )

      // Streaming another delta updates the log synchronously on commit.
      height = 4500
      await fake.event({ event: "message.delta", seq: 0, delta: "More streamed words." })
      assert.equal(top, 3900, "new streaming items at the bottom auto-scroll immediately")
      assert.equal(find('[aria-label="Scroll to end"]'), null)

      // Scrolling up during the run stops auto-scroll and shows Scroll to end.
      top = 3200
      await act(async () => {
        main.dispatchEvent(new Event("scroll"))
      })
      await settle()
      assert.ok(find('[aria-label="Scroll to end"]'), "scrolling up shows Scroll to end")
      height = 4800
      await fake.event({ event: "message.delta", seq: 1, delta: " Even more words." })
      assert.equal(top, 3200, "further streaming leaves a scrolled-up reader in place")

      // Clicking Scroll to end jumps to the bottom and resumes auto-scrolling.
      await click(find('[aria-label="Scroll to end"]') as HTMLElement)
      await settle()
      assert.equal(top, 4200, "clicking Scroll to end jumps to the current bottom")
      assert.equal(find('[aria-label="Scroll to end"]'), null)
      height = 5100
      await fake.event({ event: "message.delta", seq: 2, delta: " Final words." })
      assert.equal(top, 4500, "auto-scroll resumes after returning to the bottom")
    })
  } finally {
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a chat scrolled away offers Scroll to end, and a tap returns to the end", async () => {
  const fake = host()
  await pagedChat(fake)
  const back = tall(4000)
  try {
    await mount(screen, async () => {
      await settle()
      await settle()
      const main = find("main") as HTMLElement
      let top = main.scrollTop
      Object.defineProperty(main, "scrollTop", {
        configurable: true,
        get: () => top,
        set: (to: number) => {
          top = to
        },
      })
      assert.equal(
        find('[aria-label="Scroll to end"]'),
        null,
        "at the end, no control covers the chat",
      )
      top = 2000
      await act(async () => {
        main.dispatchEvent(new Event("scroll"))
      })
      await settle()
      const jump = find('[aria-label="Scroll to end"]') as HTMLElement | null
      assert.ok(jump, "scrolled away, the control shows")
      assert.equal(jump!.style.width, "24px", "the control is small, half its former 48 px")
      assert.ok(
        jump.parentElement?.classList.contains("bottom-0"),
        "and sits half the gap above the box",
      )
      assert.ok(jump!.classList.contains("bg-background"), "its fill is opaque, not see-through")
      await click(jump)
      await settle()
      assert.equal(top, 3400, "a tap returns the log to its end")
      assert.equal(find('[aria-label="Scroll to end"]'), null, "and the control hides at the end")
    })
  } finally {
    back()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a short scroll keeps Scroll to end hidden until a quarter of the chat is below", async () => {
  const fake = host()
  await pagedChat(fake)
  const back = tall(4000)
  try {
    await mount(screen, async () => {
      await settle()
      await settle()
      const main = find("main") as HTMLElement
      const logBox = find('[role="log"]') as HTMLElement
      const watchers = (
        globalThis as unknown as {
          __resizeObservers: { watching: Element[]; report: () => void }[]
        }
      ).__resizeObservers
      const logWatch = watchers.find((one) => one.watching.includes(logBox))
      assert.ok(logWatch, "the log is watched for its own growth")
      let height = 4000
      let top = main.scrollTop
      Object.defineProperty(main, "scrollHeight", {
        configurable: true,
        get: () => height,
      })
      Object.defineProperty(main, "clientHeight", {
        configurable: true,
        get: () => 600,
      })
      Object.defineProperty(main, "scrollTop", {
        configurable: true,
        get: () => top,
        set: (to: number) => {
          top = to
        },
      })
      const scrollTo = async (next: number) => {
        top = next
        await act(async () => {
          main.dispatchEvent(new Event("scroll"))
        })
        await settle()
      }
      await scrollTo(3350)
      assert.equal(
        find('[aria-label="Scroll to end"]'),
        null,
        "50 px below the end, under an eighth of the chat, keeps the control hidden",
      )
      await scrollTo(3300)
      assert.equal(find('[aria-label="Scroll to end"]'), null, "100 px stays hidden")
      await scrollTo(3251)
      assert.equal(find('[aria-label="Scroll to end"]'), null, "149 px stays hidden")
      await scrollTo(3249)
      assert.ok(
        find('[aria-label="Scroll to end"]'),
        "151 px, past a quarter of the 600 px viewport, shows the control",
      )
      await scrollTo(3400)
      assert.equal(find('[aria-label="Scroll to end"]'), null, "the end hides the control")
      await scrollTo(3300)
      assert.equal(find('[aria-label="Scroll to end"]'), null, "100 px stays hidden again")
      height = 4200
      await act(async () => logWatch!.report())
      await settle()
      assert.ok(
        find('[aria-label="Scroll to end"]'),
        "content that grows past the threshold shows the control",
      )
    })
  } finally {
    back()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a page read in above keeps the reader's row while the composer grows", async () => {
  const fake = host({ holdOffset: 50 })
  await pagedChat(fake, 120)
  try {
    await mount(screen, async () => {
      await settle()
      await settle()
      assert.match(log(), /Line 119/, "the newest page is drawn first")
      await until(() => /Line 70/.test(log()), "and is drawn whole")
      await until(() =>
        fake.seen.some((line) => line.includes("/messages?") && line.includes("offset=50")),
      )
      const main = find("main") as HTMLElement
      const logBox = find('[role="log"]') as HTMLElement
      // The layout this DOM lacks: the log's box, and a scroller whose height carries the floating
      // composer's padding, so a taller composer makes `scrollHeight` grow.
      let top = 0
      Object.defineProperty(main, "scrollTop", {
        configurable: true,
        get: () => top,
        set: (to: number) => {
          top = to
        },
      })
      const logHeight = () => (log().includes("Line 69") ? 1900 : 1000)
      const padding = () => Number.parseFloat(main.style.paddingBottom) || 0
      Object.defineProperty(main, "scrollHeight", {
        configurable: true,
        get: () => logHeight() + padding(),
      })
      Object.defineProperty(main, "clientHeight", { configurable: true, get: () => 600 })
      main.getBoundingClientRect = () => ({ top: 0, bottom: 600 }) as DOMRect
      logBox.getBoundingClientRect = () =>
        ({ top: logHeight() - top, bottom: logHeight() - top }) as DOMRect
      const place = async () => {
        top += 200
        await act(async () => {
          main.dispatchEvent(new Event("scroll"))
        })
        await settle()
      }
      await place()
      assert.equal(top, 200, "the reader sits inside the thread, away from its end")
      // The composer grows (the foot it is measured by gets taller) as the older page lands.
      const foot = find(".m-foot") as HTMLElement
      Object.defineProperty(foot, "offsetHeight", { configurable: true, get: () => 300 })
      const watching = (
        globalThis as unknown as {
          __resizeObservers: { watching: Element[]; report: () => void }[]
        }
      ).__resizeObservers.find((one) => one.watching.includes(foot))
      assert.ok(watching, "the foot is watched for its own height")
      await act(async () => {
        watching!.report()
        fake.release()
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      await settle()
      await until(() => /Line 69/.test(log()), "the older page is drawn above")
      assert.equal(
        top,
        1100,
        "the row read kept its line: the composer's growth is not the thread's",
      )
    })
  } finally {
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a run the poll names while already waiting docks its prompt", async () => {
  const T = Date.now()
  const chat: Conversation = {
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Nightly build",
    projectId: "proj",
    createdAt: T - 60_000,
    updatedAt: T - 1_000,
    changedAt: T - 1_000,
  }
  let live: Record<string, unknown> = { sessions: {}, run_ids: {} }
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/info")) return json({ features: ["projects", "sessions", "todos"] })
    if (url.endsWith("/runs/live")) return json(live)
    if (url.includes("/projects")) return json({ projects: [] })
    if (url.includes("/messages?"))
      return json({ data: [{ id: 1, role: "user", content: "Run the build", timestamp: 1 }] })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (url.endsWith("/todos")) return json({ todos: [] })
    if (url.includes("/queue")) return json({ items: [] })
    if (url.includes("/prs")) return json({ prs: {} })
    if (url.endsWith("/v1/runs/r1/events"))
      return new Response(new ReadableStream({ start() {} }), {
        headers: { "Content-Type": "text/event-stream" },
      })
    if (url.endsWith("/v1/runs/r1"))
      return json({
        status: "waiting_for_approval",
        approval: {
          event: "approval.request",
          prompt_id: "a1",
          execution_generation: 1,
          command: "rm -rf dist",
          choices: ["once", "deny"],
        },
      })
    return json({}, 404)
  }) as typeof fetch
  await db.conversations.clear()
  await db.profiles.clear()
  await db.profiles.put(profile)
  await db.conversations.put(chat)
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/c1"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        await settle()
        live = {
          sessions: { s1: "waiting_for_approval" },
          run_ids: { s1: "r1" },
          waiting: { s1: { kind: "approval", command: "rm -rf dist" } },
        }
        await act(async () => refreshRuns(profile))
        await settle()
        await settle()
        assert.ok(find('[aria-label="Hermes wants to run a command"]'), "the approval card docks")
        assert.equal(find("form textarea"), null, "the composer steps aside")
      },
    )
  } finally {
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a blank new thread draws only a Back button that returns to Main chat", async () => {
  await db.profiles.put(profile)
  host()
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/threads/new"]}>
      <>
        <Where />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </>
    </MemoryRouter>,
    async () => {
      await settle()
      await settle()
      const back = find('button[aria-label="Back to Main chat"]')
      if (!back) throw new Error("a blank new thread draws a Back button to its opener")
      assert.equal(find("[data-thread-head]"), null, "the blank thread still draws no title header")
      assert.equal(find('button[aria-label^="Menu"]'), null, "no phone menu header")
      assert.equal(
        document.querySelectorAll('button[aria-label^="Back to"]').length,
        1,
        "the Back button stands alone",
      )
      await click(back)
      await settle()
      await settle()
      assert.match(
        find('[data-slot="where"]')?.textContent ?? "",
        /^\/bot\/p1\/chat\|/,
        "Back leaves the blank thread for Main chat",
      )
    },
  )
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a blank new thread greets from its body with no header, and the first send creates the header", async () => {
  await db.profiles.put(profile)
  const fake = host()
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/threads/new"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      assert.equal(find("[data-thread-head]"), null, "the blank thread draws no header")
      assert.equal(find('button[aria-label^="Menu"]'), null, "and no phone menu header")
      assert.ok(find("[data-start-coin]"), "the body holds the bot's coin")
      assert.ok(
        DAY_PARTS.some((part) => dayPartGreetings(part).includes(find("h1")?.textContent ?? "")),
        "with its greeting from the day's variations",
      )
      assert.match(
        document.body.textContent ?? "",
        /Ask me to look into something/,
        "and its line, nothing under it",
      )
      await type("Is the backup done?")
      await submit()
      assert.ok(fake.seen.includes("POST /v1/runs"), "the message went out as a run")
      assert.ok(find("[data-thread-head]"), "the first send creates the thread's header")
      assert.equal(find("[data-start-coin]"), null, "and the start's coin gives way to it")
    },
  )
  await db.conversations.clear()
  await db.profiles.clear()
})

test("the first send of a blank new thread flies its start coin into the header it creates", async () => {
  await db.profiles.put(profile)
  const fake = host()
  const doc = document as Document & { startViewTransition?: unknown }
  const was = doc.startViewTransition
  const ends: (() => void)[] = []
  const seen: { morph?: string; heads: number; coins: number }[] = []
  doc.startViewTransition = (update: () => void | Promise<void>) => {
    seen.push({
      morph: document.documentElement.dataset.morph,
      heads: document.querySelectorAll("[data-thread-head]").length,
      coins: document.querySelectorAll("[data-start-coin]").length,
    })
    void update()
    return { finished: new Promise<void>((resolve) => ends.push(resolve)) }
  }
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/new"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await type("Is the backup done?")
        await submit()
        assert.equal(seen.length, 1, "the first send runs in a view transition")
        assert.equal(seen[0].morph, "coin", "the coin morph flag is on before the snapshot")
        assert.equal(seen[0].heads, 0, "the old page holds no thread header")
        assert.equal(seen[0].coins, 1, "and the start's own coin, named for the morph")
        assert.ok(fake.seen.includes("POST /v1/runs"), "the message went out as a run")
        assert.ok(
          find("[data-thread-head] [data-thread-coin]"),
          "the header is created with its coin",
        )
        assert.equal(find("[data-start-coin]"), null, "the start's coin gives way to the log")
        await act(async () => {
          ends.shift()?.()
          await new Promise((resolve) => setTimeout(resolve, 0))
        })
        assert.equal(document.documentElement.dataset.morph, undefined, "and clears when it ends")
      },
    )
  } finally {
    if (was === undefined) delete doc.startViewTransition
    else doc.startViewTransition = was
    delete document.documentElement.dataset.morph
  }
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a new thread opened with a send on its way draws its header at once, even with no words", async () => {
  await db.profiles.put(profile)
  const fake = host()
  await mount(
    <MemoryRouter
      initialEntries={[{ pathname: "/bot/p1/threads/new", state: { send: "", files: [] } }]}
    >
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      assert.ok(find("[data-thread-head]"), "the header stands from the first render")
      assert.ok(find("[data-thread-head] [data-thread-coin]"), "with the coin the start gives it")
      assert.equal(
        fake.seen.includes("POST /v1/runs"),
        false,
        "and nothing was sent with no words or files",
      )
      assert.equal((await chatsMade()).length, 0, "nor was a session written")
    },
  )
  await db.conversations.clear()
  await db.profiles.clear()
})

/**
 * A message sent here counts the session working at once: the sidebar row moves from Idle to
 * Working before the host's live-runs answer names the run, and returns to Idle when the run ends.
 */
test("sending a message moves its sidebar row to Working at once", async () => {
  await saveSettings({ todayUnfolded: true })
  const T = Date.now()
  const chat: Conversation = {
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Nightly build",
    createdAt: T - 60_000,
    updatedAt: T - 1_000,
    changedAt: T - 1_000,
  }
  const fake = host()
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      width: 1400,
      height: 900,
      top: 0,
      left: 0,
      right: 1400,
      bottom: 900,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect
  await db.conversations.clear()
  await db.profiles.clear()
  await db.profiles.put(profile)
  await db.conversations.put(chat)
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/c1"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        await settle()
        const section = (name: string) =>
          find(`aside[aria-label="Sidebar"] section[aria-label="${name}"]`)?.textContent ?? ""
        assert.match(
          section("Idle and done"),
          /Nightly build/,
          "the seeded thread starts under Idle",
        )
        assert.doesNotMatch(section("Working"), /Nightly build/)

        await type("Run the build")
        await submit()
        assert.ok(fake.seen.includes("POST /v1/runs"), "the message went out as a run")
        assert.match(
          section("Working"),
          /Nightly build/,
          "the row moves to Working at once, before a live-runs poll names the run",
        )
        assert.doesNotMatch(section("Idle and done"), /Nightly build/)

        await fake.event({ event: "run.completed", seq: 0 })
        await fake.end()
        assert.match(
          section("Idle and done"),
          /Nightly build/,
          "the row goes back to Idle when the run ends",
        )
        assert.doesNotMatch(section("Working"), /Nightly build/)
      },
    )
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

/**
 * A thread that starts from its first send keeps its Working mark in the lists after the reader
 * goes back, before the host's live-runs answer names the run, and leaves Working once the host's
 * next answer covers the session.
 */
test("a started thread keeps its Working mark after the reader goes back", async () => {
  await saveSettings({ todayUnfolded: true })
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c-main",
    profileId: "p1",
    hermesSessionId: "s-main",
    title: "Main",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  })
  const fake = host({ holdRun: true })
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      width: 1400,
      height: 900,
      top: 0,
      left: 0,
      right: 1400,
      bottom: 900,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect
  try {
    await mount(
      <MemoryRouter
        initialEntries={[{ pathname: "/bot/p1/threads/new", state: { send: "Run the build" } }]}
      >
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        const section = (name: string) =>
          find(`aside[aria-label="Sidebar"] section[aria-label="${name}"]`)?.textContent ?? ""
        const back = find('button[aria-label^="Back to"]')
        assert.ok(back, "the new thread draws its Back button")
        await click(back)
        await settle()
        await act(async () => fake.releaseRun())
        await settle()
        await until(
          () =>
            section("Working").includes("New chat") ||
            section("Idle and done").includes("New chat"),
        )
        assert.match(
          section("Working"),
          /New chat/,
          `the started thread is Working in the list at once — idle: ${section("Idle and done")}`,
        )
        assert.doesNotMatch(section("Idle and done"), /New chat/)
        // Opening the started thread while its run is still going keeps its Working mark.
        await click(find('aside[aria-label="Sidebar"] section[aria-label="Working"] button'))
        await settle()
        await settle()
        assert.match(
          section("Working"),
          /New chat/,
          "opening the started thread keeps its Working mark in the list",
        )
        assert.doesNotMatch(section("Idle and done"), /New chat/)
        await until(() => find("[data-thread-head]") !== null)
        await act(async () => refreshRuns(profile))
        await settle()
        await until(() => section("Idle and done").includes("New chat"))
        assert.match(
          section("Idle and done"),
          /New chat/,
          "the host's answer takes the row back to Idle",
        )
        assert.doesNotMatch(section("Working"), /New chat/)
      },
    )
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("an approval event's host context draws on the docked card", async () => {
  await db.profiles.put(profile)
  const fake = host()
  await mount(screen, async () => {
    await settle()
    await type("Clean the build")
    await submit()
    await fake.event({
      event: "approval.request",
      seq: 0,
      prompt_id: "a1",
      execution_generation: 2,
      command: "rm -rf dist",
      description: "Delete the build output",
      choices: ["once", "deny"],
      why: "Asked because approvals are set to Manual.",
      runs_on: "device",
      boundary: {
        host: "device",
        availability: "verified",
        mounts: { scope: "device" },
        network: { policy: "unrestricted" },
      },
      effect: { action: "delete", recipients: ["dist"], reversible: false },
    })
    const text = document.body.textContent ?? ""
    assert.match(text, /rm -rf dist/, "the command is always shown")
    assert.match(text, /Deletes in dist · can’t be undone/)
    assert.ok(button("Why this?"))
    assert.ok(
      !text.includes("Asked because approvals are set to Manual."),
      "why waits behind one tap",
    )
    await click(button("Why this?"))
    const sheet = find('[role="dialog"]')
    if (!sheet) throw new Error("the sheet opens on Why this?")
    const sheetText = sheet.textContent ?? ""
    assert.match(sheetText, /Asked because approvals are set to Manual\./)
    assert.match(sheetText, /Runs onYour computer/)
    assert.match(sheetText, /FilesYour computer’s files/)
    assert.match(sheetText, /NetworkUnrestricted/)
    assert.equal(button("Always allow"), null, "the host offered no Always for this command")
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

/**
 * The dock's box: the widest the composer is allowed to be. Both of the hub's frames give it the
 * same cap, so a tablet held upright, which draws the phone frame, keeps its box in the app's
 * column instead of the screen's width. jsdom resolves no width, so this pins the rule that moves
 * the box; the measured boxes come from the built app.
 */
function dockColumn(): Element {
  const foot = find(".m-foot") as HTMLElement | null
  assert.ok(foot, "the hub draws its dock")
  const box = foot.querySelector('[data-slot="composer-box"]')
  assert.ok(box, "a composer stands in the dock")
  let node: Element | null = box
  while (node && node !== foot) {
    if (node.classList.contains("max-w-[704px]")) return node
    node = node.parentElement
  }
  return assert.fail(
    "the dock's box carries no column cap, so the composer runs the screen's width",
  )
}

test("a place's box keeps the app's column on a tablet's 768 px", async () => {
  await db.profiles.put(profile)
  host()
  await mount(screen, async () => {
    await settle()
    const column = dockColumn()
    assert.ok(column.classList.contains("mx-auto"), "the dock's box is centred in the pane")
    assert.ok(column.classList.contains("w-full"), "and fills it up to its own cap")
  })
  // A list place draws the same box as a chat does, so no place answers a different width.
  host()
  await mount(atRoute("/bot/p1/threads"), async () => {
    await settle()
    await until(
      () => Boolean(document.querySelector('[data-slot="composer-box"]')),
      "the Threads list draws its box",
    )
    dockColumn()
  })
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a bot's Chat with no Main says it couldn't open while the bot is offline, and opens when the host answers", async () => {
  await db.profiles.put(profile)
  const fake = host()
  fake.setRows([
    { id: 1, role: "user", content: "Hi", timestamp: 1 },
    { id: 2, role: "assistant", content: "Hello there", timestamp: 2, finish_reason: "stop" },
  ])
  const answer = globalThis.fetch
  let down = true
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (down) throw new TypeError("Failed to fetch")
    if (String(input).endsWith("/api/plugins/gots/chats")) {
      return new Response(
        JSON.stringify({
          chats: {
            "main-hermes-s-main": {
              at: 1,
              value: {
                title: "Bot Chat",
                hermesSessionId: "s-main",
                createdAt: 1,
                updatedAt: 2,
                changedAt: 1,
                main: true,
              },
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )
    }
    return answer(input, init)
  }) as typeof fetch
  const text = () => document.body.textContent ?? ""
  const card = () => text().includes("Chat couldn’t be opened because the bot is offline.")
  try {
    await mount(screen, async () => {
      await until(() => card(), "the Chat says it couldn't open because the bot is offline")
      assert.equal(find("form textarea"), null, "no field: there is nothing to send into")
      assert.equal(text().includes("isn’t on your device yet"), false, "no endless skeleton")
      // A press asks again, and the screen stays up while the host still cannot answer.
      const again = [...document.querySelectorAll("button")].find(
        (one) => one.textContent === "Try again",
      )
      assert.ok(again, "Try again is offered")
      await click(again)
      await until(() => card() && text().includes("Try again"), "the same screen stands")

      // The host answers: its list mints the Main and the Chat opens it on its own.
      down = false
      await act(async () => noteAnswer({ baseUrl: `${HOST}/v1` }))
      await until(() => text().includes("Hello there"), "the Main opens")
      assert.equal(card(), false, "the card goes once the chat is open")
      assert.ok(find("form textarea"), "the box is back")
      const main = (await db.conversations.where("profileId").equals("p1").toArray()).find(
        (one) => one.main,
      )
      assert.equal(main?.hermesSessionId, "s-main", "the Chat opened the host's Main")
    })
  } finally {
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a sent message lifts from the box once", async () => {
  await db.profiles.put(profile)
  const fake = host()
  const watch = watchLifts()
  try {
    await mount(screen, async () => {
      await settle()
      await type("Is the backup done?")
      await submit()
      assert.deepEqual(watch.lifts, [{ words: "Is the backup done?", ms: LIFT_MS }])
      await type("And the videos")
      await submit()
      assert.equal(watch.lifts.length, 2, "a message queued behind the reply lifts too")
      assert.equal(watch.lifts[1].words, "And the videos")
      await fake.event({ event: "message.delta", seq: 0, delta: "Yes, at 3:12." })
      fake.setRows([
        { id: 1, role: "user", content: "Is the backup done?", timestamp: 1 },
        { id: 2, role: "assistant", content: "Yes, at 3:12.", finish_reason: "stop", timestamp: 2 },
      ])
      await fake.event({ event: "run.completed", seq: 1 })
      await fake.end()
      assert.equal(watch.lifts.length, 2, "the host's copy takes its place without moving")
    })
  } finally {
    watch.restore()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a sent message only fades in under reduced motion", async () => {
  await db.profiles.put(profile)
  host()
  const watch = watchLifts()
  const env = globalThis as { __reducedMotion?: boolean }
  env.__reducedMotion = true
  try {
    await mount(screen, async () => {
      await settle()
      await type("Is the backup done?")
      await submit()
      assert.deepEqual(watch.lifts, [{ words: "Is the backup done?", ms: REDUCED_FADE_MS }])
    })
  } finally {
    delete env.__reducedMotion
    watch.restore()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("history and other devices' messages stay still", async () => {
  await db.profiles.put(profile)
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Bot Chat",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  } as Conversation)
  host({
    rows: [
      { id: 1, role: "user", content: "Sent from the laptop", timestamp: 1 },
      { id: 2, role: "assistant", content: "Done.", finish_reason: "stop", timestamp: 2 },
    ],
  })
  const watch = watchLifts()
  try {
    await mount(screen, async () => {
      await until(() => log().includes("Sent from the laptop"), "the history is drawn")
      assert.deepEqual(watch.lifts, [])
      await type("Sent from here")
      await submit()
      assert.deepEqual(watch.lifts, [{ words: "Sent from here", ms: LIFT_MS }])
    })
  } finally {
    watch.restore()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("the first message travels with the coin", async () => {
  await db.profiles.put(profile)
  host()
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  const names = /([^{}]*)\{\s*view-transition-name:\s*sent-words;/.exec(css)?.[1]
  const selector = names?.replace(/\/\*[\s\S]*?\*\//g, "").trim()
  const named = () =>
    selector
      ? [...document.querySelectorAll<HTMLElement>(selector)].map((one) => one.dataset.slot)
      : []
  const doc = document as Document & { startViewTransition?: unknown }
  const snapshots: (string | undefined)[][] = []
  doc.startViewTransition = (update: () => void | Promise<void>) => {
    snapshots.push(named())
    void update()
    snapshots.push(named())
    return { finished: new Response(JSON.stringify({ error: "not found" }), { status: 404 }) }
  }
  const watch = watchLifts()
  try {
    await mount(atRoute("/bot/p1/threads/new"), async () => {
      await settle()
      await type("Is the backup done?")
      await submit()
      assert.deepEqual(
        snapshots,
        [["composer-box"], ["my-bubble"]],
        "the box is the message's start and its bubble the end, one of each",
      )
      assert.match(log(), /Is the backup done\?/)
      assert.deepEqual(
        watch.lifts,
        [],
        "the page change carries it, so the row doesn't lift as well",
      )
    })
  } finally {
    watch.restore()
    delete doc.startViewTransition
    delete document.documentElement.dataset.morph
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

/** The site's community routes over the fake host, and a signed-in account. */
function community(join: () => Response | Promise<Response>) {
  const real = globalThis.fetch
  const asked: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (!url.includes("/.netlify/functions/community")) return real(input, init)
    const route = new URL(url, "http://localhost").searchParams.get("route") ?? ""
    asked.push(route)
    if (route === "join") return join()
    if (route === "me") return Response.json({ joined: false })
    return Response.json({ error: "No board" }, { status: 503 })
  }) as typeof fetch
  return asked
}

const signedIn = () =>
  act(async () =>
    setAccount({
      status: "signed-in",
      accountId: "acc-1",
      user: { id: "u1", provider: "github" } as never,
    }),
  )

const inviteCard = () => find('section[aria-label="Community leaderboard"]')
const DAY = 86_400_000

/** Sends a message and lets its reply finish. */
async function talkOnce(fake: ReturnType<typeof host>) {
  await type("Is the backup done?")
  await submit()
  assert.equal(inviteCard(), null, "never while the bot works")
  fake.setRows([
    { id: 1, role: "user", content: "Is the backup done?", timestamp: 1 },
    { id: 2, role: "assistant", content: "Yes.", finish_reason: "stop", timestamp: 2 },
  ])
  await fake.event({ event: "run.completed", seq: 1 })
  await fake.end()
}

async function invited(body: (fake: ReturnType<typeof host>) => Promise<void>, days = 2) {
  await db.profiles.put(profile)
  localStorage.clear()
  const fake = host()
  for (let i = days; i > 0; i -= 1) countDay(Date.now() - i * DAY)
  try {
    await mount(screen, () => body(fake))
  } finally {
    await act(async () => setAccount({ status: "loading" }))
    localStorage.clear()
    await db.conversations.clear()
    await db.profiles.clear()
  }
}

test("the third day shows the invitation once", async () => {
  await invited(async (fake) => {
    const asked = community(() =>
      Response.json({
        joined: true,
        login: "ada",
        via: "github",
        totals: { today: 0, week: 0, month: 0 },
      }),
    )
    await signedIn()
    await settle()
    assert.equal(inviteCard(), null, "two days are not three")
    assert.deepEqual(asked, [], "and nothing is asked of the site before then")
    await talkOnce(fake)
    await until(() => inviteCard() !== null, "the card stands once the reply has finished")
    const press = async (words: string) =>
      click([...document.querySelectorAll("button")].find((b) => b.textContent === words) ?? null)
    await press("Take a look")
    await until(() => find('[role="dialog"]') !== null, "the climb opens")
    await press("Take your place")
    assert.ok(!asked.includes("join"), "looking joins nothing")
    await press("Join")
    await until(() => /You’re in/.test(document.body.textContent ?? ""), "the reader is in")
    await press("Done")
    await leave()
    assert.equal(inviteCard(), null, "the card never comes back")
    assert.equal(invitationDue(), false)
  })
})

test("a refused join says why and can be tried again", async () => {
  await invited(async (fake) => {
    let tries = 0
    community(() => {
      tries += 1
      return tries === 1
        ? Response.json({ error: "GitHub didn't answer. Try again in a minute." }, { status: 502 })
        : Response.json({
            joined: true,
            login: "ada",
            totals: { today: 0, week: 0, month: 0 },
          })
    })
    await signedIn()
    await talkOnce(fake)
    await until(() => inviteCard() !== null, "the card stands")
    const press = async (words: string) =>
      click([...document.querySelectorAll("button")].find((b) => b.textContent === words) ?? null)
    await press("Take a look")
    await until(() => find('[role="dialog"]') !== null, "the climb opens")
    await press("Take your place")
    await press("Join")
    await until(
      () =>
        find('[role="dialog"] [role="alert"]')?.textContent?.includes("GitHub didn't answer") ===
        true,
      "the site's own words stand under Join",
    )
    assert.equal(invitationDue(), true, "a refusal decides nothing")
    await press("Join")
    await until(() => /You’re in/.test(document.body.textContent ?? ""), "the second try lands")
  })
})

test("signing out closes the climb, and a join still on its way never reopens it", async () => {
  await invited(async (fake) => {
    let answer: (response: Response) => void = () => undefined
    community(() => new Promise<Response>((resolve) => (answer = resolve)))
    await signedIn()
    await talkOnce(fake)
    await until(() => inviteCard() !== null, "the card stands")
    const press = async (words: string) =>
      click([...document.querySelectorAll("button")].find((b) => b.textContent === words) ?? null)
    await press("Take a look")
    await until(() => find('[role="dialog"]') !== null, "the climb opens")
    await press("Take your place")
    await press("Join")
    forgetCommunity()
    await act(async () => setAccount({ status: "signed-out", providers: ["github"] }))
    await leave()
    assert.equal(find('[role="dialog"]'), null, "signed out, nothing is shown")
    answer(Response.json({ joined: true, login: "ada", totals: { today: 0, week: 0, month: 0 } }))
    await settle()
    await leave()
    assert.equal(find('[role="dialog"]'), null)
    assert.equal(inviteCard(), null)
  })
})

test("the invitation is not for someone signed out, and Not now ends it", async () => {
  await invited(async (fake) => {
    const asked = community(() => Response.json({}))
    await talkOnce(fake)
    assert.equal(invitationDue(), true)
    assert.equal(inviteCard(), null, "signed out, no one is asked")
    assert.deepEqual(asked, [])
    await signedIn()
    await until(() => inviteCard() !== null, "signed in, the card stands")
    await click(
      [...document.querySelectorAll("button")].find((b) => b.textContent === "Not now") ?? null,
    )
    assert.equal(inviteCard(), null)
    countDay(Date.now() + DAY)
    assert.equal(invitationDue(), false, "more days never bring it back")
  })
})
