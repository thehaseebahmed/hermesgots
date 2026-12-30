/** A canvas's data copy against a fake host: paging is a keyset, and a write never loses to the sweep. */
import assert from "node:assert/strict"
import test from "node:test"

import type { CanvasDoc } from "@/lib/canvas-bridge"
import { onlineCopy } from "@/lib/canvas-copy"

const HOST = { baseUrl: "https://copy.invalid/v1", apiKey: "own" }
const doc = (id: string, at = 1) => ({ collection: "n", id, doc: { id }, at })

function fake(rows: { id: string }[], hold?: Promise<void>) {
  const calls: string[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const path = url.pathname.slice(url.pathname.indexOf("/canvases"))
    calls.push(`${init?.method ?? "GET"} ${path}`)
    if (path === "/canvases/c1/data")
      return new Response(
        JSON.stringify({ collections: [{ collection: "n", count: rows.length }] }),
      )
    if (path === "/canvases/c1/data/n") {
      await hold
      return new Response(JSON.stringify({ documents: rows, next: null, count: rows.length }))
    }
    if (path === "/canvases/c1/call") {
      const body = JSON.parse(String(init?.body))
      return new Response(
        JSON.stringify({ result: { ...doc(body.args.id, 9), doc: body.args.doc } }),
      )
    }
    return new Response("{}", { status: 404 })
  }) as typeof fetch
  return { calls, restore: () => (globalThis.fetch = realFetch) }
}

test("a page after an id that's gone starts after where it would be, not at the top", async () => {
  const host = fake([doc("a"), doc("c")])
  try {
    const copy = onlineCopy(HOST, "c1")
    const page = await copy.page("n", "b", 10)
    assert.deepEqual(
      page.rows.map((r) => r.id),
      ["c"],
    )
    copy.close()
  } finally {
    host.restore()
  }
})

test("a write made while the sweep reads lands after it, once, with the count it moved", async () => {
  let release = () => {}
  const hold = new Promise<void>((r) => (release = r))
  const host = fake([], hold)
  try {
    const copy = onlineCopy(HOST, "c1")
    const wrote = copy.write({ method: "put", collection: "n", id: "x", doc: { id: "x" } })
    await new Promise((r) => setTimeout(r, 10))
    release()
    await wrote
    assert.deepEqual(
      (await copy.docs("n")).map((r) => r.id),
      ["x"],
    )
    assert.equal(await copy.count("n"), 1)
    copy.close()
  } finally {
    host.restore()
  }
})

const PHOTO = 170_000
const inIdOrder = (docs: CanvasDoc[]) => docs.sort((a, b) => (a.id < b.id ? -1 : 1))

/** A host holding light notes and heavy photos, answering as the plugin's data routes do. */
function album(
  photos: number,
  {
    weighs = true,
    bytes = PHOTO,
    hold,
  }: { weighs?: boolean; bytes?: number; hold?: Promise<void> } = {},
) {
  const held = new Map<string, CanvasDoc[]>([
    ["notes", [{ collection: "notes", id: "n1", doc: {}, at: 1 }]],
    [
      "photos",
      inIdOrder(
        Array.from({ length: photos }, (_, i) => ({
          collection: "photos",
          id: `p${String(i).padStart(3, "0")}`,
          doc: { n: i },
          at: 1,
        })),
      ),
    ],
  ])
  const calls: string[] = []
  /** Holds a catalogue the host has already read, as a slow network does. */
  const late: { catalogue?: Promise<void> } = {}
  const realFetch = globalThis.fetch
  const answer = (body: unknown) => new Response(JSON.stringify(body))
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const route = url.pathname.slice(url.pathname.indexOf("/c1/") + 4)
    calls.push(route + url.search)
    if (route === "data") {
      const catalogue = answer({
        collections: [...held].map(([collection, docs]) => ({
          collection,
          count: docs.length,
          ...(weighs ? { bytes: docs.length * (collection === "photos" ? bytes : 100) } : {}),
        })),
      })
      await late.catalogue
      return catalogue
    }
    if (route === "call") {
      const { shape, args } = JSON.parse(String(init?.body))
      const rest = held.get(args.collection)!.filter((d) => d.id !== args.id)
      const row = { collection: args.collection, id: args.id, doc: args.doc, at: 9 }
      held.set(args.collection, inIdOrder(shape === "data.put" ? [...rest, row] : rest))
      return answer({ result: shape === "data.put" ? row : { removed: true } })
    }
    const all = held.get(route.slice("data/".length))!
    const id = url.searchParams.get("id")
    if (id)
      return answer({ documents: all.filter((d) => d.id === id), next: null, count: all.length })
    const after = url.searchParams.get("after") ?? ""
    const past = all.filter((d) => d.id > after)
    const documents = past.slice(0, 20)
    if (after) await hold
    const next = past.length > 20 ? documents.at(-1)!.id : null
    return answer({ documents, next, count: all.length })
  }) as typeof fetch
  return { calls, late, restore: () => (globalThis.fetch = realFetch) }
}

test("a heavy collection is left on the host, and one document of it is one read", async (t) => {
  const host = album(100)
  t.after(host.restore)
  const copy = onlineCopy(HOST, "c1")
  assert.equal(await copy.whole(), true)
  assert.equal(await copy.count("photos"), 100)
  assert.deepEqual(host.calls, ["data", "data/notes?limit=500"])
  assert.deepEqual((await copy.get("photos", "p042"))?.doc, { n: 42 })
  assert.equal(await copy.get("photos", "gone"), undefined)
  assert.equal((await copy.get("notes", "n1"))?.id, "n1")
  assert.deepEqual(host.calls.slice(2), ["data/photos?id=p042", "data/photos?id=gone"])
  copy.close()
})

test("a light collection, and any off a host that doesn't weigh them, is still swept", async (t) => {
  for (const [photos, weighs] of [
    [20, true],
    [100, false],
  ] as const) {
    const host = album(photos, { weighs })
    t.after(host.restore)
    const copy = onlineCopy(HOST, "c1")
    await copy.whole()
    const swept = host.calls.length
    assert.deepEqual((await copy.get("photos", "p019"))?.doc, { n: 19 })
    assert.equal((await copy.docs("photos")).length, photos)
    assert.equal(host.calls.length, swept)
    copy.close()
    host.restore()
  }
})

test("a write to a heavy collection is read back, counted, and hides none of the others", async (t) => {
  const host = album(100)
  t.after(host.restore)
  const copy = onlineCopy(HOST, "c1")
  await copy.write({ method: "put", collection: "photos", id: "p999", doc: { n: 999 } })
  assert.equal(await copy.count("photos"), 101)
  assert.deepEqual((await copy.get("photos", "p999"))?.doc, { n: 999 })
  assert.equal((await copy.page("photos", null, 500)).rows[0].id, "p000")
  // Written over, it is the same document, not one more.
  await copy.write({ method: "put", collection: "photos", id: "p999", doc: { n: 1 } })
  assert.equal(await copy.count("photos"), 101)
  await copy.write({ method: "remove", collection: "photos", id: "p999" })
  assert.equal(await copy.count("photos"), 100)
  copy.close()
})

test("a heavy collection listed whole is read once, with a write made meanwhile in it", async (t) => {
  let release = () => {}
  const host = album(100, { hold: new Promise<void>((r) => (release = r)) })
  t.after(host.restore)
  const copy = onlineCopy(HOST, "c1")
  const lists = Promise.all([copy.docs("photos"), copy.docs("photos")])
  await new Promise((r) => setTimeout(r, 10))
  // Behind the page already read, so only the write's own answer can put it in the copy.
  const wrote = copy.write({ method: "put", collection: "photos", id: "p000", doc: { n: -1 } })
  await new Promise((r) => setTimeout(r, 10))
  release()
  assert.equal((await lists)[0].length, 100)
  await wrote
  const read = host.calls.length
  assert.deepEqual((await copy.get("photos", "p000"))?.doc, { n: -1 })
  assert.equal((await copy.docs("photos")).length, 100)
  assert.equal(await copy.count("photos"), 100)
  assert.equal(host.calls.length, read)
  assert.equal(host.calls.filter((c) => c.startsWith("data/photos")).length, 5)
  copy.close()
})

test("reads after a write to a remote collection all wait for the host's new count", async (t) => {
  const host = album(100)
  t.after(host.restore)
  const copy = onlineCopy(HOST, "c1")
  const put = (id: string) => copy.write({ method: "put", collection: "photos", id, doc: { n: 1 } })
  await put("p998")
  const before = host.calls.length
  assert.deepEqual(await Promise.all([copy.count("photos"), copy.count("photos")]), [101, 101])
  assert.equal(host.calls.length - before, 1)
  // A write landing while the host counts makes that count an old one.
  await put("p998")
  let release = () => {}
  host.late.catalogue = new Promise((r) => (release = r))
  const counting = copy.count("photos")
  await put("p999")
  release()
  assert.deepEqual(await Promise.all([counting, copy.count("photos")]), [102, 102])
  copy.close()
})

test("a collection of too many documents still pages from the host after a write", async (t) => {
  const host = album(5_001, { bytes: 100 })
  t.after(host.restore)
  const copy = onlineCopy(HOST, "c1")
  await copy.write({ method: "put", collection: "photos", id: "p000", doc: { n: -1 } })
  const page = await copy.page("photos", null, 200)
  assert.ok(page.rows.length > 1)
  assert.deepEqual(page.rows[0].doc, { n: -1 })
  assert.equal(page.next, page.rows.at(-1)?.id)
  assert.equal(await copy.count("photos"), 5_001)
  copy.close()
})
