import { useEffect, useState } from "react"

import { db } from "@/lib/db"

/**
 * The account's face, kept on this device so the sidebar's strip draws it with no network.
 *
 * Identity names an address for the picture, and an open that can't reach Identity has nothing but
 * the token's claims and no address at all — so the bytes are kept under the account the sign-in
 * resolved to, and drawn from there whenever the address is unknown or unchanged. A changed address
 * is read again and replaces the copy; nothing at all is drawn for an account this device holds no
 * copy of, because another person's face is worse than the plain figure.
 *
 * The read is off a host that is not a bot's, so it is filed in `test-net-log-guard.mjs`'s list with
 * `media-cache.ts`, which keeps a photo's bytes the same way.
 */
export function useAccountPicture(accountId: string | undefined, url: string | undefined) {
  // What this device holds for the account: the address the bytes were read from, and a URL for them.
  const [held, setHeld] = useState<{ id: string; url: string; src: string }>()
  useEffect(() => {
    if (!accountId) return
    let live = true
    let made: string | undefined
    const draw = (blob: Blob, from: string) => {
      made = URL.createObjectURL(blob)
      setHeld({ id: accountId, url: from, src: made })
    }
    void (async () => {
      const row = await db.accountPicture.get(accountId)
      if (!live) return
      // The copy stands while the address is the one it was read from — and while the account names
      // none at all, which is what an open that can't reach Identity has.
      if (row && (url === undefined || row.url === url)) return draw(row.blob, row.url)
      if (!url) return
      try {
        // Already in the browser's own cache, having drawn a moment ago: this keeps the bytes, not a
        // second read of the network.
        const response = await fetch(url, { cache: "force-cache" })
        if (!response.ok) return
        const blob = await response.blob()
        if (!live) return
        await db.accountPicture.put({ key: accountId, url, blob })
        if (!live) return
        draw(blob, url)
      } catch {
        // No network, or a host that won't hand the bytes over: the address still draws it, if at all.
      }
    })()
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [accountId, url])
  // A copy held for an identity or an address that has since moved on is not this draw's: the
  // address stands until the newer copy lands.
  const current = held && held.id === accountId && (url === undefined || held.url === url)
  return current ? held.src : url
}
