/**
 * The identities an address has settled away from, and the only two things that can be done with
 * what they left.
 *
 * Two sign-ins with one proved address are one account (ADR 0207), and the address settles on one of
 * the two identities — but the other may already keep documents of its own, sealed with a data key
 * that no server ever held. Nothing here can open them, so nothing merges: the resolver records that
 * they exist, the app says so where sync lives, and the person chooses between forgetting them and
 * leaving them alone (ADR 0209). Forgetting is what this module does; leaving them alone is what
 * happens when nobody asks.
 */

import { leaveBoard } from "./community.ts"
import { forgetDocs, type DocStore } from "./docs.ts"
import type { RegistryStore } from "./registry.ts"

/** An identity whose sealed documents this account cannot open. */
export interface Orphan {
  /** The identity's own id. Private: it is only ever read back to the account that owns the address. */
  id: string
  /** When the address settled away from it, so a screen can say from when. */
  at: number
}

/** An address is one person: past this, the oldest are dropped rather than the record growing. */
const KEPT = 5

const keyFor = (owner: string) => `accounts/orphans/${owner}`

export interface OrphanStores {
  /** The private registry, where the record lives and the board's own records are too. */
  registry: RegistryStore
  /** The document store: what a displaced identity's sealed documents are deleted from. */
  sync: DocStore
  /** The public community store, where its board row is. */
  community: RegistryStore
  /** The clock, for a test that wants a fixed one. */
  now?: () => number
}

/** The identities this account's address settled away from, oldest first. */
export async function orphansOf(stores: OrphanStores, owner: string): Promise<Orphan[]> {
  const entry = await stores.registry.getWithMetadata(keyFor(owner), { type: "json" })
  const kept = (entry?.data as { orphans?: unknown } | undefined)?.orphans
  if (!Array.isArray(kept)) return []
  return kept.filter(
    (one): one is Orphan =>
      typeof (one as Orphan | null)?.id === "string" &&
      typeof (one as Orphan | null)?.at === "number",
  )
}

/**
 * Notes that the address settled away from an identity that keeps documents of its own, so the
 * account can be told and can choose. Written once per identity, however many times it signs in.
 */
export async function orphaned(stores: OrphanStores, owner: string, id: string): Promise<void> {
  const kept = (await orphansOf(stores, owner)).filter((one) => one.id !== id)
  kept.push({ id, at: (stores.now ?? Date.now)() })
  await stores.registry.setJSON(keyFor(owner), { orphans: kept.slice(-KEPT) })
}

/**
 * Forgets every identity left behind: its sealed documents (its vault among them), its board row,
 * and then the record itself. Answers how many were forgotten, so the app can say.
 */
export async function forgetOrphans(stores: OrphanStores, owner: string): Promise<number> {
  const kept = await orphansOf(stores, owner)
  for (const one of kept) {
    await forgetDocs(one.id, stores.sync)
    await leaveBoard({ store: stores.community, registry: stores.registry }, one.id)
  }
  if (kept.length) await stores.registry.delete(keyFor(owner))
  return kept.length
}
