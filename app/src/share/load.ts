/**
 * What the share page does before it draws anything: read the share's id from the path and its key
 * from the fragment, fetch the sealed bytes through the share site's own `/api/share` (a proxy to the
 * app site's function, so the page connects to nothing but itself), open them and read the mission.
 * Every failure is one sentence the page shows.
 */
import { MAX_SEALED_BYTES, openShare, ShareOpenError } from "@/lib/share-crypto"
import { readShare, ShareNewerError, ShareReadError, type SharedMission } from "@/lib/share-format"

export type Loaded =
  | { kind: "ready"; shared: SharedMission; expiresAt?: number }
  | { kind: "failed"; reason: string; retry?: boolean }

/** How long the page waits for the sealed bytes before it says so. */
export const FETCH_MS = 20_000

/** `/r/<id>`, or `/r/<type>/<id>`: the type is only there for a link's preview, and is ignored. */
const ID = /^\/r\/(?:[^/]+\/)?([A-Za-z0-9_-]{22})\/?$/

export function linkParts(path: string, hash: string) {
  const id = ID.exec(path)?.[1]
  const key = hash.replace(/^#/, "")
  return id && key ? { id, key } : undefined
}

export async function loadShare(
  path: string,
  hash: string,
  fetcher: typeof fetch = fetch,
): Promise<Loaded> {
  const parts = linkParts(path, hash)
  if (!parts) return { kind: "failed", reason: "This link is incomplete. Ask for it again." }
  let response: Response
  try {
    response = await fetcher(`/api/share?id=${parts.id}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_MS),
    })
  } catch {
    return {
      kind: "failed",
      reason: "The share couldn't be fetched. Check your connection.",
      retry: true,
    }
  }
  if (response.status === 404)
    return { kind: "failed", reason: "This share has expired or was deleted." }
  if (!response.ok)
    return { kind: "failed", reason: "The share couldn't be fetched. Try again.", retry: true }
  let bytes: Uint8Array
  try {
    bytes = await boundedBytes(response)
  } catch (error) {
    if (error instanceof TooLarge) return { kind: "failed", reason: "This share is damaged." }
    return { kind: "failed", reason: "The share couldn't be fetched. Try again.", retry: true }
  }
  try {
    const shared = readShare(await openShare(bytes, parts.key))
    const expiresAt = Number(response.headers.get("x-gots-expires")) || undefined
    return { kind: "ready", shared, expiresAt }
  } catch (error) {
    if (error instanceof ShareNewerError)
      return { kind: "failed", reason: error.message, retry: true }
    if (error instanceof ShareOpenError || error instanceof ShareReadError)
      return { kind: "failed", reason: error.message }
    return { kind: "failed", reason: "This share is damaged." }
  }
}

class TooLarge extends Error {}

/** The body, read no further than the largest share the store takes. */
async function boundedBytes(response: Response) {
  if (Number(response.headers.get("content-length")) > MAX_SEALED_BYTES) throw new TooLarge()
  if (!response.body) return new Uint8Array(await response.arrayBuffer())
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_SEALED_BYTES) {
      void reader.cancel()
      throw new TooLarge()
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return bytes
}
