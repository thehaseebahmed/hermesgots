import type { Conversation, Profile } from "./db.ts"

/**
 * Which bots a room seats on this device. A room belongs to its Host, so no bot owns it: its roster
 * says which of the Host's profiles sit in it, and every list it shows in, and every bot that carries
 * its marks, is read from there (today's app's rule, ADR 0115).
 */

interface Member {
  profile?: string
}

/**
 * The Host a bot answers at: the origin of its base URL, whatever path reaches it. A room's roster is
 * one gateway's profiles, so this is the identity its members are held to. A base URL that doesn't
 * parse is its own trimmed self.
 */
export function hostKey(bot: { baseUrl: string }) {
  const baseUrl = bot.baseUrl.trim()
  try {
    return new URL(baseUrl).origin
  } catch {
    return baseUrl
  }
}

/**
 * The bots a room seats, in roster order: each member resolved by its Hermes profile name among the
 * bots on the Host of the bot that carried the record here, since a profile name is unique on its
 * Host and not across the device's bots. A member this device holds no bot for, or one turned off,
 * seats nothing here.
 */
export function seatingBots(room: Conversation, bots: Profile[]): Profile[] {
  const anchor = bots.find((bot) => bot.id === room.profileId)
  const host = anchor ? hostKey(anchor) : undefined
  const byProfile = new Map<string, Profile>()
  for (const bot of bots) {
    if (!bot.hermesProfile || byProfile.has(bot.hermesProfile)) continue
    if (host && hostKey(bot) !== host) continue
    byProfile.set(bot.hermesProfile, bot)
  }
  const members = ((room.room as { members?: Member[] } | undefined)?.members ?? []) as Member[]
  const seated: Profile[] = []
  for (const member of members) {
    const bot = member.profile ? byProfile.get(member.profile) : undefined
    if (bot && !bot.disabled && !seated.includes(bot)) seated.push(bot)
  }
  return seated
}

/** Whether a room's roster seats this bot. */
export function seats(room: Conversation, profileId: string, bots: Profile[]) {
  return seatingBots(room, bots).some((bot) => bot.id === profileId)
}
