/**
 * The composer's local take: when Settings' Local Transcription switch sends the mic to the phone's
 * model, and how a take's chunks become one base64 WAV piece per 20 s that the phone transcribes.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"

import { LocalTake, localTakeSetup } from "@/chat-next/local-take"
import { db } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import type { LocalModelsState } from "@/lib/local-model"
import type { LocalModelBridge } from "@/lib/local-model-bridge"

const READY: LocalModelsState = {
  recommended: "full",
  selected: "full",
  models: [
    { id: "full", phase: "ready" },
    { id: "lite", phase: "missing" },
    { id: "smart", phase: "ready" },
  ],
  cleanup: "smart",
}

const READY_NORMAL: LocalModelsState = { ...READY, cleanup: "normal" }

const MISSING: LocalModelsState = {
  recommended: "full",
  selected: null,
  models: [
    { id: "full", phase: "missing" },
    { id: "lite", phase: "missing" },
  ],
}

function fakeBridge(state: LocalModelsState, available = true) {
  const heard: string[] = []
  const cleaned: string[] = []
  const bridge: LocalModelBridge = {
    available: () => available,
    state: async () => (available ? state : undefined),
    download: async () => undefined,
    remove: async () => undefined,
    select: async () => undefined,
    transcribe: async (wav) => {
      heard.push(wav)
      return { text: `piece ${heard.length}` }
    },
    clean: async (text: string) => {
      cleaned.push(text)
      return { text, smart: true }
    },
  }
  return { bridge, heard, cleaned }
}

const realAudio = globalThis.AudioContext
const realMedia = globalThis.navigator.mediaDevices

afterEach(async () => {
  globalThis.AudioContext = realAudio
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    value: realMedia,
    configurable: true,
  })
  await db.settings.clear()
})

test("the composer mic stays on the host when Local Transcription is off", async () => {
  const { bridge } = fakeBridge(READY)
  assert.deepEqual(
    await localTakeSetup(bridge, async () => false),
    { local: false },
    "an off switch keeps the hosted take",
  )
})

test("an on switch with no model chosen says so instead of falling back to the host", async () => {
  const { bridge } = fakeBridge(MISSING)
  assert.deepEqual(await localTakeSetup(bridge, async () => true), {
    local: true,
    problem: "Choose a transcription model first.",
  })
  const absent = fakeBridge(READY, false)
  assert.deepEqual(await localTakeSetup(absent.bridge, async () => true), {
    local: true,
    problem: "Local transcription isn’t available here.",
  })
  const ready = fakeBridge(READY)
  assert.deepEqual(await localTakeSetup(ready.bridge, async () => true), { local: true })
})

test("a local take sends each piece to the phone and answers the joined words", async () => {
  let processor: { onaudioprocess: ((event: unknown) => void) | null } | undefined
  const stopped: string[] = []
  class FakeAudioContext {
    sampleRate = 16_000
    destination = {}
    async resume() {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor() {
      processor = { onaudioprocess: null }
      return Object.assign(processor, { connect() {}, disconnect() {} })
    }
    createAnalyser() {
      return { fftSize: 0, getByteTimeDomainData: (into: Uint8Array) => into.fill(128 + 32) }
    }
    async close() {}
  }
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    value: {
      getUserMedia: async () => ({
        getTracks: () => [{ stop: () => stopped.push("track") }],
      }),
    },
    configurable: true,
  })
  globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext

  const { bridge, heard } = fakeBridge(READY)
  let texts: string[] = []
  bridge.transcribe = async (wav) => {
    heard.push(wav)
    return { text: heard.length === 1 ? "hello" : "there" }
  }
  const take = new LocalTake(bridge, (levels) => (texts = levels.map(String)))
  await take.start()
  assert.ok(processor?.onaudioprocess, "the take listens to the mic's chunks")

  // 20 s at 16 kHz, pushed as the page's own 4096-sample chunks, then a short tail.
  const full = new Float32Array(20 * 16_000).fill(0.1)
  for (let at = 0; at < full.length; at += 4096) {
    const chunk = full.subarray(at, Math.min(full.length, at + 4096))
    processor?.onaudioprocess?.({ inputBuffer: { getChannelData: () => chunk } })
  }
  // The bars are read on a clock of their own, not once a chunk, which comes four times a second.
  texts = []
  await new Promise((resolve) => setTimeout(resolve, 240))
  assert.equal(texts.length, 32, "the bars follow the mic's level")
  const moved = texts.filter((level) => level !== "0").length
  assert.ok(moved >= 3, `several readings in a quarter of a second, not one (${moved})`)
  processor?.onaudioprocess?.({
    inputBuffer: { getChannelData: () => new Float32Array(8192).fill(0.1) },
  })

  const result = await take.finish()
  texts = []
  await new Promise((resolve) => setTimeout(resolve, 120))
  assert.deepEqual(texts, [], "a finished take reads no more")
  assert.equal(heard.length, 2, "one piece per 20 s of audio plus the tail")
  const bytes = new Uint8Array(Buffer.from(heard[0], "base64"))
  assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), "RIFF")
  assert.equal(String.fromCharCode(...bytes.subarray(8, 12)), "WAVE")
  assert.equal(heard[0].length > 1000, true, "the piece is the recorded audio, not a stub")
  assert.equal(result.text, "hello there")
  assert.deepEqual(stopped, ["track"], "finishing releases the microphone")
})

test("a chunk that crosses the 20 s mark is split so no piece is over one model window", async () => {
  let processor: { onaudioprocess: ((event: unknown) => void) | null } | undefined
  class FakeAudioContext {
    sampleRate = 16_000
    destination = {}
    async resume() {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor() {
      processor = { onaudioprocess: null }
      return Object.assign(processor, { connect() {}, disconnect() {} })
    }
    async close() {}
  }
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }) },
    configurable: true,
  })
  globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext
  const { bridge, heard } = fakeBridge(READY)
  const take = new LocalTake(bridge)
  await take.start()
  const push = (length: number) =>
    processor?.onaudioprocess?.({
      inputBuffer: { getChannelData: () => new Float32Array(length).fill(0.1) },
    })
  // 19.94 s across the page's 4096-sample chunks, then one chunk that runs past 20 s.
  for (let left = 20 * 16_000 - 1000; left > 0; left -= 4096) push(Math.min(4096, left))
  push(4096)
  const result = await take.finish()
  assert.equal(heard.length, 2)
  const samplesOf = (wav: string) => (new Uint8Array(Buffer.from(wav, "base64")).length - 44) / 2
  assert.equal(samplesOf(heard[0]), 20 * 16_000, "the first piece is exactly one 20 s window")
  assert.equal(samplesOf(heard[1]), 3096, "the crossing chunk's rest opens the next piece")
  assert.equal(result.text, "piece 1 piece 2")
})

test("a local take streams words as a pause ends a piece before the reader stops", async () => {
  let processor: { onaudioprocess: ((event: unknown) => void) | null } | undefined
  class FakeAudioContext {
    sampleRate = 16_000
    destination = {}
    async resume() {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor() {
      processor = { onaudioprocess: null }
      return Object.assign(processor, { connect() {}, disconnect() {} })
    }
    async close() {}
  }
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }) },
    configurable: true,
  })
  globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext
  const { bridge, heard } = fakeBridge(READY)
  bridge.transcribe = async (wav: string) => {
    heard.push(wav)
    return { text: heard.length === 1 ? "hello there" : "general" }
  }
  const streamed: string[][] = []
  const take = new LocalTake(bridge, undefined, (words: string[]) => streamed.push(words))
  await take.start()
  const push = (value: number) =>
    processor?.onaudioprocess?.({
      inputBuffer: { getChannelData: () => new Float32Array(4096).fill(value) },
    })
  // A little over a second of speech, then a quiet chunk: the pause cuts a piece while recording.
  for (let i = 0; i < 5; i += 1) push(0.1)
  assert.equal(heard.length, 0, "nothing is asked for the 20 s window yet")
  push(0)
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(heard.length, 1, "the pause cuts a piece before finish")
  assert.deepEqual(streamed.at(-1), ["hello", "there"], "the heard words stream while talking")

  push(0.1)
  const result = await take.finish()
  assert.equal(result.text, "hello there general", "the final tail joins the streamed words")
})

test("a local take's joined words go through Smart cleanup once", async () => {
  await saveSettings({ developer: true, smartCleanup: true })
  let processor: { onaudioprocess: ((event: unknown) => void) | null } | undefined
  class FakeAudioContext {
    sampleRate = 16_000
    destination = {}
    async resume() {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor() {
      processor = { onaudioprocess: null }
      return Object.assign(processor, { connect() {}, disconnect() {} })
    }
    async close() {}
  }
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }) },
    configurable: true,
  })
  globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext
  const { bridge, cleaned } = fakeBridge(READY)
  bridge.clean = async (text: string) => {
    cleaned.push(text)
    return { text: "  - milk\n- eggs\n- bread  ", smart: true }
  }
  const stages: string[] = []
  const take = new LocalTake(bridge, undefined, undefined, (stage: string) => stages.push(stage))
  await take.start()
  processor?.onaudioprocess?.({
    inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.1) },
  })
  const result = await take.finish()
  assert.deepEqual(cleaned, ["piece 1"], "the joined words are cleaned in one call")
  assert.deepEqual(stages, ["writing", "cleaning"], "the panel reads Tidying when Smart runs")
  assert.equal(
    result.text,
    "  - milk\n- eggs\n- bread  ",
    "the composer lands the cleanup model's reply exactly as it came back",
  )
  assert.equal(result.smart, true, "the take's row says Smart cleanup ran")
  assert.equal(result.heard, "piece 1", "the row keeps the words as they were heard")
  assert.equal(result.provider, "Local", "the row names the phone as what heard it")
  assert.equal(result.model, "Fluid Speech Pro", "the row names the model that heard it")
  assert.ok(result.ms > 0, "the row keeps how long the take's audio ran")
})

test("a local take keeps its heard words when Smart cleanup fails", async () => {
  await saveSettings({ developer: true, smartCleanup: true })
  let processor: { onaudioprocess: ((event: unknown) => void) | null } | undefined
  class FakeAudioContext {
    sampleRate = 16_000
    destination = {}
    async resume() {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor() {
      processor = { onaudioprocess: null }
      return Object.assign(processor, { connect() {}, disconnect() {} })
    }
    async close() {}
  }
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }) },
    configurable: true,
  })
  globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext
  const { bridge } = fakeBridge(READY)
  bridge.clean = async () => {
    throw new Error("model failed")
  }
  const take = new LocalTake(bridge)
  await take.start()
  processor?.onaudioprocess?.({
    inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.1) },
  })
  assert.equal((await take.finish()).text, "piece 1", "a failed cleanup costs the take no words")
})

test("Smart Cleanup off leaves a local take's heard words un-cleaned", async () => {
  await saveSettings({ developer: true, smartCleanup: false })
  let processor: { onaudioprocess: ((event: unknown) => void) | null } | undefined
  class FakeAudioContext {
    sampleRate = 16_000
    destination = {}
    async resume() {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor() {
      processor = { onaudioprocess: null }
      return Object.assign(processor, { connect() {}, disconnect() {} })
    }
    async close() {}
  }
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }) },
    configurable: true,
  })
  globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext
  const { bridge, cleaned } = fakeBridge(READY)
  bridge.clean = async (text: string) => {
    cleaned.push(text)
    return { text: "changed by the phone" }
  }
  const stages: string[] = []
  const take = new LocalTake(bridge, undefined, undefined, (stage: string) => stages.push(stage))
  await take.start()
  processor?.onaudioprocess?.({
    inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.1) },
  })
  const result = await take.finish()
  assert.deepEqual(cleaned, [], "Smart Cleanup off skips the phone's Smart step")
  assert.deepEqual(stages, ["writing"], "the panel never says it is cleaning up")
  assert.equal(result.text, "piece 1", "the words land as heard")
  assert.equal(result.smart, false, "the row does not claim a cleanup that never ran")
})

test("chosen Normal cleanup keeps the status on writing even with the Smart switch on", async () => {
  await saveSettings({ developer: true, smartCleanup: true })
  let processor: { onaudioprocess: ((event: unknown) => void) | null } | undefined
  class FakeAudioContext {
    sampleRate = 16_000
    destination = {}
    async resume() {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor() {
      processor = { onaudioprocess: null }
      return Object.assign(processor, { connect() {}, disconnect() {} })
    }
    async close() {}
  }
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }) },
    configurable: true,
  })
  globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext
  const { bridge, cleaned } = fakeBridge(READY_NORMAL)
  const stages: string[] = []
  const take = new LocalTake(bridge, undefined, undefined, (stage: string) => stages.push(stage))
  await take.start()
  processor?.onaudioprocess?.({
    inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.1) },
  })
  const result = await take.finish()
  assert.deepEqual(cleaned, [], "Normal cleanup does not load the Smart model")
  assert.deepEqual(stages, ["writing"], "the panel says writing down, not cleaning up")
  assert.equal(result.text, "piece 1")
})

test("a settings read that fails leaves the heard words rather than losing the take", async () => {
  let processor: { onaudioprocess: ((event: unknown) => void) | null } | undefined
  class FakeAudioContext {
    sampleRate = 16_000
    destination = {}
    async resume() {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor() {
      processor = { onaudioprocess: null }
      return Object.assign(processor, { connect() {}, disconnect() {} })
    }
    async close() {}
  }
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }) },
    configurable: true,
  })
  globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext
  const { bridge, cleaned } = fakeBridge(READY)
  const realGet = db.settings.get
  db.settings.get = (async () => {
    throw new Error("settings read failed")
  }) as unknown as typeof db.settings.get
  try {
    const take = new LocalTake(bridge)
    await take.start()
    processor?.onaudioprocess?.({
      inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.1) },
    })
    const result = await take.finish()
    assert.equal(result.text, "piece 1", "a failed settings read costs the take no words")
    assert.deepEqual(cleaned, [], "no Smart step is asked for when the switch cannot be read")
  } finally {
    db.settings.get = realGet
  }
})

test("a start that fails leaves the microphone off", async () => {
  const stopped: string[] = []
  let closed = 0
  class BrokenAudioContext {
    sampleRate = 16_000
    destination = {}
    async resume() {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor(): never {
      throw new TypeError("createScriptProcessor is not a function")
    }
    async close() {
      closed += 1
    }
  }
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    value: {
      getUserMedia: async () => ({
        getTracks: () => [{ stop: () => stopped.push("track") }],
      }),
    },
    configurable: true,
  })
  globalThis.AudioContext = BrokenAudioContext as unknown as typeof AudioContext
  const { bridge } = fakeBridge(READY)
  const take = new LocalTake(bridge)
  await assert.rejects(() => take.start(), /createScriptProcessor/)
  assert.deepEqual(stopped, ["track"], "the microphone's tracks are stopped")
  assert.equal(closed, 1, "the audio context is closed")
})

test("a cancelled take asks the phone for no piece it already cut", async () => {
  let processor: { onaudioprocess: ((event: unknown) => void) | null } | undefined
  class FakeAudioContext {
    sampleRate = 16_000
    destination = {}
    async resume() {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor() {
      processor = { onaudioprocess: null }
      return Object.assign(processor, { connect() {}, disconnect() {} })
    }
    async close() {}
  }
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }) },
    configurable: true,
  })
  globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext
  const { bridge, heard } = fakeBridge(READY)
  const take = new LocalTake(bridge)
  await take.start()
  for (let left = 21 * 16_000; left > 0; left -= 4096) {
    processor?.onaudioprocess?.({
      inputBuffer: { getChannelData: () => new Float32Array(Math.min(4096, left)).fill(0.1) },
    })
  }
  await take.cancel()
  await new Promise((done) => setTimeout(done, 10))
  assert.equal(heard.length, 0, "the queued piece never reaches the phone's model")
  assert.equal((await take.finish()).text, "")
})

test("a cancelled local take asks the phone for nothing", async () => {
  let processor: { onaudioprocess: ((event: unknown) => void) | null } | undefined
  class FakeAudioContext {
    sampleRate = 16_000
    destination = {}
    async resume() {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor() {
      processor = { onaudioprocess: null }
      return Object.assign(processor, { connect() {}, disconnect() {} })
    }
    async close() {}
  }
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    value: {
      getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }),
    },
    configurable: true,
  })
  globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext
  const { bridge, heard } = fakeBridge(READY)
  const take = new LocalTake(bridge)
  await take.start()
  processor?.onaudioprocess?.({
    inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.1) },
  })
  await take.cancel()
  assert.equal((await take.finish()).text, "", "a dropped take has nothing to say")
  assert.equal(heard.length, 0, "nothing was sent to the phone's model")
})
