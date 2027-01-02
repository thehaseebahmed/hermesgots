/**
 * The host stream: thirty bots on one origin open one change stream for the host, with the
 * default-profile bot's key.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import { hubBot } from "@/lib/hub-bots"
import { useBotsActivity } from "@/lib/bot-activity"
import { useHostAnswers } from "@/lib/bots"
import type { Profile } from "@/lib/db"
import { db } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import { HOST_STREAM_TIMINGS, hostConnection, useHostStream } from "@/lib/host-stream"
import { watchRequests } from "@/lib/net-watch"
import { useBotsJobs } from "@/lib/routines-today"
import { mount } from "./component-kit"

const ORIGIN = "https://thirty.invalid"
const DEFAULT_KEY = "default-key"

const profile = (id: string, slug: string, createdAt: number): Profile => ({
  id,
  name: slug === "default" ? "Hermes" : slug,
  baseUrl: slug === "default" ? `${ORIGIN}/v1` : `${ORIGIN}/p/${slug}/v1`,
  apiKey: slug === "default" ? DEFAULT_KEY : `key-${slug}`,
  model: "",
  botId: id,
  hermesProfile: slug,
  createdAt,
  updatedAt: createdAt,
})

const profiles: Profile[] = [
  profile("host-default", "default", 1),
  ...Array.from({ length: 29 }, (_, i) => profile(`bot-${i + 1}`, `p${i + 1}`, i + 2)),
]

const bots = profiles.map((one) => hubBot(one))

function Lineup() {
  const listed = useBotsActivity(bots, profiles)
  return <p data-slot="bots">{listed.length}</p>
}

function StayWatcher({ people }: { people: Profile[] }) {
  useHostStream(people)
  return <p data-slot="stay-watch">{people.length}</p>
}

function StayLineup({
  listed,
  people,
}: {
  listed: ReturnType<typeof hubBot>[]
  people: Profile[]
}) {
  const activity = useBotsActivity(listed, people)
  return <p data-slot="stay-bots">{activity.length}</p>
}

function StayProbe({ people }: { people: Profile[] }) {
  const answers = useHostAnswers(people)
  return <p data-slot="stay-answers">{JSON.stringify(answers)}</p>
}

function StayJobs({ people }: { people: Profile[] }) {
  const jobs = useBotsJobs(people)
  return <p data-slot="stay-jobs">{jobs.size}</p>
}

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

test("one host stream opens for thirty bots on one origin", async () => {
  const realFetch = globalThis.fetch
  const asked: { url: URL; method: string; authorization: string | null }[] = []
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const encoder = new TextEncoder()
  try {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const method = init?.method ?? "GET"
      const authorization = new Headers(init?.headers).get("Authorization")
      asked.push({ url, method, authorization })
      if (url.pathname === "/health") return json({ status: "ok" })
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: ["host_events"] })
      if (/^\/api\/plugins\/gots\/p\/[^/]+\/info$/.test(url.pathname))
        return json({ version: "0.1.0", features: [] })
      if (url.pathname.endsWith("/runs/live")) return json({ sessions: {} })
      if (url.pathname === "/api/plugins/gots/host/events") {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            streams.push(controller)
            controller.enqueue(
              encoder.encode(
                `event: hello\ndata: ${JSON.stringify({
                  version: "0.1.0",
                  profiles: profiles.map((one) => one.hermesProfile),
                  cursors: Object.fromEntries(profiles.map((one) => [one.hermesProfile, 1])),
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
      return json({ error: { message: "none" } }, 404)
    }) as typeof fetch
    await mount(<Lineup />, async () => {
      const opened = () =>
        asked.filter((one) => one.url.pathname === "/api/plugins/gots/host/events")
      await waitFor(() => opened().length > 0, 3000, "the host stream opens")
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 150))
      })
      const hostStreams = opened()
      assert.equal(hostStreams.length, 1, "one host stream opens for the origin")
      assert.equal(hostStreams[0].method, "GET", "the stream is opened with GET")
      assert.equal(
        hostStreams[0].authorization,
        `Bearer ${DEFAULT_KEY}`,
        "the stream uses the default-profile bot's key",
      )
      assert.equal(
        asked.filter(
          (one) =>
            one.url.pathname.endsWith("/events") &&
            one.url.pathname !== "/api/plugins/gots/host/events",
        ).length,
        0,
        "no per-bot change stream opens",
      )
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

test("thirty bots on one host stay online", async () => {
  const STAY = "https://stay-online.invalid"
  const people: Profile[] = profiles.map((one, index) => ({
    ...one,
    id: `stay-${index}`,
    baseUrl: one.baseUrl.replace(ORIGIN, STAY),
  }))
  const listed = people.map((one) => hubBot(one))
  const slugs = people.map((one) => one.hermesProfile ?? "default")
  const realFetch = globalThis.fetch
  const encoder = new TextEncoder()
  const seen: { path: string; background: boolean }[] = []
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const CAP = 6
  let active = 0
  let closed = false
  let backgroundStarted = 0
  let ordinaryActive = 0
  let backgroundActive = 0
  let peakOrdinary = 0
  let peakBackground = 0
  let openGate: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    openGate = resolve
  })
  const waiting: (() => void)[] = []
  const freeSlot = () => {
    const next = waiting.shift()
    if (next) next()
    else active -= 1
  }
  const slot = (signal?: AbortSignal | null) => {
    if (active < CAP) {
      active += 1
      return Promise.resolve()
    }
    return new Promise<void>((resolve, reject) => {
      const start = () => {
        signal?.removeEventListener("abort", abort)
        resolve()
      }
      const abort = () => {
        const at = waiting.indexOf(start)
        if (at >= 0) waiting.splice(at, 1)
        signal?.removeEventListener("abort", abort)
        reject(signal?.reason ?? new DOMException("Aborted", "AbortError"))
      }
      if (signal?.aborted) return abort()
      waiting.push(start)
      signal?.addEventListener("abort", abort, { once: true })
    })
  }
  const hold = (response: Response, release: () => void) => {
    const body = response.body
    if (!body) {
      release()
      return response
    }
    const reader = body.getReader()
    let ended = false
    const end = () => {
      if (ended) return
      ended = true
      release()
    }
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const read = await reader.read()
          if (read.done) {
            end()
            controller.close()
            return
          }
          controller.enqueue(read.value)
        } catch (error) {
          end()
          controller.error(error)
        }
      },
      async cancel(reason) {
        end()
        try {
          await reader.cancel(reason)
        } catch {
          // Already closed.
        }
      },
    })
    return new Response(stream, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    })
  }
  const respond = async (url: URL) => {
    if (url.pathname === "/health") return json({ status: "ok" })
    if (url.pathname === "/api/plugins/gots/info")
      return json({ version: "0.1.0", features: ["host_events", "host_batch"] })
    if (/^\/api\/plugins\/gots\/p\/[^/]+\/info$/.test(url.pathname))
      return json({ version: "0.1.0", features: [] })
    if (url.pathname === "/api/plugins/gots/host/events") {
      if (closed) return json({ error: { message: "none" } }, 404)
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          streams.push(controller)
          controller.enqueue(
            encoder.encode(
              `event: hello\ndata: ${JSON.stringify({
                version: "0.1.0",
                profiles: slugs,
                cursors: Object.fromEntries(slugs.map((slug) => [slug, 1])),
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
    if (url.pathname === "/api/plugins/gots/host/runs/live")
      return json({
        profiles: Object.fromEntries(slugs.map((slug) => [slug, { sessions: {}, run_ids: {} }])),
      })
    if (url.pathname === "/api/plugins/gots/host/jobs")
      return json({
        profiles: Object.fromEntries(slugs.map((slug) => [slug, { jobs: [] }])),
      })
    if (url.pathname.endsWith("/runs/live")) {
      backgroundStarted += 1
      await gate
      return json({ sessions: {}, run_ids: {} })
    }
    if (url.pathname.endsWith("/api/jobs")) return json({ jobs: [] })
    return json({ error: { message: "none" } }, 404)
  }
  watchRequests({
    ask: (input, init, options) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const background = options?.background === true
      seen.push({ path: url.pathname, background })
      return (async () => {
        await slot(init?.signal)
        const isStream = url.pathname === "/api/plugins/gots/host/events"
        if (!isStream) {
          ordinaryActive += 1
          peakOrdinary = Math.max(peakOrdinary, ordinaryActive)
        }
        if (background && !isStream) {
          backgroundActive += 1
          peakBackground = Math.max(peakBackground, backgroundActive)
        }
        let released = false
        const release = () => {
          if (released) return
          released = true
          if (!isStream) ordinaryActive -= 1
          if (background && !isStream) backgroundActive -= 1
          freeSlot()
        }
        try {
          const response = await respond(url)
          return hold(response, release)
        } catch (error) {
          release()
          throw error
        }
      })()
    },
    frame: () => undefined,
    words: () => undefined,
  })
  const stayAnswers = () => document.querySelector('[data-slot="stay-answers"]')?.textContent ?? ""
  try {
    await mount(<StayWatcher people={people} />, async () => {
      await waitFor(() => hostConnection(STAY).state === "stream", 3000, "the host stream opens")
      await mount(<StayLineup listed={listed} people={people} />, async () => {
        await waitFor(() => backgroundStarted >= 2, 2500, "the host starts its background polls")
        assert.equal(
          seen.filter((one) => one.path === "/api/plugins/gots/host/events").length,
          1,
          "one host stream opens for the origin",
        )
        await mount(<StayProbe people={people} />, async () => {
          await waitFor(
            () => {
              const settled = stayAnswers()
              return settled !== "" && settled !== "{}"
            },
            8000,
            "the probe settles",
          )
          assert.equal(
            JSON.parse(stayAnswers() || "{}")["stay-0"],
            true,
            "the probe answers while background polls wait",
          )
        })
        assert.ok(
          peakOrdinary <= 3,
          `ordinary requests stay inside the budget (peak ${peakOrdinary})`,
        )
        assert.ok(
          peakBackground <= 2,
          `background requests stay inside the budget (peak ${peakBackground})`,
        )
        openGate()
        await waitFor(() => backgroundActive === 0, 2500, "the background polls settle")
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 100))
        })
        closed = true
        for (const controller of streams) {
          try {
            controller.close()
          } catch {
            // Already closed.
          }
        }
        await waitFor(
          () => hostConnection(STAY).state === "polling",
          2000,
          "the host stream closes",
        )
        const perBotBefore = seen.filter(
          (one) => one.path.endsWith("/runs/live") && !one.path.includes("/api/plugins/gots/host/"),
        ).length
        window.dispatchEvent(new Event("online"))
        await waitFor(
          () => seen.some((one) => one.path === "/api/plugins/gots/host/runs/live"),
          2500,
          "runs fall back to the host batch",
        )
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 150))
        })
        const runsBatches = seen.filter((one) => one.path === "/api/plugins/gots/host/runs/live")
        assert.equal(runsBatches.length, 1, "runs fall back to one batch per origin")
        assert.equal(runsBatches[0].background, true, "the runs fallback read is background")
        assert.equal(
          seen.filter(
            (one) =>
              one.path.endsWith("/runs/live") && !one.path.includes("/api/plugins/gots/host/"),
          ).length,
          perBotBefore,
          "no bot is polled for runs after the stream closes",
        )
        await mount(<StayJobs people={people} />, async () => {
          await waitFor(
            () => seen.some((one) => one.path === "/api/plugins/gots/host/jobs"),
            2500,
            "jobs fall back to the host batch",
          )
          await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 150))
          })
          const jobBatches = seen.filter((one) => one.path === "/api/plugins/gots/host/jobs")
          assert.equal(jobBatches.length, 1, "jobs fall back to one batch per origin")
          assert.equal(jobBatches[0].background, true, "the jobs fallback read is background")
        })
      })
    })
  } finally {
    closed = true
    openGate()
    for (const controller of streams) {
      try {
        controller.close()
      } catch {
        // Already closed.
      }
    }
    watchRequests(undefined)
    globalThis.fetch = realFetch
  }
})

function Watch({ people }: { people: Profile[] }) {
  useHostStream(people)
  return <p data-slot="watch">{people.length}</p>
}

function sseHello(streams: ReadableStreamDefaultController<Uint8Array>[], since = "first-token") {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      streams.push(controller)
      controller.enqueue(
        encoder.encode(
          `event: hello\ndata: ${JSON.stringify({
            version: "0.1.0",
            profiles: ["default"],
            cursors: { default: 1 },
            since,
          })}\n\n`,
        ),
      )
    },
  })
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })
}

test("the host stream names this device so its host suppresses pushes", async () => {
  const origin = "https://device-stream.invalid"
  const bot = profile("device-bot", "default", 1)
  const people: Profile[] = [{ ...bot, baseUrl: `${origin}/v1` }]
  const realFetch = globalThis.fetch
  const streamUrls: string[] = []
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  try {
    await saveSettings({
      push: { device: "phone-123", vapidKey: "k", vapidPublic: "p", on: true },
    })
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: ["host_events"] })
      if (url.pathname === "/api/plugins/gots/host/events") {
        streamUrls.push(url.toString())
        return sseHello(streams)
      }
      return json({}, 404)
    }) as typeof fetch
    await mount(<Watch people={people} />, async () => {
      await waitFor(() => hostConnection(origin).state === "stream", 3000, "the stream opens")
      assert.equal(streamUrls.length, 1)
      const opened = new URL(streamUrls[0])
      assert.equal(opened.searchParams.get("device"), "phone-123")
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
    const { db } = await import("@/lib/db")
    await db.settings.clear()
  }
})

test("a silent host stream is reopened with the saved cursor", async () => {
  const origin = "https://idle-stream.invalid"
  const bot = profile("idle-bot", "default", 1)
  const people: Profile[] = [{ ...bot, baseUrl: `${origin}/v1` }]
  const realFetch = globalThis.fetch
  const streamUrls: string[] = []
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const previous = HOST_STREAM_TIMINGS.idleMs
  HOST_STREAM_TIMINGS.idleMs = 80
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: ["host_events"] })
      if (url.pathname === "/api/plugins/gots/host/events") {
        streamUrls.push(url.toString())
        return sseHello(streams)
      }
      return json({}, 404)
    }) as typeof fetch
    await mount(<Watch people={people} />, async () => {
      await waitFor(() => hostConnection(origin).state === "stream", 3000, "the stream opens")
      await waitFor(() => streamUrls.length >= 2, 3000, "the silent stream reopens")
      assert.equal(new URL(streamUrls[1]).searchParams.get("since"), "first-token")
    })
  } finally {
    HOST_STREAM_TIMINGS.idleMs = previous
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

test("the host's default bot and profile route follow known bots changing", async () => {
  const origin = "https://cache-bots.invalid"
  const p2: Profile = {
    ...profile("cache-p2", "p2", 2),
    baseUrl: `${origin}/p/p2/v1`,
  }
  const defaultRow: Profile = {
    ...profile("cache-default", "default", 1),
    baseUrl: `${origin}/v1`,
    apiKey: "old-key",
  }
  const updatedDefault: Profile = { ...defaultRow, apiKey: "new-key" }
  const realFetch = globalThis.fetch
  const encoder = new TextEncoder()
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const opened: (string | null)[] = []
  try {
    await db.profiles.clear()
    await db.profiles.bulkPut([defaultRow])
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const authorization = new Headers(init?.headers).get("Authorization")
      if (url.pathname === "/health") return json({ status: "ok" })
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: ["host_events"] })
      if (/^\/api\/plugins\/gots\/p\/[^/]+\/info$/.test(url.pathname))
        return json({ version: "0.1.0", features: [] })
      if (url.pathname === "/api/plugins/gots/host/events") {
        opened.push(authorization)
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
      if (url.pathname.endsWith("/runs/live")) return json({ sessions: {} })
      if (url.pathname.endsWith("/api/jobs")) return json({ jobs: [] })
      return json({ error: { message: "none" } }, 404)
    }) as typeof fetch
    await mount(<Watch people={[p2]} />, async () => {
      await waitFor(() => hostConnection(origin).state === "stream", 3000, "the stream opens")
      assert.equal(opened[0], "Bearer old-key", "the default-profile bot opens the stream")
      await db.profiles.put(updatedDefault)
      await waitFor(
        () => opened.length >= 2,
        3000,
        "a changed default bot re-keys the host stream",
      )
      assert.equal(opened[1], "Bearer new-key", "the new key speaks for the host")
      await db.profiles.delete(defaultRow.id)
      await waitFor(
        () => hostConnection(origin).reason === "no-default-bot",
        3000,
        "a pruned default bot no longer speaks for the host",
      )
    })
  } finally {
    for (const controller of streams) {
      try {
        controller.close()
      } catch {
        // Already closed by the aborted reader.
      }
    }
    await db.profiles.clear()
    globalThis.fetch = realFetch
  }
})

test("a transient /info failure keeps the stream unknown and retries", async () => {
  const origin = "https://info-transient.invalid"
  const bot = profile("info-bot", "default", 1)
  const people: Profile[] = [{ ...bot, baseUrl: `${origin}/v1` }]
  const realFetch = globalThis.fetch
  let infoCalls = 0
  let streamCalls = 0
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname === "/api/plugins/gots/info") {
        infoCalls += 1
        if (infoCalls === 1) return json({ error: { message: "restarting" } }, 503)
        return json({ version: "0.1.0", features: ["host_events"] })
      }
      if (url.pathname === "/api/plugins/gots/host/events") {
        streamCalls += 1
        return sseHello(streams)
      }
      return json({}, 404)
    }) as typeof fetch
    await mount(<Watch people={people} />, async () => {
      await waitFor(() => infoCalls >= 1, 2000, "the feature probe runs")
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 150))
      })
      assert.notEqual(
        hostConnection(origin).reason,
        "no-host-stream",
        "a transient /info failure does not latch the host as having no stream",
      )
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"))
      })
      await waitFor(() => hostConnection(origin).state === "stream", 2000, "the stream opens")
      assert.ok(infoCalls >= 2, "the host answers /info again")
      assert.equal(streamCalls, 1)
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
