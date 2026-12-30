/**
 * Whether this device holds a signed-in Gots account. Starts false until Identity says otherwise,
 * so a signed-out reader never sees a sign-in-only action first; then follows Identity's changes.
 */
import { useEffect, useState } from "react"

import { loadAccount, watchAccount, type Account } from "@/lib/account"

export function useSignedIn(enabled = true): boolean {
  const [signedIn, setSignedIn] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let live = true
    const apply = (account: Account) => {
      if (live) setSignedIn(account.status === "signed-in")
    }
    void loadAccount().then(apply, () => undefined)
    const stop = watchAccount(apply)
    return () => {
      live = false
      stop()
    }
  }, [enabled])
  return signedIn
}
