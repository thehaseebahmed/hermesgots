/**
 * The one bot the charm holds, as Settings → Charm and the sidebar both ask it: the bot the reader
 * picked there, else the bot the app is on, else the first one still enabled. The charm draws only
 * that bot's face and its pet is that same bot, so the row that names it, the pet and the day note
 * that reads its takes cannot disagree about which bot that is.
 *
 * The answer is an object because the store has two different nothings: no answer yet (`undefined`,
 * which is a wait) and an answer with no bot in it (`{ bot: undefined }`, which is a device to link
 * one on). A hook that returned the bot alone could not tell them apart.
 */
import { useLiveQuery } from "dexie-react-hooks"

import { getSettings, listProfiles, type Profile } from "@/lib/db"
import { takeBotOf } from "@/lib/takes"

export interface TakeReaderAnswer {
  bot: Profile | undefined
}

export function useTakeBot(): TakeReaderAnswer | undefined {
  return useLiveQuery(
    async () => ({ bot: takeBotOf(await listProfiles(), await getSettings()) }),
    [],
  )
}
