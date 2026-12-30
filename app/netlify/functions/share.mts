import { getStore } from "@netlify/blobs"
import type { Context } from "@netlify/functions"

import { requireUser } from "../lib/identity.ts"
import { handleShare, shareStoreName } from "../lib/share.ts"

/**
 * Shared missions: a signed-in user uploads sealed bytes, anyone with the link reads them, and the
 * delete token the upload answered takes them away. The share page reaches the read through its own
 * site's proxy, so no cross-origin read is ever granted here.
 *
 * Which deploy this is comes from Netlify (`context.deploy.published`), never from the address the
 * request arrived at: the store a deploy writes to and the site its links open on are the same
 * fact, and this is the one place that asks it.
 */
export default async (req: Request, context: Context) => {
  let caller: string | null = null
  if (req.method === "POST") {
    const user = await requireUser(req)
    if (user instanceof Response) return user
    caller = user.id
  }
  const published = context.deploy.published
  return handleShare(req, {
    store: getStore({ name: shareStoreName(published), consistency: "strong" }),
    caller,
    now: Date.now(),
    published,
  })
}
