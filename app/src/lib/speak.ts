/**
 * What a reply block's copy and read-aloud symbols act on, as rules: the words a press takes or
 * speaks, whether a block carries prose at all, and the app's own sentence for a host's refusal.
 *
 * The words are the block exactly as the reply holds them — Markdown, lists and links included —
 * since that is what the reader sees. Only the space around them goes, so a press that takes a
 * block does not also paste its blank lines.
 *
 * A whole message's words are the same rule over every block of it, with the files it named taken
 * out: a thread made from the message quotes what was said, never a `MEDIA:` tag standing where a
 * file was.
 *
 * A press that fails says the app's own words rather than the host's: the failure is read down to
 * the word it carries (`no_voice`, `too_much` and the rest), and the table has one sentence per
 * word plus one for a host that failed some other way and one for a press that never reached it.
 */
import { mediaImages } from "./media-parts.ts"

/** The words one press acts on: the block as it stands, with only the space around it gone. */
export function blockWords(text: string) {
  return text.trim()
}

/** The most characters a host speaks in one request: the CLI's and the plugin's `SPEAK_MAX_CHARS`. */
const PIECE_CHARS = 4000

/** Where a reader pauses, longest pause first: a paragraph's end, a sentence's, a word's. */
const PAUSES = [/\n\s*\n/g, /[.!?…]["'”’)\]*_]*\s|[。！？]/g, /\s/g]

/** Where to end a piece: the last pause in its second half, so no piece is a needless scrap. */
function lastPause(words: string) {
  for (const pause of PAUSES) {
    const end = Array.from(words.matchAll(pause), (at) => at.index + at[0].length).at(-1)
    if (end !== undefined && end > words.length / 2) return end
  }
  return words.length
}

/** A block's words as the requests that speak it, in order, each short enough for a host. */
export function spokenPieces(text: string): string[] {
  const pieces: string[] = []
  let rest = Array.from(text.trim())
  while (rest.length > PIECE_CHARS) {
    const fits = rest.slice(0, PIECE_CHARS).join("")
    const piece = fits.slice(0, lastPause(fits))
    pieces.push(piece.trimEnd())
    rest = Array.from(rest.join("").slice(piece.length).trimStart())
  }
  if (rest.length) pieces.push(rest.join(""))
  return pieces
}

/**
 * A message's own words, as its blocks hold them: joined in order, with a file's tag and the blank
 * space the tag left taken out, and a block of nothing but space dropped rather than quoted as an
 * empty paragraph.
 */
export function replyWords(texts: string[]): string {
  const kept: string[] = []
  for (const text of texts) {
    for (const part of mediaImages(text)) {
      if (part.kind === "text") kept.push(part.text)
    }
  }
  return kept
    .map((text) => text.trim())
    .filter(Boolean)
    .join("\n\n")
}

/**
 * Whether a block holds words to read: a block that is nothing but a fenced block of code is not
 * one to take or speak — the fence already carries its own copy of the source alone. A block with
 * a line of prose beside a fence is prose, and takes both.
 */
export function carriesProse(text: string) {
  let fence: string | undefined
  for (const line of text.split("\n")) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = undefined
      continue
    }
    if (mark) fence = mark
    else if (line.trim()) return true
  }
  return false
}

/** Every way a press can produce no sound, in the app's words, keyed by the word the host sends. */
export const REFUSED = {
  no_voice: "This bot’s host has no voice set up yet.",
  nothing_to_say: "There’s nothing here to read aloud.",
  too_much: "This block is longer than one press reads aloud.",
  bad_text: "This block couldn’t be read aloud.",
  host: "This bot’s host couldn’t read that aloud.",
  away: "Couldn’t reach this bot’s host.",
  slow: "This bot’s host took too long to read that aloud.",
  blocked: "This device wouldn’t play the sound.",
  sound: "The sound the host sent couldn’t play.",
} as const

export type Refusal = keyof typeof REFUSED

/** The two names a browser gives a sound it refused to start, and the two a waiting press runs out with. */
const BLOCKED = new Set(["NotAllowedError", "NotSupportedError"])
const SLOW = new Set(["TimeoutError", "AbortError"])

/**
 * The word a host's error carries: a direct `code` on the error, or the API server's envelope
 * inside its `body` (`{ error: { message, code } }`).
 */
function codeOf(error: object): string | undefined {
  const direct = (error as { code?: unknown }).code
  if (typeof direct === "string") return direct
  const body = (error as { body?: unknown }).body
  if (!body || typeof body !== "object") return undefined
  const inner = (body as { error?: unknown }).error
  if (!inner || typeof inner !== "object") return undefined
  const code = (inner as { code?: unknown }).code
  return typeof code === "string" ? code : undefined
}

/**
 * The word a press's failure is said by: the host's own code where it named one this app knows, the
 * host's otherwise, and — for a failure that carries no status at all — the browser's own reason
 * where it refused to start the sound or the press ran out of time, else `away`. What tells a
 * refusal from a press that never landed is the status, a number the app's own client puts on every
 * answer it got.
 */
export function refusalOf(error: unknown): Refusal {
  if (error && typeof error === "object") {
    const name = (error as { name?: unknown }).name
    if (typeof name === "string" && BLOCKED.has(name)) return "blocked"
    if (typeof name === "string" && SLOW.has(name)) return "slow"
    if (typeof (error as { status?: unknown }).status !== "number") return "away"
    const code = codeOf(error)
    return code && Object.prototype.hasOwnProperty.call(REFUSED, code) ? (code as Refusal) : "host"
  }
  return "away"
}
