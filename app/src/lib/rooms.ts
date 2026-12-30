import { hostKey } from "./connection.ts"
import { memberLabel } from "./room-log.ts"
import { randomId } from "./utils.ts"
import { NO_ROOM_MESSAGES, plainLine } from "./words.ts"
import { rowMarksOf, type ChatListRow, type ChatMarks } from "./chat-list.ts"
import type { Conversation, Profile, Room, RoomEvent, RoomMember } from "./db.ts"

/**
 * The seats a set of bots would make, one per bot: the member id this app minted for it, its handle
 * and the profile it answers under.
 *
 * The handle is the bot's profile name, because a profile name is already unique on its Host — the
 * rule the room's answerer and its pictures are resolved by (ADR 0115) — so the app owns no naming
 * policy the Host would have to repeat, and a reserved or colliding handle comes back in the Host's
 * own words (ADR 0129).
 */
export function roomSeats(bots: Profile[]): RoomMember[] {
  return bots.map((bot) => ({
    memberId: randomId(),
    profile: bot.hermesProfile ?? "",
    handle: bot.hermesProfile ?? "",
    displayName: bot.name,
  }))
}

/**
 * The bots a room lists for: every member this device has a bot for, turned on, in the order the
 * Host seats them — which is the order its row's faces are drawn in.
 *
 * A room belongs to its Host, so no bot owns it. The roster is the only thing that says which of the
 * Host's bots may answer in it, and every reader resolves the answerers from there rather than from
 * the bot that carried the record here (ADR 0115). A member this device holds no bot for is skipped —
 * the room still draws it, but nothing here can reach it — so a room whose every member is unlinked
 * has no answerer and lists in no bot's list.
 * `anchor` is the bot that carried the record here, which is the Host the room answers on: a profile
 * name is unique on its Host and not across the device's bots, so a room on one server never answers
 * with another server's bot of the same name.
 */
export function roomAnswerers(
  room: Room,
  bots?: Map<string, Profile>,
  anchor?: { baseUrl: string } | null,
): Profile[] {
  if (!bots?.size) return []
  const seated = botsByProfile(bots.values(), anchor)
  const answerers: Profile[] = []
  for (const member of room.members) {
    const bot = member.profile ? seated.get(member.profile) : undefined
    // A member turned off in Gots answers nothing, while the room still lists and still draws it.
    if (bot && !bot.disabled) answerers.push(bot)
  }
  return answerers
}

/**
 * The bots that seat one room on this device: its roster resolved against every bot this device holds,
 * anchored on the bot that carried the record here. The question every caller that draws a room or
 * carries its marks asks — so none of them resolves the roster itself, and a room cannot list in one
 * bot's list and be carried by another.
 */
export function seatingBots(
  room: Room,
  chat: Pick<Conversation, "profileId">,
  bots: Map<string, Profile>,
): Profile[] {
  return roomAnswerers(room, bots, bots.get(chat.profileId))
}

/**
 * The bot that answers for a room: the first of the bots it lists for, so one rule decides both
 * which bots draw the room and which one speaks in it (ADR 0115).
 */
export function roomAnswerer(
  room: Room,
  bots?: Map<string, Profile>,
  anchor?: { baseUrl: string } | null,
): Profile | undefined {
  return roomAnswerers(room, bots, anchor)[0]
}

/** How many pictures a room's row holds before it counts the rest. */
export const FACES = 4

/**
 * What a room is called when its Host names it nothing of its own: the app makes every room under one
 * name, since the bots it seats are drawn under the name rather than as it (ADR 0215).
 */
export const ROOM_NAME = "Chat room"

/**
 * A room's name as every surface says it (ADR 0122, ADR 0215): the name the Host's record holds, the
 * read beside it where the row has yet to land one, and `Chat room` where neither says anything.
 *
 * The row comes first because a rename the user just made is on it before the room's next read names
 * it (ADR 0123). Nothing is derived from the roster: the bots a room seats are drawn under its name,
 * on the bar's own line, so a bar never says the same thing twice.
 */
export function roomName(chat: Pick<Conversation, "title"> | undefined, hostName?: string): string {
  return chat?.title?.trim() || hostName?.trim() || ROOM_NAME
}

/**
 * The pictures a room's row draws: one per member whose bot this device holds, up to four, and how
 * many members the row could not show.
 *
 * The cluster fills the square a chat's disc takes — four cells of 20px — so a row's words start
 * where every other row's do; three pictures and the count where members are left over, four where
 * they are not (ADR 0126, ADR 0216). A member whose bot this device does not hold has no picture to
 * draw — it is still counted, so a room of two shows nothing extra for a member that happens to be
 * unlinked here.
 */
export function roomFaces(
  room: Room,
  bots: Iterable<Profile>,
  anchor?: { baseUrl: string } | null,
): { shown: string[]; more: number } {
  const seated = botsByProfile(bots, anchor)
  const shown: string[] = []
  for (const member of room.members) {
    if (shown.length === FACES) break
    const bot = member.profile ? seated.get(member.profile) : undefined
    if (bot?.botId) shown.push(bot.botId)
  }
  return { shown, more: Math.max(0, room.members.length - shown.length) }
}

/** A room's members as its row names them: what each is called, in the order the Host seats them. */
export function roomMembersLine(room: Room): string {
  return room.members.map(memberLabel).filter(Boolean).join(", ")
}

/**
 * The last message received in a room: the newest member's words on the page this device holds, on one
 * line, and nothing until a member has said anything.
 *
 * A room's words live on its Host and nothing of its transcript syncs (ADR 0116), so what a row can say
 * is what this device has already read of the log — the same page the room's own screen draws. The
 * user's own message is not the room's news, any more than it is in a chat: a chat's row says what the
 * bot last said, and a room's says what a member last did.
 */
export function roomLastLine(events: readonly Pick<RoomEvent, "seq" | "kind" | "text">[]) {
  let newest: Pick<RoomEvent, "seq" | "kind" | "text"> | undefined
  for (const event of events) {
    if (event.kind !== "message.member") continue
    if (!newest || event.seq > newest.seq) newest = event
  }
  return newest ? plainLine(newest.text ?? "") : undefined
}

/**
 * The one sentence a room that needs the user says, wherever it is drawn: its row in the chat list,
 * and the room's own screen under the transcript. The member's name where the log names one, and
 * the room's own words where it doesn't.
 */
export function needsYouLine(name?: string): string {
  return name ? `${name} needs you — reply in the room.` : "The room needs you — reply."
}

/**
 * What a room's row says it needs the user for: the member whose reply ended addressed to them, and
 * nothing once this device has drawn that reply.
 *
 * It is a reading of the page the room keeps — `roomNeeds` is what the log this device holds ends
 * asking for, `roomSeenSeq` what it has shown — so a room nobody has opened still says it, and
 * opening the room is the move that clears the mark.
 */
export function roomNeedsOf(
  chat: Pick<Conversation, "roomNeeds" | "roomSeenSeq">,
): string | undefined {
  const asked = chat.roomNeeds
  if (!asked?.seq || asked.seq <= (chat.roomSeenSeq ?? 0)) return undefined
  return needsYouLine(asked.name)
}

/**
 * A room's row in a list: its name, the last message received in it and the pictures it wears, and the
 * sentence its log ends asking the reader for.
 *
 * It is aged and ordered by the record's own clock, because a room's words live on its Host and
 * nothing of its transcript syncs (ADR 0116), and its pin and its archive are the reader's, carried as
 * a record of their own rather than written into the Host's room (ADR 0157) — so a room takes its
 * place among the chats by the same rule every other row does, and leaves them the same way.
 *
 * `faces` is what the list that draws it read for the room (`roomFaces`, off the same roster), and
 * `said` the last message received in it (`roomLastLine`, off the page this device holds), so a screen
 * with the row already in hand draws it without resolving either twice. A room nothing has been said
 * in yet names its members instead, which is the little it can honestly say.
 */
export function roomRowOf(
  chat: Pick<
    Conversation,
    "id" | "title" | "pinned" | "updatedAt" | "room" | "roomNeeds" | "roomSeenSeq"
  > &
    ChatMarks,
  faces: { shown: string[]; more: number },
  said?: string,
): ChatListRow {
  const members = chat.room ? roomMembersLine(chat.room) : undefined
  return {
    id: chat.id,
    title: roomName(chat),
    line: said ?? members ?? NO_ROOM_MESSAGES,
    at: chat.updatedAt,
    pinned: Boolean(chat.pinned),
    ...rowMarksOf(chat),
    // A room's need is `needs`, drawn as its line in the warning tone: a room is never a chat whose
    // reply is waiting, so it never wears the badge that says one is. The members ride the pictures,
    // which is the only place left that can name them once the line says what was said.
    room: { ...faces, ...(members ? { names: members } : {}) },
    needs: roomNeedsOf(chat),
  }
}

/**
 * The bots this device holds, by the Hermes profile each one is: a room's member is a profile, so
 * its bubble's picture comes from the bot seated there, and a member with no bot here draws as its
 * name alone. `anchor` is a bot of the Host the room came on, because a profile name is unique on its
 * Host and not across a device's bots — the one rule the answerer and the pictures both read (ADR
 * 0115), held to the address a bot answers at so two links of one gateway still resolve each other.
 * The first bot of a profile keeps the seat.
 */
export function botsByProfile(
  bots: Iterable<Profile>,
  anchor?: { baseUrl: string } | null,
): Map<string, Profile> {
  const seated = new Map<string, Profile>()
  const host = anchor ? hostKey(anchor) : null
  for (const bot of bots) {
    if (!bot.hermesProfile || seated.has(bot.hermesProfile)) continue
    if (host && hostKey(bot) !== host) continue
    seated.set(bot.hermesProfile, bot)
  }
  return seated
}
