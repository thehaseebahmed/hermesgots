/**
 * A note's text: the markdown a `.md` file holds, read from a URL the host signed for it or a blob URL
 * of one this device staged. The Previewer draws a note as the thread draws a reply, so it needs the
 * file's words rather than an address to point an element at.
 *
 * This is `text-read.ts`'s read with a note's row: the cap the media route serves a download under,
 * and the noun a refusal names in the sentence the reader meets.
 */
import { readText, type Fetch, type TextRead } from "./text-read.ts"

/** The most a note may weigh: the media route's cap for a file it hands over rather than streams. */
export const NOTE_MAX_BYTES = 25 * 1024 * 1024

/**
 * The most of a note that is drawn as markdown. Past it the renderer's parse is what the reader waits
 * on — a megabyte of markdown held the main thread for seconds when it was timed — so `Note` draws
 * the words as the text they are instead: still readable, still downloadable whole.
 */
export const NOTE_DRAWN_MAX = 300_000

export type NoteRead = TextRead

/** The markdown of the note at `url`, or why it couldn't be read. */
export async function readNote(
  url: string,
  options: { fetch: Fetch; limit?: number; timeoutMs?: number; signal?: AbortSignal },
): Promise<NoteRead> {
  return readText(url, {
    ...options,
    limit: options.limit ?? NOTE_MAX_BYTES,
    what: "note",
  })
}
