/**
 * Runs Developer's Dictation test on this device and keeps it as it goes. Each reply is written as it
 * comes back, so a test the page or the app left behind picks up at the next sample. One test runs at
 * a time: the models are too big to share.
 */
import { base64Of, piecesOf, samplesOf, wavBytes } from "@/chat-next/local-audio"
import { db } from "@/lib/db"
import {
  stepsLeft,
  type DictationTest,
  type HearerId,
  type SampleAudio,
  type TestReply,
  type TestSample,
} from "@/lib/dictation-test"
import type { DictationTestBridge } from "@/lib/dictation-test-bridge"
import type { SmartEngineId } from "@/lib/local-model"
import { randomId } from "@/lib/utils"
import { spoken } from "@/lib/words"

const why = (error: unknown) => spoken(error, "The model couldn’t run.")

/** Hears a whole recording with one model, in the pieces a take would be cut into. */
export async function hearRecording(
  bridge: DictationTestBridge,
  model: HearerId,
  samples: Float32Array,
): Promise<TestReply> {
  const words: string[] = []
  let ms = 0
  for (const piece of piecesOf(samples)) {
    const heard = await bridge.hear(model, base64Of(wavBytes(piece)))
    if (heard.text.trim()) words.push(heard.text.trim())
    ms += heard.ms
  }
  return { text: words.join(" "), ms }
}

export async function startTest(
  samples: TestSample[],
  cleaners: SmartEngineId[],
  hearers: HearerId[],
): Promise<string> {
  const test: DictationTest = {
    id: randomId(),
    createdAt: Date.now(),
    state: "running",
    cleaners,
    hearers: samples.some((one) => one.said) ? hearers : [],
    // With no cleanup model in the test, only a sample with sound has anything to run.
    samples: cleaners.length ? samples : samples.filter((one) => one.said),
    cleaned: {},
    heard: {},
    broken: {},
  }
  await db.dictationTests.add(test)
  return test.id
}

export const stopTest = (id: string) => db.dictationTests.update(id, { state: "stopped" })

/** The run in hand, so one started while another winds down waits for it. */
let last: Promise<void> = Promise.resolve()

/** Carries a running test on until it is done, stopped or `signal` says the page has gone. */
export function runTest(id: string, bridge: DictationTestBridge, signal: AbortSignal) {
  last = last.then(() => carryOn(id, bridge, signal)).catch(() => {})
  return last
}

async function carryOn(id: string, bridge: DictationTestBridge, signal: AbortSignal) {
  let warm: string | undefined
  let used = false
  const read = async () => {
    const test = await db.dictationTests.get(id)
    return !signal.aborted && test?.state === "running" ? test : undefined
  }
  const lock = await navigator.wakeLock?.request("screen").catch(() => undefined)
  try {
    for (let test = await read(); test; test = await read()) {
      const step = stepsLeft(test)[0]
      if (!step) {
        await db.dictationTests.update(id, { state: "finished" })
        return
      }
      used = true
      const { kind, model, sample } = step
      const field = kind === "hear" ? "heard" : "cleaned"
      let audio: SampleAudio | undefined
      if (kind === "hear") {
        audio = await db.dictationAudio.get(sample.id)
        if (!audio) {
          await keep(id, field, model, sample.id, {
            text: "",
            ms: 0,
            error: "The recording was deleted.",
          })
          continue
        }
      }
      const sound = audio && samplesOf(audio.wav)
      const run = () =>
        kind === "hear" ? hearRecording(bridge, model, sound!) : bridge.clean(model, sample.heard)
      if (warm !== model) {
        // A model is slower on the first thing it reads after it loads. That run isn't timed, and one
        // that fails here fails for every sample. A recording's first piece is enough for it.
        try {
          if (kind === "hear") await hearRecording(bridge, model, piecesOf(sound!)[0] ?? sound!)
          else await run()
          warm = model
        } catch (error) {
          await db.dictationTests.where({ id }).modify((row) => {
            row.broken[model] = why(error)
          })
          continue
        }
        if (!(await read())) return
      }
      const reply = await run().catch((error): TestReply => ({
        // A take whose cleanup fails is typed as it was heard, and is scored so.
        text: kind === "hear" ? "" : sample.heard,
        ms: 0,
        error: why(error),
      }))
      await keep(id, field, model, sample.id, {
        text: reply.text,
        ms: reply.ms,
        ...(reply.error && { error: reply.error }),
      })
    }
  } finally {
    await lock?.release().catch(() => {})
    if (used) await bridge.done().catch(() => {})
  }
}

/** Writes one reply without touching anything a press of Stop wrote meanwhile. */
const keep = (
  id: string,
  field: "cleaned" | "heard",
  model: string,
  sampleId: string,
  reply: TestReply,
) =>
  db.dictationTests.where({ id }).modify((row) => {
    row[field][model] = { ...row[field][model], [sampleId]: reply }
  })
