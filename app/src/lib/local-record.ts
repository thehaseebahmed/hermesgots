/**
 * A value kept on this device that follows the reader to their other devices: stored under its own
 * key as before, with the clock of the reader's last change to it beside it, so a synced document
 * can carry it as one record and the newer side wins. A change that only refreshes what the value
 * caches, and not what the reader chose, keeps its clock.
 */
import { useSyncExternalStore } from "react"

import { readLocal, writeLocal } from "./local.ts"
import type { Entry } from "./merge.ts"

export interface LocalRecord<T> {
  read(): T
  set(change: (was: T) => T): void
  use(): T
  /** This device's record for a synced document; none while nothing was ever kept here. */
  entry(): Entry<unknown> | undefined
  /** Takes another device's record when it is the newer. */
  adopt(entry: Entry<unknown>): void
  /** Forgets the value held in memory, so the next read is the stored one (tests). */
  reset(): void
}

/** Every record's own changes, by the reader, which a sync pass is told of. */
const changed = new Set<() => void>()

export function onLocalRecordChange(listener: () => void) {
  changed.add(listener)
  return () => {
    changed.delete(listener)
  }
}

export function localRecord<T>({
  key,
  parse,
  shared = (value) => value,
  join = (remote) => remote,
}: {
  key: string
  /** The stored or synced value read back, the empty value where it isn't one. */
  parse: (raw: unknown) => T
  /** What of the value is the reader's choice, and is synced. */
  shared?: (value: T) => unknown
  /** Another device's value laid over this one's, keeping what this device caches. */
  join?: (remote: T, local: T) => T
}): LocalRecord<T> {
  const clockKey = `${key}-at`
  const heard = new Set<() => void>()
  let held: T | undefined
  const read = (): T => {
    if (held !== undefined) return held
    try {
      held = parse(JSON.parse(readLocal(key) ?? "null"))
    } catch {
      held = parse(null)
    }
    return held
  }
  const clock = () => {
    const at = Number(readLocal(clockKey))
    return Number.isFinite(at) && at > 0 ? at : 0
  }
  const sharedOf = (value: T) => JSON.stringify(shared(value))
  const write = (next: T, at?: number) => {
    held = next
    writeLocal(key, JSON.stringify(next))
    if (at) writeLocal(clockKey, String(at))
    for (const f of heard) f()
  }
  return {
    read,
    set(change) {
      const was = read()
      const next = change(was)
      if (next === was) return
      const mine = sharedOf(next) !== sharedOf(was)
      write(next, mine ? Math.max(Date.now(), clock() + 1) : undefined)
      if (mine) for (const f of changed) f()
    },
    use() {
      return useSyncExternalStore(
        (f) => {
          heard.add(f)
          return () => heard.delete(f)
        },
        read,
        read,
      )
    },
    entry() {
      if (readLocal(key) === null) return
      // A value kept before its clock was: the oldest clock, so any synced change wins over it.
      return { at: clock() || 1, value: shared(read()) }
    },
    adopt(entry) {
      if (entry.deleted || !Number.isFinite(entry.at) || entry.at <= 0) return
      const remote = parse(entry.value)
      const local = read()
      const at = clock()
      // The reader may have changed it here since the pass read this device's record.
      if (at > entry.at || (at === entry.at && sharedOf(local) >= sharedOf(remote))) return
      write(join(remote, local), entry.at)
    },
    reset() {
      held = undefined
    },
  }
}
