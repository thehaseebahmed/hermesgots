/**
 * The newest page of a chat's transcript, read when the run's push landed rather than when the
 * reader taps it.
 *
 * A phone that gets a run's notice holds nothing of what that run said: the screen opens on the rows
 * this device kept, asks the host for the rest, and fills in a beat later. So the browser's worker
 * reads that page while the phone is still in a tray (`public/push-sw.js`), and keeps it under the
 * session it read — the same page `readPage` would have fetched, in the same shape, with the limit it
 * was fetched at. A screen that opens within `KEEP_MS` of the notice finds it here and asks the host
 * for nothing it already holds.
 *
 * It is a cache of one raw page, never a row of the app's own: no Dexie schema knows of it, and a
 * page nobody opened falls out after `KEEP_MS`. Only a page at least as wide as the read asks for is
 * taken, since a short page is what ends a walk through the transcript and one fetched narrower would
 * cut a chat short.
 *
 * Storage that is absent — a native build, `node --test`, a private window — answers nothing, and
 * the screen reads the host as it always did.
 */
import type { Row } from "@/chat-next/fold"

/** Where the worker keeps a page, and the same name it is read under here. */
const CACHE = "gots-prefetch"
/** How long a kept page is good for: a tap that comes later reads the host as it always did. */
export const KEEP_MS = 10 * 60 * 1000

/** The key one session's page is kept under, as the worker spells it. */
export const prefetchKey = (session: string) => `/gots-prefetch/${encodeURIComponent(session)}`

/** Whether this environment keeps pages at all: a browser does, a native build and `node --test`
 * do not, and a read with no store is the read it always was, with no await in its path. */
export const prefetches = () => typeof caches !== "undefined"

/** What the worker keeps: the page, its own limit, and when it was read. */
interface KeptPage {
  at: number
  limit: number
  rows: Row[]
}

const isRow = (row: unknown): row is Row =>
  Boolean(row) && typeof row === "object" && typeof (row as { id?: unknown }).id === "number"

/**
 * The page the worker kept for this session, when it is fresh enough and wide enough for the read
 * about to be made; the rows only, since that is what the read would have answered. Nothing is
 * deleted by a read: the probe and the tail are two reads of one page, and the page is the same.
 */
export async function takePrefetchedPage(
  session: string,
  limit: number,
  now = Date.now(),
): Promise<Row[] | undefined> {
  if (!prefetches()) return undefined
  try {
    const cache = await caches.open(CACHE)
    const key = prefetchKey(session)
    const kept = await cache.match(key)
    if (!kept) return undefined
    const page = (await kept.json()) as Partial<KeptPage> | null
    if (!page || !Array.isArray(page.rows)) return undefined
    if (typeof page.limit !== "number" || page.limit < limit) return undefined
    if (typeof page.at !== "number" || now - page.at > KEEP_MS) {
      await cache.delete(key)
      return undefined
    }
    const rows = page.rows.filter(isRow)
    return rows.length ? rows : undefined
  } catch {
    // A cache that refuses (a quota, a window with no storage) is the read it would have made.
    return undefined
  }
}
