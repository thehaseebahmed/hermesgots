/**
 * The Code list drawn as a pill's sections: Pinned above the section each open session's state names,
 * a foot whose round button starts a session, and a typed search that runs the same rows flat.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, saveChatFilter, type Conversation } from "@/lib/db"
import type { HermesProject } from "@/lib/hermes"
import { CODE_PATH } from "@/lib/list-screens"
import { projectsCacheKey } from "@/lib/projects"
import { CodePage } from "@/routes/code"
import {
  Path,
  botProfile,
  click,
  findAll,
  find,
  json,
  missing,
  mount,
  path,
  pressDown,
  projectHost,
  seedSettings,
  type,
  until,
} from "./component-kit.tsx"

const bot = botProfile("code-list", { id: "bot-code", name: "Lister" })

const session = (id: string, patch: Partial<Conversation>): Conversation => ({
  id,
  profileId: bot.id,
  projectId: "p-1",
  title: `Session ${id}`,
  hermesSessionId: `${id}-hermes`,
  createdAt: 10,
  updatedAt: 20,
  changedAt: 20,
  prs: [],
  ...patch,
})

test("Code draws a pill's rows in sections, Pinned first, under the shared foot", async () => {
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.bulkPut([
    session("newer", { createdAt: 30, updatedAt: 40 }),
    session("older", { createdAt: 5, updatedAt: 40, pinned: true }),
    session("done", { createdAt: 1, updatedAt: 40, resolvedAt: 50 }),
  ])
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter>
      <CodePage />
    </MemoryRouter>,
    async () => {
      await until(async () => findAll("[data-slot=session-rows] li").length === 2, "the open rows")
      const headings = findAll("[data-slot=session-sections] section").map((one) =>
        one.getAttribute("aria-label"),
      )
      assert.deepEqual(
        headings,
        ["Pinned", "Idle"],
        "Pinned leads, the empty sections are left out",
      )
      const titles = findAll("[data-slot=session-rows] li").map((li) => li.textContent ?? "")
      assert.ok(titles[0].includes("Session older"), "the pinned session leads")
      assert.ok(titles[1].includes("Session newer"), "then the idle one, by last activity")
      assert.ok(find('[data-slot="list-foot"] button[aria-label="New session"]'), "the foot's +")
      assert.equal(findAll('header [aria-label="Search"]').length, 0, "no search button in the bar")
      assert.ok(find('[data-slot="list-foot"] [aria-label^="Search"]'), "the search is the foot's")
      // A typed search is a narrowing rather than a pill: the list runs flat, its headers removed.
      await click(find('[data-slot="list-foot"] [aria-label^="Search"]'))
      await type(find('input[aria-label="Search sessions"]'), "newer")
      await until(
        async () => findAll("[data-slot=session-rows] li").length === 1,
        "the searched rows",
      )
      assert.equal(findAll("[data-slot=session-sections]").length, 0, "no sections under a search")
      await type(find('input[aria-label="Search sessions"]'), "")
      await until(
        async () => findAll("[data-slot=session-rows] li").length === 2,
        "the sections back",
      )
    },
  )
})

test("the pills are All, AFK, Resolved and a project each; put-away and archived sessions hide", async () => {
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.bulkPut([
    session("plain", { createdAt: 30, updatedAt: 40 }),
    session("robot", { createdAt: 29, updatedAt: 40, afk: true }),
    session("done", { createdAt: 28, updatedAt: 40, resolvedAt: 50, afk: true }),
    session("gone", { createdAt: 27, updatedAt: 40, discardedAt: 50 }),
    session("shelved", { createdAt: 26, updatedAt: 40, archived: true }),
  ])
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter>
      <CodePage />
    </MemoryRouter>,
    async () => {
      const rows = () => findAll("[data-slot=session-rows] li").map((li) => li.textContent ?? "")
      const pill = (name: string) =>
        findAll('[aria-label="Filter sessions"] button').find((b) => b.textContent === name)!
      await until(async () => rows().length === 2, "only open sessions under All")
      assert.deepEqual(
        findAll('[aria-label="Filter sessions"] button')
          .map((b) => b.textContent)
          .slice(0, 3),
        ["All", "AFK", "Resolved"],
      )
      assert.equal(
        findAll('[aria-label="Filter sessions"] button').some((b) => b.textContent === "Discarded"),
        false,
        "no Discarded pill: a discarded session is its project's to show",
      )
      pill("AFK").click()
      await until(async () => rows().length === 1 && rows()[0].includes("Session robot"), "AFK")
      pill("Resolved").click()
      await until(async () => rows().length === 1 && rows()[0].includes("Session done"), "Resolved")
    },
  )
})

test("with AFK off the pills are All and Resolved, and a kept AFK pill reads back as All", async () => {
  await seedSettings({ developer: true, activeProfileId: bot.id, afk: false })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.bulkPut([
    session("plain", { createdAt: 30, updatedAt: 40 }),
    session("robot", { createdAt: 29, updatedAt: 40, afk: true }),
  ])
  // A device that kept the AFK pill before the switch was turned off keeps its key in the store.
  await saveChatFilter(CODE_PATH, "afk")
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter>
      <CodePage />
    </MemoryRouter>,
    async () => {
      const rows = () => findAll("[data-slot=session-rows] li").map((li) => li.textContent ?? "")
      await until(async () => rows().length === 2, "both sessions under the pill it falls back to")
      assert.deepEqual(
        findAll('[aria-label="Filter sessions"] button')
          .map((b) => b.textContent)
          .slice(0, 2),
        ["All", "Resolved"],
        "AFK's pill goes with AFK's switch",
      )
      assert.ok(
        findAll('[aria-label="Filter sessions"] button').every((b) => b.textContent !== "AFK"),
        "and no AFK pill is drawn anywhere in the row",
      )
    },
  )
})

test("a row the host reports working says no wait, whatever a poll still carries", async () => {
  // A bot of its own: the runs are kept per connection, and this case's answer must not be read by
  // the cases above it — nor theirs by this one.
  const stale = botProfile("code-stale-wait", { id: "bot-stale", name: "Waiter" })
  await seedSettings({ developer: true, activeProfileId: stale.id })
  await db.profiles.clear()
  await db.profiles.put(stale)
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.bulkPut([
    session("work", { profileId: stale.id, title: "Session work", hermesSessionId: "h-work" }),
    session("parked", {
      profileId: stale.id,
      title: "Session parked",
      hermesSessionId: "h-parked",
    }),
  ])
  projectHost({
    host: "code-stale-wait",
    running: { "h-work": "running" },
    waiting: { "h-work": { kind: "plan" }, "h-parked": { kind: "plan" } },
  })

  await mount(
    <MemoryRouter>
      <CodePage />
    </MemoryRouter>,
    async () => {
      const row = (title: string) =>
        findAll("[data-slot=session-rows] li").find((li) =>
          (li.textContent ?? "").includes(title),
        ) ?? null
      await until(() => Boolean(row("Session parked")), "the sessions' rows")
      // The parked one is the control: its reason proves the host's answer has landed.
      await until(
        () => (row("Session parked")?.textContent ?? "").includes("Plan ready for review"),
        "the waiting row's reason",
      )
      assert.ok(
        !(row("Session work")?.textContent ?? "").includes("Plan ready for review"),
        "the run the host reports has moved past the plan a poll still carries",
      )
    },
  )
})

test("the foot's + lands the address New session is drawn at", async () => {
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.conversations.clear()
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter initialEntries={["/code"]}>
      <Path />
      <Routes>
        <Route path="/code" element={<CodePage />} />
        <Route path="/new" element={<p data-start-screen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      const foot = () => find('[data-slot="list-foot"] button[aria-label="New session"]')
      await until(async () => Boolean(foot()), "the foot's +")
      await click(foot())
      await until(async () => Boolean(find("[data-start-screen]")), "the start screen")
      assert.equal(path(), "/new", "the address the press lands")
    },
  )
})

/** The project a chip names: the copy this device kept for the bot the case seeds. */
const chipProject: HermesProject = {
  id: "p-chip",
  name: "Project one",
  description: null,
  createdAt: 1,
  lastActiveAt: 2,
  status: "ready",
  archived: false,
  folders: [
    { path: "/hermes/projects/p-chip", label: "p-chip", git: true, repo: "gots/one", branch: null },
  ],
}

test("Code opens on the pill this device kept, and a project chip is not remembered", async () => {
  // A bot of its own: the projects store keeps each connection's list for the page, so this case
  // reads a copy it seeded rather than one an earlier case left behind.
  const keeper = botProfile("code-kept-pill", { id: "bot-kept", name: "Keeper" })
  await seedSettings({ developer: true, activeProfileId: keeper.id })
  await db.profiles.clear()
  await db.profiles.put(keeper)
  await db.messages.clear()
  await db.conversations.clear()
  await db.hostCache.clear()
  await db.conversations.bulkPut([
    session("plain", { profileId: keeper.id, projectId: "p-chip", createdAt: 30, updatedAt: 40 }),
    session("robot", {
      profileId: keeper.id,
      projectId: "p-chip",
      createdAt: 29,
      updatedAt: 40,
      afk: true,
    }),
  ])
  // The chips' project is the copy this device kept, so they stand with the host away: every read
  // but the projects' is an empty answer, and that one is refused rather than read as an empty list.
  await db.hostCache.put({ key: projectsCacheKey(keeper), value: [chipProject] })
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/projects"))
      return json({ error: { message: "The host is away." } }, 503)
    return json({})
  }) as unknown as typeof fetch

  const rows = () => findAll("[data-slot=session-rows] li").map((one) => one.textContent ?? "")
  const chip = (name: string) =>
    findAll('[aria-label="Filter sessions"] button').find((one) => one.textContent === name)!
  const screen = () => (
    <MemoryRouter>
      <CodePage />
    </MemoryRouter>
  )

  await mount(screen(), async () => {
    await until(async () => rows().length === 2, "the open sessions under All")
    assert.equal(
      chip("All").getAttribute("aria-pressed"),
      "true",
      "a device that pressed no pill opens on All",
    )
    await click(chip("AFK"))
    await until(async () => rows().length === 1 && rows()[0].includes("Session robot"), "AFK")
  })

  // The pill is this device's, so opening the page again reads the one it was left on.
  await mount(screen(), async () => {
    await until(async () => rows().length === 1, "the AFK pill's sessions")
    assert.ok(rows()[0].includes("Session robot"), "only the AFK session is drawn")
    assert.equal(
      chip("AFK").getAttribute("aria-pressed"),
      "true",
      "the AFK pill is the one it opens on",
    )
    // A project's chip narrows the band beside the pill, and writes nothing.
    await click(chip("Project one"))
    await until(async () => rows().length === 2, "the chip's project")
    assert.equal(chip("Project one").getAttribute("aria-pressed"), "true", "the chip is pressed")
    assert.equal(chip("AFK").getAttribute("aria-pressed"), "false", "and the pill stands down")
  })

  // The chip was this visit's alone: the next open is on the pill, not on the project it named.
  await mount(screen(), async () => {
    await until(async () => rows().length === 1, "the pill the chip left alone")
    assert.ok(rows()[0].includes("Session robot"), "the AFK session alone is drawn")
    assert.equal(
      chip("AFK").getAttribute("aria-pressed"),
      "true",
      "the pill this device kept is the one it opens on",
    )
    assert.equal(
      chip("Project one").getAttribute("aria-pressed"),
      "false",
      "and the chip is remembered nowhere",
    )
  })
})

test("the list asks the host how many files each session filed, and the line counts what it left", async () => {
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.conversations.clear()
  const shipped = {
    repo: "acme/gots",
    number: 7,
    title: "A change",
    state: "open" as const,
    checks: "success" as const,
    url: "https://example.test/7",
    at: 5,
  }
  await db.conversations.bulkPut([
    session("filed", {
      createdAt: 30,
      updatedAt: 40,
      prs: [shipped],
      worktree: { branch: "hermes/filed", repos: [], instructions: "" },
    }),
    session("bare", {
      createdAt: 29,
      updatedAt: 40,
      worktree: { branch: "hermes/bare", repos: [], instructions: "" },
    }),
  ])
  // The plugin's own routes: a pull request for the first session, three filed files for it and
  // none for the other — so a row's count is the host's answer, not a number the seed wrote.
  const asked: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (/\/plugins\/gots\/prs$/.test(url.pathname))
      return json({ object: "gots.prs", prs: { "filed-hermes": [shipped] }, unread: [] })
    const library = /\/sessions\/([^/]+)\/library$/.exec(url.pathname)
    if (!library) return json({})
    asked.push(library[1])
    if (library[1] !== "filed-hermes")
      return json({ object: "gots.library", worktree: "bare", folders: [] })
    return json({
      object: "gots.library",
      worktree: "filed",
      folders: [
        {
          name: "row-line",
          files: ["a.png", "b.png", "c.png"].map((name) => ({
            name,
            path: `/hermes/projects/p-1/files/filed/row-line/${name}`,
            folder: "row-line",
            size: 1,
            at: 1,
          })),
        },
      ],
    })
  }) as unknown as typeof fetch
  const lines = () =>
    findAll('[data-slot=session-rows] li [data-slot="row-line"]').map(
      (one) => one.textContent ?? "",
    )
  await mount(
    <MemoryRouter>
      <CodePage />
    </MemoryRouter>,
    async () => {
      await until(async () => asked.includes("filed-hermes"), "the filed session's library read")
      await until(
        async () => lines().includes("PR #7 · 3 outputs"),
        "the line counting what it left",
      )
      assert.ok(asked.includes("bare-hermes"), "a session that filed nothing is asked too")
      assert.ok(lines().includes("hermes/bare"), "and its row still names its branch")
    },
  )
})

test("a held finger starts a selection over Code's sessions, and Resolve is the pick's own", async () => {
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.bulkPut([
    session("newer", { createdAt: 30, updatedAt: 40 }),
    session("older", { createdAt: 5, updatedAt: 40 }),
  ])
  globalThis.fetch = async () => json({})
  const rows = () => findAll("[data-slot=session-rows] li")
  const count = () => (find('[data-slot="selection-count"]')?.textContent ?? "").trim()
  const off = (verb: string) =>
    find(`[data-slot="select-${verb}"]`)?.hasAttribute("disabled") ?? true
  await mount(
    <MemoryRouter>
      <CodePage />
    </MemoryRouter>,
    async () => {
      await until(async () => rows().length === 2, "the open rows")
      const newer = rows().find((li) => li.textContent?.includes("Session newer"))
      await pressDown(newer?.querySelector("a"))
      await until(async () => Boolean(find('[data-slot="selection-bar"]')), "the selection bar")
      assert.equal(count(), "1 selected", "the held row is picked")
      assert.ok(
        find('[data-slot="selection-count"]')?.closest('[data-slot="header-row"]'),
        "the count stands in the bar's own row",
      )
      assert.ok(missing('button[aria-label="Code options"]'), "and the screen's menu gave way to it")
      assert.ok(find('[data-slot="list-foot"]'), "and the foot stands where it always did")
      // Every row here is a code session, so the whole pick takes Resolve.
      await until(async () => !off("resolve"), "the bar's verbs")
      await click(find('[data-slot="select-resolve"]'))
      await until(
        async () => Boolean((await db.conversations.get("newer"))?.resolvedAt),
        "the session resolved",
      )
      assert.equal(
        (await db.conversations.get("older"))?.resolvedAt,
        undefined,
        "the rest untouched",
      )
      await until(async () => rows().length === 1, "the resolved session out of the open list")
      assert.ok(find('[data-slot="list-foot"]'), "and the foot back, the mode put away")
    },
  )
})
