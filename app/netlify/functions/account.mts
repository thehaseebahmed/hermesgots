import { getStore } from "@netlify/blobs"

import { requireUser } from "../lib/identity.ts"
import { forgetOrphans, orphansOf } from "../lib/orphans.ts"

/**
 * The signed-in account, as the app has to see it. Signing in is Identity's; which *account* a
 * sign-in is belongs to Gots (`lib/accounts.ts`), since one person can prove the same address
 * through more than one provider and Identity keeps a user per provider.
 *
 * `GET account?route=owner` answers the id every sealed document is keyed by, and — where an address
 * settled away from another identity that keeps documents of its own — when that happened, so the
 * app can offer to forget them. The app resolves it once per identity and holds it, so a page that
 * cannot resolve one writes nothing rather than writing under an id another identity already owns.
 *
 * `POST account?route=forget` deletes what those identities left: their sealed documents, their vault
 * and their board row. It is the only thing that can be done with them — the key that opens them was
 * never here — and it is asked for by name, behind the app's own confirmation.
 */
export default async (req: Request) => {
  const user = await requireUser(req)
  if (user instanceof Response) return user
  const route = new URL(req.url).searchParams.get("route") ?? ""
  const headers = { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" }

  const registry = getStore({ name: "gots-registry", consistency: "strong" })
  const sync = getStore({ name: "gots-sync", consistency: "strong" })
  const community = getStore({ name: "gots-community", consistency: "strong" })
  const stores = { registry, sync, community }

  if (route === "owner" && req.method === "GET") {
    const orphans = await orphansOf(stores, user.id)
    const last = orphans[orphans.length - 1]
    return Response.json(
      { owner: user.id, ...(last ? { orphan: { at: last.at, count: orphans.length } } : {}) },
      { headers },
    )
  }

  if (route === "forget" && req.method === "POST") {
    const forgotten = await forgetOrphans(stores, user.id)
    return Response.json({ owner: user.id, forgotten }, { headers })
  }

  return Response.json({ error: "Not found" }, { status: 404 })
}
