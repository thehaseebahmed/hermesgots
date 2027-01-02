/**
 * Runs and routines follow the host stream and the host batch: a cron frame wakes one bot's jobs
 * while the stream is open, and a host without a stream reads runs and jobs in one batch per origin.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import type { Profile } from "@/lib/db"
import { hostConnection } from "@/lib/host-stream"
import { useLiveRuns } from "@/lib/live-runs"
import { watchRequests } from "@/lib/net-watch"
import { readReads } from "@/lib/read-sync"
import { useBotsJobs } from "@/lib/routines-today"
import { mount } from "./component-kit"

const profile = (origin: string, id: string, slug: string, createdAt: number): Profile => ({
  id,
  name: slug === "default" ? "Hermes" : slug,
  baseUrl: slug === "default" ? `${origin}/v1` : `${origin}/p/${slug}/v1`,
  apiKey: slug === "default" ? "default-key" : `key-${slug}`,
  model: "",
  botId: id,
  hermesProfile: slug,
  createdAt,
  updatedAt: createdAt,
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })

async function waitFor(ok: () => boolean, ms: number, words: string) {
  for (let waited = 0; waited <= ms && !ok(); waited += 50)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
  assert.ok(ok(), words)
}

function JobsOnly({ bots }: { bots: Profile[] }) {
  const jobs = useBotsJobs(bots)
  return (
    <p data-slot="jobs">
      {bots
        .map((bot) => `${bot.id}:${(jobs.get(bot.id) ?? []).length}`)
        .join(" ")}
    </p>
  )
}

function Work({ bots }: { bots: Profile[] }) {
  const runs = useLiveRuns(bots)
  const jobs = useBotsJobs(bots)
  return (
    <div>
      {bots.map((bot) => {
        const running = [...(runs.get(bot.id)?.running ?? [])].sort().join(",")
        const ids = (jobs.get(bot.id) ?? [])
          .map((job) => (job as { id?: unknown }).id)
          .filter((id): id is string => typeof id === "string")
          .join(",")
        return (
          <p key={bot.id} data-slot={`bot-${bot.id}`}>
            {running}|{ids}
          </p>
        )
      })}
    </div>
  )
}

test("a cron event wakes one bot's routines", async () => {
  const origin = "https://cron-work.invalid"
  const bots = [profile(origin, "host-default", "default", 1), profile(origin, "bot-2", "p2", 2)]
  const realFetch = globalThis.fetch
  const asked: { url: URL; authorization: string | null }[] = []
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const encoder = new TextEncoder()
  try {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const authorization = new Headers(init?.headers).get("Authorization")
      asked.push({ url, authorization })
      if (url.pathname === "/health") return json({ status: "ok" })
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: ["host_events"] })
      if (url.pathname === "/api/plugins/gots/host/events") {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            streams.push(controller)
            controller.enqueue(
              encoder.encode(
                `event: hello\ndata: ${JSON.stringify({
                  version: "0.1.0",
                  profiles: ["default", "p2"],
                  cursors: { default: 1, p2: 1 },
                  since: "first-token",
                })}\n\n`,
              ),
            )
          },
        })
        return new Response(body, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        })
      }
      if (url.pathname.endsWith("/api/jobs")) return json({ jobs: [] })
      if (url.pathname.endsWith("/runs/live")) return json({ sessions: {} })
      return json({}, 404)
    }) as typeof fetch
    await mount(<JobsOnly bots={bots} />, async () => {
      await waitFor(
        () => hostConnection(origin).state === "stream",
        3000,
        "the host stream opens for the bot's jobs",
      )
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 150))
      })
      asked.length = 0
      await act(async () => {
        streams[0]?.enqueue(
          encoder.encode(`event: cron\ndata: ${JSON.stringify({ profile: "p2", cursor: 2 })}\n\n`),
        )
      })
      await waitFor(
        () => asked.some((one) => one.url.pathname === "/p/p2/api/jobs"),
        2000,
        "a cron frame reads the bot whose profile it names",
      )
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 150))
      })
      const reads = asked.filter((one) => one.url.pathname.endsWith("/api/jobs"))
      assert.equal(reads.length, 1, "only the named bot's jobs are read")
      assert.equal(reads[0].url.pathname, "/p/p2/api/jobs", "the named bot's own profile is read")
      assert.equal(reads[0].authorization, "Bearer key-p2", "the read uses that bot's key")
      assert.equal(reads[0].url.searchParams.get("include_disabled"), "true")
    })
  } finally {
    for (const controller of streams) {
      try {
        controller.close()
      } catch {
        // Already closed by the aborted reader.
      }
    }
    globalThis.fetch = realFetch
  }
})

test("a host without a stream batches its polls", async () => {
  const origin = "https://batch-work.invalid"
  const bots = [
    profile(origin, "host-default", "default", 1),
    profile(origin, "bot-2", "p2", 2),
    profile(origin, "bot-3", "p3", 3),
  ]
  const realFetch = globalThis.fetch
  const seen: {
    path: string
    authorization: string | null
    background?: boolean
  }[] = []
  watchRequests({
    ask: (input, init, options) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      seen.push({
        path: url.pathname,
        authorization: new Headers(init?.headers).get("Authorization"),
        ...(options?.background !== undefined ? { background: options.background } : {}),
      })
      return globalThis.fetch(input, init)
    },
    frame: () => undefined,
    words: () => undefined,
  })
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname === "/health") return json({ status: "ok" })
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: ["host_batch"] })
      if (url.pathname === "/api/plugins/gots/host/runs/live")
        return json({
          object: "gots.host_runs",
          profiles: {
            default: { sessions: { "s-default": "running" }, run_ids: {} },
            p2: { sessions: { "s-p2": "running" }, run_ids: {} },
            p3: { sessions: { "s-p3": "running" }, run_ids: {} },
          },
        })
      if (url.pathname === "/api/plugins/gots/host/jobs")
        return json({
          object: "gots.host_jobs",
          profiles: {
            default: { jobs: [{ id: "j-default", name: "Default job", enabled: true }] },
            p2: { jobs: [{ id: "j-p2", name: "P2 job", enabled: true }] },
            p3: { jobs: [{ id: "j-p3", name: "P3 job", enabled: true }] },
          },
        })
      if (url.pathname.endsWith("/runs/live"))
        return json({ sessions: { "s-own": "running" }, run_ids: {} })
      if (url.pathname.endsWith("/api/jobs")) return json({ jobs: [] })
      return json({}, 404)
    }) as typeof fetch
    await mount(<Work bots={bots} />, async () => {
      await waitFor(
        () =>
          seen.some((one) => one.path === "/api/plugins/gots/host/runs/live") &&
          seen.some((one) => one.path === "/api/plugins/gots/host/jobs"),
        3000,
        "a host with host_batch reads runs and jobs in batches",
      )
      await waitFor(
        () =>
          document.querySelector('[data-slot="bot-host-default"]')?.textContent ===
            "s-default|j-default" &&
          document.querySelector('[data-slot="bot-bot-2"]')?.textContent === "s-p2|j-p2" &&
          document.querySelector('[data-slot="bot-bot-3"]')?.textContent === "s-p3|j-p3",
        2000,
        "each bot reads its own profile's answer",
      )
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 150))
      })
      const runs = seen.filter((one) => one.path === "/api/plugins/gots/host/runs/live")
      const jobs = seen.filter((one) => one.path === "/api/plugins/gots/host/jobs")
      assert.equal(runs.length, 1, "runs are batched once per origin")
      assert.equal(jobs.length, 1, "jobs are batched once per origin")
      assert.equal(runs[0].authorization, "Bearer default-key", "the default bot's key reads runs")
      assert.equal(jobs[0].authorization, "Bearer default-key", "the default bot's key reads jobs")
      assert.equal(runs[0].background, true, "the runs fallback read is background")
      assert.equal(jobs[0].background, true, "the jobs fallback read is background")
      assert.equal(
        seen.filter((one) => one.path.endsWith("/runs/live") && !one.path.endsWith("host/runs/live"))
          .length,
        0,
        "no bot is polled for runs",
      )
      assert.equal(
        seen.filter((one) => one.path.endsWith("/api/jobs")).length,
        0,
        "no bot is polled for jobs",
      )
      assert.equal(
        seen.filter((one) => one.path === "/api/plugins/gots/host/events").length,
        0,
        "no host stream opens",
      )
    })
  } finally {
    watchRequests(undefined)
    globalThis.fetch = realFetch
  }
})

function RunsOnly({ bots }: { bots: Profile[] }) {
  const runs = useLiveRuns(bots)
  return (
    <p data-slot="running">
      {bots
        .map((bot) => `${bot.id}:${[...(runs.get(bot.id)?.running ?? [])].sort().join(",")}`)
        .join(" ")}
    </p>
  )
}

function streamHello(streams: ReadableStreamDefaultController<Uint8Array>[], profiles: string[]) {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      streams.push(controller)
      controller.enqueue(
        encoder.encode(
          `event: hello\ndata: ${JSON.stringify({
            version: "0.1.0",
            profiles,
            cursors: Object.fromEntries(profiles.map((slug) => [slug, 1])),
            since: "first-token",
          })}\n\n`,
        ),
      )
    },
  })
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })
}

test("a reset frame wakes runs and routines readers for the named profile", async () => {
  const origin = "https://reset-work.invalid"
  const bots = [profile(origin, "host-default", "default", 1), profile(origin, "bot-2", "p2", 2)]
  const realFetch = globalThis.fetch
  const asked: URL[] = []
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const encoder = new TextEncoder()
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      asked.push(url)
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: ["host_events"] })
      if (url.pathname === "/api/plugins/gots/host/events")
        return streamHello(streams, ["default", "p2"])
      if (url.pathname.endsWith("/api/jobs")) return json({ jobs: [] })
      if (url.pathname.endsWith("/runs/live")) return json({ sessions: {} })
      return json({}, 404)
    }) as typeof fetch
    await mount(<Work bots={bots} />, async () => {
      await waitFor(() => hostConnection(origin).state === "stream", 3000, "the stream opens")
      await waitFor(
        () => asked.some((url) => url.pathname.endsWith("/p/p2/runs/live")),
        2000,
        "the first runs read lands",
      )
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100))
      })
      asked.length = 0
      await act(async () => {
        streams[0]?.enqueue(
          encoder.encode(`event: reset\ndata: ${JSON.stringify({ profile: "p2", cursor: 3 })}\n\n`),
        )
      })
      await waitFor(
        () =>
          asked.some((url) => url.pathname.endsWith("/p/p2/runs/live")) &&
          asked.some((url) => url.pathname.endsWith("/p/p2/api/jobs")),
        2000,
        "a reset wakes both runs and jobs for p2",
      )
      assert.equal(
        asked.some((url) => url.pathname === "/api/plugins/gots/runs/live"),
        false,
        "the other profile is not woken by p2's reset",
      )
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
  }
})

test("overlapping runs frames share one request per bot", async () => {
  const origin = "https://coalesce-runs.invalid"
  const bots = [profile(origin, "host-default", "default", 1), profile(origin, "bot-2", "p2", 2)]
  const realFetch = globalThis.fetch
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const pending: ((body: unknown) => void)[] = []
  let runReads = 0
  const encoder = new TextEncoder()
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: ["host_events"] })
      if (url.pathname === "/api/plugins/gots/host/events")
        return streamHello(streams, ["default", "p2"])
      if (url.pathname.endsWith("/p/p2/runs/live")) {
        runReads += 1
        return await new Promise<Response>((resolve) => {
          pending.push((body) => resolve(json(body)))
        })
      }
      if (url.pathname.endsWith("/runs/live")) return json({ sessions: {} })
      return json({}, 404)
    }) as typeof fetch
    await mount(<RunsOnly bots={bots} />, async () => {
      await waitFor(() => hostConnection(origin).state === "stream", 3000, "the stream opens")
      await waitFor(() => runReads >= 1, 2000, "the first runs read lands")
      pending.shift()!({ sessions: {} })
      await waitFor(() => runReads >= 1, 1000, "the initial read settles")
      await waitFor(
        () =>
          document.querySelector('[data-slot="running"]')?.textContent?.includes("bot-2:") === true,
        2000,
        "the initial empty state shows",
      )
      await act(async () => {
        streams[0]?.enqueue(
          encoder.encode(
            `event: session\ndata: ${JSON.stringify({ profile: "p2", cursor: 2, session_id: "s2" })}\n\n`,
          ),
        )
      })
      await waitFor(() => runReads >= 2, 2000, "the first session frame reads runs")
      await act(async () => {
        streams[0]?.enqueue(
          encoder.encode(
            `event: session\ndata: ${JSON.stringify({ profile: "p2", cursor: 3, session_id: "s2" })}\n\n`,
          ),
        )
      })
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 150))
      })
      assert.equal(runReads, 2, "a second frame while a read is in flight does not overlap it")
      assert.equal(pending.length, 1, "one runs request is in flight")
      pending.shift()!({ sessions: { s2: "running" }, now: Date.now() })
      await waitFor(() => runReads >= 3, 2000, "the coalesced follow-up read runs once")
      pending.shift()!({ sessions: { s2: "running" }, now: Date.now() })
      await waitFor(
        () =>
          document.querySelector('[data-slot="running"]')?.textContent?.includes("bot-2:s2") ===
          true,
        2000,
        "the latest answer shows",
      )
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
  }
})

test("overlapping reads frames share one request per bot", async () => {
  const origin = "https://coalesce-reads.invalid"
  const bot = profile(origin, "reads-bot", "default", 1)
  const realFetch = globalThis.fetch
  const pending: ((body: unknown) => void)[] = []
  let calls = 0
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname.endsWith("/reads")) {
        calls += 1
        return await new Promise<Response>((resolve) => {
          pending.push((body) => resolve(json(body)))
        })
      }
      return json({}, 404)
    }) as typeof fetch
    const first = readReads(bot)
    const second = readReads(bot)
    await new Promise((resolve) => setTimeout(resolve, 30))
    assert.equal(calls, 1, "a second frame while a read is in flight does not start another")
    pending.shift()!({ reads: {} })
    await Promise.all([first, second])
    await new Promise((resolve) => setTimeout(resolve, 30))
    assert.equal(calls, 2, "the coalesced follow-up read runs once")
    pending.shift()!({ reads: {} })
    await new Promise((resolve) => setTimeout(resolve, 30))
  } finally {
    globalThis.fetch = realFetch
  }
})

test("a runs frame settle timer is cleared while the page is hidden", async () => {
  const origin = "https://hidden-runs.invalid"
  const bots = [profile(origin, "host-default", "default", 1), profile(origin, "bot-2", "p2", 2)]
  const realFetch = globalThis.fetch
  const asked: string[] = []
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const encoder = new TextEncoder()
  const previous = Object.getOwnPropertyDescriptor(document, "visibilityState")
  let visible = "visible"
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visible,
  })
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      asked.push(url.pathname)
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: ["host_events"] })
      if (url.pathname === "/api/plugins/gots/host/events")
        return streamHello(streams, ["default", "p2"])
      if (url.pathname.endsWith("/runs/live")) return json({ sessions: {} })
      return json({}, 404)
    }) as typeof fetch
    await mount(<RunsOnly bots={bots} />, async () => {
      await waitFor(() => hostConnection(origin).state === "stream", 3000, "the stream opens")
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 250))
      })
      asked.length = 0
      await act(async () => {
        streams[0]?.enqueue(
          encoder.encode(
            `event: runs\ndata: ${JSON.stringify({ profile: "p2", cursor: 2, session_id: "s2" })}\n\n`,
          ),
        )
      })
      visible = "hidden"
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"))
      })
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 500))
      })
      assert.equal(
        asked.some((path) => path.endsWith("/runs/live")),
        false,
        "a hidden page does not read when the settle timer would have fired",
      )
    })
  } finally {
    visible = "visible"
    if (previous) Object.defineProperty(document, "visibilityState", previous)
    else delete (document as { visibilityState?: string }).visibilityState
    document.dispatchEvent(new Event("visibilitychange"))
    for (const controller of streams) {
      try {
        controller.close()
      } catch {
        // already closed
      }
    }
    globalThis.fetch = realFetch
  }
})

test("thirty bots on an old plugin all refresh through the per-bot fallback", async () => {
  const origin = "https://fallback-thirty.invalid"
  const bots = Array.from({ length: 30 }, (_, i) =>
    profile(origin, i === 0 ? "host-default" : `bot-${i}`, i === 0 ? "default" : `p${i}`, i + 1),
  )
  const realFetch = globalThis.fetch
  const readPaths = new Set<string>()
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: [] })
      if (url.pathname.endsWith("/runs/live")) {
        readPaths.add(url.pathname)
        return json({ sessions: {} })
      }
      return json({}, 404)
    }) as typeof fetch
    await mount(<RunsOnly bots={bots} />, async () => {
      await waitFor(() => readPaths.size >= 30, 6000, "all thirty bots' runs were read")
      assert.equal(readPaths.size, 30)
    })
  } finally {
    globalThis.fetch = realFetch
  }
})

test("thirty bots' jobs all refresh through the per-bot fallback", async () => {
  const origin = "https://fallback-jobs-thirty.invalid"
  const bots = Array.from({ length: 30 }, (_, i) =>
    profile(origin, i === 0 ? "host-default" : `bot-${i}`, i === 0 ? "default" : `p${i}`, i + 1),
  )
  const realFetch = globalThis.fetch
  const readPaths = new Set<string>()
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: [] })
      if (url.pathname.endsWith("/api/jobs")) {
        readPaths.add(url.pathname)
        return json({ jobs: [] })
      }
      return json({}, 404)
    }) as typeof fetch
    await mount(<JobsOnly bots={bots} />, async () => {
      await waitFor(() => readPaths.size >= 30, 6000, "all thirty bots' jobs were read")
      assert.equal(readPaths.size, 30)
    })
  } finally {
    globalThis.fetch = realFetch
  }
})
