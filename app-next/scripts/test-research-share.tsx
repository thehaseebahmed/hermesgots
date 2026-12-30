/**
 * A shared research mission: what the envelope carries and keeps back, how a link's life reads, and
 * the store of links on this device: a share is read afresh, sealed and stored only as its row, a
 * link that can't be built uploads nothing, and taking a link or a mission's links down forgets them.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { db, type MissionShare } from "@/lib/db"
import {
  deleteShare,
  expiresLine,
  shareEnvelope,
  shareLink,
  shareMission,
  takeDownShares,
} from "@/lib/research-share"

const DAY = 86_400_000
const HOST = { baseUrl: "https://share-host.invalid/v1", apiKey: "own" }

const VISIT = {
  id: "v1",
  type: "visit",
  stage: "delivered",
  input: "Where should I eat in Lisbon?",
  title: "Lisbon",
  diagnostics: { searches: 4 },
  suggestions: ["More cafés"],
  visit: {
    place: { name: "Lisbon" },
    covers: ["food"],
    diets: ["vegan"],
    diet_note: "No nuts",
    budget: "mid",
  },
  outputs: { visit: { hidden: 2, venues: [{ name: "Ao 26", diets: ["vegan"] }] } },
  ledger: { claims: [{ id: "c1", text: "Vegan", diet: "vegan" }] },
}

test("a share carries the answer and keeps back how it was asked and who ran it", () => {
  const out = shareEnvelope(VISIT, { preferences: false, searches: false }, 5)
  assert.equal(out.v, 1)
  assert.equal(out.sharedAt, 5)
  const m = out.mission as Record<string, unknown>
  assert.equal(m.title, "Lisbon")
  for (const kept of ["input", "diagnostics", "suggestions", "stage"]) assert.ok(!(kept in m))
  const visit = m.visit as Record<string, unknown>
  assert.deepEqual(Object.keys(visit).sort(), ["covers", "place"])
  const venues = (m.outputs as { visit: { venues: { diets: string[] }[] } }).visit.venues
  assert.deepEqual(venues[0]!.diets, [])
  const claims = (m.ledger as { claims: Record<string, unknown>[] }).claims
  assert.ok(!("diet" in claims[0]!))
})

test("a share keeps the visitor's preferences only when they include them", () => {
  const m = shareEnvelope(VISIT, { preferences: true, searches: false }).mission as {
    visit: Record<string, unknown>
  }
  assert.equal(m.visit.diet_note, "No nuts")
  assert.equal(m.visit.budget, "mid")
})

test("only a finished mission can be shared", () => {
  assert.throws(() =>
    shareEnvelope({ ...VISIT, stage: "reading" }, { preferences: false, searches: false }),
  )
})

test("a link's life reads in whole days, rounded up", () => {
  assert.equal(expiresLine(10 * DAY, 0), "Expires in 10 days")
  assert.equal(expiresLine(DAY / 24, 0), "Expires within a day")
  assert.equal(expiresLine(0, 0), "Expired")
  assert.equal(
    shareLink("https://s.example", "learn", "abc", "KEY"),
    "https://s.example/r/learn/abc#KEY",
  )
})

type Call = { method: string; url: string; body: unknown }

async function withFunctions(
  answer: (call: Call) => Response,
  run: (calls: Call[]) => Promise<void>,
) {
  const calls: Call[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = {
      method: init?.method ?? "GET",
      url: String(input),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }
    calls.push(call)
    return answer(call)
  }) as typeof fetch
  try {
    await run(calls)
  } finally {
    globalThis.fetch = realFetch
    await db.missionShares.clear()
  }
}

const DONE = { id: "r1", type: "learn", stage: "delivered", title: "Transformers", input: "secret" }

test("sharing reads the mission afresh, seals it here and keeps only its row", async () => {
  await withFunctions(
    ({ method, url }) => {
      if (url.includes("/research/r1")) return new Response(JSON.stringify({ mission: DONE }))
      if (url.includes("route=site")) return new Response(JSON.stringify({ published: true }))
      if (method === "POST")
        return new Response(JSON.stringify({ id: "s1", deleteToken: "t1", expiresAt: 9e15 }))
      return new Response("{}", { status: 404 })
    },
    async (calls) => {
      const row = await shareMission(HOST, "p1", "r1", { preferences: false, searches: false }, 7)
      assert.match(row.link, /^https:\/\/share\.example\/r\/learn\/s1#[A-Za-z0-9_-]+$/)
      assert.equal(row.title, "Transformers")
      assert.deepEqual(await db.missionShares.toArray(), [row])
      const upload = calls.find((c) => c.method === "POST")
      assert.ok(upload)
      assert.match(upload.url, /days=7/)
      // Only the sealed bytes leave: no word of the mission rides in the clear.
      assert.doesNotMatch(JSON.stringify(upload.body), /Transformers|secret/)
    },
  )
})

test("a deploy with no share site uploads nothing", async () => {
  await withFunctions(
    ({ url }) => {
      if (url.includes("/research/r1")) return new Response(JSON.stringify({ mission: DONE }))
      if (url.includes("route=site")) return new Response(JSON.stringify({ published: false }))
      return new Response("{}")
    },
    async (calls) => {
      await assert.rejects(
        shareMission(HOST, "p1", "r1", { preferences: false, searches: false }, 7),
        /no share site/,
      )
      assert.equal(calls.filter((c) => c.method === "POST").length, 0)
      assert.equal(await db.missionShares.count(), 0)
    },
  )
})

const share = (id: string, missionId: string): MissionShare => ({
  id,
  missionId,
  profileId: "p1",
  title: "",
  link: `https://share.example/r/learn/${id}#k`,
  deleteToken: `t-${id}`,
  days: 7,
  createdAt: 1,
  expiresAt: 9e15,
})

test("taking a link down forgets it, and one the site has dropped already counts as down", async () => {
  await withFunctions(
    () => new Response("{}", { status: 404 }),
    async (calls) => {
      await db.missionShares.bulkPut([share("a", "r1"), share("b", "r2")])
      await deleteShare(share("a", "r1"))
      assert.deepEqual(
        (await db.missionShares.toArray()).map((r) => r.id),
        ["b"],
      )
      assert.deepEqual(calls[0]!.body, { deleteToken: "t-a" })
    },
  )
})

test("deleting a mission takes down its links and leaves other missions' links", async () => {
  await withFunctions(
    ({ url }) => (url.includes("id=c") ? new Response("{}", { status: 500 }) : new Response("{}")),
    async () => {
      await db.missionShares.bulkPut([
        share("a", "r1"),
        share("b", "r1"),
        share("c", "r1"),
        share("d", "r2"),
      ])
      await takeDownShares("r1")
      // The one the site refused stays, so it can be taken down again.
      assert.deepEqual((await db.missionShares.toArray()).map((r) => r.id).sort(), ["c", "d"])
    },
  )
})
