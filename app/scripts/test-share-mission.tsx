/**
 * Sharing a delivered mission from its own menu: the sheet seals what the bot holds on this device,
 * the store is handed only the sealed bytes, and the link it copies is the one key that opens them.
 * A link the account made is copied again with a tap, or taken down, from the same sheet, and a refusal from the
 * store is read where the reader asked.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { MissionPage, ResearchPage } from "@/routes/research"
import { db } from "@/lib/db"
import { expiresLine, takeDownShares } from "@/lib/mission-shares"
import { fromBase64Url, openShare } from "@/lib/share-crypto"

import {
  atWidth,
  botProfile,
  click,
  find,
  findAll,
  findText,
  json,
  labelled,
  missing,
  mount,
  seedSettings,
  until,
  withToasts,
  wordsOf,
} from "./component-kit.tsx"

const copied: string[] = []
Object.defineProperty(globalThis.navigator, "clipboard", {
  configurable: true,
  value: { writeText: async (text: string) => void copied.push(text) },
})

const QUESTION = "How do worktrees keep two branches apart?"
const MISSION = {
  id: "r_1",
  type: "learn",
  input: QUESTION,
  title: "Worktrees, explained",
  goal: "Say how a worktree differs from a clone.",
  format: "guide",
  audience: "A developer",
  depth: "overview",
  outline: ["What a worktree is"],
  source_kinds: ["docs"],
  stage: "delivered",
  formats: ["guide"],
  found: 1,
  claims: 1,
  written: 1,
  created_at: 1_000,
  researcher: { provider: "anthropic", model: "a-private-model" },
  ledger: {
    sources: [{ id: "s1", url: "https://git-scm.com/docs", title: "git-worktree", kind: "docs" }],
    claims: [
      {
        id: "c1",
        source: "s1",
        claim: "A worktree shares one repository.",
        snippet: "Manage multiple working trees attached to the same repository.",
        status: "verified",
      },
    ],
  },
  outputs: {
    guide: {
      sections: [
        {
          title: "What a worktree is",
          paragraphs: [[{ text: "One repository.", cites: ["c1"] }]],
        },
      ],
    },
  },
}

/**
 * When the share site says a link expires: a span from now rather than a date on the calendar, so
 * the sheet's own words ("Expires in N days") stay what the case asserts whenever it runs — a fixed
 * date turns the sentence into "Expires within a day" on the day before it, and the case with it.
 */
const EXPIRES = Date.now() + 8 * 86_400_000

/**
 * The bot's plugin and the app site's share store, side by side, recording what each was sent. The
 * `share` function also answers which deploy it runs on, which a share asks before it uploads.
 */
function world({
  refuse,
  refuseDelete,
  published = true,
  refuseSite,
}: {
  refuse?: string
  refuseDelete?: boolean
  published?: boolean
  refuseSite?: string
} = {}) {
  const store = {
    uploads: [] as { days: string | null; data: string }[],
    deletes: [] as { id: string | null; deleteToken: string }[],
    siteAsks: 0,
  }
  const { uploads, deletes } = store
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost")
    const method = (init?.method ?? "GET").toUpperCase()
    if (url.pathname.endsWith("/functions/share")) {
      if (method === "GET" && url.searchParams.get("route") === "site") {
        store.siteAsks += 1
        if (refuseSite) return json({ error: refuseSite }, 503)
        return json({ published })
      }
      const body = JSON.parse(String(init?.body ?? "{}"))
      if (url.searchParams.get("route") === "delete") {
        if (refuseDelete) return json({ error: "The store is away." }, 503)
        deletes.push({ id: url.searchParams.get("id"), deleteToken: body.deleteToken })
        return new Response(null, { status: 204 })
      }
      if (refuse) return json({ error: refuse }, 429)
      uploads.push({ days: url.searchParams.get("days"), data: body.data })
      return json(
        {
          id: `share${uploads.length}`.padEnd(22, "x"),
          deleteToken: "t".repeat(43),
          expiresAt: EXPIRES,
        },
        201,
      )
    }
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", features: ["research"] })
    if (url.pathname.endsWith("/plugins/gots/research") && method === "GET")
      return json({ missions: [MISSION], unavailable: null })
    if (/\/research\/r_1$/.test(url.pathname)) return json({ mission: MISSION })
    return json({ error: { message: `no route for ${url.pathname}` } }, 404)
  }) as unknown as typeof fetch
  return store
}

async function seed() {
  copied.length = 0
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.missionShares.clear()
  await db.profiles.bulkPut([botProfile("a", { id: "bot-1", botId: "bot-1", name: "A bot" })])
}

const screen = () => (
  <MemoryRouter initialEntries={["/research/r_1"]}>
    <Routes>
      <Route path="research/:id" element={<MissionPage />} />
    </Routes>
  </MemoryRouter>
)

async function openShareSheet() {
  await until(async () => Boolean(labelled("button", "Mission options")), "the mission's menu")
  await click(labelled("button", "Mission options"))
  await until(async () => Boolean(find('[role="menuitem"]')), "the menu open")
  await click(findAll('[role="menuitem"]').find((one) => wordsOf(one) === "Share"))
  await until(async () => Boolean(find("[data-share-mission]")), "the share sheet")
}

test(
  "a link seals the mission here, and the store holds bytes only the link's key opens",
  atWidth(390, async () => {
    await seed()
    const store = world()
    await mount(screen(), async () => {
      await openShareSheet()
      await click(findText('[role="radio"]', "30 days"))
      await click(findText("[data-share-mission] button", "Create link"))
      await until(async () => copied.length === 1, "the link copied")
      await until(async () => Boolean(find("[data-share-link]")), "the link listed")

      assert.equal(store.uploads.length, 1)
      assert.equal(store.siteAsks, 1, "the link asks which deploy it is before it uploads")
      assert.equal(store.uploads[0].days, "30")
      const [row] = await db.missionShares.toArray()
      assert.equal(copied[0], row.link)
      const match = /^https:\/\/share\.example\/r\/learn\/([^#]+)#(.+)$/.exec(row.link)
      assert.ok(match, "the link is the share site's, its type in the path and its key after the #")
      assert.equal(row.title, MISSION.title, "the row keeps the title Research's list names it by")
      assert.equal(match[1], row.id)
      assert.ok(!store.uploads[0].data.includes(match[2]), "the key never reaches the store")

      const opened = (await openShare(fromBase64Url(store.uploads[0].data), match[2])) as {
        mission: Record<string, unknown>
      }
      assert.equal(opened.mission.title, MISSION.title)
      assert.equal(opened.mission.input, undefined, "the question never travels")
      assert.equal(opened.mission.researcher, undefined, "who ran it never travels")
      const claims = (opened.mission.ledger as { claims: { snippet: string }[] }).claims
      assert.equal(claims[0].snippet, MISSION.ledger.claims[0].snippet, "quotes always travel")
      assert.ok(missing("#share-quotes"), "and neither is a choice")
      assert.ok(missing("#share-question"))
    })
  }),
)

test(
  "a link listed in the sheet is copied again and taken down with its token",
  atWidth(390, async () => {
    await seed()
    const store = world()
    await mount(screen(), async () => {
      await openShareSheet()
      await click(findText("[data-share-mission] button", "Create link"))
      await until(async () => Boolean(find("[data-share-link]")), "the link listed")
      const row = find("[data-share-link]")
      assert.match(wordsOf(row), /Expires in \d+ days/)
      await click(row.querySelector("button"))
      await until(async () => copied.length === 2, "copied again with a tap on the row")
      assert.equal(copied[1], copied[0])

      await click(labelled("button", "Delete link"))
      await until(async () => Boolean(find('[role="alertdialog"]')), "the question")
      await click(findText('[role="alertdialog"] button', "Delete"))
      await until(async () => !find("[data-share-link]"), "the link gone from the sheet")
      assert.deepEqual(store.deletes, [
        { id: "share1".padEnd(22, "x"), deleteToken: "t".repeat(43) },
      ])
      const [kept] = await db.missionShares.toArray()
      assert.ok(kept.deletedAt, "the row stays, marked, so the other devices learn it is gone")
    })
  }),
)

test(
  "a store that refuses says so in the sheet, and nothing is kept",
  atWidth(390, async () => {
    await seed()
    world({ refuse: "You can share 10 missions a day. Try again tomorrow." })
    await withToasts(async (said) => {
      await mount(screen(), async () => {
        await openShareSheet()
        await click(findText("[data-share-mission] button", "Create link"))
        await until(async () => Boolean(find('[data-share-mission] [role="alert"]')), "the refusal")
        assert.match(wordsOf(find('[data-share-mission] [role="alert"]')), /10 missions a day/)
        assert.deepEqual(said, [])
        assert.equal(copied.length, 0)
        assert.equal(await db.missionShares.count(), 0)
      })
    })
  }),
)

test(
  "a deploy that can't say whether it is published refuses the link, and stores nothing",
  atWidth(390, async () => {
    await seed()
    const store = world({ refuseSite: "The site didn't answer. Try again." })
    await mount(screen(), async () => {
      await openShareSheet()
      await click(findText("[data-share-mission] button", "Create link"))
      await until(async () => Boolean(find('[data-share-mission] [role="alert"]')), "the failure")
      assert.match(wordsOf(find('[data-share-mission] [role="alert"]')), /didn't answer/)
      assert.equal(store.uploads.length, 0, "no bytes for a link that can't be built")
      assert.equal(await db.missionShares.count(), 0)
    })
  }),
)

test(
  "a deploy built with no address of its own makes no link, rather than production's",
  atWidth(390, async () => {
    await seed()
    const store = world({ published: false })
    await mount(screen(), async () => {
      await openShareSheet()
      await click(findText("[data-share-mission] button", "Create link"))
      await until(async () => Boolean(find('[data-share-mission] [role="alert"]')), "the failure")
      assert.match(wordsOf(find('[data-share-mission] [role="alert"]')), /no share site/)
      assert.equal(store.uploads.length, 0, "no bytes for a link that can't be built")
      assert.equal(await db.missionShares.count(), 0)
    })
  }),
)

const shareRow = (id: string, title: string, at: number, extra: object = {}) => ({
  id: id.padEnd(22, "x"),
  missionId: `r_${id}`,
  profileId: "bot-1",
  title,
  link: `https://share.hermesgots.dev/r/learn/${id.padEnd(22, "x")}#key-${id}`,
  deleteToken: "t".repeat(43),
  createdAt: at,
  expiresAt: Date.now() + 3 * 86_400_000,
  updatedAt: at,
  ...extra,
})

const home = () => (
  <MemoryRouter initialEntries={["/research"]}>
    <Routes>
      <Route path="research" element={<ResearchPage />} />
    </Routes>
  </MemoryRouter>
)

test(
  "Research lists every live link the account made, by its mission, and copies one with a tap",
  atWidth(390, async () => {
    await seed()
    world()
    await db.missionShares.bulkPut([
      shareRow("a", "Worktrees, explained", Date.UTC(2026, 11, 1)),
      shareRow("b", "Bun or Deno", Date.UTC(2026, 11, 2)),
      shareRow("c", "Taken down", Date.UTC(2026, 11, 2), { deletedAt: Date.now() }),
      shareRow("d", "Lapsed", Date.UTC(2026, 10, 1), { expiresAt: Date.now() - 1 }),
    ])
    await mount(home(), async () => {
      await until(async () => Boolean(labelled("button", "Shared links")), "the header's button")
      await click(labelled("button", "Shared links"))
      await until(
        async () => findAll("[data-shared-links] [data-share-link]").length > 0,
        "the list",
      )
      const rows = findAll("[data-shared-links] [data-share-link]").map(wordsOf)
      assert.equal(rows.length, 2, "a deleted or lapsed link is left out")
      assert.match(rows[0], /^Bun or Deno.*December 2, 2026 · Expires in \d+ days/)
      assert.match(rows[1], /^Worktrees, explained/)
      await click(labelled("button", "Copy link to Bun or Deno"))
      await until(async () => copied.length === 1, "copied")
      assert.equal(copied[0], shareRow("b", "", 0).link)
    })
  }),
)

test(
  "Research offers no list of links before the account made one",
  atWidth(390, async () => {
    await seed()
    world()
    await mount(home(), async () => {
      await until(async () => Boolean(find("h2")), "the screen")
      assert.ok(!labelled("button", "Shared links"))
    })
  }),
)

test("a take-down the store refused leaves the link live, never marked gone", async () => {
  await seed()
  world({ refuseDelete: true })
  const now = Date.now()
  await db.missionShares.put({
    id: "z".repeat(22),
    missionId: "r_1",
    profileId: "bot-1",
    link: "https://share.hermesgots.dev/r/zzz#k",
    deleteToken: "t".repeat(43),
    createdAt: now,
    expiresAt: now + 86_400_000,
    updatedAt: now,
  })
  await takeDownShares("r_1")
  const [row] = await db.missionShares.toArray()
  assert.equal(
    row.deletedAt,
    undefined,
    "the store still serves it, so no device is told it's gone",
  )
})

test("a link past its expiry says so rather than reading as alive", () => {
  const now = Date.UTC(2026, 11, 3)
  assert.equal(expiresLine(now - 86_400_000, now), "Expired")
  assert.equal(expiresLine(now + 3_600_000, now), "Expires within a day")
  assert.equal(expiresLine(now + 3 * 86_400_000, now), "Expires in 3 days")
})
