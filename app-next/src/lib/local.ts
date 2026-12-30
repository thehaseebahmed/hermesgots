/**
 * The new app's own localStorage keys. Every key carries this prefix, so the new app never reads or
 * overwrites a value today's app keeps on the same origin.
 */
export const LOCAL_PREFIX = "gots-next:"

const storage = (): Storage | undefined => {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

// The getter is not the only call that throws: a private window or a full quota can refuse a read or
// a write too. A value this device can't keep is one it never had, so both degrade quietly.
export function readLocal(key: string): string | null {
  try {
    return storage()?.getItem(LOCAL_PREFIX + key) ?? null
  } catch {
    return null
  }
}

export function writeLocal(key: string, value: string | null): void {
  const store = storage()
  if (!store) return
  try {
    if (value === null) store.removeItem(LOCAL_PREFIX + key)
    else store.setItem(LOCAL_PREFIX + key, value)
  } catch {
    // Nothing to do: the value simply isn't kept on this device.
  }
}
