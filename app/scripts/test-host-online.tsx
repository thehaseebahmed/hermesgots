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
import { forgetReach } from "@/lib/reach"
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

function Probe() {
  const answers = useHostAnswers([profile])
  return <p data-slot="answers">{JSON.stringify(answers)}</p>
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
