import { useEffect, useState } from "react"
import { createConversation, type BotSort, type ModelChoice, type SessionMode } from "@/lib/db"
import { BOT_SORTS, sortBots } from "@/lib/bot-sort"
import { type Sort } from "@/lib/sort"
import { useStoredSort } from "@/lib/use-sort"

/**
 * The chat a new chat opens: a plain chat of the bot's, with no project, room or canvas of its own,
 * so a new chat is the same record whichever list or screen asks for it.
 *
 * `modelChoice` is the pick a blank surface was holding, which rides into the chat it makes, where it
 * is the chat's own.
 */
export async function beginChat(profileId: string, message: { modelChoice?: ModelChoice } = {}) {
  return createConversation(profileId, { modelChoice: message.modelChoice })
}

/**
 * The session a new session's first send makes: the project it starts in, the folders still chosen
 * (`startRepos`, which is the set the first workspace call asks the host to make trees in), the mode
 * its first turn runs in, and the model pill's pick. Nothing is written before the press, so a
 * reader who only looked at the screen leaves no "Draft session" in Code's list or in sync.
 */
export async function beginSession(
  profileId: string,
  message: {
    projectId: string
    startRepos: string[]
    mode?: SessionMode
    modelChoice?: ModelChoice
  },
) {
  return createConversation(profileId, {
    projectId: message.projectId,
    startRepos: message.startRepos,
    mode: message.mode,
    modelChoice: message.modelChoice,
  })
}

/**
 * The time, moved on each minute, for "5 min ago" labels. `enabled` is where a screen reads it only
 * for one of its surfaces — a session's bar has no presence to date — so the timer is not mounted
 * at all where nothing draws the clock.
 */
export function useNow(enabled = true) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!enabled) return
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [enabled])
  return now
}

/** The sidebar's bot order, kept on this device. */
export function useBotSort(): [Sort<BotSort>, (sort: Sort<BotSort>) => void] {
  return useStoredSort(BOT_SORTS, ["botSort", "botSortDir"])
}

// The order itself is a pure rule, and Home ranks the agents it composes by it: re-exported so the
// sidebar's callers keep one import, and the rule keeps no React of its own.
export { BOT_SORTS, sortBots }
