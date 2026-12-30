/**
 * What a bot is called, and how its list runs: its own name, with no host beside it (ADR 0258) — the
 * host a list says once, as a heading over its rows, is `scripts/test-bot-groups.mjs`'s rule.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  botHost,
  botName,
  botsByName,
  byBotName,
  hostAgainst,
  hostOf,
} from "../src/lib/bot-name.ts"

const bot = (id, baseUrl, name = "Hermes") => ({ id, baseUrl, name })

test("a bot is called by its own name, whatever host it answers at", () => {
  const pair = [
    bot("a", "https://one.example.com/v1", "Studio"),
    bot("b", "https://two.example.com/v1", "Studio"),
  ]
  assert.deepEqual(
    pair.map((one) => botName(one)),
    ["Studio", "Studio"],
    "two namesakes read alike, since the name is the whole of what a bot is called",
  )
  assert.equal(botName(bot("c", "", "   ")), "Bot", "a bot with no name at all is still a bot")
  assert.equal(
    botName(bot("d", "https://hermes.domain.com/v1", "  Notes  ")),
    "Notes",
    "the name its host sealed, with the room it typed around it taken off",
  )
})

test("a host is read off a bot's address, whatever scheme, path or port it carries", () => {
  assert.equal(hostOf("https://hermes.domain.com/v1"), "hermes.domain.com")
  assert.equal(hostOf("http://localhost:8642/v1"), "localhost:8642")
  assert.equal(hostOf("hermes.domain.com:8642/v1"), "hermes.domain.com:8642")
  assert.equal(hostOf(""), "")
})

test("a heading names its host by its first label, and by more where two wear one", () => {
  assert.equal(hostAgainst("alpha.example.com", []), "alpha", "nobody to tell it from, so its name")
  assert.deepEqual(
    [
      hostAgainst("hermes.domain.co.uk", ["hermes.domain.com"]),
      hostAgainst("hermes.domain.com", ["hermes.domain.co.uk"]),
    ],
    ["domain.co", "domain"],
    "one short name worn twice falls back to the domain part",
  )
  assert.deepEqual(
    [
      hostAgainst("hermes.domain.com", ["hermes.domain.co"]),
      hostAgainst("hermes.domain.co", ["hermes.domain.com"]),
    ],
    ["hermes.domain.com", "hermes.domain.co"],
    "domain parts that collide too fall back to the whole host",
  )
  assert.deepEqual(
    [hostAgainst("localhost:8642", ["localhost:8643"]), hostAgainst("localhost:8643", [])],
    ["localhost:8642", "localhost:8643"],
    "a bare host and an address are their whole selves, the port included",
  )
})

test("a list of bots runs by the name it says, case-blind and numeric, ties by id", () => {
  const bots = [
    bot("c", "https://three.example.com/v1", "zulu"),
    bot("d", "https://four.example.com/v1", "session 10"),
    bot("a", "https://one.example.com/v1", "Alpha"),
    bot("b", "https://two.example.com/v1", "session 9"),
  ]
  assert.deepEqual(
    [...bots].sort(byBotName).map((one) => one.id),
    ["a", "b", "d", "c"],
    "a number reads as a number, and the case of a name changes nothing",
  )
  const twins = [bot("z", "https://one.example.com/v1"), bot("a", "https://two.example.com/v1")]
  assert.deepEqual(
    [...twins].sort(byBotName).map((one) => one.id),
    ["a", "z"],
    "rows that read alike keep one order between them, so no list flickers",
  )
})

test("a whole list comes back in that order, and the list it was read from is untouched", () => {
  const bots = [
    bot("c", "https://three.example.com/v1", "zulu"),
    bot("a", "https://one.example.com/v1", "Alpha"),
    bot("b", "https://two.example.com/v1", "beta"),
  ]
  assert.deepEqual(
    botsByName(bots).map((one) => one.id),
    ["a", "b", "c"],
  )
  assert.deepEqual(
    bots.map((one) => one.id),
    ["c", "a", "b"],
    "the array handed in is not the one sorted, since a query's own array would not survive it",
  )
})

test("the host a page shows under a name is the one a namesake makes worth saying", () => {
  const pair = [
    bot("a", "https://hermes.domain.co.uk/v1"),
    bot("b", "https://hermes.domain.com/v1"),
  ]
  assert.equal(botHost(pair[0], pair), "domain.co", "the ladder's name for the host")
  const alone = [bot("a", "https://hermes.domain.com/v1", "Studio")]
  assert.equal(botHost(alone[0], alone), undefined, "a name nobody shares needs no host under it")
  const unlinked = bot("b", "", "Notes")
  assert.equal(botHost(unlinked, [unlinked]), undefined, "a bot with no server has no host to show")
  const twins = [bot("a", "https://hermes.domain.com/v1"), bot("b", "https://hermes.domain.com/v1")]
  assert.equal(
    botHost(twins[0], twins),
    undefined,
    "two of one name on one host are told apart by nothing, so nothing is said",
  )
})
