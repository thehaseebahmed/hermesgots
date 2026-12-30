import assert from "node:assert/strict"
import test from "node:test"
import { useState } from "react"

import { clearAllData, db, deleteProfile } from "@/lib/db"
import { cachedSpeech, getSpeech, probeSpeech, setSpeech, useSpeech } from "@/lib/host-speech"
import { connectionKey } from "@/lib/connection"
import { keepSpeechSettings } from "@/lib/provider-cache"
import type { SpeechSettings } from "@/lib/speech"
import {
  botProfile,
  click,
  connection,
  find,
  mount,
  seedSettings,
  until,
} from "./component-kit.tsx"

const config = { baseUrl: "http://host.test:8642/v1", apiKey: "key" }

const answer = {
  model: "small",
  models: [
    {
      name: "small",
      size_mb: 484,
      measured: { realtime: 3.2, at: "2026-11-02T09:00:00Z" },
      keeps_up: true,
      recommended: true,
      downloaded: true,
      in_use: true,
      downloading: false,
    },
  ],
  probe: { owed: false, measured: 1, recommended: "small", elsewhere: null, reason: null, at: null },
  warning: null,
  cleanup: { model: null, allowed: true, reason: null },
}

function host(body: unknown, status = 200) {
  const calls: { path: string; method: string; sent: unknown }[] = []
  globalThis.fetch = (async (input, init) => {
    calls.push({
      path: new URL(String(input)).pathname,
      method: init?.method ?? "GET",
      sent: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  }) as typeof globalThis.fetch
  return calls
}

test("the read is the host's speech route, and answers the shape the tab draws", async () => {
  const calls = host({ speech: answer })
  const speech = await getSpeech(config)
  assert.match(calls[0].path, /\/api\/plugins\/gots\/speech$/)
  assert.equal(calls[0].method, "GET")
  assert.equal(speech.model, "small")
  assert.equal(speech.models[0].inUse, true)
})

test("a model pick sends only the model", async () => {
  const calls = host({ speech: { ...answer, model: "base" } })
  await setSpeech(config, { model: "base" })
  assert.deepEqual(calls[0].sent, { model: "base" })
})

test("cleanup's pick sends only its own line, and null hands the phrase back to the bot's model", async () => {
  const calls = host({ speech: answer })
  await setSpeech(config, { cleanup_model: { provider: "acme", model: "fast" } })
  await setSpeech(config, { cleanup_model: null })
  assert.deepEqual(calls[0].sent, { cleanup_model: { provider: "acme", model: "fast" } })
  assert.deepEqual(calls[1].sent, { cleanup_model: null })
})

test("a write the host refuses rejects in the host's own words", async () => {
  host({ error: { message: "enormous isn't a speech model this host can use." } }, 400)
  await assert.rejects(
    setSpeech(config, { model: "enormous" }),
    /enormous isn't a speech model this host can use/,
  )
})

test("a probe is the host's own route, and answers the record its rows are drawn from", async () => {
  const calls = host({ speech: answer })
  const probed = await probeSpeech(config)
  assert.match(calls[0].path, /\/api\/plugins\/gots\/speech\/probe$/)
  assert.equal(calls[0].method, "POST")
  assert.equal(calls[0].sent, undefined, "a probe carries nothing: the host decides what it hears")
  assert.equal(probed.models[0].measured?.realtime, 3.2)
  assert.equal(probed.models[0].recommended, true)
})

test("a probe the host refuses rejects in the host's own words", async () => {
  host({ error: { message: "This host is hearing a take right now." } }, 409)
  await assert.rejects(probeSpeech(config), /hearing a take right now/)
})

test("a read keeps the host's whole answer on this device, keyed by the connection it came from", async () => {
  await db.speechCache.clear()
  host({ speech: answer })
  await getSpeech(config)

  const kept = await db.speechCache.get(connectionKey(config))
  assert.equal(kept?.speech.model, "small", "the answer a page opens on before its own read lands")
  assert.equal(
    kept?.speech.models[0]?.inUse,
    true,
    "the model list and everything else the page draws, not the name alone",
  )
  assert.equal(
    await cachedSpeech(connectionKey(config)).then((one) => one?.model),
    "small",
    "and one reader answers it",
  )

  // A write is an answer too: the host states the block it now holds, and the device keeps it.
  host({ speech: { ...answer, model: "base" } })
  await setSpeech(config, { model: "base" })
  assert.equal(
    (await cachedSpeech(connectionKey(config)))?.model,
    "base",
    "a successful write replaces the copy",
  )

  // A failed read keeps what was there: the page draws the older answer rather than nothing.
  host({ error: { message: "No speech here." } }, 500)
  await assert.rejects(getSpeech(config))
  assert.equal((await cachedSpeech(connectionKey(config)))?.model, "base", "a failed read keeps it")
})

test("a bot's copy of its host's answer goes with the bot, and a clear leaves none", async () => {
  const server = connection("dropped")
  const profile = botProfile("dropped")
  await db.profiles.clear()
  await db.speechCache.clear()
  await db.profiles.put(profile)
  host({ speech: answer })
  await getSpeech(server)
  assert.ok(await db.speechCache.get(connectionKey(server)), "the answer this device read")

  await deleteProfile(profile.id, { last: true })
  assert.equal(await db.speechCache.count(), 0, "goes with the bot it belongs to")

  await getSpeech(server)
  await clearAllData()
  assert.equal(await db.speechCache.count(), 0, "and Clear local data leaves no copy behind")
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })

test("a failed speech read on one bot does not stand over the next bot's kept answer", async () => {
  await seedSettings()
  const a = { baseUrl: "http://a-probe.test/v1", apiKey: "key-a-probe" }
  const b = { baseUrl: "http://b-probe.test/v1", apiKey: "key-b-probe" }
  const kept: SpeechSettings = {
    model: "kept-model",
    models: [],
    cleanup: { model: null, allowed: true, reason: null, level: "light" },
  }
  keepSpeechSettings(connectionKey(b), kept)
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", features: ["speech_model", "stt_settings", "stt_keys"] })
    if (url.pathname.endsWith("/plugins/gots/speech"))
      return json({ error: { message: "host A refused" } }, 500)
    return json({})
  }) as typeof fetch

  function Probe() {
    const [which, setWhich] = useState<"a" | "b">("a")
    const speech = useSpeech(which === "a" ? a : b)
    return (
      <div>
        <button data-switch onClick={() => setWhich("b")}>
          switch
        </button>
        <span data-problem>{speech.readProblem ?? ""}</span>
        <span data-model>{speech.model ?? ""}</span>
      </div>
    )
  }

  await mount(<Probe />, async () => {
    await until(async () => Boolean((find("[data-problem]")?.textContent ?? "").length), "A's refusal")
    await click(find("[data-switch]"))
    await until(async () => find("[data-model]")?.textContent === "kept-model", "B's kept model")
    assert.equal(find("[data-problem]")?.textContent, "", "B's kept answer shows no error from A")
  })
})

test("a write without the stt block keeps the block the read held on the next mount", async () => {
  await seedSettings()
  const server = { baseUrl: "http://no-stt-probe.test/v1", apiKey: "key-no-stt-probe" }
  let gets = 0
  const full = {
    model: "small",
    models: [],
    cleanup: { model: null, allowed: true, reason: null, level: "light" },
    hearing: { sent: false },
    stt: {
      values: { "stt.local.model": "small" },
      defaults: { "stt.local.model": "base", "stt.enabled": true },
      providers: [
        {
          name: "openai",
          env: "OPENAI_API_KEY",
          masked: "sk-o...c123",
          key_set: true,
          base_url: "",
        },
      ],
    },
  }
  const noStt = {
    model: "small",
    models: [],
    cleanup: { model: null, allowed: true, reason: null, level: "light" },
    hearing: { sent: false },
  }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const method = (init?.method ?? "GET").toUpperCase()
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({
        name: "gots",
        features: ["speech_model", "stt_settings", "stt_keys", "cleanup_level"],
      })
    if (url.pathname.endsWith("/plugins/gots/speech") && method === "GET") {
      gets += 1
      return json({ speech: full })
    }
    if (url.pathname.endsWith("/plugins/gots/speech") && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { cleanup_level?: string }
      return json({
        speech: { ...noStt, cleanup: { ...noStt.cleanup, level: body.cleanup_level ?? "light" } },
      })
    }
    return json({})
  }) as typeof fetch

  function Probe() {
    const speech = useSpeech(server)
    return (
      <div>
        <button data-level onClick={() => void speech.chooseLevel("high")}>
          high
        </button>
        <span data-has-stt>{String(Boolean(speech.settings?.stt))}</span>
        <span data-level-value>{speech.settings?.cleanup.level ?? ""}</span>
      </div>
    )
  }

  await mount(<Probe />, async () => {
    await until(async () => find("[data-level-value]")?.textContent === "light", "the read")
    await click(find("[data-level]"))
    await until(async () => find("[data-level-value]")?.textContent === "high", "the write landed")
    assert.equal(find("[data-has-stt]")?.textContent, "true", "state keeps stt after write")
  })
  await mount(<Probe />, async () => {
    await until(async () => Boolean(find("[data-level-value]")?.textContent), "the mount")
    assert.equal(gets, 1, "second mount asked the host nothing")
    assert.equal(find("[data-has-stt]")?.textContent, "true", "kept answer keeps stt")
  })
})

test("an answer Dexie refuses is still kept in memory", async () => {
  await seedSettings()
  const server = { baseUrl: "http://put-fail-probe.test/v1", apiKey: "key-put-fail-probe" }
  let gets = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", features: ["speech_model", "stt_settings", "stt_keys"] })
    if (url.pathname.endsWith("/plugins/gots/speech")) {
      gets += 1
      return json({
        speech: {
          model: "small",
          models: [],
          cleanup: { model: null, allowed: true, reason: null, level: "light" },
          stt: { values: {}, defaults: {}, providers: [] },
        },
      })
    }
    return json({})
  }) as typeof fetch

  const table = db.speechCache as unknown as { put: (row: unknown) => Promise<unknown> }
  const put = table.put
  table.put = async () => {
    throw new Error("QuotaExceededError")
  }
  function Probe() {
    const speech = useSpeech(server)
    return <span data-model>{speech.model ?? ""}</span>
  }
  try {
    await mount(<Probe />, async () => {
      await until(async () => find("[data-model]")?.textContent === "small", "the read")
    })
  } finally {
    table.put = put
  }
  await mount(<Probe />, async () => {
    await until(async () => find("[data-model]")?.textContent === "small", "the second mount")
    await until(
      async () => Boolean(await db.speechCache.get(connectionKey(server))),
      "the device copy put back",
    )
  })
  assert.equal(gets, 1, "the answer read once is kept in memory though Dexie refused it")
})
