/**
 * A list of bots under the hosts that serve them (ADR 0249's rule for a picker, ADR 0253): one group
 * and no heading where one host serves them all, else one heading per host.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { botGroups } from "../src/lib/bot-groups.ts"

const bot = (id, baseUrl, name = "Hermes", hostId = undefined) => ({ id, baseUrl, name, hostId })

test("one host is no heading at all: the list draws as it always did", () => {
  const bots = [
    bot("a", "https://hermes.domain.com/v1"),
    bot("b", "https://hermes.domain.com/p/work/v1"),
  ]
  assert.deepEqual(
    botGroups(bots).map((group) => ({ label: group.label, ids: group.bots.map((one) => one.id) })),
    [{ label: undefined, ids: ["a", "b"] }],
    "one host says nothing over the rows, which is what a device with one host reads",
  )
})

test("two hosts head their own rows, and the rows keep the order they came in", () => {
  const bots = [
    bot("a", "https://hermes.alpha.test/v1"),
    bot("b", "https://hermes.example.test/v1"),
    bot("c", "https://hermes.alpha.test/p/work/v1"),
  ]
  assert.deepEqual(
    botGroups(bots).map((group) => ({ label: group.label, ids: group.bots.map((one) => one.id) })),
    [
      { label: "alpha", ids: ["a", "c"] },
      { label: "example", ids: ["b"] },
    ],
    "the hosts by name, each row under the host it answers at",
  )
})

test("a bot no host is known for stands after the hosts, under no heading", () => {
  const bots = [
    bot("a", ""),
    bot("b", "https://hermes.alpha.test/v1"),
    bot("c", "https://hermes.example.test/v1"),
  ]
  assert.deepEqual(
    botGroups(bots).map((group) => ({ label: group.label, ids: group.bots.map((one) => one.id) })),
    [
      { label: "alpha", ids: ["b"] },
      { label: "example", ids: ["c"] },
      { label: undefined, ids: ["a"] },
    ],
  )
})

test("a registry host id is the host, even where two bots share an address", () => {
  const bots = [
    bot("a", "https://one.test/v1", "Hermes", "h-one"),
    bot("b", "https://two.test/v1", "Hermes", "h-two"),
  ]
  assert.deepEqual(
    botGroups(bots).map((group) => group.label),
    ["one", "two"],
  )
})

test("no bots is no groups", () => {
  assert.deepEqual(botGroups([]), [])
})
