/**
 * Files the app attaches to a message, saved on this computer (the plugin's `attachments.py`).
 *
 * The app saves each file here before the turn starts and names its path on an `<attachment>` line
 * in the message, so Claude Code opens it with its own Read tool, on that turn and later ones. The
 * session's folder is handed to the agent as an extra working directory, so reading it asks nothing.
 */
import { open, stat } from "node:fs/promises"
import path from "node:path"
import { ensurePrivateDir } from "../store/fs.ts"
import { attachmentsDir } from "../store/paths.ts"

/** The app keeps a file under 9 MB, which is the plugin's cap too. */
export const MAX_ATTACHMENT_BYTES = 9 * 1024 * 1024
const MAX_NAME = 120
const UNSAFE = /[^\p{L}\p{N}_.\-() ]+/gu

export class AttachmentError extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = "AttachmentError"
    this.status = status
  }
}

/** A file name safe to keep: its last part, odd characters made `_`, at most 120 characters. */
export function cleanAttachmentName(raw: string): string {
  const last = String(raw).replace(/\\/g, "/").split("/").pop() ?? ""
  let base = last.replace(UNSAFE, "_").replace(/^[ .]+|[ .]+$/g, "")
  if (base.length > MAX_NAME) {
    const dot = base.lastIndexOf(".")
    const ext = dot > 0 ? base.slice(dot + 1) : ""
    base =
      ext && ext.length <= 16
        ? `${base.slice(0, MAX_NAME - ext.length - 1)}.${ext}`
        : base.slice(0, MAX_NAME)
  }
  return base || "file"
}

/** `name`, then `name-2.ext`, `name-3.ext`…: the first that doesn't exist, made empty to claim it. */
async function claim(dir: string, name: string) {
  const dot = name.lastIndexOf(".")
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""]
  for (let n = 1; n < 1000; n++) {
    const candidate = path.join(dir, n === 1 ? name : `${stem}-${n}${ext}`)
    try {
      return { path: candidate, handle: await open(candidate, "wx", 0o600) }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") continue
      throw err
    }
  }
  throw new AttachmentError("Too many files with that name.", 409)
}

/** Writes the file under the session's folder without replacing anything already there. */
export async function saveAttachment(
  home: string,
  profile: string,
  sessionId: string,
  name: string,
  data: Uint8Array,
): Promise<{ name: string; path: string; size: number }> {
  if (data.byteLength > MAX_ATTACHMENT_BYTES)
    throw new AttachmentError("The file is too large.", 413)
  const dir = attachmentsDir(home, profile, sessionId)
  await ensurePrivateDir(dir)
  const claimed = await claim(dir, cleanAttachmentName(name))
  try {
    await claimed.handle.writeFile(data)
  } finally {
    await claimed.handle.close()
  }
  return { name: path.basename(claimed.path), path: claimed.path, size: data.byteLength }
}

/** The session's attachment folder, where it exists: what a turn hands the agent to read. */
export async function existingAttachmentsDir(
  home: string,
  profile: string,
  sessionId: string,
): Promise<string | undefined> {
  const dir = attachmentsDir(home, profile, sessionId)
  try {
    return (await stat(dir)).isDirectory() ? dir : undefined
  } catch {
    return undefined
  }
}

/**
 * Reads a request body up to `max` bytes, refusing a larger one before it is all in memory: on the
 * declared length where there is one, and as it streams otherwise.
 */
export async function readBoundedBody(request: Request, max: number): Promise<Uint8Array> {
  const declared = Number(request.headers.get("content-length"))
  if (Number.isFinite(declared) && declared > max) {
    throw new AttachmentError("The file is too large.", 413)
  }
  if (!request.body) return new Uint8Array()
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel().catch(() => {})
      throw new AttachmentError("The file is too large.", 413)
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return out
}
