/**
 * The charm's frames as one Ogg Opus file. The charm hands over bare 20 ms packets — it has no Ogg
 * muxer and no reason to grow one — so the phone wraps them: an `OpusHead`, an empty `OpusTags`, and
 * one page per fifty frames, so a two-minute take is a hundred pages rather than six thousand.
 *
 * Opus in Ogg counts its granule at 48 kHz whatever rate the encoder was given, and counts the
 * encoder's pre-skip in it: a decoder plays `granule - pre-skip` samples of a page. So the last
 * page's granule is the frames' own samples plus the pre-skip, and a take of 3,000 frames is sixty
 * seconds of speech rather than the same number of nothing.
 */

/** The rate the capture records at: mono, 16 kbps, twenty milliseconds a frame. */
export const OPUS_RATE = 16000

/**
 * The encoder's lookahead, in 48 kHz samples: libopus's 6.5 ms for a 20 ms frame. The charm's frames
 * do not carry it, and only the decoder needs it, so the phone states it — the one number of the
 * header the charm's own encoder knows and the wire never says.
 */
export const OPUS_PRE_SKIP = 312

/** One 20 ms frame at the rate the granule counts: 48 kHz, not the rate the audio was recorded at. */
export const OPUS_FRAME_SAMPLES = 960

/** The frames one page carries: fifty, so a page is a little over two kilobytes of audio. */
export const OGG_PAGE_FRAMES = 50

/**
 * The stream's serial. It identifies the stream within a file, and a file is one capture, so one
 * number serves every take: nothing joins two of these files into one stream.
 */
const SERIAL = 0x676f7473

const BOS = 0x02
const EOS = 0x04

/** The polynomial Ogg's checksum is built on, unreflected. */
const POLY = 0x04c11db7

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let r = n << 24
  for (let bit = 0; bit < 8; bit++) r = r & 0x80000000 ? (r << 1) ^ POLY : r << 1
  return r >>> 0
})

/** Ogg's CRC-32: the page with its checksum field read as the four zero bytes it is computed over. */
function crc(bytes: Uint8Array): number {
  let sum = 0
  for (const byte of bytes) sum = ((sum << 8) ^ TABLE[((sum >>> 24) ^ byte) & 0xff]) >>> 0
  return sum
}

const text = (value: string) => new TextEncoder().encode(value)

/** `[value u32 LE]` at `at`, in a buffer a header is written into. */
function putU32(bytes: Uint8Array, at: number, value: number) {
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(at, value, true)
}

/** A 64-bit granule, little-endian, beyond what a `DataView`'s 32-bit writes would hold. */
function putU64(bytes: Uint8Array, at: number, value: number) {
  let left = BigInt(value)
  for (let byte = 0; byte < 8; byte++) {
    bytes[at + byte] = Number(left & 0xffn)
    left >>= 8n
  }
}

/** One page: a header, the lacing its packets take, the packets themselves and the checksum. */
function page(type: number, granule: number, seq: number, packets: Uint8Array[]): Uint8Array {
  const lacing: number[] = []
  let length = 0
  for (const packet of packets) {
    let left = packet.length
    // A packet is laced in 255-byte runs, and one that ends on a run's boundary ends with a 0.
    while (left >= 255) {
      lacing.push(255)
      left -= 255
    }
    lacing.push(left)
    length += packet.length
  }
  const out = new Uint8Array(27 + lacing.length + length)
  out.set(text("OggS"), 0)
  out[4] = 0 // version
  out[5] = type
  putU64(out, 6, granule)
  putU32(out, 14, SERIAL)
  putU32(out, 18, seq)
  out[26] = lacing.length
  out.set(lacing, 27)
  let at = 27 + lacing.length
  for (const packet of packets) {
    out.set(packet, at)
    at += packet.length
  }
  putU32(out, 22, crc(out))
  return out
}

/** The `OpusHead`: one channel, the pre-skip, the rate the encoder was given, no mapping table. */
function opusHead(preSkip: number): Uint8Array {
  const head = new Uint8Array(19)
  head.set(text("OpusHead"), 0)
  head[8] = 1 // version
  head[9] = 1 // channels: mono
  new DataView(head.buffer).setUint16(10, preSkip, true)
  putU32(head, 12, OPUS_RATE)
  head[18] = 0 // channel mapping family 0: the channels are the stream's own order
  return head
}

/** The `OpusTags`, empty: the charm has nothing to say about a take and the host reads its words. */
function opusTags(): Uint8Array {
  const tags = new Uint8Array(16)
  tags.set(text("OpusTags"), 0)
  return tags // vendor length 0 and no comments, which are the eight bytes' own zeros
}

/**
 * The whole take as one file. `frames` are the charm's packets in order, and every one is a packet:
 * a capture's frames are fixed-length and independent, so no two are ever laced together.
 */
export function muxOggOpus(frames: Uint8Array[]): Uint8Array<ArrayBuffer> {
  if (frames.length === 0) throw new Error("A take has at least one frame")
  const pages = [page(BOS, 0, 0, [opusHead(OPUS_PRE_SKIP)]), page(0, 0, 1, [opusTags()])]
  // The granule counts from the start of the stream, so it carries the pre-skip from the first page
  // of audio on: a decoder that plays every page hears the take's own length and no more.
  let samples = OPUS_PRE_SKIP
  for (let at = 0; at < frames.length; at += OGG_PAGE_FRAMES) {
    const group = frames.slice(at, at + OGG_PAGE_FRAMES)
    samples += group.length * OPUS_FRAME_SAMPLES
    const last = at + OGG_PAGE_FRAMES >= frames.length
    pages.push(page(last ? EOS : 0, samples, pages.length, group))
  }
  const total = pages.reduce((sum, one) => sum + one.length, 0)
  const file = new Uint8Array(total)
  let at = 0
  for (const one of pages) {
    file.set(one, at)
    at += one.length
  }
  return file
}
