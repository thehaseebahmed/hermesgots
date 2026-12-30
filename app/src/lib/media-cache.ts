/**
 * The pictures this device keeps a copy of, so a returning chat or Previewer draws them without the
 * host. A URL the host signs runs out in minutes, so what was painted once is drawn from here next,
 * with no mint and no network (ADR 0075).
 *
 * Bounded both ways, oldest first: a phone that has scrolled a year of chats does not keep every
 * byte of them. This module owns each row's object URL for exactly as long as the row exists — a
 * URL let go of while a cell still draws from it is a picture that turns blank — so the release
 * hangs off the table's own delete, wherever the delete comes from.
 */
import { db, type MediaCacheRow } from "@/lib/db"
import { MEDIA_TOUCH_MS, READ_TIMEOUT_MS } from "@/lib/freshness"
import { mediaKey } from "@/lib/media-key"
import { mediaKind } from "@/lib/media-kind"

/** How much this device keeps: whole images are worth more than a bigger list of them. */
const CACHE_BYTES = 48 * 1024 * 1024
/** And how many rows, for the small pictures a byte cap alone would keep hundreds of. */
const CACHE_ROWS = 400
/** An image past this is drawn from its URL and not kept: one wall-sized photo is not a cache. */
const KEPT_IMAGE_BYTES = 8 * 1024 * 1024

/** One object URL per row, made when the row is first drawn and let go of when the row goes. */
const urls = new Map<string, string>()
/** What the table holds, counted as rows land: `undefined` until it has been measured. */
let held: { bytes: number; rows: number } | undefined
/** The trim under way, so a burst of paints costs one pass rather than one each. */
let trimming: Promise<void> | undefined

// The row and the URL it is drawn by die together, whichever code does the deleting.
db.mediaCache.hook("deleting", (key) => {
  release(String(key))
  held = undefined
})

/** Where a row is drawn from: its object URL, made on first use. */
function urlOf(row: MediaCacheRow) {
  const known = urls.get(row.key)
  if (known) return known
  const url = URL.createObjectURL(row.blob)
  urls.set(row.key, url)
  return url
}

/** Lets go of a row's object URL, which is what releases the bytes behind it. */
function release(key: string) {
  const url = urls.get(key)
  if (!url) return
  urls.delete(key)
  URL.revokeObjectURL(url)
}

/** The copy this device holds for a picture, if it holds one. A draw moves the row to the newest
 * end, so what is let go of next is what nothing has drawn longest; an hour of staleness is close
 * enough, and a write per draw would put every blob back for a clock. */
export async function cachedMedia(server: string, path: string) {
  const row = await db.mediaCache.get(mediaKey(server, path))
  if (!row) return undefined
  if (Date.now() - row.at > MEDIA_TOUCH_MS) void db.mediaCache.update(row.key, { at: Date.now() })
  return { url: urlOf(row), type: row.type, size: row.size }
}

/**
 * Keeps the bytes behind a URL the host signed, once a picture has painted it: a read the browser
 * has just drawn from the same URL, so the copy reads the HTTP cache rather than the network. A
 * read that comes to nothing leaves the cache as it was, because drawing from the URL still works.
 */
export async function rememberMedia(
  server: string,
  path: string,
  read: { url: string; type: string; size?: number },
) {
  if (mediaKind(read.type, path) !== "image") return
  if ((read.size ?? 0) > KEPT_IMAGE_BYTES) return
  const key = mediaKey(server, path)
  if (await db.mediaCache.get(key)) return
  let response: Response
  try {
    response = await fetch(read.url, {
      cache: "force-cache",
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    })
  } catch {
    return
  }
  if (!response.ok) return
  const blob = await response.blob()
  // The bytes' own type is what draws them; a route that answers without one keeps the asked-for.
  const bytes = blob.type ? blob : new Blob([blob], { type: read.type })
  if (bytes.size > KEPT_IMAGE_BYTES) return
  await kept({ key, blob: bytes, type: bytes.type || read.type, size: bytes.size, at: Date.now() })
}

/** Keeps an authenticated image the caller already read; no second network request. */
export async function rememberMediaBlob(server: string, path: string, blob: Blob) {
  if (blob.size > KEPT_IMAGE_BYTES || !blob.type.startsWith("image/")) return
  await kept({
    key: mediaKey(server, path),
    blob,
    type: blob.type,
    size: blob.size,
    at: Date.now(),
  })
}

/** Lets go of one picture — a copy that wouldn't draw is not worth drawing from again. */
export async function forgetCached(server: string, path: string) {
  await db.mediaCache.delete(mediaKey(server, path))
}

/** Puts one row, counts it, then trims if it must. */
async function kept(row: MediaCacheRow) {
  const previous = await db.mediaCache.get(row.key)
  // A replaced row's URL holds the bytes it was made from, not the ones replacing them.
  if (previous) release(row.key)
  await db.mediaCache.put(row)
  if (held)
    held = {
      bytes: held.bytes - (previous?.size ?? 0) + row.size,
      rows: held.rows - (previous ? 1 : 0) + 1,
    }
  // The trim is not the painter's to wait on: it settles behind this draw, and joins any pass
  // already under way rather than starting a second one over the same table.
  void trimIfOver()
}

/** What the table holds, measured the first time this module is asked. */
async function heldNow() {
  if (held) return held
  const rows = await db.mediaCache.toArray()
  held = { bytes: rows.reduce((sum, row) => sum + row.size, 0), rows: rows.length }
  return held
}

/** Trims when the running count says a bound is passed, and answers the pass it joined or began. */
function trimIfOver() {
  if (trimming) return trimming
  trimming = (async () => {
    const size = await heldNow()
    if (size.bytes <= CACHE_BYTES && size.rows <= CACHE_ROWS) return
    const rows = await db.mediaCache.orderBy("at").toArray()
    let bytes = rows.reduce((sum, row) => sum + row.size, 0)
    let count = rows.length
    const dropped: string[] = []
    for (const row of rows) {
      if (bytes <= CACHE_BYTES && count <= CACHE_ROWS) break
      dropped.push(row.key)
      bytes -= row.size
      count -= 1
    }
    if (dropped.length) await db.mediaCache.bulkDelete(dropped)
    held = { bytes, rows: count }
  })().finally(() => {
    trimming = undefined
  })
  return trimming
}
