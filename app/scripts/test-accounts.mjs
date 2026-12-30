/**
 * One email, one account.
 *
 * Netlify Identity makes a user per provider, so the same person signing in with GitHub and then
 * with Google is two ids, and every document Gots stores is keyed by one. These cases pin the rule
 * that resolves them: the address a provider proved names the account, the first identity to prove
 * it owns it, and an identity that brings a sealed vault beats one that has none.
 *
 * The store is the memory one the community cases use, so nothing here needs Netlify.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { accountOf, normalizeEmail } from "../netlify/lib/accounts.ts"
import { memoryStore } from "./netlify-store.mjs"

/** A store pair with the vaults that exist on it: the ids a person has really used Gots on. */
function setup(vaults = []) {
  const registry = memoryStore()
  const owned = new Set(vaults)
  /** Every record the resolver made of an address settling away from an identity. */
  const lost = []
  return {
    registry,
    ownsVault: async (id) => owned.has(id),
    owns: (id) => owned.add(id),
    orphaned: async (owner, displaced) => void lost.push({ owner, displaced }),
    lost,
  }
}

const github = { id: "gh-1", email: "tj@example.com", provider: "github" }
const google = { id: "go-2", email: "tj@example.com", provider: "google" }

test("an address is normalised, and anything that isn't one is no address", () => {
  assert.equal(normalizeEmail("  TJ@Example.COM "), "tj@example.com")
  assert.equal(normalizeEmail(""), null)
  assert.equal(normalizeEmail(undefined), null)
  assert.equal(normalizeEmail("nobody"), null)
  assert.equal(normalizeEmail("two@at@example.com"), null)
  assert.equal(normalizeEmail("sp ace@example.com"), null)
})

test("one email, one account, whichever provider is asked second", async () => {
  const env = setup(["gh-1"])
  assert.equal(await accountOf(env, github), "gh-1")
  // The Google sign-in has no vault of its own: it is the same person, and joins the account.
  assert.equal(await accountOf(env, google), "gh-1")
  // And it stays that way: asking twice reads the same owner.
  assert.equal(await accountOf(env, google), "gh-1")
})

test("an identity that brings a vault takes its address back from one that has none", async () => {
  const env = setup()
  // The Google sign-in gets there first, before the GitHub account has ever been seen here.
  assert.equal(await accountOf(env, google), "go-2")
  // The GitHub identity already keeps documents, so the address is its own again.
  env.owns("gh-1")
  assert.equal(await accountOf(env, github), "gh-1")
  assert.equal(await accountOf(env, google), "gh-1")
})

test("an address first claimed by an identity with no documents is provisional", async () => {
  const env = setup()
  // The Google sign-in is the first after the upgrade, and turns sync on before the older GitHub
  // identity is next seen: both now keep documents, and the older one is still the account.
  assert.equal(await accountOf(env, google), "go-2")
  env.owns("go-2")
  env.owns("gh-1")
  assert.equal(await accountOf(env, github), "gh-1")
  // And it stays settled there.
  assert.equal(await accountOf(env, google), "gh-1")
})

test("a claim neither side has documents for is the first identity to sign in", async () => {
  const env = setup()
  assert.equal(await accountOf(env, google), "go-2")
  // Neither keeps a vault: the first sign-in is the account, and the GitHub one joins it.
  assert.equal(await accountOf(env, github), "go-2")
})

test("a claim made by an identity that already keeps documents is not provisional", async () => {
  const env = setup(["gh-1", "go-2"])
  assert.equal(await accountOf(env, github), "gh-1")
  // Both keep documents, and this one claimed the address with ours in hand: it stands.
  assert.equal(await accountOf(env, google), "gh-1")
})

test("two identities that both keep documents resolve to the one that claimed the address", async () => {
  const env = setup(["gh-1", "go-2"])
  assert.equal(await accountOf(env, github), "gh-1")
  assert.equal(await accountOf(env, google), "gh-1")
})

test("an identity the address leaves behind is recorded, so its documents can be forgotten", async () => {
  // Both keep documents: the first claimant stands, and the other's are sealed under an id nothing
  // will read again — the one case with no merge to make and something to tell the person (ADR 0209).
  const env = setup(["gh-1", "go-2"])
  assert.equal(await accountOf(env, github), "gh-1")
  assert.equal(await accountOf(env, google), "gh-1")
  assert.deepEqual(env.lost, [{ owner: "gh-1", displaced: "go-2" }])
})

test("an address taken back from a claim that has since gained documents records that too", async () => {
  const env = setup()
  assert.equal(await accountOf(env, google), "go-2")
  // The Google sign-in turned sync on after claiming, then the older GitHub account is next seen.
  env.owns("go-2")
  env.owns("gh-1")
  assert.equal(await accountOf(env, github), "gh-1")
  assert.deepEqual(env.lost, [{ owner: "gh-1", displaced: "go-2" }])
})

test("nothing is recorded where there is nothing to open", async () => {
  const env = setup()
  // A claim with no documents on either side: the first sign-in is the account, nothing was left.
  assert.equal(await accountOf(env, google), "go-2")
  assert.equal(await accountOf(env, github), "go-2")
  // And a sign-in with nothing in hand never displaces anyone.
  const env2 = setup(["gh-1"])
  assert.equal(await accountOf(env2, github), "gh-1")
  assert.equal(await accountOf(env2, google), "gh-1")
  assert.deepEqual(env.lost, [])
  assert.deepEqual(env2.lost, [])
})

test("two addresses are two accounts", async () => {
  const env = setup()
  assert.equal(await accountOf(env, github), "gh-1")
  assert.equal(await accountOf(env, { ...google, email: "someone@example.com" }), "go-2")
})

test("a sign-in with no address, or one an email and password made, is its own account", async () => {
  const env = setup()
  assert.equal(await accountOf(env, { id: "gh-3", provider: "github" }), "gh-3")
  assert.equal(await accountOf(env, { ...github, id: "pw-4", provider: "email" }), "pw-4")
  assert.equal(await accountOf(env, { ...google, id: "gh-1", email: "" }), "gh-1")
})

test("the store keeps a digest of the address and never the address", async () => {
  const env = setup()
  await accountOf(env, github)
  const dump = JSON.stringify([...env.registry.data.entries()])
  assert.ok(!dump.includes("example.com"), `a store with no address in it: ${dump}`)
  assert.equal(env.registry.data.size, 1)
})
