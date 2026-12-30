// A share is sealed with a key only its link carries: it opens with that key and no other, a byte
// changed anywhere is refused, a sealing from a newer page says so, and nothing inflates past the cap.
import assert from "node:assert/strict"
import test from "node:test"

import {
  MAX_PLAIN_BYTES,
  ShareOpenError,
  fromBase64Url,
  openShare,
  sealShare,
  toBase64Url,
} from "../src/lib/share-crypto.ts"

const envelope = { v: 1, type: "learn", sharedAt: 1, mission: { title: "Tides — “why” ✓" } }

test("a sealed share opens with its own key to the envelope it was", async () => {
  const { bytes, key } = await sealShare(envelope)
  assert.match(key, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(bytes[0], 1)
  assert.deepEqual(await openShare(bytes, key), envelope)
})

test("two sealings of one envelope share no key and no bytes", async () => {
  const a = await sealShare(envelope)
  const b = await sealShare(envelope)
  assert.notEqual(a.key, b.key)
  assert.notDeepEqual(a.bytes, b.bytes)
})

test("another key, a changed byte or a cut key is refused in words", async () => {
  const { bytes, key } = await sealShare(envelope)
  const other = (await sealShare(envelope)).key
  await assert.rejects(openShare(bytes, other), /doesn't open/)
  const changed = bytes.slice()
  changed[changed.length - 1] ^= 1
  await assert.rejects(openShare(changed, key), /doesn't open/)
  await assert.rejects(openShare(bytes, key.slice(0, 20)), /key is damaged/)
  await assert.rejects(openShare(bytes, "not a key!"), /key is damaged/)
  await assert.rejects(openShare(bytes.slice(0, 10), key), /damaged/)
})

test("a sealing this page doesn't know says a newer Gots made it", async () => {
  const { bytes, key } = await sealShare(envelope)
  const newer = bytes.slice()
  newer[0] = 2
  await assert.rejects(openShare(newer, key), (error) => {
    assert.ok(error instanceof ShareOpenError)
    assert.match(error.message, /newer Gots/)
    return true
  })
})

/** Seals bytes by hand, as a hostile sharer could, so the page's own limits are what's tested. */
async function sealRaw(plain) {
  const deflated = new Uint8Array(
    await new Response(new Blob([plain]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer(),
  )
  const raw = crypto.getRandomValues(new Uint8Array(32))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"])
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: new TextEncoder().encode("gots-share:v1") },
      key,
      deflated,
    ),
  )
  return { bytes: new Uint8Array([1, ...iv, ...sealed]), key: toBase64Url(raw) }
}

test("a small share that inflates past the cap is refused before it fills the page", async () => {
  const bomb = await sealRaw(new Uint8Array(MAX_PLAIN_BYTES + 1024))
  assert.ok(bomb.bytes.byteLength < 10_000)
  await assert.rejects(openShare(bomb.bytes, bomb.key), /larger than a share can be/)
})

test("sealed text that isn't JSON is a damaged share", async () => {
  const junk = await sealRaw(new TextEncoder().encode("{nope"))
  await assert.rejects(openShare(junk.bytes, junk.key), /damaged/)
})

test("base64url carries every byte", () => {
  const bytes = Uint8Array.from({ length: 256 }, (_, i) => i)
  assert.deepEqual(fromBase64Url(toBase64Url(bytes)), bytes)
})
