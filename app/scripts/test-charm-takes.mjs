/**
 * A take from the charm to the bot's host, end to end on the phone's side: the capture asked for,
 * drained over the audio characteristic, muxed into one Ogg Opus file, and handed to the post with
 * the instant it was spoken and this phone's offset — then freed from the charm only once the post
 * has the host's answer. The request itself is `hermes.ts`'s (`scripts/test-takes-host.tsx`), so
 * what this file pins is what a take says about where it was spoken.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { OPUS_FRAME_SAMPLES, OPUS_PRE_SKIP } from "../src/lib/ogg-opus.ts"
import { drainTake } from "../src/lib/takes.ts"
import { packets, pages } from "./lib/ogg.mjs"
import { frameOf, memoryPlaces, takeCharm } from "./lib/takes-charm.mjs"

const LANDED = 0x53

/** The phone's clock, handed in so the stamp and the offset are the same on every run. */
const NOW = new Date("2026-11-29T10:04:00Z")

/** The frames of a muxed take, in the order the file carries them. */
const carried = (audio) =>
  pages(audio)
    .slice(2)
    .flatMap((page) => packets(page))

/** The takes a drain handed its post, and the charm's log marked where one was heard. */
function posting(charm) {
  const takes = []
  return {
    takes,
    post: async (take) => {
      takes.push(take)
      charm.ops.push("answered")
      return "heard"
    },
  }
}

test("a capture drained and heard is posted as one take with its instant, its offset and its words", async () => {
  const charm = takeCharm({ entries: [{ frames: 30, ms: 600 }] })
  const { takes, post } = posting(charm)
  const run = await drainTake(charm.link, post, memoryPlaces(), () => NOW)

  assert.deepEqual(run, { landed: 1, left: null })
  assert.equal(takes.length, 1, "one capture is one take, not a piece per window")
  const [take] = takes
  assert.equal(take.at, 1_750_000_000, "the entry's own instant, in epoch seconds")
  assert.equal(take.stamped, false, "the instant is the charm's own, and the take says which")
  assert.equal(take.offset, -NOW.getTimezoneOffset(), "this phone's offset at the drain")
  assert.equal(take.ms, 600, "and the entry's own length")

  // The words, as the host will hear them: every frame of the capture, once, in order, in a file a
  // decoder can open — 16 kHz mono, and the granule counting the whole take.
  const found = pages(take.audio)
  const head = new DataView(
    found[0].body.buffer,
    found[0].body.byteOffset,
    found[0].body.byteLength,
  )
  assert.equal(head.getUint8(9), 1, "mono")
  assert.equal(head.getUint32(12, true), 16000, "at the rate the capture records at")
  const frames = carried(take.audio)
  assert.equal(frames.length, 30)
  frames.forEach((frame, at) => assert.deepEqual([...frame], [...frameOf(1, at)], `frame ${at}`))
  assert.equal(
    found.at(-1).granule,
    BigInt(OPUS_PRE_SKIP + 30 * OPUS_FRAME_SAMPLES),
    "the take's own length, counted in the file",
  )

  // The charm is told only after the host has the take: the answer is the call before `Landed`.
  const answered = charm.ops.indexOf("answered")
  assert.ok(answered > 0, "the host was called")
  assert.equal(charm.ops[answered + 1], LANDED, "and the charm is told once it has answered")
  assert.equal(charm.held.length, 0, "the charm's copy goes once the host has it")
})

test("a capture spoken before the charm had a clock is stamped by the phone at the drain", async () => {
  const charm = takeCharm({ entries: [{ frames: 12, at: 0, ms: 240 }] })
  const { takes, post } = posting(charm)
  await drainTake(charm.link, post, memoryPlaces(), () => NOW)

  const [take] = takes
  assert.equal(take.at, Math.floor(NOW.getTime() / 1000), "the phone's clock, in seconds")
  assert.equal(take.ms, 240)
  assert.equal(take.offset, -NOW.getTimezoneOffset(), "and the offset it stamped with")
  assert.equal(take.stamped, true, "and the take says the clock was this phone's")
})

test("a host's refusal is its own answer, and the take stays where it was spoken", async () => {
  const charm = takeCharm({ entries: [{ frames: 10 }] })
  let attempts = 0
  const run = await drainTake(
    charm.link,
    async () => {
      attempts++
      return "refused"
    },
    memoryPlaces(),
    () => NOW,
  )
  assert.deepEqual(run, { landed: 0, left: 1 })
  assert.equal(attempts, 1, "an answered refusal is asked once")
  assert.equal(charm.ops.includes(LANDED), false)
  assert.equal(charm.held.length, 1, "the take is still the charm's to send again")
})
