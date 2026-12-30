import { useLiveQuery } from "dexie-react-hooks"
import { useCallback, useMemo } from "react"

import { botsByName } from "@/lib/bot-name"
import { listProfiles, saveSectionBot, sectionBotOf, type Profile } from "@/lib/db"
import { quietly } from "@/lib/report"
import { sectionBot, type BotSection } from "@/lib/section-bot"

/**
 * The bot a section's picker shows and the way to pick another: the section's own last pick, else
 * the first bot its picker lists (`section-bot.ts`). `undefined` while the device is still read. A
 * pick here moves only this section's bot — never the active bot a chat or another section opens on.
 *
 * The fallback is the first bot the picker draws, whether or not its host can be asked: the picker
 * lists every bot that isn't turned off, and a section opening on a bot it doesn't show would be the
 * misleading pick this rule exists to end. A bot with no server says so on the screen it opens.
 *
 * `bots` comes back in the order every list of bots runs in (ADR 0258), so a caller drawing its own
 * list reads the same rows the rule chose from.
 */
export function useSectionBot(section: BotSection) {
  // One read, so the bot is known the moment the device answers: two queries landed apart, and a
  // screen drawn between them had no bot to send for. `remembered` is `undefined` for a section
  // that never picked, `sectionBotOf`'s one encoding.
  const read = useLiveQuery(
    async () => ({ every: await listProfiles(), remembered: await sectionBotOf(section) }),
    [section],
  )
  const every = read?.every
  const bots = useMemo(
    () => botsByName((every ?? []).filter((one) => !one.disabled)),
    [every],
  )
  const profile: Profile | undefined = read ? sectionBot(read.remembered, bots) : undefined
  const pick = useCallback(
    (id: string) => void saveSectionBot(section, id).catch(quietly("Saving the section's bot")),
    [section],
  )
  return { profile, bots, pick }
}
