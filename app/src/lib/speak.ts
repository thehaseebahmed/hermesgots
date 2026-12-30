/**
 * What a block's copy and play symbols act on, as rules: the words a press takes or speaks, and the one
 * sentence a press that produced no sound says. Both are here rather than in the player so the unit tier
 * pins them without a browser, an audio element or a host.
 *
 * The words are the block exactly as the reply holds them — markdown, lists and links included — since
 * that is what the reader sees, and Copy puts it on the clipboard as it stands; only the space around
 * them goes, because a press that takes a block should not also paste its blank lines, and a block of
 * pure whitespace is nothing to speak.
 *
 * A press that fails says the app's own words rather than the host's: the failure is read down to the
 * word it carries (`no_voice`, `too_much` and the rest), and the table has one sentence per word — the
 * one a reader needs, which for a host with nothing to speak with is that there is no voice set up yet
 * — plus one for a host that failed some other way and one for a press that never reached it.
 */

/** The words one press acts on: the block as it stands, with only the space around it gone. */
export function blockWords(text: string) {
  return text.trim()
}

/**
 * Whether a block holds words to read: a block that is nothing but a fenced block of code is not one
 * to take — the fence already carries its own copy, of the source alone — and not one to speak, since
 * what it holds is code. A block with a line of prose beside a fence is prose, and takes both.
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
  no_voice: "This bot's host has no voice set up yet.",
  nothing_to_say: "There's nothing here to read aloud.",
  too_much: "This block is longer than one press reads aloud.",
  bad_text: "This block couldn't be read aloud.",
  host: "This bot's host couldn't read that aloud.",
  away: "Couldn't reach this bot's host.",
  slow: "This bot's host took too long to read that aloud.",
  blocked: "This device wouldn't play the sound.",
  sound: "The sound the host sent couldn't play.",
} as const

export type Refusal = keyof typeof REFUSED

/** The two names a browser gives a sound it refused to start, and the two a waiting press runs out with. */
const BLOCKED = new Set(["NotAllowedError", "NotSupportedError"])
const SLOW = new Set(["TimeoutError", "AbortError"])

/**
 * The word a press's failure is said by: the host's own code where it named one this app knows, the
 * host's otherwise, and — for a failure that carries no status at all — the browser's own reason where
 * it refused to start the sound or the press ran out of time, else `away`. What tells a refusal from a
 * press that never landed is the status, a number the app's own client puts on every answer it got.
 */
export function refusalOf(error: unknown): Refusal {
  if (error && typeof error === "object") {
    const name = (error as { name?: unknown }).name
    if (typeof name === "string" && BLOCKED.has(name)) return "blocked"
    if (typeof name === "string" && SLOW.has(name)) return "slow"
    if (typeof (error as { status?: unknown }).status !== "number") return "away"
    const code = (error as { code?: unknown }).code
    return typeof code === "string" && code in REFUSED ? (code as Refusal) : "host"
  }
  return "away"
}
