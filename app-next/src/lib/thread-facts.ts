/**
 * The plain predicates a thread row is decided by, split out of `threads.ts` so the unit tier can
 * read them without `@/` imports or React: what is put away, what is a thread row and which kind.
 */
import type { Conversation } from "./db.ts"

/** Whether a chat is put away: archived here, or discarded by an older device, as today's app reads it. */
export function isArchived(chat: Conversation) {
  return Boolean(chat.archived || chat.discardedAt)
}

/**
 * Whether a chat is a thread row, as today's app lists it: not the bot's Chat or one the app keeps for
 * itself, and something has been said or drafted in it. The empty record a New chat press mints is no
 * row until it is used; a room and an archived chat always are.
 */
export function isThread(chat: Conversation) {
  if (chat.main || chat.hidden || chat.canvasId || chat.routine) return false
  if (chat.room || isArchived(chat)) return true
  return chat.updatedAt > chat.createdAt || chat.draftAt !== undefined
}

export type ThreadKind = "chat" | "room" | "session"

export function kindOf(chat: Conversation): ThreadKind {
  return chat.room ? "room" : chat.projectId ? "session" : "chat"
}
