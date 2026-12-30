/**
 * A project's draft sessions, deleted when one of its repositories leaves it.
 *
 * A draft is a session nothing was sent in — its record's clock never moved past the one it was
 * made at, and this device has no message for it (`isUnsent`). A first send names the folders it
 * picked, and the host refuses one the project has lost rather than narrowing it, so a draft left
 * behind by a removal is dead whether its row is or not.
 *
 * The host ends them too (`cleanup.end_project_drafts`), which is what reaches every device and
 * Hermes's own session store. This is the copy on the device that made the removal: the rows the
 * reader is looking at go at the tap rather than at the next sync, and go at all on a device that
 * never merges a chat list.
 */
import { isUnsent } from "@/chat-next/unsent"
import { db, deleteConversation } from "@/lib/db"

export async function deleteProjectDrafts(profileId: string, projectId: string) {
  const rows = await db.conversations.where("projectId").equals(projectId).toArray()
  for (const row of rows) {
    if (row.profileId !== profileId || row.main || row.room) continue
    // The clocks answer for most of a project's sessions without a read; `isUnsent` is what can
    // still see a message a lost write left behind a record that never moved.
    if (row.updatedAt > row.createdAt) continue
    if (!(await isUnsent(row))) continue
    await deleteConversation(row.id)
  }
}
