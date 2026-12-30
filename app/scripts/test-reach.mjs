/**
 * The reach layer (`src/lib/reach.ts`, ADR 0291): a device with no network is told apart from a host
 * that did not answer, a read that cannot be sent is not waited on, and the device's network coming
 * back is the one signal every held read hears.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  AWAY_HOLD_MS,
  NoNetwork,
  awayHolds,
  awaySince,
  deviceHasNoNetwork,
  forgetReach,
  mayAsk,
  noteAnswer,
  noteAway,
  noteDevice,
  onReconnect,
  reachFor,
  reachFrom,
  subscribeReach,
} from "../src/lib/reach.ts"
import { pluginRequest } from "../src/lib/plugin-request.ts"

const host = { baseUrl: "https://bot.example:8642/v1", apiKey: "k" }
const other = { baseUrl: "https://other.example:8642/v1", apiKey: "k" }

test.beforeEach(() => forgetReach())

test("the device's own network is decided before any host's answer", () => {
  assert.equal(reachFrom(true, false), "online")
  assert.equal(reachFrom(true, true), "host-offline")
  assert.equal(reachFrom(false, false), "device-offline")
  // A device that cannot reach anything says nothing about the host, so it never claims one is away.
  assert.equal(reachFrom(false, true), "device-offline")
})

test("a read is asked only of a device with a network and a host that is not away", () => {
  assert.equal(mayAsk("online"), true)
  assert.equal(mayAsk("host-offline"), false)
  assert.equal(mayAsk("device-offline"), false)
})

test("a host that stops answering is away, and its own address is what marks it", () => {
  noteAway(host)
  assert.equal(reachFor(host), "host-offline")
  assert.ok(awaySince(host), "the moment it stopped answering is kept")
  assert.equal(reachFor(other), "online", "and another host is not made away with it")

  noteAnswer(host)
  assert.equal(reachFor(host), "online")
})

test("the device going offline makes every host unreachable without marking any away", () => {
  noteDevice(false)
  assert.equal(deviceHasNoNetwork(), true)
  // The host is not marked away: it was never asked, so nothing is known about it.
  assert.equal(reachFor(host), "device-offline")
})

test("coming back online fires the reconnect signal once, and only on the edge", () => {
  let heard = 0
  const stop = onReconnect(() => {
    heard += 1
  })
  noteDevice(false)
  assert.equal(heard, 0)
  noteDevice(false)
  assert.equal(heard, 0, "the device saying the same thing again is no signal")
  noteDevice(true)
  assert.equal(heard, 1)
  noteDevice(true)
  assert.equal(heard, 1)
  noteDevice(false)
  noteDevice(true)
  assert.equal(heard, 2)
  stop()
  noteDevice(false)
  noteDevice(true)
  assert.equal(heard, 2, "a listener that stopped is not called")
})

test("coming back online forgets which hosts were away, so the reads are tried again", () => {
  noteAway(host)
  assert.equal(reachFor(host), "host-offline")
  noteDevice(false)
  noteDevice(true)
  assert.equal(reachFor(host), "online")
})

test("a host stood off is asked again once the hold is up, so one that came back is not lost", () => {
  assert.equal(awayHolds(undefined, 1_000), false, "a host that never failed is asked")
  assert.equal(awayHolds(1_000, 1_500), true)
  assert.equal(awayHolds(1_000, 1_000 + AWAY_HOLD_MS), false, "the hold is over")
  noteAway(host)
  assert.equal(reachFor(host), "host-offline", "the state itself stands until the host answers")
  assert.equal(awayHolds(awaySince(host), Date.now()), true)
})

test("every change to the reach is heard, and nothing else is", () => {
  let heard = 0
  const stop = subscribeReach(() => {
    heard += 1
  })
  noteAway(host)
  assert.equal(heard, 1)
  noteAway(host)
  assert.equal(heard, 1, "the same news twice is no change")
  noteAnswer(host)
  assert.equal(heard, 2)
  noteAnswer(host)
  assert.equal(heard, 2)
  stop()
  noteAway(host)
  assert.equal(heard, 2)
})

test("a request with no network to send it is refused at once, with the reader's words", async () => {
  noteDevice(false)
  const started = Date.now()
  const asked = pluginRequest(host, "/info")
  await assert.rejects(asked, (error) => {
    assert.ok(error instanceof NoNetwork)
    assert.equal(error.message, "You’re offline.")
    return true
  })
  assert.ok(Date.now() - started < 1000, "the read was not waited out")
  assert.equal(reachFor(host), "device-offline", "and the host is not blamed for it")
})
