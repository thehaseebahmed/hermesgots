/**
 * A shared mission sealed for a stranger's browser: the envelope's JSON deflated and encrypted with
 * AES-256-GCM under a key that only ever travels in the link's fragment, which a browser never sends.
 * The host stores the sealed bytes and nothing it could open them with.
 *
 * The bytes are `[version][12-byte IV][ciphertext]`. The version is the sealing's, apart from the
 * envelope's own `v`, so the cipher can change without the format changing and the other way round.
 * This is the sealing half of today's app's `app/src/lib/share-crypto.ts`, whose share page opens
 * these links: the format is frozen, and `scripts/test-share-crypto.mjs` opens a seal made here with
 * that file's `openShare`.
 */
import { toBase64Url } from "./base64url.ts"

export { toBase64Url }

export const SEAL_VERSION = 1
const IV_BYTES = 12
const KEY_BYTES = 32
/** The most a share may hold before sealing; the share page opens no more. */
export const MAX_PLAIN_BYTES = 2 * 1024 * 1024
/** What the host will store, and so the most a link can point at. */
export const MAX_SEALED_BYTES = 512 * 1024
/** The lifetimes a link can be given, in days: the one list the sheet offers and the store takes. */
export const SHARE_DAYS = [1, 7, 14, 30] as const
export type ShareDays = (typeof SHARE_DAYS)[number]
const AAD = new TextEncoder().encode("gots-share:v1")

const deflate = async (bytes: Uint8Array) =>
  new Uint8Array(
    await new Response(
      new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw")),
    ).arrayBuffer(),
  )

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
