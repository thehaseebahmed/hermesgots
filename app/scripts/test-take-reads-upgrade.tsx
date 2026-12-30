/**
 * The store an older build's word left behind: `rambleReads` held the frames of a capture a drain
 * read but never posted, and the word this build files them under is `takeReads`, declared at v54.
 * A device that crossed v53 keeps the old store — IndexedDB keeps every store a version does not
 * name — with the take's audio still in it, and `clearAllData` cannot reach what no table names.
 * v55 drops it, so the bytes go rather than sitting in the device for ever.
 *
 * The database is opened as v54 left it, and the app's own schema upgrades it (the shape
 * `test-main-upgrade.tsx` uses).
 */
import assert from "node:assert/strict"
import test from "node:test"
import Dexie from "dexie"

import { db } from "@/lib/db"

/** The database a v54 build left: the frames under the old word, and the row under the new one. */
async function asLeftByThePreviousBuild() {
  const before = new Dexie("gots")
  before.version(54).stores({
    settings: "id",
    profiles: "id, createdAt",
    conversations: "id, updatedAt, [profileId+updatedAt]",
    messages: "id, conversationId, [conversationId+createdAt]",
    takeReads: "key",
    rambleReads: "key",
  })
  await before.open()
  await before.table("settings").put({ id: "settings" })
  await before.table("rambleReads").put({
    key: "entry-1@1750000000",
    frames: [new Uint8Array([1, 2, 3])],
  })
  await before.table("takeReads").put({
    key: "entry-2@1750000060",
    frames: [new Uint8Array([4, 5])],
  })
  before.close()
}

test("the dead store goes with the audio in it, and the take's own store stays", async () => {
  await asLeftByThePreviousBuild()
  // The app's own open runs the upgrade the app ships.
  await db.open()
  const names = db.backendDB().objectStoreNames
  assert.equal(names.contains("rambleReads"), false, "the store the old word made is gone")
  assert.equal(names.contains("takeReads"), true, "and the one this build reads is still here")
  assert.deepEqual(
    (await db.takeReads.get("entry-2@1750000060"))?.frames,
    [new Uint8Array([4, 5])],
    "the frames a device kept under the current word came through the upgrade",
  )
})
