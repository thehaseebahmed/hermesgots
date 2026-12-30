import assert from "node:assert/strict"
import test from "node:test"
import Dexie from "dexie"

test("Dexie v8 upgrade backfills _isRoom and _pinned for existing v7 rows", async () => {
  // Seed a v7 store before importing `@/lib/db` so the v8 `.upgrade()` callback runs on real rows.
  await Dexie.delete("gots-next")
  const legacy = new Dexie("gots-next")
  legacy.version(1).stores({ settings: "key" })
  legacy.version(2).stores({
    settings: "key",
    profiles: "id, hostId",
    conversations: "id, profileId, hermesSessionId",
    vault: "id",
    tombstones: "id",
  })
  legacy.version(3).stores({
    conversations: "id, profileId, hermesSessionId, [profileId+updatedAt]",
  })
  legacy.version(4).stores({ meetingRecordings: "id, profileId" })
  legacy.version(5).stores({ missionShares: "id, missionId, profileId" })
  legacy.version(6).stores({ meetingChunks: "[recordingId+index], recordingId" })
  legacy.version(7).stores({ mediaCache: "key, at" })

  const now = Date.now()
  await legacy.table("conversations").bulkPut([
    {
      id: "plain",
      profileId: "p1",
      hermesSessionId: "s0",
      title: "Plain",
      createdAt: now,
      updatedAt: now,
      changedAt: now,
    },
    {
      id: "pin",
      profileId: "p1",
      hermesSessionId: "s1",
      title: "Pinned",
      createdAt: now,
      updatedAt: now,
      changedAt: now,
      pinned: true,
    },
    {
      id: "archpin",
      profileId: "p1",
      hermesSessionId: "s2",
      title: "Archived pin",
      createdAt: now,
      updatedAt: now,
      changedAt: now,
      pinned: true,
      archived: true,
    },
    {
      id: "room",
      profileId: "p1",
      hermesSessionId: "sr1",
      title: "Room",
      createdAt: now,
      updatedAt: now,
      changedAt: now,
      room: { id: "room", members: [] },
    },
  ])
  legacy.close()

  const { db } = await import("@/lib/db")
  const rooms = await db.conversations.where("_isRoom").equals(1).toArray()
  assert.deepEqual(
    rooms.map((r) => r.id),
    ["room"],
  )
  const pinned = await db.conversations.where("_pinned").equals(1).toArray()
  assert.deepEqual(
    pinned.map((c) => c.id),
    ["pin"],
  )

  await db.conversations.clear()
})

test("Dexie v8 maintains _isRoom and _pinned indexes across create and update", async () => {
  const { db } = await import("@/lib/db")
  await db.conversations.clear()
  const now = Date.now()
  await db.conversations.bulkPut([
    {
      id: "c1",
      profileId: "p1",
      hermesSessionId: "s1",
      title: "Chat",
      createdAt: now,
      updatedAt: now,
      changedAt: now,
      pinned: true,
    },
    {
      id: "c2",
      profileId: "p1",
      hermesSessionId: "s2",
      title: "Archived pin",
      createdAt: now,
      updatedAt: now,
      changedAt: now,
      pinned: true,
      archived: true,
    },
    {
      id: "r1",
      profileId: "p1",
      hermesSessionId: "sr1",
      title: "Room",
      createdAt: now,
      updatedAt: now,
      changedAt: now,
      room: { id: "r1", members: [] },
    },
  ])

  const rooms = await db.conversations.where("_isRoom").equals(1).toArray()
  assert.deepEqual(
    rooms.map((r) => r.id),
    ["r1"],
  )
  assert.equal(await db.conversations.where("_pinned").equals(1).count(), 1)

  // Archiving a pinned chat removes it from the _pinned index.
  await db.conversations.update("c1", { archived: true })
  assert.equal(await db.conversations.where("_pinned").equals(1).count(), 0)

  // Unarchiving restores it.
  await db.conversations.update("c1", { archived: false })
  assert.equal(await db.conversations.where("_pinned").equals(1).count(), 1)

  // Unpinning removes it.
  await db.conversations.update("c1", { pinned: false })
  assert.equal(await db.conversations.where("_pinned").equals(1).count(), 0)

  await db.conversations.clear()
})
