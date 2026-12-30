/**
 * A settings row an older build left: the Labs master switch and Canvas's own switch, both off,
 * beside keys this build still reads. ADR 0199 makes the mark a label and leaves Canvas always on,
 * so neither key decides anything — and v61 takes both out of the row, since a dead key outlives
 * the page it belonged to and a record another device pushes can still name it. The keys this
 * build knows survive the upgrade.
 *
 * The database is opened as v60 left it, and the app's own schema upgrades it (the shape
 * `test-take-reads-upgrade.tsx` uses).
 */
import assert from "node:assert/strict"
import test from "node:test"
import Dexie from "dexie"

import { db } from "@/lib/db"

/** The database a v60 build left: one settings row holding the retired keys and two live ones. */
async function asLeftByThePreviousBuild() {
  const before = new Dexie("gots")
  before.version(60).stores({ settings: "id" })
  await before.open()
  await before.table("settings").put({
    id: "settings",
    labs: false,
    canvas: false,
    meetings: true,
    steerByDefault: true,
  })
  before.close()
}

test("the retired Lab switches leave the settings row, and the keys this build reads stay", async () => {
  await asLeftByThePreviousBuild()
  // The app's own open runs the upgrade the app ships.
  await db.open()
  const row = (await db.settings.get("settings")) as Record<string, unknown>
  assert.equal("labs" in row, false, "the Labs master switch's key is gone")
  assert.equal("canvas" in row, false, "and Canvas's own switch with it")
  assert.equal(row.meetings, true, "the keys this build knows came through the upgrade")
  assert.equal(row.steerByDefault, true, "and so did the next one")
})
