import { useState, type ReactNode } from "react"

import { useAccountPicture } from "@/lib/account-picture"

/**
 * The account's face, drawn from the copy this device keeps (`lib/account-picture.ts`): it shows with
 * no network, and a changed address replaces the copy. What stands where there is none is the
 * caller's, since a row's plain figure is not the same measure as a card's.
 */
export function AccountPicture({
  accountId,
  src,
  className,
  fallback,
}: {
  /** The account that signed in — whose id every sealed document is keyed by — and the copy's key. */
  accountId?: string
  /** The address Identity names, or none where it couldn't be asked. */
  src?: string
  /** The image's own measure and shape, which belong to the surface drawing it. */
  className?: string
  /** What stands where there is no face: the plain figure a row's mark would be. */
  fallback?: ReactNode
}) {
  const picture = useAccountPicture(accountId, src)
  // A copy that won't draw — a blob the browser rejects, an address gone stale — is no face at all.
  // The failure is remembered against the picture it was for, so a newer one draws without a reset.
  const [failedSrc, setFailedSrc] = useState<string>()
  if (!picture || failedSrc === picture) return <>{fallback ?? null}</>
  return <img src={picture} alt="" onError={() => setFailedSrc(picture)} className={className} />
}
