import { wireContent } from "@/lib/attachments"
import { serverConfig } from "@/lib/connection"
import { db, updateConversation, type Attachment } from "@/lib/db"
import { retireDraft } from "@/lib/drafts"
import { addToQueue, hasPluginFeature, queueAction, runRequest } from "@/lib/hermes"
import { pickForRun } from "@/lib/composer-model-picker"
import { readRequest } from "@/lib/request-text"
import { quietly } from "@/lib/report"
import { openerFor, titleFrom, uploadAttachments } from "@/lib/send-turn"
import { sentFileOf, type SentFile } from "./fold"

import { tell } from "@/lib/tell"
import { ensureSessionWorkspace } from "@/lib/workspace"

/** A turn ready to post: its run's body and key, and what to do once the post is settled. */
export interface PreparedTurn {
  body: Record<string, unknown>
  /** The files as the host saved them, each with its path, or as they came where none was saved. */
  sent: Attachment[]
  /**
   * The model this device sends the turn with, where the chat has one picked — what the thread names
   * the running turn by until the host's record reaches it (ADR 0010).
   */
  model?: string
  /** Called once with whether the host took the run: only a turn that did marks the chat sent in. */
  settled: (reached: boolean) => void
}

/** What a steer answered: whether the host took it, and the files it carries as the host saved them. */
export interface SteerAnswer {
  took: boolean
  files: SentFile[]
}

/**
 * Builds a chat's next turn the way every send does (ADR 0110): its attachments saved on the host,
 * the message with a marker per file and each photo inline, and the run's body with the model the
 * chat names, if any, and the fixed instructions. Nothing is posted here, so a turn that fails to
 * build has started nothing on the host.
 */
export async function prepareTurn(
  chatId: string,
  text: string,
  attachments: Attachment[],
  at = Date.now(),
): Promise<PreparedTurn> {
  return (await built(chatId, text, attachments, at)).turn
}

/** `at` is when the reader sent the message, which the record's opener is stamped with. */
async function built(
  chatId: string,
  text: string,
  attachments: Attachment[],
  at: number,
  on?: string,
) {
  const chat = await db.conversations.get(chatId)
  const bot = chat && (await db.profiles.get(chat.profileId))
  if (!chat || !bot) throw new Error("This chat is gone.")
  // The session the turn is filed under: the chat's own, or one a canvas's build is running on
  // (`queueTurn` names it), which is where the queue has to hold it for the build to take it.
  const session = on || chat.hermesSessionId
  const config = serverConfig(bot)
  const words = text.trim()
  // What the message says in a title or a card: a point's or a mention's marker line is what the
  // model reads, and no words a reader is shown — nor a worktree's name, which a project session
  // makes out of the same words.
  const shown = readRequest(words).text.trim()
  // A project session works in its worktrees; the plugin can't be told about them any other way,
  // and a session whose repo is gone is refused here, before anything is posted.
  const workspace = await ensureSessionWorkspace(chatId, shown || attachments[0]?.name || "")
  // Read before the turn lands: the chat's first send is the one that titles it. Nothing sent in
  // on any device (the app's own test) and nothing held here, so a chat whose transcript this
  // device hasn't read yet keeps its title.
  const first =
    chat.updatedAt === chat.createdAt &&
    !(await db.sessionRows
      .where("[session+set+id]")
      .between([chat.hermesSessionId], [chat.hermesSessionId, []])
      .count())
  // The model this turn names, if any (ADR 0010: it is what the thread names the running turn by
  // until the host's record reaches it), and the files' way onto the host, both started here: the
  // upload begins on the first tick rather than after the settings row has been read.
  const [sent, pick] = await Promise.all([
    attachments.length
      ? uploadAttachments(config, session, attachments, Boolean(bot.apiKey))
      : attachments,
    pickForRun(chat),
  ])
  const body = runRequest(config, {
    ...pick,
    sessionId: session,
    messages: [{ role: "user", content: await wireContent(words, sent) }],
    workspaceInstructions: workspace?.instructions,
  })
  const turn: PreparedTurn = {
    body,
    sent,
    ...(pick ? { model: pick.model } : {}),
    settled: (reached) => {
      // Only the host's answer retires the saved draft: a send that never landed keeps the words for
      // another device to find.
      if (reached) void retireDraft(chatId).catch(quietly("Retiring a chat's draft"))
    },
  }
  // The chat moves at the press, not when the host takes the turn: a message still on its way, or one
  // the host never takes, is a chat the reader has sent in, and its list row goes by this clock
  // (`listingChats`). Its title and the message that opened it are written with it, and only where
  // this is the thread's first turn and the reader hasn't named it.
  await updateConversation(chatId, {
    updatedAt: Date.now(),
    ...(first && !chat.titleEdited
      ? { title: titleFrom(shown || attachments[0]?.name || "") }
      : {}),
    // The message that opened a thread, for Main's card, stamped when the reader sent it: a thread is
    // read on the devices that did not type it, so the card cannot rely on this one holding the row
    // (ADR 0090, ADR 0096).
    ...openerFor(chat, { first, text: shown, at }),
  }).catch(quietly("Marking a chat as sent in"))
  return { turn, config, session, sent }
}

/**
 * Hands a message sent mid-reply to the plugin's queue, built as a send is, so it starts once the
 * reply is over with the app closed too. Answers the item the plugin holds it as.
 *
 * ``on`` is the session the item is filed under: the chat's own, or — for a canvas whose requests
 * are builds — the session of the build that is running, which is where the queue has to hold it
 * for that build to take it as its next turn (ADR 0170).
 */
export async function queueTurn(
  chatId: string,
  text: string,
  attachments: Attachment[],
  on?: string,
) {
  // Asked before anything is uploaded, so a bot that can't queue spends nothing.
  const chat = await db.conversations.get(chatId)
  const bot = chat && (await db.profiles.get(chat.profileId))
  if (!bot || !(await hasPluginFeature(serverConfig(bot), "queue")))
    throw new Error("This bot's plugin can't hold a message until the reply is over.")
  const { turn, config, session, sent } = await built(chatId, text, attachments, Date.now(), on)
  try {
    const item = await addToQueue(config, session, {
      // The queue holds the message as it was sent, markers and all: the row that draws it reads the
      // words and the points back, as the not-sent row does.
      text: text.trim(),
      attachments: sent.map(({ name, type, size, path }) => ({ name, type, size, path })),
      run: turn.body,
    })
    turn.settled(true)
    return { item, config, session, sent }
  } catch (error) {
    turn.settled(false)
    throw error
  }
}

/**
 * Steers the running reply the way the current screen does: queued first, then steered by the
 * plugin, so a steer Hermes refuses or hands back unread stays queued rather than lost. Answers
 * whether the reply took it, which settles the part the thread drew at the press, and the files it
 * carried as the host saved them.
 */
export async function steerTurn(
  chatId: string,
  text: string,
  attachments: Attachment[],
): Promise<SteerAnswer> {
  const { item, config, session, sent } = await queueTurn(chatId, text, attachments)
  const files = sent.map(sentFileOf)
  try {
    await queueAction(config, session, item.id, "steer")
    return { took: true, files }
  } catch {
    tell.error("Couldn't steer this reply, so it's queued.")
    return { took: false, files }
  }
}
