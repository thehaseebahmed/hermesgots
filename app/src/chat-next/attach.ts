/**
 * Files added to a message: each saved on the host by the Gots plugin before the turn starts, so
 * the agent opens it from there with its own tools, and the message names it with a marker line
 * (`attachment-text.ts`). Nothing rides inline yet: a photo goes the same way as a file.
 */
import {
  countRefusal,
  isPhoto,
  MAX_ATTACHMENTS,
  MAX_FILE_BYTES,
  sizeRefusal,
} from "../lib/attachment-caps.ts"
import type { Attachment } from "../lib/chat-records.ts"
import { pluginRoot } from "../lib/host-url.ts"
import { randomId } from "../lib/utils.ts"

import type { Connection } from "./api.ts"

/** A file picked for the next message, before it is saved on the host. */
export interface Staged {
  id: string
  file: File
}

/**
 * Takes picked files into the message: those over the size cap, and those past the count, stay out,
 * with the words that say why. `extra` is how many files the message already holds elsewhere, such
 * as quoted from the Previewer.
 */
export function stage(
  held: Staged[],
  picked: File[],
  extra = 0,
): { staged: Staged[]; refusals: string[] } {
  const refusals: string[] = []
  const fits = picked.filter((file) => {
    if (file.size <= MAX_FILE_BYTES) return true
    refusals.push(sizeRefusal(file.name).message)
    return false
  })
  const room = Math.max(0, MAX_ATTACHMENTS - held.length - extra)
  if (fits.length > room) refusals.push(countRefusal(fits.length - room).message)
  return {
    staged: [...held, ...fits.slice(0, room).map((file) => ({ id: randomId(), file }))],
    refusals,
  }
}

/** A save the host hasn't answered by now is given up on, so a hung one can't hold the send. */
const SAVE_MS = 120_000

/** Saves one file on the host for the session, and answers it as the message names it. */
export async function saveFile(
  connection: Connection,
  session: string,
  { id, file }: Staged,
): Promise<Attachment> {
  const at = `${pluginRoot(connection.server)}/sessions/${encodeURIComponent(session)}/attachments`
  let response: Response
  try {
    response = await fetch(`${at}?name=${encodeURIComponent(file.name)}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${connection.key}`,
        "Content-Type": "application/octet-stream",
      },
      body: file,
      signal: AbortSignal.timeout(SAVE_MS),
    })
  } catch {
    throw new Error(`Couldn't attach ${file.name}. Check that the bot is reachable.`)
  }
  const body = (await response.json().catch(() => null)) as { path?: unknown } | null
  if (!response.ok || typeof body?.path !== "string")
    throw new Error(`Couldn't attach ${file.name}. The bot's Gots plugin may need an update.`)
  const type = file.type || "application/octet-stream"
  return { id, name: file.name, type, size: file.size, image: isPhoto(type), path: body.path }
}
