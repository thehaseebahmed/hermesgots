/**
 * A settings row an older build left: the retired Bot Chat v1 layout key and a dead per-bot chat
 * filter beside the app list-address filters and keys this build still reads. Only the Side Chat
 * List wrote bot-keyed filters, and no surviving list reads them, so v63 takes the layout key and
 * every non-app filter out of the row. The live keys and the app list-address filters stay.
 *
 * The database is opened as v62 left it, and the app's own schema upgrades it (the shape
 * `test-lab-retired-upgrade.tsx` uses).
 */
import assert from "node:assert/strict"
import test from "node:test"
import Dexie from "dexie"

import { db, getSettings, saveSettings } from "@/lib/db"

/** The database a v62 build left: one settings row holding the retired key, a dead filter and live ones. */
async function asLeftByThePreviousBuild() {
  const before = new Dexie("gots")
  before.version(62).stores({ settings: "id" })
  await before.open()
  await before.table("settings").put({
    id: "settings",
    botChatV1: true,
    meetings: true,
    steerByDefault: true,
    chatFilters: {
      "bot-1": "rooms",
      "/chat": "unread",
      "/code": "resolved",
      "/projects": "archived",
      "/canvas": "building",
    },
  })
  before.close()
}

const LIVE_FILTERS = {
  "/chat": "unread",
  "/code": "resolved",
  "/projects": "archived",
  "/canvas": "building",
}

test("the retired layout key and dead per-bot filters leave the settings row", async () => {
  await asLeftByThePreviousBuild()
  // The app's own open runs the upgrade the app ships.
  await db.open()
  const row = (await db.settings.get("settings")) as Record<string, unknown>
  assert.equal("botChatV1" in row, false, "the retired layout key is gone")
  assert.deepEqual(
    row.chatFilters,
    LIVE_FILTERS,
    "the dead per-bot filter is gone and every app list-address filter stays",
  )
  assert.equal(row.meetings, true, "the keys this build knows came through the upgrade")
  assert.equal(row.steerByDefault, true, "and so did the next one")

  // A row another device pushes can still name the retired key: a save sheds it too.
  await db.settings.update("settings", { botChatV1: true })
  await saveSettings({ meetings: false })
  const saved = await db.settings.get("settings")
  assert.equal(saved?.meetings, false, "the save applied its patch")
  assert.equal(
    "botChatV1" in (saved as Record<string, unknown>),
    false,
    "and the save dropped the retired key it found on the row",
  )
  assert.deepEqual((await getSettings()).chatFilters, LIVE_FILTERS)
})
