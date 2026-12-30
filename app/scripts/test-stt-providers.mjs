/** A bot's speech-to-text providers as the profile and its Providers page read them. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  readSttProviders,
  speechProviderLabel,
  sttBlockOf,
  sttProviderOf,
  sttProviderRows,
  sttTarget,
} from "../src/lib/stt-providers.ts"

test("the speech read keeps only providers it can address", () => {
  const rows = readSttProviders({
    providers: [
      { name: "groq", masked: "gsk-...7c11", key_set: true, env: "GROQ_API_KEY" },
      { name: "openai", masked: null, key_set: false, env: "OPENAI_API_KEY", base_url: "https://api.example" },
      { name: "" },
      "odd",
    ],
  })
  assert.deepEqual(rows, [
    { name: "groq", masked: "gsk-...7c11", keySet: true, env: "GROQ_API_KEY" },
    {
      name: "openai",
      masked: null,
      keySet: false,
      env: "OPENAI_API_KEY",
      baseUrl: "https://api.example",
    },
  ])
  assert.deepEqual(sttBlockOf({ speech: { stt: { providers: [] } } }), { providers: [] })
  assert.deepEqual(sttBlockOf({ stt: { providers: [] } }), { providers: [] })
  assert.equal(sttBlockOf(null), null)
})

test("speech rows name their kind beside a model provider sharing the key, and sort by name", () => {
  const llm = {
    providers: [
      { slug: "groq", label: "Groq", env: "GROQ_API_KEY", description: "", base_url_env: "", base_url: "", masked: null },
      { slug: "openai", label: "OpenAI", env: "OPENAI_API_KEY", description: "", base_url_env: "", base_url: "", masked: null },
    ],
    endpoints: [],
  }
  const rows = sttProviderRows(
    [
      { name: "local", masked: null },
      { name: "groq", masked: "gsk-...7c11", keySet: true, env: "GROQ_API_KEY", baseUrl: "" },
      { name: "elevenlabs", masked: null, keySet: false, env: "ELEVENLABS_API_KEY" },
      { name: "openai", masked: null, keySet: true, env: "OPENAI_API_KEY", baseUrl: "https://gateway" },
    ],
    llm,
  )
  assert.deepEqual(
    rows.map((row) => [row.target, row.title, row.line, row.configured]),
    [
      ["stt:elevenlabs", "ElevenLabs", "", false],
      ["stt:groq", "Groq (speech-to-text)", "Key gsk-...7c11", true],
      ["stt:openai", "OpenAI (speech-to-text)", "Set", true],
    ],
  )
  assert.equal(rows[2].keySet, true)
  assert.equal(rows[2].addressEnv, "stt.openai.base_url")
  assert.equal(rows[1].addressEnv, "stt.groq.base_url")
  assert.equal(sttProviderOf(sttTarget("groq")), "groq")
  assert.equal(sttProviderOf("anthropic"), "")
  assert.equal(speechProviderLabel("elevenlabs"), "ElevenLabs")
  assert.equal(speechProviderLabel("deepgram"), "Deepgram")
})
