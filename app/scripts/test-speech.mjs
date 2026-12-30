import assert from "node:assert/strict"
import test from "node:test"

import {
  botModelLine,
  CLEANUP_LEVEL_ROWS,
  dictationOn,
  heardLine,
  marked,
  measuredLine,
  modelSize,
  modelSpeed,
  probeNote,
  readSpeech,
  speechProviders,
} from "../src/lib/speech.ts"

const settings = {
  model: "small",
  models: [
    {
      name: "base",
      size_mb: 145,
      measured: { realtime: 9.4, at: "2026-11-02T09:00:00Z" },
      keeps_up: true,
      recommended: false,
      downloaded: true,
      in_use: false,
      downloading: false,
    },
    {
      name: "small",
      size_mb: 484,
      measured: { realtime: 3.2, at: "2026-11-02T09:00:00Z" },
      keeps_up: true,
      recommended: true,
      downloaded: false,
      in_use: true,
      downloading: true,
    },
    {
      name: "large-v3",
      size_mb: 3090,
      measured: null,
      keeps_up: null,
      recommended: false,
      downloaded: false,
      in_use: false,
      downloading: false,
    },
  ],
  probe: {
    owed: false,
    measured: 2,
    recommended: "small",
    elsewhere: null,
    reason: null,
    at: "2026-11-02T09:00:00Z",
  },
  cleanup: { model: null, allowed: true, reason: null, level: "light" },
}

test("a host's answer reads back as the tab draws it", () => {
  const speech = readSpeech(settings)
  assert.equal(speech.model, "small")
  assert.deepEqual(
    speech.models.map((row) => [row.name, row.inUse, row.downloaded]),
    [
      ["base", false, true],
      ["small", true, false],
      ["large-v3", false, false],
    ],
  )
  assert.equal(speech.cleanup.allowed, true)
  assert.equal(speech.cleanup.model, null)
  assert.equal(speech.cleanup.level, "light")
  assert.equal("hearing" in speech, false, "nothing reads back a switch for the Hearing prompt")
})

test("the level reads back as the host stored it", () => {
  const speech = readSpeech({
    ...settings,
    cleanup: { model: null, allowed: true, reason: null, level: "high" },
  })
  assert.equal(speech.cleanup.level, "high")
  assert.equal(
    readSpeech({ ...settings, cleanup: { level: "loud" } }).cleanup.level,
    "light",
    "a level that is not one of the four reads as the default",
  )
})

test("whether a host hears a take is its stt.enabled, and nothing where it carries no stt block", () => {
  const stt = (values = {}) => ({
    values,
    defaults: { "stt.enabled": true, "stt.local.model": "small" },
    provider: { name: "local", explicit: null, reason: null },
  })
  assert.equal(
    dictationOn(readSpeech({ ...settings, stt: stt() })),
    true,
    "Hermes's default hears one",
  )
  assert.equal(
    dictationOn(readSpeech({ ...settings, stt: stt({ "stt.enabled": false }) })),
    false,
    "and the file turning it off",
  )
  assert.equal(
    dictationOn(readSpeech({ ...settings, stt: stt({ "stt.enabled": "off" }) })),
    false,
    "a switch spelled as a word is read the way the plugin reads it",
  )
  assert.equal(
    dictationOn(readSpeech({ ...settings, stt: stt({ "stt.enabled": "true" }) })),
    true,
    "and a word that means on is on",
  )
  assert.equal(
    dictationOn(readSpeech(settings)),
    null,
    "a host with no stt block has no switch to draw",
  )
  assert.equal(dictationOn(undefined), null, "and no answer at all draws none either")
})

test("the four level cards are in order, each with the same sentence tidied at it", () => {
  assert.deepEqual(
    CLEANUP_LEVEL_ROWS.map((row) => [row.level, row.name]),
    [
      ["none", "None"],
      ["light", "Light"],
      ["medium", "Medium"],
      ["high", "High"],
    ],
  )
  for (const row of CLEANUP_LEVEL_ROWS) {
    assert.ok(row.purpose.length > 10, `${row.level} says what it changes`)
    assert.ok(row.sample.length > 40, `${row.level} shows the sentence at its level`)
  }
})

test("a plugin that sends less than the tab knows about is read forgivingly", () => {
  assert.deepEqual(readSpeech(null), {
    model: "",
    models: [],
    cleanup: { model: null, allowed: false, reason: null, level: "light" },
  })
  const bare = readSpeech({ models: [{ name: "base" }, { size: 3 }] })
  assert.deepEqual(bare.models, [
    {
      name: "base",
      sizeMb: null,
      measured: null,
      keepsUp: null,
      recommended: false,
      downloaded: false,
      inUse: false,
      downloading: false,
    },
  ])
})

test("one row is ever named as recommended, whatever the payload claims", () => {
  const two = {
    ...settings,
    models: settings.models.map((row) => ({ ...row, recommended: true })),
  }
  const named = readSpeech(two).models.filter((row) => row.recommended)
  assert.deepEqual(
    named.map((row) => row.name),
    ["base"],
    "a host that marked two is read as naming the first, so the screen never says it twice",
  )
})

test("a host's own measurement reads back on the row it was taken on", () => {
  const [base, small, large] = readSpeech(settings).models
  assert.deepEqual(base.measured, { realtime: 9.4, at: "2026-11-02T09:00:00Z" })
  assert.equal(base.keepsUp, true)
  assert.equal(small.keepsUp, true)
  assert.equal(small.recommended, true)
  assert.equal(large.measured, null, "a row nobody measured carries no factor")
  assert.equal(large.keepsUp, null, "and nothing is inferred for it")
  assert.deepEqual(readSpeech(settings).probe?.recommended, "small")
})

test("what a host measured of itself reads back, and a field it doesn't send is left out", () => {
  assert.deepEqual(readSpeech(settings).probe, {
    owed: false,
    measured: 2,
    recommended: "small",
    elsewhere: null,
    reason: null,
    at: "2026-11-02T09:00:00Z",
  })
  assert.equal(readSpeech({ ...settings, probe: undefined }).probe, undefined)
  assert.equal(
    readSpeech({ ...settings, probe: { owed: true } }).probe?.reason,
    null,
    "an owed measurement with nothing else to say",
  )
})

test("a row's speed is the host's measurement or plainly none at all", () => {
  const [base, , large] = readSpeech(settings).models
  assert.equal(measuredLine(base), "9.4× realtime")
  assert.equal(measuredLine(large), "Not measured")
})

test("the cleanup pick is a provider and model, or the bot's own", () => {
  assert.deepEqual(
    readSpeech({ ...settings, cleanup: { model: { provider: "acme", model: "fast" }, allowed: true } })
      .cleanup.model,
    { provider: "acme", model: "fast" },
  )
  const half = readSpeech({ ...settings, cleanup: { model: { provider: "acme" }, allowed: true } })
  assert.equal(half.cleanup.model, null, "half a pick is no pick")
})

test("a size is the download in the units it is read in", () => {
  assert.equal(modelSize(145), "145 MB")
  assert.equal(modelSize(3090), "3.0 GB")
  assert.equal(modelSize(null), "")
})

test("a speed says how many seconds of speech a second hears", () => {
  assert.equal(modelSpeed(16), "16× realtime")
  assert.equal(modelSpeed(0.6), "0.6× realtime")
  assert.equal(modelSpeed(2.0), "2× realtime")
  assert.equal(modelSpeed(null), "")
})

test("a row says in use before it says slow, and a download before either", () => {
  const [base, small, large] = readSpeech(settings).models
  assert.equal(marked(small), "In use · downloads on the next take")
  assert.equal(marked({ ...small, downloading: false }), "In use")
  assert.equal(marked({ ...small, downloading: false, keepsUp: false }), "In use · too slow on this host")
  assert.equal(marked(large), null, "a row nobody measured is not called slow")
  assert.equal(marked({ ...large, keepsUp: false }), "Too slow on this host")
  assert.equal(marked(base), null)
})

test("a settled host says nothing under the rows, and an unsettled one says why", () => {
  const probe = readSpeech(settings).probe
  assert.equal(
    probeNote(probe),
    null,
    "a host that owes nothing captions nothing: each row carries its own measurement",
  )
  assert.equal(probeNote(probe, true), "Timing this host's speech models…")
  assert.equal(
    probeNote({ ...probe, owed: true, measured: 0, elsewhere: { name: "a-laptop", at: "" } }),
    "Measured on a-laptop, not this host.",
    "another machine's measurement is named, never drawn as this host's",
  )
  assert.equal(
    probeNote({ ...probe, owed: true, measured: 0, elsewhere: { name: "", at: "" } }),
    "Measured on another machine, not this host.",
    "an unnamed machine is still somebody else, never 'this host, not this host'",
  )
  assert.equal(
    probeNote({ ...probe, owed: true, measured: 0, reason: "No speech model is on disk yet." }),
    "No speech model is on disk yet.",
    "the host's own reason for having nothing to time",
  )
  assert.equal(
    probeNote({ ...probe, owed: true, measured: 0 }),
    "This host hasn't measured its models yet.",
  )
  assert.equal(
    probeNote({ ...probe, owed: true, measured: 1 }),
    "A model here isn't measured yet",
    "a model downloaded since the last probe leaves the others measured",
  )
  assert.equal(probeNote(undefined), null, "a plugin without a probe draws no line")
})

test("who hears a take reads back from the host's answer", () => {
  const speech = readSpeech({
    ...settings,
    provider: { name: "groq", backend: null, cloud: true },
  })
  assert.deepEqual(speech.provider, { name: "groq", backend: null, cloud: true })
})

test("a host that names no provider leaves the field out rather than guessing", () => {
  assert.equal(readSpeech(settings).provider, undefined)
  assert.equal(readSpeech({ ...settings, provider: {} }).provider, undefined)
})

test("a cloud take is said to be uploaded, not heard on the host", () => {
  assert.equal(
    heardLine({ name: "groq", backend: null, cloud: true }),
    "A take is uploaded to this provider, not heard on this host.",
  )
})

test("a whisper CLI says what it drops; a host's own model says nothing", () => {
  assert.equal(
    heardLine({ name: "local_command", backend: "local_command", cloud: false }),
    "This host's whisper CLI drops the Hearing prompt and Vocabulary.",
  )
  assert.equal(heardLine({ name: "local", backend: "local", cloud: false }), null)
  assert.equal(heardLine({ name: "none", backend: null, cloud: false }), null)
  assert.equal(heardLine(undefined), null)
})

/** A host's answer with the `stt` block the Speech-to-text page draws, cut to what this line reads. */
const stt = (model) =>
  readSpeech({
    ...settings,
    model: "small",
    stt: {
      values: { "stt.groq.model": model },
      defaults: { "stt.local.model": "small", "stt.groq.model": "whisper-large-v3-turbo" },
      provider: { name: "groq", explicit: null, reason: null },
      providers: [{ name: "groq", key_set: true }],
      choices: [{ name: "local", key_set: null }, { name: "groq", key_set: true }],
      models: { groq: ["whisper-large-v3", "whisper-large-v3-turbo"] },
    },
  })

test("a cloud provider's line names that provider's own model, not the local one", () => {
  const speech = { ...stt("whisper-large-v3"), provider: { name: "groq", backend: null, cloud: true } }
  assert.equal(
    botModelLine(speech),
    "groq/whisper-large-v3",
    "the model the vendor hears with, never the host's local model beside a vendor's name",
  )
})

test("a provider holding no model of its own falls back to the host's default for it", () => {
  const speech = readSpeech({
    ...settings,
    model: "small",
    provider: { name: "groq", backend: null, cloud: true },
    stt: {
      values: {},
      defaults: { "stt.local.model": "small", "stt.groq.model": "whisper-large-v3-turbo" },
      provider: { name: "groq", explicit: null, reason: null },
      providers: [{ name: "groq", key_set: true }],
      choices: [{ name: "groq", key_set: true }],
      models: {},
    },
  })
  assert.equal(botModelLine(speech), "groq/whisper-large-v3-turbo")
})

test("a host too old to carry its speech settings names the provider alone", () => {
  const speech = { ...settings, provider: { name: "groq", backend: null, cloud: true } }
  assert.equal(botModelLine(speech), "groq", "never a local model under a vendor's name")
})

test("a local line names the local model, and none reads as local rather than as a provider", () => {
  assert.equal(
    botModelLine({ ...settings, model: "small", provider: { name: "local", backend: "local", cloud: false } }),
    "local/small",
  )
  assert.equal(
    botModelLine({ ...settings, model: "small", provider: { name: "none", backend: null, cloud: false } }),
    "local/small",
    "\"none\" is the resolver naming no provider: the local model is what hears the take",
  )
  assert.equal(
    botModelLine({ ...settings, model: "small" }),
    "local/small",
    "a host that names no provider at all",
  )
})

test("a host hearing nothing at all has no line to draw", () => {
  assert.equal(botModelLine({ ...settings, model: "" }), null)
  assert.equal(botModelLine(undefined), null)
})

test("the pick offers the host's providers, local first, each with its own models", () => {
  const block = {
    values: { "stt.groq.model": "whisper-large-v3" },
    defaults: { "stt.enabled": true, "stt.local.model": "small", "stt.groq.model": "whisper-large-v3-turbo" },
    provider: { name: "groq", explicit: "groq", reason: null },
    choices: [
      { name: "local" },
      { name: "groq", key_set: true },
      { name: "mistral", key_set: false },
    ],
    models: { local: ["base", "small"], groq: ["whisper-large-v3-turbo", "whisper-large-v3"], mistral: ["voxtral-mini-latest"] },
  }
  const picks = speechProviders(readSpeech({ ...settings, stt: block }))
  assert.deepEqual(
    picks.map((one) => one.name),
    ["local", "groq", "mistral"],
    "the host's own order, which puts the local one first",
  )
  assert.deepEqual(
    picks.map((one) => one.label),
    ["Local", "Groq", "Mistral"],
    "the vendors as they spell themselves",
  )
  assert.deepEqual(
    picks.map((one) => one.chosen),
    [false, true, false],
    "the provider its resolver picked, and no other",
  )
  assert.deepEqual(
    picks.map((one) => one.keyless),
    [false, false, true],
    "a provider the host holds no key for cannot hear a take",
  )
  assert.deepEqual(
    picks[1].models.map((one) => one.name),
    ["whisper-large-v3-turbo", "whisper-large-v3"],
    "a vendor's catalogue is Hermes's own list of names",
  )
  assert.equal(picks[1].models[0].detail, "", "and carries no measurement of this host's")
  assert.equal(picks[1].inUse, "whisper-large-v3", "the model the file holds for it")
})

test("the local provider's models carry what each costs and how this host timed it", () => {
  const picks = speechProviders(
    readSpeech({
      ...settings,
      stt: {
        values: {},
        defaults: { "stt.local.model": "small" },
        provider: { name: "local", explicit: null, reason: null },
        choices: [{ name: "local" }],
        models: { local: ["base", "small"] },
      },
    }),
  )
  assert.equal(picks.length, 1)
  assert.deepEqual(
    picks[0].models.map((one) => one.name),
    settings.models.map((one) => one.name),
    "the plugin's own catalogue rather than the names Hermes lists",
  )
  assert.equal(picks[0].models[1].detail, "484 MB · 3.2× realtime")
  assert.equal(
    picks[0].models[1].badge,
    "In use · downloads on the next take",
    "the marks its tick cannot carry",
  )
  assert.equal(picks[0].inUse, "small")
  assert.equal(picks[0].chosen, true)
})

test("a host with no stt block is offered the one provider it can hear on", () => {
  const picks = speechProviders(settings)
  assert.deepEqual(
    picks.map((one) => one.name),
    ["local"],
    "the model it names is the local one, so that is the provider",
  )
  assert.equal(picks[0].label, "Local")
  assert.equal(picks[0].models.length, settings.models.length)
  assert.equal(speechProviders(undefined).length, 0, "and no settings at all offers nothing")
})
