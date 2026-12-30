/**
 * A charm this phone paired, written before the app's own charm store is loaded.
 *
 * `charm.ts` reads its record once, when the module is first evaluated, so a test that needs a
 * linked charm writes the key before it imports anything that reaches that module: import this
 * first. It imports nothing of the app's for that reason — a type from `charm.ts` would load the
 * store it is here to seed. `forgetCharm()` is the way back: the app's own door, which tells every
 * listener.
 */
export const LINKED_CHARM = { deviceId: "charm-1", name: "Desk charm" }

localStorage.setItem("gots.charm", JSON.stringify(LINKED_CHARM))
