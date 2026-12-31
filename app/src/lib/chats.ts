/**
 * A bot's chats on this device. Chat opens the bot's Main, and the first message in a new chat
 * makes it: the record keeps the stored shape, and its session id is the one Hermes keys the
 * transcript by.
 */

import { db, type Conversation, type ModelChoice } from "@/lib/db"
import { randomId } from "@/lib/utils"

/** What a chat is called until it has a title of its own. */
export const NEW_CHAT_TITLE = "New chat"

/**
 * The chat a bot opens — its Chat, the row Lineup draws for it, and the one its press lands on.
 *
 * That is its **Main**, the record the plugin flags `main`: the profile's own Bot Chat, which the
 * Desktop and the TUI write too (ADR 0160), whatever state it is in. A bot with no Main on this
 * device opens no other chat: the host's next list answer mints one (ADR 0361). One rule for the
 * row and the tap alike, so what a row says is where pressing it goes.
 */
export function botChat(
  chats: readonly Conversation[],
  profileId: string,
): Conversation | undefined {
  return chats.find((chat) => chat.profileId === profileId && chat.main === true)
}

/** The chat a bot opens on this device, read from the store. */
export async function mainChat(profileId: string): Promise<Conversation | undefined> {
  return botChat(await db.conversations.where("profileId").equals(profileId).toArray(), profileId)
}

/** Makes a chat for a bot's first message. */
export async function createChat(
  profileId: string,
  modelChoice?: ModelChoice,
  /** What else the chat starts with, such as the project a coding session works in. */
  extra?: Partial<Conversation>,
): Promise<Conversation> {
  const now = Date.now()
  const chat: Conversation = {
    id: randomId(),
    profileId,
    title: NEW_CHAT_TITLE,
    hermesSessionId: `gots-${randomId()}`,
    createdAt: now,
    updatedAt: now,
    changedAt: now,
    ...(modelChoice ? { modelChoice } : {}),
    ...extra,
  }
  await db.conversations.add(chat)
  return chat
}

/**
 * Moves a chat to the top of its bot's list. Both clocks move together: `updatedAt` orders the
 * list, `changedAt` is what sync merges on.
 */
export async function touchChat(id: string) {
  const now = Date.now()
  await db.conversations.update(id, { updatedAt: now, changedAt: now })
}
