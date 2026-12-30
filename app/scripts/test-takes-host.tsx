/**
 * The take routes, as the app's one request path reaches them: a day's timeline, the header over
 * it, the one tap a waiting card takes, and the take a drain files. They are `hermes.ts`'s calls
 * rather than rules of their own, so what this file pins is the wire — the plugin's route under a
 * bot's host, the take's query, the auth header, and a refusal worded as every other host call's —
 * while `takes.ts` keeps the day's rules and the drain.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  HermesError,
  hostAnswered,
  postTake,
  readTakeDay,
  readTakeHeader,
  tapTakeAct,
  type Take,
} from "@/lib/hermes"

/** The bot's host, as this app holds it: its base URL carries the `/v1` the plugin root drops. */
const HOST = { baseUrl: "https://bot.example:8642/v1", apiKey: "key" }

/** One answer as the API server words it: JSON, with the status the host gave it. */
const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

/** The requests one call made, with the host answering whatever this case tells it to. */
function host(replying: (url: URL) => Response) {
  const asked: { url: URL; init?: RequestInit }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    asked.push({ url, init })
    return replying(url)
  }) as unknown as typeof fetch
  return asked
}

const headersOf = (init?: RequestInit) => init?.headers as Record<string, string>

const take: Take = {
  at: 1_750_000_000,
  stamped: false,
  offset: 60,
  ms: 600,
  audio: Uint8Array.from([1, 2, 3]),
}

test("a take is posted to the plugin's route with its instant, its offset and its length", async () => {
  const asked = host(() => answer({ object: "gots.takes" }, 202))
  await postTake(HOST, take)

  assert.equal(asked.length, 1)
  const [sent] = asked
  assert.equal(
    `${sent.url.origin}${sent.url.pathname}`,
    "https://bot.example:8642/api/plugins/gots/takes",
    "the plugin's own route, under the host the app talks to",
  )
  assert.equal(sent.init?.method, "POST")
  assert.equal(sent.url.searchParams.get("at"), "1750000000", "the entry's own instant")
  assert.equal(sent.url.searchParams.get("offset"), "60", "this phone's offset at the drain")
  assert.equal(sent.url.searchParams.get("ms"), "600", "and the entry's own length")
  assert.equal(sent.url.searchParams.get("stamped"), "0", "the charm's clock, not this phone's")
  assert.equal(headersOf(sent.init)["Content-Type"], "audio/ogg", "the type a take's bytes are")
  assert.equal(headersOf(sent.init).Authorization, "Bearer key")
  const body = sent.init?.body as Blob
  assert.equal(body.type, "audio/ogg", "and the body says it too")
  assert.deepEqual([...new Uint8Array(await body.arrayBuffer())], [1, 2, 3])
})

test("a host's refusal is its own sentence, in the one error a host call makes", async () => {
  // Every route in `plugin/__init__.py` refuses in the API server's envelope, and a host with no
  // speech model answers 501 in it: the sentence names what the reader can install, so it is the one
  // thing worth saying rather than the fallback's number.
  const said =
    "No speech provider on this host can hear a take. Install faster-whisper, or set a provider's key."
  host(() => answer({ error: { message: said } }, 501))

  const error = await postTake(HOST, take).then(
    () => null,
    (failure: unknown) => failure,
  )
  assert.ok(error instanceof HermesError, "the one refusal a host call makes")
  assert.equal(error.message, said, "the host's own sentence reaches the phone")
  assert.equal(error.status, 501)
  assert.equal(hostAnswered(error), true, "and it is an answer, so a drain does not retry it")
})

test("a host that never answered is no answer at all", async () => {
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch")
  }) as unknown as typeof fetch

  const error = await postTake(HOST, take).then(
    () => null,
    (failure: unknown) => failure,
  )
  assert.ok(error instanceof HermesError)
  assert.equal(error.status, undefined, "nothing came back to refuse it")
  assert.match(
    error.message,
    /^Can't reach Hermes/,
    "so the app says how to reach the host instead",
  )
  assert.equal(hostAnswered(error), false, "and a drain may try it once more")
})

test("a day is read as the host's rows, oldest above newest", async () => {
  const row = (id: string, at: number) => ({ id, at, offset: 0 })
  const asked = host(() =>
    answer({ object: "gots.takes.day", entries: [row("b", 20), row("a", 10)] }),
  )
  const entries = await readTakeDay(HOST, "2026-11-29")

  assert.deepEqual(
    entries.map((entry) => entry.id),
    ["a", "b"],
    "the timeline reads down the day, whatever order the host wrote them in",
  )
  const [sent] = asked
  assert.equal(sent.url.searchParams.get("day"), "2026-11-29")
  assert.equal(headersOf(sent.init).Authorization, "Bearer key", "a read is a call to the host too")
})

test("a day the host would not answer is the host's own sentence", async () => {
  host(() => answer({ error: { message: "This bot's Gots plugin can't read takes yet." } }, 404))

  await assert.rejects(
    () => readTakeDay(HOST, "2026-11-29"),
    (error: unknown) => {
      assert.ok(error instanceof HermesError)
      assert.equal(error.message, "This bot's Gots plugin can't read takes yet.")
      assert.equal(error.status, 404)
      return true
    },
  )
})

test("the header is asked for once, and a day with nothing said answers none", async () => {
  const asked = host(() => answer({ object: "gots.takes.header", header: "  " }))
  assert.equal(await readTakeHeader(HOST, "2026-11-29"), null, "an empty header is no header")

  const [sent] = asked
  assert.equal(sent.init?.method, "POST", "the ask is a write, since it may spend a call")
  assert.equal(sent.url.searchParams.get("day"), "2026-11-29")
  assert.equal(
    `${sent.url.origin}${sent.url.pathname}`,
    "https://bot.example:8642/api/plugins/gots/takes/header",
  )
})

test("the one tap posts the answer the reader gave", async () => {
  const asked = host(() => answer({ object: "gots.takes" }))
  await tapTakeAct(HOST, "r_1", "dismiss")

  const [sent] = asked
  assert.equal(
    `${sent.url.origin}${sent.url.pathname}`,
    "https://bot.example:8642/api/plugins/gots/takes/r_1/act",
  )
  assert.equal(sent.url.searchParams.get("do"), "dismiss", "the reader's answer, and no other")
  assert.equal(sent.init?.method, "POST")
})
