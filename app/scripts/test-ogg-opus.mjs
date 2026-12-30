/**
 * The phone's Ogg Opus muxer: the charm's 20 ms frames into one file a host's speech model can open,
 * at the 16 kHz mono the capture records at. The file is read back here with a reader that shares no
 * code with the muxer, so the granule, the pages and every checksum are checked from outside.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { OPUS_FRAME_SAMPLES, OPUS_PRE_SKIP, muxOggOpus } from "../src/lib/ogg-opus.ts"
import { pages, packets } from "./lib/ogg.mjs"

const FRAME_BYTES = 40
const BOS = 0x02
const EOS = 0x04
const ONGOING = 0x00

/** A frame as the charm's encoder writes it: forty bytes, its place in the take in the first two. */
const frameOf = (at) => Uint8Array.from({ length: FRAME_BYTES }, (_, byte) => (at * 3 + byte) & 0xff)

/** Every frame of a take of `count` frames, in order. */
const takeOf = (count) => Array.from({ length: count }, (_, at) => frameOf(at))

test("frames muxed into one file whose granule counts them all, at 16 kHz mono", () => {
  const frames = takeOf(120)
  const file = muxOggOpus(frames)
  const found = pages(file)
  // OpusHead, OpusTags, then one page per fifty frames: 50, 50 and the last 20.
  assert.equal(found.length, 2 + 3)
  const [head, tags, ...audio] = found
  assert.deepEqual(
    audio.map((page) => packets(page).length),
    [50, 50, 20],
    "one page per fifty frames, and the remainder on the last",
  )
  assert.deepEqual(
    found.map((page) => page.seq),
    [0, 1, 2, 3, 4],
    "the sequence numbers run from the first page",
  )
  assert.equal(new Set(found.map((page) => page.serial)).size, 1, "one stream, one serial")

  // The header: Opus version 1, one channel, the encoder's pre-skip, and the rate the capture records
  // at — a decoder shown 48 kHz would resample a take that is already at the rate the model wants.
  assert.equal(head.headerType, BOS, "the head is the file's first page")
  assert.equal(head.granule, 0n, "and counts no audio before it")
  const header = packets(head)
  assert.equal(header.length, 1, "a page holding the header alone")
  const bytes = new DataView(header[0].buffer, header[0].byteOffset, header[0].byteLength)
  const spell = new TextDecoder().decode(header[0].subarray(0, 8))
  assert.equal(spell, "OpusHead")
  assert.equal(header[0].length, 19, "the header Opus defines for one channel, with no mapping table")
  assert.equal(bytes.getUint8(8), 1, "version 1")
  assert.equal(bytes.getUint8(9), 1, "mono")
  assert.equal(bytes.getUint16(10, true), OPUS_PRE_SKIP)
  assert.equal(OPUS_PRE_SKIP, 312, "libopus's lookahead for a 20 ms frame, in 48 kHz samples")
  assert.equal(bytes.getUint32(12, true), 16000, "16 kHz, the rate the capture records at")
  assert.equal(bytes.getInt16(16, true), 0, "no output gain")
  assert.equal(bytes.getUint8(18), 0, "channel mapping family 0: one stream, one channel")

  // The tags: an empty vendor and no comments, since the charm has nothing to say about a take.
  assert.equal(tags.headerType, ONGOING)
  assert.equal(tags.granule, 0n)
  const tag = packets(tags)
  assert.equal(tag.length, 1)
  assert.equal(new TextDecoder().decode(tag[0].subarray(0, 8)), "OpusTags")
  assert.equal(new DataView(tag[0].buffer, tag[0].byteOffset).getUint32(8, true), 0, "no vendor")
  assert.equal(tag[0].length, 16, "the eight bytes, an empty vendor and no comments")

  // The audio: every frame in its own order, and the granule counting 48 kHz samples plus the
  // pre-skip, so the take is the length it was spoken.
  const carried = audio.flatMap((page) => packets(page))
  assert.equal(carried.length, frames.length)
  carried.forEach((packet, at) => assert.deepEqual([...packet], [...frames[at]], `frame ${at}`))
  assert.equal(OPUS_FRAME_SAMPLES, 960, "20 ms at the 48 kHz the granule counts")
  assert.deepEqual(
    audio.map((page) => page.granule),
    [50, 100, 120].map((count) => BigInt(OPUS_PRE_SKIP + count * OPUS_FRAME_SAMPLES)),
  )
  assert.equal(audio.at(-1).headerType, EOS, "the last page ends the stream")
  assert.deepEqual(
    audio.slice(0, -1).map((page) => page.headerType),
    [ONGOING, ONGOING],
    "and no page before it does",
  )
  assert.equal(
    audio.at(-1).granule,
    BigInt(OPUS_PRE_SKIP + frames.length * OPUS_FRAME_SAMPLES),
    "the whole take, counted once",
  )
})

test("a take whose frames fill their pages exactly ends on a page of its own", () => {
  const found = pages(muxOggOpus(takeOf(50)))
  assert.equal(found.length, 3, "the header, the tags and one page of fifty")
  assert.equal(packets(found[2]).length, 50)
  assert.equal(found[2].headerType, EOS)
  assert.equal(found[2].granule, BigInt(OPUS_PRE_SKIP + 50 * OPUS_FRAME_SAMPLES))
})

test("a take of one frame is a file with one page of audio", () => {
  const found = pages(muxOggOpus(takeOf(1)))
  assert.equal(found.length, 3)
  assert.equal(packets(found[2]).length, 1)
  assert.equal(found[2].granule, BigInt(OPUS_PRE_SKIP + OPUS_FRAME_SAMPLES))
  assert.equal(found[2].headerType, EOS)
})

test("a take with no frames is refused rather than written as a file nothing can play", () => {
  assert.throws(() => muxOggOpus([]), /at least one frame/)
})
