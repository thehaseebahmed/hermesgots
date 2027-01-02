import { openPlaceWriter } from "./place-writer-kit"
/**
 * Lineup with real bots: the layout and where it sends you, every bot's work on one page, the send
 * button that is a bot, and a host that is away taking nothing else down with it.
 */
import assert from "node:assert/strict"
import test, { afterEach, beforeEach } from "node:test"
import { act, useEffect } from "react"
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router"
import { toast } from "sonner"

import { together, type Gathered, type Part } from "@/components/lineup-gather"
import type { Bot } from "@/components/bots"
import { readCodeStart } from "@/lib/code-start-choice"
import { db, type Conversation, type Profile } from "@/lib/db"
import { mainChat } from "@/lib/chats"
import { fanOrder, setLayout } from "@/lib/layout-choice"
import { BotHubScreen, OpenLastBot } from "@/screens/bot-hub"
import { LineupScreen } from "@/screens/lineup-hub"
import { click, find, mount, settle, until } from "./component-kit"

const T = Date.now()
const profile = (id: string, name: string, host: string, at: number): Profile => ({
  id,
  name,
  baseUrl: `https://${host}.invalid/p/${id}/v1`,
  apiKey: "k",
  model: "",
  botId: id,
  hermesProfile: id,
  createdAt: at,
  updatedAt: at,
})
const ADA = profile("ada", "Ada", "home", 1)
const BEN = profile("ben", "Ben", "laptop", 2)
const chat = (id: string, bot: string, title: string, more: object = {}) =>
  ({
    id,
    profileId: bot,
    title,
    hermesSessionId: `s-${id}`,
    createdAt: T - 9e5,
    updatedAt: T - 6e4,
    ...more,
  }) as Conversation

/** What each bot's plugin answers; a host in `away` answers nothing. */
let away: string[] = []
let asked: string[] = []
/** A test's own answers, before the usual ones. */
let answer: (bot: string, path: string, method: string) => Promise<Response> | Response | undefined
let features: string[] = []
const FEATURES = ["research", "research_compare", "cron_runs", "shelf", "shelf_ask", "canvas"]
const mission = (id: string, title: string, stage: string) => ({
  id,
  type: "learn",
  input: title,
  title,
  goal: title,
  format: "guide",
  audience: "Me",
  depth: "overview",
  outline: ["One"],
  source_kinds: ["web"],
  stage,
  created_at: T - 6e4,
  updated_at: T - 6e4,
  formats: ["guide"],
})
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
const job = (id: string, name: string, next: number) => ({
  id,
  name,
  prompt: name,
  schedule: { kind: "cron", expr: "0 8 * * *", display: "0 8 * * *" },
  enabled: true,
  state: "scheduled",
  next_run_at: new Date(next).toISOString(),
  deliver: "local",
})
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const method = init?.method ?? (input instanceof Request ? input.method : "GET")
  const bot = /\/p\/([^/]+)/.exec(url.pathname)?.[1] ?? ""
  asked.push(`${method} ${bot} ${url.pathname.split("/").at(-1)}`)
  if (away.some((host) => url.hostname.startsWith(host))) throw new TypeError("Failed to fetch")
  const own = answer(bot, url.pathname, method)
  if (own) return own
  if (url.pathname.endsWith("/health")) return json({ status: "ok" })
  if (url.pathname.endsWith("/info"))
    return json({
      version: "0.163.0",
      features: [...FEATURES, ...features],
      research: { ready: true, reason: "" },
    })
  if (url.pathname.endsWith("/runs/live")) return json({ sessions: {} })
  if (url.pathname.endsWith("/api/jobs"))
    return json({
      jobs:
        bot === "ada"
          ? [job("j1", "Morning brief", T + 9e6)]
          : [job("j2", "Flight prices", T + 6e5)],
    })
  if (url.pathname.endsWith("/cron/runs")) return json({ runs: {} })
  if (url.pathname.endsWith("/research"))
    return method === "POST"
      ? json({ mission: mission("made", "Asked here", "brief") })
      : json({
          missions: [
            bot === "ada"
              ? mission("r1", "How passkeys work", "reading")
              : mission("r2", "Porto in March", "brief"),
          ],
        })
  return json({ error: { message: "none" } }, 404)
}) as typeof fetch

let back = () => {}
function Address() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    back = () => void navigate(-1)
  }, [navigate])
  return <output data-address={pathname} />
}
const app = (at: string) => (
  <MemoryRouter initialEntries={[at]}>
    <Address />
    <Routes>
      <Route path="/" element={<OpenLastBot />} />
      <Route path="/all/*" element={<LineupScreen />} />
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
    </Routes>
  </MemoryRouter>
)
const address = () => find("[data-address]")?.getAttribute("data-address")
const at = (path: string) => until(() => address() === path, `the address is ${path}`)
const page = () => document.body.textContent ?? ""
const says = (words: string) => until(() => page().includes(words), `the page says ${words}`)
const button = (name: string | RegExp) =>
  [...document.querySelectorAll<HTMLElement>("button")].find((b) => {
    const label = b.getAttribute("aria-label") ?? b.textContent ?? ""
    return typeof name === "string" ? label === name : name.test(label)
  }) ?? null
const type = async (value: string) => {
  const field = document.querySelector("textarea")
  assert.ok(field, "there is a box")
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, value)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
}
/** Lets go of the fan on a bot's face, as its keyboard does. */
const pick = async (name: string) => {
  await until(() => Boolean(seat(name)), `${name} is in the fan`)
  await click(seat(name))
}
const seat = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("[role=menuitem], [role=menuitemradio]")].find((b) =>
    (b.getAttribute("aria-label") ?? "").startsWith(name),
  ) ?? null

/** A microphone that hears a word, and says whether it is listening. */
function fakeMic() {
  const media = Object.getOwnPropertyDescriptor(navigator, "mediaDevices")
  const world = globalThis as { MediaRecorder?: unknown }
  const real = world.MediaRecorder
  let last: FakeRecorder | undefined
  class FakeRecorder {
    static isTypeSupported = () => true
    state = "inactive"
    mimeType = "audio/webm"
    constructor() {
      // oxlint-disable-next-line typescript/no-this-alias
      last = this
    }
    start() {
      this.state = "recording"
    }
    pause() {
      this.state = "paused"
    }
    resume() {
      this.state = "recording"
    }
    addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
      this.heard.push({ type, listener: listener as (event: unknown) => void })
    }
    private heard: { type: string; listener: (event: unknown) => void }[] = []
    stop() {
      this.state = "inactive"
      const data = new Blob(["voice"], { type: "audio/webm" })
      for (const type of ["dataavailable", "stop"])
        for (const one of this.heard) if (one.type === type) one.listener({ data })
    }
  }
  const track = { stop() {}, addEventListener() {} }
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }),
    },
  })
  world.MediaRecorder = FakeRecorder
  return {
    state: () => last?.state,
    restore() {
      if (media) Object.defineProperty(navigator, "mediaDevices", media)
      else delete (navigator as { mediaDevices?: unknown }).mediaDevices
      world.MediaRecorder = real
    },
  }
}

beforeEach(async () => {
  away = []
  asked = []
  features = []
  answer = () => undefined
  await db.profiles.bulkPut([ADA, BEN])
  await db.conversations.bulkPut([
    chat("m1", "ada", "New chat", { main: true }),
    chat("t1", "ada", "Clean the disk"),
    chat("t2", "ben", "Weekend in Porto"),
  ])
  setLayout("lineup")
})
afterEach(async () => {
  setLayout("spotlight")
  await db.profiles.clear()
  await db.conversations.clear()
  await db.meetingRecordings.clear()
  await db.meetingChunks.clear()
})

test("a device that never chose opens on Lineup", async () => {
  localStorage.removeItem("gots-next:layout")
  await mount(app("/"), async () => {
    await at("/all/chat")
  })
})

test("the app's name heads the menu and leads back to the bots", async () => {
  await mount(app("/all/threads"), async () => {
    await says("Clean the disk")
    await click(button(/^Open the menu/))
    await until(() => Boolean(button("Gots, go to Bots")), "the menu is headed by the name")
    await click(button("Gots, go to Bots"))
    await at("/all/chat")
  })
})

test("the Gots name in the sidebar carries no Netlify credit", async () => {
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  // A desktop, where the sidebar is docked beside the page.
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0 }) as DOMRect
  try {
    await mount(app("/all/chat"), async () => {
      await says("Ben")
      const side = find('aside[aria-label="Sidebar"]')
      assert.ok(side, "a desktop draws the sidebar")
      const logo = side.querySelector('button[aria-label="Gots, go to Bots"]')
      assert.ok(logo, "the sidebar is headed by the Gots name")
      assert.equal(side.querySelector('a[href*="netlify.com"]'), null, "no Netlify credit")
    })
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
  }
})

test("Lineup opens on the bots, and Spotlight on the last bot", async () => {
  await mount(app("/"), async () => {
    await at("/all/chat")
    await says("Ben")
    const add = button("New bot")
    assert.ok(add, "New bot is a button")
    assert.equal(add.textContent, "", "a plus, with no words")
    assert.ok(add.parentElement?.querySelector("h1"), "beside the page's title, not in the list")
    await act(async () => setLayout("spotlight"))
    await settle()
    await until(() => Boolean(address()?.startsWith("/bot/")), "one bot's screen shows")
  })
})

test("with one bot there is nothing to line up", async () => {
  await db.profiles.delete("ben")
  await mount(app("/all/threads"), async () => {
    await at("/bot/ada/threads")
  })
})

test("a bot's Chat is its Main, and a bot with none asks the host for one", async () => {
  // Ada's Main has said nothing yet while her thread has words; her Chat still stands on the Main.
  // Ben has no Main record, so no other chat stands in and his Chat asks the host, which mints one.
  await db.conversations.update("t1", { lastLine: "Clean the disk" })
  const rows = () =>
    [...document.querySelectorAll<HTMLElement>("button[aria-label^='Chat, ']")].map((one) =>
      one.getAttribute("aria-label"),
    )
  await mount(app("/all/chat"), async () => {
    await says("No messages yet")
    await until(() => rows().some((one) => one?.startsWith("Chat, Ben.")), "Ben's row is there")
    assert.ok(rows().includes("Chat, Ada. Clean the disk."), rows().join(" | "))
    assert.equal((await mainChat("ada"))?.id, "m1", "a silent Main stays the bot's Chat")
    assert.equal(await mainChat("ben"), undefined, "no Main yet means no other chat stands in")
    assert.ok(rows().includes("Chat, Ben. No messages yet."), rows().join(" | "))
    await click(button(/^Chat, Ben\./))
    await at("/bot/ben/chat")
    assert.ok(asked.some((one) => one === "POST ben chats"), "the list was asked, which mints a Main")
  })
})

test("every bot's threads are one list, and Back from one returns to it", async () => {
  await mount(app("/all/threads"), async () => {
    await says("Clean the disk")
    await says("Weekend in Porto")
    await click(button(/Weekend in Porto/))
    await at("/bot/ben/threads/t2")
    await act(async () => back())
    await at("/all/threads")
  })
})

test("a place tapped in Lineup's sidebar goes on top of the page it was tapped on", async () => {
  await mount(app("/all/threads"), async () => {
    await says("Clean the disk")
    const tap = (place: string) =>
      click(find(`nav[aria-label="Places"] button[aria-label="${place}"]`))
    await tap("Canvas")
    await at("/all/canvas")
    await tap("Research")
    await at("/all/research")
    await act(async () => back())
    await at("/all/canvas")
    await act(async () => back())
    await at("/all/threads")
  })
})

test("a bot's chat opens under its big coin, which leads to its profile", async () => {
  await mount(app("/all/chat"), async () => {
    await says("Ben")
    await click(button(/Ben/))
    await at("/bot/ben/chat")
    await until(() => Boolean(button("Back to Bots")), "Back names the list")
    const coin = button(/^Ben, .*Tap for its profile\.$/)
    assert.ok(coin, "the coin offers the profile and no switch of bots")
    assert.equal(coin.getAttribute("aria-haspopup"), null, "it opens no Roster")
    await click(button("Back to Bots"))
    await at("/all/chat")
    await says("Ben")
    await click(button(/Ben/))
    await at("/bot/ben/chat")
    await click(button(/^Ben, .*Tap for its profile\.$/))
    await at("/bot/ben/profile")
  })
})

test("a bot's own list pages send you to Lineup's", async () => {
  await mount(app("/bot/ada/threads"), async () => {
    await at("/all/threads")
  })
})

test("Lineup's start screens fly the coin into the thread header", async () => {
  const doc = document as Document & { startViewTransition?: unknown }
  const was = doc.startViewTransition
  const root = document.documentElement
  const ends: (() => void)[] = []
  const seen: { morph?: string; heads: number; startCoins: number; threadCoins: number }[] = []
  const site = {
    id: "site",
    name: "Site",
    status: "ready",
    folders: [{ path: "/w/app", git: true, repo: "o/app", branch: "main" }],
  }
  await db.profiles.clear()
  await db.profiles.bulkPut([
    profile("coin-ada", "Ada", "coin-ada", 1),
    profile("coin-ben", "Ben", "coin-ben", 2),
  ])
  await db.conversations.clear()
  await db.conversations.bulkPut([
    chat("c1", "coin-ada", "Clean the disk"),
    chat("c2", "coin-ben", "Weekend in Porto"),
  ])
  features = ["projects", "sessions"]
  answer = (bot, path) =>
    bot === "coin-ben" && path.endsWith("/projects") ? json({ projects: [site] }) : undefined
  const send = async (words: string) => {
    if (button("Send to…")) {
      await click(button("Send to…"))
      await pick("Ben")
    }
    await until(() => Boolean(button(/^Send to Ben/)), "the send goes to Ben")
    await until(() => Boolean(find("[data-start-coin]")), "the start draws the bot's coin")
    await type(words)
    seen.length = 0
    doc.startViewTransition = (update: () => void | Promise<void>) => {
      seen.push({
        morph: root.dataset.morph,
        heads: document.querySelectorAll("[data-thread-head]").length,
        startCoins: document.querySelectorAll("[data-start-coin]").length,
        threadCoins: document.querySelectorAll("[data-thread-coin]").length,
      })
      void update()
      return { finished: new Promise<void>((resolve) => ends.push(resolve)) }
    }
    await click(button(/^Send to/))
  }
  try {
    for (const [start, words] of [
      ["/all/threads", "Is the backup done?"],
      ["/all/code", "Build a feature"],
    ] as const) {
      await mount(app(start), async () => {
        await openPlaceWriter()
        await send(words)
        await until(
          () => Boolean(find("[data-thread-head] [data-thread-coin]")),
          "the header is created with its coin",
        )
        assert.equal(seen.length, 1, "the send runs one view transition")
        assert.equal(seen[0].morph, "coin", "the coin morph flag is on before the snapshot")
        assert.deepEqual(
          { heads: seen[0].heads, startCoins: seen[0].startCoins, threadCoins: seen[0].threadCoins },
          { heads: 0, startCoins: 1, threadCoins: 0 },
          "the old snapshot holds the start coin and no thread header",
        )
        assert.equal(find("[data-start-coin]"), null, "the start's coin gives way to the log")
        await act(async () => {
          while (ends.length) ends.shift()?.()
          await new Promise((resolve) => setTimeout(resolve, 0))
        })
        assert.equal(root.dataset.morph, undefined, "the flag clears when the transition ends")
      })
    }
  } finally {
    while (ends.length) ends.shift()?.()
    await new Promise((resolve) => setTimeout(resolve, 0))
    if (was === undefined) delete doc.startViewTransition
    else doc.startViewTransition = was
    delete root.dataset.morph
    delete root.dataset.morphDir
    delete root.dataset.page
    root.style.removeProperty("--page-dir")
  }
})

test("words go to the bot let go on, whose start then has them", async () => {
  await mount(app("/all/research"), async () => {
    await says("How passkeys work")
    await openPlaceWriter()
    await until(() => Boolean(button("Send to…")), "the button asks who")
    await type("Is the water hard here?")
    await click(button("Send to…"))
    await pick("Ben")
    await until(() => asked.includes("POST ben research"), "Ben's host was asked")
    assert.ok(!asked.includes("POST ada research"), "and no one else's")
  })
})

test("Lineup picks the cloud provider before dictation and keeps the recording host for History", async () => {
  // Earlier Lineup tests may have already picked Ben. These distinct bot IDs make this test start
  // with no picked bot, so it actually exercises the first-talk fan on every run.
  await db.profiles.clear()
  await db.profiles.bulkPut([
    profile("voice-ada", "Ada", "home", 1),
    profile("voice-ben", "Ben", "laptop", 2),
  ])
  let index = 0
  let allowLive!: () => void
  const liveStart = new Promise<void>((resolve) => {
    allowLive = resolve
  })
  answer = (bot, path, method) => {
    if (path.endsWith("/info"))
      return json({
        features: FEATURES,
        dictation: {
          ready: true,
          provider: { name: bot === "voice-ben" ? "openai" : "groq" },
          ...(bot === "voice-ben" ? { live: { provider: "openai", rate: 16000 } } : {}),
        },
      })
    if (path.endsWith("/live/start"))
      return liveStart.then(() => json({ provider: "openai" }))
    if (path.endsWith("/live/frame")) return json({ index: index++, text: "cloud words" })
    if (path.endsWith("/live/finish"))
      return json({
        text: "cloud words finished",
        heard: "cloud words finished",
        provider: "openai",
        model: "gpt-live-transcribe",
        level: "none",
        cleaned: false,
        ms: 250,
      })
    if (method === "POST" && path.endsWith("/dictations")) return json({})
    return undefined
  }
  const mic = fakeMic()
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
  try {
    await mount(app("/all/threads"), async () => {
      await openPlaceWriter()
      await until(() => Boolean(button("Talk")), "the Lineup box has a mic")
      await click(button("Talk"))
      await pick("Ben")
      await until(() => asked.includes("POST voice-ben start"), "Ben’s live start is pending")
      assert.ok(find('[data-slot="local-dictation"]'), "Ben’s Dune before live acknowledgement")
      await act(async () => allowLive())
      await act(async () => {
        capture?.({ inputBuffer: { getChannelData: () => new Float32Array(4000).fill(0.1) } })
      })
      await says("cloud words")
      await click(button("Stop"))
      await until(
        () => document.querySelector("textarea")?.value === "cloud words finished",
        "final words in Lineup's draft",
      )
      await until(() => asked.includes("POST voice-ben dictations"), "the recording host's History")
      assert.ok(asked.includes("POST voice-ben start"))
      assert.ok(asked.includes("POST voice-ben finish"))
      assert.ok(!asked.includes("POST voice-ada start"))
      assert.ok(!asked.includes("POST voice-ada dictations"))
      assert.ok(!asked.some((one) => one.endsWith(" piece")))
    })
  } finally {
    globalThis.AudioContext = realAudio
    window.HTMLCanvasElement.prototype.getContext = realGetContext
    mic.restore()
  }
})

test("a host that is away holds up no one else's missions", async () => {
  away = ["laptop"]
  await mount(app("/all/research"), async () => {
    await says("How passkeys work")
    await says("laptop.invalid is offline")
  })
})

test("with every host away a place never says it is empty", async () => {
  away = ["laptop", "home"]
  await mount(app("/all/shelf"), async () => {
    await says("All bots are offline")
    assert.ok(!page().includes("Nothing"), page())
  })
})

test("with every host away and nothing kept, Threads and Code don't call themselves empty", async () => {
  away = ["laptop", "home"]
  await db.conversations.clear()
  for (const place of ["threads", "code"])
    await mount(app(`/all/${place}`), async () => {
      await says("All bots are offline")
      assert.ok(!/No threads yet|Nothing is being built|No sessions/.test(page()), page())
    })
})

test("a shelf both of a host's bots have read shows each thing once", async () => {
  await db.profiles.put(profile("cy", "Cy", "home", 3))
  const saved = {
    id: "a1",
    bot: "ada",
    kind: "read",
    title: "Local-first software",
    source: "inkandswitch.com",
    tags: [],
    points: [],
    state: "ready",
    unread: true,
    created_at: T - 3 * 864e5,
    updated_at: T - 3 * 864e5,
  }
  answer = (bot, path) =>
    path.endsWith("/shelf") ? json({ items: bot === "ben" ? [] : [saved] }) : undefined
  setLayout("spotlight")
  for (const bot of ["ada", "cy"])
    await mount(app(`/bot/${bot}/shelf`), () => says("Local-first software"))
  setLayout("lineup")
  await mount(app("/all/shelf"), async () => {
    await says("1 saved")
  })
})

test("a project names the bots it has, whichever bot's host listed it", async () => {
  // What a host offers is remembered, so a host with more to offer needs a name of its own.
  await db.profiles.bulkPut([
    profile("ada", "Ada", "shared", 1),
    profile("cy", "Cy", "shared", 3),
    profile("ben", "Ben", "other", 2),
  ])
  features = ["projects", "project_agents"]
  answer = (bot, path) =>
    path.endsWith("/projects")
      ? json({
          projects: bot === "ben" ? [] : [{ id: "site", name: "Site", repos: [], agents: ["cy"] }],
        })
      : undefined
  await mount(app("/all/projects"), async () => {
    await says("Site")
    await until(() => asked.includes("GET ada projects"), "Ada's host was asked")
    await settle()
    await until(() => Boolean(button(/^Site: .*agents: Cy$/)), "the card names Cy alone")
    const card = button(/^Site: .*agents: Cy$/)
    const coins = card?.querySelector("[data-project-agent-coins]")
    assert.equal(coins?.getAttribute("title"), "Cy")
    assert.equal(coins?.children.length, 1, "the owner coin is Cy even on Ada's host read")
    assert.ok(coins?.closest("[data-project-footer]"))
  })
})

test("Lineup's Code rows merge their two lines under the title", async () => {
  await db.profiles.bulkPut([
    profile("row-ada", "Row Ada", "row-a", 3),
    profile("row-ben", "Row Ben", "row-b", 4),
  ])
  features = ["projects", "sessions"]
  const site = {
    id: "site",
    name: "Site",
    status: "ready",
    folders: [{ path: "/w/app", git: true, repo: "o/app", branch: "main" }],
  }
  answer = (_, path) => {
    if (path.endsWith("/projects")) return json({ projects: [site] })
    if (path.endsWith("/runs/live"))
      return json({
        sessions: { "s-c-working": "running", "s-c-wait": "waiting_for_approval" },
        waiting: { "s-c-wait": { kind: "approval", command: "npm install" } },
      })
    return undefined
  }
  await db.conversations.bulkPut([
    chat("c-working", "row-ada", "Ship the row", {
      projectId: "site",
      worktree: { branch: "feat/row" },
    }),
    chat("c-wait", "row-ben", "Allow the install", {
      projectId: "site",
      worktree: { branch: "feat/wait" },
    }),
    chat("c-idle", "row-ada", "Rest the row", {
      projectId: "site",
      worktree: { branch: "feat/rest" },
    }),
    chat("c-done", "row-ada", "Finish the row", {
      projectId: "site",
      worktree: { branch: "feat/done" },
      resolvedAt: T - 3e5,
    }),
  ])
  await mount(app("/all/code"), async () => {
    await until(() => Boolean(button(/Coding session, Ship the row/)), "the working row draws")
    const row = (title: string) =>
      button(new RegExp(`Coding session, ${title}`))?.textContent ?? ""
    await until(
      () => /Site - Working/.test(row("Ship the row")),
      `the working row names its status: ${row("Ship the row")}`,
    )
    assert.doesNotMatch(row("Ship the row"), /feat\/row/, "the working row drops the worktree")
    await until(
      () => /Site - Approve npm install/.test(row("Allow the install")),
      "the waiting row names what it waits for",
    )
    assert.doesNotMatch(row("Allow the install"), /feat\/wait/, "the waiting row drops the worktree")
    assert.match(row("Rest the row"), /Site - feat\/rest/)
    assert.match(row("Finish the row"), /Site - feat\/done/)
  })
})

const listed = (...items: [content: string, status: string][]) => {
  const todos = items.map(([content, status], i) => ({ id: String(i + 1), content, status }))
  const call = { name: "todo_list", arguments: JSON.stringify({ todos }) }
  return [
    { id: 1, role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: call }] },
    {
      id: 2,
      role: "tool",
      content: JSON.stringify({ revision: 1, todos }),
      tool_call_id: "c1",
      tool_name: "todo_list",
    },
  ]
}
const workingRow = (title: string) => button(new RegExp(`Coding session, ${title}`))

/** Two bots on two hosts, each with one session at work in the project both know as Site. */
async function twoAtWork(a: string, b: string, messages: (bot: string) => typeof answer) {
  await db.profiles.bulkPut([
    profile(a, "Ring Ada", `${a}-host`, 3),
    profile(b, "Ring Ben", `${b}-host`, 4),
  ])
  features = ["projects", "sessions"]
  const site = { id: "site", name: "Site", status: "ready", folders: [] }
  answer = (bot, path, method) => {
    if (path.endsWith("/projects")) return json({ projects: [site] })
    if (path.endsWith("/runs/live"))
      return json({
        sessions: { [`s-${bot}-run`]: "running", [`s-${bot}-late`]: "running" },
        subagents: bot === a ? { [`s-${bot}-run`]: 2 } : {},
      })
    if (path.endsWith("/messages")) return messages(bot)(bot, path, method)
    return undefined
  }
  await db.conversations.bulkPut([
    chat(`${a}-run`, a, "Draw the ring", { projectId: "site" }),
    chat(`${b}-run`, b, "Keep the coin", { projectId: "site" }),
  ])
}

test("a working Lineup row trades its coin for the step ring once its list is read", async () => {
  let send = () => {}
  const read = new Promise<void>((resolve) => (send = resolve))
  await twoAtWork("ring-a", "ring-b", (bot) => async () => {
    await read
    return json({
      data:
        bot === "ring-a"
          ? listed(["Plan it", "completed"], ["Build it", "in_progress"], ["Ship it", "pending"])
          : [],
    })
  })
  await mount(app("/all/code"), async () => {
    await until(() => Boolean(workingRow("Draw the ring")), "the working row draws")
    const mark = () => workingRow("Draw the ring")?.querySelector("[data-work-mark]")
    assert.equal(mark()?.getAttribute("data-work-mark"), "coin", "the coin leads until a list is read")
    assert.ok(mark()?.querySelector("[data-slot=spinner]"), "with the spinner on it")
    const before = mark()
    send()
    await until(
      () => mark()?.getAttribute("data-work-mark") === "ring",
      "the ring takes the coin's place",
    )
    assert.equal(mark(), before, "the same mark changes, so the trade can move")
    assert.match(mark()?.textContent ?? "", /1\/3/)
    const row = workingRow("Draw the ring")
    assert.equal(row?.querySelector("[data-code-line]")?.textContent, "Site - Build it")
    assert.match(row?.getAttribute("aria-label") ?? "", /^Ring Ada’s Coding session, /)
    assert.match(row?.getAttribute("aria-label") ?? "", /1 of 3 steps done\. 2 sub-agents\./)
    const other = workingRow("Keep the coin")
    assert.equal(
      other?.querySelector("[data-work-mark]")?.getAttribute("data-work-mark"),
      "coin",
      "a session with no list keeps its coin",
    )
    assert.equal(other?.querySelector("[data-code-line]")?.textContent, "Site - Working")
  })
})

test("a host that never answers holds up no other bot's ring", async () => {
  await twoAtWork("slow-a", "slow-b", (bot) => () =>
    bot === "slow-a"
      ? new Promise<Response>(() => {})
      : json({ data: listed(["Build it", "in_progress"]) }),
  )
  await mount(app("/all/code"), async () => {
    await until(
      () => Boolean(workingRow("Keep the coin")?.querySelector('[data-work-mark="ring"]')),
      "the answering host's row draws its ring",
    )
    assert.ok(workingRow("Draw the ring")?.querySelector('[data-work-mark="coin"]'))
  })
})

test("a working Lineup row keeps its step ring while a sub-agent still runs", async () => {
  await db.profiles.bulkPut([
    profile("sub-a", "Sub Ada", "sub-host", 3),
    profile("sub-b", "Sub Ben", "sub-host2", 4),
  ])
  features = ["projects", "sessions"]
  const site = { id: "site", name: "Site", status: "ready", folders: [] }
  answer = (bot, path) => {
    if (path.endsWith("/projects")) return json({ projects: [site] })
    if (path.endsWith("/runs/live"))
      return json({ sessions: {}, subagents: bot === "sub-a" ? { "s-sub-a-run": 1 } : {} })
    if (path.endsWith("/messages"))
      return json({
        data:
          bot === "sub-a"
            ? listed(["Plan it", "completed"], ["Build it", "in_progress"], ["Ship it", "pending"])
            : [],
      })
    return undefined
  }
  await db.conversations.bulkPut([
    chat("sub-a-run", "sub-a", "Keep the ring", { projectId: "site" }),
    chat("sub-b-run", "sub-b", "Keep the coin", { projectId: "site" }),
  ])
  await mount(app("/all/code"), async () => {
    const row = () => button(/Coding session, Keep the ring/)
    await until(() => Boolean(row()), "the working row draws")
    await until(
      () => row()?.querySelector("[data-work-mark]")?.getAttribute("data-work-mark") === "ring",
      "the row keeps its step ring while a sub-agent runs",
    )
    assert.match(row()?.getAttribute("aria-label") ?? "", /1 of 3 steps done\. 1 sub-agent\./)
    await until(
      () => row()?.querySelector("[data-code-line]")?.textContent === "Site - Build it",
      "the row names its project and step",
    )
  })
})

test("a session starting on one host has no other host read its lists again", async () => {
  await twoAtWork("poll-a", "poll-b", () => () => json({ data: [] }))
  const reads = (bot: string) => asked.filter((one) => one === `GET ${bot} messages`).length
  await mount(app("/all/code"), async () => {
    await until(() => reads("poll-a") > 0 && reads("poll-b") > 0, "both hosts are read")
    await settle()
    const [a, b] = [reads("poll-a"), reads("poll-b")]
    await act(async () => {
      await db.conversations.put(chat("poll-b-late", "poll-b", "Start late", { projectId: "site" }))
    })
    await until(() => reads("poll-b") > b, "the new session's list is read")
    await settle()
    assert.equal(reads("poll-a"), a, "the other host is left alone")
  })
})

test("a working Lineup row being picked sounds as its siblings do", async () => {
  await twoAtWork("pick-a", "pick-b", () => () => json({ data: [] }))
  await mount(app("/all/code"), async () => {
    await until(() => Boolean(workingRow("Draw the ring")), "the working row draws")
    const row = () => workingRow("Draw the ring")
    assert.equal(row()?.getAttribute("data-sound"), null, "opening it keeps the usual sound")
    await act(async () => {
      row()?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    })
    await until(() => row()?.getAttribute("aria-pressed") === "true", "the row is picked")
    assert.equal(row()?.getAttribute("data-sound"), "check")
  })
})

test("Code's box picks a project's repositories, kept as its bot's own start keeps them", async () => {
  await db.profiles.put(profile("ada", "Ada", "repos", 1))
  features = ["projects", "sessions"]
  const site = {
    id: "site",
    name: "Site",
    status: "ready",
    folders: [
      { path: "/w/app", git: true, repo: "o/app", branch: "main" },
      { path: "/w/web", git: true, repo: "o/web", branch: "main" },
    ],
  }
  answer = (bot, path) =>
    path.endsWith("/projects") ? json({ projects: bot === "ben" ? [] : [site] }) : undefined
  await mount(app("/all/code"), async () => {
    await openPlaceWriter()
    await until(() => Boolean(find('button[aria-label="Project: Site"]')), "the project is picked")
    await until(() => asked.includes("GET ada projects"), "Ada's host was asked")
    await settle()
    await until(
      () => Boolean(find('button[aria-label="Repositories: All repos"]')),
      "every repository starts chosen",
    )
    await click(find('button[aria-label="Repositories: All repos"]'))
    const sheet = () => find('[aria-label="Select Repositories"]')
    await until(() => Boolean(sheet()), "the repositories open")
    const web = [...(sheet()?.querySelectorAll("[aria-checked]") ?? [])].find(
      (row) => row.textContent === "o/web",
    )
    await click(web)
    await until(() => Boolean(find('button[aria-label="Repositories: app"]')), "the chip says app")
    assert.deepEqual(readCodeStart("ada").repos.site, ["/w/app"], "Ada's start keeps the pick")
    await type("Fix the login")
    await act(async () => {
      find("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    const started = async () =>
      (await db.conversations.toArray()).find((one) => one.projectId === "site")
    for (let i = 0; i < 40 && !(await started()); i++) await settle()
    assert.deepEqual(
      (await started() as { startRepos?: string[] } | undefined)?.startRepos,
      ["/w/app"],
      "the session starts in the picked repository alone",
    )
  })
})

test("a bot let go on with other repositories shows them first, then starts in its own", async () => {
  const shared = "https://pair.invalid/v1"
  await db.profiles.bulkPut([
    { ...profile("ada", "Ada", "pair", 2), baseUrl: shared },
    { ...profile("ben", "Ben", "pair", 1), baseUrl: shared },
  ])
  localStorage.setItem("gots-next:code-start:ada", JSON.stringify({ repos: { site: ["/w/app"] } }))
  localStorage.removeItem("gots-next:code-start:ben")
  features = ["projects", "sessions"]
  const folder = (name: string) => ({ path: `/w/${name}`, git: true, repo: `o/${name}` })
  const site = { id: "site", name: "Site", status: "ready", folders: [folder("app"), folder("web")] }
  answer = (_bot, path) => (path.endsWith("/projects") ? json({ projects: [site] }) : undefined)
  const chip = (words: string) => () => Boolean(find(`button[aria-label="Repositories: ${words}"]`))
  const fan = () =>
    act(async () => {
      button(/^Send to/)?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }),
      )
    })
  await mount(app("/all/code"), async () => {
    await openPlaceWriter()
    await until(() => Boolean(find('button[aria-label^="Repositories:"]')), "the chip draws")
    await settle()
    // Whoever an earlier test picked, start from Ada.
    if (!chip("app")()) {
      await fan()
      await pick("Ada")
    }
    await until(chip("app"), "the chip shows Ada's repository")
    await type("Fix the login")
    const toasts = toast.getHistory().length
    await fan()
    await pick("Ben")
    await until(chip("All repos"), "the chip shows Ben's own")
    const started = async () =>
      (await db.conversations.toArray()).find((one) => one.projectId === "site")
    await settle()
    assert.equal(await started(), undefined, "the words wait")
    assert.equal(toast.getHistory().length, toasts, "the switch raises no toast")
    assert.equal(document.querySelector("textarea")?.value, "Fix the login")
    await act(async () => {
      find("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    for (let i = 0; i < 40 && !(await started()); i++) await settle()
    const made = (await started()) as (Conversation & { startRepos?: string[] }) | undefined
    assert.equal(made?.profileId, "ben")
    assert.equal(made?.startRepos, undefined, "Ben starts in every repository, not Ada's one")
  })
})

test("a bot a skill was picked for sends on the first tap to the bot let go on", async () => {
  await db.profiles.bulkPut([
    profile("tap-ada", "Ada Tap", "tap", 1),
    profile("tap-ben", "Ben Tap", "tap", 2),
  ])
  answer = (_bot, path) =>
    path.endsWith("/skills")
      ? json({ data: [{ name: "plan", description: "Plans the work first", enabled: true }] })
      : undefined
  const fan = () =>
    act(async () => {
      button(/^Send to/)?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }),
      )
    })
  await mount(app("/all/threads"), async () => {
    await openPlaceWriter()
    if (!button(/^Send to Ada Tap/)) {
      await fan()
      await pick("Ada Tap")
    }
    await until(() => Boolean(button(/^Send to Ada Tap/)), "Ada Tap is the picked bot")
    // The '/' menu reads Ada's skills, which is what accents '/plan' in the words.
    await type("/")
    await until(() => Boolean(button(/plan/)), "Ada's skills load")
    await type("/plan fix the login")
    await settle()
    assert.equal(
      find('[data-slot="composer-marks"] [data-pick]')?.textContent,
      "/plan",
      "the skill is marked in the words",
    )
    await fan()
    await pick("Ben Tap")
    await until(
      () => (address() ?? "").startsWith("/bot/tap-ben/threads/"),
      "Ben's chat opens on the tap",
    )
  })
})

test("a project two bots on one host share shows once in Lineup Code's picker", async () => {
  // Fresh bot ids, so no earlier test's pick pre-seats the send face and the fan shows both bots.
  await db.profiles.bulkPut([
    profile("pair-ada", "Ada", "pair", 1),
    profile("pair-ben", "Ben", "pair", 2),
  ])
  features = ["projects", "sessions"]
  const site = {
    id: "site",
    name: "Site",
    status: "ready",
    folders: [{ path: "/w/app", git: true, repo: "o/app", branch: "main" }],
    agents: ["pair-ada", "pair-ben"],
  }
  answer = (_bot, path) => (path.endsWith("/projects") ? json({ projects: [site] }) : undefined)
  const fan = () =>
    act(async () => {
      button(/^Send to/)?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }),
      )
    })
  await mount(app("/all/code"), async () => {
    await openPlaceWriter()
    await until(() => Boolean(find('button[aria-label="Project: Site"]')), "the project is picked")
    await until(() => asked.includes("GET pair-ada projects"), "Ada's host was asked")
    await settle()
    await click(find('button[aria-label="Project: Site"]'))
    const dialog = () => find('[role="dialog"][aria-label="Select Project"]')
    await until(() => Boolean(dialog()), "the projects open")
    const rows = [...(dialog()?.querySelectorAll("button") ?? [])].filter(
      (row) => row.textContent?.trim() === "Site",
    )
    assert.equal(rows.length, 1, "one project, not one per bot")
    await click(rows[0] ?? null)
    await fan()
    await settle()
    assert.ok(seat("Ada"), "Ada seats the send fan")
    assert.ok(seat("Ben"), "Ben seats the send fan")
  })
})

test("Lineup Code distinguishes failed checks from an approval in Needs you", async () => {
  await db.profiles.clear()
  await db.profiles.bulkPut([profile("pr-tint", "Check bot", "pr-tint", 3), BEN])
  features = ["projects", "sessions", "prs_batch"]
  answer = (bot, path) => {
    if (path.endsWith("/projects")) {
      return json({ projects: [{ id: "site", name: "Site", status: "ready", folders: [] }] })
    }
    if (bot !== "pr-tint") return undefined
    if (path.endsWith("/runs/live")) {
      return json({
        sessions: { "s-pr-ask": "waiting_for_approval" },
        waiting: { "s-pr-ask": { kind: "approval", command: "npm install" } },
      })
    }
    if (path.endsWith("/prs")) {
      return json({
        prs: {
          "s-pr-broken": [
            {
              repo: "example/code",
              number: 42,
              title: "A PR",
              state: "open",
              checks: "failure",
              url: "https://github.com/example/code/pull/42",
            },
          ],
        },
      })
    }
    return undefined
  }
  await db.conversations.bulkPut([
    chat("pr-broken", "pr-tint", "Broken checks session", { projectId: "site" }),
    chat("pr-ask", "pr-tint", "Approval session", { projectId: "site" }),
  ])
  await mount(app("/all/code"), async () => {
    const needs = (name: RegExp) => {
      const row = button(name)
      return row?.closest('section[aria-label="Needs you"]') ? row : null
    }
    await until(
      () => Boolean(needs(/Broken checks session/) && needs(/Approval session/)),
      "both reasons for attention are in Needs you",
    )
    const failed = needs(/Broken checks session/)
    const line = failed?.querySelector("[data-code-line]")
    assert.equal(
      line?.textContent,
      "Site - Checks failed on #42",
      "the status follows the project, as a working row's step does",
    )
    assert.equal(
      line?.querySelector(".text-destructive-ink")?.textContent,
      "Checks failed on #42",
      "only the status uses danger ink",
    )
    assert.match(failed?.getAttribute("aria-label") ?? "", /Site - Checks failed on #42/)
    const approval = needs(/Approval session/)
    const asks = approval?.querySelector("[data-code-line]")
    assert.equal(
      asks?.textContent,
      "Site - Approve npm install",
      "a prompt says what it waits for after its project",
    )
    assert.equal(
      asks?.querySelector(".text-info-ink")?.textContent,
      "Approve npm install",
      "only the prompt is blue",
    )
    assert.ok(approval?.querySelector(".bg-info"), "approval keeps its blue cue")
  })
})

test("Lineup Code keeps the last PR section while its refresh waits", async () => {
  await db.profiles.clear()
  await db.profiles.bulkPut([
    profile("pr-return", "Check bot", "pr-return", 3),
    profile("pr-other", "Other bot", "pr-other", 4),
  ])
  features = ["projects", "sessions", "prs_batch"]
  const pr = {
    repo: "example/code",
    number: 42,
    title: "A PR",
    state: "open",
    url: "https://github.com/example/code/pull/42",
  }
  let hold = false
  const held: ((checks: string) => void)[] = []
  answer = (bot, path) => {
    if (path.endsWith("/projects")) {
      return json({ projects: [{ id: "site", name: "Site", status: "ready", folders: [] }] })
    }
    if (bot !== "pr-return" || !path.endsWith("/prs")) return undefined
    const result = (checks: string) => json({ prs: { "s-pr-first": [{ ...pr, checks }] } })
    return hold
      ? new Promise<Response>((resolve) => held.push((checks) => resolve(result(checks))))
      : result("success")
  }
  await db.conversations.bulkPut([
    chat("pr-first", "pr-return", "First PR session", { projectId: "site" }),
    {
      ...chat("pr-other", "pr-other", "Other bot's session", { projectId: "site" }),
      hermesSessionId: "s-pr-first",
    },
  ])
  await mount(app("/all/code"), async () => {
    const band = (row: RegExp) => button(row)?.closest("section")?.getAttribute("aria-label")
    const first = /First PR session/
    const other = /Other bot’s session|Other bot's session/
    await until(() => band(first) === "Ready", "the original PR answer puts the session in Ready")
    hold = true
    await click(button(first))
    await at("/bot/pr-return/threads/pr-first")
    await act(async () => back())
    await at("/all/code")
    try {
      await until(
        () => Boolean(held.length && band(first)),
        "the returned board draws while the PR refresh is held",
      )
      assert.equal(band(first), "Ready", "the last PR status decides the section on return")
      assert.equal(
        band(other),
        "Idle",
        "another host with the same session ID does not inherit the PR",
      )
    } finally {
      hold = false
      await act(async () => {
        for (const release of held) release("failure")
      })
    }
    await until(() => band(first) === "Needs you", "a genuine PR status change moves the session")
  })
})

test("Lineup Code draws its project filter on the first frame after a session", async () => {
  await db.profiles.clear()
  await db.profiles.bulkPut([
    profile("filter-ada", "Filter Ada", "filter-a", 3),
    profile("filter-ben", "Filter Ben", "filter-b", 4),
  ])
  features = ["projects", "sessions"]
  const site = { id: "site", name: "Site", status: "ready", folders: [] }
  const api = { id: "api", name: "Api", status: "ready", folders: [] }
  let answerProjects = [site, api]
  let hold = false
  let held: (() => void)[] = []
  answer = (_, path) => {
    if (!path.endsWith("/projects")) return undefined
    return hold
      ? new Promise<Response>((resolve) => {
          held.push(() => resolve(json({ projects: answerProjects })))
        })
      : json({ projects: answerProjects })
  }
  await db.conversations.bulkPut([
    chat("filter-first", "filter-ada", "First session", { projectId: "site" }),
    chat("filter-second", "filter-ada", "Second session", { projectId: "api" }),
  ])
  try {
    await mount(app("/all/code"), async () => {
      const tabs = () => [
        ...document.querySelectorAll<HTMLElement>(
          '[role="tablist"][aria-label="Which project"] [role="tab"]',
        ),
      ]
      const tab = (name: string) => tabs().find((one) => one.textContent === name) ?? null
      await until(() => Boolean(tab("Site")), "the project filter row draws")
      await click(tab("Site"))
      await until(() => tab("Site")?.getAttribute("aria-selected") === "true", "Site is picked")
      hold = true
      await click(button(/First session/))
      await at("/bot/filter-ada/threads/filter-first")
      await act(async () => back())
      await at("/all/code")
      assert.deepEqual(
        tabs().map((one) => one.textContent),
        ["All", "Api", "Site"],
        "the remembered chips are on the first frame after return",
      )
      assert.match(
        button(/First session/)?.textContent ?? "",
        /Site/,
        "the row keeps its remembered project name",
      )
      answerProjects = [site, { ...api, name: "Backend" }]
      await act(async () => {
        for (const release of held) release()
      })
      held = []
      await until(
        () => tabs().some((one) => one.textContent === "Backend"),
        "the fresh host answer renames the chip",
      )
    })
  } finally {
    localStorage.clear()
  }
})

test("Lineup Code keeps the picked project filter after a session", async () => {
  await db.profiles.clear()
  await db.profiles.bulkPut([
    profile("filter-ada", "Filter Ada", "filter-a", 3),
    profile("filter-ben", "Filter Ben", "filter-b", 4),
  ])
  features = ["projects", "sessions"]
  const site = { id: "site", name: "Site", status: "ready", folders: [] }
  const api = { id: "api", name: "Api", status: "ready", folders: [] }
  let hold = false
  let held: (() => void)[] = []
  answer = (_, path) => {
    if (!path.endsWith("/projects")) return undefined
    return hold
      ? new Promise<Response>((resolve) => {
          held.push(() => resolve(json({ projects: [site, api] })))
        })
      : json({ projects: [site, api] })
  }
  await db.conversations.bulkPut([
    chat("filter-first", "filter-ada", "First session", { projectId: "site" }),
    chat("filter-second", "filter-ada", "Second session", { projectId: "api" }),
  ])
  try {
    await mount(app("/all/code"), async () => {
      const tabs = () => [
        ...document.querySelectorAll<HTMLElement>(
          '[role="tablist"][aria-label="Which project"] [role="tab"]',
        ),
      ]
      const tab = (name: string) => tabs().find((one) => one.textContent === name) ?? null
      await until(() => Boolean(tab("Site")), "the project filter row draws")
      await click(tab("Site"))
      await until(() => tab("Site")?.getAttribute("aria-selected") === "true", "Site is picked")
      await until(() => !button(/Second session/), "the filter hides the other project's session")
      hold = true
      await click(button(/First session/))
      await at("/bot/filter-ada/threads/filter-first")
      await act(async () => back())
      await at("/all/code")
      assert.equal(
        tab("Site")?.getAttribute("aria-selected"),
        "true",
        "the old pick stays selected after return",
      )
      assert.equal(button(/Second session/), null, "the filter still hides the other project's session")
    })
  } finally {
    localStorage.clear()
  }
})

test("Stop pauses a meeting until someone is picked, and its file is offered only once", async () => {
  await db.profiles.bulkPut([profile("ada", "Ada", "talks", 1), profile("ben", "Ben", "hears", 2)])
  features = ["meetings"]
  let sent = 0
  answer = (_, path, method) => {
    if (!path.endsWith("/meetings")) return undefined
    if (method !== "POST") return json({ meetings: [], unavailable: "" })
    sent++
    // The upload is still on its way for as long as the test looks.
    return new Promise(() => undefined)
  }
  const mic = fakeMic()
  try {
    await mount(app("/all/meetings"), async () => {
      await openPlaceWriter()
      await until(() => Boolean(button("Start recording")), "the box can record")
      await click(button("Start recording"))
      await until(() => Boolean(button("Stop recording")), "it records")
      await click(button("Stop recording"))
      await says("Who writes it up?")
      assert.equal(mic.state(), "paused", "nothing is heard while it asks")
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
      })
      await until(() => mic.state() === "recording", "closing it carries on")
      await click(button("Stop recording"))
      await until(() => Boolean(button(/^Ben/)), "the bots are listed")
      await click(button(/^Ben/))
      await until(() => sent === 1, "the file goes to Ben")
      await until(() => !button("Stop recording"), "the recording is over")
      await settle()
      assert.equal(await db.meetingRecordings.count(), 1, "its copy is kept until it has arrived")
      assert.ok(!page().includes("Unfinished recording"), "and isn't offered again meanwhile")
    })
  } finally {
    mic.restore()
  }
})

test("Record on Lineup's Meetings row records on its start page, which stays open while it runs", async () => {
  await db.profiles.bulkPut([profile("ada", "Ada", "talks", 1), profile("ben", "Ben", "hears", 2)])
  features = ["meetings"]
  answer = (_, path, method) =>
    path.endsWith("/meetings") && method !== "POST" ? json({ meetings: [], unavailable: "" }) : undefined
  const mic = fakeMic()
  try {
    await mount(app("/all/meetings"), async () => {
      await until(() => Boolean(find("[data-place-launcher]")), "the row rests")
      await click(find('[data-place-launcher] button[aria-label="Start recording"]'))
      await until(() => mic.state() === "recording", "the start page's Record is pressed")
      await settle()
      assert.ok(find('[role="dialog"][aria-label="Meetings composer"]'), "the start page stays")
      assert.ok(button("Stop recording"))
    })
  } finally {
    mic.restore()
  }
})

test("what runs next leads, whichever bot runs it, and the rest follow by time", async () => {
  await mount(app("/all/routines"), async () => {
    await says("Morning brief")
    await until(() => Boolean(find('[aria-label="Next up: Flight prices"]')), "Ben's runs first")
    assert.equal(find('[aria-label="Next up: Morning brief"]'), null)
  })
})

test("a thing two bots on one host list shows once, and the same id on another host is its own", () => {
  const part = (key: string, when: number): Part => ({ key, at: when, node: key })
  const board = (id: string, host: string, parts: Part[]): Gathered<Part[]> => ({
    bot: { id, host } as Bot,
    board: parts,
  })
  const boards = [
    board("ada", "home", [part("x", 1), part("y", 3)]),
    board("cy", "home", [part("x", 1)]),
    board("ben", "laptop", [part("x", 2)]),
  ]
  assert.deepEqual(
    together(boards, (b) => b).map((p) => p.key),
    ["home/y", "laptop/x", "home/x"],
  )
  assert.deepEqual(
    together(boards, (b) => b, "soonest").map((p) => p.key),
    ["home/x", "laptop/x", "home/y"],
  )
})

test("two hosts on one machine keep their things apart", () => {
  const boards = ["8642", "8643"].map((port) => ({
    bot: { id: port, host: "box", origin: `http://box:${port}` } as Bot,
    board: [{ key: "x", at: 1, node: port }],
  }))
  assert.equal(together(boards, (b) => b).length, 2)
})

test("the fan leads with the last picked, then the last opened", () => {
  const bots = ["a", "b", "c", "d"].map((id) => ({ id }) as Bot)
  assert.deepEqual(
    fanOrder(bots, ["c"], ["d", "c"]).map((b) => b.id),
    ["c", "d", "a", "b"],
  )
})

test("returning keeps the ring without a coin trade", async () => {
  await twoAtWork("return-a", "return-b", (bot) => () =>
    json({
      data:
        bot === "return-a"
          ? listed(["Plan it", "completed"], ["Build it", "in_progress"], ["Ship it", "pending"])
          : [],
    }),
  )
  await mount(app("/all/code"), async () => {
    const mark = () => workingRow("Draw the ring")?.querySelector("[data-work-mark]")
    await until(() => mark()?.getAttribute("data-work-mark") === "ring", "first ring")
    const firstTrade = mark()?.getAttribute("data-work-trade")
    await click(workingRow("Draw the ring"))
    await at("/bot/return-a/threads/return-a-run")
    const seen: string[] = []
    const watch = new MutationObserver(() => {
      const state = mark()?.getAttribute("data-work-mark")
      if (state && seen.at(-1) !== state) seen.push(state)
    })
    watch.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-work-mark"],
    })
    await act(async () => back())
    await at("/all/code")
    await until(
      () => mark()?.getAttribute("data-work-mark") === "ring",
      "the ring returns after coming back",
    )
    await settle()
    watch.disconnect()
    assert.deepEqual(seen, ["ring"], "the row draws its ring at once on return")
    assert.equal(mark()?.getAttribute("data-work-trade"), null, "no trade plays on return")
    assert.equal(firstTrade, "ring", "the first read plays the trade")
    assert.match(mark()?.textContent ?? "", /1\/3/)
  })
})
