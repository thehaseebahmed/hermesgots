/**
 * A `localStorage` in a `Map`, for a unit test that drives a module keeping a device record. Install
 * it before the module is first imported, since the record is read once on load; the map it hands
 * back is the storage's own, so a case reads exactly what the module stored.
 */

/** Installs the stub on `globalThis.localStorage` and answers the `Map` behind it. */
export function installLocalStorage() {
  const stored = new Map()
  globalThis.localStorage = {
    getItem: (key) => (stored.has(key) ? stored.get(key) : null),
    setItem: (key, value) => void stored.set(key, String(value)),
    removeItem: (key) => void stored.delete(key),
    clear: () => stored.clear(),
    key: (index) => [...stored.keys()][index] ?? null,
    get length() {
      return stored.size
    },
  }
  return stored
}

/** Makes every write refuse, as a full quota or a private window does; answers the way to restore it. */
export function refuseWrites() {
  const setItem = globalThis.localStorage.setItem
  globalThis.localStorage.setItem = () => {
    throw new Error("QuotaExceededError")
  }
  return () => {
    globalThis.localStorage.setItem = setItem
  }
}
