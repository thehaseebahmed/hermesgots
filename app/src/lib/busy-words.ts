import { THINKING_ACTIVITY, WRITING_ACTIVITY } from "./format.ts"

export type BusyKind = "thinking" | "writing"

/** Single words only: the status line is a mood, and what the bot really does stays in its rows. */
export const BUSY_WORDS: Record<BusyKind, readonly string[]> = {
  thinking: [
    "Winnowing",
    "Plotting",
    "Untangling",
    "Mapping",
    "Squinting",
    "Weighing",
    "Sketching",
    "Charting",
  ],
  writing: [
    "Stitching",
    "Whittling",
    "Chiseling",
    "Composing",
    "Threading",
    "Kneading",
    "Burnishing",
    "Drafting",
  ],
}

/** How long a word stays before the next one. */
export const BUSY_WORD_MS = 4000

function hash(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

/**
 * The word for a moment: it changes every `BUSY_WORD_MS`, never repeats the one before, and is the
 * same for the same seed and moment, so a streamed token redrawing the row never changes it.
 */
export function busyWord(kind: BusyKind, seed: string, now: number) {
  const words = BUSY_WORDS[kind]
  const tick = Math.floor(now / BUSY_WORD_MS)
  const start = hash(`${kind}:${seed}`) % words.length
  return `${words[(start + tick) % words.length]}…`
}

/**
 * The kind of work a line's words name, where they are one of the two the words dress; any other
 * line stands as written. One rule, read by the reply's foot and by the bar that repeats it, so a
 * state cannot be dressed on one and said plainly on the other (ADR 0196).
 */
export function kindOf(text?: string): BusyKind | undefined {
  if (text === THINKING_ACTIVITY) return "thinking"
  if (text === WRITING_ACTIVITY) return "writing"
  return undefined
}

/**
 * What a reader who can't see the rotation is told instead: the plain state, once per state. The
 * rotating word is flavour for the eye — announcing a fresh one every four seconds would turn a
 * personality into a stammer (ADR 0087).
 */
export const PLAIN_STATE: Record<BusyKind, string> = { thinking: "Thinking", writing: "Writing" }
