/**
 * A shared mission sealed for a stranger's browser: the envelope's JSON deflated and encrypted with
 * AES-256-GCM under a key that only ever travels in the link's fragment, which a browser never sends.
 * The host stores the sealed bytes and nothing it could open them with.
 *
 * The bytes are `[version][12-byte IV][ciphertext]`. The version is the sealing's, apart from the
 * envelope's own `v`, so the cipher can change without the format changing and the other way round.
 * Import-free but for `base64url.ts`, so `scripts/test-share-crypto.mjs` runs it as a pure rule and
 * the share store reads its sizes from here rather than restating them.
 */
import { fromBase64Url as decode, toBase64Url } from "./base64url.ts"

export { toBase64Url }

export const SEAL_VERSION = 1
const IV_BYTES = 12
const KEY_BYTES = 32
/** The GCM tag, which every ciphertext carries after the text it seals. */
const TAG_BYTES = 16
/** What an opened share may inflate to: a delivered mission is tens of kilobytes. */
export const MAX_PLAIN_BYTES = 2 * 1024 * 1024
/** What the host will store, and so the most a link can point at. */
export const MAX_SEALED_BYTES = 512 * 1024
/** The least a sealed share can be: the version byte, the IV and the tag around an empty text. */
export const LEAST_SEALED_BYTES = 1 + IV_BYTES + TAG_BYTES
/** The lifetimes a link can be given, in days: the one list the sheet offers and the store takes. */
export const SHARE_DAYS = [1, 7, 14, 30] as const
export type ShareDays = (typeof SHARE_DAYS)[number]
const AAD = new TextEncoder().encode("gots-share:v1")

/** Why a share couldn't be opened, in words the page shows. */
export class ShareOpenError extends Error {}

/** A link's key as bytes, or the page's own words for a key that isn't base64url. */
export function fromBase64Url(text: string) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new ShareOpenError("This link's key is damaged.")
  try {
    return decode(text)
  } catch {
    throw new ShareOpenError("This link's key is damaged.")
  }
}

const deflate = async (bytes: Uint8Array) =>
  new Uint8Array(
    await new Response(
      new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw")),
    ).arrayBuffer(),
  )

/** Inflates no further than `cap`, so a small file can't fill the page's memory. */
async function inflate(bytes: Uint8Array, cap: number) {
  const reader = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"))
    .getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > cap) {
      await reader.cancel()
      throw new ShareOpenError("This share is larger than a share can be.")
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return out
}

const importKey = (raw: Uint8Array, use: KeyUsage) =>
  crypto.subtle.importKey("raw", raw as BufferSource, "AES-GCM", false, [use])

/** Seals an envelope: the bytes the host is given, and the key the link carries after the `#`. */
export async function sealShare(envelope: unknown) {
  const plain = new TextEncoder().encode(JSON.stringify(envelope))
  if (plain.byteLength > MAX_PLAIN_BYTES) throw new Error("This mission is too large to share.")
  const deflated = await deflate(plain)
  const raw = crypto.getRandomValues(new Uint8Array(KEY_BYTES))
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: AAD },
      await importKey(raw, "encrypt"),
      deflated as BufferSource,
    ),
  )
  const bytes = new Uint8Array(1 + IV_BYTES + sealed.byteLength)
  bytes[0] = SEAL_VERSION
  bytes.set(iv, 1)
  bytes.set(sealed, 1 + IV_BYTES)
  if (bytes.byteLength > MAX_SEALED_BYTES) throw new Error("This mission is too large to share.")
  return { bytes, key: toBase64Url(raw) }
}

/** Opens what the host stored with the key from the link, answering the envelope's parsed JSON. */
export async function openShare(bytes: Uint8Array, key: string): Promise<unknown> {
  const raw = fromBase64Url(key)
  if (raw.byteLength !== KEY_BYTES) throw new ShareOpenError("This link's key is damaged.")
  if (bytes.byteLength < LEAST_SEALED_BYTES || bytes.byteLength > MAX_SEALED_BYTES)
    throw new ShareOpenError("This share is damaged.")
  if (bytes[0] !== SEAL_VERSION)
    throw new ShareOpenError("This share was made by a newer Gots than this page.")
  let deflated: Uint8Array
  try {
    deflated = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.slice(1, 1 + IV_BYTES), additionalData: AAD },
        await importKey(raw, "decrypt"),
        bytes.slice(1 + IV_BYTES) as BufferSource,
      ),
    )
  } catch {
    throw new ShareOpenError("This link's key doesn't open this share.")
  }
  let plain: Uint8Array
  try {
    plain = await inflate(deflated, MAX_PLAIN_BYTES)
  } catch (error) {
    if (error instanceof ShareOpenError) throw error
    throw new ShareOpenError("This share is damaged.")
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain))
  } catch {
    throw new ShareOpenError("This share is damaged.")
  }
}
