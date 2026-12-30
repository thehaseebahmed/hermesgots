/**
 * A device that had picked a Code order keeps nothing of it after the update.
 *
 * The list ranks by last activity and offers nothing else, so `codeSort` and `codeSortDir` went with
 * the sort control (ADR 0190). This opens the database as the build that wrote them left it and lets
 * the app's own schema upgrade it: the two keys are deleted rather than left on a row nothing reads,
 * and the rest of the row — a switch the account carries — is kept.
 */
import assert from "node:assert/strict"
import test from "node:test"
import Dexie from "dexie"

import { db, getSettings } from "@/lib/db"

/** The database as a v57 build left it: a device whose reader had picked Title A–Z. */
async function asTheOldBuildLeftIt() {
  const before = new Dexie("gots")
  before.version(57).stores({
    settings: "id",
    conversations: "id, updatedAt",
    messages: "id, conversationId, [conversationId+createdAt]",
  })
  await before.open()
  await before
    .table("settings")
    .put({ id: "settings", codeSort: "title", codeSortDir: "asc", steerByDefault: true })
  before.close()
}

test("a device that picked a Code order carries none of it after the update", async () => {
  await asTheOldBuildLeftIt()
  // The app's own open runs the upgrade the app ships.
  await db.open()
  const stored = await db.settings.get("settings")
  assert.equal("codeSort" in (stored ?? {}), false, "the key it ranked by is deleted")
  assert.equal("codeSortDir" in (stored ?? {}), false, "and so is the arrow beside it")
  assert.equal(
    (await getSettings()).steerByDefault,
    true,
    "while the rest of the row — a switch the account carries — is kept",
  )
})
