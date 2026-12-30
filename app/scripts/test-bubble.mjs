/** The Bubble's own rules: the phone's grants and setup steps, the native block, the speech line and a kept take's row. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  BUBBLE_GRANTS,
  allGranted,
  bubbleChecks,
  bubbleStep,
  firstMissing,
  stepDots,
} from "../src/lib/bubble-setup.ts"
import {
  bubbleBlock,
  bubbleMirrorKey,
  dictationInfoOf,
  hasBubbleHost,
  speechLineFromInfo,
  speechLineOf,
} from "../src/lib/bubble-config.ts"
import { faceOf } from "../src/lib/face.ts"
import { countWords, dictationBody, readHostDictation } from "../src/lib/dictation-take.ts"
import {
  LITE_UNDER_BYTES,
  SMART_MODEL_ID,
  SPEECH_MODELS,
  chosenCleanup,
  chosenModelId,
  cleanupName,
  localModel,
  modelBytes,
  pickerDetail,
  recommendedModelId,
  selectableModel,
  smartReady,
} from "../src/lib/local-model.ts"

test("older phones recommend the Lite model and newer ones the Full model", () => {
  assert.equal(recommendedModelId(4 * 1024 ** 3), "lite")
  assert.equal(recommendedModelId(LITE_UNDER_BYTES - 1), "lite")
  assert.equal(recommendedModelId(LITE_UNDER_BYTES), "full")
  assert.equal(recommendedModelId(12 * 1024 ** 3), "full")
  assert.equal(localModel("lite")?.title, "Fluid Speech Pro Lite")
  assert.equal(localModel("nope"), undefined)
  assert.equal(localModel("full")?.sizeLabel, "1.2 GB")
  assert.equal(localModel("lite")?.sizeLabel, "0.7 GB")
})

test("each model carries its files, checksums and summed size", () => {
  for (const model of SPEECH_MODELS) {
    assert.equal(model.files.length, 4, `${model.id} has mel, encoder, decoder and tokenizer`)
    assert.equal(new Set(model.files.map((file) => file.name)).size, 4)
    for (const file of model.files) {
      assert.match(file.sha256, /^[0-9a-f]{64}$/)
      assert.ok(file.bytes > 0)
    }
    assert.equal(
      modelBytes(model),
      model.files.reduce((sum, file) => sum + file.bytes, 0),
    )
  }
  const smart = localModel(SMART_MODEL_ID)
  assert.ok(smart)
  assert.equal(smart.kind, "cleanup")
  assert.equal(smart.title, "Smart")
  assert.equal(smart.sizeLabel, "0.5 GB")
  assert.equal(smart.files.length, 1)
  assert.equal(smart.files[0].name, "qwen35-0.8b-muesli-v12-Q4_K_M.gguf")
  assert.equal(smart.files[0].bytes, 529_296_832)
  assert.equal(smart.repo, "Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf")
  assert.equal(
    smart.files[0].sha256,
    "3e3eabc91542e66f672230b7361917f5fa3a1e06ace61e8157c7a34d121abf8a",
  )
  assert.equal(modelBytes(smart), 529_296_832)
  assert.equal(
    pickerDetail(smart),
    "0.5 GB · Cleans up filler words and punctuation.",
  )
  const lite = localModel("lite")
  const full = localModel("full")
  assert.ok(lite && full)
  assert.equal(pickerDetail(full), "1.2 GB · Slower, more accurate transcription")
  assert.equal(pickerDetail(lite), "0.7 GB · Faster, good for everyday use")
})

test("Smart cleanup is chosen only when its model is downloaded", () => {
  const missing = {
    recommended: "full",
    selected: "full",
    cleanup: "smart",
    models: [
      { id: "full", phase: "ready" },
      { id: "lite", phase: "missing" },
      { id: "smart", phase: "missing" },
    ],
  }
  assert.equal(smartReady(missing), false)
  assert.equal(chosenCleanup(missing), "normal")
  assert.equal(cleanupName(missing), "Normal")
  const ready = {
    ...missing,
    models: missing.models.map((one) =>
      one.id === "smart" ? { id: "smart", phase: "ready" } : one,
    ),
  }
  assert.equal(smartReady(ready), true)
  assert.equal(chosenCleanup(ready), "smart")
  assert.equal(cleanupName(ready), "Smart")
  assert.equal(chosenCleanup({ ...ready, cleanup: "normal" }), "normal")
  assert.equal(
    chosenCleanup(ready, false),
    "normal",
    "Smart Cleanup off disables the chosen Smart mode",
  )
  assert.equal(cleanupName(ready, false), "Normal", "Smart Cleanup off reads Normal")
  assert.equal(chosenCleanup(ready, true), "smart", "Smart Cleanup on keeps the chosen Smart mode")
})

test("only a downloaded model is shown as chosen and can be chosen", () => {
  const missing = {
    recommended: "full",
    selected: null,
    cleanup: "normal",
    models: [
      { id: "full", phase: "missing" },
      { id: "lite", phase: "missing" },
      { id: "smart", phase: "missing" },
    ],
  }
  assert.equal(chosenModelId(missing), null)
  assert.equal(selectableModel(missing, "full"), false)
  const ready = {
    recommended: "lite",
    selected: "lite",
    cleanup: "normal",
    models: [
      { id: "full", phase: "missing" },
      { id: "lite", phase: "ready" },
      { id: "smart", phase: "missing" },
    ],
  }
  assert.equal(chosenModelId(ready), "lite")
  assert.equal(selectableModel(ready, "lite"), true)
  assert.equal(selectableModel(ready, "full"), false)
  assert.equal(chosenModelId({ ...ready, selected: "full" }), null)
})

test("the four grants are listed in the design's order, each Allowed or Not yet", () => {
  assert.deepEqual([...BUBBLE_GRANTS], ["microphone", "overlay", "accessibility", "battery"])
  const checks = bubbleChecks({
    microphone: true,
    overlay: false,
    accessibility: false,
    battery: false,
  })
  assert.deepEqual(
    checks.map((one) => [one.title, one.state]),
    [
      ["Microphone", "Allowed"],
      ["Float over apps", "Not yet"],
      ["Type into apps", "Not yet"],
      ["Keep running", "Not yet"],
    ],
  )
})

test("turning on skips the grants already allowed and asks the first missing one", () => {
  assert.equal(
    firstMissing({ microphone: false, overlay: false, accessibility: false, battery: false }),
    "microphone",
  )
  assert.equal(
    firstMissing({ microphone: true, overlay: false, accessibility: false, battery: false }),
    "overlay",
  )
  assert.equal(
    firstMissing({ microphone: true, overlay: true, accessibility: false, battery: false }),
    "accessibility",
  )
  assert.equal(
    firstMissing({ microphone: true, overlay: true, accessibility: true, battery: false }),
    "battery",
  )
  assert.equal(
    firstMissing({ microphone: true, overlay: true, accessibility: true, battery: true }),
    null,
  )
  assert.equal(allGranted({ microphone: true, overlay: true, accessibility: true, battery: false }), false)
  assert.equal(allGranted({ microphone: true, overlay: true, accessibility: true, battery: true }), true)
  const third = bubbleStep("accessibility")
  assert.equal(third.number, 3)
  assert.equal(third.action, "Open")
  assert.match(third.why, /Accessibility/)
  const fourth = bubbleStep("battery")
  assert.equal(fourth.number, 4)
  assert.equal(fourth.action, "Allow")
  assert.equal(fourth.title, "Keep the Bubble running")
  assert.deepEqual(
    stepDots("accessibility").map((d) => d.filled),
    [true, true, true, false],
  )
  assert.deepEqual(
    stepDots("battery").map((d) => d.filled),
    [true, true, true, true],
  )
  assert.deepEqual(
    stepDots("overlay").map((d) => d.filled),
    [true, true, false, false],
  )
})

test("the block carries the profile's own root, the host's bound and the bot's face", () => {
  const block = bubbleBlock(
    {
      id: "p1",
      name: "Hermes",
      baseUrl: "https://host.example/p/work/v1",
      apiKey: "k",
      vocabulary: ["Gots"],
      face: { hue: 150, tone: "solid", lobes: 7, turn: 0.1, eyes: "pill", finish: "matte" },
    },
    { ready: true, waitMs: 42000, cloud: true },
  )
  assert.equal(block.root, "https://host.example/api/plugins/gots/p/work")
  assert.equal(block.waitMs, 42000)
  assert.equal(block.cloud, true)
  assert.equal(block.vocabulary[0], "Gots")
  assert.equal(block.face?.hue, 150)
  assert.deepEqual(
    block.face,
    faceOf({ hue: 150, tone: "solid", lobes: 7, turn: 0.1, eyes: "pill", finish: "matte" }, "p1"),
  )
  const unasked = bubbleBlock({ id: "p2", name: "Scout", baseUrl: "https://h/v1", apiKey: "k" })
  assert.equal(unasked.waitMs, -1)
  assert.equal(unasked.cloud, false)
  assert.deepEqual(
    unasked.face,
    faceOf(undefined, "p2"),
    "a bot with no face sends the one native draws",
  )
  assert.equal(hasBubbleHost({ baseUrl: "https://h/v1", apiKey: "" }), false)
})

test("a block carries the bot a local take is logged to beside the bot it dictates with", () => {
  const bot = {
    id: "p1",
    name: "zero",
    baseUrl: "https://other.example/p/zero/v1",
    apiKey: "k1",
    vocabulary: [],
    face: { hue: 180, tone: "solid", lobes: 0, turn: 0, eyes: "square", finish: "glass" },
  }
  const log = {
    id: "host:https://server.example:8642",
    name: "gotsfather",
    baseUrl: "https://server.example:8642/v1",
    apiKey: "k2",
  }
  const block = bubbleBlock(bot, { ready: true }, log)
  assert.equal(block.profileId, "p1", "the block is still the bot it dictates with")
  assert.equal(block.root, "https://other.example/api/plugins/gots/p/zero")
  assert.equal(block.name, "zero")
  assert.deepEqual(block.face, faceOf(bot.face, "p1"), "the coin keeps the bot's own face")
  assert.equal(block.logRoot, "https://server.example:8642/api/plugins/gots")
  assert.equal(block.logKey, "k2")
  assert.equal(block.logProfileId, "host:https://server.example:8642")
})

test("a block whose log bot is itself or cannot be reached carries no log target", () => {
  const bot = { id: "p1", name: "Hermes", baseUrl: "https://h.example/v1", apiKey: "k1" }
  assert.equal("logRoot" in bubbleBlock(bot, undefined, bot), false)
  const keyless = { id: "p2", name: "zero", baseUrl: "https://h.example/p/zero/v1", apiKey: "" }
  assert.equal("logRoot" in bubbleBlock(bot, undefined, keyless), false)
})

test("the mirror's key moves when the log a local take is written to moves", () => {
  const picked = {
    id: "p1",
    name: "zero",
    baseUrl: "https://other.example:8642/p/zero/v1",
    apiKey: "k1",
    vocabulary: [],
    face: { hue: 180, tone: "solid", lobes: 0, turn: 0, eyes: "square", finish: "glass" },
  }
  const at = (createdAt, host, profile, key) => ({
    id: profile === "default" ? `host:${host}` : `host:${host}/p/${profile}`,
    name: profile,
    baseUrl: profile === "default" ? `${host}/v1` : `${host}/p/${profile}/v1`,
    apiKey: key,
    hermesProfile: profile,
    createdAt,
  })
  const server = "https://server.example:8642"
  const zero = at(1, "https://other.example:8642", "zero", "k0")
  const gotsfather = at(5, server, "default", "k2")
  const settled = bubbleMirrorKey(picked, [zero, gotsfather], null)
  assert.equal(
    bubbleMirrorKey(picked, [zero, gotsfather], null),
    settled,
    "nothing moved, the block stays",
  )
  assert.notEqual(
    bubbleMirrorKey(picked, [zero, gotsfather], { url: server }),
    settled,
    "a sync server linked while Gots was closed moves the row's log",
  )
  const arrived = at(0, "https://third.example:8642", "default", "k3")
  assert.notEqual(
    bubbleMirrorKey(picked, [arrived, zero], null),
    bubbleMirrorKey(picked, [zero], null),
    "a bot a sync brought in, older than the rest, moves the row's log",
  )
})

test("a host's info block names its bound, cloud provider and model", () => {
  const info = dictationInfoOf({
    dictation: {
      ready: true,
      model: "whisper-large-v3",
      wait_ms: 45000,
      provider: { name: "groq", cloud: true },
    },
  })
  assert.equal(info.ready, true)
  assert.equal(info.waitMs, 45000)
  assert.equal(info.cloud, true)
  assert.equal(info.provider, "groq")
  assert.equal(speechLineFromInfo(info), "groq/whisper-large-v3")
})

test("the speech line is provider/model for a cloud pick, local/model otherwise, and Dictation off with none", () => {
  assert.equal(speechLineOf({ speech: { model: "" } }), "Dictation off")
  assert.equal(speechLineOf({ speech: { model: "whisper-large-v3" } }), "local/whisper-large-v3")
  assert.equal(
    speechLineOf({
      speech: {
        model: "base",
        provider: { name: "groq", cloud: true },
        stt: { values: { "stt.groq.model": "whisper-large-v3-turbo" }, defaults: {} },
      },
    }),
    "groq/whisper-large-v3-turbo",
  )
  assert.equal(
    speechLineOf({
      speech: { model: "base", provider: { name: "elevenlabs", cloud: true }, stt: {} },
    }),
    "elevenlabs",
  )
  assert.equal(speechLineFromInfo({ ready: false, cloud: false }), "Dictation off")
  assert.equal(
    speechLineFromInfo({ ready: true, cloud: false, model: "whisper-large-v3" }),
    "local/whisper-large-v3",
  )
})

test("a kept take posts its words, cleanup fields and counts; a blank take posts nothing", () => {
  assert.equal(countWords(" one two  three "), 3)
  assert.equal(dictationBody({ ...take(), text: "  " }), null)
  const body = dictationBody({
    ...take(),
    heard: "hello there",
    level: "light",
    cleaned: true,
    provider: "groq",
    model: "whisper-large-v3-turbo",
    ms: 1200.4,
  })
  assert.deepEqual(body, {
    id: "t1",
    text: "Hello there",
    heard: "hello there",
    level: "light",
    cleaned: true,
    provider: "groq",
    model: "whisper-large-v3-turbo",
    words: 2,
    ms: 1200,
    at: 1000,
  })
  const minimal = dictationBody({ ...take(), level: "bogus" })
  assert.equal("level" in (minimal ?? {}), false, "an unknown level is not sent")
})

test("a host's dictation row reads forgivingly", () => {
  assert.equal(readHostDictation(null), null)
  assert.equal(readHostDictation({ id: "x" }), null)
  const row = readHostDictation({ id: "d1", text: "Hi", words: 1, ms: 10, at: 5, seenAt: 6 })
  assert.equal(row?.seenAt, 6)
  assert.equal(row?.at, 5)
  const tidy = readHostDictation({
    id: "d2",
    text: "Hi there.",
    heard: "hi there",
    level: "smart",
    provider: "Local",
    model: "Fluid Speech Pro",
  })
  assert.equal(tidy?.level, "smart", "the Smart cleanup level reads through")
  assert.equal(tidy?.provider, "Local")
  assert.equal(tidy?.model, "Fluid Speech Pro")
  assert.equal(readHostDictation({ id: "d3", text: "x", level: "bogus" })?.level, undefined)
})

function take() {
  return { id: "t1", at: 1000, profileId: "p1", text: "Hello there", ms: 1200 }
}
