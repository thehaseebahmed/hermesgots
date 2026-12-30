import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"
import { AIDictationPracticeTake } from "@/components/ai-dictation-practice-take"
import type { LocalModelBridge } from "@/lib/local-model-bridge"
import { db } from "@/lib/db"
import { click, find, mount, settle, until } from "./component-kit"

const savedMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices")
const savedAudio = globalThis.AudioContext
const savedFetch = globalThis.fetch
afterEach(() => {
  if (savedMedia) Object.defineProperty(navigator, "mediaDevices", savedMedia)
  else Reflect.deleteProperty(navigator, "mediaDevices")
  globalThis.AudioContext = savedAudio
  globalThis.fetch = savedFetch
})
const named = (label: string) =>
  [...document.querySelectorAll("button")].find(
    (b) => b.getAttribute("aria-label") === label || b.textContent?.trim() === label,
  ) ?? null
const text = () => document.body.textContent ?? ""

function fixture() {
  let starts = 0,
    releases = 0,
    contexts = 0,
    requests = 0,
    transcriptions = 0
  let fail = false
  let processor: { onaudioprocess: ((event: unknown) => void) | null } | undefined
  let granting: ((stream: unknown) => void) | undefined
  let refusing: ((reason: unknown) => void) | undefined
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: () => {
        starts++
        return new Promise((resolve, reject) => {
          granting = resolve
          refusing = reject
        })
      },
    },
  })
  class Audio {
    sampleRate = 16000
    destination = {}
    constructor() {
      contexts++
    }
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
  globalThis.AudioContext = Audio as unknown as typeof AudioContext
  globalThis.fetch = (async () => {
    requests++
    throw new Error("Private practice must not contact a host")
  }) as typeof fetch
  const bridge: LocalModelBridge = {
    available: () => true,
    state: async () => ({
      recommended: "lite",
      selected: "lite",
      cleanup: "normal",
      models: [{ id: "lite", phase: "ready" }],
    }),
    download: async () => {
      throw new Error("No download in practice")
    },
    select: async () => {
      throw new Error("No selection in practice")
    },
    remove: async () => {
      throw new Error("No removal in practice")
    },
    setCleanup: async () => {
      throw new Error("No cleanup selection in practice")
    },
    transcribe: async (bytes) => {
      transcriptions++
      assert.equal(Buffer.from(bytes, "base64").subarray(0, 4).toString(), "RIFF")
      if (fail) throw new Error("Device model unavailable")
      return { text: "The private words." }
    },
    clean: async (words) => ({ text: words }),
  }
  const results: string[] = []
  return {
    component: (
      <AIDictationPracticeTake
        bridge={bridge}
        enabled={async () => true}
        onResult={(w) => results.push(w)}
      />
    ),
    results,
    get starts() {
      return starts
    },
    get releases() {
      return releases
    },
    get contexts() {
      return contexts
    },
    get requests() {
      return requests
    },
    get transcriptions() {
      return transcriptions
    },
    grant() {
      granting?.({
        getTracks: () => [
          {
            stop: () => {
              releases++
            },
          },
        ],
      })
    },
    refuse() {
      refusing?.(new DOMException("Denied", "NotAllowedError"))
    },
    fail(on: boolean) {
      fail = on
    },
    feed() {
      processor?.onaudioprocess?.({
        inputBuffer: { getChannelData: () => new Float32Array(8192).fill(0.1) },
      })
    },
  }
}

test("cancel while awaiting microphone permission releases the late grant and does not start listening", async () => {
  const f = fixture()
  await mount(f.component, async () => {
    assert.equal(f.starts, 0)
    await click(named("Record practice take"))
    await until(() => f.starts === 1, "permission requested")
    assert.match(text(), /Waiting for microphone/)
    assert.equal(named("Stop"), null)
    await click(named("Cancel"))
    await act(async () => f.grant())
    await until(() => f.releases === 1, "late grant released")
    assert.equal(f.contexts, 0)
    assert.equal(f.transcriptions, 0)
    assert.ok(named("Record practice take"))
    assert.equal(f.requests, 0)
  })
})

test("leaving the practice while permission is pending releases the late grant", async () => {
  const f = fixture()
  await mount(f.component, async () => {
    await click(named("Record practice take"))
    await until(() => f.starts === 1, "permission requested")
  })
  await act(async () => f.grant())
  await until(() => f.releases === 1, "late grant released on unmount")
  assert.equal(f.contexts, 0)
  assert.equal(f.requests, 0)
  assert.deepEqual(f.results, [""])
})

test("permission failure and model failure can be retried privately", async () => {
  const f = fixture()
  const before = await Promise.all(db.tables.map((table) => table.toArray()))
  await mount(f.component, async () => {
    await click(named("Record practice take"))
    await until(() => f.starts === 1, "permission requested")
    await act(async () => f.refuse())
    await until(() => /Microphone access is blocked/.test(text()), "permission error shown")
    assert.ok(named("Record practice take"))
    await click(named("Record practice take"))
    await until(() => f.starts === 2, "permission requested again")
    await act(async () => f.grant())
    await until(
      () => !!find('[aria-label="Private practice recording"]'),
      "private recorder visible",
    )
    assert.equal(named("Send"), null)
    await act(async () => f.feed())
    f.fail(true)
    await click(named("Stop"))
    await until(() => !!named("Retry"), "local model failure shown")
    assert.match(text(), /Device model unavailable/)
    assert.equal(f.releases, 1)
    assert.equal(f.transcriptions, 2) // The recorder retries a failed queued piece before surfacing Retry.
    f.fail(false)
    await click(named("Retry"))
    await until(() => /The private words\./.test(text()), "private transcript returned")
    assert.equal(f.transcriptions, 3)
    assert.equal(f.results.at(-1), "The private words.")
    assert.equal(f.requests, 0)
    await settle()
    assert.deepEqual(await Promise.all(db.tables.map((table) => table.toArray())), before)
  })
})
