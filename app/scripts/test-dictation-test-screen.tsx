/**
 * Developer's Dictation test over the device's database with the models faked: it runs a model at a
 * time, picks up where it was left, survives a model that won't load, and turns words into a sample.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"

import { piecesOf, samplesOf, wavBytes } from "@/chat-next/local-audio"
import { DictationTestSettings } from "@/components/dictation-test-settings"
import { db } from "@/lib/db"
import type { TestSample } from "@/lib/dictation-test"
import type { DictationTestBridge } from "@/lib/dictation-test-bridge"
import { runTest, startTest, stopTest } from "@/lib/dictation-test-run"
import { dropSample, keepSample } from "@/lib/dictation-test-store"
import { click, mount, until } from "./component-kit"

afterEach(async () => {
  await Promise.all([
    db.dictationTests.clear(),
    db.dictationSamples.clear(),
    db.dictationAudio.clear(),
  ])
})

const SAMPLES: TestSample[] = [
  { id: "a", heard: "to Maya no wait Tom", wanted: "To Tom." },
  { id: "b", heard: "call the bank", wanted: "Call the bank." },
]

function fake(over: Partial<DictationTestBridge> = {}) {
  const calls: string[] = []
  const bridge: DictationTestBridge = {
    available: () => true,
    state: async () => ({
      recommended: "lite",
      selected: "lite",
      models: [
        { id: "full", phase: "missing" },
        { id: "lite", phase: "ready" },
        { id: "smart", phase: "ready" },
      ],
      engines: [
        { id: "muesli", phase: "ready" },
        { id: "coot", phase: "ready" },
        { id: "emberon", phase: "missing" },
        { id: "speakoflow", phase: "missing" },
      ],
    }),
    download: async () => undefined,
    remove: async () => undefined,
    clean: async (engine, text) => {
      calls.push(`${engine}: ${text}`)
      return { text: `${text}.`, ms: 10 }
    },
    hear: async (model) => {
      calls.push(`${model} hears`)
      return { text: "heard", ms: 5 }
    },
    done: async () => {
      calls.push("done")
    },
    ...over,
  }
  return { bridge, calls }
}

const run = (id: string, bridge: DictationTestBridge, signal = new AbortController().signal) =>
  runTest(id, bridge, signal)

test("each model runs once untimed, then every sample, and lets go at the end", async () => {
  const { bridge, calls } = fake()
  const id = await startTest(SAMPLES, ["muesli", "coot"], ["lite"])
  await run(id, bridge)
  assert.deepEqual(calls, [
    "muesli: to Maya no wait Tom",
    "muesli: to Maya no wait Tom",
    "muesli: call the bank",
    "coot: to Maya no wait Tom",
    "coot: to Maya no wait Tom",
    "coot: call the bank",
    "done",
  ])
  const kept = await db.dictationTests.get(id)
  assert.equal(kept?.state, "finished")
  assert.deepEqual(kept?.hearers, [], "no sample has sound, so no transcription model runs")
})

test("a page that closes keeps what it ran, and the next one carries on from there", async () => {
  const page = new AbortController()
  const first = fake()
  const clean = first.bridge.clean
  let ran = 0
  first.bridge.clean = async (engine, text) => {
    ran += 1
    if (ran === 2) page.abort()
    return clean(engine, text)
  }
  const id = await startTest(SAMPLES, ["muesli"], [])
  await run(id, first.bridge, page.signal)
  const left = await db.dictationTests.get(id)
  assert.equal(left?.state, "running")
  assert.deepEqual(Object.keys(left?.cleaned.muesli ?? {}), ["a"])
  const second = fake()
  await run(id, second.bridge)
  assert.deepEqual(second.calls, ["muesli: call the bank", "muesli: call the bank", "done"])
  assert.equal((await db.dictationTests.get(id))?.state, "finished")
})

test("Stop ends it with the replies it has", async () => {
  const { bridge } = fake()
  const id = await startTest(SAMPLES, ["muesli", "coot"], [])
  const clean = bridge.clean
  bridge.clean = async (engine, text) => {
    if (engine === "coot") await stopTest(id)
    return clean(engine, text)
  }
  await run(id, bridge)
  const kept = await db.dictationTests.get(id)
  assert.equal(kept?.state, "stopped")
  assert.equal(Object.keys(kept?.cleaned.muesli ?? {}).length, 2)
  assert.equal(kept?.cleaned.coot, undefined)
})

test("a model that won't load says why and the rest still run", async () => {
  const { bridge } = fake()
  const clean = bridge.clean
  bridge.clean = async (engine, text) => {
    if (engine === "muesli") throw new Error("Not enough memory.")
    return clean(engine, text)
  }
  const id = await startTest(SAMPLES, ["muesli", "coot"], [])
  await run(id, bridge)
  const kept = await db.dictationTests.get(id)
  assert.equal(kept?.state, "finished")
  assert.deepEqual(kept?.broken, { muesli: "Not enough memory." })
  assert.equal(Object.keys(kept?.cleaned.coot ?? {}).length, 2)
})

test("a sample one model fails on is scored as the words heard", async () => {
  const { bridge } = fake()
  const clean = bridge.clean
  bridge.clean = async (engine, text) => {
    if (text === "call the bank") throw new Error("Unable to clean the text.")
    return clean(engine, text)
  }
  const id = await startTest(SAMPLES, ["muesli"], [])
  await run(id, bridge)
  const kept = await db.dictationTests.get(id)
  assert.deepEqual(kept?.cleaned.muesli.b, {
    text: "call the bank",
    ms: 0,
    error: "Unable to clean the text.",
  })
  assert.deepEqual(kept?.broken, {})
})

test("a recording is heard by the transcription models, unless it was deleted meanwhile", async () => {
  const { bridge, calls } = fake()
  const spoken = { ...SAMPLES[0], said: "to Maya no wait Tom" }
  const own = { ...spoken, createdAt: 1, audioMs: 1_000 }
  await keepSample(own, new Float32Array(16_000).fill(0.2))
  const first = await startTest([spoken], [], ["lite"])
  await run(first, bridge)
  assert.deepEqual(calls, ["lite hears", "lite hears", "done"])
  assert.deepEqual((await db.dictationTests.get(first))?.heard.lite.a, { text: "heard", ms: 5 })
  await dropSample("a")
  const second = await startTest([spoken], [], ["lite"])
  await run(second, bridge)
  const kept = await db.dictationTests.get(second)
  assert.equal(kept?.state, "finished")
  assert.equal(kept?.heard.lite.a.error, "The recording was deleted.")
})

test("a kept recording reads back, and is cut without losing a sound", () => {
  // Two seconds of tone, a second of quiet, and tone again.
  const sound = Float32Array.from({ length: 80_000 }, (_, i) =>
    i > 32_000 && i < 48_000 ? 0 : Math.sin(i / 5) * 0.4,
  )
  const back = samplesOf(wavBytes(sound))
  assert.equal(back.length, sound.length)
  assert.ok(back.every((one, i) => Math.abs(one - sound[i]) < 1e-3))
  const pieces = piecesOf(sound)
  assert.ok(pieces.length >= 1)
  const loud = (runs: Float32Array[]) =>
    runs.reduce((sum, one) => sum + one.filter((value) => Math.abs(value) > 0.01).length, 0)
  assert.equal(loud(pieces), loud([sound]))
})

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (one) => one.getAttribute("aria-label") === name || one.textContent?.trim().startsWith(name),
  ) ?? null

test("the form tests the models on this device, and the page draws who won", async () => {
  const { bridge } = fake()
  await mount(<DictationTestSettings bridge={bridge} />, async () => {
    await until(() => Boolean(button("Test 2 models")), "both models here are on")
    assert.ok(button("Download Emberon-2 350M"), "a missing one is offered")
    await click(document.querySelector('[role="switch"][aria-label="Coot Scribe 0.8B"]'))
    await until(() => Boolean(button("Test 1 model")), "a model can sit out")
    await click(button("Test 1 model"))
    await until(() => Boolean(button("New test")), "the test finishes")
    assert.match(document.body.textContent ?? "", /As heard/)
    assert.match(document.body.textContent ?? "", /Left alone/)
  })
  const [kept] = await db.dictationTests.toArray()
  assert.deepEqual(kept.cleaners, ["muesli"])
  assert.equal(kept.samples.length, 36)
})

test("a transcription model is warmed on one piece, not on the whole recording", async () => {
  const { bridge, calls } = fake()
  const sound = new Float32Array(25 * 16_000).fill(0.2)
  const pieces = piecesOf(sound).length
  assert.ok(pieces > 1, "the recording is longer than one piece")
  const spoken = { ...SAMPLES[0], said: "heard" }
  await keepSample({ ...spoken, createdAt: 1, audioMs: 25_000 }, sound)
  await run(await startTest([spoken], [], ["lite"]), bridge)
  assert.equal(calls.filter((one) => one === "lite hears").length, pieces + 1)
})

test("with no Smart model, the transcription models are compared on the recordings", async () => {
  const { bridge } = fake()
  const state = await bridge.state()
  bridge.state = async () => ({
    ...state!,
    engines: state!.engines!.map((one) => ({ id: one.id, phase: "missing" as const })),
  })
  const sound = new Float32Array(16_000).fill(0.2)
  await keepSample({ ...SAMPLES[0], said: "heard", createdAt: 1, audioMs: 1_000 }, sound)
  await mount(<DictationTestSettings bridge={bridge} />, async () => {
    await until(() => Boolean(button("Test 1 model")), "the recording is enough to test on")
    await click(button("Test 1 model"))
    await until(() => Boolean(button("New test")), "the test finishes")
    assert.equal(
      document.querySelector("[data-dictation-winner]")?.getAttribute("data-dictation-winner"),
      "lite",
    )
    assert.doesNotMatch(document.body.textContent ?? "", /No model ran|As heard/)
  })
  const [kept] = await db.dictationTests.toArray()
  assert.deepEqual(
    kept.samples.map((one) => one.id),
    ["a"],
    "typed samples have nothing to run",
  )
})
