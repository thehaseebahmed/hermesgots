/**
 * A page's text, read from where the app can reach it: a URL the host signed for an HTML file, or a
 * blob URL of one the user has staged but not yet sent. The Previewer draws a page from its markup
 * (a sandboxed `srcdoc`, ADR 0114), so it needs the text rather than an address to point a frame at.
 *
 * This is `text-read.ts`'s read with a page's row: the cap the media route serves a download under,
 * and the noun a refusal names in the sentence the reader meets.
 */
import { readText, type Fetch, type TextRead } from "./text-read.ts"

/**
 * The most a page may weigh: the media route's cap for a file it hands over rather than streams
 * (`DOWNLOAD_MAX_BYTES` in `plugin/media.py`), which is what an `.html` is served under.
 */
export const PAGE_MAX_BYTES = 25 * 1024 * 1024

/** A read that hasn't answered by now is treated as lost, as every other read is (`READ_TIMEOUT_MS`). */
export const PAGE_READ_TIMEOUT_MS = 15_000

export type PageRead = { state: "ready"; html: string } | { state: "failed"; note: string }

/** The text of the page at `url`, or why it couldn't be read. */
export async function readPage(
  url: string,
  options: { fetch: Fetch; limit?: number; timeoutMs?: number; signal?: AbortSignal },
): Promise<PageRead> {
  const read: TextRead = await readText(url, {
    ...options,
    limit: options.limit ?? PAGE_MAX_BYTES,
    timeoutMs: options.timeoutMs ?? PAGE_READ_TIMEOUT_MS,
    what: "page",
  })
  return read.state === "ready" ? { state: "ready", html: read.text } : read
}
