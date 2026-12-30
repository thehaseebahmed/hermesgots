// The push worker's two reads that run with the app closed: the store it reads without Dexie, and the
// page it fetches ahead of a tap. Both must leave the app's own store alone and never fail the push.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import vm from "node:vm"

import { IDBFactory, IDBKeyRange } from "fake-indexeddb"

const SOURCE = readFileSync(new URL("../public/push-sw.js", import.meta.url), "utf8")

/** The worker's functions, run against a fresh IndexedDB and the fetch given. */
function worker(fetch = () => Promise.reject(new TypeError("offline"))) {
  const indexedDB = new IDBFactory()
  const context = vm.createContext({
    self: { addEventListener() {} },
    indexedDB,
    IDBKeyRange,
    fetch,
    AbortSignal,
    Response,
    caches: undefined,
    console,
  })
  vm.runInContext(SOURCE, context)
  return { indexedDB, context }
}

/** Opens a store the way the app does, at a version, with the tables given. */
function openStore(indexedDB, version, tables) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open("gots-next", version)
    opening.onupgradeneeded = () => {
      for (const table of tables) {
        if (!opening.result.objectStoreNames.contains(table)) {
          opening.result.createObjectStore(table, { keyPath: "id" })
        }
      }
    }
    opening.onsuccess = () => resolve(opening.result)
    opening.onerror = () => reject(opening.error)
    opening.onblocked = () => reject(new Error("blocked by the worker's connection"))
  })
}

test("a read before the app made its store creates nothing", async () => {
  const { indexedDB, context } = worker()
  assert.equal(await context.readStore("conversations", "c1"), undefined)
  assert.deepEqual(await indexedDB.databases(), [])
  // The app's own open is the first to make it, at its own version.
  const database = await openStore(indexedDB, 10, ["settings"])
  assert.equal(database.version, 10)
  database.close()
})

test("a read finds a row and lets go, so the app's next upgrade isn't held up", async () => {
  const { indexedDB, context } = worker()
  const database = await openStore(indexedDB, 10, ["conversations"])
  await new Promise((resolve, reject) => {
    const writing = database.transaction("conversations", "readwrite")
    writing.objectStore("conversations").put({ id: "c1", hermesSessionId: "s1" })
    writing.oncomplete = resolve
    writing.onerror = () => reject(writing.error)
  })
  database.close()

  const row = await context.readStore("conversations", "c1")
  assert.equal(row.hermesSessionId, "s1")
  assert.equal(await context.readStore("profiles", "p1"), undefined)

  const upgraded = await openStore(indexedDB, 20, ["conversations", "profiles"])
  assert.equal(upgraded.version, 20)
  upgraded.close()
})

test("a page that can't be fetched doesn't fail the push", async () => {
  const { indexedDB, context } = worker()
  const database = await openStore(indexedDB, 10, ["conversations", "profiles"])
  await new Promise((resolve, reject) => {
    const writing = database.transaction(["conversations", "profiles"], "readwrite")
    writing.objectStore("conversations").put({ id: "c1", hermesSessionId: "s1", profileId: "p1" })
    writing.objectStore("profiles").put({ id: "p1", baseUrl: "https://host.example/v1" })
    writing.oncomplete = resolve
    writing.onerror = () => reject(writing.error)
  })
  database.close()

  await context.prefetch({ kind: "run_done", chat: "c1" })
})
