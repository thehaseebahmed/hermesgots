/**
 * What a bot's providers are kept for (ADR 0264): an answer a section drew, the one a write landed
 * over it, and the minute after which a host is asked again.
 *
 * Two hosts' answers never meet — the cache is keyed by connection — and every landing moves the
 * version the sections subscribe to, so a section that drew a key hears about the one written.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { PROVIDERS_MS } from "../src/lib/freshness.ts"
import {
  cachedLlmProviders,
  cachedSpeechSettings,
  hearLlmProviders,
  keepLlmProviders,
  keepSpeechSettings,
  llmProvidersVersion,
} from "../src/lib/provider-cache.ts"

const block = (label) => ({ providers: [{ slug: "openai", label }], endpoints: [] })
const speech = (label) => ({
  model: label,
  models: [],
  cleanup: { model: null, allowed: true, reason: null, level: "light" },
})

/** The clock the cache reads, moved by the test rather than waited on. */
const at = (t, iso) => {
  t.mock.timers.enable({ apis: ["Date"] })
  t.mock.timers.setTime(Date.parse(iso))
}

test("an answer is handed back to the section that asks for it again", () => {
  keepLlmProviders("bot-1", block("First"))
  assert.equal(cachedLlmProviders("bot-1").providers[0].label, "First")
  keepLlmProviders("bot-1", block("Second"))
  assert.equal(
    cachedLlmProviders("bot-1").providers[0].label,
    "Second",
    "the answer that landed last is the one drawn",
  )
})

test("one host's providers are never another's", () => {
  keepLlmProviders("bot-a", block("A"))
  keepLlmProviders("bot-b", block("B"))
  assert.equal(cachedLlmProviders("bot-a").providers[0].label, "A")
  assert.equal(cachedLlmProviders("bot-b").providers[0].label, "B")
  assert.equal(cachedLlmProviders("bot-c"), undefined, "a host that never answered holds nothing")
  assert.equal(cachedLlmProviders(""), undefined, "and neither does no host at all")
})

test("an answer past its life is asked for again, and one that landed is not", (t) => {
  const landed = Date.parse("2026-12-14T09:00:00.000Z")
  at(t, "2026-12-14T09:00:00.000Z")
  keepLlmProviders("bot-age", block("Aged"))
  t.mock.timers.setTime(landed + PROVIDERS_MS - 1)
  assert.ok(cachedLlmProviders("bot-age"), "inside the minute the answer stands")
  t.mock.timers.setTime(landed + PROVIDERS_MS)
  assert.equal(
    cachedLlmProviders("bot-age"),
    undefined,
    "and at the minute it is worth asking again",
  )
  assert.equal(
    cachedLlmProviders("bot-age", { trusted: false })?.providers[0].label,
    "Aged",
    "a caller that only wants what is held still gets it",
  )
})

test("a landing is heard by every section standing over the bot", () => {
  let heard = 0
  let quiet = false
  const stop = hearLlmProviders(() => {
    heard += 1
  })
  const quietStop = hearLlmProviders(() => {
    quiet = true
  })
  const before = llmProvidersVersion()
  keepLlmProviders("bot-hears", block("Landing"))
  assert.equal(heard, 1, "the section redraws from the answer that landed")
  assert.ok(llmProvidersVersion() > before, "and the version moves, so React re-reads it")
  quietStop()
  keepLlmProviders("bot-hears", block("Again"))
  assert.equal(quiet, true, "a section that stopped listening heard the earlier landing only")
  stop()
  keepLlmProviders("bot-hears", block("Third"))
  assert.equal(heard, 2, "and one that stopped hears nothing more")
})

test("the speech answer is kept per connection for the same minute", (t) => {
  const landed = Date.parse("2026-12-14T09:00:00.000Z")
  at(t, "2026-12-14T09:00:00.000Z")
  keepSpeechSettings("bot-speech", speech("First"))
  assert.equal(cachedSpeechSettings("bot-speech").model, "First")
  keepSpeechSettings("bot-speech", speech("Second"))
  assert.equal(
    cachedSpeechSettings("bot-speech").model,
    "Second",
    "the answer that landed last is the one drawn",
  )
  keepSpeechSettings("bot-speech-other", speech("Other"))
  assert.equal(cachedSpeechSettings("bot-speech-other").model, "Other")
  assert.equal(
    cachedSpeechSettings("bot-never"),
    undefined,
    "a host that never answered holds nothing",
  )
  assert.equal(cachedSpeechSettings(""), undefined, "and neither does no host at all")
  t.mock.timers.setTime(landed + PROVIDERS_MS - 1)
  assert.ok(cachedSpeechSettings("bot-speech"), "inside the minute the answer stands")
  t.mock.timers.setTime(landed + PROVIDERS_MS)
  assert.equal(
    cachedSpeechSettings("bot-speech"),
    undefined,
    "and at the minute it is worth asking again",
  )
  assert.equal(
    cachedSpeechSettings("bot-speech", { trusted: false })?.model,
    "Second",
    "a caller that only wants what is held still gets it",
  )
})
