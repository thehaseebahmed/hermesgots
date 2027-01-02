import { openPlaceWriter } from "./place-writer-kit"
/**
 * Routines with a real bot: the host's jobs as a day plan, a routine's page with its runs, and the
 * controls the host offers; Skip stays hidden, since no host can skip one run yet.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Profile } from "@/lib/db"
import { hostConnection } from "@/lib/host-stream"
import { BotHubScreen } from "@/screens/bot-hub"
import { LegacyLink } from "@/screens/legacy-links"
import { absent, click, find, installViewTransitions, mount, settle } from "./component-kit"

const T = Date.now()
const iso = (ms: number) => new Date(ms).toISOString()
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

const cron = (expr: string) => ({ kind: "cron", expr, display: expr })
const JOBS = [
  {
    id: "brief",
    name: "Morning brief",
    prompt: "Sum up my unread mail",
    skills: ["web-search"],
    deliver: "gots",
    schedule: cron("0 8 * * *"),
    enabled: true,
    state: "scheduled",
    next_run_at: iso(T + 3_600_000),
    last_run_at: iso(T - 86_400_000),
    last_status: "ok",
  },
  {
    id: "backup",
    name: "Back up notes",
    prompt: "Copy my notes to the drive",
    skills: [],
    deliver: "local",
    schedule: cron("0 2 * * *"),
    enabled: true,
    state: "scheduled",
    next_run_at: iso(T + 20 * 3_600_000),
    last_status: "error",
    last_error: "PermissionError: /mnt/drive is read-only",
    failure_streak: 3,
  },
  {
    id: "fares",
    name: "Watch fares",
    prompt: "Check fares to Lisbon",
    skills: [],
    deliver: "gots",
    schedule: { kind: "interval", minutes: 120, display: "every 120m" },
    enabled: false,
    state: "paused",
  },
]
const RUNS = {
  jobs: {
    brief: [
      {
        id: "r1",
        status: "completed",
        started_at: (T - 86_400_000) / 1000,
        finished_at: (T - 86_400_000 + 26_000) / 1000,
        session_id: "s-brief",
      },
    ],
  },
}

const main = () => find("main")?.textContent ?? ""
const button = (words: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === words) ?? null

/** A fake host. With `away`, anything outside Routines' own reads fails, as an unreachable host does. */
function host(features: string[], wrote: { url: string; body: unknown }[], away = false) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    const own = path === "/info" || path.startsWith("/api/jobs") || path.startsWith("/cron/")
    if (away && !own) throw new TypeError("Failed to fetch")
    if (init?.method === "POST" || init?.method === "DELETE") {
      wrote.push({ url: path, body: JSON.parse(String(init?.body ?? "{}")) })
      const id = path.split("/")[3]
      return new Response(JSON.stringify({ job: JOBS.find((j) => j.id === id) ?? JOBS[0] }))
    }
    if (path === "/info") return new Response(JSON.stringify({ features }))
    if (path === "/api/jobs") return new Response(JSON.stringify({ jobs: JOBS }))
    if (path.startsWith("/cron/runs")) return new Response(JSON.stringify(RUNS))
    if (path.startsWith("/api/sessions/") && path.includes("/messages"))
      return new Response(JSON.stringify({ data: [] }))
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
}

async function on(address: string, body: () => Promise<void>) {
  await mount(
    <MemoryRouter initialEntries={[address]}>
      <Routes>
        <Route path="/routines/*" element={<LegacyLink />} />
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    body,
  )
}

test("Routines draws the host's jobs as a day plan, failing first", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(["cron_runs"], [])
  try {
    await db.profiles.bulkPut([profile("plan")])
    await on("/bot/p1/routines", async () => {
      await settle()
      await settle()
      await settle()
      const needs = find('section[aria-label="Needs you"]')?.textContent ?? ""
      assert.match(needs, /Failed 3 times in a row/)
      assert.match(needs, /read-only/)
      assert.match(main(), /1 needs you\. Next up: Morning brief\./)
      assert.ok(find('section[aria-label="Next up: Morning brief"]'), "the next run, large")
      assert.ok(
        find('section[aria-label="Next up: Morning brief"] figure blockquote.line-clamp-2'),
        "on a phone, what it said last is capped at two lines",
      )
      assert.match(find('section[aria-label="Paused"]')?.textContent ?? "", /Watch fares/)
      assert.equal(button("Skip this run"), null, "no host can skip one run yet")
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("a wider next-up card caps what it said at three lines", async () => {
  const realFetch = globalThis.fetch
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  globalThis.fetch = host(["cron_runs"], [])
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0 }) as DOMRect
  try {
    await db.profiles.bulkPut([profile("plan")])
    await on("/bot/p1/routines", async () => {
      await settle()
      await settle()
      await settle()
      assert.ok(
        find('section[aria-label="Next up: Morning brief"] figure blockquote.line-clamp-3'),
        "wider, what it said last is capped at three lines",
      )
    })
  } finally {
    globalThis.fetch = realFetch
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.profiles.clear()
  }
})

test("a routine page header's coin opens the bot profile with the face morph", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(["cron_runs"], [])
  const vt = installViewTransitions()
  try {
    await db.profiles.bulkPut([profile("routinecoin")])
    await on("/bot/p1/routines/brief", async () => {
      for (let i = 0; i < 4; i++) await settle()
      const coin = find('button[aria-label="Hermes’s profile"]')
      assert.ok(coin, "the routine page's coin is a profile button")
      assert.ok(coin.querySelector("[data-bot-face]"), "the coin is the face morph source")
      await click(coin)
      await settle()
      assert.ok(find('[aria-label="Profile sections"]'), "the profile opens")
      assert.equal(document.documentElement.dataset.morph, "face", "the move is a face morph")
      assert.equal(document.documentElement.dataset.morphDir, "forward", "forward opens it")
      await vt.endAll()
      assert.equal(document.documentElement.dataset.morph, undefined, "the flag clears")
    })
  } finally {
    vt.restore()
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("a routine's page shows its runs, and pausing it tells the host", async () => {
  const wrote: { url: string; body: unknown }[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = host(["cron_runs"], wrote)
  try {
    await db.profiles.bulkPut([profile("page")])
    await on("/bot/p1/routines/brief", async () => {
      await settle()
      await settle()
      await settle()
      assert.match(main(), /Morning brief/)
      assert.match(find('section[aria-label="Runs"]')?.textContent ?? "", /Succeeded.*26s/)
      const runRow = find('section[aria-label="Runs"] div > button')
      assert.match(runRow?.className ?? "", /px-3/, "run rows keep their inset on hover")
      const dayLabel = [
        ...document.querySelectorAll('section[aria-label="Runs"] div > span'),
      ].find((one) => one.className.includes("font-semibold"))
      assert.match(dayLabel?.className ?? "", /px-3/, "the day label lines up with its rows")
      assert.equal(button("Skip the next run"), null)
      absent('section[aria-label="What it does"] button', "no Edit where the host can't edit")
      await click(find('button[aria-label="Routine options"]'))
      await settle()
      await click(button("Pause"))
      await settle()
      assert.deepEqual(wrote.at(-1), { url: "/api/jobs/brief/pause", body: {} })
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("with the host's edit, the form saves only what changed", async () => {
  const wrote: { url: string; body: unknown }[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = host(["cron_runs", "routine_edit"], wrote)
  try {
    await db.profiles.bulkPut([profile("edit")])
    await on("/bot/p1/routines/brief", async () => {
      await settle()
      await settle()
      await settle()
      await click(button("Edit"))
      await settle()
      const field = find('input[value="08:00"]') as HTMLInputElement
      assert.ok(field, "the time it runs at")
      const prompt = find("textarea") as HTMLTextAreaElement
      assert.equal(prompt.rows, 8, "What it does starts taller")
      assert.match(
        prompt.parentElement?.className ?? "",
        /overflow-hidden/,
        "its scrollbar stays inside the corners",
      )
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
      set.call(field, "09:30")
      await act(async () => {
        field.dispatchEvent(new Event("input", { bubbles: true }))
      })
      await settle()
      await click(button("Save"))
      await settle()
      assert.deepEqual(wrote.at(-1), { url: "/cron/jobs/brief", body: { schedule: "30 9 * * *" } })
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("a silent run says No response, and Open this run opens a full page rather than a sheet", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    if (path === "/info") return new Response(JSON.stringify({ features: ["cron_runs"] }))
    if (path === "/api/jobs") return new Response(JSON.stringify({ jobs: JOBS }))
    if (path.startsWith("/cron/runs")) return new Response(JSON.stringify(RUNS))
    if (url.includes("/api/sessions/s-brief/messages"))
      return new Response(
        JSON.stringify({
          data: [
            { id: 1, role: "user", content: "Sum up my unread mail", timestamp: 1 },
            { id: 2, role: "assistant", content: "[SILENT]", finish_reason: "stop", timestamp: 2 },
          ],
        }),
      )
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  try {
    await db.profiles.bulkPut([profile("silent")])
    await on("/bot/p1/routines/brief", async () => {
      await settle()
      await settle()
      await settle()
      assert.match(main(), /No response/, "a silent run reads friendly, not [SILENT]")
      assert.doesNotMatch(main(), /\[SILENT\]/)
      await click(button("Open this run"))
      await settle()
      await settle()
      absent('[role="dialog"]', "the run is not a small sheet")
      assert.ok(find('[role="log"]'), "the run draws the thread log")
      assert.match(main(), /Sum up my unread mail/, "the run reads as its own page")
      assert.match(main(), /No response/)
      assert.match(document.body.textContent ?? "", /A run can’t be continued/)
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("a bot's run route opens the run as a page and its back returns to Main chat", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(["cron_runs"], [])
  try {
    await db.profiles.bulkPut([profile("run")])
    await on("/bot/p1/routines/run/s-brief", async () => {
      for (let i = 0; i < 6; i++) await settle()
      assert.match(
        find("[data-thread-head]")?.textContent ?? "",
        /Morning brief/,
        "the run page names its routine",
      )
      assert.match(main(), /Sum up my unread mail/, "and its request")
      assert.match(document.body.textContent ?? "", /A run can’t be continued/)
      const back = find('button[aria-label="Back to Main chat"]')
      await click(back)
      for (let i = 0; i < 3; i++) await settle()
      assert.ok(find('textarea[aria-label="Message Hermes"]'), "back lands on Main chat, with its full box")
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("a run header's coin opens the bot profile with the face morph", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(["cron_runs"], [])
  const vt = installViewTransitions()
  try {
    await db.profiles.bulkPut([profile("runcoin")])
    await on("/bot/p1/routines/run/s-brief", async () => {
      for (let i = 0; i < 6; i++) await settle()
      const coin = find('button[aria-label="Hermes’s profile"]')
      assert.ok(coin, "the run header's coin is a profile button")
      await click(coin)
      await settle()
      assert.ok(find('[aria-label="Profile sections"]'), "the profile opens")
      assert.equal(document.documentElement.dataset.morph, "face", "the move is a face morph")
      assert.equal(document.documentElement.dataset.morphDir, "forward", "forward opens the profile")
      await vt.endAll()
      assert.equal(document.documentElement.dataset.morph, undefined, "the flag clears when it ends")
    })
  } finally {
    vt.restore()
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("a cold /routines/run address finds the bot that holds the run and opens it", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(["cron_runs"], [])
  try {
    await db.profiles.bulkPut([profile("link")])
    await on("/routines/run/s-brief", async () => {
      for (let i = 0; i < 8; i++) await settle()
      assert.match(
        find("[data-thread-head]")?.textContent ?? "",
        /Morning brief/,
        "the address resolves to the run's own screen",
      )
      assert.match(main(), /Sum up my unread mail/)
      assert.match(document.body.textContent ?? "", /A run can’t be continued/)
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("an ask the host never took goes back in the box, not into the plan", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host(["cron_runs", "routine_edit"], [], true)
  try {
    await db.profiles.bulkPut([profile("away")])
    await on("/bot/p1/routines", async () => {
      await settle()
      await settle()
      await settle()
      await openPlaceWriter()
      const box = find("form textarea[aria-label]") as HTMLTextAreaElement
      assert.ok(box, "the ask box")
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
      set.call(box, "every Friday, list my open pull requests")
      await act(async () => {
        box.dispatchEvent(new Event("input", { bubbles: true }))
      })
      await act(async () => {
        box.form!.requestSubmit()
      })
      await settle()
      await settle()
      await settle()
      const again = find("form textarea[aria-label]") as HTMLTextAreaElement
      assert.equal(again.value, "every Friday, list my open pull requests", "the words come back")
      assert.doesNotMatch(
        main(),
        /Setting up|In a chat|answered/i,
        "no row for an ask that never went",
      )
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

const RUN_VIEW_ROWS = [
  { id: 1, role: "user", content: "Sum up my unread mail", timestamp: 1 },
  {
    id: 2,
    role: "assistant",
    content: "",
    timestamp: 2,
    tool_calls: [{ id: "c1", function: { name: "read_file", arguments: "{\"path\":\"mail.txt\"}" } }],
  },
  { id: 3, role: "tool", tool_call_id: "c1", content: "3 unread messages", timestamp: 3 },
  { id: 4, role: "assistant", content: "You have three unread messages.", timestamp: 4 },
]

/** A host that answers the run's session with a transcript the thread log can draw. */
function transcriptHost(rows: unknown[]) {
  return (async (input: RequestInfo | URL) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    const json = (body: unknown) => new Response(JSON.stringify(body))
    if (path === "/info") return json({ features: ["cron_runs"] })
    if (path === "/api/jobs") return json({ jobs: JOBS })
    if (path.startsWith("/cron/runs")) return json(RUNS)
    if (path.includes("/api/sessions/s-brief/messages")) return json({ data: rows })
    if (path.endsWith("/runs/live")) return json({ run_ids: {} })
    if (path.endsWith("/agents")) return json({ agents: [] })
    return new Response("{}", { status: 404 })
  }) as typeof fetch
}

test("a run opens in the thread view", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = transcriptHost(RUN_VIEW_ROWS)
  try {
    await db.profiles.bulkPut([profile("view")])
    await db.conversations.put({
      id: "c-brief",
      profileId: "p1",
      hermesSessionId: "s-brief",
      title: "Morning brief",
      createdAt: 1,
      updatedAt: 1,
    })
    await on("/bot/p1/routines/run/s-brief", async () => {
      for (let i = 0; i < 8; i++) await settle()
      const log = find('[role="log"]')
      assert.ok(log, "the run draws the thread log")
      assert.match(log?.textContent ?? "", /Sum up my unread mail/)
      assert.match(log?.textContent ?? "", /You have three unread messages\./)
      assert.ok(log?.querySelector('[data-slot="my-bubble"]'), "the prompt is a thread bubble")
      assert.ok(
        [...(log?.querySelectorAll("button") ?? [])].some((one) =>
          /Show how it worked|Worked for/.test(one.textContent ?? ""),
        ),
        "the run draws the thread's work control",
      )
      const head = find("[data-thread-head]")
      assert.ok(head, "the run draws the thread bar")
      assert.match(head?.textContent ?? "", /Morning brief/)
      assert.match(head?.textContent ?? "", /at .+ · Succeeded/)
      assert.match(document.body.textContent ?? "", /A run can’t be continued\./)
      absent('textarea[aria-label="Message Hermes"]', "a run shows no composer")
    })
    await on("/bot/p1/threads/c-brief", async () => {
      for (let i = 0; i < 8; i++) await settle()
      const log = find('[role="log"]')
      assert.ok(log, "a normal thread draws its log")
      assert.match(log?.textContent ?? "", /Sum up my unread mail/)
      assert.match(log?.textContent ?? "", /You have three unread messages\./)
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    await db.conversations.clear()
  }
})

test("a cron frame wakes the Routines screen's jobs and runs", async () => {
  const realFetch = globalThis.fetch
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const encoder = new TextEncoder()
  const jobReads: string[] = []
  const runReads: string[] = []
  let jobs = JOBS
  try {
    await db.profiles.bulkPut([profile("routine-stream")])
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const at = url.pathname.indexOf("/api/plugins/gots")
      const path = at >= 0 ? url.pathname.slice(at + "/api/plugins/gots".length) : url.pathname
      if (url.pathname === "/health") return new Response(JSON.stringify({ status: "ok" }))
      if (path === "/info")
        return new Response(JSON.stringify({ features: ["host_events", "cron_runs"] }))
      if (path === "/host/events") {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            streams.push(controller)
            controller.enqueue(
              encoder.encode(
                `event: hello\ndata: ${JSON.stringify({
                  version: "0.1.0",
                  profiles: ["default"],
                  cursors: { default: 1 },
                  since: "first-token",
                })}\n\n`,
              ),
            )
          },
        })
        return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })
      }
      if (path === "/api/jobs") {
        jobReads.push(url.pathname + url.search)
        return new Response(JSON.stringify({ jobs }))
      }
      if (path.startsWith("/cron/runs")) {
        runReads.push(path)
        return new Response(JSON.stringify({ jobs: {} }))
      }
      if (path === "/skills") return new Response(JSON.stringify({ skills: [] }))
      if (url.pathname.startsWith("/api/sessions/") && url.pathname.includes("/messages"))
        return new Response(JSON.stringify({ data: [] }))
      return new Response(JSON.stringify({}), { status: 404 })
    }) as typeof fetch
    await on("/bot/p1/routines", async () => {
      for (let i = 0; i < 100 && hostConnection("https://routine-stream.invalid").state !== "stream"; i += 1)
        await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
      assert.equal(hostConnection("https://routine-stream.invalid").state, "stream")
      await settle()
      const jobsBefore = jobReads.length
      const runsBefore = runReads.length
      jobs = [{ ...JOBS[0], name: "Evening brief" }]
      await act(async () => {
        streams[0]?.enqueue(
          encoder.encode(
            `event: cron\ndata: ${JSON.stringify({ profile: "default", cursor: 2, since: "t2" })}\n\n`,
          ),
        )
      })
      for (let i = 0; i < 40; i += 1) {
        await act(async () => new Promise((resolve) => setTimeout(resolve, 25)))
        if (
          jobReads.length > jobsBefore &&
          runReads.length > runsBefore &&
          (find("main")?.textContent ?? "").includes("Evening brief")
        )
          break
      }
      assert.ok(jobReads.length > jobsBefore, "a cron frame rereads the routines' jobs")
      assert.ok(runReads.length > runsBefore, "a cron frame rereads the routines' runs")
      assert.ok((find("main")?.textContent ?? "").includes("Evening brief"), "the screen shows the new jobs")
    })
  } finally {
    for (const controller of streams) {
      try {
        controller.close()
      } catch {
        // already closed
      }
    }
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})
