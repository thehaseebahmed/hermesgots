import assert from "node:assert/strict"
import { test } from "node:test"
import { seatingBots, seats } from "../src/lib/rooms.ts"

const bot = (id, hermesProfile, baseUrl = "https://a.example/v1", extra = {}) => ({
  id,
  name: id,
  baseUrl,
  hermesProfile,
  ...extra,
})
const room = (profileId, members) => ({
  id: "r1",
  profileId,
  hermesSessionId: "r1",
  title: "",
  createdAt: 0,
  updatedAt: 0,
  changedAt: 0,
  room: { members: members.map((profile) => ({ profile })) },
})

test("a room seats every bot its roster names, in roster order", () => {
  const bots = [bot("b1", "ada"), bot("b2", "bo"), bot("b3", "cy")]
  const seated = seatingBots(room("b1", ["cy", "ada"]), bots)
  assert.deepEqual(
    seated.map((b) => b.id),
    ["b3", "b1"],
  )
  assert.equal(seats(room("b1", ["cy", "ada"]), "b3", bots), true)
  assert.equal(seats(room("b1", ["cy", "ada"]), "b2", bots), false)
})

test("a member is matched only on the Host the room answers on", () => {
  const bots = [bot("b1", "ada"), bot("other", "bo", "https://b.example/v1"), bot("b2", "bo")]
  assert.deepEqual(
    seatingBots(room("b1", ["bo"]), bots).map((b) => b.id),
    ["b2"],
  )
})

test("a bot turned off, or one this device lacks, seats nothing", () => {
  const bots = [bot("b1", "ada"), bot("b2", "bo", undefined, { disabled: true })]
  assert.deepEqual(
    seatingBots(room("b1", ["bo", "zed"]), bots).map((b) => b.id),
    [],
  )
})
