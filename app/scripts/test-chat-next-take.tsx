/**
 * A take's pieces as the host gets them: a retried piece keeps its own length, and a take that fails
 * says why in the host's own sentence where the host gave one.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"

import { Take } from "@/chat-next/take"

const connection = { server: "https://h.invalid/v1", key: "k" }
const realFetch = globalThis.fetch
const realNow = Date.now
const realMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices")
const realRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder
afterEach(() => {
  globalThis.fetch = realFetch
  Date.now = realNow
  if (realMedia) Object.defineProperty(navigator, "mediaDevices", realMedia)
  else delete (navigator as { mediaDevices?: unknown }).mediaDevices
  ;(globalThis as { MediaRecorder?: unknown }).MediaRecorder = realRecorder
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

/** A device with a mic, a clock that moves 4 s a read, and a host that answers as `answer` says. */
function device(answer: (url: string) => Response) {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
  })
  ;(globalThis as { MediaRecorder?: unknown }).MediaRecorder = FakeRecorder
  let clock = 1_000_000
  Date.now = () => (clock += 4000)
  const pieces: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/piece?")) pieces.push(new URL(url).search)
    return answer(url)
  }) as typeof fetch
  return pieces
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

test("a piece the host asks for again goes with its own length", async () => {
  let confirms = 0
  const pieces = device((url) => {
    if (url.endsWith("/confirm"))
      return ++confirms === 1 ? json({ missing: [0] }, 409) : json({ text: "hello" })
    return json({})
  })
  const take = new Take(connection)
  await take.start()
  assert.equal((await take.finish()).text, "hello")
  assert.equal(pieces.length, 2)
  assert.equal(pieces[1], pieces[0], "the retry carries the first send's ms")
  assert.match(pieces[0], /ms=\d+/)
})

test("a take the host heard answers the row its History keeps", async () => {
  device((url) =>
    url.endsWith("/confirm")
      ? json({
          text: "Move the meeting to Friday.",
          heard: "um move the meeting to Friday",
          level: "medium",
          cleaned: true,
          provider: "groq",
          model: "whisper-large-v3",
          ms: 5400,
        })
      : json({}),
  )
  const take = new Take(connection)
  await take.start()
  const result = await take.finish()
  assert.equal(result.text, "Move the meeting to Friday.")
  assert.equal(result.heard, "um move the meeting to Friday", "the row keeps the words as heard")
  assert.equal(result.level, "medium")
  assert.equal(result.cleaned, true)
  assert.equal(result.provider, "groq")
  assert.equal(result.model, "whisper-large-v3")
  assert.equal(result.ms, 5400, "the host's own spoken length, not the pieces' clock")
})

test("a take the host refused fails with the host's own sentence", async () => {
  device((url) => {
    if (url.endsWith("/confirm")) return json({ missing: [0] }, 409)
    if (url.includes("/piece?")) return json({ error: "This bot is already hearing a take." }, 409)
    return json({})
  })
  const take = new Take(connection)
  await take.start()
  await assert.rejects(take.finish(), { message: "This bot is already hearing a take." })
})
test("stopping before microphone permission answers never creates an orphan recording", async () => {
  const calls: string[] = []
  device((url) => {
    calls.push(url)
    return json({})
  })
  let permit!: (stream: unknown) => void
  let stopped = 0
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: () =>
        new Promise((resolve) => {
          permit = resolve
        }),
    },
  })
  const take = new Take(connection)
  const starting = take.start()
  assert.equal((await take.finish()).text, "")
  permit({
    getTracks: () => [
      {
        stop() {
          stopped++
        },
      },
    ],
  })
  await starting
  assert.equal(stopped, 1)
  assert.equal(calls.filter((url) => url.includes("/piece?")).length, 0)
  device((url) => (url.endsWith("/confirm") ? json({ text: "new take" }) : json({})))
  const next = new Take(connection)
  await next.start()
  assert.equal((await next.finish()).text, "new take")
})

test("cancel does not upload the recorder's final piece, and releases before a new take", async () => {
  const calls: string[] = []
  device((url) => {
    calls.push(url)
    return json({ text: "new take" })
  })
  const first = new Take(connection)
  await first.start()
  await first.cancel()
  assert.equal(calls.filter((url) => url.includes("/piece?")).length, 0)
  const next = new Take(connection)
  await next.start()
  assert.equal((await next.finish()).text, "new take")
  assert.equal(calls.filter((url) => url.includes("/piece?")).length, 1)
})

const originalAudio = globalThis.AudioContext
afterEach(() => {
  globalThis.AudioContext = originalAudio
})

function liveAudio() {
  const processors: Array<{ onaudioprocess?: (event: unknown) => void }> = []
  class FakeContext {
    sampleRate = 16000
    destination = {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor() {
      const node = { connect() {}, disconnect() {}, onaudioprocess: undefined }
      processors.push(node)
      return node
    }
    createAnalyser() {
      return { fftSize: 512, getByteTimeDomainData() {} }
    }
    async resume() {}
    async close() {}
  }
  globalThis.AudioContext = FakeContext as unknown as typeof AudioContext
  return () => {
    for (const node of processors)
      node.onaudioprocess?.({
        inputBuffer: { getChannelData: () => new Float32Array(4000).fill(0.1) },
      })
  }
}

for (const fail of [false, true]) {
  test(`live cloud take ${fail ? "falls back once to retained audio" : "lands actual final transcript without file upload"}`, async () => {
    const calls: string[] = []
    const feed = liveAudio()
    device((url) => {
      calls.push(url)
      if (url.endsWith("/live/start")) return json({ provider: "openai" })
      if (url.includes("/live/frame?"))
        return fail ? json({ error: "lost" }, 502) : json({ index: 0, text: "hello partial" })
      if (url.endsWith("/live/finish"))
        return json({
          text: "Hello final.",
          heard: "hello final",
          provider: "openai",
          model: "gpt-live-transcribe",
          ms: 250,
          cleaned: true,
          level: "light",
        })
      if (url.endsWith("/info"))
        return json({ dictation: { ready: true, provider: { name: "openai" } } })
      if (url.endsWith("/confirm"))
        return json({ text: "Backup final.", provider: "openai", model: "whisper-1" })
      return json({})
    })
    const words: string[][] = []
    const states: boolean[] = []
    const take = new Take(connection, undefined, undefined, {
      provider: "openai",
      onWords: (v) => words.push(v),
      onLive: (v) => states.push(v),
    })
    await take.start()
    feed()
    const result = await take.finish()
    assert.equal(result.text, fail ? "Backup final." : "Hello final.")
    assert.equal(result.model, fail ? "whisper-1" : "gpt-live-transcribe")
    assert.equal(calls.filter((url) => url.includes("/piece?")).length, fail ? 1 : 0)
    if (!fail) assert.deepEqual(words, [["hello", "partial"]])
    assert.equal(states.includes(true), true)
    assert.equal(states.includes(false), fail)
  })
}
