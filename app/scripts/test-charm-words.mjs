/**
 * The Firmware row's words, on their own: a version that cannot be compared says so rather than
 * "up to date", and a charm that never answered is not a charm that had nothing to say.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  batteryWords,
  chargeBlocks,
  firmwareDoneWords,
  firmwareOffers,
  firmwareWords,
  readFailed,
  readValue,
  refusalWords,
  TAKES_TITLE,
} from "../src/lib/charm-words.ts"
import { compareVersions } from "../src/lib/version-compare.ts"
import { CharmCode } from "../src/lib/charm-protocol.ts"

test("a read that failed keeps what an earlier one found", () => {
  const found = { state: "read", value: { online: true } }
  assert.deepEqual(readValue(found), { online: true })
  assert.deepEqual(
    readFailed(found),
    { state: "failed", last: { online: true } },
    "away is not amnesia",
  )
  assert.deepEqual(
    readFailed({ state: "reading" }),
    { state: "failed" },
    "and nothing is kept when nothing was read",
  )
  assert.equal(readValue({ state: "failed" }), undefined, "a failed read with nothing behind it")
})

test("a prerelease is ordered below its release, and a name that isn't a version can't be compared", () => {
  assert.equal(compareVersions("0.1.0", "0.2.0"), -1)
  assert.equal(compareVersions("0.9.0", "0.10.0"), -1, "compared as numbers, not text")
  assert.equal(compareVersions("0.2.0", "0.2.0"), 0)
  // The beta firmware answers `0.1.0-beta`, and it is older than the release it leads to.
  assert.equal(compareVersions("0.1.0-beta", "0.1.0"), -1)
  assert.equal(compareVersions("0.1.0", "0.1.0-beta"), 1)
  assert.equal(compareVersions("0.1.0-beta.2", "0.1.0-beta.10"), -1, "compared as numbers")
  assert.equal(compareVersions("0.1.0-beta", "0.1.0-beta"), 0)
  // A fourth part and a name that is not a version are builds nobody's publish wrote: no comparison.
  assert.equal(compareVersions("0.1.0.9", "0.1.0"), null)
  assert.equal(compareVersions("latest", "0.1.0"), null)

  const running = { state: "says", version: "0.2.0-beta" }
  assert.equal(firmwareOffers({ running, published: "0.2.0", answered: true }), true)
  assert.equal(
    firmwareWords({ running, published: "0.2.0", answered: true }),
    "Charm 0.2.0-beta · 0.2.0 available",
  )
  assert.equal(
    firmwareWords({ running, published: "0.2.0-beta", answered: true }),
    "Charm 0.2.0-beta · up to date",
  )
  assert.equal(
    firmwareWords({
      running: { state: "says", version: "0.1.0" },
      published: "0.1.0.9",
      answered: true,
    }),
    "Charm 0.1.0 · can't tell if 0.1.0.9 is newer",
  )
})

test("a link that never opened is not a charm that had nothing to say", () => {
  assert.equal(
    firmwareWords({
      running: { state: "unreachable" },
      published: "0.2.0",
      answered: true,
    }),
    "0.2.0 published · couldn't reach the charm",
  )
  assert.equal(
    firmwareWords({ running: { state: "reading" }, published: "0.2.0", answered: true }),
    "0.2.0 published · the charm didn't say",
    "not read yet is still its own answer",
  )
  assert.equal(
    firmwareWords({ running: { state: "too-old" }, published: "0.2.0", answered: true }),
    "This charm can't say which version it runs — the first update is by cable",
    "and a firmware too old to say is said in the row's own words",
  )
})

test("the offer's gate is SwitchBot's rule: below 20% off the charger shuts it, and nothing else does", () => {
  assert.equal(chargeBlocks(undefined), false, "no answer is no fact")
  assert.equal(chargeBlocks({ percent: -1, charging: false }), false, "an unreadable charge is not empty")
  assert.equal(chargeBlocks({ percent: 19, charging: false }), true, "under 20, off the charger")
  assert.equal(chargeBlocks({ percent: 20, charging: false }), false, "the rule is below 20, not at it")
  assert.equal(chargeBlocks({ percent: 19, charging: true }), false, "the charger opens it at any level")
  assert.equal(chargeBlocks({ percent: 0, charging: false }), true, "an empty charm, too")
})

test("the offer's reading has no age to say: the level and the charger alone", () => {
  assert.equal(batteryWords({ percent: 12, charging: true }), "12% · Charging")
})

test("the end reads the change it made, and a walk whose start went unread still made one", () => {
  // Both builds where both were read: the change is what the reader is told.
  assert.equal(firmwareDoneWords("0.1.0", "0.2.1"), "Updated to 0.2.1 from 0.1.0.")
  // A charm that could not say its starting build: the walk landed a build, and the sentence says
  // so without a `from` clause it never read.
  assert.equal(firmwareDoneWords(null, "0.2.2"), "Updated to 0.2.2.")
  // Only a walk that provably landed on the build it began on says one build.
  assert.equal(firmwareDoneWords("0.2.1", "0.2.1"), "The charm runs 0.2.1.")
})

test("the battery's age is said where the reading has one, and only then", () => {
  const now = Date.parse("2026-03-03T12:00:00Z")
  assert.equal(
    batteryWords({ percent: 50, charging: false, at: now - 120_000 }, now),
    "50% · 2 min ago",
    "the page's reading carries when the charm gave it",
  )
  assert.equal(
    batteryWords({ percent: 50, charging: false }),
    "50%",
    "the offer's own ask is the level and the charger alone",
  )
  assert.equal(batteryWords(undefined), "Not read yet", "an ask nobody has made")
  assert.equal(batteryWords({ percent: -1, charging: false }), "Unknown", "not 0%, and not a reading")
})

test("the charm's reader-facing sentences live together, and one refusal serves every row", () => {
  // A firmware older than the app is one sentence, and a row adds only its own next step to it.
  const plain = refusalWords(CharmCode.BadMessage)
  assert.equal(plain, "This charm's firmware is older than the app — update it")
  assert.equal(
    refusalWords(CharmCode.BadMessage, ", then try again"),
    `${plain}, then try again`,
    "the tail is the row's, the sentence is the page's",
  )
  // A code that is not that one is the charm's own words, tail or no tail.
  assert.equal(
    refusalWords(CharmCode.StorageFailed, ", then try again"),
    "The charm's storage is full or failing",
  )
})

test("the charm's one bot is the Takes row, and never the old word", () => {
  // The noun is about the capture, not the bot: a take may become a to-do, a note or a research
  // mission, so the row names what the bot reads rather than what it is.
  assert.equal(TAKES_TITLE, "Takes")
})
