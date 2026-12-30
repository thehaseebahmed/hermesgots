/**
 * A bot's profile (ADR 0219): its face, its name and its state over one bar of five tabs, on the
 * address its settings used to be at, with the Hermes settings pages behind its `…`.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { BOTS } from "@/components/bots"
import { db, type Conversation, type Profile } from "@/lib/db"
import type { HermesProject } from "@/lib/hermes"
import { projectsCacheKey } from "@/lib/projects"
import { holdLive, holdOpening } from "@/lib/live"
import { SettingsPage } from "@/routes/settings"
import {
  PHONE_AND_TABLET_IN_BOTH_MODES,
  Path,
  atMode,
  absent,
  botProfile,
  click,
  find,
  findAll,
  json,
  laptop,
  missing,
  mount,
  path,
  seedChats,
  seedSettings,
  text,
  until,
  wordsOf,
} from "./component-kit.tsx"

const settings = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <Routes>
      <Route path="/settings/:section?/:botId?/:tab?/:sub?" element={<SettingsPage />} />
    </Routes>
  </MemoryRouter>
)

/** A device holding one bot named *A bot*, and nothing else of its host. */
async function seed(name: string, patch = {}) {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.put(botProfile(name, { id: "bot-1", seenAt: Date.now(), ...patch }))
}

/** The five tabs as the bar draws them, left to right. */
const tabs = () => findAll("[data-profile-tab]").map((one) => one.getAttribute("data-profile-tab"))
/** The tab the bar says is open. */
const openTab = () =>
  find('[data-profile-tab][aria-current="page"]')?.getAttribute("data-profile-tab") ?? ""
const tabNamed = (segment: string) => find(`[data-profile-tab="${segment}"]`)

test("a bot's address is its profile: its face, its name and its state over its five tabs", async () => {
  await seed("profile-shell")
  await mount(settings("/settings/bots/bot-1"), async () => {
    assert.ok(find("[data-bot-profile]"), "the bot's own address draws its profile")
    assert.deepEqual(tabs(), ["threads", "approvals", "browser", "upcoming", "profile"])
    assert.deepEqual(
      findAll("[data-profile-tab]").map((one) => one.getAttribute("aria-label")),
      ["Threads", "Approvals", "Browser", "Upcoming", "Profile"],
      "each tab says what it is, since the bar holds no words",
    )
    assert.equal(openTab(), "threads", "a bot opens on its threads")
    assert.equal(wordsOf(find("[data-bot-profile-name]")), "A bot", "its name under its face")
    assert.equal(wordsOf(find("[data-bot-profile-state]")), "Online", "and its state under that")
    absent("[data-bot-settings-list]", "no list of settings over it")
  })
})

test("the page names its bot bare, and says a host only where a namesake needs one", async () => {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.bulkPut([
    botProfile("profile-namesake", {
      id: "bot-1",
      name: "Hermes",
      baseUrl: "https://hermes.domain.com/v1",
      seenAt: Date.now(),
    }),
    botProfile("profile-elsewhere", {
      id: "bot-2",
      name: "Hermes",
      baseUrl: "https://hermes.example.com/v1",
      createdAt: 2,
    }),
  ])
  await mount(settings("/settings/bots/bot-1"), async () => {
    assert.equal(
      wordsOf(find("[data-bot-profile-name]")),
      "Hermes",
      "the name its host sealed, with nothing appended to it",
    )
    assert.equal(
      wordsOf(find("[data-bot-profile-host]")),
      "domain",
      "and the host that tells it from its namesake, under the name rather than in it",
    )
    assert.equal(
      wordsOf(find("[data-bot-profile-state]")),
      "domain · Online",
      "the two read as one line, the host first and the state after it",
    )
  })
})

test("a bot nobody shares a name with carries no host under its name", async () => {
  await seed("one-of-a-name")
  await mount(settings("/settings/bots/bot-1"), async () => {
    assert.equal(wordsOf(find("[data-bot-profile-name]")), "A bot")
    absent("[data-bot-profile-host]", "nothing to tell this bot from, so nothing is said")
  })
})

test("each tab is an address of its own, and the bar says which one stands open", async () => {
  await seed("profile-tabs")
  await mount(settings("/settings/bots/bot-1"), async () => {
    await click(tabNamed("upcoming"))
    assert.equal(path(), "/settings/bots/bot-1/upcoming", "the tab the reader pressed")
    assert.equal(openTab(), "upcoming", "and the bar is told so")
    assert.equal(wordsOf(find("[data-profile-empty]")), "This bot has no routines yet.")

    await click(tabNamed("threads"))
    assert.equal(path(), "/settings/bots/bot-1", "the first tab is the profile's own address")
    assert.equal(openTab(), "threads")
  })
})

test("the profile's `…` mutes the bot and leads to the settings pages under Advanced", async () => {
  await seed("profile-advanced")
  await mount(settings("/settings/bots/bot-1"), async () => {
    const menu = find('button[aria-label="Bot settings"]')
    assert.ok(menu, "the bar trails a menu")
    await click(menu)
    await click(
      findAll("[role='menuitem'], a, button").find((one) => wordsOf(one) === "Advanced settings") ??
        null,
    )
    assert.equal(path(), "/settings/bots/bot-1/advanced", "the list's own address")
    assert.ok(find("[data-bot-settings-list]"), "the settings pages, listed")
  })
})

test("the `…` mutes the bot, without leaving the profile", async () => {
  await seed("profile-mute")
  await mount(settings("/settings/bots/bot-1"), async () => {
    await click(find('button[aria-label="Bot settings"]'))
    const mute = () => find("[data-profile-mute]")
    assert.equal(wordsOf(mute()), "Mute notifications", "the row says what it does")
    await click(mute())
    await until(async () => Boolean((await db.profiles.get("bot-1"))?.muted), "the bot, muted")
    assert.equal(path(), "/settings/bots/bot-1", "the profile stays where it was")

    await click(find('button[aria-label="Bot settings"]'))
    await until(async () => Boolean(find("[data-profile-mute]")), "the menu again")
    assert.equal(
      wordsOf(find("[data-profile-mute]")),
      "Unmute notifications",
      "and the row turns to the way back",
    )
  })
})

test("the Threads tab lists what the bot is saying, newest first, and a row opens it", async () => {
  await seedChats(
    [
      { id: "chat-old", title: "An older chat", at: 20, messages: ["hello"] },
      { id: "chat-new", title: "The newest chat", at: 40, messages: ["and me"] },
    ],
    { bots: [botProfile("threads", { id: "bot-1", seenAt: Date.now() })] },
  )
  await mount(settings("/settings/bots/bot-1"), async () => {
    await until(
      async () => findAll("[data-profile-threads] a").length === 2,
      "the bot's two chats",
    )
    const titles = findAll("[data-profile-threads] a").map((one) => wordsOf(one))
    assert.equal(titles.length, 2, "one row a chat")
    assert.match(titles[0], /The newest chat/, "the newest chat leads the list")
    await click(findAll("[data-profile-threads] a")[1] ?? null)
    assert.equal(path(), "/c/chat-old", "a row opens its chat")
  })
})

test("the Threads tab draws no Main: the bot's own conversation is no thread of it", async () => {
  await seedChats(
    [
      { id: "chat-main", title: "Bot Chat", main: true, at: 60, messages: ["said in Main"] },
      { id: "chat-side", title: "A side chat", at: 40, messages: ["and me"] },
    ],
    { bots: [botProfile("threads-main", { id: "bot-1", seenAt: Date.now() })] },
  )
  await mount(settings("/settings/bots/bot-1"), async () => {
    await until(
      async () => findAll("[data-profile-threads] a").length > 0,
      "the tab's rows",
    )
    const titles = findAll("[data-profile-threads] a").map((one) => wordsOf(one))
    assert.equal(titles.length, 1, "one row, and it is the side chat")
    assert.match(titles[0], /A side chat/)
    assert.doesNotMatch(text(), /said in Main/, "the Main is no thread of the tab")
  })
})

test("a bot saying nothing but its Main says the tab is empty, not a Main row", async () => {
  await seedChats([{ id: "chat-main", title: "Bot Chat", main: true, messages: ["hello"] }], {
    bots: [botProfile("threads-main-only", { id: "bot-1", seenAt: Date.now() })],
  })
  await mount(settings("/settings/bots/bot-1"), async () => {
    await until(
      async () => Boolean(find('[data-profile-empty="threads"]')),
      "the tab's own empty state",
    )
    assert.match(text(), /No threads with A bot yet\./)
  })
})

test("the Threads tab heads each day's group, and an archived thread is no row of it", async () => {
  const today = Date.now() - 60_000
  const yesterday = today - 86_400_000
  await seedChats(
    [
      { id: "chat-today", title: "Said today", at: today, messages: ["hello"] },
      { id: "chat-yesterday", title: "Said yesterday", at: yesterday, messages: ["hello"] },
      { id: "chat-archived", title: "Put away", at: today, messages: ["hello"] },
    ],
    { bots: [botProfile("thread-groups", { id: "bot-1", seenAt: Date.now() })] },
  )
  await db.conversations.update("chat-archived", { archived: true })
  await mount(settings("/settings/bots/bot-1"), async () => {
    await until(
      async () => findAll("[data-profile-threads] section").length === 2,
      "the two groups",
    )
    assert.deepEqual(
      findAll("[data-profile-threads] section").map((one) => one.getAttribute("aria-label")),
      ["Today", "Yesterday"],
      "each head says when its rows moved",
    )
    assert.doesNotMatch(text(), /Put away/, "the archived thread is left out")
  })
})

test("a bot whose only thread is archived says the tab is empty, and starts a thread", async () => {
  await seedChats([{ id: "chat-put-away", title: "Put away", messages: ["hello"] }], {
    bots: [botProfile("threads-all-archived", { id: "bot-1", seenAt: Date.now() })],
  })
  await db.conversations.update("chat-put-away", { archived: true })
  await mount(settings("/settings/bots/bot-1"), async () => {
    await until(
      async () => Boolean(find('[data-profile-empty="threads"]')),
      "the tab's own empty state",
    )
    assert.match(text(), /No threads with A bot yet\./)
    assert.ok(
      findAll("button").some((one) => wordsOf(one) === "New thread"),
      "and the one action the screen can make",
    )
  })
})

test("a bot with nothing said yet says what the tab is for, and starts a thread", async () => {
  await seedChats([], { bots: [botProfile("threads-empty", { id: "bot-1" })] })
  await mount(settings("/settings/bots/bot-1"), async () => {
    assert.match(text(), /No threads with A bot yet\./, "the tab's one sentence")
    assert.ok(find("[data-profile-empty=\"threads\"]"), "in its own empty state")
    const start = findAll("button").find((one) => wordsOf(one) === "New thread")
    assert.ok(start, "and the one action the screen can make")
    await click(start)
    const opened = await db.conversations.toCollection().last()
    assert.equal(opened?.profileId, "bot-1", "a thread of this bot's, so it stands picked")
    assert.match(path(), /^\/c\//, "and the screen it opens is that thread")
  })
})

test(
  "on a laptop the bot's address draws the profile, and no settings list beside it",
  laptop(async () => {
    await seed("profile-wide")
    await mount(settings("/settings/bots/bot-1"), async () => {
      assert.ok(find("[data-bot-profile]"), "the profile is what the address draws")
      assert.deepEqual(tabs(), ["threads", "approvals", "browser", "upcoming", "profile"])
      absent("[data-bot-settings-list]", "with no settings list forced beside it")
    })
  }),
)

/** The project a coding session of the seeded bot belongs to, as this device's copy of it. */
const threadProject: HermesProject = {
  id: "p-1",
  name: "Gots",
  description: null,
  createdAt: 1,
  lastActiveAt: 2,
  status: "ready",
  archived: false,
  folders: [
    { path: "/hermes/projects/p-1", label: "hermesgots", git: true, repo: "gots/hermesgots", branch: null },
  ],
}

/** One coding session of the bot, seeded the way Code's list reads one. */
async function seedSession(botId: string, patch: Partial<Conversation> = {}) {
  await db.conversations.put({
    id: "session-1",
    profileId: botId,
    projectId: "p-1",
    title: "Fix the login",
    hermesSessionId: "session-1-hermes",
    createdAt: 10,
    updatedAt: 40,
    changedAt: 40,
    prs: [],
    ...patch,
  })
}

/** A host that refuses its projects, so the copy this device kept is what names them. */
function serveKeptProjects(bot: Profile) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.pathname.endsWith("/plugins/gots/projects"))
      return json({ error: { message: "The host is away." } }, 503)
    return json({})
  }) as unknown as typeof fetch
  return db.hostCache.put({ key: projectsCacheKey(bot), value: [threadProject] })
}

test("the Threads tab lists the bot's coding sessions beside its chats", async () => {
  const bot = botProfile("threads-session", { id: "bot-1", seenAt: Date.now() })
  await seedChats([{ id: "chat-old", title: "An older chat", at: 20, messages: ["hello"] }], {
    bots: [bot],
  })
  await seedSession(bot.id)
  await serveKeptProjects(bot)
  await mount(settings("/settings/bots/bot-1"), async () => {
    await until(
      async () => findAll("[data-profile-threads] a").length === 2,
      "the chat and the session",
    )
    const rows = findAll("[data-profile-threads] a").map((one) => wordsOf(one))
    assert.match(rows[0], /Fix the login/, "the newest work leads, and it is the session")
    assert.match(rows[0], /Gots/, "the session's row says the project it works in")
    assert.match(rows[1], /An older chat/, "then the chat, by its own clock")
  })
})

test("a resolved session is no row of the Threads tab", async () => {
  const bot = botProfile("threads-resolved", { id: "bot-1", seenAt: Date.now() })
  await seedChats([{ id: "chat-old", title: "An older chat", at: 20, messages: ["hello"] }], {
    bots: [bot],
  })
  await seedSession(bot.id, { resolvedAt: 50 })
  await serveKeptProjects(bot)
  await mount(settings("/settings/bots/bot-1"), async () => {
    await until(
      async () => findAll("[data-profile-threads] a").length > 0,
      "the tab's rows",
    )
    assert.doesNotMatch(text(), /Fix the login/, "the resolved session is left out")
    assert.match(text(), /An older chat/, "and the chat stands")
  })
})

test("a bot with only a session does not say the tab is empty", async () => {
  const bot = botProfile("threads-session-only", { id: "bot-1", seenAt: Date.now() })
  await seedChats([], { bots: [bot] })
  await seedSession(bot.id)
  await serveKeptProjects(bot)
  await mount(settings("/settings/bots/bot-1"), async () => {
    await until(
      async () => findAll("[data-profile-threads] a").length === 1,
      "the session's row",
    )
    absent('[data-profile-empty="threads"]', "the tab is not empty")
  })
})

test("a session's row opens the session", async () => {
  const bot = botProfile("threads-session-press", { id: "bot-1", seenAt: Date.now() })
  await seedChats([], { bots: [bot] })
  await seedSession(bot.id)
  await serveKeptProjects(bot)
  await mount(settings("/settings/bots/bot-1"), async () => {
    await until(
      async () => findAll("[data-profile-threads] a").length === 1,
      "the session's row",
    )
    await click(findAll("[data-profile-threads] a")[0] ?? null)
    assert.equal(path(), "/c/session-1", "Code's own screen for that session")
  })
})

test("the profile's rows wear no bot's face: the screen over them is the one bot's", async () => {
  const bot = botProfile("threads-no-face", { id: "bot-1", seenAt: Date.now() })
  await seedChats([{ id: "chat-old", title: "An older chat", at: 20, messages: ["hello"] }], {
    bots: [bot],
  })
  await seedSession(bot.id)
  await serveKeptProjects(bot)
  await mount(settings("/settings/bots/bot-1"), async () => {
    await until(
      async () => findAll("[data-profile-threads] a").length === 2,
      "the chat and the session",
    )
    assert.equal(
      findAll('[data-profile-threads] [data-slot="row-mark"] [role="img"]').length,
      0,
      "no row wears the bot's face on its corner",
    )
  })
})

test("a pinned session holds its pin's place among the tab's pins", async () => {
  const bot = botProfile("threads-pins", { id: "bot-1", seenAt: Date.now() })
  const at = Date.now() - 60_000
  await seedChats(
    [
      { id: "chat-earlier", title: "Pinned first", at, messages: ["hello"] },
      { id: "chat-later", title: "Pinned last", at, messages: ["hello"] },
    ],
    { bots: [bot] },
  )
  await seedSession(bot.id, {
    createdAt: at - 1_000,
    updatedAt: at,
    pinned: true,
    pinnedAt: at + 20,
  })
  await db.conversations.update("chat-earlier", { pinned: true, pinnedAt: at + 10 })
  await db.conversations.update("chat-later", { pinned: true, pinnedAt: at + 30 })
  await serveKeptProjects(bot)
  await mount(settings("/settings/bots/bot-1"), async () => {
    await until(
      async () => findAll("[data-profile-threads] a").length === 3,
      "the two chats and the session",
    )
    const titles = findAll("[data-profile-threads] a").map((one) => wordsOf(one))
    assert.match(titles[0], /Pinned first/, "the earliest pin is on top")
    assert.match(titles[1], /Fix the login/, "the session keeps the place its pin was made in")
    assert.match(titles[2], /Pinned last/, "and the last pin is at the bottom")
  })
})

/** The host a case found, to be put back when its case is done. */
const realFetch = () => globalThis.fetch

/** A host whose `runs/live` answers what the test hands it, as the shared poll reads it. */
function serveLive(answer: () => Record<string, unknown>) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.pathname.endsWith("/plugins/gots/runs/live")) return json(answer())
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
}

test("the Approvals tab lists what this bot waits on, and opens the chat that waits", async () => {
  await seedChats([{ id: "chat-wait", title: "A chat waiting", at: 30 }], {
    bots: [botProfile("approvals", { id: "bot-1", seenAt: Date.now() })],
  })
  serveLive(() => ({
    waiting: { "gots-chat-wait": { kind: "approval", command: "rm -rf build" } },
  }))
  await mount(settings("/settings/bots/bot-1/approvals"), async () => {
    await until(
      async () => Boolean(find("[data-profile-approvals] a")),
      "the waiting row",
    )
    const row = find("[data-profile-approvals] a")!
    assert.match(wordsOf(row), /A chat waiting/, "the chat by its own name")
    assert.match(wordsOf(row), /Approve rm -rf build/, "and the wait in the app's words")
    await click(row)
    assert.equal(path(), "/c/chat-wait", "the chat it waits in")
  })
})

test("a bot with nothing waiting says so", async () => {
  await seedChats([], { bots: [botProfile("approvals-empty", { id: "bot-1" })] })
  serveLive(() => ({ waiting: {} }))
  await mount(settings("/settings/bots/bot-1/approvals"), async () => {
    assert.equal(
      wordsOf(find('[data-profile-empty="approvals"]')),
      "No approvals or questions are waiting.",
    )
  })
})

/** A host whose jobs route answers what the test hands it, and whose run ledger is empty. */
function serveJobs(jobs: unknown[]) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.pathname.endsWith("/api/jobs")) return json({ jobs })
    if (url.pathname.endsWith("/plugins/gots/cron/runs")) return json({ jobs: {} })
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
}

test("the Upcoming tab draws each routine's row, A to Z, under the head of its schedule", async () => {
  await seedChats([], { bots: [botProfile("upcoming", { id: "bot-1" })] })
  const soon = new Date(Date.now() + 5 * 60_000).toISOString()
  serveJobs([
    {
      id: "job-zebra",
      name: "Zebra check",
      schedule: { kind: "interval", minutes: 30 },
      schedule_display: "Every 30m",
      enabled: true,
      next_run_at: soon,
    },
    {
      id: "job-apple",
      name: "Apple check",
      schedule: { kind: "interval", minutes: 60 },
      schedule_display: "Every hour",
      enabled: true,
      next_run_at: soon,
    },
    {
      id: "job-weekly",
      name: "Tidy the notes",
      schedule: { kind: "cron", expr: "0 9 * * 1" },
      schedule_display: "Mondays at 9",
      enabled: true,
      next_run_at: soon,
    },
    {
      id: "job-monthly",
      name: "Pay the bills",
      schedule: { kind: "cron", expr: "0 9 1 * *" },
      schedule_display: "Monthly on the 1st",
      enabled: true,
      next_run_at: soon,
    },
    {
      id: "job-paused",
      name: "A paused routine",
      schedule: { display: "Every hour" },
      enabled: false,
      next_run_at: soon,
    },
  ])
  await mount(settings("/settings/bots/bot-1/upcoming"), async () => {
    await until(
      async () => findAll("[data-profile-upcoming] section").length === 3,
      "the three schedule groups",
    )
    const sections = findAll("[data-profile-upcoming] section")
    assert.deepEqual(
      sections.map((one) => one.getAttribute("aria-label")),
      ["Daily", "Weekly", "Monthly"],
      "each head says how often its routines run",
    )
    assert.match(wordsOf(sections[0]), /Apple check[\s\S]*Zebra check/, "A to Z inside a head")
    assert.doesNotMatch(text(), /A paused routine/, "a paused routine is not coming up")
    const apple = findAll("[data-profile-upcoming] a").find((one) =>
      wordsOf(one).includes("Apple check"),
    )
    assert.match(
      apple?.getAttribute("href") ?? "",
      /^\/routines\/[^/]+\/job-apple$/,
      "a row opening the routine's page on the Routines screen",
    )
    assert.match(wordsOf(sections[0]), /Every 30 minutes/, "the schedule in the row's words")
    assert.match(wordsOf(sections[2]), /Monthly on the 1st/, "and the monthly one in its own")
  })
})

test("the Upcoming tab's rows wear no bot's face or name: the screen over them is the one bot's", async () => {
  await seedChats([], { bots: [botProfile("upcoming-no-face", { id: "bot-1" })] })
  const soon = new Date(Date.now() + 5 * 60_000).toISOString()
  serveJobs([
    {
      id: "job-one",
      name: "Sweep the inbox",
      schedule: { kind: "interval", minutes: 60 },
      schedule_display: "Every hour",
      enabled: true,
      next_run_at: soon,
    },
  ])
  await mount(settings("/settings/bots/bot-1/upcoming"), async () => {
    await until(
      async () => findAll("[data-profile-upcoming] a").length === 1,
      "the routine's row",
    )
    assert.equal(
      findAll('[data-profile-upcoming] [data-slot="row-mark"] [role="img"]').length,
      0,
      "no row wears the bot's face on its corner",
    )
    assert.doesNotMatch(
      wordsOf(findAll("[data-profile-upcoming] a")[0] ?? null),
      /A bot/,
      "and no row says the bot's name again",
    )
  })
})

test("a routine whose schedule has no words draws its title alone, not an empty line", async () => {
  await seedChats([], { bots: [botProfile("upcoming-bare-schedule", { id: "bot-1" })] })
  serveJobs([
    {
      id: "job-bare",
      name: "No schedule words",
      schedule: { display: "" },
      enabled: true,
    },
  ])
  await mount(settings("/settings/bots/bot-1/upcoming"), async () => {
    await until(
      async () => findAll("[data-profile-upcoming] a").length === 1,
      "the routine's row",
    )
    assert.equal(
      wordsOf(findAll("[data-profile-upcoming] a")[0] ?? null),
      "No schedule words",
      "the row says its title and nothing else",
    )
    assert.equal(
      findAll("[data-profile-upcoming] a .truncate").length,
      1,
      "and draws no second line for a schedule it has no words for",
    )
  })
})

test("a bot with no routine scheduled says so", async () => {
  await seedChats([], { bots: [botProfile("upcoming-empty", { id: "bot-1" })] })
  serveJobs([])
  await mount(settings("/settings/bots/bot-1/upcoming"), async () => {
    await until(
      async () => Boolean(find('[data-profile-empty="upcoming"]')),
      "the empty tab",
    )
    assert.equal(wordsOf(find('[data-profile-empty="upcoming"]')), "This bot has no routines yet.")
  })
})

test("the Browser tab lists the sessions the bot's host opened a browser for", async () => {
  await seedChats([], { bots: [botProfile("browser", { id: "bot-1" })] })
  // The tab's own states are `test-browser-tab.tsx`'s; this is the profile holding it, over a host
  // that can browse and lists one session.
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", features: ["browser", "browser_sessions"] })
    if (url.pathname.endsWith("/plugins/gots/browser/sessions"))
      return json({
        object: "gots.browser.sessions",
        sessions: [
          {
            id: "task-1",
            at: "2026-12-08T08:00:00+00:00",
            url: "https://example.com/",
            title: "Example",
          },
        ],
      })
    return json({})
  }) as typeof fetch
  await mount(settings("/settings/bots/bot-1/browser"), async () => {
    await until(async () => Boolean(find("[data-browser-session]")), "the session's row")
    assert.equal(openTab(), "browser", "in the tab the bar says stands open")
    assert.equal(
      find("[data-browser-session]")?.getAttribute("href"),
      "/browser?bot=bot-1",
      "and the row opens this bot's browser page",
    )
  })
})

test("the profile's last tab holds the bot's capabilities above its deletion", async () => {
  await seedChats([], { bots: [botProfile("caps", { id: "bot-1" })] })
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(find('[data-bot-page="mcps"]')), "the capabilities")
    const rows = findAll("[data-profile-profile] [data-bot-page]").map((one) =>
      one.getAttribute("data-bot-page"),
    )
    assert.deepEqual(
      rows,
      ["mcps", "agents", "skills", "web-browser"],
      "MCP, Agents, Skills and the browser, in that order",
    )
    assert.match(wordsOf(find('[data-bot-page="web-browser"]')), /^Browser/, "titled Browser")
    const caption = findAll("[data-profile-profile] > p").find(
      (one) => wordsOf(one) === "Capabilities",
    )
    assert.ok(caption, "under a caption of their own")
    await click(find('[data-bot-page="mcps"]'))
    await until(async () => path() === "/settings/bots/bot-1/mcps", "the page it names")
  })
})

test("the bot's face is where its picture is changed", async () => {
  await seedChats([], { bots: [botProfile("face", { id: "bot-1", botId: "crumb" })] })
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    const face = find("[data-profile-image]")
    assert.ok(face, "the face is a control of its own")
    assert.equal(face!.getAttribute("aria-label"), "Change image")
    await click(face)
    await until(async () => Boolean(find("[data-bot-image]")), "the pictures")
    assert.equal(
      findAll("[data-bot-image]").length,
      BOTS.length,
      "every character, drawn as the picture it is",
    )
    assert.equal(
      find('[data-bot-image="crumb"]')?.getAttribute("aria-pressed"),
      "true",
      "with the one in use marked",
    )
    await click(find('[data-bot-image="pixel"]'))
    await until(async () => {
      const one = await db.profiles.get("bot-1")
      return one?.botId === "pixel"
    }, "the pick, written to the bot")
  })
})

test("the Profile tab carries the bot's brain under its files, and its deletion at the foot", async () => {
  await seedChats([], { bots: [botProfile("rows", { id: "bot-1", hostId: "host-1" })] })
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(find('[data-setting="brain-model"]')), "the brain")
    // The switch that hides the bot is its host's page's (ADR 0250); the profile holds the brain.
    assert.ok(!text().includes("Enabled"), "no switch of the bot's own on its profile")
    assert.match(wordsOf(find('[data-setting="brain-model"]')), /^Model/, "its model")
    assert.match(wordsOf(find('[data-setting="brain-fallback"]')), /Fallback model/)
    assert.match(
      wordsOf(find('[data-setting="brain-fallback"]')),
      /Not set/,
      "and a fallback nothing set yet says so",
    )
    // The rows that left the profile: muting is the menu's, and the plugin and the connection are
    // `Advanced`'s page for the bot itself.
    for (const label of ["Mute notifications", "Bot Profile", "Plugin", "API base URL"])
      assert.ok(!text().includes(label), `the profile no longer holds ${label}`)
    assert.ok(missing("[data-bot-card]"), "and no card of its own rows")

    const remove = findAll("button").find((one) => wordsOf(one) === "Delete bot")
    assert.ok(remove, "Delete bot stands at the profile's foot")
    assert.ok(remove!.closest("[data-bot-profile]"), "inside the profile")

  })
})

test("the profile and its file screen draw at 390 and 768, in light and in dark", async () => {
  for (const { width, dark, said } of PHONE_AND_TABLET_IN_BOTH_MODES) {
    await atMode(width, dark, async () => {
      await seedChats([], { bots: [botProfile("modes", { id: "bot-1", hostId: "host-1" })] })
      await mount(settings("/settings/bots/bot-1/profile"), async () => {
        await until(async () => Boolean(find('[data-setting="brain-model"]')), `${said}: the brain`)
        assert.equal(
          document.documentElement.classList.contains("dark"),
          dark,
          `${said}: the mode this case reads the page under`,
        )
        assert.equal(
          tabs().length,
          5,
          `${said}: the five tabs stand over the tab`,
        )
        assert.ok(find("[data-profile-image]"), `${said}: the face is where the picture changes`)
        assert.ok(find('[data-bot-page="mcps"]'), `${said}: the capabilities are on the tab`)
        assert.ok(
          findAll("button").some((one) => wordsOf(one) === "Delete bot"),
          `${said}: and it ends on its deletion`,
        )
      })
    })
  }
})

test("a plugin older than the app asks for is said on the profile, and only while the bot is on", async () => {
  await seedChats([], {
    bots: [botProfile("stale", { id: "bot-1", hostId: "host-1", pluginVersion: "0.1.0" })],
  })
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(find('[data-setting="brain-model"]')), "the tab")
    assert.match(
      wordsOf(find("[data-bot-profile]")),
      /Update this bot's plugin to/,
      "the update it needs is said under the page's own bar, not on the list of pages",
    )
    assert.doesNotMatch(
      wordsOf(find("[data-profile-profile]")),
      /Update this bot's plugin/,
      "and not inside one tab's body, where a reader on another tab would never see it",
    )
    // The page's own order: the bar, then the alert, then the face and its name — the words stand
    // where a reader meets them first, whatever tab they landed on.
    const banner = findAll('[data-slot="alert"]').find((one) =>
      /Update this bot's plugin/.test(wordsOf(one)),
    )!
    const name = find("[data-bot-profile-name]")!
    assert.ok(
      find("header")!.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING,
      "the alert stands under the page's bar",
    )
    assert.ok(
      banner.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING,
      "and over the bot's face and its name",
    )
  })
})

test("a bot that is off wears no banner for the update it would need", async () => {
  await seedChats([], {
    bots: [
      botProfile("off-and-stale", { id: "bot-1", hostId: "host-1", pluginVersion: "0.1.0", disabled: true }),
    ],
  })
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(find('[data-setting="brain-model"]')), "the tab")
    assert.doesNotMatch(
      wordsOf(find("[data-bot-profile]")),
      /Update this bot's plugin/,
      "a bot nobody is running is not asked to update",
    )
  })
})

/** The page's own warning that its changes arrive on a timer, as a reader meets it. */
const pollingBanner = () =>
  findAll('[data-profile-alerts] [role="alert"]').find((one) => /polling/i.test(wordsOf(one))) ??
  null

test("a bot whose changes arrive on a timer says so on its profile", async () => {
  await seed("polling-banner")
  // A stream on its way: what a bot carries while its stream opens, or while one never lands.
  const settling = holdOpening(botProfile("polling-banner"))
  try {
    await mount(settings("/settings/bots/bot-1/profile"), async () => {
      await until(async () => Boolean(find('[data-setting="brain-model"]')), "the tab")
      // The stream is given its moment first: a page that warned on its first frame would flash the
      // warning on every healthy bot as it opened.
      assert.equal(pollingBanner(), null, "nothing is said while the stream may still open")
      await until(
        async () => Boolean(pollingBanner()),
        "the warning that changes may arrive late",
        8_000,
      )
      assert.equal(
        wordsOf(pollingBanner()),
        "This bot is polling, so its changes may arrive late.",
        "it says what polling costs",
      )
    })
  } finally {
    settling()
  }
})

test("a bot this device hears live is not told it is polling", async () => {
  await seed("polling-live")
  const release = holdLive(botProfile("polling-live"))
  try {
    await mount(settings("/settings/bots/bot-1/profile"), async () => {
      await until(async () => Boolean(find('[data-setting="brain-model"]')), "the tab")
      // Past the settle the warning would have drawn by now, so its absence is the stream's answer.
      await new Promise((resolve) => setTimeout(resolve, 3_500))
      assert.equal(pollingBanner(), null, "a bot heard as it changes is not warned")
    })
  } finally {
    release()
  }
})

test("a bot that is off is not told it is polling", async () => {
  await seed("polling-off", { disabled: true })
  // The stream this device holds for the same host and key is not this bot's: nothing was opened for
  // a bot that is turned off, so no warning stands on its page.
  const sibling = holdLive(botProfile("polling-off"))
  try {
    await mount(settings("/settings/bots/bot-1/profile"), async () => {
      await until(async () => Boolean(find('[data-setting="brain-model"]')), "the tab")
      // A bot nobody runs is idle rather than on a timer, so the page says nothing at all.
      await new Promise((resolve) => setTimeout(resolve, 3_500))
      assert.equal(pollingBanner(), null, "a bot nobody is running is not polling")
    })
  } finally {
    sibling()
  }
})
