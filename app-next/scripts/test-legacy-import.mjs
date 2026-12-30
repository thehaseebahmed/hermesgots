import assert from "node:assert/strict"
import test from "node:test"

import { IDBFactory } from "fake-indexeddb"

async function loadLegacy() {
  try {
    return await import("../src/lib/legacy-netlify.ts")
  } catch (error) {
    assert.fail(`the legacy Netlify migration is missing: ${error.message}`)
  }
}

function memoryStorage(initial = {}) {
  const items = new Map(Object.entries(initial))
  const storage = {
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: (key) => items.delete(key),
    clear: () => items.clear(),
  }
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  })
  return storage
}

const encoder = new TextEncoder()
const toBase64 = (bytes) => Buffer.from(bytes).toString("base64")

async function seal(key, value, aad) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(aad) },
    key,
    encoder.encode(JSON.stringify(value)),
  )
  return { v: 1, iv: toBase64(iv), ct: toBase64(ct) }
}

async function oldKeyDatabase(key, userId) {
  const indexedDB = new IDBFactory()
  const database = await new Promise((resolve, reject) => {
    const opening = indexedDB.open("gots", 5)
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore("vault", { keyPath: "id" })
    }
    opening.onsuccess = () => resolve(opening.result)
    opening.onerror = () => reject(opening.error)
  })
  await new Promise((resolve, reject) => {
    const transaction = database.transaction("vault", "readwrite")
    transaction.objectStore("vault").put({ id: "key", userId, key })
    transaction.oncomplete = resolve
    transaction.onerror = () => reject(transaction.error)
  })
  database.close()
  return indexedDB
}

function useIndexedDB(indexedDB) {
  Object.defineProperty(globalThis, "indexedDB", {
    value: indexedDB,
    configurable: true,
    writable: true,
  })
}

const clone = (value) => structuredClone(value)

function fakeHost(initial = {}, { conflict, failPut } = {}) {
  const docs = new Map(
    Object.entries(initial).map(([name, held]) => [name, { etag: held.etag, data: clone(held.data) }]),
  )
  const calls = []
  let next = 1
  let pendingConflict = conflict
  let pendingFailure = failPut
  return {
    docs,
    calls,
    getDoc: async (doc) => {
      calls.push({ method: "GET", doc })
      const held = docs.get(doc)
      return held ? { etag: held.etag, data: clone(held.data) } : null
    },
    putDoc: async (doc, data, etag) => {
      calls.push({ method: "PUT", doc, etag })
      if (pendingFailure && pendingFailure.doc === doc) {
        const failure = pendingFailure
        pendingFailure = undefined
        if (failure.error) throw failure.error
      }
      if (pendingConflict && pendingConflict.doc === doc) {
        const step = pendingConflict
        pendingConflict = undefined
        docs.set(doc, { etag: `e${++next}`, data: clone(step.data) })
        return false
      }
      const held = docs.get(doc)
      if (held && held.etag !== etag) return false
      if (!held && etag !== undefined) return false
      docs.set(doc, { etag: `e${++next}`, data: clone(data) })
      return true
    },
    deleteDoc: async (doc) => {
      docs.delete(doc)
    },
  }
}

const oldAccount = "account-old"

const oldBots = {
  "old-bot": {
    at: 100,
    value: {
      name: "Old Bot",
      baseUrl: "https://old.example/v1",
      apiKey: "old-host-key",
      model: "hermes-agent",
      botId: "bubble",
      createdAt: 100,
    },
  },
}

const oldPrompts = {
  p1: { at: 110, value: { name: "Old prompt", tags: ["old"], body: "old body" } },
  p2: { at: 150, value: { name: "Second prompt", tags: [], body: "second body" } },
}

const oldSettings = {
  appearance: {
    at: 120,
    value: { steerByDefault: true, breakReminders: false, navShortcuts: true },
  },
}

const oldShares = {
  "share-old": {
    at: 130,
    value: {
      missionId: "mission-1",
      profileId: "profile-1",
      link: "https://hermesgots.dev/share#old",
      deleteToken: "old-token",
      createdAt: 1,
      expiresAt: 9_999_999_999_999,
    },
  },
}

const oldCode = {
  choice: { at: 140, value: { projectId: "project-1", repos: ["repo-1"] } },
}

const oldDocs = {
  bots: oldBots,
  prompts: oldPrompts,
  settings: oldSettings,
  shares: oldShares,
  code: oldCode,
  vault: { wrapped: "not-for-import" },
  inbox: { privateKey: "not-for-import" },
}

async function sealedOldDocs(key, userId) {
  const sealed = {}
  for (const [name, value] of Object.entries(oldDocs)) {
    sealed[name] = await seal(key, value, `gots:${userId}:${name}`)
  }
  return sealed
}

test("the first link moves old sealed documents to the host", async () => {
  const legacy = await loadLegacy()
  assert.equal(typeof legacy.importLegacyDocuments, "function", "the migration seam exists")

  const storage = memoryStorage()
  const oldKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ])
  useIndexedDB(await oldKeyDatabase(oldKey, oldAccount))
  const sealed = await sealedOldDocs(oldKey, oldAccount)

  const hostBot = {
    at: 50,
    value: {
      name: "Host Bot",
      baseUrl: "https://host.example/v1",
      apiKey: "host-key",
      model: "hermes-agent",
      botId: "bubble",
      createdAt: 50,
    },
  }
  const concurrentBot = {
    at: 160,
    value: {
      name: "Concurrent Bot",
      baseUrl: "https://other.example/v1",
      apiKey: "other-key",
      model: "hermes-agent",
      botId: "bubble",
      createdAt: 160,
    },
  }
  const host = fakeHost(
    {
      bots: { etag: "e0", data: { "host-bot": hostBot } },
      prompts: {
        etag: "p0",
        data: {
          p1: { at: 200, value: { name: "Host newer", tags: [], body: "host body" } },
          "host-only": { at: 180, value: { name: "Host only", tags: [], body: "keep" } },
        },
      },
    },
    {
      conflict: {
        doc: "bots",
        data: { "host-bot": hostBot, "concurrent-bot": concurrentBot },
      },
    },
  )

  const requested = []
  const readDoc = async (session, doc) => {
    requested.push({ session, doc })
    return sealed[doc] ?? null
  }

  const result = await legacy.importLegacyDocuments({
    readSession: () => "old-session-token",
    readKey: () => legacy.readLegacyKey(),
    readDoc,
    host,
  })
  assert.equal(result, "imported")

  assert.deepEqual(
    requested.map(({ doc }) => doc).sort(),
    ["bots", "code", "prompts", "settings", "shares"],
  )
  assert.equal(
    requested.every(({ session }) => session === "old-session-token"),
    true,
    "every old document is read with the old session",
  )
  assert.equal(
    requested.some(({ doc }) => doc === "vault" || doc === "inbox"),
    false,
  )

  assert.deepEqual(
    host.calls.filter((call) => call.doc === "bots").map(({ method }) => method),
    ["GET", "PUT", "GET", "PUT"],
  )
  assert.deepEqual(Object.keys(host.docs.get("bots").data).sort(), [
    "concurrent-bot",
    "host-bot",
    "old-bot",
  ])
  assert.deepEqual(host.docs.get("bots").data["old-bot"], oldBots["old-bot"])
  assert.deepEqual(host.docs.get("bots").data["host-bot"], hostBot)
  assert.deepEqual(host.docs.get("bots").data["concurrent-bot"], concurrentBot)

  const prompts = host.docs.get("prompts").data
  assert.equal(prompts.p1.value.name, "Host newer")
  assert.equal(prompts.p1.at, 200)
  assert.equal(prompts["host-only"].value.name, "Host only")
  assert.deepEqual(prompts.p2, oldPrompts.p2)

  assert.deepEqual(host.docs.get("settings").data, oldSettings)
  assert.deepEqual(host.docs.get("shares").data, oldShares)
  assert.deepEqual(host.docs.get("code").data, oldCode)
  for (const name of ["bots", "prompts", "settings", "shares", "code"]) {
    assert.equal("v" in host.docs.get(name).data, false, `${name} is plaintext on the host`)
  }

  assert.equal(legacy.legacyImportDone(), true)
  assert.notEqual(storage.getItem(`gots-next:${legacy.LEGACY_IMPORT_DONE_KEY}`), null)

  const callsBefore = host.calls.length
  const requestedBefore = requested.length
  assert.equal(
    await legacy.importLegacyDocuments({
      readSession: () => "old-session-token",
      readKey: () => legacy.readLegacyKey(),
      readDoc,
      host,
    }),
    "done",
  )
  assert.equal(requested.length, requestedBefore, "old Netlify is not called after done")
  assert.equal(host.calls.length, callsBefore, "the host is not merged again after done")
})

test("a device with no old session or key skips with no error", async () => {
  const legacy = await loadLegacy()
  memoryStorage()
  let keyReads = 0
  let docReads = 0
  const host = fakeHost()
  const options = {
    readSession: () => null,
    readKey: async () => {
      keyReads++
      return null
    },
    readDoc: async () => {
      docReads++
      return null
    },
    host,
  }

  assert.equal(await legacy.importLegacyDocuments(options), "skipped")
  assert.equal(keyReads, 0, "no key is read when no old session exists")
  assert.equal(docReads, 0)
  assert.equal(host.calls.length, 0)
  assert.equal(legacy.legacyImportDone(), false)

  assert.equal(
    await legacy.importLegacyDocuments({ ...options, readSession: () => "old-session-token" }),
    "skipped",
  )
  assert.equal(keyReads, 1)
  assert.equal(docReads, 0, "no old document is read when no old key exists")
  assert.equal(host.calls.length, 0)
  assert.equal(legacy.legacyImportDone(), false)
})

test("the old key reader reads the vault row and leaves a missing old database alone", async () => {
  const legacy = await loadLegacy()
  const fresh = new IDBFactory()
  useIndexedDB(fresh)
  assert.equal(await legacy.readLegacyKey(), null)
  assert.deepEqual(await fresh.databases(), [])

  const oldKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ])
  useIndexedDB(await oldKeyDatabase(oldKey, oldAccount))
  const row = await legacy.readLegacyKey()
  assert.equal(row.userId, oldAccount)
  assert.equal(row.key.algorithm.name, "AES-GCM")
})

test("a missing old key database is not reopened on a later pass", async () => {
  const legacy = await loadLegacy()
  const fresh = new IDBFactory()
  let opens = 0
  const factory = {
    open: (...args) => {
      opens += 1
      return fresh.open(...args)
    },
    deleteDatabase: (...args) => fresh.deleteDatabase(...args),
  }
  useIndexedDB(factory)
  assert.equal(await legacy.readLegacyKey(), null)
  assert.equal(await legacy.readLegacyKey(), null)
  assert.equal(opens, 1, "the missing old database is remembered for this session")
})

test("the old session comes from the identity cookie or the old Android tokens", async () => {
  const legacy = await loadLegacy()
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document")
  try {
    memoryStorage({
      "gots-identity": JSON.stringify({
        access: "native-token",
        refresh: "r",
        expiresAt: Date.now() + 3_600_000,
      }),
    })
    assert.equal(await legacy.readLegacySession(true), "native-token")
    memoryStorage({
      "gots-identity": JSON.stringify({ access: "native-token", refresh: "r", expiresAt: 1 }),
    })
    assert.equal(
      await legacy.readLegacySession(true),
      null,
      "an expired native access token is never treated as live",
    )
    memoryStorage()
    assert.equal(await legacy.readLegacySession(true), null)

    Object.defineProperty(globalThis, "document", {
      value: { cookie: "theme=dark; nf_jwt=a%2Bb; other=1" },
      configurable: true,
      writable: true,
    })
    assert.equal(await legacy.readLegacySession(false), "a+b")
    Object.defineProperty(globalThis, "document", {
      value: { cookie: "theme=dark" },
      configurable: true,
      writable: true,
    })
    assert.equal(await legacy.readLegacySession(false), null)
  } finally {
    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument)
    else delete globalThis.document
  }
})

test("an expired old Android token is refreshed and stored again", async () => {
  const legacy = await loadLegacy()
  const storage = memoryStorage({
    "gots-identity": JSON.stringify({
      access: "old-expired",
      refresh: "old-refresh",
      expiresAt: Date.now() - 60_000,
    }),
  })
  const requests = []
  const request = async (method, url, options = {}) => {
    requests.push({ method, url, data: options.data, headers: options.headers })
    return {
      status: 200,
      data: { access_token: "fresh-access", refresh_token: "fresh-refresh", expires_in: 3600 },
    }
  }
  const token = await legacy.readLegacySession(true, {
    site: "https://site.example",
    request,
  })
  assert.equal(token, "fresh-access")
  assert.equal(requests.length, 1)
  assert.equal(requests[0].method, "POST")
  assert.match(requests[0].url, /site\.example\/\.netlify\/identity\/token$/)
  const stored = JSON.parse(storage.getItem("gots-identity"))
  assert.equal(stored.access, "fresh-access")
  assert.equal(stored.refresh, "fresh-refresh")
})

test("on Android the old sync function is called through native HTTP, not fetch", async () => {
  const legacy = await loadLegacy()
  const calls = []
  const realFetch = globalThis.fetch
  globalThis.fetch = async () => {
    throw new Error("fetch must not be used on Android")
  }
  try {
    const reader = legacy.legacyNetlifyDocs("https://site.example/", {
      native: true,
      request: async (method, url, options = {}) => {
        calls.push({ method, url, headers: options.headers })
        if (url.endsWith("doc=bots")) {
          return { status: 200, data: { data: { sealed: true } } }
        }
        return { status: 404, data: { error: "Not found" } }
      },
    })
    assert.deepEqual(await reader("old-token", "bots"), { sealed: true })
    assert.equal(await reader("old-token", "code"), null)
    assert.equal(calls.length, 2)
    assert.equal(calls[0].headers.Authorization, "Bearer old-token")
    assert.equal(calls[0].method, "GET")
  } finally {
    globalThis.fetch = realFetch
  }
})

test("the old documents are read concurrently", async () => {
  const legacy = await loadLegacy()
  memoryStorage()
  const oldKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ])
  const sealed = await sealedOldDocs(oldKey, oldAccount)
  const host = fakeHost()
  let started = 0
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const readDoc = async (_session, doc) => {
    started += 1
    if (started === 5) release()
    await gate
    return sealed[doc] ?? null
  }
  const result = await Promise.race([
    legacy.importLegacyDocuments({
      readSession: () => "old-session-token",
      readKey: () => ({ userId: oldAccount, key: oldKey }),
      readDoc,
      host,
    }),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("old documents were read one at a time")), 1000),
    ),
  ])
  assert.equal(result, "imported")
  assert.equal(started, 5)
})

test("a failed host write keeps the import pending for the next sync", async () => {
  const legacy = await loadLegacy()
  memoryStorage()
  const oldKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ])
  const sealed = await sealedOldDocs(oldKey, oldAccount)
  const host = fakeHost(
    {},
    { failPut: { doc: "shares", error: new Error("host write failed") } },
  )
  const options = {
    readSession: () => "old-session-token",
    readKey: () => ({ userId: oldAccount, key: oldKey }),
    readDoc: async (_session, doc) => sealed[doc] ?? null,
    host,
  }

  await assert.rejects(() => legacy.importLegacyDocuments(options), /host write failed/)
  assert.equal(legacy.legacyImportDone(), false, "a failed write leaves the flag unset")

  const existingShare = {
    at: 20,
    value: {
      missionId: "mission-2",
      profileId: "profile-2",
      link: "https://hermesgots.dev/share#existing",
      deleteToken: "existing-token",
      createdAt: 2,
      expiresAt: 9_999_999_999_999,
    },
  }
  host.docs.set("shares", { etag: "h1", data: { "share-existing": existingShare } })

  assert.equal(await legacy.importLegacyDocuments(options), "imported")
  assert.equal(legacy.legacyImportDone(), true)
  assert.deepEqual(Object.keys(host.docs.get("shares").data).sort(), [
    "share-existing",
    "share-old",
  ])
  assert.deepEqual(host.docs.get("shares").data["share-old"], oldShares["share-old"])
  assert.deepEqual(host.docs.get("shares").data["share-existing"], existingShare)
})
