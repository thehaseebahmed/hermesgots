/** The composer's local take audio: resampling to 16 kHz across chunks, the WAV bytes and base64. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  base64Of,
  LOCAL_PIECE_SAMPLES,
  LOCAL_RATE,
  resample,
  resamplerFor,
  wavBytes,
} from "../src/chat-next/local-audio.ts"

const ramp = (from, count) => Float32Array.from({ length: count }, (_, i) => from + i)

test("a 48 kHz chunk lands on every third sample and carries its place into the next chunk", () => {
  const state = resamplerFor(48_000)
  assert.equal(state.ratio, 3)
  const first = resample(ramp(0, 24), state)
  assert.deepEqual([...first], [0, 3, 6, 9, 12, 15, 18, 21])
  const second = resample(ramp(24, 24), state)
  assert.deepEqual([...second], [24, 27, 30, 33, 36, 39, 42, 45])
  // Two chunks make the same signal as one long one.
  const whole = resample(ramp(0, 48), resamplerFor(48_000))
  assert.deepEqual([...whole], [...first, ...second])
})

test("a quiet signal keeps its level through the resampler", () => {
  const state = resamplerFor(44_100)
  const flat = new Float32Array(512).fill(0.25)
  for (let i = 0; i < 4; i++) {
    for (const value of resample(flat, state)) assert.equal(value, 0.25)
  }
})

test("a 16 kHz stream is passed through untouched", () => {
  const samples = Float32Array.from([0.1, -0.2, 0.3])
  assert.deepEqual([...resample(samples, resamplerFor(LOCAL_RATE))], [...samples])
})

test("a stream below 16 kHz is interpolated up rather than passed off as 16 kHz", () => {
  const state = resamplerFor(8_000)
  assert.equal(state.ratio, 0.5)
  // A ramp doubles in length: each sample is followed by the midpoint to the next one.
  const out = resample(Float32Array.from([0, 1, 2, 3]), state)
  assert.deepEqual([...out], [0, 0.5, 1, 1.5, 2, 2.5])
  // The last sample carries into the next chunk instead of being dropped or duplicated.
  const next = resample(Float32Array.from([4, 5]), state)
  assert.equal(next[0], 3)
  assert.equal(next[1], 3.5)
})

test("the WAV is 16 kHz mono 16-bit PCM with the samples as little-endian int16", () => {
  const bytes = wavBytes(Float32Array.from([0.5, -0.5, 2]))
  const text = (at, length) => String.fromCharCode(...bytes.subarray(at, at + length))
  const view = new DataView(bytes.buffer)
  assert.equal(text(0, 4), "RIFF")
  assert.equal(text(8, 4), "WAVE")
  assert.equal(text(12, 4), "fmt ")
  assert.equal(text(36, 4), "data")
  assert.equal(view.getUint16(20, true), 1, "PCM")
  assert.equal(view.getUint16(22, true), 1, "mono")
  assert.equal(view.getUint32(24, true), 16_000)
  assert.equal(view.getUint16(34, true), 16)
  assert.equal(view.getUint32(40, true), 6)
  assert.equal(bytes.length, 44 + 6)
  assert.equal(view.getInt16(44, true), Math.round(0.5 * 32767))
  assert.equal(view.getInt16(46, true), Math.round(-0.5 * 32767))
  assert.equal(view.getInt16(48, true), 32767, "samples past full scale are clamped")
})

test("base64 of a long WAV survives the block split", () => {
  const bytes = wavBytes(new Float32Array(LOCAL_PIECE_SAMPLES / 10))
  const encoded = base64Of(bytes)
  assert.deepEqual(new Uint8Array(Buffer.from(encoded, "base64")), bytes)
})
