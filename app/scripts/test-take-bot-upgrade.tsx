/**
 * A phone whose Settings → Charm pick is still `rambleBotId` keeps that bot after the update.
 *
 * The screen and the record took their true names: the bot a Charm reads is `takeBotId` now, and the
 * build that wrote the old key — a v53 one, which is where Settings → Charm shipped — left the pick
 * under it. This opens the database as that build left it and lets the app's own schema upgrade it:
 * the bot the reader chose is the bot the Charm reads, rather than the one the app happens to be on.
 */
import assert from "node:assert/strict"
import test from "node:test"
import Dexie from "dexie"

import { db, getSettings } from "@/lib/db"
import { takeBotOf } from "@/lib/takes"

/** The bots the device holds: the one it is reading, and the one the reader picked for the Charm. */
const bots = [
  { id: "in-focus", name: "In focus", createdAt: 1, updatedAt: 1 },
  { id: "picked-in-settings", name: "Picked", createdAt: 2, updatedAt: 2 },
]

/** The database as a v53 build left it: the app reading one bot, the Charm set to the other. */
async function asTheOldBuildLeftIt() {
  const before = new Dexie("gots")
  before.version(53).stores({ settings: "id", profiles: "id, createdAt" })
  await before.open()
  await before.table("profiles").bulkPut(bots)
  await before
    .table("settings")
    .put({ id: "settings", activeProfileId: "in-focus", rambleBotId: "picked-in-settings" })
  before.close()
}

test("a phone that picked a bot for its Charm keeps that bot after the update", async () => {
  await asTheOldBuildLeftIt()
  // The app's own open runs the upgrade the app ships.
  await db.open()
  const settings = await getSettings()
  assert.equal(
    settings.takeBotId,
    "picked-in-settings",
    "the pick becomes the key this build reads, rather than being dropped",
  )
  assert.equal(
    takeBotOf(bots, settings)?.id,
    "picked-in-settings",
    "so the Charm reads the bot the reader chose, not the one the app is on",
  )
  assert.equal(
    (await db.settings.get("settings"))?.rambleBotId,
    undefined,
    "and the old key is gone rather than left beside the one that replaced it",
  )
})
