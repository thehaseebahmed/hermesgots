// A link made here opens on today's share page: a seal from this app opens with today's app's
// `openShare`, with its own key and no other, and the sizes and lifetimes match.
import assert from "node:assert/strict"
import test from "node:test"

import * as today from "../../app/src/lib/share-crypto.ts"
import {
  MAX_PLAIN_BYTES,
  MAX_SEALED_BYTES,
  SEAL_VERSION,
  SHARE_DAYS,
  sealShare,
} from "../src/lib/share-crypto.ts"

const envelope = { v: 1, type: "learn", sharedAt: 1, mission: { title: "Tides — “why” ✓" } }

test("a share sealed here opens on today's share page", async () => {
  const { bytes, key } = await sealShare(envelope)
  assert.match(key, /^[A-Za-z0-9_-]{43}$/)
  assert.deepEqual(await today.openShare(bytes, key), envelope)
})

test("it opens with its own key and no other", async () => {
  const one = await sealShare(envelope)
  const two = await sealShare(envelope)
  await assert.rejects(today.openShare(one.bytes, two.key), today.ShareOpenError)
})

test("the frozen format's numbers are today's", () => {
  assert.equal(SEAL_VERSION, today.SEAL_VERSION)
  assert.equal(MAX_PLAIN_BYTES, today.MAX_PLAIN_BYTES)
  assert.equal(MAX_SEALED_BYTES, today.MAX_SEALED_BYTES)
  assert.deepEqual(SHARE_DAYS, today.SHARE_DAYS)
})
