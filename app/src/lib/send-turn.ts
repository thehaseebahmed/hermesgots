/**
 * What every send does before its turn starts, whichever chat screen sends it: its attachments saved
 * on the host, and the opener and title a chat's record keeps.
 */
import { NEW_CHAT_TITLE, type Attachment, type Conversation } from "@/lib/db"
import { setUploading } from "@/lib/attachments"
import { carriesPart } from "@/lib/attachment-caps"
import { HermesError, uploadAttachment, type HermesConfig } from "@/lib/hermes"
import { OPENER_CHARS, oneLine } from "@/lib/words"

/** A turn that never started because an attachment couldn't be saved on the host, naming the file. */
export class AttachmentError extends HermesError {
  /**
   * The staged file the host refused, where the refusal was about one: a composer marks that tile
   * rather than the message, so the reader can take it off and send the rest.
   */
  readonly attachmentId?: string

  constructor(message: string, attachmentId?: string) {
    super(message)
    this.attachmentId = attachmentId
  }
}

const UPLOADS_AT_ONCE = 3

/**
 * Saves each attachment on the Hermes host through the plugin, a few at a time, so the agent can
 * open it on later turns too. Bytes the model is sent inline need no save: a file with no part has
 * no other way to get there, so its save is fatal where a photo's isn't.
 */
export async function uploadAttachments(
  config: HermesConfig,
  sessionId: string,
  attachments: Attachment[],
  plugin: boolean,
) {
  const saved = [...attachments]
  const pending = attachments
    .map((attachment, index) => ({ attachment, index }))
    .filter(({ attachment }) => !attachment.path && attachment.blob)
    .filter(({ attachment }) => plugin || !carriesPart(attachment))
  const missing = pending.find(({ attachment }) => !plugin && !carriesPart(attachment))
  if (missing)
    throw new AttachmentError(`Attaching ${missing.attachment.name} needs the Gots plugin.`)
  for (const { attachment } of pending) setUploading(attachment.id, true)
  try {
    const upload = async ({ attachment, index }: (typeof pending)[number]) => {
      try {
        const path = await uploadAttachment(config, sessionId, {
          name: attachment.name,
          blob: attachment.blob!,
        })
        saved[index] = { ...attachment, path }
      } catch (error) {
        if (!carriesPart(attachment)) {
          const reason = error instanceof Error ? error.message : ""
          throw new AttachmentError(
            reason.includes(attachment.name)
              ? reason
              : `Couldn't attach ${attachment.name}${reason ? `: ${reason.replace(/\.$/, "")}` : ""}.`,
            attachment.id,
          )
        }
      } finally {
        setUploading(attachment.id, false)
      }
    }
    const queue = [...pending]
    await Promise.all(
      Array.from({ length: Math.min(UPLOADS_AT_ONCE, queue.length) }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) await upload(next)
      }),
    )
  } finally {
    for (const { attachment } of pending) setUploading(attachment.id, false)
  }
  return saved
}

/**
 * The opener a chat's record keeps, for Main's card: the message a thread began with, and the time
 * the reader sent it (ADR 0090, ADR 0096). Asked by both send paths on a chat's first turn, each
 * with its own idea of when that is, so the pair is written the same way whichever screen sent it;
 * nothing for a chat that already has one, for Main, or for a message with no words.
 */
export function openerFor(
  chat: Pick<Conversation, "main" | "opener">,
  { first, text, at }: { first: boolean; text: string; at: number },
) {
  if (!first || chat.main || chat.opener) return {}
  const opener = oneLine(text, OPENER_CHARS)
  return opener ? { opener, openerAt: at } : {}
}

/** A chat's title from its first message: the first line, cut to fit a row. */
export function titleFrom(text: string) {
  const line = text.trim().split("\n")[0]
  return line.length > 48 ? `${line.slice(0, 47).trimEnd()}…` : line || NEW_CHAT_TITLE
}
