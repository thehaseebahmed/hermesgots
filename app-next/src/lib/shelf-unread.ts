/**
 * Last-known Shelf unread count per bot, kept in memory so the sidebar badge persists after leaving
 * Shelf without keeping `useShelfPlace` mounted off-screen.
 */
import { useSyncExternalStore } from "react"

const counts = new Map<string, number>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setShelfUnread(botId: string, unread: number) {
  if (counts.get(botId) === unread) return
  counts.set(botId, unread)
  for (const listener of listeners) listener()
}

export function useShelfUnread(botId: string): number {
  return useSyncExternalStore(subscribe, () => counts.get(botId) ?? 0)
}
