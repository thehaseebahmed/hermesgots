/**
 * Appearance's Layout, kept on this device: Lineup, the default, shows every bot's work in the same
 * places, and Spotlight shows one bot at a time, with Roster to switch. With one bot there is nothing
 * to line up, so the app stays in Spotlight whatever was picked.
 */
import { useSyncExternalStore } from "react"

import type { Bot } from "@/components/bots"
import { readLocal, writeLocal } from "@/lib/local"
import { afterVisit } from "@/lib/opening"

export type Layout = "spotlight" | "lineup"

const LAYOUT_KEY = "layout"
const PICKS_KEY = "lineup-picks"
/** How many bots the send button's fan keeps in the order they were last picked. */
const PICKS_MOST = 15

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const announce = () => {
  for (const listener of listeners) listener()
}

const readLayout = (): Layout => (readLocal(LAYOUT_KEY) === "spotlight" ? "spotlight" : "lineup")

export function setLayout(next: Layout) {
  if (readLayout() === next) return
  writeLocal(LAYOUT_KEY, next === "spotlight" ? next : null)
  announce()
}

/** The layout as it stands, for code outside a component. */
export const layoutNow = readLayout

/** The layout picked on this device, Lineup until one is. */
export function useLayout(): Layout {
  return useSyncExternalStore(subscribe, readLayout)
}

/** Whether the app draws Lineup now: picked, and with more than one bot to show. */
export function useLineup(bots: number): boolean {
  return useLayout() === "lineup" && bots > 1
}

/** Lineup's own Places arrangement is filed under this name, beside each bot's. */
export { LINEUP_ID } from "@/lib/place-order"
/** Lineup's pages live under `/all`, a bot's own under `/bot/<id>`. */
export const lineupPath = (page = "chat") => `/all/${page}`

// The bots the send button was last pointed at, the one it points at now first.

let picks = readPicks()

function readPicks(): string[] {
  try {
    const value = JSON.parse(readLocal(PICKS_KEY) ?? "[]") as unknown
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []
  } catch {
    return []
  }
}

export function pickBot(id: string) {
  if (picks[0] === id) return
  picks = afterVisit(picks, id, PICKS_MOST)
  writeLocal(PICKS_KEY, JSON.stringify(picks))
  announce()
}

/** Bot ids in the order they were last picked, the current pick first. Empty before the first. */
export function usePicks(): string[] {
  return useSyncExternalStore(subscribe, () => picks)
}

/** The bots a fan offers: the last picked first, then the ones opened last, then the rest. */
export function fanOrder(bots: Bot[], picked: string[], recent: string[]): Bot[] {
  const order = [...new Set([...picked, ...recent])]
  const at = (b: Bot) => {
    const i = order.indexOf(b.id)
    return i < 0 ? order.length : i
  }
  return [...bots].sort((a, b) => at(a) - at(b))
}
