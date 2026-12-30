/**
 * The composer's model picker, as a rule and as a read: whether this device offers a model to pick,
 * and so whether a run may name the one a chat holds. Two facts, both needed — Developer Settings is
 * on, and its Composer Model Picker switch is with it — the same pair `progressRemindersShown` reads
 * (`progress-reminder.ts`). A setting nobody has written is off, which is what keeps a fresh install,
 * and every device that never asked for it, on the model Hermes is configured with.
 *
 * Its own leaf, so the composer, the send paths and a chat's screen all ask one rule rather than keep
 * three copies of a boolean (ADR 0193).
 */
import { useLiveQuery } from "dexie-react-hooks"

import { getSettings, type Conversation, type ModelChoice, type Settings } from "@/lib/db"
import { pickOf } from "@/lib/model-pick"

export function composerModelPickerShown(
  settings: Pick<Settings, "developer" | "composerModelPicker"> | null | undefined,
): boolean {
  return Boolean(settings?.developer && settings.composerModelPicker)
}

/**
 * The rule above, kept live for a screen: a press in Settings reaches an open composer the way the
 * Charm's switch reaches its rows. A row not read yet reads as off — the same answer a device that
 * never turned the switch on gives — so no caller has a third state to decide between.
 */
export function useComposerModelPicker(): boolean {
  return Boolean(useLiveQuery(async () => composerModelPickerShown(await getSettings()), []))
}

/**
 * The pick a run names, given whether this device offers one: the chat's own, and nothing while the
 * picker is off. Off, a pick already on the row is dormant — kept where it is and read by nothing —
 * so a send names no model and Hermes runs its configured one. The one spelling of that rule, for a
 * screen that already holds the switch.
 */
export function pickIfOffered(
  chat: Pick<Conversation, "modelChoice">,
  offered: boolean,
): ModelChoice | undefined {
  return offered ? pickOf(chat) : undefined
}

/**
 * The pick a run names: `pickIfOffered` with this device's answer, and the one answer both send
 * paths take.
 *
 * The row is asked first: a chat holding no pick — and one that picked Default — is answered
 * without reading the settings at all, since no value of the switch changes what it names.
 */
export async function pickForRun(chat: Pick<Conversation, "modelChoice">) {
  const pick = pickOf(chat)
  if (!pick) return undefined
  return composerModelPickerShown(await getSettings()) ? pick : undefined
}
