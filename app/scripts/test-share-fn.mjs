// The share function: a signed-in upload of sealed bytes, a read anyone with the id can make, a
// delete only the upload's token can make, ten uploads a day an account, and a sweep that takes what
// has expired. Nothing it stores names the account that shared.
import assert from "node:assert/strict"
import test from "node:test"

import {
  DAILY_SHARES,
  MAX_SHARE_BYTES,
  SHARE_STORES,
  handleShare,
  shareStoreName,
  sweepShares,
} from "../netlify/lib/share.ts"
import { memoryStore } from "./netlify-store.mjs"

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 2, 12)
const user = "account-7f3a"
const sealed = (size = 64) => {
  const bytes = new Uint8Array(size)
  bytes[0] = 1
  return bytes
}

const json = (body) => JSON.stringify(body)

async function upload(env, { days = 7, body = sealed(), caller = user } = {}) {
  const req = new Request(`https://app.test/.netlify/functions/share?days=${days}`, {
    method: "POST",
    body: json({ data: Buffer.from(body).toString("base64url") }),
  })
  const res = await handleShare(req, { ...env, caller })
  return { status: res.status, body: await res.json() }
}

const read = (env, id, now = NOW) =>
  handleShare(new Request(`https://app.test/share?id=${id}`), { ...env, caller: null, now })

const remove = (env, id, token, caller = user) =>
  handleShare(
    new Request(`https://app.test/share?route=delete&id=${id}`, {
      method: "POST",
      body: json(token ? { deleteToken: token } : {}),
    }),
    { ...env, caller },
  )

const setup = () => ({ store: memoryStore(), now: NOW, published: true })

test("an upload needs an account, a lifetime it offers and sealed bytes under the cap", async () => {
  const env = setup()
  assert.equal((await upload(env, { caller: null })).status, 401)
  assert.equal((await upload(env, { days: 3 })).status, 400)
  assert.equal((await upload(env, { days: 31 })).status, 400)
  assert.equal((await upload(env, { body: sealed(MAX_SHARE_BYTES + 1) })).status, 413)
  assert.equal((await upload(env, { body: sealed(10) })).status, 400)
  const wrongVersion = sealed()
  wrongVersion[0] = 2
  assert.equal((await upload(env, { body: wrongVersion })).status, 400)
  const notSealed = new Request("https://app.test/share?days=7", { method: "POST", body: "{}" })
  assert.equal((await handleShare(notSealed, { ...env, caller: user })).status, 400)
  assert.equal(env.store.data.size, 0, "a refused upload stores nothing")
})

test("a share reads back as the bytes it was, until its lifetime runs out", async () => {
  const env = setup()
  const body = sealed(300)
  body[200] = 42
  const answer = await upload(env, { days: 1, body })
  assert.equal(answer.status, 201)
  assert.match(answer.body.id, /^[A-Za-z0-9_-]{22}$/)
  assert.match(answer.body.deleteToken, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(answer.body.expiresAt, NOW + DAY)
  const res = await read(env, answer.body.id)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get("x-gots-expires"), String(NOW + DAY))
  assert.equal(res.headers.get("cache-control"), "no-store")
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), body)
  assert.equal((await read(env, answer.body.id, NOW + DAY)).status, 404)
  assert.equal((await read(env, "not-an-id")).status, 404)
})

test("each lifetime it offers is the one it keeps", async () => {
  for (const days of [1, 7, 14, 30]) {
    const env = setup()
    assert.equal((await upload(env, { days })).body.expiresAt, NOW + days * DAY)
  }
})

test("only the upload's token deletes a share", async () => {
  const env = setup()
  const { id, deleteToken } = (await upload(env)).body
  assert.equal((await remove(env, id, deleteToken, null)).status, 401)
  assert.equal((await remove(env, id)).status, 403)
  assert.equal((await remove(env, id, "x".repeat(43))).status, 403)
  assert.equal((await read(env, id)).status, 200)
  assert.equal((await remove(env, id, deleteToken)).status, 204)
  assert.equal((await read(env, id)).status, 404)
  assert.ok(![...env.store.data.keys()].some((key) => key.includes(id)), "nothing of it is left")
})

test("an account shares ten missions a day, and the next day it can share again", async () => {
  const env = setup()
  for (let i = 0; i < DAILY_SHARES; i++) assert.equal((await upload(env)).status, 201)
  const refused = await upload(env)
  assert.equal(refused.status, 429)
  assert.match(refused.body.error, /10 missions a day/)
  assert.equal((await upload(env, { caller: "someone-else" })).status, 201)
  assert.equal((await upload({ ...env, now: NOW + DAY })).status, 201)
})

test("nothing stored names the account, and the day's counts can't be joined across days", async () => {
  const env = setup()
  await upload(env)
  await upload({ ...env, now: NOW + DAY })
  const stored = JSON.stringify([...env.store.data.entries()])
  assert.ok(!stored.includes(user))
  const limits = [...env.store.data.keys()].filter((key) => key.startsWith("limits/"))
  assert.equal(limits.length, 2)
  assert.notEqual(limits[0].split("/")[2], limits[1].split("/")[2])
})

test("the sweep takes the shares whose day has passed and the counts before yesterday", async () => {
  const env = setup()
  const short = (await upload(env, { days: 1 })).body.id
  const long = (await upload(env, { days: 30 })).body.id
  const early = await sweepShares(env.store, NOW + DAY)
  assert.deepEqual(early, { shares: 0, limits: 0 }, "a share ending today keeps its last hours")
  const swept = await sweepShares(env.store, NOW + 2 * DAY)
  assert.deepEqual(swept, { shares: 1, limits: 1 })
  assert.equal((await read(env, short, NOW)).status, 404)
  assert.equal((await read(env, long, NOW + 2 * DAY)).status, 200)
})

test("a burst of uploads from one account spends the day's limit once, and nothing throws", async () => {
  const env = setup()
  const answers = await Promise.all(Array.from({ length: DAILY_SHARES + 5 }, () => upload(env)))
  const statuses = answers.map((answer) => answer.status)
  assert.equal(statuses.filter((status) => status === 201).length, DAILY_SHARES)
  assert.ok(
    statuses.every((status) => [201, 429, 503].includes(status)),
    statuses.join(","),
  )
})

test("the candidate's store is named literally, and the sweep keeps both", () => {
  assert.equal(shareStoreName(true), "gots-shares")
  assert.equal(shareStoreName(false), "gots-shares-candidate")
  assert.deepEqual(SHARE_STORES, ["gots-shares", "gots-shares-candidate"])
})

test("the site route answers whether the deploy is published, which is what picks the store", async () => {
  for (const published of [true, false]) {
    const res = await handleShare(new Request("https://app.test/share?route=site"), {
      ...setup(),
      published,
    })
    assert.equal(res.status, 200)
    assert.equal(res.headers.get("Cache-Control"), "no-store")
    assert.deepEqual(await res.json(), { published })
  }
})

// The two functions, not the rule they share: each one is invoked as Netlify invokes it, and the
// store it opens is recorded. A rename of the candidate's store, or a function that forgot the
// candidate, fails here — the literal test above can't notice either.
test("each function opens the store its deploy's own answer picks, and the sweep opens both", async (t) => {
  const asked = []
  t.mock.module("@netlify/blobs", {
    namedExports: {
      getStore: ({ name }) => {
        asked.push(name)
        return memoryStore()
      },
    },
  })
  const site = () => new Request("https://app.test/share?route=site")
  const { default: candidate } = await import("../netlify/functions/share.mts?candidate")
  await candidate(site(), { deploy: { published: false } })
  const { default: production } = await import("../netlify/functions/share.mts?production")
  await production(site(), { deploy: { published: true } })
  const { default: sweep } = await import("../netlify/functions/share-sweep.mts")
  await sweep()
  assert.deepEqual(asked, [
    "gots-shares-candidate",
    "gots-shares",
    "gots-shares",
    "gots-shares-candidate",
  ])
})
