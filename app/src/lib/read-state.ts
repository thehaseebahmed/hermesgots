/**
 * The **read status** of every item: the moment it was last read on any of the account's devices.
 * It travels to the host that owns the item — beside the chat, the canvas, the mission or the
 * meeting itself — so an item opened on one device is read on all of them without a Netlify request
 * (ADR 0254). There is no other carrier: a host whose plugin keeps no read statuses keeps none, and
 * a status this device can't place stays here.
 *
 * The device's **read marks** are not this store and are never carried (`read-marks.ts`, ADR 0056):
 * a mark says this device had the item rendered here, a status says it was read anywhere, and the
 * point a dot measures is the later of the two (`read-point.ts`). A pulled status is never adopted
 * into the marks, and the status is never written from the marks.
 *
 * The statuses are unpruned: every one is the account's, and a read of an item that is older than
 * everything else must still reach the account, or its marker never clears on the other devices.
 * The bound a device needs is its marks', which say only what this device had in front of it.
 */

import { useEffect } from "react"

import { type Profile } from "@/lib/db"
import { quietly } from "@/lib/report"
import { markRead } from "@/lib/read-marks"
import { botFor, keepsReads, sendRead, registerReadSink } from "@/lib/read-host"
import { createStore } from "@/lib/store"

const KEY = "gots:read-state"

const isMoment = (at: unknown): at is number => typeof at === "number" && at > 0

const storedStatus = (): Record<string, number> => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}")
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {}
    const status: Record<string, number> = {}
    for (const [id, at] of Object.entries(stored)) {
      if (isMoment(at)) status[id] = at
    }
    return status
  } catch {
    // Storage blocked (private mode): the statuses still hold for this session's life.
    return {}
  }
}

/**
 * The statuses this device holds. Nothing seeds them: the marks a device made before the status
 * existed are its own rendering history, and writing them into the account is the one push this
 * design refuses — the marks still clear their rows through the read point.
 */
const status = createStore<Record<string, number>>(storedStatus())

const persist = (next: Record<string, number>) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Storage full or blocked: the in-memory statuses still hold for this session's life.
  }
}

/**
 * The item has been read here as of `at` — the newest activity the screen showed, on the host's
 * clock, never the reader's wall clock, so two devices' moments compare. This device's mark is
 * written (the reader had it rendered here) and the account's status moves forward (a status never
 * moves back), which is what clears the item's marker on every device.
 *
 * The status only moves when the moment is later than the one it holds, and only then is it carried:
 * a thread that re-mounts on the same moment has nothing new to send.
 *
 * `host` is the bot the screen knows holds the item — a canvas, a meeting and a mission say so,
 * since they live in the screen that opened them. A chat is left out and found in this device's own
 * conversations, which is where it is whatever a screen loaded.
 */
export function acknowledgeRead(itemId: string, at = Date.now(), host?: Profile | string) {
  markRead(itemId, at)
  const current = status.get()
  if ((current[itemId] ?? 0) >= at) return
  const next = { ...current, [itemId]: at }
  status.set(next)
  persist(next)
  void carry({ item: itemId, at, host })
}

/**
 * Sends one read to the host that owns its item.
 *
 * A read this device can't place — an item no store here holds — and a read on a bot whose plugin
 * keeps no read statuses both stay here: the status is written, this device's own dot clears, and no
 * other device hears of it. That is the whole of the fallback, and it is deliberate: the app has one
 * user and no older build to keep in step (ADR 0254).
 */
async function carry({ item, at, host }: { item: string; at: number; host?: Profile | string }) {
  try {
    const bot = await botFor(item, host)
    if (bot && (await keepsReads(bot))) sendRead(bot, item, at)
  } catch (error) {
    quietly("finding a read's host")(error)
  }
}

/**
 * The read a chat screen reports for the thread it draws: written when the thread renders and again
 * as the activity moves, because a chat's row in every list reads the read point of the thread it
 * stands for (ADR 0110, 0185). Every chat screen reports one, not only a coding session's.
 */
export function useAcknowledgeActivity(itemId: string | undefined, at: number | undefined) {
  useEffect(() => {
    if (itemId && at) acknowledgeRead(itemId, at)
  }, [itemId, at])
}

/**
 * Takes the statuses the account has and this device has not, as a sync pass's pull: the later
 * moment stands for each item, and nothing is written to the device's marks. A pulled status is
 * never adopted into them, since a mark claims the item was rendered here; the read point is the
 * later of the two facts, so the row clears from the status alone (`read-point.ts`).
 *
 * Nothing is written to the store when the account had no news, so a pull that lands nothing wakes
 * no screen; and a pull is never a local read, so it never asks for a pass of its own.
 */
export function adoptReadState(pulled: Readonly<Record<string, number | undefined>>) {
  const current = status.get()
  let next = current
  for (const [id, at] of Object.entries(pulled)) {
    if (!isMoment(at)) continue
    if ((current[id] ?? 0) >= at) continue
    if (next === current) next = { ...current }
    next[id] = at
  }
  if (next === current) return
  status.set(next)
  persist(next)
}

/**
 * A deleted item takes its status with it here — `deleteConversation` drops one with the row. The
 * account's copy is not removed: a read status has no tombstone, so a chat deleted here leaves an
 * entry with nothing to read it, and the next pull brings the entry back to a device that deleted it.
 * Both are harmless; an item that is gone draws no row for either to matter to.
 */
export function forgetReadState(itemId: string) {
  const current = status.get()
  if (!(itemId in current)) return
  const next = { ...current }
  delete next[itemId]
  status.set(next)
  persist(next)
}

/** The status this device holds for one item, for a caller that wants the moment itself. */
export const readAt = (itemId: string): number | undefined => status.get()[itemId]

/** Every status this device holds, as one snapshot: what a sync pass carries to the account. */
export const readStateSnapshot = (): Record<string, number> => status.get()

/** Re-renders whatever draws a dot when a status moves. */
export const useReadState = status.use

/**
 * Where a host's answer lands. Registered here rather than handed over per call, so `read-host.ts`
 * writes no status and this module stays the only writer (ADR 0254).
 */
registerReadSink({ adopt: adoptReadState })
