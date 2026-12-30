/**
 * A bot's chats on this device. Chat opens the bot's newest one, and the first message in a new
 * bot makes it: the record keeps today's shape, and its session id is the one Hermes keys the
 * transcript by.
 */

import { db, type Conversation, type ModelChoice } from "@/lib/db"
import { randomId } from "@/lib/utils"

/** What a chat is called until it has a title of its own: today's app's words. */
export const NEW_CHAT_TITLE = "New chat"

/** A chat that is a bot's own conversation: never a room, a project's session, a canvas or a routine. */
const isOwnChat = (chat: Conversation) =>
  !chat.room && !chat.projectId && !chat.canvasId && !chat.routine && !chat.hidden

/** The newest of a bot's own chats, or the newest of those that have said something. */
function newestOwnChat(
  chats: readonly Conversation[],
  { said = false }: { said?: boolean } = {},
): Conversation | undefined {
  return chats
    .filter(isOwnChat)
    .filter((chat) => !said || Boolean(chat.lastLine))
    .sort((a, b) => a.updatedAt - b.updatedAt)
    .at(-1)
}

/**
 * The chat a bot opens — its Chat, the row Lineup draws for it, and the one its press lands on.
 *
 * That is its **Main**, the record the plugin flags `main`: the profile's own Bot Chat, which the
 * Desktop and the TUI write too (ADR 0160). A Main nothing was ever said in is a bot whose
 * conversation happens in its chats, so the newest chat that has words stands in — and a bot with no
 * Main at all, before any list has come from the host, keeps its newest plain chat, never a thread.
 * One rule for the row and the tap alike, so what a row says is where pressing it goes.
 */
export function botChat(
  chats: readonly Conversation[],
  profileId: string,
): Conversation | undefined {
  const own = chats.filter((chat) => chat.profileId === profileId)
  const main = own.find((chat) => chat.main)
  if (main && main.lastLine) return main
  return newestOwnChat(own, { said: true }) ?? main ?? newestOwnChat(own)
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
 * Moves a chat to the top of its bot's list. Both clocks move together, as today's
 * `updateConversation` does: `updatedAt` orders the list, `changedAt` is what sync merges on.
 */
export async function touchChat(id: string) {
  const now = Date.now()
  await db.conversations.update(id, { updatedAt: now, changedAt: now })
}
