/**
 * The composer's on-device take: 16 kHz mono audio for the phone's model. Import-free, so the unit
 * tier pins the resampling, the WAV bytes and the base64 the plugin reads without a browser.
 */

/** The rate the phone's model hears: 16 kHz. */
export const LOCAL_RATE = 16_000

/** One piece's length: the model's 20 s window. */
export const LOCAL_PIECE_SAMPLES = 20 * LOCAL_RATE

/** How a stream at another rate is carried down to 16 kHz across chunks. */
export interface Resampler {
  /** The stream's rate over 16 kHz. */
  ratio: number
  /** Where the next output sample falls, in this chunk's own indices (-1 is the last one before it). */
  pos: number
  /** The last sample of the chunk before this one. */
  last: number
  /** Whether the first chunk has primed `last`. */
  primed: boolean
}

export function resamplerFor(rate: number): Resampler {
  return { ratio: rate / LOCAL_RATE, pos: 0, last: 0, primed: false }
}

/**
 * Resamples one chunk of a mono stream to 16 kHz by linear interpolation, carrying the last sample
 * and the fractional position so two chunks in a row make the same signal as one long one.
 */
export function resample(input: Float32Array, state: Resampler): Float32Array {
  if (!input.length) return new Float32Array(0)
  if (!state.primed) {
    state.last = input[0]
    state.pos = 0
    state.primed = true
  }
  if (state.ratio === 1) {
    state.last = input[input.length - 1]
    return Float32Array.from(input)
  }
  const out: number[] = []
  let pos = state.pos
  while (pos < input.length - 1) {
    const i0 = Math.floor(pos)
    const frac = pos - i0
    const a = i0 < 0 ? state.last : input[i0]
    const b = input[i0 + 1]
    out.push(a + (b - a) * frac)
    pos += state.ratio
  }
  state.last = input[input.length - 1]
  state.pos = pos - input.length
  return Float32Array.from(out)
}

/** The shortest piece a pause may cut: enough audio to be words. */
const PIECE_MIN_SAMPLES = Math.round(1.0 * LOCAL_RATE)
/** How long the signal must be quiet at the tail of a piece before the pause ends it. */
const PIECE_GAP_SAMPLES = Math.round(0.22 * LOCAL_RATE)
/** A chunk quieter than this counts as a pause; room hiss and a phone's own noise floor sit below. */
const PIECE_QUIET_RMS = 0.015

/**
 * Cuts a stream of 16 kHz chunks into the pieces the model hears: at the 20 s window, or after a
 * pause so the words heard so far stream out while the reader is still talking. A chunk that crosses
 * the 20 s mark is split, so a piece is never longer than one window.
 */
export class PieceCutter {
  private chunks: Float32Array[] = []
  private held = 0
  /** Quiet samples sitting at the end of the open piece. */
  private quiet = 0

  /** Takes one chunk and answers the pieces it finished. */
  push(samples: Float32Array): Float32Array[] {
    if (!samples.length) return []
    let sum = 0
    for (const one of samples) sum += one * one
    const rms = Math.sqrt(sum / samples.length)
    this.chunks.push(samples)
    this.held += samples.length
    this.quiet = rms < PIECE_QUIET_RMS ? this.quiet + samples.length : 0
    const pieces: Float32Array[] = []
    while (this.held >= LOCAL_PIECE_SAMPLES) pieces.push(this.cut(LOCAL_PIECE_SAMPLES))
    if (
      this.held >= PIECE_MIN_SAMPLES &&
      this.quiet >= PIECE_GAP_SAMPLES &&
      this.quiet < this.held
    ) {
      pieces.push(this.cut(this.held))
    }
    return pieces
  }

  /** The piece still open when the audio ends, if there is one. */
  flush(): Float32Array[] {
    return this.held ? [this.cut(this.held)] : []
  }

  clear() {
    this.chunks = []
    this.held = 0
    this.quiet = 0
  }

  private cut(length: number): Float32Array {
    const samples = new Float32Array(length)
    let at = 0
    while (at < length) {
      const head = this.chunks[0]
      const need = length - at
      if (head.length <= need) {
        samples.set(head, at)
        at += head.length
        this.chunks.shift()
      } else {
        samples.set(head.subarray(0, need), at)
        this.chunks[0] = head.subarray(need)
        at += need
      }
    }
    this.held -= length
    this.quiet = 0
    return samples
  }
}

/** How much of the mic arrives at once, at 16 kHz. */
const CHUNK_SAMPLES = 4096

/** A whole recording in the pieces a take of it would have been cut into. */
export function piecesOf(samples: Float32Array): Float32Array[] {
  const cutter = new PieceCutter()
  const pieces: Float32Array[] = []
  for (let at = 0; at < samples.length; at += CHUNK_SAMPLES)
    pieces.push(...cutter.push(samples.subarray(at, at + CHUNK_SAMPLES)))
  return [...pieces, ...cutter.flush()]
}

/** Runs of samples as one. */
export function joinSamples(runs: Float32Array[]): Float32Array {
  const joined = new Float32Array(runs.reduce((sum, one) => sum + one.length, 0))
  let at = 0
  for (const one of runs) {
    joined.set(one, at)
    at += one.length
  }
  return joined
}

/** The samples of a WAV that `wavBytes` wrote. */
export function samplesOf(wav: Uint8Array): Float32Array {
  const view = new DataView(wav.buffer, wav.byteOffset + 44, wav.byteLength - 44)
  const samples = new Float32Array(view.byteLength >> 1)
  for (let i = 0; i < samples.length; i += 1) samples[i] = view.getInt16(i * 2, true) / 32767
  return samples
}

/** A 16 kHz mono 16-bit WAV holding these samples: the bytes the phone's model reads. */
export function wavBytes(samples: Float32Array, rate = LOCAL_RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const ascii = (at: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) bytes[at + i] = text.charCodeAt(i)
  }
  ascii(0, "RIFF")
  view.setUint32(4, 36 + samples.length * 2, true)
  ascii(8, "WAVE")
  ascii(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, "data")
  view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true)
  }
  return bytes
}

/** The bytes as base64, built in blocks so a long take's string does not overflow the stack. */
export function base64Of(bytes: Uint8Array): string {
  let binary = ""
  const step = 0x8000
  for (let at = 0; at < bytes.length; at += step) {
    binary += String.fromCharCode(...bytes.subarray(at, at + step))
  }
  return btoa(binary)
}
