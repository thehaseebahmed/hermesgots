/**
 * Code with a real bot: the project sessions in their four bands, a waiting command answered from
 * its card, and a session opened with its own header, mode badge on + and direct lifecycle options.
 */
import assert from "node:assert/strict"
import test, { beforeEach } from "node:test"
import { act } from "react"
import { Toaster, toast } from "sonner"
import { BrowserRouter, MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router"

import { db, type Conversation, type Profile } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import { DEFAULT_PLACE_ORDER } from "@/lib/place-order"
import { moveNavigationPlace } from "@/lib/places-navigation"
import { BotHubScreen } from "@/screens/bot-hub"
import { DAY_PARTS, dayPartGreetings } from "@/lib/start-greeting"
import { absent, click, find, mount, settle, until } from "./component-kit"

const T = Date.now()
const profile = (base: string): Profile => ({
  id: "p1",
  name: "Hermes",
  baseUrl: `https://${base}.invalid/v1`,
  apiKey: "own",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
})
const session = (id: string, title: string, over: Partial<Conversation> = {}): Conversation => ({
  id,
  profileId: "p1",
  hermesSessionId: `s-${id}`,
  title,
  projectId: "gots",
  createdAt: T - 86_400_000 * 3,
  updatedAt: T - 60_000,
  changedAt: T - 60_000,
  ...over,
})

const PROJECTS = [
  {
    id: "gots",
    name: "Gots",
    created_at: (T - 86_400_000 * 30) / 1000,
    status: "ready",
    folders: [{ path: "/w/hermesgots", git: true, repo: "gotsfather/hermesgots", branch: "main" }],
  },
]

const main = () => find("main")?.textContent ?? ""
const button = (words: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === words) ?? null

beforeEach(() => globalThis.localStorage.clear())

async function pickProject(name: string) {
  await click(find('button[aria-label^="Project:"]'))
  await settle()
  const picker = find('[role="dialog"][aria-label="Select Project"]')
  const row = [...(picker?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent?.trim() === name,
  )
  await click(row ?? null)
  await settle()
  await until(() => !find('[role="dialog"][aria-label="Select Project"]'), "the picker closes")
}

const repoPills = () =>
  [...document.querySelectorAll('ul[aria-label="Repositories"] button')].map((b) => ({
    name: b.textContent?.trim() ?? "",
    on: b.getAttribute("aria-pressed") === "true",
  }))

function host(
  features: string[],
  projects: unknown[],
  wrote: { url: string; body: unknown }[],
  rows: unknown[] | ((offset: number) => unknown[]) = [],
  ended: Record<string, number> = {},
  /** More of the `/info` answer, such as a Gots CLI host's `runtime`. */
  info: Record<string, unknown> = {},
) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    if (/^\/dictation\/[^/]+\/piece\?/.test(path)) return new Response(JSON.stringify({ ok: true }))
    if (/^\/dictation\/[^/]+\/confirm$/.test(path))
      return new Response(
        JSON.stringify({ text: "turn the heating down", heard: "turn the heating down", ms: 900 }),
      )
    if (init?.method === "POST" || init?.body) {
      wrote.push({ url: path, body: JSON.parse(String(init?.body ?? "{}")) })
      return new Response(JSON.stringify({ ok: true }))
    }
    if (path === "/info")
      return new Response(JSON.stringify({ features, dictation: { ready: true }, ...info }))
    if (path === "/projects") return new Response(JSON.stringify({ projects }))
    if (path === "/runs/live")
      return new Response(
        JSON.stringify({
          sessions: { "s-run": "running", "s-ask": "waiting_for_approval" },
          waiting: { "s-ask": { kind: "approval", command: "npm install" } },
          ended,
        }),
      )
    if (path.startsWith("/prs?"))
      return new Response(
        JSON.stringify({
          prs: {
            "s-ready": [
              {
                repo: "gotsfather/hermesgots",
                number: 212,
                title: "Roster on tablet",
                state: "open",
                checks: "success",
                url: "https://github.com/thehaseebahmed/hermesgots/pull/212",
              },
            ],
          },
        }),
      )
    if (/^\/api\/sessions\/[^/]+\/messages$/.test(path)) {
      const offset = Number(new URL(url).searchParams.get("offset") ?? 0)
      const data = typeof rows === "function" ? rows(offset) : rows
      return new Response(JSON.stringify({ data }))
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
}

const FEATURES = ["projects", "prs_batch", "sessions", "todos", "session_merge"]

async function onCode(body: () => Promise<void>, path = "/bot/p1/code", toasts = false) {
  await mount(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
      {toasts && <Toaster />}
    </MemoryRouter>,
    body,
  )
}

function Address() { return <output data-address>{useLocation().pathname}</output> }

function BackStep() {
  const navigate = useNavigate()
  return (
    <button type="button" data-step-back onClick={() => navigate(-1)}>
      Back
    </button>
  )
}

test("Code in the sidebar leaves New code session for the Code board", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  try {
    await db.conversations.clear()
    await db.profiles.put(profile("leave-code-new"))
    const run = () =>
      mount(
        <MemoryRouter initialEntries={["/bot/p1/code/new"]}>
          <Routes><Route path="/bot/:botId/*" element={<><Address /><BotHubScreen /></>} /></Routes>
        </MemoryRouter>,
        async () => {
          await until(() => Boolean(find('textarea[aria-label="Start a code session"]')), "the blank start draws")
          await click(find('nav[aria-label="Places"] button[aria-label^="More"]'))
          await click(find('[data-more-place="code"]'))
          await until(() => find('[data-address]')?.textContent === "/bot/p1/code", "Code lands on its board")
          assert.doesNotMatch(find('[data-thread-head]')?.textContent ?? "", /New code session/)
          assert.ok(find("main h1"), "the board is drawn, not the blank start")
        },
      )
    await onDesktop(run)
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

for (const wide of [false, true]) {
  test(`sidebar New code session opens a blank start and keeps its mode on first send (${wide ? "wide" : "phone"})`, async () => {
    const realFetch = globalThis.fetch
    const wrote: { url: string; body: unknown }[] = []
    globalThis.fetch = host(FEATURES, PROJECTS, wrote)
    try {
      await db.conversations.clear()
      await db.profiles.put(profile(wide ? "sidebar-code-wide" : "sidebar-code-phone"))
      const check = async () => {
        await until(() => Boolean(find(wide ? 'button[aria-label="New thread or code session"]' : 'button[aria-label="Menu"]')), "hub loads")
        if (!wide) await click(find('button[aria-label="Menu"]'))
        await click(find('button[aria-label="New thread or code session"]'))
        const popup = find(`[role="${wide ? "menu" : "dialog"}"][aria-label="New"]`)
        assert.ok(popup)
        if (!wide) assert.equal(find('aside[aria-label="Menu"]')?.contains(popup), false, "the sheet is outside the drawer's popup")
        const row = [...popup.querySelectorAll('button, [role="menuitem"]')].find((one) => one.textContent?.trim() === "New code session")
        await click(row ?? null)
        await until(() => find('[data-address]')?.textContent === "/bot/p1/code/new", "a dedicated address, not the Threads page")
        await until(() => Boolean(find('textarea[aria-label="Start a code session"]')), "the start composer")
        assert.equal(find('[data-thread-head]'), null, "the blank start draws no header")
        assert.ok(
          DAY_PARTS.some((part) => dayPartGreetings(part).includes(find("main h1")?.textContent ?? "")),
          "the body greets from the day's variations",
        )
        assert.equal(await db.conversations.count(), 0)
        assert.equal(find('[role="radio"]'), null)
        await click(find('button[aria-label^="Add a photo"]'))
        await click(find('[role="tab"]'))
        await act(async () => {
          find('[role="dialog"][aria-label="Add to your message"]')?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
        })
        await until(() => !find('[role="dialog"][aria-label="Add to your message"]'), "the add menu closes")
        await act(async () => {
          const box = find("textarea")
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, "Build a quieter sidebar")
          box?.dispatchEvent(new Event("input", { bubbles: true }))
        })
        await click(find('form button[type="submit"]'))
        await until(() => wrote.some((one) => one.url.endsWith("/workspace")), "the first send starts the worktree")
        const made = (await db.conversations.toArray())[0]
        assert.equal(made.projectId, "gots")
        assert.equal(made.mode, "plan", "hub carries the shared composer's mode")
        const started = wrote.find((one) => one.url.endsWith("/workspace"))
        if (!started) throw new Error("the host got the worktree start")
        assert.equal((started.body as { mode?: string }).mode, "plan")
      }
      const screen = <><Address /><BotHubScreen /></>
      const run = () => mount(<MemoryRouter initialEntries={["/bot/p1/chat"]}><Routes><Route path="/bot/:botId/*" element={screen} /></Routes></MemoryRouter>, check)
      if (wide) await onDesktop(run)
      else await run()
    } finally {
      globalThis.fetch = realFetch
      await db.conversations.clear()
      await db.profiles.clear()
    }
  })
}

test("the New code session mic records in its box instead of opening New session", async () => {
  const realFetch = globalThis.fetch
  const wrote: { url: string; body: unknown }[] = []
  const realMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices")
  const realRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder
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
  globalThis.fetch = host(FEATURES, PROJECTS, wrote)
  try {
    await db.conversations.clear()
    await db.profiles.put(profile("new-code-mic"))
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/code/new"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<><Address /><BotHubScreen /></>} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find('textarea[aria-label="Start a code session"]')), "the blank start draws")
        await until(() => Boolean(find('button[aria-label="Project: Gots"]')), "the project list settles")
        await click(find('button[aria-label="Talk"]'))
        await settle()
        const bar = () => find('[role="group"][aria-label="Talking to the bot"]')
        assert.ok(bar(), "the voice bar takes the box's place on the New code session screen")
        assert.equal(
          find("[data-address]")?.textContent,
          "/bot/p1/code/new",
          "Talk keeps the New code session screen",
        )
        assert.equal(find("[data-thread-head]"), null, "the start still wears no header")
        const inBar = (label: string) => bar()?.querySelector(`[aria-label="${label}"]`) ?? null
        await click(inBar("Stop"))
        await settle()
        assert.equal(bar(), null, "the box comes back")
        assert.equal(
          (find('textarea[aria-label="Start a code session"]') as HTMLTextAreaElement).value,
          "turn the heating down",
          "Stop puts the host's words in the New code session box",
        )
        await act(async () => {
          const box = find('textarea[aria-label="Start a code session"]')
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, "")
          box?.dispatchEvent(new Event("input", { bubbles: true }))
        })
        await click(find('button[aria-label="Talk"]'))
        await settle()
        await click(bar()?.querySelector('[aria-label="Send"]') ?? null)
        await settle()
        await settle()
        await settle()
        const made = (await db.conversations.toArray())[0]
        assert.ok(made, "the voice Send makes the session")
        assert.equal(made.projectId, "gots")
        assert.equal(made.mode, "auto")
        assert.ok(wrote.some((one) => one.url.endsWith("/workspace")), "the host starts its worktree")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    if (realMedia) Object.defineProperty(navigator, "mediaDevices", realMedia)
    else delete (navigator as { mediaDevices?: unknown }).mediaDevices
    ;(globalThis as { MediaRecorder?: unknown }).MediaRecorder = realRecorder
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("Back from a session started on New code session returns to Main chat", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  try {
    for (const wide of [false, true]) {
      await db.conversations.clear()
      await db.profiles.clear()
      await db.profiles.put(profile(`code-back-${wide ? "wide" : "phone"}`))
      const check = async () => {
        await until(
          () => Boolean(find(wide ? 'button[aria-label="New thread or code session"]' : 'button[aria-label="Menu"]')),
          "hub loads",
        )
        if (!wide) await click(find('button[aria-label="Menu"]'))
        await click(find('button[aria-label="New thread or code session"]'))
        const popup = find(`[role="${wide ? "menu" : "dialog"}"][aria-label="New"]`)
        assert.ok(popup, "the New menu opens")
        const row = [...popup!.querySelectorAll("button, [role=menuitem]")].find(
          (one) => one.textContent?.trim() === "New code session",
        )
        await click(row ?? null)
        await until(() => find("[data-address]")?.textContent === "/bot/p1/code/new", "the blank New code session page")
        await until(() => Boolean(find('textarea[aria-label="Start a code session"]')), "the code composer")
        await act(async () => {
          const box = find("textarea")
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
            box,
            "Build a quieter sidebar",
          )
          box?.dispatchEvent(new Event("input", { bubbles: true }))
        })
        await click(find('form button[type="submit"]'))
        await until(() => {
          const at = find("[data-address]")?.textContent ?? ""
          return at.startsWith("/bot/p1/threads/") && at !== "/bot/p1/threads/new"
        }, "the new session's address")
        const back = [...document.querySelectorAll("button")].find((one) =>
          (one.getAttribute("aria-label") ?? "").startsWith("Back to"),
        )
        const label = back?.getAttribute("aria-label")
        await click(back ?? null)
        await settle()
        assert.equal(
          find("[data-address]")?.textContent,
          "/bot/p1/chat",
          "Back from the new session returns to where the blank New code session page stood, not to that page",
        )
        assert.equal(label, "Back to Main chat", "the session header names Main chat")
      }
      const screen = (
        <>
          <Address />
          <BotHubScreen />
        </>
      )
      const run = () =>
        mount(
          <MemoryRouter initialEntries={["/bot/p1/chat"]}>
            <Routes>
              <Route path="/bot/:botId/*" element={screen} />
            </Routes>
          </MemoryRouter>,
          check,
        )
      if (wide) await onDesktop(run)
      else await run()
      globalThis.localStorage.clear()
    }
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
    globalThis.localStorage.clear()
  }
})

test("a pinned Code board draws the code composer above the places row and no New code session FAB", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  try {
    await db.conversations.clear()
    await db.profiles.put(profile("code-pinned"))
    await saveSettings({ placeOrder: moveNavigationPlace(DEFAULT_PLACE_ORDER, "code", 2) })
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/code"]}>
        <Routes><Route path="/bot/:botId/*" element={<BotHubScreen />} /></Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find(CODE_BOX)), "the board code composer draws")
        const row = find('nav[aria-label="Places"]')
        if (!row) throw new Error("the places row draws when Code is pinned to it")
        assert.equal(
          find('button[aria-label="New code session"]'),
          null,
          "no New code session FAB on the board",
        )
        const form = find(CODE_BOX)?.closest("form")
        if (!form) throw new Error("the composer sits in a box")
        assert.ok(
          form.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING,
          "the composer stands above the places row",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.settings.clear()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

/** What a Gots CLI host running Claude Code advertises (`cli/src/api/app.ts`). */
const CLI_FEATURES = [
  "sync_host",
  "profiles_list",
  "chats",
  "read_sync",
  "draft_text",
  "projects",
  "sessions",
  "closes",
  "cron_runs",
  "routine_edit",
  "skills",
  "skills_view",
]

test("a Gots CLI host's Code board draws its composer, and New code session draws its box", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(CLI_FEATURES, PROJECTS, [])
  try {
    await db.conversations.clear()
    await db.profiles.put(profile("code-cli"))
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/code"]}>
        <Routes><Route path="/bot/:botId/*" element={<><Address /><BotHubScreen /></>} /></Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find(CODE_BOX)), "the board composer draws")
        await click(find(CODE_BOX))
        await until(
          () => find("[data-address]")?.textContent === "/bot/p1/code/new",
          "the blank New code session opens",
        )
        await until(() => Boolean(find(CODE_BOX)), "the blank composer draws")
        assert.ok(
          !/to start a code session/.test(document.body.textContent ?? ""),
          "no update notice in place of the start",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

for (const [kind, info, words] of [
  ["Hermes", {}, "Update the Gots plugin on"],
  ["Gots CLI", { runtime: "claude" }, "Update gots on"],
] as const) {
  test(`a ${kind} host without session workspaces says what to update on New code session`, async () => {
    const realFetch = globalThis.fetch
    globalThis.fetch = host(["projects", "closes"], PROJECTS, [], [], {}, info)
    try {
      await db.conversations.clear()
      await db.profiles.put(profile(`code-old-${kind === "Hermes" ? "hermes" : "cli"}`))
      await onCode(async () => {
        await until(
          () => (document.body.textContent ?? "").includes(words),
          `the notice says ${words}`,
        )
        assert.match(document.body.textContent ?? "", /to start a code session\./)
        assert.equal(find(CODE_BOX), null, "no box that couldn't start a session")
      }, "/bot/p1/code/new")
    } finally {
      globalThis.fetch = realFetch
      await db.conversations.clear()
      await db.profiles.clear()
    }
  })
}

test("a blank New code session draws only a Back button that returns to its opener", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  try {
    for (const wide of [false, true]) {
      await db.conversations.clear()
      await db.profiles.clear()
      await db.profiles.put(profile(`code-new-back-${wide ? "wide" : "phone"}`))
      const check = async () => {
        await until(() => Boolean(find(CODE_BOX)), "the board composer draws")
        await click(find(CODE_BOX))
        await until(
          () => find("[data-address]")?.textContent === "/bot/p1/code/new",
          "the blank New code session opens",
        )
        await until(() => Boolean(find(CODE_BOX)), "the blank composer draws")
        assert.equal(
          document.activeElement,
          find(CODE_BOX),
          "the blank New code session puts the cursor in its composer",
        )
        const back = find('button[aria-label="Back to Code"]')
        if (!back) throw new Error("the blank New code session draws a Back button to its opener")
        assert.equal(
          find("[data-thread-head]"),
          null,
          "the blank New code session still draws no title header",
        )
        assert.equal(
          document.querySelectorAll('button[aria-label^="Back to"]').length,
          1,
          "the Back button stands alone",
        )
        await click(back)
        await until(
          () => find("[data-address]")?.textContent === "/bot/p1/code",
          "Back returns to the Code board",
        )
      }
      const screen = <><Address /><BotHubScreen /></>
      const run = () =>
        mount(
          <MemoryRouter initialEntries={["/bot/p1/code"]}>
            <Routes><Route path="/bot/:botId/*" element={screen} /></Routes>
          </MemoryRouter>,
          check,
        )
      if (wide) await onDesktop(run)
      else await run()
      globalThis.localStorage.clear()
    }
  } finally {
    globalThis.fetch = realFetch
    await db.settings.clear()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("clicking the board composer carries the whole code draft to /code/new and back", async () => {
  const realFetch = globalThis.fetch
  const wrote: { url: string; body: unknown }[] = []
  const projects = [
    {
      id: "gots",
      name: "Gots",
      created_at: (T - 86_400_000 * 30) / 1000,
      status: "ready",
      folders: [{ path: "/w/hermesgots", git: true, repo: "gotsfather/hermesgots", branch: "main" }],
    },
    {
      id: "website",
      name: "Website",
      created_at: (T - 86_400_000 * 20) / 1000,
      status: "ready",
      folders: [
        { path: "/w/alpha", git: true, repo: "gotsfather/alpha", branch: "main" },
        { path: "/w/beta", git: true, repo: "gotsfather/beta", branch: "main" },
      ],
    },
  ]
  globalThis.fetch = host(FEATURES, projects, wrote)
  try {
    for (const wide of [false, true]) {
      wrote.length = 0
      await db.conversations.clear()
      await db.profiles.clear()
      await db.profiles.put(profile(`code-draft-${wide ? "wide" : "phone"}`))
      const check = async () => {
        const box = () => find(CODE_BOX) as HTMLTextAreaElement | null
        const typeWords = async (words: string) => {
          const field = box()
          if (!field) throw new Error("the code composer draws")
          await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
              field,
              words,
            )
            field.dispatchEvent(new Event("input", { bubbles: true }))
          })
        }
        await until(() => Boolean(box()), "the board composer draws")
        if (!wide) {
          assert.equal(find('button[aria-label^="Project:"]'), null, "the phone launcher hides context")
          await click(box())
        }
        await until(() => Boolean(find('button[aria-label^="Project:"]')), "the full project's chip draws")
        await typeWords("Build a quieter sidebar")
        await click(find('button[aria-label^="Project:"]'))
        const picker = () =>
          find('[role="dialog"][aria-label="Select Project"], [role="menu"][aria-label="Select Project"]')
        await until(() => Boolean(picker()), "the project picker opens")
        const website = [
          ...(picker()?.querySelectorAll('button, [role="menuitem"]') ?? []),
        ].find((one) => one.textContent?.trim() === "Website")
        await click(website ?? null)
        await until(
          () => Boolean(find('button[aria-label="Project: Website"]')),
          "the chip names Website",
        )
        await click(find('button[aria-label^="Add a photo"]'))
        await until(
          () => Boolean(find('[role="dialog"][aria-label="Add to your message"]')),
          "the add sheet opens",
        )
        const input = find('input[type="file"]')
        if (!input) throw new Error("the add sheet offers files")
        const file = new File(["sidebar change"], "request.txt", { type: "text/plain" })
        await act(async () => {
          Object.defineProperty(input, "files", { configurable: true, value: [file] })
          input.dispatchEvent(new Event("change", { bubbles: true }))
        })
        await until(
          () => Boolean(find('button[aria-label="Remove request.txt"]')),
          "the file is staged",
        )
        await click(find('button[aria-label^="Add a photo"]'))
        await until(
          () => Boolean(find('[role="dialog"][aria-label="Add to your message"]')),
          "the add sheet opens for the mode",
        )
        const plan = [
          ...document.querySelectorAll('[role="tablist"][aria-label="Mode"] [role="tab"]'),
        ].find((one) => one.textContent === "Plan")
        await click(plan ?? null)
        await act(async () => {
          find('[role="dialog"][aria-label="Add to your message"]')?.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
          )
        })
        await until(
          () =>
            find('button[aria-label^="Add a photo"]')
              ?.getAttribute("aria-label")
              ?.endsWith("Mode: Plan") === true,
          "the mode badge takes Plan",
        )
        const draft = box()?.value
        if (wide) await click(box())
        await until(
          () => find("[data-address]")?.textContent === "/bot/p1/code/new",
          "clicking the composer opens the full New code session page",
        )
        await until(() => Boolean(find('ul[aria-label="Repositories"]')), "the repositories draw")
        assert.equal(box()?.value, draft, "the words keep on the full page")
        assert.ok(find('button[aria-label="Project: Website"]'), "the picked project keeps")
        assert.equal(
          find('button[aria-label^="Add a photo"]')?.getAttribute("aria-label"),
          "Add a photo, file or skill. Mode: Plan",
          "the mode keeps",
        )
        assert.ok(find('button[aria-label="Remove request.txt"]'), "the staged file keeps")
        const pills = () =>
          [...document.querySelectorAll('ul[aria-label="Repositories"] button')] as HTMLElement[]
        assert.deepEqual(
          pills().map((one) => one.getAttribute("aria-pressed")),
          ["true", "true"],
          "every Website repository starts chosen",
        )
        await click(pills()[0])
        assert.equal(pills()[0]?.getAttribute("aria-pressed"), "false", "a tap switches alpha off")
        await click(find("[data-step-back]"))
        await until(
          () => find("[data-address]")?.textContent === "/bot/p1/code",
          "back returns to the Code board",
        )
        await until(() => Boolean(box()), "the board composer draws again")
        assert.equal(box()?.value, draft, "the words come back to the board")
        if (wide) assert.ok(find('button[aria-label="Project: Website"]'), "the picked project comes back")
        else assert.equal(find('button[aria-label="Project: Website"]'), null, "phone context stays hidden")
        assert.equal(
          find('button[aria-label^="Add a photo"]')?.getAttribute("aria-label"),
          "Add a photo, file or skill. Mode: Plan",
          "the mode comes back",
        )
        if (wide) assert.ok(find('button[aria-label="Remove request.txt"]'), "the staged file comes back")
        else assert.ok(find('[aria-label="1 file attached"]'))
        await click(box())
        await until(
          () => Boolean(find('ul[aria-label="Repositories"]')),
          "the full page opens again",
        )
        assert.ok(find('button[aria-label="Project: Website"]'), "the picked project is restored")
        assert.ok(find('button[aria-label="Remove request.txt"]'), "the staged attachment is restored")
        assert.deepEqual(
          [...document.querySelectorAll('ul[aria-label="Repositories"] button')].map((one) =>
            one.getAttribute("aria-pressed"),
          ),
          ["false", "true"],
          "the chosen repository subset keeps",
        )
        await click(find("[data-step-back]"))
        await until(() => Boolean(box()), "the board composer draws for the send")
        await act(async () => {
          find("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
        })
        if (!wide) {
          await until(() => find("[data-address]")?.textContent === "/bot/p1/code/new", "review opens the original full writer")
          assert.equal(wrote.some((one) => one.url.endsWith("/workspace")), false, "review never starts a workspace")
          await act(async () => find("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })))
        }
        await until(
          () => wrote.some((one) => one.url.endsWith("/workspace")),
          "the explicit send starts the worktree",
        )
        const made = (await db.conversations.toArray())[0]
        assert.deepEqual(made.startRepos, ["/w/beta"], "the board send keeps the repository subset")
        const started = wrote.find((one) => one.url.endsWith("/workspace"))
        const body = (started?.body ?? {}) as { project_id?: string; repos?: string[] }
        assert.equal(body.project_id, "website")
        assert.deepEqual(body.repos, ["/w/beta"], "the host is asked for the picked folder alone")
      }
      const screen = (
        <>
          <Address />
          <BackStep />
          <BotHubScreen />
        </>
      )
      const run = () =>
        mount(
          <MemoryRouter initialEntries={["/bot/p1/code"]}>
            <Routes>
              <Route path="/bot/:botId/*" element={screen} />
            </Routes>
          </MemoryRouter>,
          check,
        )
      if (wide) await onDesktop(run)
      else await run()
      globalThis.localStorage.clear()
    }
  } finally {
    globalThis.fetch = realFetch
    await db.settings.clear()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("the phone board's + opens New code session with its + menu open there", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  try {
    await db.conversations.clear()
    await db.profiles.clear()
    await db.profiles.put(profile("code-plus"))
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/code"]}>
        <Routes>
          <Route
            path="/bot/:botId/*"
            element={
              <>
                <Address />
                <BotHubScreen />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find(CODE_BOX)), "the board's row draws")
        assert.equal(find('[role="dialog"][aria-label="Add to your message"]'), null)
        await click(find('button[aria-label^="Add a photo"]'))
        await until(
          () => find("[data-address]")?.textContent === "/bot/p1/code/new",
          "the row's + opens the New code session page",
        )
        await until(
          () => Boolean(find('[role="dialog"][aria-label="Add to your message"]')),
          "its + menu opens there",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("the board composer opens /code/new on click and draws no repository icon", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  try {
    for (const wide of [false, true]) {
      await db.conversations.clear()
      await db.profiles.clear()
      await db.profiles.put(profile(`code-pill-${wide ? "wide" : "phone"}`))
      const check = async () => {
        await until(() => Boolean(find(CODE_BOX)), "the board code composer draws")
        assert.equal(
          find('button[aria-label="Choose repositories"]'),
          null,
          "the board composer draws no repository icon",
        )
        await click(find(CODE_BOX))
        await until(
          () => find("[data-address]")?.textContent === "/bot/p1/code/new",
          "clicking the composer opens the full New code session page",
        )
        await until(() => Boolean(find(CODE_BOX)), "the full page composer draws")
        assert.equal(
          find('button[aria-label="Choose repositories"]'),
          null,
          "the full page draws no repository icon",
        )
        assert.equal(
          document.activeElement,
          find(CODE_BOX),
          "the full page composer takes focus",
        )
        assert.ok(find('ul[aria-label="Repositories"]'), "the full page lists repositories")
      }
      const screen = <><Address /><BotHubScreen /></>
      const run = () =>
        mount(
          <MemoryRouter initialEntries={["/bot/p1/code"]}>
            <Routes><Route path="/bot/:botId/*" element={screen} /></Routes>
          </MemoryRouter>,
          check,
        )
      if (wide) await onDesktop(run)
      else await run()
      globalThis.localStorage.clear()
    }
  } finally {
    globalThis.fetch = realFetch
    await db.settings.clear()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a compact Code launch must review the original repository scope before sending", async () => {
  const realFetch = globalThis.fetch
  const wrote: { url: string; body: unknown }[] = []
  globalThis.fetch = host(FEATURES, PROJECTS, wrote)
  try {
    await db.conversations.clear()
    await db.profiles.put(profile("board-send-default"))
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/code"]}>
        <Routes><Route path="/bot/:botId/*" element={<BotHubScreen />} /></Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find(CODE_BOX)), "the board composer draws")
        await click(find(CODE_BOX))
        await until(() => Boolean(find('button[aria-label="Project: Gots"]')), "the existing full writer draws")
        await act(async () => {
          const box = find(CODE_BOX)
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
            box,
            "Build it",
          )
          box?.dispatchEvent(new Event("input", { bubbles: true }))
        })
        await click(find('form button[type="submit"]'))
        await until(
          () => wrote.some((one) => one.url.endsWith("/workspace")),
          "the board send starts the worktree",
        )
        const made = (await db.conversations.toArray())[0]
        assert.equal(made?.projectId, "gots")
        assert.deepEqual(made?.startRepos, ["/w/hermesgots"], "the full writer records its confirmed repository scope")
        const started = wrote.find((one) => one.url.endsWith("/workspace"))
        const body = (started?.body ?? {}) as { repos?: string[] }
        assert.deepEqual(body.repos, ["/w/hermesgots"], "the host uses the reviewed repository")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a board send stays held when the full page leaves every repository off", async () => {
  const realFetch = globalThis.fetch
  const wrote: { url: string; body: unknown }[] = []
  globalThis.fetch = host(FEATURES, PROJECTS, wrote)
  try {
    await db.conversations.clear()
    await db.profiles.put(profile("board-send-none"))
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/code"]}>
        <Routes>
          <Route
            path="/bot/:botId/*"
            element={<><Address /><BackStep /><BotHubScreen /></>}
          />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find(CODE_BOX)), "the board composer draws")
        await click(find(CODE_BOX))
        await until(() => Boolean(find('ul[aria-label="Repositories"]')), "the full page draws")
        const repo = find('ul[aria-label="Repositories"] button')
        await click(repo)
        await click(find("[data-step-back]"))
        await until(() => Boolean(find(CODE_BOX)), "the board composer draws again")
        await act(async () => {
          const box = find(CODE_BOX)
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
            box,
            "Build it",
          )
          box?.dispatchEvent(new Event("input", { bubbles: true }))
        })
        await click(find('form button[type="submit"]'))
        await settle()
        assert.equal(
          wrote.some((one) => one.url.endsWith("/workspace")),
          false,
          "no workspace runs with every repository off",
        )
        assert.equal(await db.conversations.count(), 0, "no session starts")
        assert.equal(
          (find(CODE_BOX) as HTMLTextAreaElement).value,
          "Build it",
          "the words stay in the box",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

for (const wide of [false, true]) {
  test(`Code home draws the shared code composer on every width (${wide ? "wide" : "phone"})`, async () => {
    const realFetch = globalThis.fetch
    globalThis.fetch = host(FEATURES, PROJECTS, [])
    try {
      await db.conversations.clear()
      await db.profiles.put(profile(wide ? "code-box-wide" : "code-box-phone"))
      const check = async () => {
        await until(() => Boolean(find(CODE_BOX)), "the Code board composer draws")
        assert.equal(
          find('button[aria-label="New code session"]'),
          null,
          "no New code session FAB on the board",
        )
        if (!wide) {
          assert.equal(find('button[aria-label^="Project:"]'), null)
          assert.equal(find(CODE_BOX)?.getAttribute("inputmode"), "none")
          await click(find(CODE_BOX))
        }
        await until(
          () => Boolean(find('button[aria-label="Project: Gots"]')),
          "the project list settles",
        )
        assert.equal(find('[role="radio"]'), null, "code type is fixed and hidden")
        assert.ok(
          find('button[aria-label="Add a photo, file or skill. Mode: Auto"]'),
          "same default mode as Threads",
        )
        assert.equal(find('[data-thread-head]'), null, "no thread header on the board")
      }
      const screen = <><Address /><BotHubScreen /></>
      const run = () =>
        mount(
          <MemoryRouter initialEntries={["/bot/p1/code"]}>
            <Routes><Route path="/bot/:botId/*" element={screen} /></Routes>
          </MemoryRouter>,
          check,
        )
      if (wide) await onDesktop(run)
      else await run()
    } finally {
      globalThis.fetch = realFetch
      await db.conversations.clear()
      await db.profiles.clear()
    }
  })
}

test("/bot/p1/code/new uses the Threads composer with only its project target", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  try {
    await db.conversations.clear()
    await db.profiles.put(profile("code-new"))
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/code/new"]}>
        <Routes><Route path="/bot/:botId/*" element={<BotHubScreen />} /></Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find(CODE_BOX)), "the shared code composer")
        await until(() => Boolean(find('button[aria-label="Project: Gots"]')), "the project list settles")
        assert.equal(find('[role="radio"]'), null, "code type is fixed and hidden")
        assert.ok(find('button[aria-label="Add a photo, file or skill. Mode: Auto"]'), "same default mode as Threads")
        await click(find('button[aria-label^="Add a photo"]'))
        assert.match(find('[role="dialog"][aria-label="Add to your message"]')?.textContent ?? "", /Skills and commands.*Point at a thread or a bot/, "same add sheet, including skills and mentions")
        assert.equal(find('[data-thread-head]'), null, "the blank start draws no header")
        assert.ok(
          DAY_PARTS.some((part) => dayPartGreetings(part).includes(find("main h1")?.textContent ?? "")),
          "the body greets from the day's variations, no Code board",
        )
        assert.equal(await db.conversations.count(), 0, "opening creates no conversation")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a Code session whose run ended unread wears a dot, and opening it clears the dot", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [], [], { "s-note": T - 30_000, "s-run": T - 40_000 })
  try {
    await db.conversations.clear()
    await db.profiles.clear()
    await db.profiles.put(profile("unread-code"))
    await db.conversations.put(session("note", "Finished work"))
    await db.conversations.put(session("run", "Busy work"))
    await onCode(async () => {
      await until(
        () => Boolean(find('section[aria-label="Idle"] [aria-label="Unread"]')),
        "the idle session wears its unread dot",
      )
      const busy = find('section[aria-label="Idle"] [aria-label="Unread"]')
      assert.ok(busy?.closest("button")?.textContent?.includes("Finished work"), "on the session's row")
      const working = find('section[aria-label="Working"] [aria-label="Unread"]')
      assert.ok(working?.closest("button")?.textContent?.includes("Busy work"), "and the working row wears one too")
      await click(busy?.closest("button") ?? null)
      await settle()
      assert.ok(find('button[aria-label="Back to Code"]'), "opening the session opens its thread")
      await click(find('button[aria-label="Back to Code"]'))
      await until(
        () => !find('section[aria-label="Idle"] [aria-label="Unread"]'),
        "the dot is gone once the session is read",
      )
      assert.ok(
        ((await db.conversations.get("note"))?.readAt ?? 0) > T - 30_000,
        "opening the session moved its read point past the run's end",
      )
    })
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
    globalThis.localStorage.clear()
  }
})

test("Code sorts the sessions into bands, and a session opens with its own header", async () => {
  const wrote: { url: string; body: unknown }[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, wrote)
  await db.conversations.clear()
  await db.profiles.bulkPut([profile("code")])
  await db.conversations.bulkPut([
    session("ask", "Add the drawer"),
    session("run", "Smoother drawer"),
    session("ready", "Roster on tablet", { worktree: { branch: "feat/roster-tablet" } }),
    session("rest", "Dark mode", {
      updatedAt: T - 86_400_000 * 2,
      worktree: { branch: "feat/dark-mode" },
    }),
    session("plain", "Not a project chat", { projectId: undefined }),
  ])
  await onCode(async () => {
    await settle()
    await settle()
    await settle()
    const needs = find('section[aria-label="Needs you"]')?.textContent ?? ""
    assert.match(needs, /Approve npm install/)
    assert.match(needs, /npm install/)
    assert.match(find('section[aria-label="Working"]')?.textContent ?? "", /Smoother drawer/)
    assert.match(
      find('section[aria-label="Ready"]')?.textContent ?? "",
      /Roster on tablet.*Gots - feat\/roster-tablet/,
    )
    assert.doesNotMatch(
      find('section[aria-label="Ready"]')?.textContent ?? "",
      /checks passed/,
      "the Ready row names its worktree, not the checks line",
    )
    assert.match(
      find('section[aria-label="Idle"]')?.textContent ?? "",
      /Dark mode.*Gots - feat\/dark-mode/,
    )
    assert.doesNotMatch(main(), /Not a project chat/, "a chat outside a project isn't a session")
    assert.doesNotMatch(main(), /\bMerge\b/, "no Merge act, even where the host offers session_merge")
    assert.doesNotMatch(main(), /ready to merge/i, "a green pull request says Checks passed")
    assert.ok(find(CODE_BOX), "the board has the code composer")
    assert.equal(find('button[aria-label="New code session"]'), null, "and no New code session FAB")

    await click(find('section[aria-label="Working"] button'))
    await settle()
    assert.ok(find('button[aria-label="Back to Code"]'), "the session's own header")
    assert.match(find("[data-thread-head]")?.textContent ?? "", /Gots/, "its project in the bar")
    await click(find('button[aria-label="Thread options"]'))
    assert.ok(button("Resolve"), "Resolve is directly in the thread’s menu")
    assert.equal(button("Finish session"), null)
    assert.equal(button("Discard"), null)
    assert.equal([...document.querySelectorAll("button")].filter((b) => b.textContent?.trim() === "Archive").length, 1)
  })
  globalThis.fetch = realFetch
  await db.conversations.clear()
  await db.profiles.clear()
})

test("Code gives failed checks a red card without changing the blue approval card", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  try {
    await db.conversations.clear()
    await db.profiles.put(profile("code-check-tint"))
    await db.conversations.bulkPut([
      session("ask", "Approval session"),
      session("failed-checks", "Failed checks session", {
        prs: [
          {
            repo: "example/code",
            number: 42,
            title: "A PR",
            state: "open",
            checks: "failure",
            url: "https://github.com/example/code/pull/42",
          },
        ],
      }),
    ])
    await onCode(async () => {
      const reason = (words: string) =>
        [...document.querySelectorAll('section[aria-label="Needs you"] button span')].find(
          (span) => span.textContent === words,
        )
      await until(
        () => Boolean(reason("Checks failed on #42") && reason("Approve npm install")),
        "both Needs you cards draw",
      )
      const failed = reason("Checks failed on #42")
      const approval = reason("Approve npm install")
      assert.ok(
        failed?.classList.contains("text-destructive-ink"),
        "the failed check reason is red",
      )
      assert.ok(failed.closest('[class*="ring-destructive"]'), "the failed check edge is red")
      assert.ok(approval?.classList.contains("text-info-ink"), "the approval reason stays blue")
      assert.ok(approval.closest('[class*="ring-info"]'), "the approval edge stays blue")
    })
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

const codeAction = (name: string) =>
  [...document.querySelectorAll('button, [role="menuitem"]')].find(
    (one) => one.textContent?.trim() === name,
  ) ?? null

test("Resolve from the code menu keeps the workspace, moves to Done, and is absent on resolved sessions", async () => {
  const realFetch = globalThis.fetch
  const wrote: { url: string; body: unknown }[] = []
  globalThis.fetch = host([...FEATURES, "closes"], PROJECTS, wrote)
  try {
    await db.profiles.put(profile("resolve-direct"))
    await db.conversations.put(session("idle-resolve", "Resolve this work"))
    await onCode(async () => {
      await until(() => Boolean(find('section[aria-label="Idle"] button')), "the session is idle")
      await click(find('section[aria-label="Idle"] button'))
      await until(() => Boolean(find('button[aria-label="Thread options"]')), "session menu draws")
      await click(find('button[aria-label="Thread options"]'))
      await click(codeAction("Resolve"))
      await until(() => Boolean(find('section[aria-label="Done"] button')), "the session moves to Done")
      const row = await db.conversations.get("idle-resolve")
      assert.ok(row?.resolvedAt)
      assert.equal(row?.archived, undefined)
      assert.equal(wrote.some((one) => /\/closes?$/.test(one.url)), false, "Resolve keeps its work")
      await click(find('section[aria-label="Done"] button'))
      await until(() => Boolean(find('button[aria-label="Thread options"]')), "resolved session opens")
      await click(find('button[aria-label="Thread options"]'))
      assert.equal(codeAction("Resolve"), null, "already resolved")
      assert.ok(codeAction("Archive"), "the resolved session can still be archived")
    })
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("Archive asks once, closes the coding workspace, and retains the conversation", async () => {
  const realFetch = globalThis.fetch
  for (const feature of ["closes", "close"]) {
    const wrote: { url: string; body: unknown }[] = []
    const base = host([...FEATURES, feature, "session_archive"], PROJECTS, wrote)
    globalThis.fetch = (async (input, init) => {
      const match = new URL(String(input)).pathname.match(/\/sessions\/s-idle-archive\/(closes?)$/)
      if (match && init?.method === "POST") {
        wrote.push({ url: new URL(String(input)).pathname, body: JSON.parse(String(init.body)) })
        return new Response(JSON.stringify({ state: "done", kept: [{}] }))
      }
      return base(input, init)
    }) as typeof fetch
    try {
      await db.profiles.put(profile(`archive-${feature}`))
      await db.conversations.put(session("idle-archive", "Archive this work", { pinned: true }))
      const check = () => onCode(async () => {
        await until(() => Boolean(find('button[aria-label="Thread options"]')), "session menu draws")
        await click(find('button[aria-label="Thread options"]'))
        await click(codeAction("Archive"))
        await until(() => Boolean(find('[role="alertdialog"]')), "archive asks first")
        const body = find('[role="alertdialog"]')?.textContent ?? ""
        assert.match(body, /Closes open pull requests/)
        assert.match(body, /deletes pushed branches/)
        assert.match(body, /Keeps the conversation and copies with uncommitted or unpushed work/)
        assert.match(body, /Archive session\?/)
        assert.doesNotMatch(button("Archive")?.className ?? "", /destructive/, "Archive uses standard confirmation styling")
        assert.equal(wrote.some((one) => /\/closes?$/.test(one.url)), false)
        await click(button("Cancel"))
        await until(() => !find('[role="alertdialog"]'), "cancel closes confirmation")
        assert.equal(wrote.some((one) => /\/closes?$/.test(one.url)), false)
        await click(find('button[aria-label="Thread options"]'))
        await click(codeAction("Archive"))
        await until(() => Boolean(find('[role="alertdialog"]')), "archive asks again")
        await click(button("Archive"))
        await until(() => wrote.some((one) => one.url.endsWith(`/sessions/s-idle-archive/${feature}`)), "the host closes the session")
        await until(() => wrote.some((one) => one.url.endsWith("/archived")), "the host’s archive flag is written")
        const row = await db.conversations.get("idle-archive")
        assert.ok(row?.archived)
        assert.equal(row?.pinned, false)
        assert.equal(row?.resolvedAt, undefined)
        assert.equal(wrote.filter((one) => one.url.endsWith(`/sessions/s-idle-archive/${feature}`)).length, 1)
      }, "/bot/p1/threads/idle-archive")
      if (feature === "close") await onDesktop(check)
      else await check()
    } finally {
      globalThis.fetch = realFetch
      await db.conversations.clear()
      await db.profiles.clear()
    }
  }
})

test("Code Archive never pretends that an unsupported or refused host closed the workspace", async () => {
  const realFetch = globalThis.fetch
  for (const feature of [undefined, "closes"]) {
    const wrote: { url: string; body: unknown }[] = []
    const base = host(feature ? [...FEATURES, feature] : FEATURES, PROJECTS, wrote)
    globalThis.fetch = (async (input, init) => {
      if (new URL(String(input)).pathname.endsWith("/sessions/s-idle-refused/closes") && init?.method === "POST") {
        wrote.push({ url: new URL(String(input)).pathname, body: JSON.parse(String(init.body)) })
        return new Response(JSON.stringify({ state: "failed", error: "Workspace refused" }))
      }
      return base(input, init)
    }) as typeof fetch
    try {
      await db.profiles.put(profile(`archive-refused-${feature ?? "unsupported"}`))
      await db.conversations.put(session("idle-refused", "Keep this work"))
      await onCode(async () => {
        await until(() => Boolean(find('button[aria-label="Thread options"]')), "session menu draws")
        await click(find('button[aria-label="Thread options"]'))
        await click(codeAction("Archive"))
        if (feature) {
          await until(() => Boolean(find('[role="alertdialog"]')), "archive asks")
          await click(button("Archive"))
          await until(() => document.body.textContent?.includes("Workspace refused") === true, "shows host failure")
        } else {
          await until(() => document.body.textContent?.includes("Update its Gots plugin first") === true, "shows unsupported host")
          assert.equal(find('[role="alertdialog"]'), null)
        }
        assert.equal((await db.conversations.get("idle-refused"))?.archived, undefined)
        assert.equal(wrote.some((one) => one.url.endsWith("/archived")), false)
      }, "/bot/p1/threads/idle-refused", true)
    } finally {
      globalThis.fetch = realFetch
      await db.conversations.clear()
      await db.profiles.clear()
    }
  }
})

test("archived code sessions can unarchive their conversation and ordinary chat Archive remains a mark", async () => {
  const realFetch = globalThis.fetch
  const wrote: { url: string; body: unknown }[] = []
  globalThis.fetch = host([...FEATURES, "closes", "session_archive"], PROJECTS, wrote)
  try {
    await db.profiles.put(profile("archive-other"))
    await db.conversations.bulkPut([
      session("old-archived", "Archived work", { archived: true, archivedAt: T, resolvedAt: T }),
      session("plain-archive", "A plain conversation", { projectId: undefined }),
    ])
    await onCode(async () => {
      await until(() => Boolean(find('button[aria-label="Thread options"]')), "session menu draws")
      assert.match(document.body.textContent ?? "", /This session is read-only/)
      await click(find('button[aria-label="Thread options"]'))
      assert.equal(codeAction("Resolve"), null)
      assert.equal(codeAction("Archive"), null)
      await click(codeAction("Unarchive"))
      await until(() => wrote.some((one) => one.url.endsWith("/archived") && (one.body as { archived: boolean }).archived === false), "unarchive writes its flag")
      assert.equal((await db.conversations.get("old-archived"))?.archived, false)
    }, "/bot/p1/threads/old-archived")
    await onCode(async () => {
      await until(() => Boolean(find('button[aria-label="Thread options"]')), "plain chat menu draws")
      await click(find('button[aria-label="Thread options"]'))
      assert.equal(codeAction("Resolve"), null)
      await click(codeAction("Archive"))
      await until(() => wrote.some((one) => one.url.endsWith("/chats/plain-archive/archived")), "ordinary chat archive writes its flag")
      assert.equal(find('[role="alertdialog"]'), null)
      assert.equal((await db.conversations.get("plain-archive"))?.archived, true)
      assert.equal(wrote.some((one) => /\/closes?$/.test(one.url)), false, "neither chat archive nor unarchive closes work")
    }, "/bot/p1/threads/plain-archive")
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("Resolve and Archive explain why they cannot act while a session close is being accepted", async () => {
  const realFetch = globalThis.fetch
  const wrote: { url: string; body: unknown }[] = []
  const base = host([...FEATURES, "closes", "session_archive"], PROJECTS, wrote)
  let release: (() => void) | undefined
  globalThis.fetch = (async (input, init) => {
    if (String(input).endsWith("/sessions/s-busy-archive/closes") && init?.method === "POST") {
      wrote.push({ url: String(input), body: JSON.parse(String(init.body)) })
      await new Promise<void>((ok) => { release = ok })
      return new Response(JSON.stringify({ state: "done", kept: [] }))
    }
    return base(input, init)
  }) as typeof fetch
  try {
    await db.profiles.put(profile("archive-busy"))
    await db.conversations.put(session("busy-archive", "Archive in progress"))
    await onCode(async () => {
      await until(() => Boolean(find('button[aria-label="Thread options"]')), "session menu draws")
      await click(find('button[aria-label="Thread options"]'))
      await click(codeAction("Archive"))
      await click(button("Archive"))
      await until(() => Boolean(release), "close request is still in flight")
      const waitMessage = "Please wait for the current session action to finish."
      const waitToasts = () => toast.getHistory().filter((one) => "title" in one && one.title === waitMessage).length
      for (const action of ["Resolve", "Archive"]) {
        const before = waitToasts()
        await click(find('button[aria-label="Thread options"]'))
        await click(codeAction(action))
        await until(() => waitToasts() === before + 1, `${action} gives its own wait message`)
        await until(() => document.body.textContent?.includes(waitMessage) === true, "shows the busy message")
        assert.equal(find('[role="alertdialog"]'), null, "does not open a second confirmation")
        assert.equal((await db.conversations.get("busy-archive"))?.resolvedAt, undefined)
        assert.equal(wrote.filter((one) => one.url.endsWith("/closes")).length, 1)
      }
      await act(async () => release?.())
      await until(() => wrote.some((one) => one.url.endsWith("/archived")), "the accepted close archives the chat")
      assert.equal((await db.conversations.get("busy-archive"))?.archived, true)
    }, "/bot/p1/threads/busy-archive", true)
  } finally {
    release?.()
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a Code working tile shows steps from the transcript", async () => {
  const wrote: { url: string; body: unknown }[] = []
  const realFetch = globalThis.fetch
  const todo = {
    revision: 1,
    todos: [
      { id: "1", content: "Open the drawer", status: "completed" },
      { id: "2", content: "Compare the cover", status: "in_progress" },
    ],
  }
  globalThis.fetch = host(FEATURES, PROJECTS, wrote, [
    {
      id: 1,
      role: "assistant",
      content: "",
      tool_calls: [
        {
          id: "c1",
          type: "function",
          function: { name: "todo_list", arguments: JSON.stringify({ todos: todo.todos }) },
        },
      ],
    },
    {
      id: 2,
      role: "tool",
      content: JSON.stringify(todo),
      tool_call_id: "c1",
      tool_name: "todo_list",
    },
  ])
  try {
    await db.conversations.clear()
    await db.profiles.bulkPut([profile("steps")])
    await db.conversations.bulkPut([session("run", "Smoother drawer")])
    await onCode(async () => {
      await settle()
      await settle()
      await settle()
      const working = find('section[aria-label="Working"]')?.textContent ?? ""
      assert.match(working, /Compare the cover/)
    })
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a Code working row keeps its step ring while a sub-agent still runs", async () => {
  const realFetch = globalThis.fetch
  const todo = {
    revision: 1,
    todos: [
      { id: "1", content: "Open the drawer", status: "completed" },
      { id: "2", content: "Compare the cover", status: "in_progress" },
    ],
  }
  const rows = [
    {
      id: 1,
      role: "assistant",
      content: "",
      tool_calls: [
        {
          id: "c1",
          type: "function",
          function: { name: "todo_list", arguments: JSON.stringify({ todos: todo.todos }) },
        },
      ],
    },
    { id: 2, role: "tool", content: JSON.stringify(todo), tool_call_id: "c1", tool_name: "todo_list" },
  ]
  const base = host(FEATURES, PROJECTS, [], rows)
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("/runs/live"))
      return new Response(JSON.stringify({ sessions: {}, subagents: { "s-solo": 1 } }))
    return base(input, init)
  }) as typeof fetch
  try {
    await db.conversations.clear()
    await db.profiles.bulkPut([profile("solo")])
    await db.conversations.bulkPut([session("solo", "Only a helper")])
    await onCode(async () => {
      await until(
        () =>
          Boolean(
            find('section[aria-label="Working"] [role="img"][aria-label="1 of 2 steps done"]'),
          ),
        "the working row keeps its step ring while a sub-agent runs",
      )
      const row = find('section[aria-label="Working"] button[aria-label^="Coding session"]')
      assert.equal(row?.querySelector("[data-code-line]")?.textContent, "Gots - Compare the cover")
    })
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a Code working row reads its project and step on one line, on the phone too", async () => {
  const realFetch = globalThis.fetch
  const todo = {
    revision: 1,
    todos: [
      { id: "1", content: "Open the drawer", status: "completed" },
      { id: "2", content: "Compare the cover", status: "in_progress" },
    ],
  }
  globalThis.fetch = host(FEATURES, PROJECTS, [], [
    {
      id: 1,
      role: "assistant",
      content: "",
      tool_calls: [
        {
          id: "c1",
          type: "function",
          function: { name: "todo_list", arguments: JSON.stringify({ todos: todo.todos }) },
        },
      ],
    },
    { id: 2, role: "tool", content: JSON.stringify(todo), tool_call_id: "c1", tool_name: "todo_list" },
  ])
  try {
    await db.conversations.clear()
    await db.profiles.bulkPut([profile("rows")])
    await db.conversations.put(
      session("run", "Smoother drawer", { worktree: { branch: "feat/smoother-drawer" } }),
    )
    await onCode(async () => {
      await until(
        () => (find('[data-code-line="line"]')?.textContent ?? "").includes("Compare the cover"),
        "the row says the step it is on",
      )
      const lines = [...(find('section[aria-label="Working"] button[aria-label^="Coding session"]')
        ?.querySelectorAll("[data-code-line]") ?? [])].map((one) => one.textContent)
      assert.deepEqual(lines, ["Gots - Compare the cover"], "project and the step share one line")
      assert.equal(
        find('section[aria-label="Working"] button[aria-label^="Coding session"]')
          ?.textContent?.includes("feat/smoother-drawer"),
        false,
        "the working row names its status, not the worktree",
      )
      assert.doesNotMatch(
        find('[data-code-line="line"]')?.innerHTML ?? "",
        /\bhidden\b/,
        "the line is drawn at a phone's width, not only past a breakpoint",
      )
    })
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a Code working tile finds steps older than the newest page", async () => {
  const wrote: { url: string; body: unknown }[] = []
  const realFetch = globalThis.fetch
  const todo = {
    revision: 1,
    todos: [
      { id: "1", content: "Open the drawer", status: "completed" },
      { id: "2", content: "Compare the cover", status: "in_progress" },
    ],
  }
  globalThis.fetch = host(FEATURES, PROJECTS, wrote, (offset) =>
    offset
      ? [
          {
            id: 51,
            role: "assistant",
            content: "",
            tool_calls: [
              {
                id: "c1",
                type: "function",
                function: { name: "todo_list", arguments: JSON.stringify({ todos: todo.todos }) },
              },
            ],
          },
          {
            id: 52,
            role: "tool",
            content: JSON.stringify(todo),
            tool_call_id: "c1",
            tool_name: "todo_list",
          },
        ]
      : Array.from({ length: 50 }, (_, i) => ({
          id: i + 1,
          role: i % 2 ? "assistant" : "user",
          content: `Line ${i}`,
          timestamp: i + 1,
          ...(i % 2 ? { finish_reason: "stop" } : {}),
        })),
  )
  try {
    await db.conversations.clear()
    await db.profiles.bulkPut([profile("steps-old")])
    await db.conversations.bulkPut([session("run", "Smoother drawer")])
    await onCode(async () => {
      await settle()
      await settle()
      await settle()
      const working = find('section[aria-label="Working"]')?.textContent ?? ""
      assert.match(working, /Compare the cover/)
    })
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("Keep planning sets the plan aside on the host, so it doesn't ask again anywhere", async () => {
  const wrote: { url: string; body: unknown }[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, wrote)
  try {
    await db.conversations.clear()
    await db.profiles.bulkPut([profile("plan")])
    await db.conversations.bulkPut([session("plan", "Plan the drawer", { planPending: true })])
    await onCode(async () => {
      await settle()
      await settle()
      await click(button("Plan the drawer") ?? find('section[aria-label="Idle"] button'))
      await settle()
      assert.ok(button("Keep planning"), "the plan asks")
      await click(button("Keep planning"))
      await settle()
      assert.deepEqual(wrote.at(-1), { url: "/sessions/s-plan/mode", body: { mode: "plan" } })
      absent('button[aria-label="Keep planning"]', "and the card is gone")
      assert.equal(button("Keep planning"), null)
    })
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("with no project ready, Code sends the reader to Projects", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, [], [])
  await db.conversations.clear()
  await db.profiles.bulkPut([profile("empty")])
  await onCode(async () => {
    await settle()
    await settle()
    assert.match(main(), /Hermes codes in a project\. Make one in Projects first\./)
    assert.ok(button("Open Projects"))
    await until(() => Boolean(find(CODE_BOX)), "the board composer draws")
    await click(find(CODE_BOX))
    await until(() => Boolean(find('button[aria-label="Project: Choose a project"]')), "the full writer shows the project picker")
    assert.ok(
      find('button[aria-label="Project: Choose a project"]'),
      "and keeps the project picker",
    )
  })
  globalThis.fetch = realFetch
  await db.profiles.clear()
})

test("Code leaves out empty lanes, and its Done band lists a resolved session", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  await db.conversations.clear()
  await db.profiles.bulkPut([profile("code-empty")])
  await db.conversations.bulkPut([
    session("run", "Smoother drawer"),
    session("done", "Fix the sync test", { resolvedAt: T - 86_400_000 }),
  ])
  await onCode(async () => {
    await settle()
    await settle()
    await settle()
    assert.ok(find('section[aria-label="Working"]'), "the lane with a session shows")
    absent('section[aria-label="Needs you"]', "an empty lane is left out")
    absent('section[aria-label="Ready"]')
    absent('section[aria-label="Idle"]')
    assert.match(
      find('section[aria-label="Done"]')?.textContent ?? "",
      /Fix the sync test/,
      "the resolved session lists, though nothing rests",
    )
    assert.equal(button("Show older"), null, "one done session needs no more button")
  })
  globalThis.fetch = realFetch
  await db.conversations.clear()
  await db.profiles.clear()
})

test("Code keeps Needs you and Working as sections, with two Needs you columns from 768 px", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  await db.conversations.clear()
  await db.profiles.bulkPut([profile("code-two-cols")])
  await db.conversations.bulkPut([session("ask", "Add the drawer"), session("run", "Smoother drawer")])
  await onCode(async () => {
    await settle()
    await settle()
    await settle()
    const needs = find('section[aria-label="Needs you"]')
    const working = find('section[aria-label="Working"]')
    assert.ok(needs, "the waiting band shows")
    assert.ok(working, "the working band shows")
    if (!needs || !working) return
    const cardsOf = (band: Element) => [...band.children].find((el) => el.classList.contains("grid"))
    const needsCards = cardsOf(needs)
    assert.ok(needsCards?.classList.contains("md:grid-cols-2"), "the waiting cards get two columns from 768 px")
    assert.ok(!cardsOf(working), "while working sessions run full width, one row each, as a thread list does")
    assert.ok(!needsCards?.className.includes("xl:grid-cols-3"), "and stop at two columns on a wide screen")
    assert.ok(
      !needs.parentElement?.className.includes("md:grid-cols-2"),
      "while the two bands stay their own stacked sections",
    )
  })
  globalThis.fetch = realFetch
  await db.conversations.clear()
  await db.profiles.clear()
})

test("the Code board shows the last five done and loads ten more at a time", async () => {
  const callbacks: ((entries: { isIntersecting: boolean }[]) => void)[] = []
  class FakeObserver {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
      callbacks.push(cb)
    }
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  const realObserver = globalThis.IntersectionObserver
  const realFetch = globalThis.fetch
  globalThis.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  await db.conversations.clear()
  await db.profiles.bulkPut([profile("code-done-pages")])
  await db.conversations.bulkPut(
    Array.from({ length: 27 }, (_, i) =>
      session(`done-${i}`, `Done ${String(i + 1).padStart(2, "0")}`, {
        resolvedAt: T - i * 60_000,
      }),
    ),
  )
  const rowButtons = () =>
    [...(find('section[aria-label="Done"]')?.querySelectorAll("button") ?? [])].filter(
      (node) => !/more resolved this week|Show older|Show less/.test(node.textContent ?? ""),
    )
  try {
    await onCode(async () => {
      await until(
        () =>
          Boolean(
            [...document.querySelectorAll('section[aria-label="Done"] button')].find((node) =>
              /22 more resolved this week/.test(node.textContent ?? ""),
            ),
          ),
        "the Done band shows its five rows and its button",
      )
      assert.equal(rowButtons().length, 5, "the last five done sessions draw first")
      const done = find('section[aria-label="Done"]')?.textContent ?? ""
      assert.match(done, /Done 01/)
      assert.match(done, /Done 05/)
      assert.doesNotMatch(done, /Done 06/, "the sixth waits behind the button")
      const more = [...document.querySelectorAll('section[aria-label="Done"] button')].find((node) =>
        /22 more resolved this week/.test(node.textContent ?? ""),
      )
      assert.ok(more?.parentElement?.className.includes("justify-center"), "the button is centred")
      await click(more ?? null)
      await until(() => rowButtons().length === 15, "the first tap adds ten done sessions")
      assert.match(find('section[aria-label="Done"]')?.textContent ?? "", /Done 15/)
      assert.doesNotMatch(find('section[aria-label="Done"]')?.textContent ?? "", /Done 16/)
      await act(async () => callbacks.at(-1)?.([{ isIntersecting: true }]))
      await until(() => rowButtons().length === 25, "the sentinel loads ten more on scroll")
      await act(async () => callbacks.at(-1)?.([{ isIntersecting: true }]))
      await until(() => rowButtons().length === 27, "the last done sessions load")
      assert.match(find('section[aria-label="Done"]')?.textContent ?? "", /Done 27/)
    })
  } finally {
    globalThis.IntersectionObserver = realObserver
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

/** Lays every box out as wide as a desktop, so the hub draws a desktop's layout. */
async function onDesktop(body: () => Promise<void>) {
  const real = Element.prototype.getBoundingClientRect
  const realWidth = window.innerWidth
  window.innerWidth = 1440
  Element.prototype.getBoundingClientRect = function () {
    return { ...real.call(this), width: 1440, height: 900 }
  }
  try {
    await body()
  } finally {
    Element.prototype.getBoundingClientRect = real
    window.innerWidth = realWidth
  }
}

test("a session still being read draws nothing beside it in place of its work", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  try {
    await db.profiles.bulkPut([profile("wide")])
    await db.conversations.bulkPut([session("run", "Smoother drawer")])
    await onDesktop(() =>
      mount(
        <MemoryRouter initialEntries={["/bot/p1/threads/run"]}>
          <Routes>
            <Route path="/bot/:botId/*" element={<BotHubScreen />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await settle()
          await settle()
          assert.ok(find('[aria-label="Sidebar"]'), "drawn as a desktop")
          // Its transcript and to-do list never answer here: a placeholder card used to stand in.
          assert.doesNotMatch(document.body.textContent ?? "", /Steps show here/)
          absent('aside[aria-label="The work"]', "no work panel before there is work")
        },
      ),
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("on a wide screen a side thread's steps sit beside it, and the box drops its pill", async () => {
  const realFetch = globalThis.fetch
  const todo = {
    revision: 1,
    todos: [
      { id: "1", content: "Read both quotes", status: "completed" },
      { id: "2", content: "Compare the cover", status: "in_progress" },
    ],
  }
  globalThis.fetch = host(
    FEATURES,
    PROJECTS,
    [],
    [
      {
        id: 1,
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "c1",
            type: "function",
            function: { name: "todo_list", arguments: JSON.stringify({ todos: todo.todos }) },
          },
        ],
      },
      {
        id: 2,
        role: "tool",
        content: JSON.stringify(todo),
        tool_call_id: "c1",
        tool_name: "todo_list",
      },
    ],
  )
  try {
    await db.profiles.bulkPut([profile("side")])
    await db.conversations.bulkPut([session("car", "Car insurance", { projectId: undefined })])
    await onDesktop(() =>
      mount(
        <MemoryRouter initialEntries={["/bot/p1/threads/car"]}>
          <Routes>
            <Route path="/bot/:botId/*" element={<BotHubScreen />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await settle()
          await settle()
          const work = find('aside[aria-label="The work"]')?.textContent ?? ""
          assert.match(work, /Steps.*1 of 2/, "the steps beside the thread")
          assert.match(work, /Compare the cover/)
          assert.doesNotMatch(main(), /to-dos done/, "and not again on the box")
        },
      ),
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a code session's mode sits on + and a resolved session passes none", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [], [])
  try {
    await db.profiles.bulkPut([profile("badge")])
    await db.conversations.bulkPut([
      session("drawer", "Smoother drawer"),
      session("done", "Fix the sync test", { resolvedAt: T - 86_400_000 }),
    ])
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/drawer"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        const plus = find('button[aria-label="Add a photo, file or skill. Mode: Auto"]')
        assert.ok(plus, "the + label names the session's mode")
        assert.equal(
          plus?.querySelector("span"),
          null,
          "no badge sits on + while the session is Auto",
        )
        absent('button[aria-label^="Change mode"]', "the old mode pill left the box")
      },
    )
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/done"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        assert.match(document.body.textContent ?? "", /This session is resolved/)
        absent('button[aria-label^="Add a photo"]', "no box on a resolved session")
        absent('button[aria-label^="Change mode"]', "no mode pill there either")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a code session's mode sits on + and the + menu changes it", async () => {
  const wrote: { url: string; body: unknown }[] = []
  const base = host(FEATURES, PROJECTS, wrote, [])
  let refuse = false
  let release: (() => void) | undefined
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("/mode")) {
      await new Promise<void>((ok) => {
        release = ok
      })
      if (refuse)
        return new Response(JSON.stringify({ error: { message: "The host said no" } }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        })
    }
    return base(input, init)
  }) as typeof fetch
  try {
    await db.profiles.bulkPut([profile("switch")])
    await db.conversations.bulkPut([session("drawer", "Smoother drawer")])
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/drawer"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        const plus = () => find('button[aria-label^="Add a photo, file or skill"]')
        assert.equal(
          plus()?.getAttribute("aria-label"),
          "Add a photo, file or skill. Mode: Auto",
          "the badge starts on Auto",
        )
        assert.equal(
          plus()?.querySelector("span"),
          null,
          "and no badge sits on + while the mode is Auto",
        )
        await click(plus())
        const sheet = () => find('[role="dialog"][aria-label="Add to your message"]')
        assert.ok(sheet(), "the + menu opens")
        const tabs = () =>
          [
            ...(sheet()?.querySelectorAll('[role="tablist"][aria-label="Mode"] [role="tab"]') ?? []),
          ] as HTMLElement[]
        assert.deepEqual(
          tabs().map((tab) => tab.textContent),
          ["Plan", "Accept edits", "Auto"],
        )
        assert.equal(tabs()[2].getAttribute("aria-selected"), "true", "the switch shows Auto")
        assert.match(
          sheet()?.textContent ?? "",
          /Makes changes and runs commands without asking\./,
          "with the line saying what Auto does",
        )
        await click(tabs()[0])
        assert.equal(tabs()[0].getAttribute("aria-selected"), "true", "Plan moves at once")
        assert.ok(tabs()[0].querySelector('[data-slot="spinner"]'), "with a spinner while saving")
        assert.ok(tabs()[1].hasAttribute("disabled"), "and the other parts disabled at 50%")
        await until(() => release !== undefined, "the host is asked for the mode")
        await act(async () => release?.())
        await until(
          () => plus()?.getAttribute("aria-label")?.endsWith("Mode: Plan") === true,
          "the badge takes Plan when the host answers",
        )
        const badge = plus()?.querySelector("span")
        assert.equal(
          badge?.getAttribute("aria-hidden"),
          "true",
          "the Plan badge is hidden from screen readers",
        )
        assert.ok(
          badge?.classList.contains("size-[18px]"),
          "and a badge sits on + once the mode is Plan",
        )
        assert.ok(badge?.classList.contains("bg-merged"), "in the Plan colour")
        assert.deepEqual(wrote.at(-1), {
          url: "/sessions/s-drawer/mode",
          body: { mode: "plan" },
        })
        assert.ok(sheet(), "the menu stays open after a change")
        assert.match(
          sheet()?.textContent ?? "",
          /Plans first, then waits for your OK\./,
          "and the line under the switch says what Plan does",
        )
        assert.equal(
          tabs()[0].querySelector('[data-slot="spinner"]'),
          null,
          "the spinner stops once saved",
        )
        refuse = true
        release = undefined
        await click(tabs()[1])
        assert.equal(tabs()[1].getAttribute("aria-selected"), "true", "the pick moves at once")
        await until(() => release !== undefined, "the host is asked for the refused mode")
        await act(async () => release?.())
        await until(
          () => tabs()[0].getAttribute("aria-selected") === "true",
          "the switch slides back to the old mode when the host refuses",
        )
        assert.equal(
          (await db.conversations.get("drawer"))?.mode,
          "plan",
          "the row keeps the mode the host holds",
        )
        assert.equal(
          plus()?.getAttribute("aria-label"),
          "Add a photo, file or skill. Mode: Plan",
          "and the badge keeps it too",
        )
        assert.ok(sheet(), "the menu is still open after a refusal")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

/** A Code page whose host runs code sessions, with the projects the fake host answers. */
async function codeStartWith(base: string, features: string[], projects: unknown[]) {
  const wrote: { url: string; body: unknown }[] = []
  globalThis.fetch = host(features, projects, wrote)
  await db.conversations.clear()
  await db.profiles.bulkPut([profile(base)])
  return wrote
}

const CODE_BOX = 'textarea[aria-label="Start a code session"]'

test("New code session's box starts a code session in the picked project and mode, keeping what was typed", async () => {
  const realFetch = globalThis.fetch
  const wrote = await codeStartWith("codestart", FEATURES, [
    ...PROJECTS,
    { ...PROJECTS[0], id: "site", name: "Website", status: "cloning" },
    { ...PROJECTS[0], id: "old", name: "Old blog", archived: true },
  ])
  try {
    await onCode(async () => {
      await settle()
      await settle()
      await settle()
      const box = find(CODE_BOX)
      if (!(box instanceof HTMLTextAreaElement)) throw new Error("Code's box is on screen")
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
          box,
          "Make the drawer slide smoother",
        )
        box.dispatchEvent(new Event("input", { bubbles: true }))
      })
      await settle()
      const plus = () => find('button[aria-label^="Add a photo, file or skill"]')
      assert.equal(
        plus()?.getAttribute("aria-label"),
        "Add a photo, file or skill. Mode: Auto",
        "the mode badge starts on Auto",
      )
      await click(plus())
      await settle()
      const sheet = () => find('[role="dialog"][aria-label="Add to your message"]')
      const modeTabs = () =>
        [
          ...(sheet()?.querySelectorAll('[role="tablist"][aria-label="Mode"] [role="tab"]') ?? []),
        ] as HTMLElement[]
      assert.ok(sheet(), "the + sheet opens in place")
      assert.deepEqual(
        modeTabs().map((tab) => tab.textContent),
        ["Plan", "Accept edits", "Auto"],
        "the + sheet carries the Mode switch",
      )
      await click(modeTabs()[0] ?? null)
      await settle()
      assert.equal(
        plus()?.getAttribute("aria-label"),
        "Add a photo, file or skill. Mode: Plan",
        "the badge on + takes the picked mode",
      )
      assert.equal(button("Start a code session"), null, "+ has no code session setting")
      await click(plus())
      await settle()
      await click(find('button[aria-label="Project: Gots"]'))
      await settle()
      const picker = find('[role="dialog"][aria-label="Select Project"]')
      assert.ok(picker, "the project picker opens from the chip")
      assert.match(picker!.textContent ?? "", /Select Project/, "headed Select Project")
      assert.deepEqual(
        [...picker!.querySelectorAll("button")].map((row) => row.textContent?.trim()),
        ["Gots"],
        "only a project that is ready, and not archived",
      )
      const row = [...picker!.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "Gots",
      )
      await click(row ?? null)
      await settle()
      await until(() => !find('[role="dialog"][aria-label="Select Project"]'), "a pick closes the picker")
      assert.ok(find('button[aria-label="Project: Gots"]'), "the chip names Gots")
      assert.equal(find('[data-thread-head]'), null, "picking a project keeps the headerless start")
      assert.ok(find(CODE_BOX), "the box stays")
      await act(async () => {
        find("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
      })
      await settle()
      await settle()
      await settle()
      const made = await db.conversations.toArray()
      assert.equal(made.length, 1, "the first message makes one chat")
      const madeOne = made[0]
      assert.ok(madeOne, "the first message makes the chat")
      assert.equal(madeOne.projectId, "gots", "in the project picked")
      assert.equal(madeOne.mode, "plan", "in the mode picked in +")
      assert.ok(
        wrote.some(
          (w) =>
            w.url.endsWith(`/sessions/${madeOne.hermesSessionId}/workspace`) &&
            (w.body as { project_id?: string }).project_id === "gots" &&
            (w.body as { mode?: string }).mode === "plan",
        ),
        "and the plugin is asked for its worktree there in that mode",
      )
    }, "/bot/p1/code/new")
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("on a desktop New code session's project chip opens the same dropdown at the chip", async () => {
  const realFetch = globalThis.fetch
  await codeStartWith("desktopchip", FEATURES, [
    ...PROJECTS,
    { ...PROJECTS[0], id: "site", name: "Website" },
  ])
  try {
    await onDesktop(() =>
      onCode(async () => {
        await settle()
        await settle()
        await settle()
        await click(find('button[aria-label="Project: Gots"]'))
        await settle()
        const menu = () => find('[role="menu"][aria-label="Select Project"]')
        assert.ok(menu(), "the project picker is a menu")
        assert.equal(
          find('[role="dialog"][aria-label="Select Project"]'),
          null,
          "not a centred card",
        )
        const rows = [...menu()!.querySelectorAll('[role="menuitem"]')]
        assert.deepEqual(
          rows.map((row) => row.textContent?.trim()),
          ["Gots", "Website"],
        )
        await click(rows[1] ?? null)
        await settle()
        await until(() => !find('[role="menu"][aria-label="Select Project"]'), "a pick closes it")
        assert.ok(find('button[aria-label="Project: Website"]'), "the chip takes the pick")
        await click(find('button[aria-label="Project: Website"]'))
        await settle()
        assert.ok(menu(), "the menu opens again")
        await act(async () => {
          menu()!.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
          )
        })
        await settle()
        await until(() => !menu(), "Escape closes it")
      }, "/bot/p1/code/new"),
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("on a phone a side thread shows Steps in the composer, with nothing beside it", async () => {
  const realFetch = globalThis.fetch
  const todos = [
    { id: "1", content: "Read both quotes", status: "completed" },
    { id: "2", content: "Compare the cover", status: "in_progress" },
  ]
  globalThis.fetch = host(
    FEATURES,
    PROJECTS,
    [],
    [
      {
        id: 1,
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "c1",
            type: "function",
            function: { name: "todo_list", arguments: JSON.stringify({ todos }) },
          },
        ],
      },
      {
        id: 2,
        role: "tool",
        content: JSON.stringify({ revision: 1, todos }),
        tool_call_id: "c1",
        tool_name: "todo_list",
      },
    ],
  )
  try {
    await db.profiles.bulkPut([profile("phone")])
    await db.conversations.bulkPut([session("car", "Car insurance", { projectId: undefined })])
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/car"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        absent('aside[aria-label="The work"]', "no panel beside it on a phone")
        await until(() => Boolean(find('[data-slot="composer-box"] button[aria-label="1 of 2 steps done"]')))
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a session's work panel lists every pull request, folds finished ones and draws no pull request pill over the box, without Merge", async () => {
  const realFetch = globalThis.fetch
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } })
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    const path = url.slice(url.indexOf("/api/plugins/gots") + "/api/plugins/gots".length)
    if (path === "/info")
      return json({ features: ["projects", "prs_batch", "sessions", "todos", "session_merge"] })
    if (path === "/projects") return json({ projects: PROJECTS })
    if (path === "/runs/live") return json({ sessions: {}, run_ids: {} })
    if (path.startsWith("/prs?"))
      return json({
        prs: {
          "s-multi": [
            {
              repo: "gotsfather/hermesgots",
              number: 212,
              title: "Smoother drawer",
              state: "open",
              checks: "success",
              url: "https://github.com/thehaseebahmed/hermesgots/pull/212",
            },
            {
              repo: "gotsfather/hermesgots-site",
              number: 31,
              title: "Document the drawer",
              state: "open",
              checks: "pending",
              url: "https://github.com/thehaseebahmed/hermesgots-site/pull/31",
            },
            {
              repo: "gotsfather/hermesgots",
              number: 209,
              title: "Drawer spring",
              state: "closed",
              checks: null,
              url: "https://github.com/thehaseebahmed/hermesgots/pull/209",
            },
          ],
        },
      })
    if (url.includes("/messages?") || url.endsWith("/agents") || url.includes("/queue"))
      return json({ data: [], agents: [], items: [] })
    return json({})
  }) as typeof fetch
  try {
    await db.profiles.bulkPut([profile("multi")])
    await db.conversations.bulkPut([session("multi", "Smoother drawer")])
    await onDesktop(() =>
      mount(
        <MemoryRouter initialEntries={["/bot/p1/threads/multi"]}>
          <Routes>
            <Route path="/bot/:botId/*" element={<BotHubScreen />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await settle()
          await settle()
          await settle()
          const aside = find('aside[aria-label="The work"]')
          assert.ok(aside, "the work aside is beside the session")
          const work = aside?.textContent ?? ""
          assert.match(work, /Pull requests/)
          assert.match(work, /2 open/)
          assert.match(work, /#212 Smoother drawer/)
          assert.match(work, /#31 Document the drawer/)
          assert.match(work, /1 closed earlier/)
          assert.ok(!work.includes("#209 Drawer spring"), "the finished pull request starts folded")
          assert.ok(aside?.querySelector('a[href*="/pull/212"]'), "a pull request row opens on GitHub")
          assert.ok(aside?.querySelector('a[href*="/pull/31"]'))
          absent(
            'button[aria-label^="Pull request "]',
            "no work pill sits on top of the composer on a desktop",
          )
          assert.doesNotMatch(document.body.textContent ?? "", /\bMerge\b/)
          assert.doesNotMatch(document.body.textContent ?? "", /ready to merge/i)
          const fold = [...(aside?.querySelectorAll("button") ?? [])].find((b) =>
            b.textContent?.includes("closed earlier"),
          )
          await click(fold ?? null)
          assert.match(aside?.textContent ?? "", /#209 Drawer spring/)
          assert.match(aside?.textContent ?? "", /Closed/)
        },
      ),
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

const progressRows = (() => {
  const todos = [
    { id: "1", content: "Read the plan", status: "completed" },
    { id: "2", content: "Open the drawer", status: "completed" },
    { id: "3", content: "Measure the open", status: "completed" },
    { id: "4", content: "Keep the list still", status: "completed" },
    { id: "5", content: "Update the changelog", status: "completed" },
    { id: "6", content: "Compare the cover", status: "in_progress" },
    { id: "7", content: "Write the notes", status: "pending" },
  ]
  return [
    {
      id: 1,
      role: "assistant",
      content: "",
      tool_calls: [
        {
          id: "c1",
          type: "function",
          function: { name: "todo_list", arguments: JSON.stringify({ todos }) },
        },
      ],
    },
    {
      id: 2,
      role: "tool",
      content: JSON.stringify({ revision: 1, todos }),
      tool_call_id: "c1",
      tool_name: "todo_list",
    },
  ]
})()

test("a phone code session has composer Steps and still opens the work sheet from the header", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [], progressRows)
  try {
    await db.profiles.bulkPut([profile("ring")])
    await db.conversations.bulkPut([
      session("run", "Smoother drawer", {
        worktree: { branch: "feat/smoother-drawer", repos: [] },
      }),
    ])
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/run"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        const head = find("[data-thread-head]")!
        assert.match(head.textContent ?? "", /5 of 7 · Compare the cover/)
        assert.doesNotMatch(head.textContent ?? "", /Gots · feat\/smoother-drawer/)
        assert.equal(button("Open the work"), null, "the grey strip under the header is gone")
        const pill = head.querySelector<HTMLButtonElement>(
          'button[aria-label^="Smoother drawer. 5 of 7 steps done."]',
        )
        assert.ok(pill, "the pill is a button named for the session and its step")
        assert.equal(
          pill.getAttribute("aria-label"),
          "Smoother drawer. 5 of 7 steps done. Now: Compare the cover. Open the work.",
        )
        assert.ok(
          head.querySelector('[data-thread-pill] svg[viewBox="0 0 36 36"]'),
          "the ring wraps the coin",
        )
        assert.ok(
          head.querySelector('button[aria-label="Hermes’s profile"] svg[viewBox="0 0 36 36"]'),
          "the ring stays on the coin button",
        )
        const steps = find('button[aria-label="5 of 7 steps done"]')
        assert.ok(steps, "the phone composer shows Steps in a code session")
        await click(steps)
        assert.equal(steps.getAttribute("aria-expanded"), "true")
        assert.equal(find('[role="dialog"][aria-label="The work"]'), null)
        await click(pill)
        const sheet = find('[role="dialog"][aria-label="The work"]')
        assert.ok(sheet, "a tap on the pill's text opens the work sheet")
        assert.equal(sheet.querySelector("h2")?.textContent, "The work")
        const sub = sheet.querySelector("header p")
        assert.equal(sub?.textContent, "Gots · feat/smoother-drawer")
        assert.match(sub?.getAttribute("class") ?? "", /font-mono/, "project and branch in mono")
        assert.match(sheet.textContent ?? "", /Steps.*5 of 7/)
      },
    )
    await onDesktop(() =>
      mount(
        <MemoryRouter initialEntries={["/bot/p1/threads/run"]}>
          <Routes>
            <Route path="/bot/:botId/*" element={<BotHubScreen />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          const pane = () => find('aside[aria-label="The work"]')
          await until(() => (pane()?.textContent ?? "").includes("Compare the cover"))
          assert.match(pane()?.textContent ?? "", /Steps.*5 of 7/)
          assert.equal(find('button[aria-label="5 of 7 steps done"]'), null)
        },
      ),
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a waiting code session says Waiting for you on the phone pill", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [], progressRows)
  try {
    await db.profiles.bulkPut([profile("waits")])
    await db.conversations.bulkPut([
      session("run", "Smoother drawer", { planPending: true }),
    ])
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/run"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        const head = find("[data-thread-head]")!
        assert.match(head.textContent ?? "", /Waiting for you/)
        const line = [...head.querySelectorAll("p")].find((p) =>
          /Waiting for you/.test(p.textContent ?? ""),
        )
        assert.match(line?.getAttribute("class") ?? "", /text-info-ink/)
        assert.ok(
          head.querySelector('button[aria-label*="Waiting for you"]'),
          "the label says it too, not colour alone",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("on a desktop the code session's pill keeps project and branch and is not a button", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [], progressRows)
  try {
    await db.profiles.bulkPut([profile("wide-ring")])
    await db.conversations.bulkPut([
      session("run", "Smoother drawer", {
        worktree: { branch: "feat/smoother-drawer", repos: [] },
      }),
    ])
    await onDesktop(() =>
      mount(
        <MemoryRouter initialEntries={["/bot/p1/threads/run"]}>
          <Routes>
            <Route path="/bot/:botId/*" element={<BotHubScreen />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await settle()
          await settle()
          const head = find("[data-thread-head]")!
          assert.match(head.textContent ?? "", /Gots · feat\/smoother-drawer/)
          assert.doesNotMatch(head.textContent ?? "", /5 of 7 · Compare the cover/)
          assert.equal(
            head.querySelector('button[aria-label^="Smoother drawer."]'),
            null,
            "the work is already beside the chat, so the pill is not a button",
          )
          assert.ok(head.querySelector('svg[viewBox="0 0 36 36"]'), "the ring still shows")
        },
      ),
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a new code session lists its project's repositories to toggle, and starts nothing with all of them off", async () => {
  const realFetch = globalThis.fetch
  const wrote: { url: string; body: unknown }[] = []
  const projects = [
    {
      id: "gots",
      name: "Gots",
      created_at: (T - 86_400_000 * 30) / 1000,
      status: "ready",
      folders: [
        { path: "/w/hermesgots", git: true, repo: "gotsfather/hermesgots", branch: "main" },
        { path: "/w/website", git: true, repo: "gotsfather/website", branch: "main" },
      ],
    },
  ]
  globalThis.fetch = host(FEATURES, projects, wrote)
  try {
    await db.conversations.clear()
    await db.profiles.put(profile("repo-picks"))
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/code/new"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find('ul[aria-label="Repositories"]')), "the repository pills draw")
        const pills = () =>
          [...document.querySelectorAll('ul[aria-label="Repositories"] button')] as HTMLElement[]
        assert.deepEqual(
          pills().map((b) => b.getAttribute("aria-pressed")),
          ["true", "true"],
          "every repository starts chosen",
        )
        assert.match(
          find('ul[aria-label="Repositories"]')?.textContent ?? "",
          /gotsfather\/hermesgots.*gotsfather\/website/,
        )
        await click(pills()[1])
        assert.equal(pills()[1].getAttribute("aria-pressed"), "false", "a tap switches one off")
        assert.match(
          pills()[1].getAttribute("class") ?? "",
          /\bborder-dashed\b/,
          "a switched-off pill takes the dashed outline",
        )
        await click(pills()[1])
        assert.equal(pills()[1].getAttribute("aria-pressed"), "true", "and a second tap back on")
        await click(pills()[0])
        await click(pills()[1])
        assert.deepEqual(
          pills().map((b) => b.getAttribute("aria-pressed")),
          ["false", "false"],
        )
        await act(async () => {
          const box = find("textarea")
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
            box,
            "Build it",
          )
          box?.dispatchEvent(new Event("input", { bubbles: true }))
        })
        await click(find('form button[type="submit"]'))
        assert.equal(
          wrote.some((one) => one.url.endsWith("/workspace")),
          false,
          "Send starts no workspace with no repository chosen",
        )
        assert.equal(await db.conversations.count(), 0, "and writes no session")
        assert.equal(
          (find("textarea") as HTMLTextAreaElement).value,
          "Build it",
          "the words stay in the box",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("the repositories left chosen on a new code session ride its workspace call", async () => {
  const realFetch = globalThis.fetch
  const wrote: { url: string; body: unknown }[] = []
  const projects = [
    {
      id: "gots",
      name: "Gots",
      created_at: (T - 86_400_000 * 30) / 1000,
      status: "ready",
      folders: [
        { path: "/w/hermesgots", git: true, repo: "gotsfather/hermesgots", branch: "main" },
        { path: "/w/website", git: true, repo: "gotsfather/website", branch: "main" },
      ],
    },
  ]
  globalThis.fetch = host(FEATURES, projects, wrote)
  try {
    await db.conversations.clear()
    await db.profiles.put(profile("repo-workspace"))
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/code/new"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find('ul[aria-label="Repositories"]')), "the repository pills draw")
        const pills = () =>
          [...document.querySelectorAll('ul[aria-label="Repositories"] button')] as HTMLElement[]
        await click(pills()[1])
        assert.equal(pills()[1].getAttribute("aria-pressed"), "false", "the second repository is off")
        await act(async () => {
          const box = find("textarea")
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
            box,
            "Build it",
          )
          box?.dispatchEvent(new Event("input", { bubbles: true }))
        })
        await click(find('form button[type="submit"]'))
        await until(
          () => wrote.some((one) => one.url.endsWith("/workspace")),
          "the first send starts the worktree",
        )
        const made = (await db.conversations.toArray())[0]
        assert.deepEqual(made.startRepos, ["/w/hermesgots"], "the session keeps the chosen folder")
        const started = wrote.find((one) => one.url.endsWith("/workspace"))
        const body = (started?.body ?? {}) as { project_id?: string; repos?: string[] }
        assert.equal(body.project_id, "gots")
        assert.deepEqual(body.repos, ["/w/hermesgots"], "the host is asked for that folder alone")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("sending from a new code session flies the start coin into the header it creates", async () => {
  const realFetch = globalThis.fetch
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
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  try {
    await db.conversations.clear()
    await db.profiles.put(profile("coin-fly"))
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/code/new"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find('ul[aria-label="Repositories"]')), "the start draws")
        await act(async () => {
          const box = find("textarea")
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
            box,
            "Build it",
          )
          box?.dispatchEvent(new Event("input", { bubbles: true }))
        })
        await click(find('form button[type="submit"]'))
        assert.equal(seen.length, 1, "the send runs in a view transition")
        assert.equal(seen[0].morph, "coin", "the coin morph flag is on before the snapshot")
        assert.equal(seen[0].heads, 0, "the old page holds no thread header")
        assert.equal(seen[0].coins, 1, "and the start's own coin, named for the morph")
        await until(() => Boolean(find("[data-thread-head]")), "the thread's header is created")
        assert.ok(
          find("[data-thread-head] [data-thread-coin]"),
          "wearing the coin the start gave it",
        )
        await until(() => !find("[data-start-coin]"), "the start's coin gives way to the log")
        assert.equal(
          document.documentElement.dataset.morph,
          "coin",
          "the flag stays until the transition ends",
        )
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
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

const START_PROJECTS = [
  {
    id: "gots",
    name: "Gots",
    created_at: (T - 86_400_000 * 20) / 1000,
    status: "ready",
    folders: [
      { path: "/w/hermesgots", git: true, repo: "gotsfather/hermesgots", branch: "main" },
      { path: "/w/website-old", git: true, repo: "gotsfather/website-old", branch: "main" },
    ],
  },
  {
    id: "site",
    name: "Site",
    created_at: (T - 86_400_000 * 10) / 1000,
    status: "ready",
    folders: [
      { path: "/w/docs", git: true, repo: "gotsfather/docs", branch: "main" },
      { path: "/w/site", git: true, repo: "gotsfather/site", branch: "main" },
    ],
  },
]

test("a new code session reopens on the remembered project with its repositories", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, START_PROJECTS, [])
  try {
    await db.conversations.clear()
    await db.profiles.clear()
    await db.profiles.put(profile("remembered-open"))
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/code/new"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find('button[aria-label="Project: Site"]')), "the default start")
        await pickProject("Gots")
        await until(() => Boolean(find('button[aria-label="Project: Gots"]')), "the project pick")
        await until(() => repoPills().length === 2, "Gots' repositories draw")
        await click(document.querySelectorAll('ul[aria-label="Repositories"] button')[1] ?? null)
        assert.equal(repoPills()[1]?.on, false, "the second repository switches off")
      },
    )
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/code/new"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(
          () => Boolean(find('button[aria-label="Project: Gots"]')) && repoPills().length === 2,
          "the remembered project and its repositories open",
        )
        assert.deepEqual(
          repoPills(),
          [
            { name: "gotsfather/hermesgots", on: true },
            { name: "gotsfather/website-old", on: false },
          ],
          "the remembered project's chosen repositories come back",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
    globalThis.localStorage.clear()
  }
})

test("a new code session keeps each project's repository choice while switching projects", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, START_PROJECTS, [])
  try {
    await db.conversations.clear()
    await db.profiles.clear()
    await db.profiles.put(profile("remembered-switch"))
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/code/new"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => repoPills().length === 2, "Site's repositories draw")
        await click(document.querySelectorAll('ul[aria-label="Repositories"] button')[1] ?? null)
        assert.deepEqual(
          repoPills().map((pill) => pill.on),
          [true, false],
          "Site's second repository switches off",
        )
        await pickProject("Gots")
        await until(
          () => Boolean(find('button[aria-label="Project: Gots"]')) && repoPills().length === 2,
          "Gots opens",
        )
        await click(document.querySelectorAll('ul[aria-label="Repositories"] button')[0] ?? null)
        assert.deepEqual(
          repoPills().map((pill) => pill.on),
          [false, true],
          "Gots' first repository switches off",
        )
        await pickProject("Site")
        await until(() => Boolean(find('button[aria-label="Project: Site"]')), "Site opens again")
        assert.deepEqual(
          repoPills().map((pill) => pill.on),
          [true, false],
          "Site keeps its own repository choice",
        )
        await pickProject("Gots")
        await until(() => Boolean(find('button[aria-label="Project: Gots"]')), "Gots opens again")
        assert.deepEqual(
          repoPills().map((pill) => pill.on),
          [false, true],
          "Gots keeps its own repository choice",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
    globalThis.localStorage.clear()
  }
})

test("nested chats hide the phone dock and keep the correct desktop place selected", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(FEATURES, PROJECTS, [])
  const order = moveNavigationPlace(moveNavigationPlace(DEFAULT_PLACE_ORDER, "threads", 0), "code", 1)
  try {
    await db.conversations.clear()
    await db.profiles.clear()
    await db.profiles.put(profile("place-highlight"))
    await db.conversations.bulkPut([
      session("sess1", "Fix the login bug"),
      session("chat1", "Car insurance renewal", { projectId: undefined }),
    ])
    await saveSettings({ placeOrder: order })
    for (const [path, place] of [
      ["/bot/p1/threads/sess1", "Code"],
      ["/bot/p1/threads/chat1", "Threads"],
    ] as const) {
      await onCode(async () => {
        await until(() => Boolean(find("[data-thread-head]")), "the nested chat opens")
        absent('nav[aria-label="Places"]', "a nested chat keeps its phone composer clear")
      }, path)
      await onDesktop(() =>
        onCode(async () => {
          const selected = () => [
            ...document.querySelectorAll('nav[aria-label="Places"] button[aria-current="page"]'),
          ].map((item) => item.textContent?.trim())
          await until(() => selected().includes(place), `${path} marks ${place} in the sidebar`)
          assert.deepEqual(selected(), [place], "only the current place is marked")
        }, path),
      )
    }
  } finally {
    globalThis.fetch = realFetch
    await db.settings.clear()
    await db.conversations.clear()
    await db.profiles.clear()
    globalThis.localStorage.clear()
  }
})

test("after a picked batch is archived, the places still open", async () => {
  const realFetch = globalThis.fetch
  const base = host([...FEATURES, "closes", "session_archive", "batch"], PROJECTS, [])
  globalThis.fetch = (async (input, init) => {
    if (init?.method === "POST") return new Response(JSON.stringify({ id: "b1" }), { status: 202 })
    return base(input, init)
  }) as typeof fetch
  window.history.replaceState(null, "", "/bot/p1/chat")
  try {
    await db.profiles.put(profile("batch"))
    await db.conversations.bulkPut([
      session("one", "First idle", { updatedAt: T - 86_400_000 * 2 }),
      session("two", "Second idle", { updatedAt: T - 86_400_000 * 2 }),
    ])
    await mount(
      <BrowserRouter useTransitions={false}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </BrowserRouter>,
      async () => {
        await until(() => Boolean(find('nav[aria-label="Places"] button[aria-label^="More"]')), "places draw")
        await click(find('nav[aria-label="Places"] button[aria-label^="More"]'))
        await click(find('[data-more-place="code"]'))
        await until(() => window.location.pathname === "/bot/p1/code", "Code opens")
        const row = (words: string) =>
          [...document.querySelectorAll("[data-pick]")].find((b) => b.textContent?.includes(words)) ?? null
        await until(() => Boolean(row("First idle")), "the sessions draw")
        await act(async () => {
          row("First idle")?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
        })
        await settle()
        await click(row("Second idle"))
        await click(find('[role="toolbar"] button[aria-label="Archive"]'))
        await until(() => Boolean(find('[role="alertdialog"]')), "archive asks first")
        await click(button("Archive"))
        await until(() => !find('[role="alertdialog"]'), "the question closes")
        await settle()
        await new Promise((resolve) => setTimeout(resolve, 50))
        await settle()
        assert.equal((window.history.state as { gotsOverlay?: string } | null)?.gotsOverlay, undefined, "no overlay entry is left behind")
        await click(find('nav[aria-label="Places"] button[aria-label="Chat"]'))
        await until(() => window.location.pathname === "/bot/p1/chat", "Chat opens from the places")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
    window.history.replaceState(null, "", "/")
  }
})
