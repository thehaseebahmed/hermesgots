/**
 * The app's chat list as a rule: what one row says, the order the rows are drawn in, what a search
 * keeps and how many pins the list holds. The screen draws exactly this
 * (`components/chat/chat-list.tsx`), and a bot's profile draws the same rows, so the row's shape
 * lives here rather than in either of them.
 *
 * A row's line is the last thing the reader was told: the bot's newest words, and the reader's own only
 * while the bot has not answered them yet, because what they typed is not news to them. Its time is that
 * same arrival — the newest message the bot sent — because the list is ordered by what came *in*, and a
 * chat the reader has just spoken in is not one that has said anything since: it keeps the bot's last
 * word as its line and sits where that word put it. A bot that has said nothing in a chat yet keeps the
 * record's own clock and draws no line, and so does a row past `BOT_CHATS`, whose tail no screen reads.
 *
 * A row carries a second clock beside that one — `latest`, the newest message of either role — which
 * rides the same tail read, so a list can be ordered by when a chat last moved at all without paying
 * for another read: the app's Chat list reads that one, because a chat the reader has just written in
 * is the one they are in (`ChatClock`).
 *
 * A bot's **Main** is a row like any other, drawn at the app's own word (`MAIN_TITLE`) rather than the
 * host's title, and the chat rows stand in one list.
 */
import { formatDate } from "./format.ts"
import { filterByFuzzy } from "./fuzzy.ts"
import { bandRank, type ListBand } from "./item-groups.ts"
import { hasNews, runInFlight, type ReadPoint } from "./session-work.ts"
import { reasonText } from "./wait-text.ts"
import { NO_MESSAGES, plainLine } from "./words.ts"
import type { LiveRunStatus, WaitingReason } from "./hermes.ts"
import type { Conversation, Message, Profile } from "./db.ts"

/**
 * How many of the newest chats one screen reads the tail of. Every chat a list draws is a row of it —
 * a bound on the rows would put a chat out of reach — and a record is cheap; what a row costs is the
 * read of its newest message, which is what this bounds
 * (`components/chat/chat-list.tsx`, and the sidebar's one preview read here too). It is spent once
 * over every bot a list draws, not once per bot: a list of many bots reads the tails of the newest
 * `BOT_CHATS` chats of all of them, so a bound per bot would multiply the reads by the bots. Two
 * kinds have their tail read wherever their clock puts them: a pinned chat, whose pin is the
 * reader's own word that it matters, and an archived one, whose line only the Archived pill draws.
 */
export const BOT_CHATS = 50

/**
 * The word a list draws on Main: a bot's one permanent conversation is the host's Bot Chat, whose
 * title is Hermes's, so a list says the app's own word over it. A record that stops being Main reads
 * as its own thread rather than a second row called Main. A bar over the conversation names the bot
 * instead, since its title presses onto the bot's settings.
 */
export const MAIN_TITLE = "Main"

/**
 * The fields a chat's record is judged by before it is drawn as a row: the three kinds the rule never
 * touches, the two clocks it compares, and the mark a saved draft leaves.
 */
export interface ChatStanding {
  /** The bot's own Main thread, which is permanent and never hidden. */
  main?: boolean
  /** A room: nobody's chat, and a row of its own kind (ADR 0115). */
  room?: unknown
  /** Archived by the reader: put away, with the Archived pill the one way back to it. */
  archived?: boolean
  createdAt: number
  updatedAt: number
  /** When the reader saved a draft in it — the mark, and the text, every device sees (`draftAt`). */
  draftAt?: number
}

/**
 * Whether a chat has been started, as its own two clocks say: a word sent in it moves `updatedAt` past
 * the `createdAt` the New chat press minted it at. This is the one comparison `isListed` judges a chat
 * by, named on its own because a reader that must not ask about drafts — a screen leaving a chat
 * nothing was sent into — asks exactly this question and nothing else.
 */
export function hasStarted(chat: Pick<ChatStanding, "createdAt" | "updatedAt">): boolean {
  return chat.updatedAt > chat.createdAt
}

/**
 * Whether a chat is a row of a list at all (ADR 0158).
 *
 * A chat nothing has been said in is no row. The record a New chat press mints has `updatedAt` level
 * with its `createdAt`, and the pair stays level until something is sent in it — so a reader who opens
 * a chat, says nothing and steps back must find the list they left, not a row for a chat that never
 * started. It is a row the moment it holds something: a word sent in it (the clocks part) or a saved
 * draft the record carries (`draftAt`, which syncs).
 *
 * What only this device knows is the caller's to add and not this rule's to reach for: a keystroke
 * still in the queue, or a message a sync left behind a record that never moved, are `chat-rows.ts`'s
 * `listingChats`, which ORs its two device reads onto this answer.
 *
 * Two kinds are never judged by it. A bot's **Main** thread is permanent, and a bot that had not yet
 * said anything in it would otherwise open on a list with no way in. A **room** is not a chat at all:
 * its record is the Host's and arrives with its own clock.
 *
 * A fourth exemption is the archive mark's own: archiving is an act the reader took, and the Archived
 * pill is the only way back to what it kept. A chat the New chat press minted and the reader
 * put away before saying a word would otherwise be reachable from nowhere at all.
 *
 * This is a listing rule and nothing more. Nothing is deleted and no screen closes: a chat already
 * open keeps drawing from its record by id, and its row comes back on the first message or the first
 * draft kept.
 */
export function isListed(chat: ChatStanding): boolean {
  if (chat.main || chat.room || chat.archived) return true
  return hasStarted(chat) || chat.draftAt !== undefined
}

/**
 * Whether a row may be put away at all: a conversation that exists may, and a chat nothing has been
 * said in may not, because putting it away would be the one thing that took it out of the sheet that
 * is its only way in. A row already archived is always offered the way back, whatever it holds.
 *
 * A bot's **Main** is never put away (ADR 0182): it is the bot's own conversation with its host, not a chat
 * the reader made and may set aside, so no surface is offered the press.
 */
export function mayArchive(chat: ChatStanding): boolean {
  if (chat.main) return false
  return Boolean(chat.archived) || isListed(chat)
}

/**
 * The marks a reader leaves on a row, as the record carries them: when it was pinned — which is what
 * orders the pinned group — and whether they archived it out of every list but the Archived pill. A
 * record written before a mark existed carries neither, and is read rather than migrated.
 */
export interface ChatMarks {
  pinnedAt?: number
  archived?: boolean
  /** Its pushes are muted: the bell stands at the row's end, before the pin. */
  muted?: boolean
}

export type ChatRecord = Pick<
  Conversation,
  "id" | "title" | "pinned" | "updatedAt" | "newsAt" | "line" | "hermesSessionId" | "main"
> &
  ChatMarks

export type ChatTail = Pick<Message, "content" | "createdAt" | "clarify" | "approval" | "status">

/**
 * A room is a row of this list like a chat: it wears its members' pictures where a chat wears its
 * bot's, and says what its own log ends asking the reader for, since a room has no tail on this
 * device to read (ADR 0115, ADR 0116).
 */
export interface ChatListRow {
  id: string
  title: string
  line?: string
  /**
   * The name of the bot this row is of (`botName` in `bot-name.ts`): the row draws no bot name at all
   * (ADR 0182), so this is the one word a reader can still find a chat by — the search reads it beside
   * the title and the line (ADR 0182). It is put on the row where the rows of many bots are composed
   * (`chat-rows.ts`), since this rule imports no React and a name is a device's, not a record's.
   */
  botName?: string
  /**
   * The clock this row is ordered by when a list keeps the received one: the newest message the *bot*
   * sent, since a chat is as new as the last thing the reader was told. A row whose reply has not
   * arrived falls to the record's own clock.
   */
  at: number
  /**
   * The newest message of either role in the chat, where this device read its tail: a list that puts
   * the chat the reader has just written in where they are orders by this instead (`ChatClock`). It
   * rides the one tail read `at` comes from, so both clocks are on the row at no extra cost, and a row
   * past the bound — whose tail no screen read — carries none and is ordered by `at`.
   */
  latest?: number
  /**
   * The record's own moment of **news**: the run of this chat that last stopped, either way, which
   * `chat-news.ts` is the only writer of (ADR 0267). The dot reads this and the read point, and a
   * chat with no news since it was made carries none — `at` only orders and ages the row, since a
   * reply's own moment is when its turn began and a send is not news.
   */
  newsAt?: number
  pinned: boolean
  /**
   * A bot's Main: its one permanent conversation with its host, drawn at `MAIN_TITLE` rather than the
   * record's own, and offered no pin, no archive and no delete anywhere (ADR 0182).
   */
  main?: boolean
  /**
   * When the reader pinned it, so the pinned group reads the order the pins were made: the earliest on
   * top, the last pin at its bottom. Absent for a pin written before the app kept a clock, which reads
   * as the earliest and so keeps the top of the group — no stored pin is migrated to gain one.
   */
  pinnedAt?: number
  /**
   * Archived by the reader: the mark a list leaves the row out of every other pill by. Carried off the
   * record beside `pinned`, since a row is drawn from its record and from nothing else.
   */
  archived?: boolean
  /** Its pushes are muted, as the record says: the bell stands at the row's end, before the pin. */
  muted?: boolean
  /**
   * The room this row is, wearing its members' pictures: nothing at all for a chat (ADR 0126). `names`
   * is what the pictures cannot say to a reader who cannot see them, since the row's line is now the
   * last thing said in the room rather than the roster.
   */
  room?: { shown: string[]; more: number; names?: string }
  /**
   * The sentence a row says it needs the reader for, while it waits: a chat's own question or
   * approval, and a room's log ending addressed to them. It is drawn in the warning tone in place of
   * the line, the way Code's list says why a session waits, so a wait reads alike in every list.
   */
  needs?: string
  /**
   * The Hermes session this chat answers at, so the row can ask the host whether a run is in flight
   * for it — a run started on another device is invisible to this one's own messages.
   */
  session?: string
  /** This device's newest reply in the chat is still streaming: a run is in flight, here at least. */
  streaming?: boolean
}

/**
 * A row as a list's screen draws it: the row, the bot whose chat or room it is, and its label.
 *
 * One screen draws rows of many bots — the app's one list holds every bot's chats — so the row
 * carries its bot rather than the screen passing the one its address happens to name. The bot is
 * the row's identity: it is whose face stands on the row's corner (ADR 0192), whatever the disc is
 * showing, and the bot a press says the row is for. A room is nobody's chat and draws its members'
 * faces instead; the bot it carries is the one whose list drew the room, which is the first of the
 * bots asked that its roster seats.
 */
export interface BotListRow extends ChatWithBot {
  /**
   * The name this device calls the bot: the row draws no bot name (ADR 0182), so it is what the row's
   * mark announces and what the search finds the chat by (ADR 0182). Every composed row carries it, and
   * a row built without one cannot pass for a row of a list.
   */
  botName: string
}

/**
 * A row and the bot it is of, before this device's label for that bot is put on it: what a query
 * answers, and what a book of pins counts (`chat-marks.ts`), neither of which draws a name.
 */
export interface ChatWithBot extends ChatListRow {
  bot: Profile
}

/**
 * What a reply asks the reader for: its question's count, or the command it wants to run. `wait-text`
 * says the sentence, the same one Code's row says of the reason its bot's server reports, so the two
 * lists cannot word one wait differently — and every reader of a wait asks this one function, so a
 * reason cannot be read one way by a row and another by a band.
 */
export function waitReasonOf(tail: ChatTail): WaitingReason | undefined {
  if (tail.clarify && !tail.clarify.resolved)
    return { kind: "question", count: tail.clarify.questions.length }
  if (tail.approval && !tail.approval.resolved)
    return {
      kind: "approval",
      ...(tail.approval.command ? { command: tail.approval.command } : {}),
    }
  return undefined
}

/** Whether the newest reply in a chat asked the reader something they have not answered. */
export function waitsOnUser(newest: ChatTail | undefined): boolean {
  return Boolean(newest && waitReasonOf(newest))
}

/**
 * The marks a row carries from its record, so a row built by any list carries them the same way: each
 * is left off where the record says nothing, so a row states only the marks it really has.
 */
export function rowMarksOf(record: ChatMarks): ChatMarks {
  return {
    ...(record.pinnedAt !== undefined ? { pinnedAt: record.pinnedAt } : {}),
    ...(record.archived ? { archived: true } : {}),
    ...(record.muted ? { muted: true } : {}),
  }
}

/**
 * A row's line from the words it says: one plain line, or the fallback where it says nothing. The
 * one rule every line is drawn by, whichever store the words were read from.
 */
export const lineOf = (words: string) => plainLine(words) ?? NO_MESSAGES

/**
 * One chat's row, from its record, the newest message this device holds for it and the newest *reply*
 * it holds. The line is the reply's words — the last thing the reader was told — and the reader's own
 * message stands in for it only while the bot has not answered them; `at` is that reply's, so the list
 * is ordered by what was received in it. A chat with no reply yet falls to its record's clock, since
 * nothing has arrived in it to date it by.
 *
 * `reply` is also the row a question or an approval can sit on, and it defaults to the newest message
 * for a caller that has only the one read: a list that reads the tail of any role still asks this of
 * the reply under the reader's own last message, or typing in a chat would clear a mark the answer is
 * still owed.
 */
export function chatRowOf(
  chat: ChatRecord,
  newest?: ChatTail,
  reply: ChatTail | undefined = newest,
): ChatListRow {
  const reason = reply ? waitReasonOf(reply) : undefined
  return {
    id: chat.id,
    // Main is the host's record with Hermes's title ("Bot Chat"); the app says its own word over it.
    title: chat.main ? MAIN_TITLE : chat.title,
    line: lineOf((reply ?? newest)?.content ?? ""),
    at: reply?.createdAt ?? chat.updatedAt,
    newsAt: chat.newsAt,
    ...(newest ? { latest: newest.createdAt } : {}),
    pinned: Boolean(chat.pinned),
    ...rowMarksOf(chat),
    ...(chat.main ? { main: true } : {}),
    ...(chat.hermesSessionId ? { session: chat.hermesSessionId } : {}),
    // Nothing settled in a chat whose newest reply is still being written.
    ...(newest?.status === "streaming" ? { streaming: true } : {}),
    ...(reason ? { needs: reasonText(reason) } : {}),
  }
}

/**
 * The clock a list orders its rows by. `at` is the newest word the bot sent, so a chat is as new as
 * the last thing the reader was told; `latest` is the newest message of either role, which is the
 * clock the app's Chat list reads: a chat the reader has just written in is where they are, so it
 * stands on top. `at` remains the rule's own default for a list that names no clock.
 *
 * The list is the one owner of this: `chatList` applies it as the rows are drawn, and no query that
 * answers rows orders them by a clock of its own, since a second order would be the one the reader
 * sees (ADR 0161).
 */
export type ChatClock = "at" | "latest"

/** A row's clock as the list asked for it: its `latest` where a tail was read, and its `at` otherwise. */
function clockOf(row: Pick<ChatListRow, "at" | "latest">, clock: ChatClock): number {
  return clock === "latest" ? (row.latest ?? row.at) : row.at
}

/**
 * The band a chat's row stands in: what it waits on the reader for, what runs in it, and nothing at
 * rest. A chat is never Ready — that is a pull request's claim, and a chat holds none (`listsAsChat`
 * keeps a project's session out of a chat list) — so the ladder has four bands here, not five.
 *
 * `live` is what the host says of the chat's session: a run started on another device is in flight
 * here too, and a reply this device still streams is one as well (`runInFlight`), unless the row
 * already waits on the reader — a wait outranks the run that moved past it.
 */
export function chatBand(
  row: Pick<ChatListRow, "needs" | "streaming">,
  live?: LiveRunStatus,
): ListBand {
  const waiting = Boolean(row.needs)
  if (waiting) return "waiting"
  return runInFlight(live, { streaming: row.streaming, waiting }) ? "running" : "idle"
}

/** What a band reads of a row: the band it stands in, with a pin above every band. */
export type BandOf<T> = (row: T) => ListBand

/** The band a row of a flat list stands in, a pin read where a pin is. */
export const pinnedBand = (pinned: boolean, band: ListBand): ListBand => (pinned ? "pinned" : band)

/**
 * A row's place in the list's one order: a pinned row first, then the ladder's bands — what waits,
 * what a green pull request left, what runs, what rests — and inside a band what was last said, the
 * newest on top, ties by id so every device draws them alike. A pin's own band reads the order the
 * pins were made — `pinnedAt` ascending, the earliest on top, and a pin written before the app kept a
 * clock reading as the earliest. Named on its own so a list that draws the same rows for another
 * screen — the app's one Chat list, Home's own — ranks them by the same rule.
 *
 * `clock` is the row's own time the band is read by (`ChatClock`): one rule for every list, so none
 * can order the same rows two ways. `bandOf` is the ladder a list hands in; a list that names none
 * keeps the order it had before the ladder existed — a pin, then the clock — since some lists draw
 * rows with no state to band by.
 */
export function compareChatOrder<
  T extends Pick<ChatListRow, "id" | "at" | "latest" | "pinned" | "pinnedAt">,
>(a: T, b: T, clock: ChatClock = "at", bandOf?: BandOf<T>): number {
  if (bandOf) {
    const band = bandRank(bandOf(a)) - bandRank(bandOf(b))
    if (band) return band
    if (bandOf(a) === "pinned") {
      const pin = (a.pinnedAt ?? 0) - (b.pinnedAt ?? 0)
      if (pin) return pin
    }
    return clockOf(b, clock) - clockOf(a, clock) || (a.id < b.id ? -1 : 1)
  }
  const band = Number(b.pinned) - Number(a.pinned)
  if (band) return band
  if (a.pinned) {
    const pin = (a.pinnedAt ?? 0) - (b.pinnedAt ?? 0)
    if (pin) return pin
  }
  return clockOf(b, clock) - clockOf(a, clock) || (a.id < b.id ? -1 : 1)
}

/**
 * The list's one order, applied: one flat band — a second ordering rule would move rows under the
 * reader.
 */
export function orderChatRows<T extends ChatListRow>(
  rows: readonly T[],
  clock: ChatClock = "at",
  bandOf?: BandOf<T>,
): T[] {
  return [...rows].sort((a, b) => compareChatOrder(a, b, clock, bandOf))
}

/**
 * The rows the list draws for a search: the order above, narrowed to the chats whose title, last line
 * or bot answers the query through the matcher Code's list uses. The bot's label is one of those
 * words because the row no longer draws the bot's name (ADR 0182) — so "Hermes" finds Hermes's chats,
 * which is the one thing a reader can no longer read off the row to narrow by. A search narrows the
 * list, it never re-orders it — which is why it is handed the same clock the list is drawn by.
 *
 * Generic over the row, so a list whose rows carry more than a row — their bot — draws those rows
 * back rather than a row stripped of them.
 */
export function chatList<T extends ChatListRow>(
  rows: readonly T[],
  query: string,
  clock: ChatClock = "at",
  bandOf?: BandOf<T>,
): T[] {
  return filterByFuzzy(orderChatRows(rows, clock, bandOf), query, (row) => [
    row.title,
    row.line,
    row.botName,
  ])
}

/**
 * How many rows the app may pin: one book of pins for the app, over every bot's chats, rooms and runs
 * alike (ADR 0182). The pinned group is read as one glance however many lists draw it, so the cap is the
 * app's and not one list's — a cap counted per list would show five per bot while saying five.
 */
export const PIN_LIMIT = 5

/**
 * The list's pins, in the order they were handed over — what the cap is counted from. A pinned row
 * the reader archived is no pin: archiving clears the pin in the same write, and a pin that
 * answered a merge from a device that had not archived yet sits behind the Archived pill, out of the
 * pinned group every list draws — so counting it would spend one of the five on a pin no reader sees.
 */
export function pinsOf(rows: readonly ChatListRow[]): ChatListRow[] {
  return rows.filter((row) => row.pinned && !row.archived)
}

/** The cap as the sentence names it — a line says "Five pins", not "5 pins". */
const IN_WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"]

/**
 * The app's own sentence for a full book of pins, saying what has to happen first: the toast a press
 * from a bar's `…` is answered with, since a bar holds no cap to read and learns of it only from the
 * refused write (ADR 0196).
 */
export const PIN_FULL_SUBTITLE = `${IN_WORDS[PIN_LIMIT] ?? PIN_LIMIT} pins is the most the app holds. Unpin one to make room.`

/** What the mark on one row says without reading the app's book: whether a Pin is offered here,
 * and whether it is on. The cap is the book's, not the row's — this is the half a bar can afford. */
export interface PinMark {
  /** Whether the mark belongs on the row: Main stands where it stands, and an archived row is drawn
   * by the Archived pill alone, so neither is offered a pin no list could show. */
  offered: boolean
  checked: boolean
}

/**
 * The mark a Pin row can be offered on, read off the row alone — no book of pins, so a bar's `…` can
 * ask it without mounting every room's row and its Host's log (ADR 0196).
 */
export function pinMarkOf(row: Pick<ChatRecord, "pinned" | "archived" | "main">): PinMark {
  const checked = Boolean(row.pinned)
  if (row.main || row.archived) return { offered: false, checked }
  return { offered: true, checked }
}

/**
 * The pills the Chat list narrows its rows by, in the order they stand. A filter only narrows: the one
 * pressed keeps the rows it names and the list's own order decides where they sit. Archived stands
 * straight after Unread because it is the one pill a reader reaches for after the rows that want
 * them: what they set aside is one press further on, and nowhere else.
 */
export type ChatFilter = "all" | "unread" | "archived" | "chats" | "rooms"

/**
 * The pills, each with the words it wears and the sentence it says when it keeps nothing. The sentence
 * lives here rather than on the screen so a pill and its emptiness cannot be worded apart, the way the
 * search's own emptiness is `chatList`'s to keep. All's sentence is the list's emptiness with nothing
 * narrowing it, so an empty bot says "No chats yet." — and so does one whose every chat is archived —
 * while a pill holding nothing says its own.
 */
export const CHAT_FILTERS: readonly { key: ChatFilter; label: string; empty: string }[] = [
  { key: "all", label: "All", empty: "No chats yet." },
  { key: "unread", label: "Unread", empty: "No unread chats." },
  { key: "archived", label: "Archived", empty: "No archived chats." },
  { key: "chats", label: "Chats", empty: "No chats." },
  { key: "rooms", label: "Rooms", empty: "No rooms." },
]

/**
 * Whether a pill is a row's at all, before it is about kinds or marks: the archive mark's one rule.
 * Archived keeps an archived row and every other pill drops one — `all` included, which is what keeps
 * an archived row out of a search over any other pill, since the pill narrows first and the search
 * narrows what it kept.
 */
export function keptBy(pill: ChatFilter, row: Pick<ChatListRow, "archived">): boolean {
  return pill === "archived" ? Boolean(row.archived) : !row.archived
}

/**
 * What each pill keeps, once the archive mark has answered for the row: Unread is the row's own dot
 * (`hasNews`, with the same read point — a row made before its chat had any news carries none),
 * Chats is a row that is not a room, and a room's is the row's own marker — so the two kinds
 * partition the rows nobody archived, and the pill, its dot and its sentence cannot disagree. `all`
 * and `archived` select by nothing else, which is what leaves the archive rule in `keptBy` alone.
 */
const KEEPS: Record<ChatFilter, (row: ChatListRow, readPoint: ReadPoint) => boolean> = {
  all: () => true,
  unread: (row, readPoint) => hasNews(row.newsAt ?? 0, readPoint(row.id)),
  archived: () => true,
  chats: (row) => !row.room,
  rooms: (row) => Boolean(row.room),
}

/** The rows one pill keeps, in the order they were handed over. A filter never re-orders the list. */
export function filterChatRows<T extends ChatListRow>(
  rows: readonly T[],
  filter: ChatFilter,
  readPoint: ReadPoint,
): T[] {
  return rows.filter((row) => keptBy(filter, row) && KEEPS[filter](row, readPoint))
}

/**
 * The bots that stand over the list while a pill is pressed (ADR 0211). The strip over the rows is a
 * map of the doors under them, so a pill narrows it as it narrows them: a bot is kept while the pill
 * keeps something of its own.
 *
 * Something of its own is one of its rows, or its **Main** — no row of this list (ADR 0182), but the
 * very news its tile's dot wears (ADR 0205), so a pill that hid a bot whose own tile says it has news
 * would draw a lie. All is the one pill that keeps every bot: a reader pressing it is asking for who
 * there is, and a bot with nothing to show yet is still a door.
 *
 * `rows` and `mains` are what the list's one query answered (`useBotRows`), narrowed here rather than
 * there so the strip and the rows under it cannot be read by two rules. The bots keep the order they
 * are handed in.
 */
export function keptBots<B extends { id: string }>(
  bots: readonly B[],
  rows: readonly ChatWithBot[],
  mains: readonly Conversation[],
  filter: ChatFilter,
  readPoint: ReadPoint,
): B[] {
  if (filter === "all") return [...bots]
  const kept = new Set(filterChatRows(rows, filter, readPoint).map((row) => row.bot.id))
  for (const main of mains) {
    // A Main is judged by `keptBy` and `KEEPS` like any other row, off the record it is: archived it
    // never is, and a room, a run and a chat it is none of.
    if (filterChatRows([chatRowOf(main)], filter, readPoint).length) kept.add(main.profileId)
  }
  return bots.filter((bot) => kept.has(bot.id))
}

/** What a pill says when it keeps nothing, by its key. */
export function emptyOf(filter: ChatFilter): string {
  return (CHAT_FILTERS.find((entry) => entry.key === filter) ?? CHAT_FILTERS[0]).empty
}

const DAY_MS = 86_400_000
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "short" })

/**
 * How old a row is, as the list says it: how long ago within the day, and the date itself beyond
 * that, since "3 days ago" is not what a reader wants off a list they scan down.
 *
 * The formatters are built once: a row asks this on every render, and a list holds fifty of them.
 */
export function chatAge(at: number, now: number) {
  if (now - at >= DAY_MS) return formatDate(at)
  const seconds = Math.round((at - now) / 1000)
  if (Math.abs(seconds) >= 3_600) return relative.format(Math.round(seconds / 3_600), "hour")
  if (Math.abs(seconds) >= 60) return relative.format(Math.round(seconds / 60), "minute")
  return relative.format(seconds, "second")
}
