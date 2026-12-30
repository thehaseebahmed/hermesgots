/**
 * A settings list of bots under the hosts that serve them: hosts A–Z, each host's bots A–Z, one
 * group with no heading where one host serves them all.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { botHostGroups } from "../src/lib/bot-host-groups.ts"

const bot = (name, baseUrl) => ({ name, baseUrl })

test("bots group under their host, hosts A–Z and bots A–Z", () => {
  const groups = botHostGroups([
    bot("Zed", "https://two.example/v1"),
    bot("Scout", "https://one.example/v1"),
    bot("Hermes", "https://two.example/v1"),
    bot("Ada", "https://one.example/v1"),
  ])
  assert.deepEqual(
    groups.map((group) => ({
      host: group.host,
      bots: group.bots.map((one) => one.name),
    })),
    [
      { host: "one.example", bots: ["Ada", "Scout"] },
      { host: "two.example", bots: ["Hermes", "Zed"] },
    ],
  )
})

test("a profile route shares its host's group", () => {
  const groups = botHostGroups([
    bot("A", "https://one.example/p/alpha/v1"),
    bot("B", "https://one.example/p/beta/v1"),
  ])
  assert.deepEqual(
    groups.map((group) => group.host),
    ["one.example"],
  )
  assert.deepEqual(
    groups[0].bots.map((one) => one.name),
    ["A", "B"],
  )
})

test("an empty list has no groups", () => {
  assert.deepEqual(botHostGroups([]), [])
})
