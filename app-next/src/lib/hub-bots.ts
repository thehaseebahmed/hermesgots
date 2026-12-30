/**
 * The bots the hub draws, from this device's own rows: each with its face, its host's name, and
 * whether its host answers. Which bot opens first, and the order Roster lists recent bots in, is this
 * device's own memory, so two devices can sit in two different bots.
 */
import { useMemo, useSyncExternalStore } from "react"

import type { Bot } from "@/components/bots"
import { hostLabel, useHostAnswers } from "@/lib/bots"
import type { Profile } from "@/lib/db"
import { faceOf } from "@/lib/face"
import { hostOriginUrl } from "@/lib/host-url"
import { readLocal, writeLocal } from "@/lib/local"
import { afterVisit, openingBot as pickOpening } from "@/lib/opening"
import { useAllProfiles } from "@/lib/shared-records"

/** How many bots Roster remembers as recent. */
const RECENT_MOST = 9

/** The bots this device shows, oldest first, their profiles, and whether the list has been read yet. */
export function useHubBots(): { bots: Bot[]; loaded: boolean; profiles: Profile[] } {
  const profiles = useAllProfiles()
  const shown = useMemo(
    () => (profiles ?? []).filter((p) => !p.disabled).sort((a, b) => a.createdAt - b.createdAt),
    [profiles],
  )
  const answers = useHostAnswers(shown)
  const bots = useMemo(() => shown.map((p) => hubBot(p, answers[p.id])), [shown, answers])
  return { bots, loaded: profiles !== undefined, profiles: shown }
}

/** One row as the hub draws it. Live runs come with chat; until then a bot is ready or away. */
export function hubBot(profile: Profile, answers?: boolean): Bot {
  return {
    id: profile.id,
    name: profile.name,
    host: hostLabel(profile.baseUrl),
    origin: hostOriginUrl(profile.baseUrl),
    presence: answers === false ? "offline" : "idle",
    // The hub knows only whether the host answers, never when it was last seen.
    ...(answers === false ? { status: "Offline" } : {}),
    face: faceOf(profile.face, profile.id, profile.runtime),
  }
}

// Recent bots

const listeners = new Set<() => void>()
let recent = readRecent()

function readRecent(): string[] {
  try {
    const value = JSON.parse(readLocal("recent-bots") ?? "[]") as unknown
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []
  } catch {
    return []
  }
}

function subscribeRecent(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getRecent() {
  return recent
}

/** Bot ids, the one open now first, then the one before it. */
export function useRecentBots(): string[] {
  return useSyncExternalStore(subscribeRecent, getRecent)
}

/** Notes that a bot was opened, so the next launch opens on it and Roster lists it first. */
export function visitBot(id: string) {
  if (recent[0] === id) return
  recent = afterVisit(recent, id, RECENT_MOST)
  writeLocal("recent-bots", JSON.stringify(recent))
  for (const listener of listeners) listener()
}

/** The bot to open: the last one opened that is still here, or the first. */
export function openingBot(bots: Bot[], ids: string[] = recent): Bot | undefined {
  return pickOpening(bots, ids)
}
