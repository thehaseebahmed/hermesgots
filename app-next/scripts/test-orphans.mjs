/**
 * What is left when an address settles away from an identity, and what forgetting it does.
 *
 * Two sign-ins with one proved address are one account (ADR 0207), and one of the two identities keeps
 * the id every document is sealed under — but the other may already keep documents of its own, sealed
 * with a data key no server holds. Nothing can open them, so the resolver records that they exist and
 * the person is offered the one action there is: forget them, which deletes the sealed documents, the
 * vault among them, and whatever the board still says about that identity (ADR 0209).
 *
 * The stores are the memory ones the account and community cases use, so nothing here needs Netlify.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { forgetOrphans, orphaned, orphansOf } from "../netlify/lib/orphans.ts"
import { memoryStore } from "./netlify-store.mjs"

const DOCS = ["vault", "bots", "prompts", "settings", "appearance", "shares", "code"]
const NOW = Date.UTC(2026, 11, 6, 12)

/** The three stores the record lives across, and a clock a case can move. */
function setup() {
  const registry = memoryStore()
  const sync = memoryStore()
  const community = memoryStore()
  let clock = NOW
  const stores = {
    registry,
    sync,
    community,
    now: () => clock,
  }
  return {
    ...stores,
    stores,
    later: (ms) => {
      clock += ms
    },
  }
}

/** An identity that keeps documents of its own: the seven sealed documents, its vault among them. */
function keepsDocuments(env, id) {
  for (const doc of DOCS) env.sync.data.set(`${id}/${doc}`, { sealed: `${id}-${doc}` })
}

/** And its place on the board, as joining makes it: a private record, a name, a public row, a report. */
function onTheBoard(env, id, login) {
  env.registry.data.set(`users/${id}/community`, { login, joinedAt: NOW, via: "google", minted: true })
  env.registry.data.set(`community/owners/${login}`, { userId: id })
  env.community.data.set(`users/${login}`, { login, days: { "2026-12-06": {} } })
  env.registry.data.set(`community/reports/${id}/h1`, { at: NOW, days: {} })
}

test("an identity is recorded once, however many times it signs in", async () => {
  const env = setup()
  await orphaned(env.stores, "gh-1", "go-2")
  env.later(60_000)
  await orphaned(env.stores, "gh-1", "go-2")
  const kept = await orphansOf(env.stores, "gh-1")
  assert.deepEqual(kept, [{ id: "go-2", at: NOW + 60_000 }])
  // Nothing about it is public: the record lives in the private registry.
  assert.equal(env.community.data.size, 0)
  assert.ok(env.registry.data.has("accounts/orphans/gh-1"))
})

test("forgetting deletes the documents, the vault and the board row", async () => {
  const env = setup()
  keepsDocuments(env, "go-2")
  onTheBoard(env, "go-2", "gots-4f3a1b")
  await orphaned(env.stores, "gh-1", "go-2")

  assert.equal(await forgetOrphans(env.stores, "gh-1"), 1)

  // Every sealed document is gone, the vault with them: nothing of that identity is left to open.
  for (const doc of DOCS) assert.equal(env.sync.data.has(`go-2/${doc}`), false, doc)
  // And so is everything the board said about it.
  assert.equal(env.registry.data.has("users/go-2/community"), false)
  assert.equal(env.registry.data.has("community/owners/gots-4f3a1b"), false)
  assert.equal(env.community.data.has("users/gots-4f3a1b"), false)
  assert.equal(env.registry.data.has("community/reports/go-2/h1"), false)
  // The record goes too, so the app stops offering it.
  assert.deepEqual(await orphansOf(env.stores, "gh-1"), [])
})

test("the account's own documents and name are untouched", async () => {
  const env = setup()
  keepsDocuments(env, "go-2")
  keepsDocuments(env, "gh-1")
  onTheBoard(env, "go-2", "gots-4f3a1b")
  onTheBoard(env, "gh-1", "octocat")
  await orphaned(env.stores, "gh-1", "go-2")

  await forgetOrphans(env.stores, "gh-1")

  for (const doc of DOCS) assert.ok(env.sync.data.has(`gh-1/${doc}`), doc)
  assert.ok(env.registry.data.has("users/gh-1/community"))
  assert.ok(env.community.data.has("users/octocat"))
  assert.deepEqual(env.registry.data.get("community/owners/octocat"), { userId: "gh-1" })
})

test("a name another account holds by now is not taken from it", async () => {
  const env = setup()
  keepsDocuments(env, "go-2")
  onTheBoard(env, "go-2", "tj")
  // Since the record was made, the name moved on: it is somebody else's row and owner key now.
  env.registry.data.set("community/owners/tj", { userId: "someone-else" })
  env.community.data.set("users/tj", { login: "tj", days: {} })
  await orphaned(env.stores, "gh-1", "go-2")

  await forgetOrphans(env.stores, "gh-1")

  assert.ok(env.community.data.has("users/tj"), "the row stays")
  assert.deepEqual(env.registry.data.get("community/owners/tj"), { userId: "someone-else" })
  // Its own record is still this identity's to lose, and it goes.
  assert.equal(env.registry.data.has("users/go-2/community"), false)
})

test("an account with nothing left behind forgets nothing", async () => {
  const env = setup()
  keepsDocuments(env, "gh-1")
  assert.equal(await forgetOrphans(env.stores, "gh-1"), 0)
  // Nothing was touched, and no record was written just because someone asked.
  for (const doc of DOCS) assert.ok(env.sync.data.has(`gh-1/${doc}`), doc)
  assert.equal(env.registry.data.has("accounts/orphans/gh-1"), false)
})

test("an identity id that is not one is never written or deleted", async () => {
  const env = setup()
  await orphaned(env.stores, "gh-1", "../etc/passwd")
  await forgetOrphans(env.stores, "gh-1")
  // `forgetDocs` refuses a name the document store wouldn't serve, so nothing outside it is touched.
  assert.equal(env.sync.data.size, 0)
})
