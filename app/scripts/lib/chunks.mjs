/**
 * The writes a picture went over as, read back: every chunk on this wire is `[offset u32 LE][bytes]`,
 * so a picture is only whole when each write names the length already joined and the bytes add up to
 * the image the phone meant to send.
 */
import assert from "node:assert/strict"

/** A chunk's own offset, as the four bytes it leads with. */
const offsetOf = (chunk) =>
  new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength).getUint32(0, true)

/**
 * The bytes a picture's chunked writes carried, joined back up in the order they were written. Each
 * write must name the offset the last one ended at, so a lost or repeated chunk fails the join.
 */
export function joinedChunks(chunks, said = "each write names its offset") {
  const bytes = []
  for (const chunk of chunks) {
    assert.equal(offsetOf(chunk), bytes.length, said)
    bytes.push(...chunk.subarray(4))
  }
  return bytes
}
