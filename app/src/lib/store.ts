import { useSyncExternalStore } from "react"

/** Who listens to a module's own state, for `useSyncExternalStore`: call `notify` after a change. */
export function createSignal() {
  const listeners = new Set<() => void>()
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    notify() {
      listeners.forEach((listener) => listener())
    },
  }
}

/** One value and who listens to it. Setting the value it already holds tells no one. */
export function createStore<T>(initial: T) {
  let value = initial
  const signal = createSignal()
  const get = () => value
  return {
    get,
    set(next: T) {
      if (Object.is(next, value)) return
      value = next
      signal.notify()
    },
    subscribe: signal.subscribe,
    use: () => useSyncExternalStore(signal.subscribe, get),
  }
}

/**
 * One record this device keeps in `localStorage`: read once on load, written whole on every change,
 * and subscribe-able so a screen re-draws when it moves. `parse` reads the stored string (or `null`)
 * into the record and never throws; `empty` is the record for storage that holds nothing or refuses
 * to be read. Both storage calls are guarded, since private mode and a full quota refuse them — the
 * in-memory record still holds for this session's life either way.
 *
 * `merge` is for a record two windows may each hold: when it is given, every write re-reads storage
 * at that moment and folds this window's record into it — `merge(stored, next)` — before anything is
 * written back, so a second window's answer is not clobbered by this one's older snapshot.
 */
export function deviceRecord<T>(
  key: string,
  parse: (stored: string | null) => T,
  empty: () => T,
  merge?: (stored: T, next: T) => T,
) {
  const read = () => {
    try {
      return parse(localStorage.getItem(key))
    } catch {
      return empty()
    }
  }
  const store = createStore<T>(read())
  return {
    get: store.get,
    use: store.use,
    subscribe: store.subscribe,
    set(next: T) {
      // Another window may have written since this one loaded: fold its record in before writing,
      // never over it.
      if (merge) next = merge(read(), next)
      if (Object.is(next, store.get())) return
      store.set(next)
      try {
        localStorage.setItem(key, JSON.stringify(next))
      } catch {
        // Storage full or blocked: the in-memory record still holds for this session's life.
      }
    },
  }
}
