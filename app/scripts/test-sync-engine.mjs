import assert from "node:assert/strict"
import test from "node:test"

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })

async function load(path, what) {
  try {
    return await import(path)
  } catch {
    assert.fail(`${what} is missing`)
  }
}

function fakeHost(initial = {}, conflict = undefined) {
  const docs = new Map()
  for (const [name, doc] of Object.entries(initial)) docs.set(name, { ...doc })
  const calls = []
  let etag = 1
  let queued = conflict
  const request = async (method, doc, body) => {
    calls.push({ method, doc, body })
    if (queued && queued.method === method && queued.doc === doc) {
      const step = queued
      queued = undefined
      docs.set(doc, { etag: `e${++etag}`, data: step.data })
      return json({ error: "Changed since it was read" }, 412)
    }
    if (method === "GET") {
      const held = docs.get(doc)
      return held ? json(held) : new Response(null, { status: 404 })
    }
    if (method === "POST" || method === "PUT") {
      const held = docs.get(doc)
      if (body?.etag) {
        if (!held || held.etag !== body.etag)
          return json({ error: "Changed since it was read" }, 412)
        const fresh = `e${++etag}`
        docs.set(doc, { etag: fresh, data: body.data })
        return json({ etag: fresh })
      }
      if (held) return json({ error: "Changed since it was read" }, 412)
      const fresh = `e${++etag}`
      docs.set(doc, { etag: fresh, data: body.data })
      return json({ etag: fresh })
    }
    if (method === "DELETE") {
      docs.delete(doc)
      return new Response(null, { status: 204 })
    }
    throw new Error(`unexpected ${method} ${doc}`)
  }
  return { docs, calls, request }
}

function memoryBots() {
  const profiles = new Map()
  const tombstones = new Map()
  return {
    profiles,
    tombstones,
    store: {
      profiles: async () => [...profiles.values()],
      botTombstones: async () => [...tombstones.values()],
      getProfile: async (id) => profiles.get(id),
      saveProfile: async (profile) => {
        profiles.set(profile.id, profile)
        tombstones.delete(`bot:${profile.id}`)
      },
      removeProfile: async (id) => {
        profiles.delete(id)
      },
      forgetTombstone: async (id) => {
        tombstones.delete(id)
      },
    },
  }
}

const profile = (id, updatedAt, baseUrl, apiKey, extra = {}) => ({
  id,
  name: id,
  baseUrl,
  apiKey,
  model: "hermes-agent",
  botId: "bubble",
  createdAt: 1,
  updatedAt,
  ...extra,
})

const botEntry = (at, baseUrl, apiKey, extra = {}) => ({
  at,
  value: {
    name: baseUrl,
    baseUrl,
    apiKey,
    model: "hermes-agent",
    botId: "bubble",
    createdAt: at,
    ...extra,
  },
})

test("sync merges the bots document over plaintext host documents and retries a 412", async () => {
  const hostMod = await load("../src/lib/sync-server.ts", "host document adapter")
  const engine = await load("../src/lib/sync-engine.ts", "plaintext document sync engine")
  const botsMod = await load("../src/lib/sync-bots.ts", "bots document sync")
  assert.equal(typeof hostMod.hostDocs, "function", "host document adapter")
  assert.equal(typeof engine.syncDocuments, "function", "sync engine syncs the five documents")
  assert.equal(typeof botsMod.botsSync, "function", "bots document sync")

  const remote = botEntry(100, "https://remote.example/v1", "remote-key")
  const concurrent = botEntry(150, "https://other.example/v1", "other-key")
  const host = fakeHost(
    {
      bots: { etag: "e1", data: { remote: remote } },
      prompts: { etag: "p1", data: { p: { at: 1, value: { name: "Keep me" } } } },
    },
    {
      method: "POST",
      doc: "bots",
      data: { remote: remote, other: concurrent },
    },
  )
  const device = memoryBots()
  await device.store.saveProfile(
    profile("local", 200, "https://local.example/v1", "local-key", {
      disabled: true,
      seenAt: 123,
    }),
  )
  const server = { url: "https://sync.example", key: "sync-key", group: "group-1" }

  await engine.syncDocuments(hostMod.hostDocs(server, host.request), {
    bots: botsMod.botsSync(device.store),
  })

  assert.deepEqual(
    host.calls.filter((call) => call.doc === "bots").map(({ method }) => method),
    ["GET", "POST", "GET", "POST"],
  )
  const stored = host.docs.get("bots").data
  assert.deepEqual(Object.keys(stored).sort(), ["local", "other", "remote"])
  assert.equal(stored.local.value.baseUrl, "https://local.example/v1")
  assert.equal(stored.local.value.apiKey, "local-key")
  assert.equal("disabled" in stored.local.value, false, "local fields stay off the document")
  assert.equal("seenAt" in stored.local.value, false, "local fields stay off the document")
  assert.equal("v" in stored, false, "the document is plaintext, not sealed")

  assert.deepEqual([...new Set(host.calls.map((call) => call.doc))].sort(), [
    "appearance",
    "bots",
    "code",
    "prompts",
    "settings",
    "shares",
  ])
  assert.equal(
    host.calls.some((call) => call.doc === "vault" || call.doc === "inbox"),
    false,
  )
  assert.deepEqual(host.docs.get("prompts").data, {
    p: { at: 1, value: { name: "Keep me" } },
  })

  assert.equal(device.profiles.get("remote").baseUrl, "https://remote.example/v1")
  assert.equal(device.profiles.get("remote").apiKey, "remote-key")
  assert.equal(device.profiles.get("other").baseUrl, "https://other.example/v1")
  assert.equal(device.profiles.get("other").apiKey, "other-key")
})

test("a new device recovers every linked host from the bots document", async () => {
  const hostMod = await load("../src/lib/sync-server.ts", "host document adapter")
  const engine = await load("../src/lib/sync-engine.ts", "plaintext document sync engine")
  const botsMod = await load("../src/lib/sync-bots.ts", "bots document sync")
  assert.equal(typeof hostMod.hostDocs, "function", "host document adapter")
  assert.equal(typeof engine.syncDocuments, "function", "sync engine syncs the five documents")
  assert.equal(typeof botsMod.botsSync, "function", "bots document sync")

  const one = botEntry(10, "https://one.example/v1", "one-key", { hostId: "host-1" })
  const two = botEntry(20, "https://two.example/v1", "two-key", { hostId: "host-2" })
  const host = fakeHost({
    bots: {
      etag: "e1",
      data: { "host:https://one.example": one, "host:https://two.example": two },
    },
  })
  const device = memoryBots()
  const server = { url: "https://sync.example", key: "sync-key", group: "group-1" }

  await engine.syncDocuments(hostMod.hostDocs(server, host.request), {
    bots: botsMod.botsSync(device.store),
  })

  assert.equal(device.profiles.size, 2)
  const recovered = [...device.profiles.values()].map(({ id, baseUrl, apiKey, hostId }) => ({
    id,
    baseUrl,
    apiKey,
    hostId,
  }))
  assert.deepEqual(
    recovered.sort((a, b) => a.id.localeCompare(b.id)),
    [
      {
        id: "host:https://one.example",
        baseUrl: "https://one.example/v1",
        apiKey: "one-key",
        hostId: "host-1",
      },
      {
        id: "host:https://two.example",
        baseUrl: "https://two.example/v1",
        apiKey: "two-key",
        hostId: "host-2",
      },
    ],
  )
  assert.equal(
    host.calls.some((call) => call.method !== "GET"),
    false,
  )
})

test("syncDocuments reads the six documents concurrently", async () => {
  const engine = await load("../src/lib/sync-engine.ts", "plaintext document sync engine")
  const docs = new Map([
    ["bots", { etag: "b1", data: {} }],
    ["prompts", { etag: "p1", data: {} }],
    ["settings", { etag: "s1", data: {} }],
    ["shares", { etag: "sh1", data: {} }],
    ["code", { etag: "c1", data: {} }],
    ["appearance", { etag: "a1", data: {} }],
  ])
  let started = 0
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const host = {
    getDoc: async (doc) => {
      started += 1
      if (started === 6) release()
      await gate
      const held = docs.get(doc)
      return held ? { etag: held.etag, data: structuredClone(held.data) } : null
    },
    putDoc: async () => true,
    deleteDoc: async () => {},
  }
  await Promise.race([
    engine.syncDocuments(host),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("documents were synced one at a time")), 1000),
    ),
  ])
  assert.equal(started, 6)
})
