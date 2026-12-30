/**
 * A text file's bytes, read from where the app can reach it: a URL the host signed for the file, or a
 * blob URL of one the user has staged but not yet sent.
 *
 * Two things the app draws need a file's text rather than an address to point an element at: a page,
 * whose markup makes a sandboxed frame (ADR 0114), and a note, whose markdown is drawn as the thread
 * draws it. So the read lives here once, and each caller supplies the row that tells the two apart —
 * the cap its kind is served under, and the noun its refusal names.
 *
 * It answers `ready` or `failed` with a note, never a throw, so a caller shows its Retry and the
 * platform hand-over where one exists the way a medium that fails to load does. Import-free: the
 * caller hands it the request to make, which is the network log's `ask` (ADR 0086), so a test hands
 * it its own.
 */

/** A read that hasn't answered by now is treated as lost, as every other read is (`READ_TIMEOUT_MS`). */
export const TEXT_READ_TIMEOUT_MS = 15_000

export type TextRead = { state: "ready"; text: string } | { state: "failed"; note: string }

type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>

export type { Fetch }

/** What a file is called in the sentence a refusal says, and what it is to the reader. */
export type TextKind = "page" | "note"

const MB = 1024 * 1024

/** The text of the file at `url`, or why it couldn't be read. */
export async function readText(
  url: string,
  options: {
    fetch: Fetch
    /** The most this kind of file may weigh: the media route's cap for a file it hands over. */
    limit: number
    /** The noun a refusal names it by: a page, a note. */
    what: TextKind
    timeoutMs?: number
    signal?: AbortSignal
  },
): Promise<TextRead> {
  const get = options.fetch
  const { limit, what } = options
  const tooLarge = (): TextRead => ({
    state: "failed",
    note: `This ${what} is larger than the ${Math.round(limit / MB)} MB limit.`,
  })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? TEXT_READ_TIMEOUT_MS)
  const stop = () => controller.abort()
  options.signal?.addEventListener("abort", stop)
  try {
    const response = await get(url, { signal: controller.signal })
    if (!response.ok) return { state: "failed", note: `The host answered ${response.status}.` }
    // A length said up front is refused before any bytes are read; one not said is checked after.
    const said = Number(response.headers.get("content-length"))
    if (Number.isFinite(said) && said > limit) return tooLarge()
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength > limit) return tooLarge()
    return { state: "ready", text: new TextDecoder().decode(bytes) }
  } catch (error) {
    if (controller.signal.aborted) {
      return {
        state: "failed",
        note: options.signal?.aborted ? "The read was cancelled." : `The ${what} took too long to load.`,
      }
    }
    return {
      state: "failed",
      note: error instanceof Error && error.message ? error.message : `The ${what} couldn't be read.`,
    }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener("abort", stop)
  }
}
