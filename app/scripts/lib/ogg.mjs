/**
 * Ogg, read as pages and packets over plain bytes: what the tests of the phone's muxer read a file
 * back with. It carries its own CRC rather than the muxer's, so a file that opens here has been
 * checked by something that did not write it — the one proof a muxer with no decoder on its side of
 * the test can give (the plan's risk: a muxer that is subtly wrong shows as a take nothing can
 * hear).
 */

/** The polynomial Ogg's checksum is built on, unreflected: `0x04c11db7`. */
const POLY = 0x04c11db7

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let r = n << 24
  for (let bit = 0; bit < 8; bit++) r = r & 0x80000000 ? (r << 1) ^ POLY : r << 1
  return r >>> 0
})

/** Ogg's CRC-32 over a page, the checksum field read as the four zero bytes it is computed over. */
export function crc(bytes) {
  let sum = 0
  for (const byte of bytes) sum = ((sum << 8) ^ TABLE[((sum >>> 24) ^ byte) & 0xff]) >>> 0
  return sum
}

/**
 * The pages of a file, in order, each with its header read and its checksum checked: a page whose
 * checksum disagrees with its bytes is a corrupt file, not a page to carry on from.
 */
export function pages(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const text = new TextDecoder()
  const found = []
  for (let at = 0; at < bytes.length; ) {
    if (at + 27 > bytes.length) throw new Error(`a page header is cut at ${at}`)
    if (text.decode(bytes.subarray(at, at + 4)) !== "OggS") throw new Error(`no OggS at ${at}`)
    const segments = bytes[at + 26]
    if (at + 27 + segments > bytes.length) throw new Error(`a page's segment table is cut at ${at}`)
    const lacing = [...bytes.subarray(at + 27, at + 27 + segments)]
    const body = lacing.reduce((sum, one) => sum + one, 0)
    const end = at + 27 + segments + body
    if (end > bytes.length) throw new Error(`a page's body is cut at ${at}`)
    const page = bytes.subarray(at, end)
    const stored = view.getUint32(at + 22, true)
    const blank = Uint8Array.from(page)
    blank.fill(0, 22, 26)
    if (crc(blank) !== stored)
      throw new Error(`page ${view.getUint32(at + 18, true)}'s checksum does not match its bytes`)
    found.push({
      headerType: bytes[at + 5],
      granule: view.getBigUint64(at + 6, true),
      serial: view.getUint32(at + 14, true),
      seq: view.getUint32(at + 18, true),
      lacing,
      body: bytes.subarray(at + 27 + segments, end),
    })
    at = end
  }
  return found
}

/** A page's packets: the body split where a lacing value ends one (any value below 255). */
export function packets(page) {
  const out = []
  let at = 0
  let length = 0
  for (const size of page.lacing) {
    length += size
    if (size < 255) {
      out.push(page.body.subarray(at, at + length))
      at += length
      length = 0
    }
  }
  return out
}
