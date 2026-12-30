/**
 * The signed URLs this page holds, one per bot and path, each with the moment it runs out. A URL the
 * host signed is drawn from only while its signature is worth it, and another is minted when it is
 * not: a page outlives the ten minutes a URL lives for, and a screen that comes back asks the store
 * rather than the host (ADR 0075).
 */
import type { HostConnection } from "@/lib/plugin-info"
import { mediaKey } from "@/lib/media-key"
import { signMedia, type SignedFile } from "@/lib/preview-host"

/** A signed URL is given up a minute before it runs out, so a load that starts now can finish. */
const SKEW_MS = 60_000

const keyOf = (host: HostConnection, path: string) => mediaKey(host.baseUrl, path)

/** Whether a URL the host signed is spent, or near enough that a load would outlive it. */
function spent(expires: number | undefined, now = Date.now()) {
  return expires !== undefined && now >= expires * 1000 - SKEW_MS
}

const held = new Map<string, SignedFile>()
/** Asks under way, so a chat tile and a Previewer that want the same file ask the host once. */
const asking = new Map<string, Promise<SignedFile>>()

/** The URL this page holds for one path, while its signature is worth drawing from. */
function known(key: string) {
  const signed = held.get(key)
  if (!signed) return undefined
  if (!spent(signed.expires)) return signed
  held.delete(key)
  return undefined
}

/**
 * A URL the host signs for one of its files: the one this page already holds while it is worth
 * drawing from, or a fresh mint. One ask per bot and path is under way at a time. A host that names
 * no expiry (an older plugin) keeps the URL as the app always held one.
 */
export function loadMedia(host: HostConnection, path: string): Promise<SignedFile> {
  const key = keyOf(host, path)
  const kept = known(key)
  if (kept) return Promise.resolve(kept)
  const pending = asking.get(key)
  if (pending) return pending
  const ask = signMedia(host, path)
    .then((signed) => {
      held.set(key, signed)
      return signed
    })
    .finally(() => {
      asking.delete(key)
    })
  asking.set(key, ask)
  return ask
}

/** Lets go of what this page holds for one path, so a retry asks the host again. */
export function forgetMedia(host: HostConnection, path: string) {
  held.delete(keyOf(host, path))
}
