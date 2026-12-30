/**
 * What the component tests stand on: the faked HTTP boundary's answer, the passes that let a
 * screen's reads land, the queries a test asks of the DOM, and the AFK pop-up on a phone's screen.
 * The suite is `node --test --import ./scripts/component-hooks.mjs`; this is the part of it no test
 * should spell twice.
 */
import assert from "node:assert/strict"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useNavigationType } from "react-router"

import { AfkPopup } from "@/components/afk"
import { AppShell } from "@/components/app-shell"
import { DEFAULT_SETTINGS, db, type Message, type Profile, type Settings } from "@/lib/db"
import { fingerprintOf, orderOf } from "@/lib/dictation-log"
import type { CharmFirmware, SessionMessage } from "@/lib/hermes"
import { clearShare } from "@/lib/share"

import { spyToaster } from "./toaster-spy.ts"
import { THINKING_WORD } from "@/lib/thinking"
import { WAKE_PROMPT_FOOTER, WAKE_PROMPT_HEADER } from "@/lib/wake-prompt"
import { ChatPage } from "@/routes/chat"

// A DOM without layout has no scroll to move, and a paged card moves one: the page it lands on is
// what the next assertion reads, so the scroll is applied and announced rather than thrown away.
if (!Element.prototype.scrollTo)
  Element.prototype.scrollTo = function (
    this: Element,
    options?: ScrollToOptions | number,
    toY?: number,
  ) {
    this.scrollLeft = typeof options === "number" ? options : (options?.left ?? this.scrollLeft)
    this.scrollTop = typeof options === "number" ? (toY ?? 0) : (options?.top ?? this.scrollTop)
    this.dispatchEvent(new Event("scroll"))
  } as typeof Element.prototype.scrollTo

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

/**
 * A route a fake host refuses its first `times` reads, then answers: the counter every test that
 * proves a retry needs, in one place rather than one per fake. Call it once per read; it answers the
 * refusal to send, or nothing at all where this is the read that lands.
 */
/** The fake host a research form posts to: its features, the posts it saw, and the mission back. */
export function researchHost(features: string[], type: string) {
  const posts: { path: string; body: unknown }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) return json({ object: "gots.info", features })
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    posts.push({ path: url.pathname, body })
    return json({ mission: { id: "r_1", type, stage: "scope" } })
  }) as unknown as typeof fetch
  return posts
}

export function refuseFirst(times: number, message: string, status = 500) {
  let reads = 0
  return () => {
    reads += 1
    return reads <= times ? json({ error: { message } }, status) : undefined
  }
}

/**
 * A bot's plugin as the two project sheets and a project's page read it: its feature list, the
 * account's GitHub status and its repositories, the projects it lists, and the writes a project
 * makes — created, a repo added or removed. Every request is recorded as it was sent (`method`,
 * `path`, `body`), so a sheet's claim is read off what reached the host rather than off the control
 * that pressed it. `host` filters to one bot's address, as the other fakes do.
 */
export function projectHost({
  host = "",
  login = "mock-user",
  repos = [],
  projects = [],
  features = [],
  usage = {},
  running = {},
  waiting = {},
  prs = {},
}: {
  /** The bot whose address this answers; every host when it is left empty. */
  host?: string
  /** The account the sheet names in its search field. */
  login?: string
  /** The account's repositories, in the app's own shape. */
  repos?: { fullName: string; description?: string | null; private?: boolean }[]
  /** The projects the host lists at `/plugins/gots/projects`, in the plugin's own shape. */
  projects?: unknown[]
  /** What its `info` advertises, for a page that gates a row on a feature (AFK's). */
  features?: string[]
  /** What `GET projects/{id}/usage` answers, in the plugin's own shape; empty is a project that
   * used nothing. */
  usage?: unknown
  /** What `runs/live` says runs in flight, by Hermes session id, in the plugin's own shape. */
  running?: Record<string, unknown>
  /** What `runs/live` says waits on the user, by Hermes session id, in the plugin's own shape. */
  waiting?: Record<string, unknown>
  /** What `GET sessions/{id}/prs` answers, by Hermes session id, in the plugin's own shape; a
   * session it does not name is a session with no pull requests. */
  prs?: Record<string, unknown[]>
} = {}) {
  const asked: Call[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : null
    const url = new URL(String(request ? request.url : input))
    const method = ((init?.method ?? request?.method) ?? "GET").toUpperCase()
    // Every ask is recorded before the host filter below, and with the host it was sent to: a host
    // that answers one bot refuses nothing to another, so a filter placed above this line would
    // make a stray read on the wrong bot invisible — and a count a case reads could pass on it.
    asked.push({
      host: url.host,
      method,
      path: url.pathname,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    })
    if (host && !url.host.startsWith(host)) return json({})
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", version: "1.0.0", features })
    if (url.pathname.endsWith("/plugins/gots/github"))
      return json({ connected: true, login })
    if (url.pathname.endsWith("/plugins/gots/github/repos"))
      return json({
        repos: repos.map((repo) => ({
          full_name: repo.fullName,
          description: repo.description ?? null,
          private: repo.private === true,
        })),
      })
    if (url.pathname.endsWith("/plugins/gots/projects") && method === "GET")
      return json({ object: "gots.projects", projects })
    if (url.pathname.endsWith("/plugins/gots/runs/live"))
      return json({ sessions: running, waiting })
    if (url.pathname.endsWith("/usage")) return json(usage)
    // A session's pull requests, as the project tab's own read asks for them: the plugin answers a
    // closed session here, which is the whole point of the route.
    const prsOf = /\/plugins\/gots\/sessions\/([^/]+)\/prs$/.exec(url.pathname)
    if (prsOf) return json({ object: "gots.prs", prs: prs[decodeURIComponent(prsOf[1])] ?? [] })

    // The sheet reads nothing a project write answers with, so any project shape will do.
    if (url.pathname.includes("/plugins/gots/projects")) return json({ object: "gots.project" })
    return json({ error: { message: `No route for ${method} ${url.pathname}` } }, 404)
  }) as typeof fetch
  return asked
}

/**
 * Transcript rows for a session, each taking the next id and a time that follows it: a row, a call
 * and its result, and the two together. `reset` starts the ids over for the next case.
 */
export function transcriptRows(start = 0) {
  let last = start
  const row = (role: string, content: string | null, extra: Partial<SessionMessage> = {}) =>
    ({ id: ++last, role, content, timestamp: 1_000 + last, ...extra }) as SessionMessage
  const call = (name: string, text?: string) =>
    row("assistant", text ?? null, {
      tool_calls: [
        { id: `call-${last + 1}`, type: "function", function: { name, arguments: "{}" } },
      ],
    })
  const result = (calling: SessionMessage) =>
    row("tool", "{}", {
      tool_call_id: calling.tool_calls![0].id,
      tool_name: calling.tool_calls![0].function.name,
    })
  const pair = (name: string, text?: string) => {
    const calling = call(name, text)
    return [calling, result(calling)]
  }
  return { row, call, result, pair, reset: (to = start) => void (last = to) }
}

/** Answers a session's transcript the way the host pages it: newest rows first, each page oldest first. */
export function serveTranscript(rows: SessionMessage[]) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (!/\/messages$/.test(url.pathname)) return json({ error: { message: "no route" } }, 404)
    const limit = Number(url.searchParams.get("limit"))
    const offset = Number(url.searchParams.get("offset"))
    const page = [...rows].sort((a, b) => b.id - a.id).slice(offset, offset + limit)
    return json({ data: page.reverse() })
  }) as unknown as typeof fetch
}

/**
 * The canvas a reader pinned to the sidebar, as its bot's plugin lists it: the row's mark, its title
 * and the record's clock — no page, since a pin is a row and not an open.
 */
export const PINNED_CANVAS = {
  id: "p1",
  title: "A pinned timetable",
  session_id: "gots-chat-p1",
  chat_id: "chat-p1",
  version: 2,
  pinned: true,
  archived: false,
  at: 20,
  created_at: 1,
  tools: [],
}

/**
 * The bot's plugin as the sidebar's pins read it, as a route a test can hold and answer later: its
 * features, and the list `rows` gives it. The shape is stated once, here, for every tier that draws a
 * pin over a seeded device.
 */
export function pinnedHost(rows: readonly unknown[] = [PINNED_CANVAS]) {
  return (url: URL) => {
    if (url.pathname.endsWith("/info")) return json({ version: "0.114.0", features: ["canvas"] })
    if (url.pathname.endsWith("/canvases"))
      return json({ object: "gots.canvases", canvases: [...rows] })
    return json({ error: { message: "no route" } }, 404)
  }
}

/** The same host, installed on the app's own fetch: both tiers that draw a pin over a seeded device. */
export function servePinnedCanvases(canvases: readonly unknown[] = [PINNED_CANVAS]) {
  const answer = pinnedHost(canvases)
  globalThis.fetch = (async (input: RequestInfo | URL) =>
    answer(new URL(String(input instanceof Request ? input.url : input)))) as unknown as typeof fetch
}

/**
 * A host that answers nothing until the case lets it, then answers every read it is holding. A fetch
 * that never settles is what a bot that hasn't answered looks like to the app; the cue is how a case
 * puts the answer in after asserting nothing had landed — and how the sweep it started is finished
 * rather than left standing in front of every read after it.
 */
export function serveOnCue(answer: (url: URL) => Response) {
  const held: Array<() => void> = []
  let open = false
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    await new Promise<void>((done) => (open ? done() : held.push(done)))
    return answer(new URL(String(input)))
  }) as unknown as typeof fetch
  return async () => {
    open = true
    for (const done of held.splice(0)) done()
    await settle()
  }
}

/** The wake run's own input, as the plugin posts it: the pinned header, the result, core's footer. */
export const wakePromptText = (body = "A finding") =>
  `${WAKE_PROMPT_HEADER}child-1]\n${body}\n\n${WAKE_PROMPT_FOOTER} to keep you going]`

/** Waits for the reads a screen starts to land, then lets React commit what they changed. */
export async function settle() {
  for (let quiet = 0; quiet < 4; quiet += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
}

/**
 * A connection of a test's own. What a connection's plugin answered is remembered for the page, so a
 * test of a host that answers differently (an older plugin) names its own rather than sharing one.
 */
export const connection = (name: string) => ({
  baseUrl: `http://${name}.test/v1`,
  apiKey: "test-key",
})

export function botProfile(name: string, patch: Partial<Profile> = {}): Profile {
  const server = connection(name)
  return {
    id: "bot-1",
    name: "A bot",
    baseUrl: server.baseUrl,
    apiKey: server.apiKey,
    model: "test/model",
    botId: "bot-1",
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  }
}

/**
 * A Hermes project as the host lists it, with one repository named after its id. Home draws a folder
 * for every project a bot has, so a tree test needs one before any session stands under it.
 */
export const projectWire = (id: string, name: string, patch: Record<string, unknown> = {}) => ({
  id,
  name,
  description: null,
  created_at: 1_780_000_000,
  last_active: 1_790_000_000,
  status: "ready",
  error: null,
  archived: false,
  folders: [
    {
      path: `/hermes/projects/${id}`,
      label: null,
      is_primary: false,
      git: true,
      repo: `mock-user/${id}`,
      branch: "main",
    },
  ],
  ...patch,
})

/**
 * A bot's host, as the app's own reader asks it for a charm's firmware: the plugin's feature list,
 * the tag's answer, and the image's bytes. `published` is that answer — a package, or the sentence
 * the host refuses with — and a function is asked once per read, so a tag that moved is one test's
 * own. The image answers with its length named and, where a gate is given, in halves the test
 * releases, so a Downloading bar can be watched moving rather than assumed. The record rides as
 * `CharmFirmware` reads it: a release with notes and a build date, with notes alone, or with
 * neither, is the same object served to the screen.
 */
export function serveFirmware(
  name: string,
  published: CharmFirmware | string | ((reads: number) => CharmFirmware | string),
  image = new Uint8Array(),
  {
    stream,
    imageStatus,
  }: {
    stream?: { hold: Promise<void>; release: () => void }
    /** The image route's own refusal, for a host whose bytes never came. */
    imageStatus?: number
  } = {},
) {
  const profile = connection(name)
  let reads = 0
  let imageReads = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", version: "1.0.0", features: ["charm_firmware"] })
    if (url.pathname.endsWith("/charm/firmware/image")) {
      imageReads += 1
      if (imageStatus)
        return json({ error: { message: `GitHub Packages answered ${imageStatus}.` } }, imageStatus)
      if (!stream)
        return new Response(image, { headers: { "Content-Length": String(image.length) } })
      const held = stream
      const half = Math.ceil(image.length / 2)
      const body = new ReadableStream({
        async start(controller) {
          controller.enqueue(image.subarray(0, half))
          await held.hold
          controller.enqueue(image.subarray(half))
          controller.close()
        },
      })
      return new Response(body, { headers: { "Content-Length": String(image.length) } })
    }
    if (url.pathname.endsWith("/charm/firmware")) {
      reads += 1
      const answer = typeof published === "function" ? published(reads) : published
      if (typeof answer === "string") return json({ error: { message: answer } }, 403)
      return json(answer)
    }
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
  return { profile, reads: () => reads, imageReads: () => imageReads }
}

/** What a host answers about its log: the totals it counts, across the fingerprint beside them. */
export function dictationTotals<
  T extends { at: number; seenAt?: number; words: number; ms: number },
>(rows: T[], clearedAt = 0) {
  const words = rows.reduce((total, row) => total + row.words, 0)
  const ms = rows.reduce((total, row) => total + row.ms, 0)
  return { words, ms, ...fingerprintOf(rows, clearedAt) }
}

/**
 * One page of a host's log, read the way its route reads it: newest first by the host's own clock, and
 * under the keyset cursor `(seen_at, id)` — a bound on the time alone would skip every row tied with
 * it, which is a take a mirror could then never reach. Tests that fake that route share this, so the
 * order and the cursor they answer with are the ones the app really talks to.
 */
export function dictationPage<T extends { id: string; at: number; seenAt?: number }>(
  rows: T[],
  query: {
    before?: string | number | null
    beforeId?: string | null
    limit?: string | number | null
  } = {},
): T[] {
  const before = query.before === null || query.before === undefined ? null : Number(query.before)
  const beforeId = query.beforeId || null
  const older = [...rows].sort(
    (one, two) => orderOf(two) - orderOf(one) || (one.id < two.id ? 1 : -1),
  )
  const under = (row: T) => {
    if (before === null) return true
    if (beforeId === null) return orderOf(row) < before
    return orderOf(row) < before || (orderOf(row) === before && row.id < beforeId)
  }
  return older.filter(under).slice(0, Number(query.limit ?? 50))
}

export async function seedSettings(patch: Partial<Omit<Settings, "id">> = {}) {
  await db.settings.clear()
  // Developer's **Hide Chat, Projects and Code** is on by default, and this suite's cases predate
  // it: they draw the three screens unless a case about the switch says otherwise. Developer's
  // **AFK** is off by default and this suite's cases predate that too, so they draw AFK's surfaces
  // unless a case about the switch says otherwise.
  await db.settings.put({
    ...DEFAULT_SETTINGS,
    hideListScreens: false,
    afk: true,
    ...patch,
    id: "settings",
  })
}

export async function mount(element: React.ReactNode, body: () => Promise<void>) {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => root.render(element))
    await settle()
    await body()
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
}

export const chatScreen = (id: string) => (
  <MemoryRouter initialEntries={[`/c/${id}`]}>
    <Routes>
      <Route path="/c/:id" element={<ChatPage slot="route" />} />
    </Routes>
  </MemoryRouter>
)

/** Runs `body` as a reader whose screen is `width` px across, then puts the width back. */
export const atWidth = (width: number, body: () => Promise<void>) => async () => {
  const before = window.innerWidth
  window.innerWidth = width
  try {
    await body()
  } finally {
    window.innerWidth = before
  }
}

export const laptop = (body: () => Promise<void>) => atWidth(1440, body)

/**
 * The two widths and the two modes `AGENTS.md` asks of every screen, as one list a case walks: the
 * phone and the tablet, each in both of the app's modes. `said` names the combination a failure is
 * about, so a case at four combinations fails on the one it broke rather than on the last.
 */
export const PHONE_AND_TABLET_IN_BOTH_MODES = [
  { width: 390, dark: false, said: "390, light" },
  { width: 390, dark: true, said: "390, dark" },
  { width: 768, dark: false, said: "768, light" },
  { width: 768, dark: true, said: "768, dark" },
] as const

/**
 * Runs `body` as a reader whose screen is `width` px across, with the app's own dark class on the
 * root or off, then puts the width and the class back — awaited, so one case can read the same
 * screen at each combination in turn (`atWidth` hands back the case instead, for the one-width
 * tests). The class is the whole of the mode a screen is drawn under (`index.css`'s `dark` variant
 * reads it) — and a DOM lays nothing out and paints nothing, so this is the mode and the width a
 * screen's structure is read at, never a colour.
 */
export async function atMode(width: number, dark: boolean, body: () => Promise<void>) {
  const root = document.documentElement
  const was = root.classList.contains("dark")
  root.classList.toggle("dark", dark)
  try {
    await atWidth(width, body)()
  } finally {
    root.classList.toggle("dark", was)
  }
}

export function SwitchTo({
  to,
  replace,
  quiet,
}: {
  to: string
  replace?: boolean
  quiet?: boolean
}) {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      data-switch
      onClick={() => navigate(to, { replace, state: quiet ? { quiet: true } : undefined })}
    >
      switch
    </button>
  )
}

export const phone = (
  entry: string,
  to: string,
  { routes, replace, quiet }: { routes?: React.ReactNode; replace?: boolean; quiet?: boolean } = {},
) => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <SwitchTo to={to} replace={replace} quiet={quiet} />
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<ChatPage slot="route" />} />
        <Route path="c/:id" element={<ChatPage slot="route" />} />
        {routes}
      </Route>
    </Routes>
  </MemoryRouter>
)

export interface SeededChat {
  id: string
  profileId?: string
  title?: string
  main?: boolean
  at?: number
  /**
   * The moment the chat's news is dated by, for a case about a dot: absent is a chat whose run never
   * stopped since this fixture was made, which wears no dot at all (`chat-news.ts`, ADR 0267).
   */
  newsAt?: number
  messages?: (string | { id?: string; content: string; at?: number; role?: "user" | "assistant" })[]
}

export async function seedChats(
  chats: SeededChat[],
  {
    bots = [],
    active = bots[0]?.id,
    settings = {},
  }: {
    bots?: Profile[]
    active?: string
    settings?: Partial<Omit<Settings, "id">>
  } = {},
) {
  await seedSettings({ developer: true, activeProfileId: active, ...settings })
  await db.profiles.clear()
  await db.profiles.bulkPut(bots)
  await db.conversations.clear()
  await db.messages.clear()
  // What an earlier test taught this device to keep is not this one's: a device seeded empty is
  // empty of the media it has drawn too.
  await db.mediaCache.clear()
  const at = (chat: SeededChat, place: number) => chat.at ?? 10 + place
  await db.conversations.bulkPut(
    chats.map((chat, place) => ({
      id: chat.id,
      profileId: chat.profileId ?? active ?? "",
      title: chat.title ?? "A chat",
      main: chat.main,
      titleEdited: true,
      hermesSessionId: `gots-${chat.id}`,
      createdAt: at(chat, place),
      updatedAt: at(chat, place),
      // A seeded chat's run has stopped as of when it was last active: a fixture is a device that saw
      // the chat settle. A case about a dot that is not there says so with `newsAt`.
      newsAt: chat.newsAt ?? at(chat, place),
      changedAt: 10,
    })),
  )
  await db.messages.bulkPut(
    chats.flatMap((chat, place) =>
      (chat.messages ?? []).map((one, said) => {
        const message = typeof one === "string" ? { content: one } : one
        return {
          id: message.id ?? `${chat.id}-${said}`,
          conversationId: chat.id,
          role: message.role ?? ("user" as const),
          content: message.content,
          status: "done" as const,
          createdAt: message.at ?? at(chat, place) + 1 + said,
        }
      }),
    ),
  )
  globalThis.fetch = async () => json({})
}

export interface Animated {
  pane: string | null
  element: string
  keyframes: Keyframe[]
  options: KeyframeAnimationOptions
  held: string
  shown: string
  body: string
  /** What the animated element itself holds. */
  text: string
}

export function spyAnimate() {
  const asked: Animated[] = []
  const animate = HTMLElement.prototype.animate
  HTMLElement.prototype.animate = function (keyframes, options) {
    const panes = [...document.querySelectorAll('[data-slot="chat-pane"]')]
    const words = (held: boolean) =>
      panes
        .filter((pane) => pane.hasAttribute("inert") === held)
        .map((pane) => pane.textContent ?? "")
        .join("|")
    asked.push({
      pane: this.getAttribute("data-pane"),
      element: this.tagName.toLowerCase(),
      keyframes: Array.isArray(keyframes) ? (keyframes as Keyframe[]) : [],
      options: typeof options === "number" ? { duration: options } : (options ?? {}),
      held: words(true),
      shown: words(false),
      body: document.body.textContent ?? "",
      text: this.textContent ?? "",
    })
    return animate.call(this, keyframes, options)
  }
  return {
    asked,
    onPanes: () => asked.filter((one) => one.pane !== null),
    onScreen: () => asked.filter((one) => one.element === "main"),
    overHeld: () => asked.filter((one) => one.pane !== null && one.held !== ""),
    restore() {
      HTMLElement.prototype.animate = animate
    },
  }
}

export async function seedChat({
  id,
  projectId,
  messages = [],
  profile,
  settings = {},
}: {
  id: string
  projectId?: string
  messages?: Message[]
  profile: Profile
  settings?: Partial<Omit<Settings, "id">>
}) {
  await seedSettings(settings)
  await db.profiles.clear()
  await db.profiles.put(profile)
  await db.messages.clear()
  await db.conversations.clear()
  await db.mediaCache.clear()
  await db.conversations.put({
    id,
    profileId: profile.id,
    title: projectId ? "A session" : "A chat",
    hermesSessionId: `${id}-hermes`,
    projectId,
    createdAt: 1,
    updatedAt: 1,
    changedAt: 1,
  })
  await db.messages.bulkPut(messages.map((message) => ({ ...message, conversationId: id })))
}

export function mountAfk(
  config: { baseUrl: string; apiKey?: string },
  projectId: string,
  body: () => Promise<void>,
  { library }: { library?: boolean } = {},
) {
  return mount(
    <AfkPopup
      open
      onOpenChange={() => {}}
      config={config}
      projectId={projectId}
      library={library}
    />,
    body,
  )
}

export async function click(element: Element | null) {
  assert.ok(element, "the control is on screen")
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
  })
  await settle()
}

/**
 * A finger going down on a row, as a touch device sends it: what a held press starts from, and the one
 * gesture a phone has that a pointer cannot make. What the hold becomes is the screen's own timer.
 */
export async function pressDown(element: Element | null | undefined) {
  assert.ok(element, "the row is on screen")
  await act(async () => {
    element.dispatchEvent(
      new window.PointerEvent("pointerdown", {
        bubbles: true,
        pointerType: "touch",
        clientX: 1,
        clientY: 1,
      }),
    )
  })
}

/**
 * How long a wait is given by default. The screens poll on a four-second beat (`AGENT_WORK_MS`), so a
 * condition that only a poll can satisfy is entitled to more than one of them; the tier runs two
 * files at once and a shared runner can be slow, so a shorter budget failed on scheduling rather than
 * on behaviour — twelve seconds was spent before the app's own work had run, twice in one sweep. A
 * wait that never comes true still fails, just later.
 */
export const WAIT_MS = 20_000

export async function until(check: () => Promise<boolean>, what: string, ms = WAIT_MS) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.fail(`waited for ${what}`)
}

/** Escape, the way a pop-up closes, and the sheet `at` points at to be gone. */
export async function shutSheet(at: () => Element | null) {
  await act(async () => {
    at()?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    )
  })
  await until(async () => !at(), "the sheet shut")
}

/**
 * Fires the `ResizeObserver`s a screen is watching with, which a DOM without layout never does. With
 * `near`, only the observers watching that box (or a box inside or around it) report, so a test
 * measuring one part of a screen doesn't also wake the thread's own scroll maths.
 */
export async function resized(near?: string) {
  const observers = (
    globalThis as unknown as { __resizeObservers?: { watching: Element[]; report(): void }[] }
  ).__resizeObservers
  assert.ok(observers, "the harness records the observers a screen makes")
  const box = near ? document.querySelector(near) : null
  const watching = (one: Element) => !box || one === box || box.contains(one) || one.contains(box)
  await act(async () => {
    for (const observer of observers) {
      if (!observer.watching.length) continue
      if (!observer.watching.some(watching)) continue
      observer.report()
    }
  })
  await settle()
}

/**
 * Runs `body` as a reader who asked for no motion. The preference is flipped where the query is read,
 * not in `matchMedia`: a module keeps one list per query, so a stub swapped in afterwards is never
 * asked and the component would draw the moving version.
 */
export async function withReducedMotion(body: () => Promise<void>) {
  const flag = globalThis as unknown as { __reducedMotion?: boolean }
  const before = flag.__reducedMotion
  flag.__reducedMotion = true
  try {
    await body()
  } finally {
    flag.__reducedMotion = before
  }
}

/**
 * The refusals a screen says out loud, collected from the toasts it shows, and the share left clear
 * however the case ends — a case that threw halfway must not hand the next one a share to send.
 */
export async function withToasts(body: (said: string[]) => Promise<void>) {
  // Every tone, not only the error one: a screen may answer in passing as a note or a success, and a
  // case asserting "nothing was said" has to be able to hear those as well. The toaster fills `said`
  // as it goes, since a case can be waiting for the first thing said.
  const said: string[] = []
  const toaster = spyToaster(said)
  try {
    await body(said)
  } finally {
    toaster.restore()
    clearShare()
  }
}

/**
 * The notes a screen says in passing — the app's own word that something was kept, not a refusal —
 * collected from the toasts it shows. `withToasts` is the same for the refusals.
 */
export async function withNotes(body: (said: string[]) => Promise<void>) {
  const said: string[] = []
  // The one spy on the toaster, taken as the suite's own helper takes it: a toast is recorded
  // wherever the app says it, and the real toaster is put back even when the body throws.
  const toaster = spyToaster(said)
  try {
    await body(said)
  } finally {
    toaster.restore()
  }
}

/**
 * Records every landing a screen asks for (`scrollIntoView` with `block: "end"`), so a test can read
 * where it was sent. Restore it when the test is done.
 */
export function spyScrollIntoView() {
  const into: ScrollIntoViewOptions[] = []
  const scrolled = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = function (options?: boolean | ScrollIntoViewOptions) {
    if (typeof options === "object" && options?.block === "end") into.push(options)
  }
  return {
    /** The landings recorded so far, in the order they were asked for. */
    into,
    restore() {
      HTMLElement.prototype.scrollIntoView = scrolled
    },
  }
}

/**
 * jsdom has no tabs of its own, so a `window.open` stands in for the browser's effect: every URL a
 * screen hands the platform is recorded, in the order it asked, and `restore` puts the window back.
 */
export function spyOpen() {
  const real = window.open
  const opened: string[] = []
  window.open = ((url: string | URL) => {
    opened.push(String(url))
    return null
  }) as typeof window.open
  return {
    /** The URLs a tab was opened at, in the order they were asked for. */
    opened,
    restore() {
      window.open = real
    },
  }
}

export async function type(element: Element | null, value: string) {
  assert.ok(element, "the field is on screen")
  const prototype =
    element.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set
  await act(async () => {
    setter?.call(element, value)
    element.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

/** Leaves a field the way a thumb does: a focusout, which is the event React's `onBlur` answers. */
export async function leave(element: Element | null) {
  assert.ok(element, "the field is on screen")
  await act(async () => {
    element.dispatchEvent(new Event("focusout", { bubbles: true }))
  })
  await settle()
}

export const text = () => document.body.textContent ?? ""
/** An element's words as a row reads them: its text, whitespace collapsed to single spaces. */
export const wordsOf = (element: Element | null) =>
  (element?.textContent ?? "").replace(/\s+/g, " ").trim()
/**
 * Whether an element carries a class token exactly. Splitting on whitespace is the token boundary: a
 * regex for `flex-1` is also satisfied by `lg:flex-1`, and one for `px-4` by `-mx-4`. A DOM without
 * layout applies no stylesheet, so where a breakpoint's class is the rule, the class is what a case
 * can read.
 */
export const carries = (node: Element | null | undefined, token: string) =>
  (node?.getAttribute("class") ?? "").split(/\s+/).includes(token)
export const find = (selector: string) => document.querySelector(selector)
export const findAll = (selector: string) => [...document.querySelectorAll(selector)]
export const requests = () =>
  findAll('[data-chat-next] [data-message-id$="-u"] [data-slot="bubble-content"]').map(
    (one) => one.textContent ?? "",
  )
/**
 * The row a question card's pages scroll in, given the width and the scroll landing a browser gives
 * it: jsdom lays nothing out, so a card whose pages are read from `scrollLeft / clientWidth` pages
 * only when the test supplies both.
 */
export function pagesRow() {
  const row = find("[data-question-pages]") as HTMLElement
  Object.defineProperty(row, "clientWidth", { value: 320, configurable: true })
  row.scrollTo = ((options: ScrollToOptions) => {
    row.scrollLeft = Number(options.left ?? 0)
    row.dispatchEvent(new Event("scroll"))
  }) as typeof row.scrollTo
  return row
}
/**
 * Whether nothing on the screen matches a selector, as a boolean: a failed assertion handed the
 * element builds its diff by inspecting it, and a mounted element carries React's fiber graph, so
 * that diff walks the whole tree.
 */
export const missing = (selector: string) => find(selector) === null
/**
 * The card Main draws for a thread, by the thread it draws and never by the words on it: those are the
 * thread's own message, which a fixture can reword (ADR 0082).
 */
export const threadCard = (threadId: string) =>
  find(`[data-slot="thread-card"][data-thread="${threadId}"]`)
/**
 * A chat's flow as rows, in the order it draws them: the scroller's own children, never its spacer.
 * Messages, cards, Moved markers and compaction dividers are all rows of this one list.
 */
export function flowRows() {
  return [...(find('[data-slot="message-scroller-content"]')?.children ?? [])].filter(
    (row) => !row.hasAttribute("data-message-scroller-spacer"),
  )
}
export const findText = (selector: string, label: string) =>
  findAll(selector).find((one) => one.textContent?.includes(label)) ?? null
/** The console's verbose notes of one kind, watched while a body runs (`report.ts`'s channel). */
export function watchNotes(match: string) {
  const notes: string[] = []
  const original = console.debug
  console.debug = (...args: unknown[]) => {
    notes.push(args.map(String).join(" "))
    original(...args)
  }
  return {
    count: () => notes.filter((line) => line.includes(match)).length,
    stop: () => {
      console.debug = original
    },
  }
}
/** The one element a selector reaches whose `aria-label` is exactly this: a Gallery cell, a row. */
export const labelled = (selector: string, label: string) =>
  findAll(selector).find((one) => one.getAttribute("aria-label") === label) ?? null

/**
 * Asserts nothing on the screen matches a selector, failing with the caller's `message` — or, with
 * none, a sentence naming the selector. Never a control's words: those are `absentText`'s, and a
 * sentence read as a label is a search for a control nobody draws, which passes whatever is on
 * screen (#992).
 */
export function absent(selector: string, message?: string) {
  assert.ok(missing(selector), message ?? `nothing on the screen matches ${selector}`)
}

/**
 * Asserts no element matching a selector says `label` — in the words it shows, or the name it is
 * given where an icon carries no words (`aria-label`). The check for a row or a button by its own
 * words, where the words are what must not be drawn rather than what a failure says.
 */
export function absentText(selector: string, label: string) {
  const says = (one: Element) =>
    (one.textContent ?? "").includes(label) ||
    (one.getAttribute("aria-label") ?? "").includes(label)
  assert.ok(
    !findAll(selector).some(says),
    `nothing on the screen matches ${selector} reading "${label}"`,
  )
}

export const composerField = () =>
  find('textarea[aria-label="Message"]') as HTMLTextAreaElement | null

export async function sendFromComposer(text: string) {
  await until(() => Boolean(composerField()), "the app's composer is drawn")
  await type(composerField(), text)
  await click(find('button[aria-label="Send"]'))
}

export const slashOptions = () => findAll('[role="option"]').map((row) => row.textContent ?? "")
export const offersCommand = (name: string) => slashOptions().some((row) => row.startsWith(name))

/**
 * Files pasted into the composer's field, as a reader's clipboard hands them over: the app reads
 * `clipboardData`'s files and items, so a case gives it both. Nothing is sent.
 */
export async function paste(files: File[]) {
  const field = composerField()
  assert.ok(field, "the composer's field is on screen")
  const event = new Event("paste", { bubbles: true, cancelable: true })
  Object.defineProperty(event, "clipboardData", {
    value: { files, items: files.map((file) => ({ kind: "file", getAsFile: () => file })) },
  })
  await act(async () => {
    field.dispatchEvent(event)
  })
  await settle()
}

/** One Enter in the composer, answered with its event so a case can read `defaultPrevented`. */
export async function pressEnter(init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", {
    key: "Enter",
    bubbles: true,
    cancelable: true,
    ...init,
  })
  await act(async () => {
    composerField()?.dispatchEvent(event)
  })
  await settle()
  return event
}

/**
 * A pick: the bare Enter, which the slash menu takes and which the composer otherwise leaves to the
 * field. A case that means "send" presses `sendPress`; `pickPress` means the menu's key.
 */
export const pickPress = () => pressEnter()

/**
 * The send: Ctrl+Enter, which sends whichever way the device's Send on Enter switch is set. A bare
 * Enter only sends while that switch is on, so a case about sending must not rely on it.
 */
export const sendPress = () => pressEnter({ ctrlKey: true })

/** The address on screen, drawn beside the router so a test can read it without asking one. */
export const Path = () => <p data-path>{useLocation().pathname}</p>
export const path = () => find("[data-path]")?.textContent ?? ""

/**
 * The address on screen and the move that landed it, so a test reads a push from a replace. The query
 * is part of the address a screen reads, so it is drawn too: an address that means something by its
 * query (`?point=1`) is no different from one that doesn't.
 */
export const Nav = () => (
  <p data-nav>{`${useNavigationType()}:${useLocation().pathname}${useLocation().search}`}</p>
)
export const nav = () => find("[data-nav]")?.textContent ?? ""

/**
 * Puts the app's own history at `steps` deep and records the steps its `back()` is asked for, so a
 * screen's guard can be read without a browser history to walk. `restore()` puts both back.
 */
export function atDepth(steps: number) {
  const real = window.history.back.bind(window.history)
  const backs: number[] = []
  window.history.replaceState({ idx: steps, key: "test" }, "")
  window.history.back = () => void backs.push(steps)
  return {
    backs,
    restore() {
      window.history.back = real
      window.history.replaceState(null, "")
    },
  }
}

/**
 * A reply's work rows in the order drawn — the row that holds its calls and the thinking among them,
 * and the row a reply that only thought draws instead.
 */
export const workRows = () => findAll("[data-slot=tool-group]")

/** The one work row a reply that only thought draws. */
export function onlyWorkRow() {
  const found = workRows()
  assert.equal(found.length, 1, "one work row, once per reply")
  return found[0]
}

export const lineLabel = (line: Element) => line.textContent?.trim() ?? ""

/** Whether a live row says its own word, never one of the status line's (ADR 0070). */
export const saysThinking = (text: string) => text === THINKING_WORD

export const expanded = (line: Element) => line.getAttribute("aria-expanded")

export type Call = {
  method: string
  path: string
  body: Record<string, unknown> | null
  /** The host the ask went to, where a fake records it: two bots on one fake are told apart by this. */
  host?: string
}

export const DEFAULT_AFK_PROMPT =
  "# Work in checkpoints\n\nSmall slices of the issue, one at a time."

/** One request a faked host was sent, as its route read it. */
export interface HostAsk {
  host: string
  path: string
  search: string
  /** What a write posted, where it posted one. */
  body?: string
  authorization: string | null
}

/** The type the media route serves a suffix as: its own map, near enough for a test's fixture. */
const SERVED: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".html": "text/html",
}

/** One of the host's own keys, in the shape a bot's General page reads (the schema's own kinds). */
export type GeneralFieldFixture = {
  key: string
  kind: "boolean" | "select" | "number" | "list" | "string"
  section?: string
  options?: string[]
  searchable?: boolean
  restart?: boolean
}

/** What a bot's General page reads: the keys its file holds, the host's defaults, and the fields. */
export type GeneralFixture = {
  values?: Record<string, unknown>
  defaults?: Record<string, unknown>
  fields: GeneralFieldFixture[]
}

/**
 * A host's General page as most tests draw it: a key of each kind, one filed under a section of its
 * own, and the two keys the app draws outside the host's rows left out, as the host leaves them out.
 */
export const GENERAL: GeneralFixture = {
  fields: [
    { key: "toolsets", kind: "list" },
    { key: "max_concurrent_sessions", kind: "number", restart: true },
    { key: "session.terminal_continue", kind: "boolean", section: "session" },
    {
      key: "timezone",
      kind: "select",
      section: "session",
      options: ["", "UTC", "Europe/London"],
      searchable: true,
      restart: true,
    },
    { key: "updates.check", kind: "boolean", section: "updates" },
    {
      key: "updates.pre_update_backup",
      kind: "select",
      section: "updates",
      options: ["quick", "full", "off"],
    },
  ],
  values: { timezone: "Europe/London", "updates.check": false },
  defaults: {
    toolsets: ["hermes-cli"],
    max_concurrent_sessions: null,
    "session.terminal_continue": true,
    timezone: "",
    "updates.check": true,
    "updates.pre_update_backup": "quick",
  },
}

/**
 * A host's plugin as every media test reads it: `info` advertising `features` ("away" is a host that
 * never answered), and the media route answering a path's bytes as the type its suffix names, or
 * refusing it with `failure`'s status — 404 being a route that says it has no such file. Every
 * request is recorded, so a test can ask which paths were read and with which key.
 */
export function mediaHost({
  host = "",
  features = ["attachments", "media", "media_url"],
  version = null,
  fail = [],
  failure = 404,
  refusal,
  type,
  bytes: words,
  life = 600,
  namesLife = true,
  asked = [],
  general,
  config,
}: {
  /** The host whose URLs this answers; every host when it is left empty. */
  host?: string
  /** What `info` advertises, or "away" for a host that didn't answer at all. */
  features?: string[] | "away"
  /** The plugin version `info` names: null for a host that runs none, which is the default. */
  version?: string | null
  /** Path suffixes the media route refuses. */
  fail?: string[]
  /** The status a refused path is answered with. */
  failure?: number
  /** What a refusal says, where the host's own sentence is the point of the test. */
  refusal?: string
  /** What a path is served as, where it isn't the type its suffix names. */
  type?: (path: string) => string
  /** What a file's bytes are, where a case needs real words in it — a note's markdown. */
  bytes?: (path: string) => string
  /** How many seconds a minted URL is worth; a negative one is a URL that has already run out. */
  life?: number
  /** Whether the mint names a lifetime at all: a host from before `expires` names none. */
  namesLife?: boolean
  /** Requests recorded so far, so a second host keeps one count going. */
  asked?: HostAsk[]
  /** What a bot's General page reads, where a test draws the host's own settings. */
  general?: GeneralFixture
  /** Other config tabs this host carries, by the name its route uses (`browser`). */
  config?: Record<string, GeneralFixture>
} = {}) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : null
    const url = new URL(String(request ? request.url : input))
    if (host && !url.host.startsWith(host)) return json({})
    const sent = new Headers(init?.headers)
    asked.push({
      host: url.host,
      path: url.pathname,
      search: url.search,
      body: typeof init?.body === "string" ? init.body : undefined,
      authorization: sent.get("authorization") ?? request?.headers.get("authorization") ?? null,
    })
    const held = url.pathname.match(/\/plugins\/gots\/config\/([^/]+)$/)
    if (held) {
      const tab = held[1]
      const block = config?.[tab] ?? (tab === "general" ? general : undefined)
      return json({ object: "gots.config", config: block ?? null })
    }
    if (url.pathname.endsWith("/plugins/gots/general"))
      return json({ object: "gots.general", general: general ?? null })
    if (url.pathname.endsWith("/plugins/gots/info"))
      return features === "away" ? json({}, 503) : json({ name: "gots", features, version })
    if (url.pathname.endsWith("/plugins/gots/media/url")) {
      // The mint: a URL for one path, signed by the host and good for minutes. Nothing is read
      // into the app here — an <img> or a <video> draws from this URL itself.
      const path = String(JSON.parse(String(init?.body ?? "{}")).path ?? "")
      if (fail.some((suffix) => path.endsWith(suffix)))
        return json({ error: { message: refusal ?? "No such file." } }, failure)
      const served = type?.(path) ?? SERVED[path.slice(path.lastIndexOf(".")).toLowerCase()]
      const kind = served ?? "application/octet-stream"
      const media = `${url.origin}${url.pathname.replace(/\/url$/, "")}`
      return json({
        object: "gots.media_url",
        path,
        url: `${media}?path=${encodeURIComponent(path)}&token=mock-token`,
        ...(namesLife ? { expires: Math.floor(Date.now() / 1000) + life } : {}),
        type: kind,
        size: 12,
      })
    }
    if (url.pathname.endsWith("/plugins/gots/media")) {
      const path = url.searchParams.get("path") ?? ""
      if (fail.some((suffix) => path.endsWith(suffix)))
        return json({ error: { message: "No such file." } }, failure)
      const served = type?.(path) ?? SERVED[path.slice(path.lastIndexOf(".")).toLowerCase()]
      const kind = served ?? "application/octet-stream"
      return new Response(new Blob([words?.(path) ?? "bytes"], { type: kind }), {
        headers: { "content-type": kind },
      })
    }
    return json({})
  }) as typeof fetch
  return asked
}

/** How many times a faked host was asked for a route, or for one path within it. */
export const askedFor = (asked: HostAsk[], part: string) =>
  asked.filter((one) => `${one.path}${one.search}`.includes(part)).length

/** What a faked host was asked to sign a URL for, and the key it was asked with, in order. */
export const mediaAsks = (asked: HostAsk[]) =>
  asked
    .filter((one) => one.path.endsWith("/plugins/gots/media/url"))
    .map((one) => ({
      path: String(JSON.parse(one.body ?? "{}").path ?? ""),
      authorization: one.authorization,
    }))

/** The paths a faked host was asked to sign a URL for, in the order it was asked. */
export const mediaReads = (asked: HostAsk[]) => mediaAsks(asked).map((one) => one.path)

/** One hold as a test gives it: its number and title, and a stall where it has one. A host from
 * before this one still answers `stage`/`stage_name` on a hold; nothing reads them. */
export type HoldRow = {
  number: number
  repo?: string
  title?: string
  stage?: string | null
  stage_name?: string | null
  stalled?: string | null
}

/**
 * The account's prompt library as this device holds it, cleared and then seeded: entries go in with
 * their own clock, and no `prompt:` tombstone from an earlier test is left behind to fight them.
 */
export async function seedPrompts(
  entries: { id?: string; name: string; tags?: string[]; body: string; updatedAt?: number }[],
) {
  await db.prompts.clear()
  const tombstones = await db.tombstones.where("id").startsWith("prompt:").toArray()
  await db.tombstones.bulkDelete(tombstones.map((one) => one.id))
  await db.prompts.bulkPut(
    entries.map((entry, index) => ({
      id: entry.id ?? `e-${index + 1}`,
      name: entry.name,
      tags: entry.tags ?? [],
      body: entry.body,
      updatedAt: entry.updatedAt ?? index + 1,
    })),
  )
}

export function afkHost({
  projectId = "project-1",
  features = ["afk", "afk_switch", "afk_prompt"],
  prompt = DEFAULT_AFK_PROMPT,
  promptId = null,
  promptRefusal = null,
  holds = null,
  pickCount = null,
  pickRefusal = null,
  pickBudget = null,
  holdsHeld = null,
  budgetRefusal = null,
  usageThreshold = null,
  thresholdRefusal = null,
  thresholdAnswer,
  afkReadsRefused = 0,
  holdAfk = null,
  hostProvider = "anthropic",
  windows = null,
  deciding = null,
}: {
  projectId?: string
  features?: string[]
  prompt?: string
  /** The library entry the host says the Prompt was copied from; null is words typed here. */
  promptId?: string | null
  promptRefusal?: string | null
  /** The holds the host answers, oldest first; null is a host from before the pick count. */
  holds?: HoldRow[] | null
  /** The project's pick count; null is a host that answers none. */
  pickCount?: number | null
  /** What a pick count write is refused with, where the host refuses one. */
  pickRefusal?: string | null
  /** The bot's pick budget, 1–10, on both the project's read and the bot's own; null is a host from
   * before the budget, which answers its own default on the bot-level route. */
  pickBudget?: number | null
  /** How many tasks the bot holds now across its projects; null is a host that answers no count. */
  holdsHeld?: number | null
  /** What a pick budget write is refused with, where the host refuses one. */
  budgetRefusal?: string | null
  /**
   * The bot's usage threshold, 50–100; null is Off, which is what a bot with no limit answers. A write
   * lands on this unless `thresholdAnswer` says what the host really keeps instead.
   */
  usageThreshold?: number | null
  /** What a usage threshold write is refused with, where the host refuses one. */
  thresholdRefusal?: string | null
  /** What a threshold write answers with, where the host holds something other than what was asked. */
  thresholdAnswer?: number | null
  /** How many of its bot-level `afk` reads this host refuses before it answers. */
  afkReadsRefused?: number
  /** A bot-level read that waits on this before it answers, so a case can read the tab mid-retry. */
  holdAfk?: Promise<void> | null
  /** The provider the host reports as its main model, which is whose account the usage is read for. */
  hostProvider?: string
  /** The account's usage windows as the host answers them; null is a provider with no windows. */
  windows?: { label: string; usedPercent: number }[] | null
  /** The window the host judged deciding, or null where none does — a balance with room is capacity. */
  deciding?: { label: string; usedPercent: number } | null
} = {}) {
  const calls: Call[] = []
  let words = prompt
  // The entry the Prompt was copied from: a pick names one, a hand edit names none.
  let source = promptId
  // The holds as the wire spells them: the oldest first, each with the stage its session is in.
  const held =
    holds === null
      ? null
      : holds.map((hold) => ({
          repo: hold.repo ?? "owner/repo",
          number: hold.number,
          title: hold.title ?? `Task ${hold.number}`,
          url: `https://x/${hold.number}`,
          created_at: "2026-10-01T00:00:00Z",
          // A host from before this change still answers these on a hold; the app reads neither,
          // which is what `test-afk-picks` proves with a host that sends them.
          stage: hold.stage ?? null,
          stage_name: hold.stage_name ?? null,
          stalled: hold.stalled ?? null,
        }))
  let count = pickCount
  // The bot's own budget: what the host holds, the host's default where it holds none, and what a
  // write leaves it at.
  let budget = pickBudget
  // The bot's threshold, the same way: what the host holds, and what a write leaves it at.
  let threshold = usageThreshold
  const refuseAfk = refuseFirst(
    afkReadsRefused,
    "This bot's config.yaml can't be read right now.",
  )
  const botAnswer = () => ({
    object: "gots.afk.bot",
    pick_budget: budget ?? 5,
    usage_threshold: threshold,
    holds_held: holdsHeld ?? 0,
  })
  const answer = () => ({
    object: "gots.afk",
    project_id: projectId,
    on: true,
    reason: null,
    // The oldest hold is the task a host from before the pick count would name on its own.
    task:
      held === null
        ? { repo: "owner/repo", number: 338, title: "Pick a workflow", url: "https://x/338" }
        : (held[0] ?? null),
    ...(held === null ? {} : { holds: held }),
    ...(count === null ? {} : { pick_count: count }),
    ...(budget === null ? {} : { pick_budget: budget }),
    usage_threshold: threshold,
    ...(holdsHeld === null ? {} : { holds_held: holdsHeld }),
    refusal: null,
    prompt: words,
    // Null where the words are the project's own: a host from before the library answers none.
    prompt_id: source,
  })
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const method = (init?.method ?? "GET").toUpperCase()
    const body = init?.body ? JSON.parse(String(init.body)) : null
    calls.push({ method, path: url.pathname, body })
    if (url.pathname.endsWith("/plugins/gots/info")) return json({ name: "gots", features })
    // The host's main model, which is the account a pickup's first run spends: the Coding tab reads
    // the provider from here and asks the usage route for that account's windows.
    if (url.pathname.endsWith("/api/model/options"))
      return json({
        model: "test/model",
        provider: hostProvider,
        providers: [{ provider: hostProvider, authenticated: true, models: ["test/model"] }],
      })
    if (url.pathname.endsWith("/plugins/gots/usage"))
      return json({
        object: "gots.usage",
        provider: hostProvider,
        plan: null,
        windows: (windows ?? []).map((window) => ({
          label: window.label,
          used_percent: window.usedPercent,
          resets_at: null,
          detail: null,
          scope: "account",
        })),
        deciding: deciding
          ? {
              label: deciding.label,
              used_percent: deciding.usedPercent,
              resets_at: null,
              detail: null,
              scope: "account",
            }
          : null,
      })
    // The bot's own AFK route, beside the project's: no project segment, one write of its own.
    if (url.pathname.endsWith("/plugins/gots/afk")) {
      if (method === "GET") {
        const refusal = refuseAfk()
        if (refusal) return refusal
        await holdAfk
      }
      if (method === "POST" && typeof body?.pick_budget === "number") {
        if (budgetRefusal) return json({ error: { message: budgetRefusal } }, 400)
        budget = body.pick_budget
      }
      if (method === "POST" && "usage_threshold" in (body ?? {})) {
        if (thresholdRefusal) return json({ error: { message: thresholdRefusal } }, 400)
        threshold =
          thresholdAnswer !== undefined ? thresholdAnswer : (body.usage_threshold as number | null)
      }
      return json(botAnswer())
    }
    if (url.pathname.endsWith("/plugins/gots/skills"))
      return json({
        object: "list",
        data: [
          { name: "code-review", description: "Review a change.", category: "review" },
          { name: "plan", description: "Write a plan first.", category: null },
        ],
      })
    if (url.pathname.endsWith(`/projects/${projectId}/afk`) && method === "GET")
      return json(answer())
    if (url.pathname.endsWith(`/projects/${projectId}/afk`) && method === "POST") {
      if (typeof body?.prompt === "string") {
        if (promptRefusal) return json({ error: { message: promptRefusal } }, 400)
        words = body.prompt.trim() || DEFAULT_AFK_PROMPT
        // The source rides the words: a pick names the entry it copied, and a plain write clears it.
        source = typeof body.prompt_id === "string" ? body.prompt_id : null
      }
      // A pick count is a write of its own, and one the host refuses writes nothing.
      if (typeof body?.pick_count === "number") {
        if (pickRefusal) return json({ error: { message: pickRefusal } }, 400)
        count = body.pick_count
      }
      return json(answer())
    }
    if (url.pathname.endsWith(`/projects/${projectId}/tasks`))
      return json({ repos: [], ready: [], claimed: [], blocked: [] })
    return json({ error: { message: `No route for ${method} ${url.pathname}` } }, 404)
  }
  /**
   * What the host holds now: the words it answered and the entry those words were copied from (null
   * for the project's own).
   */
  const state = () => ({ words, source })
  return { calls, fetch, state }
}

export async function warmMarkdown() {
  await import("@/components/chat/markdown-renderer")
  await import("@/components/chat/markdown-renderer-html")
  await settle()
}

export async function mountMarkdown(element: React.ReactNode, body: () => Promise<void>) {
  await warmMarkdown()
  await mount(element, body)
}
