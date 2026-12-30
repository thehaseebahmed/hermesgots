/**
 * One account per person, however many providers they sign in with.
 *
 * Netlify Identity makes a user per provider, so a person who first signed in with GitHub and later
 * with Google is two ids, and Gots keys every document — the sealed vault, bots, settings, the
 * leaderboard record — by that id. The two are made one here: the address a provider proved names
 * the account, and the first identity to prove it is the id the account answers to.
 *
 * The mapping lives in the private registry store under a digest of the address, so no address is
 * kept anywhere and no public record learns one (`docs/agents/community.md`). This module imports
 * nothing from Netlify, so `scripts/test-accounts.mjs` drives it over a store in memory.
 *
 * The first identity keeps its own id, which is what makes this safe to ship: nothing stored moves,
 * and every sealed document keeps the associated data it was written with.
 */

import { sha256, type RegistryStore } from "./registry.ts"

/** Providers that vouch for the address they hand over. An email and password proves nothing. */
const VOUCHED = ["github", "google"]

/** What Identity vouches for about one sign-in. */
export interface SignIn {
  /** The identity's own id: one per provider, not one per person. */
  id: string
  /** The address the provider gave Identity, when it gave one. */
  email?: string
  /** The provider this sign-in came from, as Identity names it. */
  provider: string
}

export interface AccountStores {
  /** The private registry: what must never reach a public store. */
  registry: RegistryStore
  /** Whether this identity id already owns a sealed vault — an account made before the merge. */
  ownsVault: (id: string) => Promise<boolean>
  /**
   * Told the address settled away from this identity, which keeps documents of its own that this
   * account can't open; recorded so the person can be told and can forget them (ADR 0209).
   */
  orphaned?: (owner: string, displaced: string) => Promise<void>
}

interface Owner {
  owner: string
  /**
   * Claimed by an identity that kept no documents yet. A sign-in that already keeps documents may
   * still take the address from one of these, which is what makes the order two providers are used
   * in not matter for an account that predates the merge.
   */
  provisional?: boolean
}

/** The account key for an address: its digest, so the store holds no address at all. */
const keyFor = async (email: string) => `accounts/emails/${await sha256(`gots-account:${email}`)}`

/** The address to merge on: trimmed, lower case, and null for anything that isn't one address. */
export function normalizeEmail(email: string | undefined | null): string | null {
  const address = (email ?? "").trim().toLowerCase()
  return /^[^@\s]+@[^@\s]+$/.test(address) ? address : null
}

async function read(store: RegistryStore, key: string) {
  const entry = await store.getWithMetadata(key, { type: "json" })
  return entry ? (entry.data as Owner) : null
}

/**
 * The account a sign-in belongs to. An identity whose provider vouched for an address shares the
 * account of every other identity that proved the same one.
 */
export async function accountOf(stores: AccountStores, signIn: SignIn): Promise<string> {
  const email = normalizeEmail(signIn.email)
  if (!email || !VOUCHED.includes(signIn.provider)) return signIn.id
  const key = await keyFor(email)
  const held = await read(stores.registry, key)
  if (!held) {
    // A claim made by an identity with no documents is provisional: the account that has been in
    // use can still take it, whichever of the two signs in after this.
    const provisional = !(await stores.ownsVault(signIn.id))
    await stores.registry.setJSON(
      key,
      { owner: signIn.id, ...(provisional ? { provisional } : {}) } satisfies Owner,
      { onlyIfNew: true },
    )
    // Two first sign-ins can race here; whichever the store took is the account, so it is read
    // back rather than assumed.
    return (await read(stores.registry, key))?.owner ?? signIn.id
  }
  if (held.owner === signIn.id) return signIn.id
  // Two identities, one address. Only a sign-in that brings documents of its own can move it: the
  // account the person has been using keeps the address against a sign-in with nothing in hand.
  if (!(await stores.ownsVault(signIn.id))) return held.owner
  const theirs = await stores.ownsVault(held.owner)
  if (held.provisional || !theirs) {
    // The address moves to the account that has been in use. An identity that keeps documents of its
    // own can be left behind by that, and what it left is what this account cannot open.
    if (theirs) await stores.orphaned?.(signIn.id, held.owner)
    await stores.registry.setJSON(key, { owner: signIn.id } satisfies Owner)
    return signIn.id
  }
  // Two accounts that both keep documents: the first claimant stands, and this one's stay sealed
  // under an id nothing reads again — recorded for the same reason.
  await stores.orphaned?.(held.owner, signIn.id)
  return held.owner
}
