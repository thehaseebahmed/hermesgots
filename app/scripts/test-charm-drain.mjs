/**
 * The phone's take of the charm's captures: ask what is waiting, drain each entry a window at a time,
 * ack the place it holds, resume there when a notification was lost, and send nothing back to the
 * charm that frees a capture until a host has the words. Driven over the fake charm's four ops, so
 * every ordering here is the contract's rather than a browser's.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import ts from "typescript"

import { CharmOp, parseEntries, parseFrames } from "../src/lib/charm-protocol.ts"
import { drainTake, takeBotOf } from "../src/lib/takes.ts"
import { packets, pages } from "./lib/ogg.mjs"
import {
  FRAME_BYTES,
  frameOf,
  framesOf,
  memoryPlaces,
  takeCharm,
  WINDOW_FRAMES,
} from "./lib/takes-charm.mjs"
import { parseSource } from "./source-tree.mjs"

/** The ops, as the firmware numbers them, read off the fake's own log. */
const ENTRIES = 0x50
const DRAIN = 0x51
const ACK = 0x52
const LANDED = 0x53

/** The phone's clock, handed in so the take's stamp and offset are the same on every run. */
const NOW = new Date("2026-11-29T10:04:00Z")

/** The frames of a muxed take, in the order the file carries them: the first two pages are the take's
 * OpusHead and OpusTags, and every page after them is a stretch of that take's frames. */
const carried = (take) => pages(take.audio).slice(2).flatMap((page) => packets(page))

function recordingPost() {
  const takes = []
  return { takes, post: async (take) => void takes.push(take) }
}

test("a drain asks what is waiting, acks a window at a time, and resumes at the gap", async () => {
  // Forty frames — four notifications — with the third lost on the link: the phone holds twenty,
  // and the notification it next sees starts at thirty, which names the gap exactly.
  const charm = takeCharm({ entries: [{ frames: 40, ms: 800 }], dropAt: 20 })
  const { takes, post } = recordingPost()
  const places = memoryPlaces()
  const run = await drainTake(charm.link, post, places, () => NOW)

  assert.deepEqual(run, { landed: 1, left: null })
  assert.deepEqual(
    charm.ops.filter((op) => op !== ACK),
    [ENTRIES, DRAIN, DRAIN, LANDED, ENTRIES],
    "one ask for the listing, a drain, a drain again from the gap, the entry let go, and the ask that finds nothing left",
  )
  assert.deepEqual(
    charm.drains,
    [
      [1, 0],
      [1, 20],
    ],
    "the second drain starts at the place the phone still holds",
  )
  assert.deepEqual(
    charm.acks,
    [40],
    "the take is whole, so one ack names its end and no window was spent before it",
  )
  assert.equal(takes.length, 1, "one capture is one take")
  const frames = carried(takes[0])
  assert.equal(frames.length, 40, "no frame is lost and none is sent twice")
  frames.forEach((frame, at) => {
    assert.equal(frame.length, FRAME_BYTES)
    assert.deepEqual([...frame], [...frameOf(1, at)], `frame ${at}, in its own place`)
  })
  assert.equal(takes[0].ms, 800, "the take carries the entry's own length")
  assert.equal(takes[0].at, 1_750_000_000, "and its instant")
  assert.equal(takes[0].offset, -NOW.getTimezoneOffset(), "with this phone's offset at the drain")
})

test("a take the host refused sends no Landed and leaves the entry on the charm", async () => {
  const charm = takeCharm({ entries: [{ frames: 12 }] })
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

  assert.deepEqual(run, { landed: 0, left: 1 }, "the entry is still the charm's")
  assert.equal(attempts, 1, "a host that answered is not asked a second time")
  assert.equal(charm.ops.includes(LANDED), false, "nothing frees a capture no host took")
  assert.deepEqual(
    charm.held.map((entry) => entry.id),
    [1],
    "the capture waits on the charm for the moment a host can hear it",
  )

  // The next moment finds it there: the same entry, drained and posted as any other.
  const { takes, post } = recordingPost()
  const again = await drainTake(charm.link, post, memoryPlaces(), () => NOW)
  assert.deepEqual(again, { landed: 1, left: null })
  assert.equal(takes.length, 1, "the words it was waiting to say were not lost with the refusal")
  assert.equal(charm.held.length, 0)
})

test("a notification carrying fewer than ten frames is taken whole", async () => {
  // The count is on the wire: a window of six frames is a window, not a short one.
  const charm = takeCharm({ entries: [{ frames: 25 }], shortAt: 10, shortCount: 6 })
  const { takes, post } = recordingPost()
  await drainTake(charm.link, post, memoryPlaces(), () => NOW)

  assert.deepEqual(charm.acks, [25], "the whole take is one ack, however short its windows were")
  const frames = carried(takes[0])
  assert.equal(frames.length, 25)
  frames.forEach((frame, at) => assert.deepEqual([...frame], [...frameOf(1, at)]))
})

test("a listing of four asks again for the rest, oldest first", async () => {
  const charm = takeCharm({
    entries: [{ frames: 10 }, { frames: 10 }, { frames: 10 }, { frames: 10 }, { frames: 10 }],
  })
  const { takes, post } = recordingPost()
  const run = await drainTake(charm.link, post, memoryPlaces(), () => NOW)

  assert.deepEqual(run, { landed: 5, left: null })
  assert.equal(
    charm.ops.filter((op) => op === ENTRIES).length,
    3,
    "four, then the fifth, then the empty answer that ends the run",
  )
  assert.deepEqual(
    takes.map((take) => take.at),
    [1_750_000_000, 1_750_000_001, 1_750_000_002, 1_750_000_003, 1_750_000_004],
    "each capture in the order the charm listed it",
  )
  for (const take of takes) assert.equal(carried(take).length, 10)
  assert.equal(charm.ops.filter((op) => op === LANDED).length, 5)
})

test("a listing and a notification are read whole, or not at all", () => {
  const u32 = (value) => [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]
  const viewOf = (bytes) => new DataView(Uint8Array.from(bytes).buffer)
  const record = [7, 1, ...u32(1_750_000_000), ...u32(40), ...u32(800)]
  const listingBytes = (count, body = record) => [
    1,
    0,
    CharmOp.Entries,
    0,
    1 + body.length,
    count,
    ...body,
  ]
  const listing = (count, body) => viewOf(listingBytes(count, body))

  const entries = parseEntries(listing(1))
  assert.deepEqual(entries, [{ id: 7, kind: 1, at: 1_750_000_000, frames: 40, ms: 800 }])
  assert.deepEqual(parseEntries(listing(0, [])), [], "a store holding nothing is a listing of none")
  // A cut frame, an extra that disagrees with its count, and a listing longer than the block's four
  // are each no listing: an entry read from a frame cut short would be drained by a guessed id.
  const whole = listingBytes(1)
  for (let cut = 0; cut < whole.length; cut++)
    assert.equal(parseEntries(viewOf(whole.slice(0, cut))), null, `cut at ${cut}`)
  assert.equal(parseEntries(viewOf([1, 0, CharmOp.Entries, 0, 15, 2, ...record])), null)
  assert.equal(parseEntries(listing(5, [...record, ...record, ...record, ...record, ...record])), null)
  // And another op's answer is somebody else's.
  assert.equal(parseEntries(viewOf([1, 0, CharmOp.LogTail, 0, 1, 1])), null)

  const notification = (count, payload) => viewOf([3, 9, 0, count, ...payload])
  const twoFrames = [...frameOf(3, 9), ...frameOf(3, 10)]
  const window = parseFrames(notification(2, twoFrames))
  assert.equal(window.entry, 3)
  assert.equal(window.firstSeq, 9)
  assert.deepEqual(
    window.frames.map((frame) => frame.length),
    [FRAME_BYTES, FRAME_BYTES],
    "the payload divided by the count is one frame's length",
  )
  assert.deepEqual([...window.frames[1]], [...frameOf(3, 10)])
  // A payload that does not divide, a count of none, one past the ten a notification carries, and a
  // header with no frames behind it are each no window rather than a mis-sliced one.
  assert.equal(parseFrames(notification(3, twoFrames)), null)
  assert.equal(parseFrames(notification(0, twoFrames)), null)
  assert.equal(parseFrames(notification(11, [...twoFrames, ...twoFrames, ...twoFrames])), null)
  assert.equal(parseFrames(viewOf([3, 9, 0, 2])), null)
})

test("an upload that failed is tried once more, and one that fails again is left", async () => {
  // A link that dropped is not a host that refused: the take goes again once, and only then is it
  // the charm's to keep.
  const charm = takeCharm({ entries: [{ frames: 10 }] })
  let attempts = 0
  const run = await drainTake(
    charm.link,
    async () => {
      attempts++
      if (attempts === 1) throw new Error("The phone lost its network")
    },
    memoryPlaces(),
    () => NOW,
  )
  assert.equal(attempts, 2, "a failed upload is tried again")
  assert.deepEqual(run, { landed: 1, left: null })
  assert.equal(charm.ops.includes(LANDED), true, "and the entry goes once it landed")

  const left = takeCharm({ entries: [{ frames: 10 }] })
  let tries = 0
  const second = await drainTake(
    left.link,
    async () => {
      tries++
      throw new Error("The phone lost its network")
    },
    memoryPlaces(),
    () => NOW,
  )
  assert.equal(tries, 2, "the second attempt is the last")
  assert.deepEqual(second, { landed: 0, left: 1 })
  assert.equal(left.ops.includes(LANDED), false)
  assert.equal(left.held.length, 1, "a take that never landed is still the charm's")
})

test("a two-minute take acks each window the charm holds back, not each notification", async () => {
  // Three thousand frames is three windows of the charm's thousand: a phone that acked every ten
  // frames would write three hundred control messages, each serialised ahead of the next frame.
  const charm = takeCharm({ entries: [{ frames: 3 * WINDOW_FRAMES, ms: 60_000 }] })
  const { takes, post } = recordingPost()
  const run = await drainTake(charm.link, post, memoryPlaces(), () => NOW)

  assert.deepEqual(run, { landed: 1, left: null })
  assert.deepEqual(
    charm.acks,
    [WINDOW_FRAMES, 2 * WINDOW_FRAMES, 3 * WINDOW_FRAMES],
    "one ack for each window the charm would otherwise wait on",
  )
  assert.equal(takes.length, 1, "the take is still one take")
  const frames = carried(takes[0])
  assert.equal(frames.length, 3 * WINDOW_FRAMES, "and every frame is in it, once")
  frames.forEach((frame, at) => assert.deepEqual([...frame], [...frameOf(1, at)], `frame ${at}`))
})

test("a drain that stopped at frame 40 resumes there, not at zero", async () => {
  // The phone stopped mid-read with forty of a hundred frames held and the place kept: the next
  // drain opens where it left off, and the take it posts is the whole capture rather than its tail.
  const charm = takeCharm({ entries: [{ frames: 100 }] })
  const places = memoryPlaces(new Map([["1@1750000000", framesOf(1, 0, 40)]]))
  const { takes, post } = recordingPost()
  const run = await drainTake(charm.link, post, places, () => NOW)

  assert.deepEqual(run, { landed: 1, left: null })
  assert.deepEqual(charm.drains, [[1, 40]], "the charm is asked from frame 40, not from the first")
  const frames = carried(takes[0])
  assert.equal(frames.length, 100, "the take is whole: the frames kept and the ones that followed")
  assert.deepEqual(
    [...frames[40]],
    [...frameOf(1, 40)],
    "the first frame heard anew is the one at 40",
  )
  assert.deepEqual(
    places.kept.has("1@1750000000"),
    false,
    "and the place goes with the take the host has",
  )

  // A drain that could not post keeps what it holds, so the next moment resumes rather than re-reads.
  const left = takeCharm({ entries: [{ frames: 30 }] })
  const kept = memoryPlaces()
  await drainTake(
    left.link,
    async () => {
      throw new Error("The phone lost its network")
    },
    kept,
    () => NOW,
  )
  assert.equal(kept.kept.get("1@1750000000")?.length, 30, "the place it stopped at is the one kept")
})

/** A function's own text in an app source, its braces matched by the parser rather than a pattern. */
function functionText(path, name) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8")
  const tree = parseSource(source, path)
  let found
  const visit = (node) => {
    if (found) return
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node.getText(tree)
    else ts.forEachChild(node, visit)
  }
  ts.forEachChild(tree, visit)
  assert.ok(found, `${path} declares ${name}`)
  return found
}

test("a drain posts to the bot Settings names, not the one in focus", async () => {
  // The day note reads the bot Settings → Charm names; a drain that posted to the bot in focus would
  // file captures on a host the note never asks.
  const bots = [
    { id: "focused", name: "Focused", baseUrl: "https://focused.example", apiKey: "f" },
    { id: "named", name: "Named", baseUrl: "https://named.example", apiKey: "n" },
  ]
  const bot = takeBotOf(bots, { activeProfileId: "focused", takeBotId: "named" })
  assert.equal(bot.baseUrl, "https://named.example", "the bot the setting names")

  const drain = functionText("src/lib/charm.ts", "drainCharmTake")
  assert.match(drain, /takeBotOf\(/, "the drain resolves its bot by the day note's own rule")
  assert.doesNotMatch(drain, /getActiveProfile\(/, "rather than the bot in focus")
  assert.match(
    drain,
    /postToBot\(host, take\)/,
    "and files each take through the request path, on that bot's host",
  )
})
