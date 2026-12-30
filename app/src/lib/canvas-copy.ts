/**
 * A canvas's own data while its page is open, read from its host into memory: every collection
 * swept a page at a time once the page opens, then every read the page makes answered from that
 * copy. A collection too big or too heavy to sweep stays on the host and is read as the page asks
 * (ADR 0334). A write goes to the host, and its answer is folded in. Nothing is kept on the device, so a
 * canvas needs its host to open, as the spec says.
 */
import {
  applyWrite,
  byCodePoint,
  inOrder,
  LIST_MAX,
  PAGE_MAX,
  type CanvasCopy,
  type CanvasDoc,
  type CanvasWrite,
} from "@/lib/canvas-bridge"
import { callCanvas, dataDoc, dataPage } from "@/lib/canvas-host"
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"

export interface OnlineCopy extends CanvasCopy {
  /** Sends a page's write to the host and folds the answer into the copy. */
  write(call: CanvasWrite): Promise<unknown>
  /** Stops the sweep. */
  close(): void
}

/** Collections over this many documents are read a page at a time when asked, not swept. */
const SWEEP_MAX = LIST_MAX

/**
 * A collection past this weight whose documents average past `HEAVY_DOC` isn't swept: it holds
 * pictures or the like, and a page shows a few of them at a time.
 */
const HEAVY_BYTES = 4 * 1024 * 1024
const HEAVY_DOC = 32 * 1024

interface Collection {
  name: string
  count: number
  /** What it weighs; missing off a host from before it said, which is swept as it always was. */
  bytes?: number
}

const heavy = ({ count, bytes = 0 }: Collection) => bytes > HEAVY_BYTES && bytes > count * HEAVY_DOC

export function onlineCopy(host: HostConnection, id: string): OnlineCopy {
  const stop = new AbortController()
  let rows: CanvasDoc[] = []
  const counts = new Map<string, number>()
  /** The collections left on the host, read as the page asks. */
  const remote = new Set<string>()
  /** The remote ones being read whole, for a page that lists one. */
  const reading = new Map<string, Promise<void>>()
  /**
   * The remote ones written since they were counted, since only the host knows what a write replaced:
   * the count under way that every reader waits for, or null until one asks.
   */
  const recount = new Map<string, Promise<void> | null>()
  let weighs = false
  let whole = false
  const signal = () => AbortSignal.any([stop.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])

  const catalogue = async (): Promise<Collection[]> => {
    const body = (await pluginCall(host, `/canvases/${encodeURIComponent(id)}/data`, {
      signal: signal(),
    })) as { collections?: { collection?: unknown; count?: unknown; bytes?: unknown }[] }
    return (body.collections ?? []).flatMap((c) =>
      typeof c.collection === "string"
        ? [
            {
              name: c.collection,
              count: Number(c.count) || 0,
              ...(typeof c.bytes === "number" ? { bytes: c.bytes } : {}),
            },
          ]
        : [],
    )
  }

  const pages = async (name: string, take: (docs: CanvasDoc[], count: number) => void) => {
    let after: string | null = null
    do {
      const page = await dataPage(host, id, name, after, PAGE_MAX, signal())
      take(page.docs, page.count)
      after = page.next
    } while (after)
  }

  const swept = (async () => {
    try {
      let all = true
      for (const one of await catalogue()) {
        counts.set(one.name, one.count)
        weighs ||= one.bytes !== undefined
        if (one.count > SWEEP_MAX || heavy(one)) {
          remote.add(one.name)
          // A heavy collection's reads are the host's own, so what they don't find is gone.
          if (one.count > SWEEP_MAX) all = false
          continue
        }
        await pages(one.name, (docs, count) => {
          rows.push(...docs)
          counts.set(one.name, count)
        })
      }
      rows = inOrder(rows)
      whole = all
    } catch {
      // A sweep that broke off leaves a partial copy, which the page is told it is.
      whole = false
    }
  })()

  /** Reads a remote collection whole, once: from then on the copy holds it like a swept one. */
  const readWhole = (name: string) => {
    let read = reading.get(name)
    if (!read) {
      read = (async () => {
        const found: CanvasDoc[] = []
        await pages(name, (docs) => found.push(...docs))
        rows = inOrder([...rows, ...found])
        counts.set(name, found.length)
        recount.delete(name)
        remote.delete(name)
      })().finally(() => reading.delete(name))
      reading.set(name, read)
    }
    return read
  }

  /** Counts a written remote collection on the host, once for every reader waiting on it. */
  const countAgain = (name: string) => {
    const current = () => recount.get(name) === read
    const read: Promise<void> = catalogue().then(
      (now) => {
        if (!current()) return
        counts.set(name, now.find((c) => c.name === name)?.count ?? 0)
        recount.delete(name)
      },
      (error) => {
        if (current()) recount.set(name, null)
        throw error
      },
    )
    recount.set(name, read)
    return read
  }

  const of = (collection: string) => rows.filter((r) => r.collection === collection)
  return {
    async docs(collection) {
      await swept
      if (remote.has(collection)) await readWhole(collection)
      return of(collection)
    },
    async get(collection, docId) {
      await swept
      if (remote.has(collection) && weighs) return dataDoc(host, id, collection, docId, signal())
      return rows.find((r) => r.collection === collection && r.id === docId)
    },
    async page(collection, after, limit) {
      await swept
      if (remote.has(collection)) {
        const page = await dataPage(host, id, collection, after, limit, signal())
        return { rows: page.docs, next: page.next }
      }
      const held = of(collection)
      // A keyset, as the host's own page is: the rows after `after`, whether or not it's still there.
      const past = after === null ? 0 : held.findIndex((r) => byCodePoint(r.id, after) > 0)
      const start = past === -1 ? held.length : past
      const cut = held.slice(start, start + limit)
      const more = start + limit < held.length
      return { rows: cut, next: more ? (cut.at(-1)?.id ?? null) : null }
    },
    async count(collection) {
      await swept
      // Again where a write landed meanwhile, since the count under way may be from before it.
      while (recount.has(collection)) await (recount.get(collection) ?? countAgain(collection))
      return counts.get(collection) ?? of(collection).length
    },
    async whole() {
      await swept
      return whole
    },
    async write(call) {
      // The sweep's pages are older than any write, so a write waits for it rather than being
      // folded under rows and a count the host gave before it.
      await swept
      const args =
        call.method === "put"
          ? { collection: call.collection, id: call.id, doc: call.doc }
          : { collection: call.collection, id: call.id }
      const value = await callCanvas(host, id, `data.${call.method}`, args, {
        timeout: WRITE_TIMEOUT_MS,
      })
      // A collection being read whole takes the write once its pages, which may be older, are in.
      await reading.get(call.collection)?.catch(() => {})
      if (remote.has(call.collection)) {
        recount.set(call.collection, null)
        return value
      }
      const next = applyWrite(rows, call, value)
      if (next) {
        const had = rows.some((r) => r.collection === call.collection && r.id === call.id)
        const has = next.some((r) => r.collection === call.collection && r.id === call.id)
        if (had !== has)
          counts.set(call.collection, (counts.get(call.collection) ?? 0) + (has ? 1 : -1))
        rows = next
      }
      return value
    },
    close() {
      stop.abort()
    },
  }
}
