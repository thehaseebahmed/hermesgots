/**
 * A bot's chats as a list draws them: the query its list and the sidebar both read, the bound on the
 * tails that are read, the row each chat draws as, and the rooms the lists seat (ADR 0115).
 *
 * The query answers a **set** of bots: the app's one list draws every bot's chats at once (ADR 0182),
 * and one bot's rows are the single-element case. Every row it answers carries the bot it came with,
 * since one screen draws rows of many bots.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { useMemo } from "react"

import {
  BOT_CHATS,
  chatRowOf,
  isListed,
  lineOf,
  type BotListRow,
  type ChatFilter,
  type ChatWithBot,
  type ChatRecord,
} from "@/lib/chat-list"
import { drawnWordsOf } from "@/chat-next/fold"
import { opensOnChatNext } from "@/chat-next/route"
import { botName } from "@/lib/bot-name"
import {
  db,
  isReply,
  listEnabledProfiles,
  mainChatOf,
  newestMessage,
  newestSessionRow,
  type Conversation,
  type Profile,
  type SessionRow,
} from "@/lib/db"
import { draftKey, unsentAmong } from "@/lib/drafts"
import { listsAsChat } from "@/lib/lists-as-chat"
import { useReadPoint } from "@/lib/read-point"
import { readRoomNeeds, useRoomNeeds, type RoomNeedsRow } from "@/lib/room"
import { roomRowOf } from "@/lib/rooms"
import { newsOf } from "@/lib/sidebar-news"

/**
 * The chats these bots hold, as one list, newest first. Every one of them is a row of the list — a
 * chat older than any bound is still one, since a bound is not something a reader can see
 * (ADR 0136) — and a room, a coding session or a canvas is no chat of a bot's at all. A record the
 * host marked `hidden` is no row either: the plugin works in that chat rather than the reader having
 * asked for it, so every list leaves it out — and the read a badge is counted from is this one, so no
 * dot stands for it — while the chat still opens at its own address, which reads the record by id.
 *
 * **One walk** of the `updatedAt` index, backwards, answers the whole set: the index already holds the
 * order every list draws — newest first, ties by id descending, since it orders equal clocks by
 * primary key and the walk is reversed — so the set costs one read whatever the number of bots, and no
 * second sort has to be trusted to agree with it. A list of one bot is the set's single-element case.
 */
export async function readBotsChats(profileIds: readonly string[]): Promise<Conversation[]> {
  if (!profileIds.length) return []
  const held = new Set(profileIds)
  return (
    db.conversations
      .orderBy("updatedAt")
      .reverse()
      // The set and the two rules a row must pass are asked of each record as the walk reaches it.
      .filter((chat) => held.has(chat.profileId) && listsAsChat(chat) && !chat.hidden)
      .toArray()
  )
}

export function readBotChats(profileId: string): Promise<Conversation[]> {
  return readBotsChats([profileId])
}

/**
 * The chats among these this device holds a message for. A record whose clock never moved is no proof
 * that nothing was said in it — a sync, an import or a host that answers without moving the record can
 * leave a chat's own words here while its record still reads as new — so a row with a message in it is
 * started, whatever its two clocks say.
 *
 * One read for every row the rule would drop, and only those rows are read: a chat in the set looks
 * unstarted, so in normal use it holds no message and the walk is empty.
 */
async function spokenChats(ids: readonly string[]): Promise<Set<string>> {
  const spoken = new Set<string>()
  if (!ids.length) return spoken
  await db.messages
    .where("conversationId")
    .anyOf([...ids])
    .each((message) => {
      spoken.add(message.conversationId)
    })
  return spoken
}

/**
 * The chats among these that a list draws: the rule asked of each record first, and the rows it would
 * drop then asked of this device — their drafts in one read and their messages in one more — since a
 * chat this device holds a typed word or a message for has started (ADR 0158).
 *
 * It takes the records a screen has already queried, so a screen with a query of its own — the legacy
 * sidebar's Recents — applies the same rule and the same two reads instead of growing a copy of them.
 * Both reads happen in the caller's live query, so `db.drafts` (and `db.messages`) are dependencies of
 * it: a draft landing or being cleared wakes the list, which is what makes the row appear and go.
 */
export async function listingChats(chats: readonly Conversation[]): Promise<Conversation[]> {
  const doubted = chats.filter((chat) => !isListed(chat))
  if (!doubted.length) return [...chats]
  // The two device reads at once: neither needs the other's answer, and a list waits on both.
  const [unsent, spoken] = await Promise.all([
    unsentAmong(doubted.map((chat) => draftKey(chat.id))),
    spokenChats(doubted.map((chat) => chat.id)),
  ])
  const dropped = new Set(doubted.map((chat) => chat.id))
  return chats.filter(
    (chat) => !dropped.has(chat.id) || unsent.has(draftKey(chat.id)) || spoken.has(chat.id),
  )
}

/**
 * The chats this bot's list draws, newest first: every chat it has, less the ones nothing has been said
 * in and no draft is holding (ADR 0158) — `listingChats`' rule, over this bot's own query.
 */
export async function readListedChats(profileId: string): Promise<Conversation[]> {
  return listingChats(await readBotChats(profileId))
}

/**
 * The chats whose newest message is read: the newest `BOT_CHATS`, and every pinned one — a pin is the
 * reader's own word that the chat matters, wherever its clock puts it. An archived one is read too
 * where `filter` says the list is drawing the Archived pill, since that is the one pill that draws the
 * rows' lines and ages; with no `filter` given, every archived row is read. A row past this bound
 * draws its title and age from the record alone.
 */
export function tailedIds(chats: readonly ChatRecord[], filter?: ChatFilter): Set<string> {
  const archived = filter === undefined || filter === "archived"
  return new Set(
    [
      ...chats.slice(0, BOT_CHATS),
      ...chats.filter((chat) => chat.pinned || (archived && chat.archived)),
    ].map((chat) => chat.id),
  )
}

/**
 * The newest message in a chat that the bot sent — the only row a question or an approval sits on, so
 * it is what a row's wait and a bot's own count are both read from.
 */
export function newestReplyOf(chatId: string) {
  return newestMessage(chatId, isReply)
}

/**
 * Whether one of a session's rows is one a chat's line may be read off: the thread draws words of it
 * — the fold's own rule, shared so a row can only say what the thread says — and they are not blank.
 */
const isSaidRow = (row: SessionRow["row"]) => Boolean(drawnWordsOf(row).trim())

const saidByBot = (row: SessionRow["row"]) => row.role === "assistant" && isSaidRow(row)

/**
 * The line a chat's own session gives its row: the newest row the bot wrote, and where the bot has
 * not answered yet the newest row of either role — the reader's own, which is the line a chat holds
 * while the answer is still out. `undefined` where the session holds no such row, which is a chat
 * this device has never opened.
 */
async function sessionLineOf(chat: Conversation): Promise<string | undefined> {
  if (!chat.hermesSessionId) return undefined
  const reply = await newestSessionRow(chat.hermesSessionId, saidByBot)
  const last = reply ?? (await newestSessionRow(chat.hermesSessionId, isSaidRow))
  return last ? drawnWordsOf(last.row) : undefined
}

/**
 * One chat's row, with its tail read where the bound put it, and the bot it is a chat of.
 *
 * The read that dates the row is the newest message of *either* role, so the row's other clock —
 * `latest` — is stamped off the same read and costs nothing extra.
 * A row the bound left unread carries neither, and a list orders it by the record's own clock.
 *
 * Where the bot can be called, the chat's own screen is chat-next (ADR 0110), whose one writer keeps
 * the thread's rows in `sessionRows` and never in `db.messages` — so the line is read off that
 * session's rows first, and `db.messages` is asked only where the session holds no row at all: a chat
 * whose record the other screen wrote before its bot could be called keeps the newest words the
 * device holds. That read sits in the caller's live query beside the one below it, so a reply landing
 * wakes the row that says it. Every clock stays the record's — the one chat-next bumps for a list row,
 * and the one the thread's read mark rides — since the line is the only thing the session read
 * changes.
 */
async function rowOfChat(
  chat: Conversation,
  tailed: ReadonlySet<string>,
  bot: Profile,
): Promise<ChatWithBot> {
  if (!tailed.has(chat.id)) return { ...chatRowOf(chat), bot }
  // The row reads the store the chat's own screen reads, by the question that screen is opened with
  // (`opensOnChatNext`): chat-next's session rows where the bot can be called, `db.messages` where it
  // cannot. A bot that loses its server moves the same record onto the screen that is the one writer
  // of `messages`, and the newest words the device holds are the ones the row must say — so the
  // session is not asked first, it is asked where it is the store being read.
  const next = opensOnChatNext(chat, bot)
  if (next) {
    const said = await sessionLineOf(chat)
    // A session holding no row is a chat this device has never opened on that screen — but its record
    // may have been written by the other screen before its bot could be called, so the message store
    // is still asked, and the newest words the device holds are the ones the row says.
    if (said !== undefined) return { ...chatRowOf(chat), bot, line: lineOf(said) }
  }
  const newest = await newestMessage(chat.id)
  // The row says what the bot last said, and a question or an approval sits on a reply: a read of the
  // newest message that already is one answers both, and one that is the reader's own asks for the
  // reply above it.
  const reply = !newest || isReply(newest) ? newest : await newestReplyOf(chat.id)
  return { ...chatRowOf(chat, newest, reply), bot }
}

/**
 * The rooms these bots' lists seat, as rows: a room is nobody's chat, and it lists in every bot its
 * roster seats (ADR 0115), so the query adds the rooms this device read to the chats it holds and
 * `chat-marks` counts a list's pins over both — a row written twice is a row that parts ways.
 *
 * A room two of the bots seat is still one row, drawn once, carrying the first bot its roster seats
 * that this device holds: a room has no bot of its own, and that bot is the one the row was read for.
 * The bots are looked up once, by id, rather than scanned for every room.
 */
export function seatedRoomRows(
  rooms: readonly RoomNeedsRow[],
  bots: readonly Profile[],
): ChatWithBot[] {
  const byId = new Map(bots.map((bot) => [bot.id, bot]))
  return rooms.flatMap((room) => {
    const bot = room.seated.map((id) => byId.get(id)).find((one) => one !== undefined)
    return bot ? [{ ...roomRowOf(room.chat, room.faces, room.said), bot }] : []
  })
}

/**
 * The chat this device holds as one bot's **Main**: the one record carrying the flag the plugin
 * publishes, read live.
 *
 * `undefined` until the query answers — a screen draws nothing rather than a guess while it is out —
 * and `null` where the bot has none, which is a device that has never met a plugin publishing one.
 */
export function useBotMain(profileId: string): string | null | undefined {
  return useLiveQuery(async () => {
    if (!profileId) return null
    return (await mainChatOf(profileId))?.id ?? null
  }, [profileId])
}

/** What a badge counts of one chat's record: the side-chat marks, and the moment its news is dated by. */
function badgeMarkOf(chat: Conversation) {
  return {
    id: chat.id,
    main: chat.main,
    archived: chat.archived,
    at: chat.newsAt ?? 0,
  }
}

/**
 * Whether any row the Chat list draws is unread: the news the sidebar's Chat row wears, and the one
 * dot on a sidebar that has no Bots section to carry the bots' (ADR 0182).
 *
 * It counts what the list draws and nothing else — every enabled bot's chats and the rooms they seat,
 * less a chat nothing has been said in (`isListed`, ADR 0158) and a row the reader archived (no pill
 * but Archived draws it) and less every Main (no row of the list at all).
 *
 * The moment is the one every dot is read by: the record's own `newsAt`, the run of that chat that
 * last stopped, against the item's read point (`newsOf`) — so a chat read up to its newest news
 * clears the row, here and on every device the account has carried the status to, and one read
 * nowhere holds nothing to be past. No tail is read and no poller is started: a badge is a comparison
 * of moments over the records the device already holds, which is what makes it cheap enough to stand
 * on every screen.
 */
export function useChatsUnread(): boolean {
  const readPoint = useReadPoint()
  return (
    useLiveQuery(async () => {
      const bots = await listEnabledProfiles()
      if (!bots.length) return false
      // The rooms are this device's own rows, read as a plain read rather than through
      // `useRoomNeeds`: a badge is no screen of a room, so it starts none of the reads that hook
      // makes. Both reads are of what this device holds, and neither needs the other's answer.
      const [chats, rooms] = await Promise.all([
        readBotsChats(bots.map((bot) => bot.id)),
        readRoomNeeds(),
      ])
      return newsOf(
        [...chats.filter(isListed).map(badgeMarkOf), ...seatedRoomRows(rooms, bots)].filter(
          (row) => !row.main && !row.archived,
        ),
        readPoint,
      )
    }, [readPoint]) ?? false
  )
}

/**
 * What one answer of the rows query holds: the bots it was read for, and the rows they draw.
 *
 * The order of `bots` is the order the addresses were asked for, so a caller of one bot reads its
 * bot at the front, and a bot that is gone — deleted here or on another device — is `null` there
 * rather than missing, which is how a screen tells the two apart.
 */
export interface BotChats {
  /** The bot each asked address names, in the order asked; `null` where it is gone. */
  bots: (Profile | null)[]
  /** Every chat and room of theirs, one list, each row carrying the bot it came with and its label. */
  rows: BotListRow[]
  /**
   * The bots' **Mains** — one conversation each, the chat a bot's own address opens — read out of the
   * same walk the rows are, since a Main is a chat of the bot's and only a list that draws it leaves
   * it out. A screen that says something of a bot rather than of a chat reads here rather than asking
   * the store again (the Chat list's strip), so a Main costs no query of its own.
   */
  mains: Conversation[]
}

/** An answer with the key it was read under, so one set of bots' answer cannot pass for another's. */
interface BotChatAnswer {
  key: string
  /** The bot each asked address names, in the order asked; `null` where it is gone. */
  bots: (Profile | null)[]
  /** Every chat and room of theirs, each carrying the bot it came with — and no label yet. */
  rows: ChatWithBot[]
  /** The bots' Mains, out of the same walk: the one record of theirs flagged `main`. */
  mains: Conversation[]
}

/**
 * The chats these bots' lists draw, newest first, read live, each row dated by the newest reply its
 * bot sent — and carrying `latest`, the newest message of either role, off the same tail read, so a
 * caller that lists them by when the chat last moved at all needs no second query. The rooms their
 * rosters seat are `useBotRows`'s to add: a screen reads its rows through that one door, so no
 * screen builds a list of its own.
 *
 * The tails read are the newest `BOT_CHATS` chats of the whole set, one bound over every bot the
 * answer covers (`tailedIds`), and every pinned row is read wherever its clock puts it.
 *
 * The answer names the addresses it ran for, so a screen that has moved to another set of bots draws
 * nothing rather than these rows under its own names.
 *
 * `filter` is the pill the screen has pressed, and it is what the tail read is widened by: rows the
 * Archived pill draws are read only while that pill is the one pressed, and no other pill reads a
 * tail it will not draw.
 */
function useBotChats(
  profileIds: readonly string[],
  key: string,
  filter?: ChatFilter,
  dropMain = false,
): BotChatAnswer | undefined {
  return useLiveQuery(async (): Promise<BotChatAnswer> => {
    // A bot deleted here or on another device draws no rows, and its absence stays in `bots` so the
    // caller can say so rather than showing an empty list under a bot that is gone. One read of the
    // whole set, in the order the addresses were asked for.
    const found = await db.profiles.bulkGet([...profileIds])
    const bots = profileIds.map((_, at) => found[at] ?? null)
    const held = bots.filter((bot): bot is Profile => Boolean(bot))
    if (!held.length) return { key, bots, rows: [], mains: [] }
    const byId = new Map(held.map((bot) => [bot.id, bot]))
    // The chats their lists draw — a chat nothing has been said in and no draft is holding is no row
    // (ADR 0158) — so a row left behind by a chat that never started is never drawn. One read over
    // the whole set, so the bound below is spent once for every bot.
    const listed = await listingChats(await readBotsChats(held.map((bot) => bot.id)))
    // A Main is a chat of the bot's, so the walk above already holds it — listed, dated and read
    // through the same rule — and it comes out here, before a list that draws no Main drops it: a
    // caller asking after a bot reads it rather than walking the bot's chats a second time.
    const mains = listed.filter((chat) => chat.main)
    // A list that draws no Main takes it out here, before the bound: a slot spent on a row the screen
    // never draws is a chat the reader does see left with no line at all.
    const chats = dropMain ? listed.filter((chat) => !chat.main) : listed
    const tailed = tailedIds(chats, filter)
    // A chat is read with the bot its record names, which is one of `held` by the read above.
    const rows = await Promise.all(
      chats.map((chat) => rowOfChat(chat, tailed, byId.get(chat.profileId)!)),
    )
    return { key, bots, rows, mains }
  }, [key, filter, dropMain])
}

/**
 * These bots' rows as their list draws them: the chats they hold, each dated by what arrived in it,
 * and the rooms their roster seats — one list, composed here rather than by each screen that draws
 * them. One bot's list is the single-element case: ask for one address and the answer is that bot's
 * list, exactly as it was before the query could hold more than one.
 *
 * They are **not ordered**: the list applies the clock it is drawn by (`chatList`, `ChatClock`), which
 * is the one place an order is decided. Both of a row's clocks ride the tail read, so a list that
 * orders by `latest` needs no second query and the reader's order is never the one a sort here has
 * already spent.
 */
export function useBotRows(
  profileIds: readonly string[],
  filter?: ChatFilter,
  { dropMain = false }: { dropMain?: boolean } = {},
): BotChats | undefined {
  // One key for the whole set. A caller's array is a fresh one on every render, and a query keyed on
  // its identity would re-run for every render of the screen drawing it; a bot's id never holds the
  // separator, so the key names exactly the addresses asked for.
  const key = profileIds.join("\n")
  const ids = useMemo(() => (key ? key.split("\n") : []), [key])
  const answer = useBotChats(ids, key, filter, dropMain)
  // The rooms this device lists, read by their membership: a room belongs to its Host and lists in
  // every bot its roster seats, whatever bot carried the record here (ADR 0115).
  const rooms = useRoomNeeds()
  // The answer names the addresses it ran for, so one set of bots' answer can never pass for another's.
  const fresh = answer && answer.key === key ? answer : undefined
  return useMemo(() => {
    if (!fresh) return undefined
    const bots = fresh.bots.filter((bot): bot is Profile => Boolean(bot))
    const rows = [...fresh.rows, ...seatedRoomRows(rooms ?? [], bots)]
    // Every row carries the name of the bot it belongs to, here where the rows of many bots are
    // composed: the row draws no bot name (ADR 0182), so the name is the one word a search has to find
    // a chat by (`chatList`, G10), and this file may hold React while the rule may not.
    //
    // The rows of a bot's profile gain it too, on purpose. Its rows are all one bot's, so a query naming
    // that bot keeps every row rather than none — the widening a reader sees is "all of this bot's
    // chats" where they used to see "No chats match.", which is harmless, and a rule that asked each
    // caller which list it draws would be a second rule for one field.
    return {
      bots: fresh.bots,
      rows: rows.map((row) => ({ ...row, botName: botName(row.bot) })),
      mains: fresh.mains,
    }
  }, [fresh, rooms])
}
