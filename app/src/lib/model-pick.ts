/**
 * A chat's model pick, in the stored record shape. A chat that picked its bot's own model keeps a
 * pick with no model in it, so the row says the reader chose; everything else reads that as no
 * pick.
 */
import type { ModelChoice } from "./db.ts"

const FOLLOWS_OWN: ModelChoice = { provider: "", model: "" }

/** The pick a chat's row keeps: the model, or the bot's own model's marker. */
export function storedPick(choice: ModelChoice | undefined): ModelChoice {
  return choice ?? FOLLOWS_OWN
}

/** The row's pick as the rest of the app reads it: the marker is no pick at all. */
export function chosenOf(choice: Partial<ModelChoice> | undefined): ModelChoice | undefined {
  return choice?.model ? { provider: choice.provider ?? "", model: choice.model } : undefined
}

export function samePick(one?: ModelChoice, other?: ModelChoice) {
  return Boolean(one && other && one.provider === other.provider && one.model === other.model)
}

/** A pick as a run body names it: both halves, or nothing when it couldn't be sent. */
export function pickFields(pick?: Partial<ModelChoice>): { model?: string; provider?: string } {
  return pick?.model && pick.provider && pick.provider !== "auto"
    ? { model: pick.model, provider: pick.provider }
    : {}
}

/** The bot's recent picks with this one first, three at most. */
export function withRecent(recent: ModelChoice[] | undefined, choice: ModelChoice) {
  return [choice, ...(recent ?? []).filter((one) => !samePick(one, choice))].slice(0, 3)
}
