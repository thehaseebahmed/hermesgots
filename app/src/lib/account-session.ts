/**
 * The app's one account session: reads Netlify Identity once at entry, watches its changes, and
 * gives linked bot profiles their host credentials when the reader signs in. A device linked to a
 * host that is already signed in inherits the account without another Identity prompt; a device
 * that explicitly signed out opts out until it signs in again.
 *
 * A plain app open with an existing Identity session mints no host credential, so someone signing
 * out on another device is not undone here; it only registers this device for the signed-in count.
 * Signing in leaves a short-lived pending mark until the returned session lands; that mark is what
 * asks for the credential handoff.
 */
import { useEffect, useSyncExternalStore } from "react"

import {
  forgetOrphans,
  loadAccount,
  signIn as identitySignIn,
  signOut as identitySignOut,
  signedOut,
  watchAccount,
  type Account,
  type Provider,
} from "@/lib/account"
import { clearDeviceSession, hostOptedOut, setHostOptedOut } from "@/lib/account-device"
import {
  clearLinkedHostCredentials,
  giveLinkedHostCredentials,
  inheritHostAccount,
  registerIdentityDevice,
  signOutSignedInDevice,
} from "@/lib/account-hosts"
import { currentAccount, isSignedIn, setAccount, subscribeAccount } from "@/lib/account-state"
import { forgetCommunity } from "@/lib/community"
import { getSettings } from "@/lib/device-settings"
import { readLocal, writeLocal } from "@/lib/local"
import { stopFirebaseOnSignOut } from "@/lib/push"

const PENDING_KEY = "account-sign-in"
/** A sign-in return older than this is no return: a plain open clears the mark and mints nothing. */
const PENDING_MS = 10 * 60_000

let started = false

/** The session as Settings draws it: loading, signed out, signed in, or unavailable. */
export function useAccountSession(): Account {
  const account = useSyncExternalStore(subscribeAccount, currentAccount, currentAccount)
  useEffect(() => {
    startAccountSession()
  }, [])
  return account
}

export { currentAccount, isSignedIn }

function takePendingSignIn(): boolean {
  const raw = readLocal(PENDING_KEY)
  if (!raw) return false
  writeLocal(PENDING_KEY, null)
  const at = Number(raw)
  return Number.isFinite(at) && Date.now() - at < PENDING_MS
}

/**
 * Turns one account answer into what this device shows: an Identity sign-in hands each linked
 * host its credential with profile metadata and enrols this device; a signed-out device inherits a
 * linked host's account unless it explicitly signed out there.
 */
async function settleAccount(account: Account): Promise<Account> {
  if (account.status === "signed-in") {
    if (account.session !== "device") {
      clearDeviceSession()
      if (takePendingSignIn()) {
        setHostOptedOut(false)
        // The handoff reads the session this answer is about, so publish it before asking.
        setAccount(account)
        void giveLinkedHostCredentials().catch(() => undefined)
      }
      void registerIdentityDevice().catch(() => undefined)
    }
    return account
  }
  if (account.status === "signed-out" || account.status === "unavailable") {
    if (!hostOptedOut()) {
      const inherited = await inheritHostAccount().catch(() => null)
      if (inherited) return inherited
    }
  }
  return account
}

/**
 * Reads Identity once and starts watching it. One session serves the whole app: main starts it at
 * entry, and Settings starts it too for a screen mounted on its own.
 */
export function startAccountSession() {
  if (started) return
  started = true
  watchAccount((account) => {
    void settleAccount(account).then(setAccount, () => setAccount(account))
  })
  void refreshAccount().catch(() => {
    if (currentAccount().status === "loading") setAccount({ status: "unavailable" })
  })
}

/** Reads Identity again, giving linked bots their credentials when a sign-in just returned. */
export async function refreshAccount(): Promise<Account> {
  let account: Account
  try {
    account = await loadAccount()
  } catch {
    account = { status: "unavailable" }
  }
  const settled = await settleAccount(account)
  setAccount(settled)
  return settled
}

/** Starts a provider's sign-in, remembering that a signed-in session landing next is a sign-in. */
export function beginSignIn(provider: Provider) {
  writeLocal(PENDING_KEY, String(Date.now()))
  try {
    identitySignIn(provider)
  } catch (error) {
    // The browser package starts the redirect and then throws its own "Redirecting" answer.
    if (error instanceof Error && error.message === "Redirecting to OAuth provider") return
    throw error
  }
}

/**
 * Removes this device's signed-in record and push record, then ends local state. Other signed-in
 * devices keep the host connected; only the last device's sign-out revokes the account's host
 * credentials and clears linked hosts. A refused answer stops here and leaves the account signed
 * in. The device opts out of host auto-inherit until it signs in again.
 */
export async function signOutAccount(): Promise<void> {
  const account = currentAccount()
  const wasDevice = account.status === "signed-in" && account.session === "device"
  const { fcm } = await getSettings()
  const result = await signOutSignedInDevice(fcm?.device)
  await stopFirebaseOnSignOut(false)
  if (result.remaining === 0) await clearLinkedHostCredentials()
  forgetCommunity()
  clearDeviceSession()
  setHostOptedOut(true)
  if (!wasDevice) await identitySignOut()
  writeLocal(PENDING_KEY, null)
  if (currentAccount().status !== "signed-out") setAccount(signedOut())
}

/** Forgets documents another sign-in of the same address left sealed. */
export async function forgetOrphanDocuments(): Promise<number> {
  const forgotten = await forgetOrphans()
  const account = currentAccount()
  if (account.status === "signed-in") setAccount({ ...account, orphanedAt: undefined })
  return forgotten
}
