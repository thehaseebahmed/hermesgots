/**
 * The rules a bot's profile draws its providers by (ADR 0256): what a target spells, which providers
 * the section lists, what the sheet offers, and what a row says a provider holds.
 *
 * A provider's key is only ever the mask the host made of it, so nothing here derives or compares one:
 * the tests hand the mask a host would and read back the string they gave.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  configuredRows,
  llmRows,
  readTarget,
  rowOf,
  SET,
  sttAddressLabel,
  sttRows,
  targetOf,
} from "../src/lib/providers.ts"

const LLM = {
  providers: [
    {
      slug: "elevenlabs",
      label: "ElevenLabs",
      description: "Voices",
      env: "ELEVENLABS_API_KEY",
      base_url_env: "",
      base_url: "",
      masked: null,
    },
    {
      slug: "openai",
      label: "OpenAI",
      description: "The vendor's own API",
      env: "OPENAI_API_KEY",
      base_url_env: "OPENAI_BASE_URL",
      base_url: "",
      masked: null,
    },
    {
      slug: "groq",
      label: "Groq",
      description: "Fast inference",
      env: "GROQ_API_KEY",
      base_url_env: "",
      base_url: "",
      masked: "gsk-...c123",
    },
    {
      slug: "zai",
      label: "z.ai",
      description: "An address of its own, no key",
      env: "ZAI_API_KEY",
      base_url_env: "ZAI_BASE_URL",
      base_url: "http://box:8080/v1",
      masked: null,
    },
  ],
  endpoints: [],
}

const STT = [
  { name: "openai", masked: "sk-o...c123", env: "OPENAI_API_KEY", baseUrl: "" },
  { name: "groq", masked: null, env: "GROQ_API_KEY" },
  { name: "elevenlabs", masked: null, env: "ELEVENLABS_API_KEY", baseUrl: "http://mine:9000" },
]

test("a target is a kind and an id, and reads back as the two", () => {
  assert.equal(targetOf("llm", "openai"), "llm:openai")
  assert.equal(targetOf("stt", "openai"), "stt:openai", "the same vendor, two providers")
  assert.deepEqual(readTarget("stt:elevenlabs"), { kind: "stt", id: "elevenlabs" })
  assert.deepEqual(readTarget("llm:custom:home"), { kind: "llm", id: "custom:home" }, "an id keeps its colons")
  assert.equal(readTarget("openai"), undefined, "no kind is no target")
  assert.equal(readTarget("tts:openai"), undefined, "a kind this build doesn't draw")
  assert.equal(readTarget("llm:"), undefined, "no id is no target")
})

test("the model providers' rows are A to Z, and say what each holds", () => {
  const rows = llmRows(LLM)
  assert.deepEqual(
    rows.map((row) => row.title),
    ["ElevenLabs", "Groq", "OpenAI", "z.ai"],
    "name order, folded, whatever order the catalog answered in",
  )
  const openai = rows.find((row) => row.title === "OpenAI")
  assert.equal(openai.mask, "", "no key set reads as no mask")
  assert.equal(openai.line, "", "and a provider holding nothing says so")
  assert.equal(openai.configured, false)
  assert.deepEqual(
    openai.address,
    { variable: "OPENAI_BASE_URL", value: "" },
    "the host names a variable for the address, so the screen draws the field",
  )
  assert.equal(
    openai.keyVariable,
    "OPENAI_API_KEY",
    "and the key's field is hinted at with the variable it is written to",
  )
})

test("a provider with no address variable of its own draws no address field", () => {
  const groq = llmRows(LLM).find((row) => row.title === "Groq")
  assert.equal("address" in groq, false, "one address, so nothing for the form to write")
  assert.equal(groq.configured, true, "a key is enough to be configured")
})

test("an address alone configures a provider, and so does a key", () => {
  const rows = llmRows(LLM)
  assert.deepEqual(
    configuredRows(rows).map((row) => row.title),
    ["Groq", "z.ai"],
    "a self-hosted gateway may need no key at all",
  )
})

test("the speech providers' rows say what each voice holds, and take their names from the catalog", () => {
  const rows = sttRows(STT, LLM)
  assert.deepEqual(
    rows.map((row) => row.title),
    ["ElevenLabs (speech-to-text)", "Groq (speech-to-text)", "OpenAI (speech-to-text)"],
    "the catalog's own spelling, and the kind where a model provider holds the same key",
  )
  const openai = rows.find((row) => row.target === "stt:openai")
  assert.equal(openai.mask, "sk-o...c123", "the mask the host made, drawn as it arrived")
  assert.equal(openai.line, "sk-o...c123", "and the row draws it")
  assert.equal(openai.configured, true)
  assert.deepEqual(openai.address, { variable: "stt.openai.base_url", value: "" })
  const groq = rows.find((row) => row.target === "stt:groq")
  assert.equal("address" in groq, false, "groq dials Hermes's own address, so no field")
  assert.equal(groq.configured, false)
})

test("a provider set only by an address says that address, not that nothing is set", () => {
  const zai = llmRows(LLM).find((row) => row.title === "z.ai")
  assert.equal(zai.configured, true, "an address of its own is something the bot holds")
  assert.equal(zai.mask, "", "and there is no key beside it")
  assert.equal(zai.line, "http://box:8080/v1", "so the row says the address it dials")
})

test("a voice whose key lives in a model provider's variable says which kind it is", () => {
  const rows = sttRows(STT, LLM)
  const openai = rows.find((row) => row.target === "stt:openai")
  assert.equal(openai.sharedWith, "OpenAI", "one variable, so one credential written by two rows")
  assert.equal(openai.title, "OpenAI (speech-to-text)", "and the card tells the two apart")
  const alone = sttRows([{ name: "my-voice", masked: null, env: "MY_VOICE_KEY" }], LLM)[0]
  assert.equal("sharedWith" in alone, false, "a variable of its own is nobody else's key")
})

test("a voice the catalog doesn't know is titled from its own name, spelled as the app spells it", () => {
  const rows = sttRows([{ name: "my-voice", masked: null }], LLM)
  assert.equal(rows[0].title, "My-voice", "the host's own name, with its first letter raised")
  assert.equal("keyVariable" in rows[0], false, "no variable named is no hint to give")
})

test("a voice is named the vendor's own way: `elevenlabs` reads ElevenLabs, `xai` reads xAI", () => {
  // A voice's name arrives as its host's slug, and the model catalog may not list the same vendor —
  // the speech pick names these rows too, so a row says the vendor's own spelling rather than a slug.
  const rows = sttRows(
    [
      { name: "elevenlabs", masked: "el-...4f21" },
      { name: "xai", masked: null },
      { name: "deepinfra", masked: null },
    ],
    undefined,
  )
  assert.deepEqual(
    rows.map((row) => row.title),
    ["DeepInfra", "ElevenLabs", "xAI"],
  )
})

test("a host that can only say a key is set still holds one, and its row says Set", () => {
  // A host from before the read sent `key_set` and no mask: the row it draws must still count as
  // configured, and say the one thing the host could say.
  const rows = sttRows([{ name: "groq", keySet: true, env: "GROQ_API_KEY" }], LLM)
  assert.equal(rows[0].configured, true, "a key the host won't describe is still a key")
  assert.equal(rows[0].line, SET, "and the row says so in the app's one word for it")
  const silent = sttRows([{ name: "groq", keySet: false }], LLM)
  assert.equal(silent[0].configured, false, "a host that says no is no")
  assert.equal(silent[0].line, "", "and the row holds nothing")
})

test("a speech provider is configured by a key or by an address of its own", () => {
  assert.deepEqual(
    configuredRows(sttRows(STT, LLM)).map((row) => row.target),
    ["stt:elevenlabs", "stt:openai"],
    "elevenlabs holds an address and no key; groq holds neither",
  )
})

test("the row a target names comes out of either list, and nothing comes of a name neither holds", () => {
  assert.equal(rowOf(LLM, STT, "llm:openai")?.kind, "llm")
  assert.equal(rowOf(LLM, STT, "stt:openai")?.kind, "stt")
  assert.equal(rowOf(LLM, STT, "llm:nobody"), undefined)
  assert.equal(rowOf(undefined, [], "llm:openai"), undefined, "a host that answered nothing")
  assert.equal(rowOf(LLM, STT, "nonsense"), undefined)
})

test("a speech provider's address field is hinted at with the path it is written to", () => {
  assert.equal(sttAddressLabel("openai"), "stt.openai.base_url")
})

test("a host that answered no providers draws no rows at all", () => {
  assert.deepEqual(llmRows(undefined), [])
  assert.deepEqual(sttRows([], undefined), [])
})
