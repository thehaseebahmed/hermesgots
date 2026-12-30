import { useLiveQuery } from "dexie-react-hooks"

import { botHost, botName } from "@/lib/bot-name"
import { db, listProfiles } from "@/lib/db"

/**
 * The host a page shows under a bot's bare name, where a namesake makes it worth saying (ADR 0253):
 * read against every bot on the device, so a page cannot disagree with the list it was opened from
 * about whether this bot needs one.
 */
export function useBotHost(id: string | undefined): string | undefined {
  const peers = useLiveQuery(async () => (id ? listProfiles() : undefined), [id])
  const bot = peers?.find((one) => one.id === id)
  return bot && peers ? botHost(bot, peers) : undefined
}

/**
 * The name a bot is called by, with no host beside it (ADR 0258): a bar, a pane or a row that names
 * one bot reads the name its host gave it, as every list does. Read from the one profile rather than
 * the whole table, since a screen naming one bot needs one.
 */
export function useBotName(id: string | undefined): string | undefined {
  const bot = useLiveQuery(async () => (id ? db.profiles.get(id) : undefined), [id])
  return bot ? botName(bot) : undefined
}
