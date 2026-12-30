/**
 * The Gots Charm sync, phone side, against a charm faked in memory: the bytes match the firmware's
 * spec (docs/PROTOCOL.md in hermesgots-charm), only missing pictures go over the air, a damaged one
 * is sent again, and a refusal leaves the charm's list as it was.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  CHARM_MAX_IMAGE_BYTES,
  CHARM_VERSION,
  CharmCode,
  CharmOp,
  CharmUpdateReason,
  CharmUpdateState,
  beginMessage,
  botMessage,
  charmMood,
  charmWakeOf,
  batteryMessage,
  checkBots,
  chunkSize,
  codeWords,
  crc32,
  hexBytes,
  hexOf,
  imageChunks,
  parseBattery,
  parseStatus,
  parseUpdateStatus,
  petSettingsFrom,
  petSettingsMessage,
  poseImageEndMessage,
  poseImageMessage,
  poseMessage,
  rgb565,
  timeMessage,
  updateStatusMessage,
  utf8Clip,
  wakeMessage,
} from "../src/lib/charm-protocol.ts"
import {
  CharmRefused,
  CLOCK_TRUSTED_MS,
  sendClock,
  syncCharm,
  withLink,
} from "../src/lib/charm-sync.ts"
import { batteryWords, refusalWords } from "../src/lib/charm-words.ts"
import { joinedChunks } from "./lib/chunks.mjs"

test("crc32 is zlib's", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926)
  assert.equal(crc32(new Uint8Array()), 0)
})

test("rgb565 packs colours", () => {
  assert.equal(rgb565("#ffffff"), 0xffff)
  assert.equal(rgb565("#ff0000"), 0xf800)
  assert.equal(rgb565("#00ff00"), 0x07e0)
  assert.equal(rgb565("nonsense"), 0)
})

test("utf8Clip never splits a character", () => {
  const clipped = utf8Clip("aé€", 4) // a(1) é(2) €(3)
  assert.deepEqual([...clipped], [0x61, 0xc3, 0xa9])
})

const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]

/**
 * The answer the charm gives a battery ask, as the firmware writes one: the four status bytes, then
 * the extra behind its own length — the level, then the charger. Seven bytes, and a frame shorter
 * than that reads as no answer at all (`parseBattery`).
 */
const batteryAnswer = ({ percent, charging }) => [
  CHARM_VERSION,
  0,
  CharmOp.Battery,
  0,
  2,
  percent & 0xff,
  charging ? 1 : 0,
]

test("messages are laid out as the firmware reads them", () => {
  assert.deepEqual([...beginMessage(3)], [CHARM_VERSION, 1, 3])
  const image = new Uint8Array([1, 2, 3])
  const waiting = new Uint8Array([4, 5])
  const m = botMessage(2, { id: "ab", name: "N", accent: 0x1234, image, waiting })
  assert.deepEqual(
    [...m],
    [
      CHARM_VERSION,
      2,
      2,
      0x34,
      0x12,
      ...u32(3),
      ...u32(crc32(image)),
      ...u32(2),
      ...u32(crc32(waiting)),
      2,
      0x61,
      0x62,
      1,
      0x4e,
    ],
  )
  // A bot with no waiting picture announces none: a zero length and no CRC, which is what says so.
  const none = botMessage(0, { id: "a", name: "N", accent: 0, image, waiting: new Uint8Array() })
  assert.deepEqual(
    [...none.subarray(5, 21)],
    [...u32(3), ...u32(crc32(image)), ...u32(0), ...u32(0)],
  )
})

test("the pet's messages are laid out as the firmware reads them", () => {
  assert.deepEqual([...timeMessage(1795176000)], [CHARM_VERSION, 11, ...u32(1795176000)])

  const on = petSettingsMessage({
    enabled: true,
    petBotId: "nova",
    bedStart: 22,
    bedEnd: 7,
    utcOffsetMin: -300,
  })
  // -300 as a little-endian i16 is 0xfed4.
  assert.deepEqual([...on], [CHARM_VERSION, 7, 1, 22, 7, 0xd4, 0xfe, 4, 0x6e, 0x6f, 0x76, 0x61])
  assert.deepEqual(
    [
      ...petSettingsMessage({
        enabled: false,
        petBotId: "",
        bedStart: 22,
        bedEnd: 7,
        utcOffsetMin: 0,
      }),
    ],
    [CHARM_VERSION, 7, 0, 22, 7, 0, 0, 0],
  )
  // A pet with no bot, or a night that is not hours, never reaches the radio.
  assert.throws(
    () =>
      petSettingsMessage({ enabled: true, petBotId: "", bedStart: 22, bedEnd: 7, utcOffsetMin: 0 }),
    /Choose a bot to be the pet/,
  )
  assert.throws(
    () =>
      petSettingsMessage({
        enabled: true,
        petBotId: "nova",
        bedStart: 24,
        bedEnd: 7,
        utcOffsetMin: 0,
      }),
    /two hours of the day/,
  )

  assert.equal(charmMood("hungry"), 6)
  assert.equal(charmMood("asleep"), 9)
  const image = new Uint8Array([1, 2, 3])
  assert.deepEqual(
    [...poseMessage("hungry", image)],
    [CHARM_VERSION, 8, 6, 3, 0, 0, 0, ...u32(crc32(image))],
  )
  assert.deepEqual([...poseImageMessage("hungry")], [CHARM_VERSION, 9, 6])
  assert.deepEqual([...poseImageEndMessage("hungry")], [CHARM_VERSION, 10, 6])
})

test("pet mode is off until the sheet says otherwise, and off again when its bot goes", () => {
  const off = petSettingsFrom(undefined, ["nova"], 60)
  assert.deepEqual(off, {
    enabled: false,
    petBotId: "",
    bedStart: 22,
    bedEnd: 7,
    utcOffsetMin: 60,
  })
  assert.equal(petSettingsFrom({ enabled: true, botId: "nova" }, ["nova"], 0).enabled, true)
  // A pet whose bot has been deleted, or disabled out of the sync, cannot be sent.
  assert.equal(petSettingsFrom({ enabled: true, botId: "gone" }, ["nova"], 0).enabled, false)
  assert.equal(petSettingsFrom({ enabled: true, botId: "nova" }, [], 0).petBotId, "")
})

test("chunks carry their offset and fit the link", () => {
  const image = new Uint8Array(1000).map((_, i) => i & 0xff)
  const size = chunkSize(247)
  const chunks = [...imageChunks(image, size)]
  assert.ok(chunks.every((c) => c.length <= size))
  assert.deepEqual(joinedChunks(chunks), [...image])
  assert.equal(chunkSize(23), 20, "the whole ATT payload at the smallest MTU")
  assert.equal(chunkSize(1000), 512)
})

const answer = (code, op, needImage = false) =>
  parseStatus(new DataView(new Uint8Array([1, code, op, needImage ? 1 : 0]).buffer))

/** A charm in memory, following the firmware's sync session. */
function fakeCharm({
  corruptOnce = false,
  refuseCommit = false,
  corruptPoseOnce = false,
  refusePet = false,
  refuseClock = false,
  refuseWake = false,
  battery = { percent: 85, charging: false },
} = {}) {
  const held = new Map() // crc -> len
  let shown = []
  let pending = []
  let image = []
  let corrupted = !corruptOnce
  const imagesSent = []
  const pet = { enabled: false, petBotId: "", bedStart: 0, bedEnd: 0, utcOffsetMin: 0, clock: 0 }
  const wake = { doubleTap: true, quietSeconds: 15 }
  const poses = new Map() // mood -> crc
  let posePending = null
  let poseDamaged = !corruptPoseOnce
  const ops = []
  return {
    held,
    imagesSent,
    ops,
    pet,
    wake,
    poses,
    get shown() {
      return shown
    },
    link: {
      mtu: 185,
      async control(m) {
        const v = new DataView(m.buffer, m.byteOffset, m.byteLength)
        const op = m[1]
        ops.push(op)
        if (op === 0x0c) {
          if (refuseWake) return answer(2, op)
          wake.doubleTap = m[2] === 1
          wake.quietSeconds = m[3]
          return answer(0, op)
        }
        if (op === 0x0d) {
          // The status bytes and the level and charger behind their length, as the firmware answers.
          return parseStatus(new DataView(new Uint8Array(batteryAnswer(battery)).buffer))
        }
        if (op === 1) {
          pending = new Array(m[2])
          return answer(0, op)
        }
        if (op === 2) {
          const index = m[2]
          const len = v.getUint32(5, true)
          const crc = v.getUint32(9, true)
          const waitLen = v.getUint32(13, true)
          const waitCrc = v.getUint32(17, true)
          const idLen = m[21]
          const id = new TextDecoder().decode(m.subarray(22, 22 + idLen))
          const name = new TextDecoder().decode(m.subarray(23 + idLen, 23 + idLen + m[22 + idLen]))
          // The two pictures a bot announces, the carousel's and the one an alert draws. A zero
          // length announces none.
          const pictures = [
            { len, crc },
            { len: waitLen, crc: waitCrc },
          ].filter((picture) => picture.len > 0)
          pending[index] = { id, name, pictures }
          const missing = pictures.some((picture) => held.get(picture.crc) !== picture.len)
          return answer(0, op, missing)
        }
        if (op === 3) {
          image = []
          return answer(0, op)
        }
        if (op === 4) {
          const bot = pending[m[2]]
          const bytes = new Uint8Array(image)
          if (!corrupted) {
            corrupted = true
            bytes[0] ^= 0xff
          }
          // A picture is one of the two the bot announced: the charm knows it by length and CRC,
          // which is also what tells the two apart when they are the same size.
          const asked = bot.pictures.find(
            (picture) => picture.len === bytes.length && crc32(bytes) === picture.crc,
          )
          if (!asked) return answer(7, op, true)
          held.set(asked.crc, asked.len)
          imagesSent.push(bot.id)
          return answer(0, op)
        }
        if (op === 5) {
          if (refuseCommit) return answer(CharmCode.StorageFailed, op)
          shown = pending.map(({ id, name }) => ({ id, name }))
          return answer(0, op)
        }
        if (op === 6) return answer(0, op)
        // A charm on firmware from before pet mode knows none of the pet's ops, the clock included.
        if (refusePet && op >= CharmOp.PetSettings && op <= CharmOp.Time)
          return answer(CharmCode.BadMessage, op)
        if (op === 7) {
          const idLen = m[7]
          pet.enabled = m[2] === 1
          pet.bedStart = m[3]
          pet.bedEnd = m[4]
          pet.utcOffsetMin = v.getInt16(5, true)
          pet.petBotId = new TextDecoder().decode(m.subarray(8, 8 + idLen))
          return answer(0, op)
        }
        if (op === 8) {
          const mood = m[2]
          const len = v.getUint32(3, true)
          const crc = v.getUint32(7, true)
          posePending = { mood, len, crc }
          return answer(0, op, len > 0 && poses.get(mood) !== crc)
        }
        if (op === 9) {
          image = []
          return answer(0, op)
        }
        if (op === 10) {
          const mood = m[2]
          const bytes = new Uint8Array(image)
          if (!poseDamaged) {
            poseDamaged = true
            bytes[0] ^= 0xff
          }
          if (!posePending || posePending.mood !== mood) return answer(CharmCode.BadIndex, op)
          if (bytes.length !== posePending.len || crc32(bytes) !== posePending.crc)
            return answer(CharmCode.BadImage, op, true)
          poses.set(mood, posePending.crc)
          return answer(0, op)
        }
        if (op === 11) {
          // A clock the charm cannot believe, as `rtc::set` answers one from before 2020.
          if (refuseClock) return answer(CharmCode.BadMessage, op)
          pet.clock = v.getUint32(2, true)
          return answer(0, op)
        }
        return answer(CharmCode.BadMessage, op)
      },
      async data(chunk) {
        image.push(...chunk.subarray(4))
      },
    },
  }
}

const picture = (seed, n = 3000) => new Uint8Array(n).map((_, i) => (i * 7 + seed) & 0xff)

test("a sync sends every bot, then only what changed", async () => {
  const charm = fakeCharm()
  const bots = [
    { id: "nova", name: "Nova", accent: 1, image: picture(1), waiting: picture(5) },
    { id: "pixel", name: "Pixel", accent: 2, image: picture(2), waiting: picture(6) },
    { id: "plain", name: "Plain", accent: 3, image: new Uint8Array(), waiting: new Uint8Array() },
  ]
  const seen = []
  const first = await syncCharm(charm.link, bots, (p) => seen.push(p.done))
  // Two pictures a bot: the carousel's face and the one an alert draws. Plain has neither.
  assert.deepEqual(first, { done: 3, total: 3, sent: 4 })
  assert.deepEqual(seen, [0, 1, 2, 3])
  assert.deepEqual(
    charm.shown.map((b) => b.name),
    ["Nova", "Pixel", "Plain"],
  )

  const renamed = [
    { ...bots[1], name: "Pix" },
    bots[0],
    { ...bots[2], image: picture(9), waiting: picture(10) },
  ]
  const second = await syncCharm(charm.link, renamed)
  assert.equal(second.sent, 2, "the two pictures the plain bot just gained")
  assert.equal(charm.imagesSent.length, 6, "the rest the charm already held")
  assert.deepEqual(
    charm.shown.map((b) => b.name),
    ["Pix", "Nova", "Plain"],
  )
})

test("a bot's two pictures go over, and one the charm holds does not", async () => {
  const charm = fakeCharm()
  const nova = { id: "nova", name: "Nova", accent: 1, image: picture(1), waiting: picture(5) }
  const first = await syncCharm(charm.link, [nova])
  assert.equal(first.sent, 2, "the carousel's face and the one an alert draws")
  assert.equal(charm.held.size, 2)

  // The charm lost the carousel's face: its one bit sends both, and the one it holds is cheap.
  charm.held.delete(crc32(nova.image))
  const second = await syncCharm(charm.link, [nova])
  assert.equal(second.sent, 2, "an answer about either picture sends the pair")
  assert.ok(charm.held.has(crc32(nova.image)))
  assert.ok(charm.held.has(crc32(nova.waiting)))
})

test("a bot with no waiting picture announces one picture", async () => {
  const charm = fakeCharm()
  const result = await syncCharm(charm.link, [
    { id: "nova", name: "Nova", accent: 1, image: picture(1), waiting: new Uint8Array() },
  ])
  assert.equal(result.sent, 1)
  assert.equal(charm.held.size, 1)
})

const nova = { id: "nova", name: "Nova", accent: 1, image: picture(1), waiting: picture(5) }
const petOn = { enabled: true, petBotId: "nova", bedStart: 22, bedEnd: 7, utcOffsetMin: 120 }

test("pet mode lands after the bots' commit, its pictures before the toggle", async () => {
  const charm = fakeCharm()
  const poses = [
    { mood: "happy", image: picture(11, 900) },
    { mood: "hungry", image: picture(12, 900) },
  ]
  await syncCharm(charm.link, [nova], undefined, {
    pet: { settings: petOn, poses },
    now: 1795176000 * 1000,
  })
  assert.equal(charm.pet.enabled, true)
  assert.equal(charm.pet.petBotId, "nova")
  assert.equal(charm.pet.bedStart, 22)
  assert.equal(charm.pet.utcOffsetMin, 120)
  assert.equal(charm.pet.clock, 1795176000)
  assert.deepEqual([...charm.poses.keys()], [0, 6])
  assert.equal(charm.shown.length, 1)
  // The bots' commit lands before the pet's toggle, so an older charm still takes its bots.
  assert.ok(charm.ops.indexOf(5) < charm.ops.indexOf(7))
  assert.equal(charm.ops.at(-1), 7)

  // Nothing the charm already holds goes over again, the pet's pictures included.
  const before = charm.imagesSent.length
  await syncCharm(charm.link, [nova], undefined, {
    pet: { settings: petOn, poses },
    now: 1795176000 * 1000,
  })
  assert.equal(charm.imagesSent.length, before)
  assert.equal(charm.poses.size, 2)
})

test("a charm with no pet mode still keeps the bots, and says so", async () => {
  const charm = fakeCharm({ refusePet: true })
  const result = await syncCharm(charm.link, [nova], undefined, {
    pet: { settings: petOn, poses: [{ mood: "hungry", image: picture(12, 900) }] },
    now: 1795176000 * 1000,
  })
  assert.equal(result.petRefused, true)
  assert.deepEqual(
    charm.shown.map((b) => b.name),
    ["Nova"],
  )
  assert.equal(charm.pet.enabled, false)
})

test("pet mode off sends the toggle and no pictures", async () => {
  const charm = fakeCharm()
  await syncCharm(charm.link, [nova], undefined, {
    pet: {
      settings: { ...petOn, enabled: false },
      poses: [{ mood: "hungry", image: picture(12, 900) }],
    },
    now: 1795176000 * 1000,
  })
  assert.equal(charm.pet.enabled, false)
  assert.equal(charm.poses.size, 0)
  // The clock still goes over: the phone is the charm's only source of time.
  assert.equal(charm.pet.clock, 1795176000)
})

test("sendClock answers whether the charm kept the time, and a refusal is not an error", async () => {
  const writes = []
  const linkAnswering = (code) => ({
    mtu: 23,
    async control(message) {
      writes.push([...message])
      return answer(code, message[1])
    },
    async data() {},
  })

  assert.equal(await sendClock(linkAnswering(CharmCode.Ok), 1795176000000), true)
  assert.deepEqual(writes.at(-1), [CHARM_VERSION, 11, ...u32(1795176000)])
  // A refusal is an answer rather than an error, since a firmware older than the op has never heard
  // of it.
  assert.equal(await sendClock(linkAnswering(CharmCode.BadMessage), 1795176000000), false)
  assert.equal(writes.length, 2)
})

test("a link is opened, handed the clock, then the op, and closed whatever either of them did", async () => {
  const seen = []
  const session = (code) => ({
    mtu: 23,
    async control(message) {
      seen.push(message[1])
      return answer(code, message[1])
    },
    async data() {},
    async close() {
      seen.push("closed")
    },
  })
  const opened = (code) => async () => session(code)

  // The clock first, then the op the link was opened for, then the close.
  await withLink(opened(CharmCode.Ok), async (link) => {
    await link.control(new Uint8Array([1, 13]))
    seen.push("op")
  }, { now: 1795176000000 })
  assert.deepEqual(seen, [CharmOp.Time, 13, "op", "closed"])

  // A clock the charm refuses is not the errand's failure: the op still runs, and the link still closes.
  seen.length = 0
  await withLink(opened(CharmCode.BadMessage), async () => seen.push("op"), { now: 1795176000000 })
  assert.deepEqual(seen, [CharmOp.Time, "op", "closed"])

  // An op that throws closes the link on the way out.
  seen.length = 0
  await assert.rejects(
    withLink(opened(CharmCode.Ok), async () => {
      throw new Error("the charm stopped answering")
    }, { now: 1795176000000 }),
    /stopped answering/,
  )
  assert.deepEqual(seen, [CharmOp.Time, "closed"])
})

test("a clock the charm kept is not written again by the next link in the same errand", async () => {
  const at = 1795176000000
  const writes = []
  const open = async () => ({
    mtu: 23,
    async control(message) {
      writes.push(message[1])
      return answer(CharmCode.Ok, message[1])
    },
    async data() {},
    async close() {},
  })
  const clock = { at: Number.NEGATIVE_INFINITY }

  // A sync's battery read, a log's pages and two update polls: one clock, not four.
  for (const step of [0, 1_000, 20_000, 22_000])
    await withLink(open, async () => {}, { now: at + step, clock })
  assert.deepEqual(writes, [CharmOp.Time])
  assert.equal(clock.at, at)

  // Past the window, the next link writes it again.
  await withLink(open, async () => {}, { now: at + CLOCK_TRUSTED_MS + 1, clock })
  assert.deepEqual(writes, [CharmOp.Time, CharmOp.Time])

  // A clock the charm refused starts no window: the next link tries it again, since a phone's clock
  // that could not be believed may have been mended in between.
  const refused = []
  const refusing = async () => ({
    mtu: 23,
    async control(message) {
      refused.push(message[1])
      return answer(CharmCode.BadMessage, message[1])
    },
    async data() {},
    async close() {},
  })
  const remembered = { at: Number.NEGATIVE_INFINITY }
  await withLink(refusing, async () => {}, { now: at, clock: remembered })
  await withLink(refusing, async () => {}, { now: at + 1, clock: remembered })
  assert.deepEqual(refused, [CharmOp.Time, CharmOp.Time])
  assert.equal(remembered.at, Number.NEGATIVE_INFINITY)
})

test("a charm that refuses the clock is never given the pet settings", async () => {
  const charm = fakeCharm({ refuseClock: true })
  const result = await syncCharm(charm.link, [nova], undefined, {
    pet: { settings: petOn, poses: [{ mood: "hungry", image: picture(12, 900) }] },
    now: 1795176000000,
  })
  // The meters would never move, so the pet stays as it was and the page is told, which is what a
  // charm without pet mode at all gets.
  assert.equal(result.petRefused, true)
  assert.equal(charm.pet.enabled, false)
  assert.equal(charm.pet.clock, 0)
  assert.equal(charm.poses.size, 0)
  // The phone's own clock was sane, so this refusal is not the clock's: it is a charm that does not
  // know the pet's ops, and the page says so.
  assert.ok(!result.petClockRefused)
})

test("a phone whose own clock reads before 2020 says the clock kept the pet off", async () => {
  const charm = fakeCharm()
  const result = await syncCharm(charm.link, [nova], undefined, {
    pet: { settings: petOn, poses: [{ mood: "hungry", image: picture(12, 900) }] },
    // 1970-01-12, as a phone whose date was never set reads.
    now: 1_000_000,
  })
  assert.equal(result.petRefused, true)
  assert.equal(result.petClockRefused, true)
  assert.equal(charm.pet.enabled, false)
  // The charm is not even sent a time it would refuse, so nothing of the pet reaches it.
  assert.ok(!charm.ops.includes(CharmOp.Time))
  assert.ok(!charm.ops.includes(CharmOp.PetSettings))
})

test("a damaged pet picture is sent again", async () => {
  const charm = fakeCharm({ corruptPoseOnce: true })
  await syncCharm(charm.link, [nova], undefined, {
    pet: { settings: petOn, poses: [{ mood: "hungry", image: picture(12, 900) }] },
    now: 1795176000 * 1000,
  })
  assert.equal(charm.poses.size, 1)
  assert.equal(charm.shown.length, 1)
})

test("a damaged picture is sent again", async () => {
  const charm = fakeCharm({ corruptOnce: true })
  const result = await syncCharm(charm.link, [
    { id: "nova", name: "Nova", accent: 1, image: picture(1), waiting: picture(5) },
  ])
  assert.equal(result.sent, 2)
  assert.equal(charm.shown.length, 1)
})

test("a refusal throws in words and leaves the charm's list alone", async () => {
  const charm = fakeCharm({ refuseCommit: true })
  await assert.rejects(
    syncCharm(charm.link, [
      { id: "nova", name: "Nova", accent: 1, image: picture(1), waiting: picture(5) },
    ]),
    (error) => error instanceof CharmRefused && /storage/.test(error.message),
  )
  assert.deepEqual(charm.shown, [])
})

/** A bot as the catalogue carries it: a name, an accent and its two pictures. */
const charmed = (id, name, seed) => ({
  id,
  name,
  accent: seed,
  image: picture(seed),
  waiting: picture(seed + 10),
})

test("the sync announces the one bot, and it is the takes bot", async () => {
  const { syncSources } = await import("../src/lib/charm-sync.ts")
  const { takeBotOf } = await import("../src/lib/takes.ts")
  const charm = fakeCharm()
  const bots = [
    charmed("nova", "Nova", 1),
    charmed("pixel", "Pixel", 2),
    charmed("plain", "Plain", 3),
  ]
  // Three bots on the phone, and the pick names the middle one: the charm is handed that one alone.
  const takes = takeBotOf(
    bots.map((bot) => ({ id: bot.id })),
    { activeProfileId: "nova", takeBotId: "pixel" },
  )
  const done = await syncCharm(
    charm.link,
    syncSources(bots.find((bot) => bot.id === takes.id)),
  )
  assert.deepEqual(done, { done: 1, total: 1, sent: 2 }, "one bot, and its two pictures")
  assert.deepEqual(
    charm.shown.map((bot) => bot.name),
    ["Pixel"],
    "the charm holds the takes bot and no other",
  )
})

test("a pick whose bot has gone falls back to the synced one, and the charm still gets a bot", async () => {
  const { syncSources } = await import("../src/lib/charm-sync.ts")
  const { takeBotOf } = await import("../src/lib/takes.ts")
  const charm = fakeCharm()
  const bots = [charmed("nova", "Nova", 1), charmed("pixel", "Pixel", 2)]
  const takes = takeBotOf(
    bots.map((bot) => ({ id: bot.id })),
    { activeProfileId: "pixel", takeBotId: "gone" },
  )
  assert.equal(takes.id, "pixel", "a pick that has gone falls back to the bot in focus")
  await syncCharm(
    charm.link,
    syncSources(bots.find((bot) => bot.id === takes.id)),
  )
  assert.deepEqual(
    charm.shown.map((bot) => bot.name),
    ["Pixel"],
    "the fallback is what the charm draws",
  )
})

test("a sync with no bot is refused before a frame goes over", async () => {
  const { syncSources } = await import("../src/lib/charm-sync.ts")
  const charm = fakeCharm()
  await assert.rejects(syncCharm(charm.link, syncSources(undefined)), /one bot/)
  await assert.rejects(syncCharm(charm.link, []), /one bot/)
  assert.deepEqual(charm.ops, [], "nothing reached the radio")
  assert.deepEqual(charm.shown, [], "and the charm keeps the bot it had")
})

test("a picture too big for the charm never reaches the radio", () => {
  const big = new Uint8Array(CHARM_MAX_IMAGE_BYTES + 1)
  const bot = { id: "nova", name: "Nova", accent: 1 }
  assert.throws(
    () => checkBots([{ ...bot, image: big, waiting: new Uint8Array() }]),
    /Nova's picture is too big for the charm/,
  )
  assert.throws(
    () => checkBots([{ ...bot, image: new Uint8Array(), waiting: big }]),
    /Nova's waiting picture is too big for the charm/,
  )
  checkBots([{ ...bot, image: new Uint8Array(0), waiting: new Uint8Array(0) }])
})

test("the charm's row says whether it is paired and when it last synced", async () => {
  const { charmSubtitle } = await import("../src/lib/charm-words.ts")
  const now = Date.UTC(2026, 10, 20, 12)
  assert.equal(charmSubtitle(null, now), "Not paired")
  assert.equal(charmSubtitle({ name: "Gots Charm" }, now), "Gots Charm · Never synced")
  assert.equal(
    charmSubtitle({ name: "Gots Charm", syncedAt: now - 10_000 }, now),
    "Gots Charm · Synced just now",
  )
  assert.equal(
    charmSubtitle({ name: "Gots Charm", syncedAt: now - 5 * 60_000 }, now),
    "Gots Charm · Synced 5 min ago",
  )
  assert.equal(
    charmSubtitle({ name: "Gots Charm", syncedAt: now - 3 * 3_600_000 }, now),
    "Gots Charm · Synced 3 h ago",
  )
})

test("the pet row says the pet is the one bot on the charm", async () => {
  const { petSubtitle } = await import("../src/lib/charm-words.ts")
  assert.equal(petSubtitle(false), "Your bot only, as it is now")
  assert.equal(petSubtitle(false, "Nova"), "Your bot only, as it is now")
  assert.equal(petSubtitle(true), "No bot on the charm yet")
  assert.equal(petSubtitle(true, "Nova"), "Lives on the charm")
})

/**
 * The network block, as the firmware's `docs/PROTOCOL.md` writes it: one control write per ask, the
 * four-byte answers, and the two asks whose answer carries `[extraLen][extra]`. These literals are
 * the document's, not the app's.
 */
test("an update's status is one op with no payload", () => {
  assert.equal(CharmOp.UpdateStatus, 0x35)
  assert.deepEqual([...updateStatusMessage()], [CHARM_VERSION, CharmOp.UpdateStatus])
})

const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** An `UpdateStatus` answer: the head, the extra's three bytes, and nothing else. */
const updateAnswer = ({ state, percent, reason }) =>
  new Uint8Array([CHARM_VERSION, 0, CharmOp.UpdateStatus, 0, 3, state, percent, reason])

test("an UpdateStatus answer reads the state, the percent and the reason", () => {
  assert.deepEqual(parseUpdateStatus(viewOf(updateAnswer({ state: 1, percent: 42, reason: 0 }))), {
    state: 1,
    percent: 42,
    reason: 0,
  })
  assert.deepEqual(parseUpdateStatus(viewOf(updateAnswer({ state: 3, percent: 0, reason: 3 }))), {
    state: 3,
    percent: 0,
    reason: 3,
  })
  const full = updateAnswer({ state: 2, percent: 100, reason: 0 })
  for (let at = 0; at < full.length; at++)
    assert.equal(parseUpdateStatus(viewOf(full.subarray(0, at))), null, `cut at ${at}`)
  // An extra that is shorter than the three bytes the answer is made of is no answer.
  assert.equal(
    parseUpdateStatus(viewOf(new Uint8Array([CHARM_VERSION, 0, CharmOp.UpdateStatus, 0, 2, 1, 2]))),
    null,
  )
  // And another op's answer is never read as this one.
  assert.equal(
    parseUpdateStatus(viewOf(new Uint8Array([CHARM_VERSION, 0, CharmOp.Battery, 0, 2, 85, 1]))),
    null,
  )
})

test("the update's lines are the charm's own state in words", async () => {
  const { updateWords } = await import("../src/lib/charm-words.ts")
  assert.equal(updateWords(null), "No update running")
  assert.equal(
    updateWords({ state: CharmUpdateState.Downloading, percent: 42, reason: 0 }),
    "Downloading… 42%",
  )
  assert.equal(updateWords({ state: 2, percent: 100, reason: 0 }), "Ready: the charm is restarting")
  assert.equal(
    updateWords({ state: 3, percent: 0, reason: 3 }),
    "Update failed: the image didn't match its SHA-256",
  )
  // 7 is the charm refusing an image built for the other kind of board, and one that states no kind:
  // the reader is told which, rather than "the charm didn't say why".
  assert.equal(CharmUpdateReason.WrongScheme, 7)
  assert.equal(
    updateWords({ state: 3, percent: 0, reason: CharmUpdateReason.WrongScheme }),
    "Update failed: that image was built for a different kind of charm",
  )
})

test("a busy charm says so in words", () => {
  assert.match(codeWords(CharmCode.Busy), /busy/)
})

test("the glass's messages are laid out as the firmware reads them", () => {
  assert.deepEqual([...wakeMessage({ doubleTap: true, quietSeconds: 60 })], [CHARM_VERSION, 0x0c, 1, 60])
  assert.deepEqual([...wakeMessage({ doubleTap: false, quietSeconds: 15 })], [CHARM_VERSION, 0x0c, 0, 15])
  // A window the charm does not run is refused here, before it reaches the radio.
  assert.throws(() => wakeMessage({ doubleTap: true, quietSeconds: 20 }))
  assert.deepEqual([...batteryMessage()], [CHARM_VERSION, 0x0d])
})

test("the battery answer is a level and a charger, and an unread one is unknown", () => {
  const bytes = (list) => new DataView(new Uint8Array(list).buffer)
  // The fake charm answers what the firmware does, so the parser is read against the same shape.
  assert.deepEqual(parseBattery(bytes(batteryAnswer({ percent: 85, charging: true }))), {
    percent: 85,
    charging: true,
  })
  // Two bytes of extra behind a length, as the network's report is: the level, then the charger.
  assert.deepEqual(parseBattery(bytes([CHARM_VERSION, 0, 0x0d, 0, 2, 85, 1])), { percent: 85, charging: true })
  assert.deepEqual(parseBattery(bytes([CHARM_VERSION, 0, 0x0d, 0, 2, 85, 0])), { percent: 85, charging: false })
  // A four-byte answer is a charm that never heard the op; -1 is a charm that could not read itself,
  // which is unknown rather than empty and is kept so the row can say so.
  assert.equal(parseBattery(bytes([CHARM_VERSION, 0, 0x0d, 0])), null)
  assert.equal(parseBattery(bytes([CHARM_VERSION, 0, 0x0d, 0, 3, 85, 1, 0])), null)
  assert.equal(parseBattery(bytes([CHARM_VERSION, 0, 0x20, 0, 2, 85, 1])), null)
  assert.deepEqual(parseBattery(bytes([CHARM_VERSION, 0, 0x0d, 0, 2, 0xff, 0])), {
    percent: -1,
    charging: false,
  })
})

test("an old charm's refusal is said in words a reader can act on", () => {
  // A charm whose firmware predates the op answers BadMessage to every op it never heard of.
  assert.match(refusalWords(CharmCode.BadMessage), /older than the app/)
})

test("the battery ask is one op with no payload", () => {
  assert.deepEqual([...batteryMessage()], [CHARM_VERSION, 0x0d])
})

test("a stored choice the charm could not have is put back to the defaults", () => {
  assert.deepEqual(charmWakeOf(undefined), { doubleTap: true, quietSeconds: 15 })
  assert.deepEqual(charmWakeOf({ doubleTap: false, quietSeconds: 60 }), {
    doubleTap: false,
    quietSeconds: 60,
  })
  // A window outside the three, or a field that is not a boolean, is no choice at all.
  assert.deepEqual(charmWakeOf({ quietSeconds: 20 }), { doubleTap: true, quietSeconds: 15 })
  assert.deepEqual(charmWakeOf({ doubleTap: false, quietSeconds: "60" }), {
    doubleTap: false,
    quietSeconds: 15,
  })
})

test("the battery row's words keep unknown apart from empty, and show the reading's age", () => {
  const now = 1_800_000_000_000
  assert.equal(batteryWords(undefined, now), "Not read yet")
  assert.equal(batteryWords({ percent: -1, charging: false, at: now }, now), "Unknown")
  assert.equal(batteryWords({ percent: 0, charging: false, at: now }, now), "0% · just now")
  assert.equal(
    batteryWords({ percent: 82, charging: true, at: now - 5 * 60_000 }, now),
    "82% · Charging · 5 min ago",
  )
})
