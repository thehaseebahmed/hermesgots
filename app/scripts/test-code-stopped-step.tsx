/**
 * A code session's work panel, the run still going and ended: the step it is on spins only while the
 * session runs, and a stopped session draws that step with a pause mark and no spinner. A run the
 * host cannot stream still goes, so its step spins and moves on as the agent's list does.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Conversation, type Profile } from "@/lib/db"
import { refreshRuns } from "@/lib/live-runs"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, settle, until } from "./component-kit"

const T = Date.now()
const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: "https://stopped-step.invalid/v1",
  apiKey: "own",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const PROJECTS = [
  {
    id: "gots",
    name: "Gots",
    created_at: (T - 86_400_000 * 30) / 1000,
    status: "ready",
    folders: [{ path: "/w/hermesgots", git: true, repo: "gotsfather/hermesgots", branch: "main" }],
  },
]

/** The agent's own last list: one item it never finished before its run ended. */
const TODOS = {
  revision: 3,
  todos: [
    { id: "1", content: "Read the failing test", status: "completed" },
    { id: "2", content: "Find what changed", status: "completed" },
    { id: "3", content: "Run the sync tests", status: "in_progress" },
    { id: "4", content: "Write a case", status: "pending" },
  ],
}

const ROWS = [
  { id: 1, role: "user", content: "Fix the sync tests", timestamp: 1 },
  {
    id: 2,
    role: "assistant",
    content: "",
    timestamp: 2,
    tool_calls: [
      {
        id: "c1",
        type: "function",
        function: { name: "todo_list", arguments: JSON.stringify({ todos: TODOS.todos }) },
      },
    ],
  },
  {
    id: 3,
    role: "tool",
    content: JSON.stringify(TODOS),
    tool_call_id: "c1",
    tool_name: "todo_list",
    timestamp: 3,
  },
  { id: 4, role: "assistant", content: "Half way through.", finish_reason: "stop", timestamp: 4 },
]

/** The rows once the agent has finished the step it was on and taken up the next. */
const MOVED_ON = ROWS.map((row) =>
  row.role === "tool"
    ? {
        ...row,
        content: JSON.stringify({
          revision: 4,
          todos: TODOS.todos.map((todo) => ({
            ...todo,
            status: todo.id === "4" ? "in_progress" : "completed",
          })),
        }),
      }
    : row,
)

interface Host {
  /** The sessions the plugin's live answer names: {} when the run has ended. */
  running: Record<string, string>
  /** Hermes dropped the run's event stream, which it does minutes after nobody watches it. */
  streamGone?: boolean
  rows?: typeof ROWS
}

/** The plugin and its Hermes host, read afresh on every request so a test can move it on. */
function serve(host: Host) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    if (init?.method === "POST" || init?.body) return new Response(JSON.stringify({ ok: true }))
    if (host.streamGone && path.startsWith("/v1/runs/r1/events"))
      return new Response(
        JSON.stringify({ error: { message: "Run not found: r1", code: "run_not_found" } }),
        { status: 404, headers: { "Content-Type": "application/json" } },
      )
    if (path.startsWith("/v1/runs/r1/events"))
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("event: ping\ndata: {}\n\n"))
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    if (path === "/info")
      return new Response(JSON.stringify({ features: ["projects", "prs_batch", "sessions", "todos"] }))
    if (path === "/projects") return new Response(JSON.stringify({ projects: PROJECTS }))
    if (path.startsWith("/runs/live"))
      return new Response(
        JSON.stringify({
          sessions: host.running,
          run_ids: Object.fromEntries(Object.keys(host.running).map((session) => [session, "r1"])),
          waiting: {},
          ended: {},
        }),
      )
    if (path.startsWith("/prs?")) return new Response(JSON.stringify({ prs: {} }))
    if (/^\/api\/sessions\/[^/]+\/messages(\?|$)/.test(path))
      return new Response(JSON.stringify({ data: host.rows ?? ROWS }))
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
}

/** A wide window, where the work panel stands beside the thread instead of behind the header pill. */
function onDesktop(body: () => Promise<void>) {
  const real = Element.prototype.getBoundingClientRect
  const realWidth = window.innerWidth
  window.innerWidth = 1440
  Element.prototype.getBoundingClientRect = function () {
    return { ...real.call(this), width: 1440, height: 900 }
  }
  return body().finally(() => {
    Element.prototype.getBoundingClientRect = real
    window.innerWidth = realWidth
  })
}

/** Opens the session from the Code board, on whichever band the host's answer puts it, and reads its steps. */
async function openSession(host: Host, read: () => void | Promise<void>) {
  const realFetch = globalThis.fetch
  globalThis.fetch = serve(host)
  try {
    await db.conversations.clear()
    await db.profiles.clear()
    await db.profiles.put(profile)
    await db.conversations.put({
      id: "stopped-step",
      profileId: "p1",
      hermesSessionId: "s-stopped-step",
      title: "Fix the sync tests",
      projectId: "gots",
      createdAt: T - 86_400_000,
      updatedAt: T - 60_000,
      changedAt: T - 60_000,
    } as Conversation)
    await onDesktop(async () => {
      await mount(
        <MemoryRouter initialEntries={["/bot/p1/code"]}>
          <Routes>
            <Route path="/bot/:botId/*" element={<BotHubScreen />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await until(
            () =>
              Boolean(
                find('section[aria-label="Idle"] button, section[aria-label="Working"] button'),
              ),
            "the session is on the board",
          )
          await click(
            find('section[aria-label="Idle"] button, section[aria-label="Working"] button'),
          )
          await settle()
          await settle()
          await read()
        },
      )
    })
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
}

const RUNNING = { "s-stopped-step": "running" }

const stepRows = () =>
  [...(find('aside[aria-label="The work"] section[aria-label="Steps"]')?.querySelectorAll("li") ?? [])].map(
    (li) => ({
      text: li.textContent?.trim() ?? "",
      spinner: Boolean(li.querySelector('svg[data-slot="spinner"]')),
      paused: Boolean(li.querySelector('svg[class*="lucide-pause"]')),
    }),
  )

test("a stopped session's last step reads stopped, not running", async () => {
  await openSession({ running: {} }, () => {
    const rows = stepRows()
    assert.deepEqual(
      rows.map((row) => row.text),
      ["2 done", "Run the sync tests", "Write a case"],
      "the step it stopped on keeps its place",
    )
    const stopped = rows.find((row) => row.text === "Run the sync tests")
    assert.equal(stopped?.spinner, false, "a stopped session's step does not spin")
    assert.equal(stopped?.paused, true, "it wears a pause mark")
    assert.equal(
      rows.filter((row) => row.spinner).length,
      0,
      "nothing in the panel claims to be running",
    )
  })
})

test("a session whose run is going still wears a spinning step", async () => {
  await openSession({ running: RUNNING }, () => {
    const rows = stepRows()
    const running = rows.find((row) => row.text === "Run the sync tests")
    assert.equal(running?.spinner, true, "the step it is on spins while the run goes")
    assert.equal(running?.paused, false, "and wears no pause mark")
  })
})

test("a session whose run the host cannot stream still wears a spinning step", async () => {
  await openSession({ running: RUNNING, streamGone: true }, () => {
    assert.match(
      find('aside[aria-label="Sidebar"] section[aria-label="Working"]')?.textContent ?? "",
      /Fix the sync tests/,
      "the sidebar says the session works",
    )
    assert.ok(find('main [role="status"]'), "and so does the chat")
    const running = stepRows().find((row) => row.text === "Run the sync tests")
    assert.equal(running?.spinner, true, "so the step it is on spins")
    assert.equal(running?.paused, false, "and wears no pause mark")
  })
})

test("the steps move on while the host cannot stream the run", async () => {
  const host: Host = { running: RUNNING, streamGone: true }
  await openSession(host, async () => {
    host.rows = MOVED_ON
    await act(async () => refreshRuns(profile))
    await until(
      () => stepRows().some((row) => row.text === "Write a case" && row.spinner),
      "the next step spins once the agent takes it up",
    )
    assert.deepEqual(
      stepRows().map((row) => row.text),
      ["3 done", "Write a case"],
      "and the finished one folds with the rest",
    )
  })
})
