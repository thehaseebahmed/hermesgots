import { useLiveQuery } from "dexie-react-hooks"
import { useMemo } from "react"

import { botsByName } from "@/lib/bot-name"
import { listEnabledProfiles, type Profile } from "@/lib/db"

/**
 * The bots a pick may offer: this device's enabled ones, in the order their names run, and nothing
 * until the device has answered. One read for every pick of a bot — the composer's pill and the sheet
 * a new chat or room opens — so the two cannot offer different bots, or the same bots in a different
 * order. A disabled bot is offered nowhere: it is resolved away on the next read, so a pick of it
 * would move the reader to a bot nobody chose.
 */
export function useBotOptions(): Profile[] | undefined {
  const answering = useLiveQuery(listEnabledProfiles, [])
  return useMemo(
    () => (answering === undefined ? undefined : botsByName(answering)),
    [answering],
  )
}
