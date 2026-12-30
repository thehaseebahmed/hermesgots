/**
 * The share store: sealed missions a signed-in user uploads for a link, kept until they expire.
 *
 * The bytes are sealed in the app with a key that only the link's fragment carries
 * (`src/lib/share-crypto.ts`), so nothing here can read a share. Nothing here names who shared it
 * either: a share is its bytes, when it expires and the hash of the token that deletes it, and the
 * daily limit is counted under a hash of the day and the account, so two days' counts can't be told
 * to be one person's. A share lives at most 30 days, and the daily sweep takes what has expired.
 */
import {
  LEAST_SEALED_BYTES,
  MAX_SEALED_BYTES,
  SEAL_VERSION,
  SHARE_DAYS,
} from "../../src/lib/share-crypto.ts"
import { sha256, type RegistryStore } from "./registry.ts"

/** The share store is a Blobs store of the registry's shape, listed a folder at a time. */
export interface ShareStore extends RegistryStore {
  list(options: { prefix: string; directories?: boolean }): Promise<{
    blobs: { key: string }[]
    directories?: string[]
  }>
}

/**
 * The stores a share can be in, by whether the deploy it was made on is published. Named literally,
 * because they are what a live store is called: a rename here moves where new shares land, and
 * `scripts/inventory.mjs` lists both by name.
 */
const PRODUCTION_STORE = "gots-shares"
const CANDIDATE_STORE = "gots-shares-candidate"

/**
 * The store a deploy keeps its shares in. Production's published deploy keeps the real ones; the
 * candidate, an unpublished branch deploy, keeps its own, so a staging link never lands among them
 * and production never serves one.
 */
export const shareStoreName = (published: boolean) =>
  published ? PRODUCTION_STORE : CANDIDATE_STORE

/** Every store a share can be in, which the sweep, run on production alone, keeps clean. */
export const SHARE_STORES = [PRODUCTION_STORE, CANDIDATE_STORE]

/** The lifetimes a sharer can pick, in days. */
export { SHARE_DAYS }
/** The sealing's own cap, so the app and the store can't disagree about what fits. */
export const MAX_SHARE_BYTES = MAX_SEALED_BYTES
export const DAILY_SHARES = 10
const DAY_MS = 86_400_000
const TOO_MANY = `You can share ${DAILY_SHARES} missions a day. Try again tomorrow.`
/** Deletes the sweep runs at once: a 30-day backlog at the cap is thousands of rows. */
const SWEEP_BATCH = 20
const ID = /^[A-Za-z0-9_-]{22}$/
const TOKEN = /^[A-Za-z0-9_-]{43}$/
/** A sealed share at the cap, in base64url, with room for the JSON around it. */
const MAX_BODY_CHARS = Math.ceil((MAX_SHARE_BYTES * 4) / 3) + 64

interface ShareRecord {
  data: string
  expiresAt: number
  deleteHash: string
}

export interface ShareEnv {
  store: ShareStore
  /** The signed-in account a write is made by, or null for a read. */
  caller: string | null
  now: number
  /** Whether the deploy this runs on is published: the fact the store is picked by, and the site. */
  published: boolean
}

const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url")
const random = (bytes: number) => b64url(crypto.getRandomValues(new Uint8Array(bytes)))
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10)
const bodyOf = (text: string): Record<string, unknown> => {
  try {
    const body = JSON.parse(text)
    return typeof body === "object" && body !== null ? body : {}
  } catch {
    return {}
  }
}
const fail = (status: number, error: string, headers?: Record<string, string>) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store", ...headers } })

async function read<T>(store: ShareStore, key: string) {
  const entry = await store.getWithMetadata(key, { type: "json" })
  return entry ? { data: entry.data as T, etag: entry.etag } : null
}

const limitKey = async (userId: string, now: number) => {
  const day = dayOf(now)
  return `limits/${day}/${await sha256(`${day}:${userId}`)}`
}

const spent = async (store: ShareStore, key: string) =>
  ((await read<{ count: number }>(store, key))?.data.count ?? 0) >= DAILY_SHARES

/**
 * Counts one upload against today's limit: `spent` once the day's ten are gone, and `busy` where
 * other uploads of the same account kept winning the write. Each round lets one writer through, so
 * the bound is the limit itself twice over; a burst past it is answered rather than thrown.
 */
async function spend(store: ShareStore, key: string): Promise<"ok" | "spent" | "busy"> {
  for (let attempt = 0; attempt < DAILY_SHARES * 2; attempt++) {
    const current = await read<{ count: number }>(store, key)
    const count = current?.data.count ?? 0
    if (count >= DAILY_SHARES) return "spent"
    const result = await store.setJSON(
      key,
      { count: count + 1 },
      current?.etag ? { onlyIfMatch: current.etag } : { onlyIfNew: true },
    )
    if (result.modified) return "ok"
  }
  return "busy"
}

/** The body as text, read no further than `max` bytes, or null past it: a length isn't promised. */
async function boundedText(req: Request, max: number) {
  if (!req.body) return ""
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      void reader.cancel()
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString("utf8")
}

async function upload(req: Request, env: ShareEnv) {
  if (!env.caller) return fail(401, "Sign in first")
  const limit = await limitKey(env.caller, env.now)
  // A spent account learns so before it sends half a megabyte; `spend` still decides, below.
  if (await spent(env.store, limit)) return fail(429, TOO_MANY)
  const days = Number(new URL(req.url).searchParams.get("days"))
  if (!SHARE_DAYS.includes(days as (typeof SHARE_DAYS)[number]))
    return fail(400, "A share lasts 1, 7, 14 or 30 days.")
  // The app's signed-in call carries JSON on the web and in the Android app alike, so the bytes
  // ride as base64url: a third more than the bytes, which the declared length is held to first.
  const declared = Number(req.headers.get("content-length"))
  if (declared > MAX_BODY_CHARS) return fail(413, "This mission is too large to share.")
  const text = await boundedText(req, MAX_BODY_CHARS)
  if (text === null) return fail(413, "This mission is too large to share.")
  const data = bodyOf(text).data
  if (typeof data !== "string" || !/^[A-Za-z0-9_-]*$/.test(data))
    return fail(400, "That isn't a sealed share.")
  const bytes = new Uint8Array(Buffer.from(data, "base64url"))
  if (bytes.byteLength > MAX_SHARE_BYTES) return fail(413, "This mission is too large to share.")
  if (bytes.byteLength < LEAST_SEALED_BYTES || bytes[0] !== SEAL_VERSION)
    return fail(400, "That isn't a sealed share.")
  const spending = await spend(env.store, limit)
  if (spending === "spent") return fail(429, TOO_MANY)
  if (spending === "busy")
    return fail(503, "Too many shares at once. Try again in a moment.", { "Retry-After": "2" })
  const id = random(16)
  const deleteToken = random(32)
  const expiresAt = env.now + days * DAY_MS
  const record: ShareRecord = {
    data: b64url(bytes),
    expiresAt,
    deleteHash: await sha256(deleteToken),
  }
  // The sweep reads expiries by day, so it never opens a share to learn when it ends. The marker
  // goes first: a share written without one would never be swept.
  await env.store.setJSON(`expiry/${dayOf(expiresAt)}/${id}`, {})
  await env.store.setJSON(`shares/${id}`, record)
  return Response.json({ id, deleteToken, expiresAt }, { status: 201 })
}

async function fetchShare(id: string, env: ShareEnv) {
  const entry = await read<ShareRecord>(env.store, `shares/${id}`)
  if (!entry || entry.data.expiresAt <= env.now)
    return fail(404, "This share has expired or was deleted.")
  return new Response(Buffer.from(entry.data.data, "base64url"), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Gots-Expires": String(entry.data.expiresAt),
    },
  })
}

async function remove(req: Request, id: string, env: ShareEnv) {
  if (!env.caller) return fail(401, "Sign in first")
  const token = bodyOf(await req.text()).deleteToken
  if (typeof token !== "string") return fail(403, "That isn't this share's delete token.")
  if (!TOKEN.test(token)) return fail(403, "That isn't this share's delete token.")
  const entry = await read<ShareRecord>(env.store, `shares/${id}`)
  if (!entry) return new Response(null, { status: 204 })
  if (entry.data.deleteHash !== (await sha256(token)))
    return fail(403, "That isn't this share's delete token.")
  await env.store.delete(`shares/${id}`)
  await env.store.delete(`expiry/${dayOf(entry.data.expiresAt)}/${id}`)
  return new Response(null, { status: 204 })
}

/**
 * `POST ?days=` uploads `{ data }`, `GET ?id=` reads, and `POST ?route=delete&id=` deletes with
 * `{ deleteToken }`: both writes are the app's signed-in JSON call, which can't send a raw body or a
 * header of its own from the Android app. `GET ?route=site` answers `{ published }`, which the app
 * needs before it makes a link: a candidate's shares are in a store of their own, so its link must
 * name the staging page that reads them, and only this function asks Netlify which deploy it is.
 */
export async function handleShare(req: Request, env: ShareEnv): Promise<Response> {
  const query = new URL(req.url).searchParams
  if (req.method === "GET" && query.get("route") === "site")
    return Response.json({ published: env.published }, { headers: { "Cache-Control": "no-store" } })
  if (req.method === "POST" && query.get("route") !== "delete") return upload(req, env)
  const id = query.get("id") ?? ""
  if (!ID.test(id)) return fail(404, "This share has expired or was deleted.")
  if (req.method === "GET") return fetchShare(id, env)
  if (req.method === "POST") return remove(req, id, env)
  return fail(405, "Method not allowed")
}

async function inBatches<T>(items: T[], each: (item: T) => Promise<void>) {
  for (let at = 0; at < items.length; at += SWEEP_BATCH)
    await Promise.all(items.slice(at, at + SWEEP_BATCH).map(each))
}

export async function sweepShares(store: ShareStore, now: number) {
  const today = dayOf(now)
  const yesterday = dayOf(now - DAY_MS)
  // One day's markers at a time, so the sweep never holds the live ones. A share expiring today may
  // still have hours left; the next sweep takes it.
  const days = ((await store.list({ prefix: "expiry/", directories: true })).directories ?? [])
    .map((prefix) => prefix.split("/")[1])
    .filter((day) => day && day < today)
  let shares = 0
  for (const day of days) {
    const expired = (await store.list({ prefix: `expiry/${day}/` })).blobs
      .map(({ key }) => ({ key, id: key.split("/")[2] }))
      .filter(({ id }) => id)
    // The share before its marker, so a sweep cut short leaves a marker the next one finds again.
    await inBatches(expired, async ({ key, id }) => {
      await store.delete(`shares/${id}`)
      await store.delete(key)
    })
    shares += expired.length
  }
  const stale = (await store.list({ prefix: "limits/" })).blobs.filter(({ key }) => {
    const day = key.split("/")[1]
    return day && day < yesterday
  })
  await inBatches(stale, ({ key }) => store.delete(key))
  return { shares, limits: stale.length }
}
