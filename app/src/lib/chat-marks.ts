/**
 * A reader's own marks on a conversation — pinned, and archived — as the one writer of them: a pin
 * carries the clock its place in the pinned group is ordered by, and archiving takes the pin with it,
 * so no pin is left behind the Archived pill where no list could turn it off.
 *
 * A chat's and a run's marks go through `updateConversation`, which stamps `changedAt`, so the next
 * sync pass carries the mark to every device. Their archive is Hermes's own flag and not this app's
 * mark (ADR 0159): where the bot's plugin can write it, the press writes it on the Host too, so the
 * session leaves every Hermes surface as well. A room's are the reader's rather than the Host's (ADR
 * 0121): its row's `changedAt` is the Host's clock and stays it, the marks are stamped in a field of
 * their own, and the pass that carries them is the bots' whose roster seats the room (ADR 0157). The
 * rule that reads the marks — the cap — is `chat-list.ts`'s: this module writes a mark, counts the
 * app's book of pins before it writes one, and says whether the write made it.
 */
import { useCallback, useEffect, useRef } from "react"

import { chatRowOf, PIN_LIMIT, pinsOf, type ChatListRow } from "./chat-list"
import { listingChats, readBotsChats, seatedRoomRows } from "./chat-rows"
import { hasServer, serverConfig } from "./connection"
import {
  db,
  listProfiles,
  updateConversation,
  type Conversation,
  type Profile,
  type Room,
} from "./db"
import { hasPluginFeature, hostAnswered, setSessionArchived, setSessionPinned } from "./hermes"
import { noteFailure, quietly } from "./report"
import { readRoomNeeds, type RoomNeedsRow } from "./room"
import { seatingBots } from "./rooms"
import { syncChatsOf } from "./sync"

/**
 * Pins a conversation, or unpins it, and answers whether the write was made: `false` where a sixth pin
 * was refused, which is what lets a caller say so rather than leave a switch flipped over a mark
 * nothing wrote.
 *
 * The flag and the clock it is ordered by are one write: a pin without a clock would land on top of
 * every pin made before it, and a clock without its pin would reorder the group the moment one was
 * made. Unpinning is never refused — it is what makes room.
 *
 * The cap is held here and not only by the switch that offers it (`pinSwitchOf`): a switch is one way
 * in, and a pin written straight through this function — by a screen, a queue, or a caller this build
 * has not written yet — would spend a slot the app has not got. The cap is one book of pins over every
 * bot the app draws, so a sixth pin is refused whatever bot or list it was pressed in (ADR 0182); a pin
 * already made is no sixth and is never taken away, so a device that holds more than five keeps every
 * one of them and only new pins are refused.
 */
export async function setPinned(id: string, on: boolean): Promise<boolean> {
  const now = Date.now()
  // One pair of marks for either kind of row: a room is no different a row to mark, and `0` is only
  // ever the wire's way of saying "no pin", never this device's (`sync.ts` spells it there).
  const marks = on ? { pinned: true, pinnedAt: now } : { pinned: undefined, pinnedAt: undefined }
  const row = await db.conversations.get(id)
  // A bot's Main is not the reader's to mark (ADR 0182): it stands where it stands on every surface, so the
  // press is refused here rather than only by the switch that offers it.
  if (row?.main) return false
  // A row that already carries its pin is no sixth: the app may hold more than five pins from before
  // this cap, and nothing this press does takes one away.
  if (on && row && !row.pinned && !(await hasRoomForPin(row.id))) return false
  const room = row?.room
  if (row && room) {
    await markRoom(row, room, marks, now)
    return true
  }
  await updateConversation(id, marks)
  // A row this device no longer holds: nothing was written, so no pin stands.
  if (!row) return false
  if (await writeSessionPin(row, on)) {
    // Refused: Main stands where it stands, so the pin written above comes back off the row.
    await updateConversation(id, { pinned: row.pinned, pinnedAt: row.pinnedAt })
    return false
  }
  return true
}

/**
 * Archives a conversation out of every list but the Archived pill, or brings it back. Archiving
 * clears the pin in the same write — a pin sitting behind the pill could not be unpinned from any
 * list, and the cap counts pins — while unarchiving leaves the row as unpinned as archiving made it.
 * A room takes both the same way.
 *
 * A chat's, a run's and a code session's archive is Hermes's own (`sessions.archived`), not a mark
 * this app owns (ADR 0159, ADR 0235): where the bot can be asked and its plugin advertises
 * `session_archive`, the flag is written on the Host too, so the session leaves `hermes sessions
 * list`, `/resume` and the Desktop's list as well. The row here is written first and either way —
 * the press is drawn at once, and a chat whose session has gone still reads as one the reader put
 * away. A host that can't hold the
 * flag answers `host: false`, and this device's mark is all the archive there is, exactly as before.
 * A host that **refuses** the write — a 409, the one answer that says this chat may not be marked
 * so — takes the mark back off the row: the refusal is the truth, and a mark left behind it is a row
 * out of every list that no surface can bring back.
 *
 * The answer is whether the mark stood: `false` where the write was refused — Main's, a Host's 409,
 * or a row this device no longer holds, so nothing was written — which is what lets a caller that
 * steps the reader off the conversation hold the step for a row that was never put away.
 */
export async function setArchived(id: string, on: boolean): Promise<boolean> {
  const marked = await markArchivedHere(id, on)
  if (!marked.host) return marked.stood
  if (await writeSessionArchive(marked.row, on)) {
    await undoArchiveHere(marked.row)
    return false
  }
  return true
}

/** What the device half of an archive wrote, and whether the row's host has a flag of its own to ask. */
export type ArchivedHere =
  | { stood: boolean; host: false; row?: Conversation }
  | { stood: true; host: true; row: Conversation }

/**
 * The device half of an archive, as every surface writes it: the mark on the row, or a room's own
 * mark and the pass that carries it. `row` is the record as it stood before the write, which is what
 * an archive the host refuses is put back to (`undoArchiveHere`); `host` says the row is a chat or a
 * run whose Hermes flag is still to be asked for (`writeSessionArchive`, or a selection's batch).
 */
export async function markArchivedHere(id: string, on: boolean): Promise<ArchivedHere> {
  const now = Date.now()
  // An unarchive drops the `discardedAt` a device wrote before a session's archive had its own name
  // (ADR 0235): the old mark reads as archived, so leaving it would put the row straight back.
  const marks = on
    ? { archived: true, pinned: undefined, pinnedAt: undefined }
    : { archived: undefined, discardedAt: undefined }
  const row = await db.conversations.get(id)
  // Main is never put away, on any Host (ADR 0182): nothing is written on the row and nothing is asked of
  // the Host, so no press can leave a bot without the conversation its screen opens on. An
  // **unarchive** is always allowed, though: a device that put a Main away before the plugin's flag
  // reached it would otherwise be stranded under the Archived pill, with no list that could bring
  // the row back.
  if (row?.main && on) return { stood: false, host: false, row }
  const room = row?.room
  // A room's mark is this device's own and is never refused: the row is written, and the pass that
  // carries it is fired behind the press.
  if (row && room) {
    await markRoom(row, room, marks, now)
    return { stood: true, host: false, row }
  }
  await updateConversation(id, marks)
  // A row this device no longer holds: nothing was written, so no mark stands.
  if (!row) return { stood: false, host: false }
  return { stood: true, host: true, row }
}

/**
 * An archive the host refused, taken back: the row goes back to the marks it carried, in one write,
 * so the switch the press turned reads what every surface reads.
 */
export async function undoArchiveHere(row: Conversation) {
  await updateConversation(row.id, {
    archived: row.archived,
    pinned: row.pinned,
    pinnedAt: row.pinnedAt,
  })
}

/**
 * The Archive press a conversation's surfaces share: one latch while the write is out, one write,
 * and the step back only once the mark stood — a row that was never put away is no way out of the
 * conversation (ADR 0154). A chat's `…` and the Edit sheet that keeps a room's or a run's mark both
 * draw it, so neither can write twice or step back on a refusal.
 *
 * `resetWhen` is the sheet's opening, which hands the latch back for the next visit; a menu that
 * unmounts on its press names none.
 */
export function useArchivePress(onArchived?: () => void, resetWhen = false) {
  const pressed = useRef(false)
  useEffect(() => {
    if (resetWhen) pressed.current = false
  }, [resetWhen])
  return useCallback(
    (chat: Pick<Conversation, "id" | "archived">) => {
      const on = !chat.archived
      // One press is one write and one step back, even while the menu or sheet stays interactive.
      if (on) {
        if (pressed.current) return
        pressed.current = true
      }
      // The mark is written at once and the host's flag asked for behind it (ADR 0159); the step
      // back waits for the write's answer.
      void setArchived(chat.id, on)
        .catch(quietly("Archiving a chat"))
        .then((stood) => {
          if (!on) return
          if (!stood) {
            pressed.current = false
            return
          }
          onArchived?.()
        })
    },
    [onArchived],
  )
}

/**
 * Hermes's archive flag for one chat's session, where the Host can be asked for it, answering whether
 * the Host **refused** it.
 *
 * Two gates, held here and not by the sheet: a bot this device can call at all (`hasServer`), and a
 * plugin new enough to write the flag — `session_archive` (ADR 0159). An older plugin stores the
 * record and nothing else, so asking it would be a request whose answer the app would ignore; a
 * failed ask is swallowed for the same reason, since the write above is already the reader's mark.
 * A refusal is the one failure that is an answer about the row rather than about the wire — Main is
 * the chat a Host refuses (409) — so it is the one a caller must undo.
 */
export async function writeSessionArchive(row: Conversation, on: boolean): Promise<boolean> {
  const bot = await db.profiles.get(row.profileId)
  if (!hasServer(bot)) return false
  const config = serverConfig(bot)
  try {
    if (!(await hasPluginFeature(config, "session_archive"))) return false
    await setSessionArchived(config, row.id, on)
    return false
  } catch (error) {
    // A 409 is the one failure that is an answer about the row, and the caller takes the mark back.
    if (hostAnswered(error) && error.status === 409) return true
    // Away, or a Host from before the route: the mark on the row above is what this device reads, and
    // the failure is noted rather than swallowed, so a plugin that stops answering is still seen.
    noteFailure("Archiving the session on its host", error)
    return false
  }
}

/**
 * Hermes's pin flag for one chat's session, where the Host can be asked for it, answering whether the
 * Host **refused** it.
 *
 * A pin is Hermes's, as an archive is (ADR 0204): the flag is what spares the chat from Hermes's idle
 * auto-archive sweep and stands it at the top of `hermes sessions list` too. The same two gates as
 * the archive, held here and not by the switch: a bot this device can call at all (`hasServer`), and
 * a plugin new enough to write the flag — `session_pin`. A failed ask is swallowed and noted, since
 * the pin on the record above is already the reader's mark; a 409 is the one answer about the row,
 * and the caller takes the pin back off. A failed **unpin** leaves Hermes's flag standing, so the next
 * list answer lays the pin back: the host is the truth, as it is for the archive (ADR 0159).
 */
async function writeSessionPin(row: Conversation, on: boolean): Promise<boolean> {
  const bot = await db.profiles.get(row.profileId)
  if (!hasServer(bot)) return false
  const config = serverConfig(bot)
  try {
    if (!(await hasPluginFeature(config, "session_pin"))) return false
    await setSessionPinned(config, row.id, on)
    return false
  } catch (error) {
    if (hostAnswered(error) && error.status === 409) return true
    // A chat nothing has been said in has no session for the host to pin yet; that is not a failure.
    if (hostAnswered(error) && error.status === 404) return false
    noteFailure("Pinning the session on its host", error)
    return false
  }
}

/** The book's record half: the bots this device holds, and the rows of theirs that are pins. */
interface PinBook {
  bots: Profile[]
  rows: ChatListRow[]
}

/**
 * The chats that are pins, over every bot this device holds — the half of the book that is a record.
 *
 * A book is `pinned && !archived` rows, so the pins are what a listing pass is asked of, not every chat
 * on the device: one read of the records, narrowed to the pins, and only a pin no list would draw
 * (one nothing was said in, with no draft holding it) is dropped. No tail is read: a pin and its
 * archive mark are on the record.
 *
 * Every bot, not only the ones the lists draw: a bot turned off is hidden and its pins are not —
 * counting those as free would let a reader pin five more of another bot and turn the first back on
 * into a book of ten, with every new pin refused from then on.
 */
async function readPinBook(): Promise<PinBook> {
  const bots = await listProfiles()
  const held = await readBotsChats(bots.map((bot) => bot.id))
  const pins = await listingChats(held.filter((chat) => chat.pinned && !chat.archived))
  return { bots, rows: pins.map((chat) => chatRowOf(chat)) }
}

/**
 * The whole book: the pinned chats and the rooms the bots' rosters seat, which is the composition both
 * the switch that offers a pin and the write that makes it read — one book, so the two cannot count
 * different pins.
 */
function bookOf(book: PinBook, rooms: readonly RoomNeedsRow[]): ChatListRow[] {
  return pinsOf([...book.rows, ...seatedRoomRows(rooms, book.bots)])
}

/**
 * Whether the app's one book of pins has room for one more, with the row being pinned left out of the
 * count: a pin already made is no sixth, so a book holding five with this row among them still has
 * room for the pin it has.
 *
 * One book and not one list's: the pinned band is read as one glance across every bot (ADR 0182), so the
 * same five bound the whole app.
 */
async function hasRoomForPin(exceptId: string): Promise<boolean> {
  const book = bookOf(await readPinBook(), await readRoomNeeds())
  return book.filter((row) => row.id !== exceptId).length < PIN_LIMIT
}

/**
 * A room's marks, and the clock they were made at, written onto its row and carried to the Host.
 *
 * The write is `db.conversations.update` and not `updateConversation`: a room's `changedAt` is the
 * Host's own clock, and a reader's press in it would make the projection's idempotence check rewrite
 * the row on every read — and `useRoomNeeds` pull the room's log for a pin. `roomMarksAt` is what a
 * merge compares instead, so a projection that left the Host before this press cannot undo it.
 *
 * The record goes to every bot whose roster seats the room, since any of a room's bots may carry it
 * (ADR 0115) and the mark has to read from every list that draws the room (ADR 0157). The pass is not
 * awaited: the mark is written, and reaching the Host must not hold the switch just turned.
 */
async function markRoom(
  row: Conversation,
  room: Room,
  marks: Pick<Conversation, "pinned" | "pinnedAt" | "archived">,
  marksAt: number,
) {
  await db.conversations.update(row.id, { ...marks, roomMarksAt: marksAt })
  const bots = new Map((await db.profiles.toArray()).map((bot) => [bot.id, bot]))
  const seated = seatingBots(room, row, bots).map((bot) => bot.id)
  if (seated.length) void syncChatsOf(seated)
}
