/**
 * The host-online probe: an answer that checks the bot's key, a retry while a host is away, and a
 * host with no Gots plugin still read through /health.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import type { Profile } from "@/lib/db"
import { useHostAnswers } from "@/lib/bots"
import { HOST_RETRY_MS } from "@/lib/bots"
import { hostConnection, useHostStream } from "@/lib/host-stream"
import { useLiveRuns } from "@/lib/live-runs"
import { ask } from "@/lib/net-watch"
import { pluginCall } from "@/lib/plugin-info"
import { awaySince, forgetReach, reachFor } from "@/lib/reach"
import { mount, settle } from "./component-kit"

const HOST = "https://dot.invalid/v1"
const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: HOST,
  apiKey: "k",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

function Probe({ bots = [profile] }: { bots?: Profile[] }) {
  const answers = useHostAnswers(bots)
  return <p data-slot="answers">{JSON.stringify(answers)}</p>
}

function Polls({ bots }: { bots: Profile[] }) {
  const runs = useLiveRuns(bots)
  return <p data-slot="polls">{runs.size}</p>
}

const answers = () => document.querySelector('[data-slot="answers"]')?.textContent ?? ""

async function waitFor(ok: () => boolean, ms: number, words: string) {
  for (let waited = 0; waited <= ms && !ok(); waited += 100)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100))
    })
  assert.ok(ok(), words)
}

test.beforeEach(() => forgetReach())

test("a host that refuses the key is not green even though /health answers", async () => {
  const realFetch = globalThis.fetch
  const asked: string[] = []
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      asked.push(url)
      if (url.endsWith("/health")) return json({ status: "ok" })
      if (url.endsWith("/api/plugins/gots/info"))
        return json({ error: { message: "Invalid" } }, 401)
      return new Promise<Response>(() => undefined)
    }) as typeof fetch
    await mount(<Probe />, async () => {
      await waitFor(() => answers() !== "" && answers() !== "{}", 2000, "the probe settles")
      await settle()
      assert.equal(JSON.parse(answers())["p1"], false, "a refused key is not online")
      assert.ok(
        asked.some((url) => url.endsWith("/api/plugins/gots/info")),
        "the probe checks the bot's own key",
      )
    })
  } finally {
    globalThis.fetch = realFetch
  }
})

test("a host that did not answer is asked again and comes back online", async () => {
  const realFetch = globalThis.fetch
  let calls = 0
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith("/api/plugins/gots/info")) {
        calls += 1
        if (calls === 1) throw new TypeError("Failed to fetch")
        return json({ features: [] })
      }
      if (url.endsWith("/health")) return json({ status: "ok" })
      return new Promise<Response>(() => undefined)
    }) as typeof fetch
    await mount(<Probe />, async () => {
      await waitFor(() => JSON.parse(answers() || "{}")["p1"] === false, 1500, "the miss settles")
      await waitFor(
        () => JSON.parse(answers() || "{}")["p1"] === true,
        HOST_RETRY_MS + 1500,
        "the retry brings the host back online",
      )
    })
  } finally {
    globalThis.fetch = realFetch
  }
})

test("a host with no Gots plugin answers through /health", async () => {
  const realFetch = globalThis.fetch
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith("/api/plugins/gots/info")) return new Response("nope", { status: 404 })
      if (url.endsWith("/health")) return json({ status: "ok" })
      return new Promise<Response>(() => undefined)
    }) as typeof fetch
    await mount(<Probe />, async () => {
      await waitFor(
        () => JSON.parse(answers() || "{}")["p1"] === true,
        2000,
        "a host without the plugin is still online",
      )
    })
  } finally {
    globalThis.fetch = realFetch
  }
})

test("the probe answers while background polls wait", async () => {
  const POLLS = "https://polls-budget.invalid"
  const many: Profile[] = Array.from({ length: 30 }, (_, i) => ({
    ...profile,
    id: i === 0 ? "q-default" : `q-${i}`,
    name: i === 0 ? "Hermes" : `q${i}`,
    baseUrl: i === 0 ? `${POLLS}/v1` : `${POLLS}/p/p${i}/v1`,
    hermesProfile: i === 0 ? "default" : `p${i}`,
    createdAt: i + 1,
    updatedAt: i + 1,
  }))
  const realFetch = globalThis.fetch
  const CAP = 6
  let active = 0
  let backgroundStarted = 0
  const waiting: (() => void)[] = []
  const rejects: ((error: Error) => void)[] = []
  const free = () => {
    const next = waiting.shift()
    if (next) next()
    else active -= 1
  }
  const slot = (signal: AbortSignal | null | undefined) => {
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
  try {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const signal = init?.signal
      await slot(signal)
      let released = false
      const release = () => {
        if (released) return
        released = true
        free()
      }
      try {
        if (url.pathname.endsWith("/runs/live")) {
          backgroundStarted += 1
          return await new Promise<Response>((_, reject) => {
            rejects.push((error) => {
              release()
              reject(error)
            })
          })
        }
        if (url.pathname === "/api/plugins/gots/info")
          return hold(json({ version: "0.1.0", features: [] }), release)
        return hold(json({}, 404), release)
      } catch (error) {
        release()
        throw error
      }
    }) as typeof fetch
    await mount(<Polls bots={many} />, async () => {
      await waitFor(() => backgroundStarted >= 2, 2500, "background polls start")
      await mount(<Probe bots={many} />, async () => {
        await waitFor(
          () => {
            const settled = answers()
            return settled !== "" && settled !== "{}"
          },
          8000,
          "the probe settles",
        )
        assert.equal(
          JSON.parse(answers() || "{}")["q-default"],
          true,
          "the probe answers while background polls wait",
        )
      })
    })
  } finally {
    for (const reject of rejects.splice(0)) reject(new TypeError("done"))
    globalThis.fetch = realFetch
  }
})

test("a failed background poll keeps the host online", async () => {
  const realFetch = globalThis.fetch
  const host: Profile = { ...profile, id: "bg", baseUrl: "https://background-failure.invalid/v1" }
  try {
    globalThis.fetch = (async () => {
      throw new TypeError("Failed to fetch")
    }) as typeof fetch
    await assert.rejects(pluginCall(host, "/host/jobs", { background: true }), TypeError)
    assert.equal(reachFor(host), "online", "a failed background poll leaves the host online")
    assert.equal(awaySince(host), undefined, "and sets no away hold")
    await assert.rejects(pluginCall(host, "/host/jobs"), TypeError)
    assert.equal(
      reachFor(host),
      "host-offline",
      "a failed foreground read still marks the host away",
    )
  } finally {
    globalThis.fetch = realFetch
  }
})

function WatchHost({ bots }: { bots: Profile[] }) {
  useHostStream(bots)
  return <p data-slot="watch">watching</p>
}

test("a failed host stream request does not mark the host away", async () => {
  const origin = "https://stream-away.invalid"
  const bot: Profile = {
    ...profile,
    id: "stream-away-bot",
    baseUrl: `${origin}/v1`,
    hermesProfile: "default",
  }
  const realFetch = globalThis.fetch
  let streamCalls = 0
  try {
    forgetReach()
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: ["host_events"] })
      if (url.pathname === "/api/plugins/gots/host/events") {
        streamCalls += 1
        throw new TypeError("Failed to fetch")
      }
      return json({}, 404)
    }) as typeof fetch
    await mount(<WatchHost bots={[bot]} />, async () => {
      await waitFor(() => streamCalls >= 1, 2000, "the stream is attempted")
      await settle()
      assert.equal(awaySince(bot), undefined, "the stream is a background request for away rules")
      assert.equal(reachFor(bot), "online", "the host stays online")
      assert.notEqual(hostConnection(origin).state, "stream")
    })
  } finally {
    globalThis.fetch = realFetch
  }
})

test("cancelling a response body releases its budget slot and cancels the source", async () => {
  const origin = "https://cancel-slot.invalid"
  const realFetch = globalThis.fetch
  let started = 0
  let sourceCancelled = false
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname === "/stalled") {
        const stalled = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("{"))
          },
          pull() {
            return new Promise(() => undefined)
          },
          cancel() {
            sourceCancelled = true
          },
        })
        return new Response(stalled, {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      }
      started += 1
      const held = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("{"))
        },
        pull() {
          return new Promise(() => undefined)
        },
      })
      return new Response(held, {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    }) as typeof fetch
    const signal = new AbortController().signal
    const response = await ask(`${origin}/stalled`, { signal })
    let cancelSettled = false
    void response.body
      ?.cancel()
      .then(() => {
        cancelSettled = true
      })
      .catch(() => undefined)
    await settle()
    void Promise.all([
      ask(`${origin}/a`, { signal }),
      ask(`${origin}/b`, { signal }),
      ask(`${origin}/c`, { signal }),
    ])
    await settle()
    assert.equal(started, 3, "the cancelled body's slot is free for three new reads")
    assert.equal(sourceCancelled, true, "cancelling the response body cancels the host request")
    assert.equal(cancelSettled, true, "the body cancel settles instead of hanging")
  } finally {
    globalThis.fetch = realFetch
  }
})
