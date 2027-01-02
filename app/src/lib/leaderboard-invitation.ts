/**
 * When this device asks its reader to join the leaderboard: once, from the third day they send a
 * message on. The days need not be in a row, and they are the device's own, so nothing about them
 * leaves it. Who may be asked (signed in, not yet a member) is the chat's to say.
 */
import { useSyncExternalStore } from "react"

import { dayKey } from "@/lib/dictation-history"
import { readLocal, writeLocal } from "@/lib/local"

const KEY = "leaderboard-invitation"
export const INVITE_DAYS = 3

interface Kept {
  /** The days a message was sent, oldest first, and no more of them than the invitation needs. */
  days: string[]
  /** Joining and Not now both end it for good. */
  ended?: boolean
}

const listeners = new Set<() => void>()

function read(): Kept {
  try {
    const value = JSON.parse(readLocal(KEY) ?? "null") as Partial<Kept> | null
    const days = Array.isArray(value?.days) ? value.days.filter((d) => typeof d === "string") : []
    return { days, ended: value?.ended === true }
  } catch {
    // A value this device can't read is one it never had.
    return { days: [] }
  }
}

function keep(next: Kept) {
  writeLocal(KEY, JSON.stringify(next))
  for (const listener of listeners) listener()
}

/** Counts today, as a message goes out. */
export function countDay(at = Date.now()) {
  const kept = read()
  const today = dayKey(at)
  if (kept.ended || kept.days.length >= INVITE_DAYS || kept.days.includes(today)) return
  keep({ days: [...kept.days, today] })
}

export function endInvitation() {
  if (!read().ended) keep({ days: [], ended: true })
}

export function invitationDue() {
  const kept = read()
  return !kept.ended && kept.days.length >= INVITE_DAYS
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const useInvitationDue = () => useSyncExternalStore(subscribe, invitationDue)
