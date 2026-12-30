/**
 * A device that updated to the build that keeps the account picture keeps everything it had.
 *
 * The store the picture is kept in is new (`db.version(62)`), and nothing moves: a device opened by
 * the older build still loads its rows, and the new store takes a picture beside them.
 */
import assert from "node:assert/strict"
import test from "node:test"
import Dexie from "dexie"

import { db } from "@/lib/db"

/** The database as a v61 build left it: an onboarded device with nothing kept for a picture. */
async function asTheOldBuildLeftIt() {
  const before = new Dexie("gots")
  before.version(61).stores({
    settings: "id",
    conversations: "id, updatedAt",
    messages: "id, conversationId, [conversationId+createdAt]",
    mediaCache: "key, at",
  })
  await before.open()
  await before.table("settings").put({
    id: "settings",
    onboarded: true,
    activeProfileId: "bot-1",
  })
  before.close()
}

test("a device that never kept a picture gains the store, and keeps the row it had", async () => {
  await asTheOldBuildLeftIt()
  // The app's own open runs the upgrade the app ships.
  await db.open()
  const stored = await db.settings.get("settings")
  assert.equal(stored?.onboarded, true, "the row the older build wrote is still there")
  assert.equal(stored?.activeProfileId, "bot-1", "whole, and not rewritten by the upgrade")

  const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" })
  await db.accountPicture.put({ key: "acct-1", url: "https://avatars.example.test/me.png", blob })
  const kept = await db.accountPicture.get("acct-1")
  assert.ok(kept, "and the store the picture is kept in is there to write to")
  assert.equal(kept?.url, "https://avatars.example.test/me.png", "holding the address it came from")
})
