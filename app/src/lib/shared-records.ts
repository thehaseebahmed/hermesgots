/**
 * The bots and chats this device holds, read once and shared by everything that lists them. A hub,
 * its places and the sidebar each kept a live query of their own over the same table, so a page
 * change read and copied every chat several times before it could draw, and so did every write. One
 * query stays open for as long as anything on screen reads it, and a screen that mounts while it is
 * has its rows in its first draw rather than a frame of nothing.
 *
 * A record that did not change is the same object from one read to the next, so work remembered by
 * the record holds through a write to another. They are shared: read them, never change them.
 */
import { liveQuery, type Subscription } from "dexie"
import { useSyncExternalStore } from "react"

import { db, type Conversation, type Profile } from "@/lib/db"
import { equal } from "@/lib/equal"

/** The new rows, with each one that says what it said before as the object it was. */
function kept<R extends { id: string }>(was: R[] | undefined, now: R[]): R[] {
  if (!was) return now
  const before = new Map(was.map((row) => [row.id, row]))
  let same = was.length === now.length
  const rows = now.map((row, at) => {
    const old = before.get(row.id)
    const one = old && equal(old, row) ? old : row
    if (one !== was[at]) same = false
    return one
  })
  return same ? was : rows
}

function shared<R extends { id: string }>(read: () => Promise<R[]>) {
  let held: { value?: R[]; error?: unknown } = {}
  let query: Subscription | undefined
  const listeners = new Set<() => void>()
  const tell = (next: typeof held) => {
    held = next
    for (const listener of listeners) listener()
  }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    query ??= liveQuery(read).subscribe(
      (rows) => {
        const value = kept(held.value, rows)
        if (value !== held.value) tell({ value })
      },
      (error) => tell({ error }),
    )
    return () => {
      listeners.delete(listener)
      // One screen leaves as the next arrives, in one commit: only a table nobody reads is let go.
      setTimeout(() => {
        if (listeners.size) return
        query?.unsubscribe()
        query = undefined
        held = {}
      })
    }
  }
  return { subscribe, get: () => held }
}

const chats = shared(() => db.conversations.toArray())
const bots = shared(() => db.profiles.toArray())
/** How long a start may take before what it read ahead is let go. */
const AHEAD_MS = 10_000

const NOTHING = {}
const quiet = () => () => undefined
const nothing = () => NOTHING

function useShared<R extends { id: string }>(
  store: ReturnType<typeof shared<R>>,
  on: boolean,
): R[] | undefined {
  const { value, error } = useSyncExternalStore<{ value?: R[]; error?: unknown }>(
    on ? store.subscribe : quiet,
    on ? store.get : nothing,
  )
  if (error) throw error
  return value
}

/** Every chat on this device, or undefined until they are read; `on: false` reads none. */
export const useAllChats = (on = true): Conversation[] | undefined => useShared(chats, on)

/** Every bot linked on this device, the ones switched off too, or undefined until they are read. */
export const useAllProfiles = (): Profile[] | undefined => useShared(bots, true)

/** One bot's record, or undefined where there is none or it isn't read yet. */
export function useProfile(id: string | undefined): Profile | undefined {
  return useAllProfiles()?.find((one) => one.id === id)
}

/** One chat's record, or undefined where there is none or it isn't read yet. */
export function useChat(id: string | null | undefined): Conversation | undefined {
  return useAllChats()?.find((one) => one.id === id)
}

/** One chat's record as the screens hold it now, for code outside them; undefined where none does. */
export const heldChat = (id: string): Conversation | undefined =>
  chats.get().value?.find((one) => one.id === id)

/**
 * Starts both reads as the app does, beside its first draw rather than after it: the first screen
 * then has its rows when it mounts. They are held for that screen, and let go once it has had time.
 */
export function readAhead() {
  const off = [chats.subscribe(() => undefined), bots.subscribe(() => undefined)]
  setTimeout(() => {
    for (const stop of off) stop()
  }, AHEAD_MS)
}
