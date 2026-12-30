/**
 * A selection's writes, in one place: Archive, Resolve and Delete over many rows at once.
 *
 * Each row goes through the write its own `…` already makes — a chat's, a code session's and a room's
 * are three different acts, and a batch must not invent a fourth. So an Archive is a chat's flag or a
 * session's stop-and-close-then-flag, row by row (ADR 0235), a Resolve is the row's own `resolvedAt`,
 * and a Delete asks a session's host to close its work, disbands a room through the bot that answers
 * for it, and takes the row off this device.
 *
 * **A batch is best-effort.** One row the host refuses does not stop the rest, and the count that
 * failed is told once at the end rather than one write at a time: a reader who asked for five has
 * asked for each of them, not for all or nothing.
 *
 * **A batch runs in the background** (`startBatch`). The selection is put away at the press and the
 * rows are written side by side behind it, so no host's answer holds the screen, a bar, or the rows
 * that do not wait on it.
 *
 * **A batch is finished on the host where the host can** (`POST batch`, feature `batch`). Each bot's
 * rows are handed over in one request, and the plugin writes Hermes's flag, starts a session's close
 * and disbands a room there, so a reader who closes the app the moment after the press still has
 * the whole pick done. Only a bot whose plugin predates the route is written row by row from here.
 */
import { deleteChat } from "@/components/chat/delete-chat"

import { stopMessage } from "./chat"
import { markArchivedHere, setArchived, undoArchiveHere, writeSessionArchive } from "./chat-marks"
import { chatOwner } from "./chat-owner"
import { hasServer, serverConfig } from "./connection"
import { db, deleteConversation, updateConversation, type Conversation, type Profile } from "./db"
import {
  hasPluginFeature,
  readHostBatch,
  startHostBatch,
  type HostBatch,
  type HostBatchRow,
} from "./hermes"
import { noteFailure, quietly } from "./report"
import { disbandRoomNow } from "./room-writes"
import { kindOf, type BulkVerb } from "./selection"
import { tell } from "./tell"
import { randomId } from "./utils"
import { closeSessionWork } from "./workspace"

/** One row the batch could not write, with the reason it was refused. */
export interface BatchRefusal {
  id: string
  error: unknown
}

/**
 * The close a session's own Archive and Delete ask for on their way out: the host puts its work down
 * behind the row, and nothing here waits on it — `closeSession` in `routes/chat.tsx` is the same for
 * one row, and a batch must not stall where the row does not. The close reports its own refusal, so
 * there is nothing for the batch's count to add.
 */
function closeBehind(chat: Conversation, bot: Profile) {
  void closeSessionWork(chat, bot).catch(quietly("Closing a session"))
}

/**
 * Archives every row, one write each, as each row's own `…` archives it (ADR 0235). A code session's
 * Archive stops its run here and asks its host to close what it left, then takes the flag; a chat or a
 * room only takes the flag, and a pick of those never reads the bots at all.
 */
export async function archiveSelection(rows: readonly Conversation[]): Promise<BatchRefusal[]> {
  const bots = rows.some((chat) => chat.projectId)
    ? new Map((await db.profiles.toArray()).map((bot) => [bot.id, bot]))
    : null
  return await each(rows, async (chat) => {
    const bot = chat.projectId && bots ? chatOwner(chat, bots).bot : undefined
    if (bot) {
      stopMessage(chat.id)
      closeBehind(chat, bot)
    }
    await setArchived(chat.id, true)
  })
}

/** Resolves every code session: the same flip its own menu makes, on this device alone. */
export async function resolveSelection(rows: readonly Conversation[]): Promise<BatchRefusal[]> {
  const at = Date.now()
  return await each(rows, (chat) => updateConversation(chat.id, { resolvedAt: at }))
}

/**
 * Takes every row away, each by the act its own kind ends with (ADR 0116): a code session's work is
 * closed on its host before the row goes, a room is disbanded through the bot that answers for it —
 * the host's own record takes the row with it — and a plain chat's row is simply dropped, since
 * Hermes keeps its copy.
 */
export async function deleteSelection(rows: readonly Conversation[]): Promise<BatchRefusal[]> {
  const bots = new Map((await db.profiles.toArray()).map((bot) => [bot.id, bot]))
  return await each(rows, async (chat) => {
    if (chat.room) {
      const bot = chatOwner(chat, bots).bot
      if (!bot) throw new Error("No bot of this device answers for that room.")
      await disbandRoomNow(bot, chat.id, randomId())
      return
    }
    const bot = chatOwner(chat, bots).bot
    if (chat.projectId && bot) closeBehind(chat, bot)
    // A chat's own delete, shared with the row's `…` rather than written twice: a step added there is a
    // step the batch takes too, and it stops this device's turn as the session's own Delete does.
    await deleteChat(chat)
  })
}

/**
 * How many rows of a batch are written at once. Rows go side by side, so one host that is slow to
 * answer — or one that never does, until its timeout — holds up only the rows waiting on it, never the
 * whole pick; a small pool rather than every row at once, so a pick of fifty is not fifty asks landing
 * on one host in the same instant.
 */
const BATCH_LANES = 4

/** One write per row, side by side, the refusals gathered rather than thrown: what a batch is and how it fails. */
async function each(
  rows: readonly Conversation[],
  write: (chat: Conversation) => Promise<unknown>,
): Promise<BatchRefusal[]> {
  const refused: BatchRefusal[] = []
  let next = 0
  const lane = async () => {
    while (next < rows.length) {
      const chat = rows[next++]
      try {
        await write(chat)
      } catch (error) {
        noteFailure("Writing a selection", error)
        refused.push({ id: chat.id, error })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(BATCH_LANES, rows.length) }, lane))
  return refused
}

/** How soon a batch the host took is first read back, how often after that, and for how long. */
const HOST_BATCH_FIRST_MS = 250
const HOST_BATCH_POLL_MS = 1_000
const HOST_BATCH_FOLLOW_MS = 2 * 60_000
/** Reads in a row that may fail before the follow stops: one lost read is not a lost batch. */
const HOST_BATCH_MISSES = 3

/**
 * A session with no Hermes session of its own has nothing on a host to close, so it travels as a
 * chat: the host's batch needs a session's id to close its work.
 */
function hostRow(chat: Conversation): HostBatchRow {
  const kind = kindOf(chat)
  if (kind === "session" && chat.hermesSessionId)
    return { id: chat.id, kind, session: chat.hermesSessionId }
  return { id: chat.id, kind: kind === "room" ? "room" : "chat" }
}

/** How a batch the host took ended, as far as this device saw it while it was open. */
type Followed =
  | { end: "done"; refused: { id: string; error: string }[] }
  /** The host no longer holds the batch — it restarted after taking it — so none of it was written. */
  | { end: "lost" }
  /** Still running when the follow stopped, or the host stopped answering: it finishes there. */
  | { end: "unknown" }

/**
 * Reads a batch the host took back until it is done, while this app is open. A read that fails is
 * tried again a few times; a batch that outlives the follow, or a host that stays away, ends it as
 * `unknown` — the host finishes it all the same, and its rows reach this device through the lists.
 */
async function followHostBatch(bot: Profile, taken: HostBatch): Promise<Followed> {
  const config = serverConfig(bot)
  const until = Date.now() + HOST_BATCH_FOLLOW_MS
  let batch = taken
  let misses = 0
  let wait = HOST_BATCH_FIRST_MS
  while (batch.state === "running" && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, wait))
    wait = HOST_BATCH_POLL_MS
    try {
      batch = await readHostBatch(config, batch.id)
      misses = 0
    } catch (error) {
      noteFailure("Reading a selection's batch", error)
      if (++misses >= HOST_BATCH_MISSES) return { end: "unknown" }
    }
  }
  if (batch.state === "done") return { end: "done", refused: batch.refused }
  return batch.state === "none" ? { end: "lost" } : { end: "unknown" }
}

/**
 * Hands one bot's rows to its host, once more on a failed ask under the same id: an ask whose answer
 * was lost reads back the batch it already started rather than starting a second. `null` where the
 * host never took it.
 */
async function handTo(
  bot: Profile,
  id: string,
  verb: "archive" | "delete",
  rows: readonly HostBatchRow[],
): Promise<HostBatch | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await startHostBatch(serverConfig(bot), id, verb, rows)
    } catch (error) {
      noteFailure("Handing a selection to its host", error)
    }
  }
  return null
}

/**
 * The host half of each row, asked row by row from here: what a host that will not take a batch —
 * or that lost one it took — is asked instead. The device half is already written, so only the host
 * is asked again: Hermes's flag (an archive it refuses is taken back), a session's close and a room's
 * disband.
 */
async function hostHalfByRow(
  verb: "archive" | "delete",
  bot: Profile,
  rows: readonly Conversation[],
  before: Map<string, Conversation>,
): Promise<BatchRefusal[]> {
  return await each(rows, async (chat) => {
    if (verb === "archive") {
      const row = before.get(chat.id)
      if (row && (await writeSessionArchive(row, true))) {
        await undoArchiveHere(row)
        throw new Error("The host refused to archive it.")
      }
      if (chat.projectId) closeBehind(chat, bot)
      return
    }
    if (chat.room) return await disbandRoomNow(bot, chat.id, randomId())
    if (chat.projectId) closeBehind(chat, bot)
  })
}

/**
 * One bot's rows handed to its host whole. This device writes its own half first — an archive's mark,
 * a chat's or a session's delete — so the rows move under the reader's thumb, and the host writes
 * everything that is its own. A room's delete is the one row this device waits for: it is the host's
 * disband, and a row taken away before the host said so would be a room still standing.
 *
 * Where the host will not take the batch, or has lost it, only the host half is asked again, row by
 * row: the device half is never written twice.
 */
async function handOver(
  verb: "archive" | "delete",
  bot: Profile,
  rows: readonly Conversation[],
): Promise<BatchRefusal[]> {
  // The records as they stood before the press wrote anything: what a refused archive goes back to.
  const before = new Map<string, Conversation>()
  const asked: Conversation[] = []
  const here = await each(rows, async (chat) => {
    if (verb === "archive") {
      if (chat.projectId) stopMessage(chat.id)
      const marked = await markArchivedHere(chat.id, true)
      // Main, a room and a row gone from under the press have no flag of Hermes's to ask for.
      if (!marked.host) return
      before.set(chat.id, marked.row)
      asked.push(chat)
      return
    }
    asked.push(chat)
    if (!chat.room) await deleteChat(chat)
  })
  if (!asked.length) return here
  const taken = await handTo(bot, randomId(), verb, asked.map(hostRow))
  const followed = taken ? await followHostBatch(bot, taken) : ({ end: "lost" } as const)
  if (followed.end === "lost") return [...here, ...(await hostHalfByRow(verb, bot, asked, before))]
  if (followed.end === "unknown") return here
  const refused = new Map(followed.refused.map((row) => [row.id, row.error]))
  for (const chat of asked) {
    if (verb === "delete") {
      // The rooms the host disbanded leave this device as another device's delete does: without a
      // tombstone of this device's own, since the host's is already the record.
      if (chat.room && !refused.has(chat.id))
        await deleteConversation(chat.id, { remote: true }).catch(quietly("Dropping a room"))
      continue
    }
    // An archive the host refused takes back the mark written here.
    const row = before.get(chat.id)
    if (row && refused.has(chat.id)) await undoArchiveHere(row)
  }
  return [
    ...here,
    ...[...refused].map(([id, words]) => ({ id, error: new Error(words) }) as BatchRefusal),
  ]
}

/**
 * A Resolve is this device's own mark, carried by the chat merge, and asks no host at all.
 */
async function writeBatch(verb: BulkVerb, rows: readonly Conversation[]): Promise<BatchRefusal[]> {
  if (verb === "resolve") return await resolveSelection(rows)
  const bots = new Map((await db.profiles.toArray()).map((bot) => [bot.id, bot]))
  const groups = new Map<string, { bot?: Profile; rows: Conversation[] }>()
  for (const chat of rows) {
    const bot = chatOwner(chat, bots).bot
    const key = bot?.id ?? ""
    const group = groups.get(key) ?? { bot, rows: [] }
    group.rows.push(chat)
    groups.set(key, group)
  }
  const answers = await Promise.all(
    [...groups.values()].map(async ({ bot, rows: owned }) => {
      if (bot && hasServer(bot) && (await hasPluginFeature(serverConfig(bot), "batch")))
        return await handOver(verb, bot, owned)
      return verb === "archive" ? await archiveSelection(owned) : await deleteSelection(owned)
    }),
  )
  // One row is one refusal, whichever half of it was refused: a count never runs past the pick.
  return [...new Map(answers.flat().map((refusal) => [refusal.id, refusal])).values()]
}

/**
 * A batch, started and let go: the selection is put away at the press, and the writes run behind it.
 * Nothing on screen waits for a host — each row moves as its own write lands, the reader can keep
 * working or walk away, and the one sentence a batch owes, the count that was refused, is told when
 * the last row has answered. Where the host takes the batch it finishes it with this app closed. The
 * promise never rejects.
 */
export function startBatch(verb: BulkVerb, rows: readonly Conversation[]): Promise<BatchRefusal[]> {
  const batch = [...rows]
  return writeBatch(verb, batch)
    .catch((error: unknown): BatchRefusal[] => {
      // A batch that could not start — the device's bots unreadable — refuses every row it held.
      noteFailure("Writing a selection", error)
      return batch.map((chat) => ({ id: chat.id, error }))
    })
    .then((refused) => {
      // The batch's own sentence about its own count, and never a host's: nothing here is drawn from
      // a refusal's words, so there is no surface holding a control to keep it in (`test-error-toasts`).
      const refusedLine = refused.length ? refusalWords(refused.length, batch.length) : ""
      if (refusedLine) tell.error(refusedLine)
      return refused
    })
}

/** What a batch says when some of it was refused: a count that failed, over the whole pick. */
export function refusalWords(refused: number, total: number): string {
  return `Couldn't finish ${refused} of the ${total}.`
}
