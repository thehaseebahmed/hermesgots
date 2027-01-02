/**
 * The last line a thread's row shows, and the title Hermes gave a chat still called "New chat". No
 * route lists either, so each is read from the session itself — a page of a few rows — and kept on
 * the row. The title is written as the chat's synced `title` through the chat-list write, so every
 * device reads it from the record and not only the device that asked the host for it.
 */
import { readPage, type Connection } from "@/chat-next/api"
import type { Row } from "@/chat-next/fold"
import { syncChats } from "@/lib/chat-sync"
import { NEW_CHAT_TITLE } from "@/lib/chats"
import { db, type Conversation, type Profile } from "@/lib/db"
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import { serverRoot } from "@/lib/host-url"
import type { LiveRuns } from "@/lib/live-runs"
import { ask } from "@/lib/net-watch"
import { rowText } from "@/lib/row-text"
import { oneLine, plainLine } from "@/lib/words"

/** How many sessions are read at once, so a long list doesn't flood the host. */
const AT_ONCE = 3
/** Rows read per session: enough to find the newest words past a run of tool rows. */
const ROWS = 6

/** The newest words in a page of rows, as one short line. A page is oldest first, so it reads back. */
export function lastLineOf(rows: Row[]): string | undefined {
  for (const row of [...rows].reverse()) {
    if (row.role !== "assistant" && row.role !== "user") continue
    const text = plainLine(rowText(row.content))
    if (text) return oneLine(text, 140)
  }
  return undefined
}

async function hermesTitle(connection: Connection, session: string) {
  const response = await ask(
    `${serverRoot(connection.server)}/api/sessions/${encodeURIComponent(session)}`,
    {
      headers: connection.key ? { Authorization: `Bearer ${connection.key}` } : {},
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    },
  )
  if (!response.ok) return undefined
  const body = (await response.json()) as { session?: { title?: unknown } }
  const title = body.session?.title
  return typeof title === "string" && title.trim() ? title.trim() : undefined
}

/**
 * Whether a chat's title is Hermes's to give: never the reader's rename, and a title Hermes already
 * gave this device stays its to refine (Hermes retitles a placeholder on turns 2–3).
 */
const wantsTitle = (chat: Conversation) => {
  // A Main goes by its bot's name, wherever it is listed.
  if (chat.titleEdited || chat.main) return false
  if (chat.title === NEW_CHAT_TITLE) return true
  const held = chat.hermesTitle
  return typeof held === "string" && held.trim() === chat.title
}

/**
 * A title an older build kept in this device's own `hermesTitle` field, waiting to land on the
 * synced record. Every other device reads the record, so a title left local shows on one device.
 */
export function legacyTitle(chat: Conversation): string | undefined {
  if (chat.title !== NEW_CHAT_TITLE || !wantsTitle(chat)) return undefined
  const held = chat.hermesTitle
  return typeof held === "string" && held.trim() ? held.trim() : undefined
}

export async function takeHostTitle(
  chatId: string,
  connection: Connection,
  sessionId: string,
): Promise<boolean> {
  const chat = await db.conversations.get(chatId)
  if (!chat || !wantsTitle(chat)) return false
  const title = await hermesTitle(connection, sessionId).catch(() => undefined)
  if (!title) return false
  return landTitle(chat, title)
}

/**
 * Writes Hermes's title as the chat's own, moving the clock the chat-list merge carries it on. The
 * re-read and the write share one transaction, so a rename landing in between is never overwritten.
 */
async function landTitle(chat: Conversation, title: string): Promise<boolean> {
  let landed = false
  await db.transaction("rw", db.conversations, async () => {
    const now = await db.conversations.get(chat.id)
    if (!now || !wantsTitle(now) || now.title === title) return
    await db.conversations.update(chat.id, {
      title,
      hermesTitle: title,
      changedAt: Date.now(),
    })
    landed = true
  })
  if (landed) void syncChats([chat.profileId])
  return landed
}

/** The waits before each later ask for a title Hermes hasn't given yet. */
const TITLE_WAITS = [3_000, 6_000, 12_000, 24_000]
/** Chats whose title is being waited for, so two passes don't wait twice. */
const titling = new Set<string>()

/** Asks again for a title Hermes hasn't given yet, until it has, the chat is named here, or the waits run out. */
async function titleLater(connection: Connection, chat: Conversation) {
  if (titling.has(chat.id)) return
  titling.add(chat.id)
  try {
    for (const wait of TITLE_WAITS) {
      await new Promise((done) => setTimeout(done, wait))
      const now = await db.conversations.get(chat.id)
      if (!now || !wantsTitle(now)) return
      const title = await hermesTitle(connection, chat.hermesSessionId).catch(() => undefined)
      if (title) return void (await landTitle(chat, title))
    }
  } finally {
    titling.delete(chat.id)
  }
}

/**
 * The clock a row's line is read against: the chat's own, or later, the moment its last run ended on
 * the host. A reply or Hermes's title lands after the send that moved the chat, so the run's end is
 * what says there is something new to read.
 */
export function lineClock(chat: Conversation, runs: LiveRuns) {
  return Math.max(chat.updatedAt, runs.ended[chat.hermesSessionId] ?? 0)
}

/** Each chat's clock when it was last read, so one isn't read twice for the same moment. */
const asked = new Map<string, number>()

/** Whether a row's kept line is older than its clock, and not already being read for it. */
function due(chat: Conversation, clock: number) {
  if (((chat.lineAt as number | undefined) ?? 0) >= clock) return false
  return (asked.get(chat.id) ?? 0) < clock
}

/** Reads the lines (and Hermes's titles) the rows shown still lack, a few sessions at a time. */
export async function fillLines(bot: Profile, chats: Conversation[], runs: LiveRuns) {
  const connection = { server: bot.baseUrl, key: bot.apiKey }
  const reading = chats
    .filter((chat) => !chat.room)
    .map((chat) => ({ chat, clock: lineClock(chat, runs), legacy: legacyTitle(chat) }))
    .filter(({ chat, clock, legacy }) => due(chat, clock) || legacy !== undefined)
  for (let i = 0; i < reading.length; i += AT_ONCE)
    await Promise.all(
      reading.slice(i, i + AT_ONCE).map(async ({ chat, clock, legacy }) => {
        const stale = due(chat, clock)
        asked.set(chat.id, clock)
        try {
          // A title an older build kept on this device alone goes onto the record as it stands, with
          // no wait for a host that already gave it (and without the host, one that is away).
          if (legacy) await landTitle(chat, legacy)
          if (!stale) return
          const signal = AbortSignal.timeout(READ_TIMEOUT_MS)
          const [rows, fetched] = await Promise.all([
            readPage(connection, chat.hermesSessionId, 0, signal, false, ROWS),
            wantsTitle(chat)
              ? hermesTitle(connection, chat.hermesSessionId).catch(() => undefined)
              : undefined,
          ])
          const line = lastLineOf(rows)
          const title = fetched ?? legacy
          // Hermes names a chat a moment after its first reply, often after the run has ended: a
          // title still missing then is asked for again a few times, so a new thread's name lands.
          if (!title && wantsTitle(chat)) void titleLater(connection, chat)
          // Nothing to show yet: the run's end moves the clock and asks again.
          if (!line && !title) return
          // The line stays local; the title goes on the record so every device reads it.
          if (title) await landTitle(chat, title)
          if (line) await db.conversations.update(chat.id, { lastLine: line, lineAt: clock })
        } catch {
          // An away host keeps the row's old line, and the next pass asks again.
          asked.delete(chat.id)
        }
      }),
    )
}
