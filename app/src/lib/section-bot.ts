/**
 * Which bot a section's own picker opens on (Research, Meetings): the one last picked there, while it
 * is still one the picker lists, else the first the picker lists. A section never borrows the bot
 * another screen last moved to, since a picker showing a bot nobody chose here reads as a choice
 * someone made. Import-free but for `bot-name.ts`, so `scripts/test-section-bot.mjs` runs it as a
 * pure rule.
 */
import { botsByName, type NamedBot } from "./bot-name.ts"

/** The surfaces that keep a bot of their own, each under its own key in `Settings.sectionBots`. */
export type BotSection = "research" | "meetings" | "canvas"

/**
 * The bot `bots` — the ones the picker lists — opens on, given the id this section last picked: that
 * bot where it is still listed, else the list's first in the order the picker draws it.
 */
export function sectionBot<T extends NamedBot>(
  remembered: string | undefined,
  bots: readonly T[],
): T | undefined {
  return bots.find((bot) => bot.id === remembered) ?? botsByName(bots)[0]
}
