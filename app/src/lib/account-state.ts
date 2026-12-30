/**
 * The account session's shared state, apart from the code that reads and changes it. Push reads
 * whether a session is signed in to decide what transport this build offers, while the session
 * itself also needs to stop Firebase on sign-out; keeping the value here avoids those two modules
 * importing each other.
 */
import type { Account } from "@/lib/account"

let state: Account = { status: "loading" }
const listeners = new Set<() => void>()

export function currentAccount(): Account {
  return state
}

export function isSignedIn(): boolean {
  return state.status === "signed-in"
}

export function setAccount(next: Account) {
  state = next
  for (const listener of listeners) listener()
}

export function subscribeAccount(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
