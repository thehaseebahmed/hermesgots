/**
 * A charm holding captures, faked in memory: the four ops of `docs/PROTOCOL.md`'s capture block and
 * the audio characteristic they hand over, with no radio. It behaves as the firmware's `Drain` does —
 * a window of at most ten frames from the place the last ack named, a notification each, `Landed`
 * deleting only the entry the open drain names — so the phone's drain is driven against the contract
 * rather than against a script of the calls a test expects. A notification is built as bytes and read
 * back with the app's own parser, so the wire is what the drain is given.
 */
import { parseFrames } from "../../src/lib/charm-protocol.ts"

/** One frame's bytes: a capture encodes at 16 kbps, so a 20 ms frame is forty. */
export const FRAME_BYTES = 40

/**
 * The frames one ack buys, as the firmware's `kWindowFrames`: the charm sends a window and then
 * nothing until the phone says where it is, so a phone that never acks stalls here rather than
 * being handed a take the firmware would never send.
 */
export const WINDOW_FRAMES = 1000

/** The ops, as the firmware's `include/protocol.h` numbers them. */
const ENTRIES = 0x50
const DRAIN = 0x51
const ACK = 0x52
const LANDED = 0x53

const u16 = (value) => [value & 0xff, (value >> 8) & 0xff]
const u32 = (value) => [
  value & 0xff,
  (value >>> 8) & 0xff,
  (value >>> 16) & 0xff,
  (value >>> 24) & 0xff,
]
const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/**
 * One frame as this fake writes it: the real encoder's frames are bare Opus, and the entry and place
 * stamped into these are the fake's alone — only what the phone reads back of them is the contract's.
 */
export function frameOf(entry, seq) {
  const bytes = new Uint8Array(FRAME_BYTES)
  bytes[0] = entry
  bytes[1] = seq & 0xff
  bytes[2] = (seq >> 8) & 0xff
  bytes.fill((entry * 7 + seq) & 0xff, 3)
  return bytes
}

/** A stretch of one entry's frames, as a phone that stopped mid-drain holds them. */
export const framesOf = (entry, from, count) =>
  Array.from({ length: count }, (_, step) => frameOf(entry, from + step))

/**
 * The place store the phone keeps, in memory: the frames of one capture a drain has held, by the key
 * of its entry. A test seeds one to stand in for a phone that stopped mid-drain, and reads `kept`
 * after a run to see what the next one would resume from.
 */
export function memoryPlaces(start = new Map()) {
  const kept = new Map(start)
  return {
    kept,
    async held(key) {
      return kept.get(key)
    },
    async keep(key, frames) {
      kept.set(key, frames.slice())
    },
    async forget(key) {
      kept.delete(key)
    },
  }
}

/**
 * A charm holding `entries`, each `{ id, kind, at, frames, ms }` with the defaults of a take. A
 * `dropAt` is a frame whose notification the link loses: the charm counts on past it, as one sent
 * over a link that had room for less. A `shortAt` is a frame whose notification carries fewer than
 * ten frames even though the entry has more — the count is on the wire, never assumed.
 */
export function takeCharm({ entries, dropAt = null, shortAt = null, shortCount = 0 } = {}) {
  const held = entries.map((entry, at) => ({
    id: at + 1,
    kind: 1,
    at: 1_750_000_000 + at,
    frames: 10,
    ms: 200,
    ...entry,
  }))
  const ops = []
  const acks = []
  const drains = []
  let open = null
  let dropped = false

  const answer = (code, op, extra = []) =>
    viewOf(new Uint8Array([1, code, op, 0, ...(extra.length ? [extra.length, ...extra] : [])]))

  /** The next notification of the open drain, or a throw: a drain the phone asks past is a bug. */
  const notify = () => {
    if (!open) throw new Error("the phone asked for frames with no drain open")
    const { entry } = open
    const at = open.from + open.sent
    let count = Math.min(10, entry.frames - at)
    if (count <= 0) throw new Error(`the phone asked past the end of entry ${entry.id}`)
    // The window is what one ack buys: past it the firmware sends nothing, so a phone that asked
    // again here would wait forever on a real charm.
    if (open.sent >= WINDOW_FRAMES)
      throw new Error(`the phone asked for frames past the ${WINDOW_FRAMES} its last ack bought`)
    if (shortAt !== null && at === shortAt && count > shortCount) count = shortCount
    open.sent += count
    // A notification the link loses: the charm counts on, so the phone must notice the gap.
    if (dropAt === at && !dropped) {
      dropped = true
      return notify()
    }
    const frames = Array.from({ length: count }, (_, step) => frameOf(entry.id, at + step))
    const notification = Uint8Array.from([
      entry.id,
      ...u16(at),
      count,
      ...frames.flatMap((one) => [...one]),
    ])
    const window = parseFrames(viewOf(notification))
    if (!window) throw new Error("the notification is not one the phone's parser reads")
    return window
  }

  const link = {
    /** The ops are recorded as they are written, so a test can read what the phone did and when. */
    async ask(message) {
      const op = message[1]
      ops.push(op)
      if (op === ENTRIES) {
        const listing = held.slice(0, 4)
        const body = listing.flatMap((entry) => [
          entry.id,
          entry.kind,
          ...u32(entry.at),
          ...u32(entry.frames),
          ...u32(entry.ms),
        ])
        return answer(0, op, [listing.length, ...body])
      }
      if (op === DRAIN) {
        const id = message[2]
        const from = viewOf(message).getUint32(3, true)
        drains.push([id, from])
        const entry = held.find((one) => one.id === id)
        if (!entry) return answer(4, op)
        if (from > entry.frames) return answer(2, op)
        open = { entry, from, sent: 0 }
        return answer(0, op)
      }
      if (op === ACK) {
        const upTo = viewOf(message).getUint32(2, true)
        acks.push(upTo)
        if (!open || upTo > open.entry.frames) return answer(2, op)
        if (upTo > open.from) open.from = upTo
        open.sent = 0
        return answer(0, op)
      }
      if (op === LANDED) {
        if (!open) return answer(2, op)
        const at = held.indexOf(open.entry)
        held.splice(at, 1)
        open = null
        return answer(0, op)
      }
      return answer(2, op)
    },
    frames: async () => notify(),
  }

  return {
    link,
    ops,
    acks,
    drains,
    /** What the charm still holds: an entry the host refused stays here. */
    get held() {
      return held
    },
  }
}
