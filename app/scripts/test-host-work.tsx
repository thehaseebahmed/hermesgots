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
