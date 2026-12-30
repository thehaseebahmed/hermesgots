/**
 * How hard a bot thinks about a message: Hermes's own ladder of reasoning efforts, the word each
 * level wears, and the part of a run's body that carries a pick.
 *
 * A level belongs to the chat or code session it was picked in, and rides each `POST /v1/runs` body
 * as `model_options.reasoning_effort` for that turn, so the host writes nothing about it. A chat
 * that never picked one names no level at all, and what is in effect then is the bot's own — which
 * the app reads off the bot's settings and shows as the chip's level, so the reader always sees
 * where they are (`botLevelOf`). ADR 0351.
 *
 * Import-free, so `scripts/test-thinking-level.mjs` runs it as a pure rule.
 */

/** Hermes's ladder, weakest first. `none` is off, which is a level rather than an absence. */
export const THINKING_LEVELS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
] as const

export type Thinking = (typeof THINKING_LEVELS)[number]

/**
 * What a bot runs when its own settings name nothing: Hermes takes `medium` for an unset
 * `agent.reasoning_effort`, which is the level the chip shows until the host says otherwise.
 */
export const BOT_LEVEL: Thinking = "medium"

/** The word each level wears on the chip and in its list. Hermes's own names, short for a phone. */
export const THINKING_WORDS: Record<Thinking, string> = {
  none: "No thinking",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
  ultra: "Ultra",
}

/** The same words under the name Effort, as the meter in `thinking-meter.tsx` calls it. */
export const EFFORT_WORDS: Record<Thinking, string> = { ...THINKING_WORDS, none: "None" }

/** What each level does, one line, for the list that offers them. */
export const THINKING_NOTES: Record<Thinking, string> = {
  none: "Answers without working it out first",
  minimal: "The least thinking worth the name",
  low: "Quick answers to easy questions",
  medium: "Hermes's own middle",
  high: "Works the problem through",
  xhigh: "More of it, for the hard ones",
  max: "All of it, however long it takes",
  ultra: "Past what a model usually spends",
}

/** The level a stored value names, or nothing where this device never picked one. */
export function thinkingOf(stored: unknown): Thinking | undefined {
  return typeof stored === "string" && (THINKING_LEVELS as readonly string[]).includes(stored)
    ? (stored as Thinking)
    : undefined
}

/** The level a bot's own settings name, as the host answers `agent.reasoning_effort`. */
export function botLevelOf(stored: unknown): Thinking {
  return thinkingOf(stored) ?? BOT_LEVEL
}

/**
 * The part of a run's body a pick adds. An empty object when this device never picked one, so that
 * run is the body it always was and the bot runs the level it is configured with.
 */
export function thinkingBody(level: Thinking | undefined): {
  model_options?: { reasoning_effort: string }
} {
  const named = thinkingOf(level)
  return named ? { model_options: { reasoning_effort: named } } : {}
}
