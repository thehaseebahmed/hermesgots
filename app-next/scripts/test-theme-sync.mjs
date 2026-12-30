/**
 * The theme choice's document: the local record becomes one entry on this device's clock,
 * `mergeDocs` picks the newer side, adopting a pulled entry moves both the stored choice and the
 * root element, and a write another device beat is read again.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { THEME_DOCUMENT, THEME_RECORD, readThemeRecord, setThemeChoice } from "../src/lib/theme.ts"
import { syncThemeDocument } from "../src/lib/theme-sync.ts"

const memory = new Map()
globalThis.localStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: (key) => memory.delete(key),
  clear: () => memory.clear(),
  key: (index) => [...memory.keys()][index] ?? null,
  get length() {
    return memory.size
  },
}
globalThis.document = { documentElement: { dataset: {} } }

/** A fake host document transport, recording every read and write by name. */
function fakeTransport(initial, beat) {
  let remote = initial
  const reads = []
  const writes = []
  const transport = {
    async getDoc(name) {
      reads.push(name)
      return remote
    },
    async putDoc(name, entries, etag) {
      writes.push({ name, entries, etag })
      if (beat && writes.length === 1) {
        remote = beat()
        return false
      }
      remote = { data: entries, etag: "e-next" }
      return true
    },
    async deleteDoc() {},
  }
  return { transport, reads, writes, remote: () => remote }
}

function setUp() {
  memory.clear()
  globalThis.document.documentElement.dataset = {}
}

test("the theme document is its own, apart from today's settings document", () => {
  setUp()
  assert.equal(THEME_DOCUMENT, "appearance")
  assert.equal(THEME_RECORD, "theme")
})

test("a newer host theme replaces this device's choice and an older one keeps it", async () => {
  setUp()
  const host = fakeTransport({
    data: { theme: { at: 2000, value: "catppuccin" } },
    etag: "e0",
  })
  await syncThemeDocument(host.transport)
  assert.deepEqual(host.reads, ["appearance"])
  assert.deepEqual(host.writes, [], "the host's newer record needs no write")
  assert.deepEqual(readThemeRecord(), { value: "catppuccin", at: 2000 })
  assert.equal(globalThis.document.documentElement.dataset.theme, "catppuccin")

  // This device now picks AMOLED at a later clock: its record wins and writes to the host.
  setThemeChoice("amoled", 3000)
  await syncThemeDocument(host.transport)
  assert.equal(host.writes.length, 1)
  assert.equal(host.writes[0].name, "appearance")
  assert.deepEqual(host.writes[0].entries, { theme: { at: 3000, value: "amoled" } })
  assert.equal(host.writes[0].etag, "e0")
  assert.deepEqual(readThemeRecord(), { value: "amoled", at: 3000 })
})

test("a write another device beat is read again before this device's choice lands", async () => {
  setUp()
  setThemeChoice("catppuccin", 3000)
  const host = fakeTransport(
    { data: { theme: { at: 1000, value: "amoled" } }, etag: "e1" },
    () => ({ data: { theme: { at: 5000, value: "amoled" } }, etag: "e2" }),
  )
  await syncThemeDocument(host.transport)
  assert.equal(host.reads.length, 2, "the beaten write is read again")
  assert.equal(host.writes.length, 1)
  assert.deepEqual(readThemeRecord(), { value: "amoled", at: 5000 })
  assert.equal(globalThis.document.documentElement.dataset.theme, "amoled")
})

test("a value this build does not know leaves the device's theme alone", async () => {
  setUp()
  setThemeChoice("catppuccin", 1000)
  const host = fakeTransport({ data: { theme: { at: 5000, value: "neon" } }, etag: "e3" })
  await syncThemeDocument(host.transport)
  assert.equal(host.writes.length, 0)
  assert.deepEqual(readThemeRecord(), { value: "catppuccin", at: 1000 })
  assert.equal(globalThis.document.documentElement.dataset.theme, "catppuccin")
})

test("Research reference preference syncs independently of theme and defaults off on new devices", async () => {
  setUp()
  const { showResearchReferences, setResearchReferences, RESEARCH_REFERENCES_RECORD } =
    await import("../src/lib/research-references.ts")
  assert.equal(showResearchReferences(), false)
  const host = fakeTransport({
    data: { theme: { at: 2000, value: "catppuccin" }, future: { at: 50, value: "keep me" } },
    etag: "e0",
  })
  setResearchReferences(true, 1000)
  await syncThemeDocument(host.transport)
  assert.deepEqual(host.remote().data[RESEARCH_REFERENCES_RECORD], { at: 1000, value: true })
  assert.equal(readThemeRecord().value, "catppuccin")
  setUp() // A different device, with no local choice.
  await syncThemeDocument(host.transport)
  assert.equal(showResearchReferences(), true)
  setResearchReferences(false, 3000)
  await syncThemeDocument(host.transport)
  assert.deepEqual(host.remote().data[RESEARCH_REFERENCES_RECORD], { at: 3000, value: false })
  assert.equal(host.remote().data.future.value, "keep me")
  setUp()
  await syncThemeDocument(host.transport)
  assert.equal(showResearchReferences(), false)
  assert.equal(readThemeRecord().value, "catppuccin")
})
