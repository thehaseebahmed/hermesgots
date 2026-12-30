import assert from "node:assert/strict"
import test from "node:test"

import { PROVIDER_MARKS, providerMarkKey } from "../src/lib/provider-marks.ts"

test("a host's own provider slugs wear the mark of the provider they are", () => {
  assert.equal(providerMarkKey("openai"), "openai")
  assert.equal(providerMarkKey("anthropic"), "anthropic")
  assert.equal(providerMarkKey("openrouter"), "openrouter")
  assert.equal(providerMarkKey("deepseek"), "deepseek")
  assert.equal(providerMarkKey("mistral"), "mistralai")
  assert.equal(providerMarkKey("qwen"), "qwen")
  assert.equal(providerMarkKey("moonshot"), "moonshotai")
  assert.equal(providerMarkKey("perplexity"), "perplexity")
  assert.equal(providerMarkKey("minimax"), "minimax")
  assert.equal(providerMarkKey("nvidia"), "nvidia")
})

test("a provider sold under several names answers the one mark it has", () => {
  assert.equal(providerMarkKey("google"), "googlegemini")
  assert.equal(providerMarkKey("gemini"), "googlegemini")
  assert.equal(providerMarkKey("google-vertex"), "googlegemini")
  assert.equal(providerMarkKey("ollama-cloud"), "ollama")
  assert.equal(providerMarkKey("x-ai"), undefined)
  assert.equal(providerMarkKey("azure"), "microsoftazure")
  assert.equal(providerMarkKey("azure-openai"), "microsoftazure")
  assert.equal(providerMarkKey("bedrock"), "amazonaws")
  assert.equal(providerMarkKey("copilot"), "githubcopilot")
  assert.equal(providerMarkKey("kimi"), "moonshotai")
  assert.equal(providerMarkKey("claude"), "anthropic")
  assert.equal(providerMarkKey("chatgpt"), "openai")
})

test("a slug that names nothing falls back to the name the host gave it", () => {
  assert.equal(providerMarkKey("custom:my-router", "Ollama Cloud"), "ollama")
  assert.equal(providerMarkKey("custom:studio", "Google AI Studio"), "googlegemini")
  assert.equal(providerMarkKey("", "Anthropic"), "anthropic")
})

test("a speaking provider wears its mark where the collection ships one", () => {
  assert.equal(providerMarkKey("elevenlabs", "ElevenLabs"), "elevenlabs")
  assert.equal(providerMarkKey("custom:voice", "Eleven Labs"), "elevenlabs")
  assert.equal(providerMarkKey("openai", "OpenAI"), "openai")
  assert.equal(providerMarkKey("mistral", "Mistral"), "mistralai")
})

test("a provider the app has no artwork for answers nothing", () => {
  assert.equal(providerMarkKey("custom:my-router", "My Router"), undefined)
  assert.equal(providerMarkKey("nous", "Nous Portal"), undefined)
  assert.equal(providerMarkKey(""), undefined)
  // simple-icons ships no Groq mark, so the row keeps the neutral glyph rather than a redrawn one.
  assert.equal(providerMarkKey("groq", "Groq"), undefined)
  assert.equal(providerMarkKey("deepinfra", "DeepInfra"), undefined)
  assert.equal(providerMarkKey("local", "Local"), undefined)
})

test("the slug is read before the name, and a slug alone is enough", () => {
  assert.equal(providerMarkKey("openai", "Somebody Else"), "openai")
  assert.equal(providerMarkKey("anthropic"), "anthropic")
})

test("every mark is a drawn path, one colour the caller sets", () => {
  for (const [key, path] of Object.entries(PROVIDER_MARKS)) {
    assert.match(key, /^[a-z0-9]+$/, `${key} is a simple-icons slug`)
    assert.match(path, /^[Mm]/, `${key}'s path is drawn from a move`)
    // A brand mark can be short — ElevenLabs' is two bars, 48 characters — so the floor only has to
    // tell artwork from a placeholder dot.
    assert.ok(path.length > 40, `${key}'s path is artwork rather than a dot`)
    assert.ok(!/["']/.test(path), `${key}'s path carries no attribute of its own`)
    assert.ok(!/fill=|stroke=/.test(path), `${key}'s path sets no colour`)
  }
})
