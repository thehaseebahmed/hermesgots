/**
 * The model a send names.
 *
 * One answer serves every send path and both places a turn is labelled with the model it ran on:
 * `pickForRun` (`composer-model-picker.ts`), the chat's own pick while the composer's picker lets one
 * through, and nothing where it names none. So a run body names exactly the model its turn's divider
 * does, and no call site decides for itself.
 *
 * A chat holds a model of its own only where its reader picked one: a send writes nothing to the
 * chat's row, so the pick is the reader's and nothing else's. Nothing is read in its place: a run
 * that names no model runs the host's configured one, with whatever failover the host keeps, and a
 * chat nobody picked for belongs on that rather than on a model its reader never chose.
 *
 * The Default row's marker stays as it is — a pick with no model in it, which `chosenOf` reads back
 * as no pick at all — because the row has to say the reader chose, where an absent pick is also
 * what a chat nobody chose for looks like.
 *
 * No runtime imports: the rule is held on its own, without a database or a host.
 */
import type { Conversation, ModelChoice } from "@/lib/db"

type Chat = Pick<Conversation, "modelChoice">

/**
 * The Default row, written down as the pick it is: no model in it at all. `storedPick` is the one
 * place that writes it and `chosenOf` the one place that reads it back as no pick.
 */
const FOLLOWS_DEFAULT: ModelChoice = { provider: "", model: "" }

/** The pick a chat's row keeps for a menu choice, Default included. */
export function storedPick(choice: ModelChoice | undefined): ModelChoice {
  return choice ?? FOLLOWS_DEFAULT
}

/** That pick as the rest of the app reads it: the Default row's marker is no pick at all. */
export function chosenOf(choice: ModelChoice | undefined) {
  return choice?.model ? choice : undefined
}

/** Whether two picks name the same model, so a write can be told from the one it replaced. */
export function samePick(one?: ModelChoice, other?: ModelChoice) {
  return Boolean(one && other && one.provider === other.provider && one.model === other.model)
}

/**
 * Whether a pick can be sent at all: both halves, and no provider meaning "whichever fits". The
 * one place that rule is held — `pickOf` and `pickFields` both ask it.
 */
function sendable(pick?: Partial<ModelChoice>): pick is ModelChoice {
  return Boolean(pick?.model && pick.provider && pick.provider !== "auto")
}

/** A pick as a run body names it: both halves, or nothing at all when it couldn't be sent. */
export function pickFields(pick?: Partial<ModelChoice>) {
  return sendable(pick) ? { model: pick.model, provider: pick.provider } : {}
}

/**
 * The model a send names, if any: the chat's own pick, and nothing where the chat has none or
 * picked Default. A pick that couldn't be sent names nothing too, so a turn's label and its run body
 * always agree. A send reads this through `pickForRun`, which also asks the composer's switch; asking
 * it here would let a dormant pick name a model the switch has silenced.
 */
export function pickOf(chat: Chat): ModelChoice | undefined {
  const pick = chosenOf(chat.modelChoice)
  return sendable(pick) ? pick : undefined
}
