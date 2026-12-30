/**
 * What the Previewer reads from a bot's host: a URL the host signs for one of its files, and the
 * words of a note or a page behind it. The host serves files to read; it writes only a bot's Soul,
 * User and Memory (`profile-host.ts`), so nothing here saves.
 */
import { ask } from "@/lib/net-watch"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"
import { TEXT_MAX_BYTES } from "@/lib/preview-file"

export interface SignedFile {
  url: string
  type?: string
  size?: number
  /** A page's own folder, signed, so the files it names load beside it. */
  folder?: string
  /** When the signature runs out, in epoch seconds; an older plugin names none. */
  expires?: number
}

/** A URL the host signs for one of its files, good for ten minutes, with what the host says it is. */
export async function signMedia(host: HostConnection, path: string): Promise<SignedFile> {
  const body = await pluginCall<Record<string, unknown>>(host, "/media/url", { body: { path } })
  if (typeof body.url !== "string" || !body.url)
    throw new Error("The host answered without a link to the file.")
  return {
    url: body.url,
    ...(typeof body.type === "string" && body.type ? { type: body.type } : {}),
    ...(typeof body.size === "number" ? { size: body.size } : {}),
    ...(typeof body.folder === "string" && body.folder ? { folder: body.folder } : {}),
    ...(typeof body.expires === "number" ? { expires: body.expires } : {}),
  }
}

/** The words of a note or a page, or why they couldn't be read. */
export async function readFileText(url: string, signal?: AbortSignal): Promise<string> {
  const response = await ask(url, { signal })
  if (!response.ok) throw new Error(`The host answered ${response.status}.`)
  const size = Number(response.headers.get("content-length"))
  if (size > TEXT_MAX_BYTES) throw new Error("This file is too big to open here.")
  return response.text()
}
