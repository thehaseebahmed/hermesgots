/**
 * The start pill beside the bot's, and the pick surface it opens: **Chat** first, then the chosen
 * bot's projects as the Projects list draws them, and a pick that names the project on the pill and
 * turns the screen into a session. Archived projects are absent; a failed or cloning one is drawn with
 * its own line and takes no press; a ready one that can't start a session says why; a bot with none
 * says so and offers New project. The search stands over a list past six rows and nowhere else, and
 * the width decides the sheet or the menu — the two rules every pick keeps. Switching bots keeps the
 * project on the same host and empties it on another.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { NewStartScreen } from "@/components/new-start-screen"
import { db } from "@/lib/db"

import {
  Path,
  botProfile,
  click,
  find,
  findAll,
  findText,
  json,
  laptop,
  missing,
  mount,
  path,
  seedSettings,
  type,
  until,
  wordsOf,
} from "./component-kit.tsx"

const ERROR = "GitHub refused access to mock-user/broken."

const folder = (at: string, git = true) => ({
  path: `/hermes/projects/${at}`,
  label: null,
  is_primary: false,
  git,
  repo: git ? `mock-user/${at}` : null,
  branch: git ? "main" : null,
})

/** A project in the plugin's own wire shape, as `GET /plugins/gots/projects` answers it. */
const wire = (id: string, name: string, patch: Record<string, unknown> = {}) => ({
  id,
  name,
  description: null,
  created_at: 1_780_000_000,
  last_active: 1_790_000_000,
  status: "ready",
  error: null,
  archived: false,
  folders: [folder(id)],
  ...patch,
})

const MAZE = wire("p_maze", "Maze", {
  // The Projects list's own order: a pinned project leads.
  pinned_at: 1_795_000_000,
  // A description is a project's, not the picker's: the picker's row is one line whatever it holds.
  description: "Halls that move",
  folders: [{ ...folder("maze"), is_primary: true }],
})
const HOME = wire("p_home", "Smart Home")
const OLD = wire("p_old", "Old work", { archived: true })
const BROKEN = wire("p_broken", "Broken", {
  status: "failed",
  error: ERROR,
  folders: [{ ...folder("broken"), status: "failed" }],
})
const CLONING = wire("p_clone", "Cloning one", {
  status: "cloning",
  folders: [{ ...folder("clone"), status: "cloning" }],
})
const NO_REPOS = wire("p_empty", "Empty", {
  folders: [{ ...folder("empty", false), status: "done" }],
})

/** Each host's projects, answered where the app asks for them, and nothing else. */
function serve(projectsByHost: Record<string, unknown[]>) {
  const asked: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/projects")) {
      // The fixtures name a host by its test name (`sheet-pick`), not its whole address.
      const host = url.hostname.replace(/\.test$/, "")
      asked.push(host)
      const projects = projectsByHost[host]
      if (!projects) return json({ error: { message: "no route" } }, 404)
      return json({ object: "gots.projects", projects })
    }
    return json({})
  }) as typeof fetch
  return asked
}

async function seed(bots: ReturnType<typeof botProfile>[], active = bots[0]?.id) {
  await seedSettings({ developer: true, activeProfileId: active })
  await db.profiles.clear()
  await db.profiles.bulkPut(bots)
  await db.messages.clear()
  await db.conversations.clear()
  await db.drafts.clear()
}

const screen = () => (
  <MemoryRouter initialEntries={["/new"]}>
    <Path />
    <Routes>
      <Route path="/new" element={<NewStartScreen slot="route" />} />
      <Route path="/projects" element={<p data-projects />} />
    </Routes>
  </MemoryRouter>
)

const pill = () => find('[data-slot="composer-slot"] button[aria-label^="Start with"], [data-slot="composer-slot"] button[aria-label^="Project:"]')
const botPill = () => find('[data-slot="composer-slot"] button[aria-label^="Bot: "]')
const sheet = () => find('[role="dialog"]')
const rows = () => findAll('[role="dialog"] li').map(wordsOf)
const rowButton = (label: string) => findText('[role="dialog"] button', label)
/** The reason a row that takes no press carries at its end: an info mark, named by that reason. */
const whyButton = (reason: string) =>
  findAll('[role="dialog"] button[aria-label^="Why: "]').find(
    (one) => one.getAttribute("aria-label") === `Why: ${reason}`,
  ) ?? null
const search = () => find('[role="dialog"] input[type="search"]')

async function openSheet() {
  await until(async () => Boolean(pill()), "the project pill")
  await click(pill())
  await until(async () => Boolean(sheet()), "the project sheet")
}

async function switchBot(name: string) {
  await click(botPill())
  const offered = () => findAll('[data-popup-form] [role="radio"]')
  await until(
    async () => offered().some((one) => wordsOf(one) === name),
    `${name} in the bot picker`,
  )
  await click(offered().find((one) => wordsOf(one) === name) ?? null)
  await until(
    async () => botPill()?.getAttribute("aria-label") === `Bot: ${name}`,
    `${name} picked`,
  )
}

test("the sheet lists Chat and the bot's projects, and a pick names the pill", async () => {
  const host = "sheet-pick"
  const alpha = botProfile(host, { id: "bot-a", botId: "bot-1", name: "Alpha", createdAt: 1 })
  await seed([alpha])
  const asked = serve({ [host]: [HOME, OLD, BROKEN, CLONING, NO_REPOS, MAZE] })

  await mount(screen(), async () => {
    await until(async () => Boolean(pill()), "the start pill")
    assert.equal(pill()?.getAttribute("aria-label"), "Start with: Chat", "the screen opens on a chat")
    // The pill and the bot pill beside it announce the same thing, since both open one surface.
    assert.equal(pill()?.getAttribute("aria-haspopup"), "dialog", "the pill says it opens a pop-up")
    assert.equal(pill()?.getAttribute("aria-expanded"), "false", "shut, while the sheet is away")
    // The screen opens on the bot's projects list — the row Chat stands over is read as the sheet
    // opens — so it reads the list as it opens.
    assert.deepEqual(asked, [host], "the screen reads the bot's projects as it opens")

    await openSheet()
    await until(async () => rows().length === 6, "the chat row and the bot's projects")
    assert.deepEqual(asked, [host, host], "the screen opens on a read, and the sheet reads again as it opens")
    assert.equal(
      wordsOf(find('[role="dialog"] h2') as Element),
      "Start with",
      "the pop-up names the choice it makes, not the one project a reader is about to pick",
    )
    assert.equal(
      rowButton("Chat")?.getAttribute("aria-checked"),
      "true",
      "the row the screen opens on is a chat",
    )
    assert.equal(
      sheet()?.querySelectorAll('[data-slot="row-when"]').length,
      0,
      "and a project's row gives no time: when a project was last worked on says nothing to a reader",
    )
    assert.ok(rows().some((one) => one.includes("Maze")), "the project is listed")
    // A project that can start a session is one line — its name. Neither its repository nor its
    // description stands under it: a reader is choosing where to work, not reading a project card.
    assert.equal(
      wordsOf(rowButton("Maze")),
      "Maze",
      "a project that can start a session is one line, its name alone",
    )
    assert.equal(
      wordsOf(rowButton("Smart Home")),
      "Smart Home",
      "and a project with no description and one repository is one line too",
    )
    const text = sheet()?.textContent ?? ""
    assert.ok(!text.includes("Old work"), "an archived project is not listed at all")

    // Six rows is a list read rather than looked up in, so no field stands over it: the search is
    // one rule for every pick, and a short list opens on its rows.
    assert.ok(
      missing('[role="dialog"] input[type="search"]'),
      "a short list opens on its rows, with no search over them",
    )

    // A project that cannot start a session takes no press, and its row is one line all the same: the
    // reason stands behind an info mark at the row's end.
    for (const [name, reason] of [
      ["Broken", ERROR],
      ["Cloning one", "Cloning 1 of 1"],
      ["Empty", "No repositories"],
    ]) {
      assert.ok(rowButton(name)?.hasAttribute("disabled"), `${name} cannot be picked`)
      assert.equal(wordsOf(rowButton(name)), name, `${name}'s row is the name, and nothing under it`)
      assert.ok(Boolean(whyButton(reason)), `${name}'s reason stands at its row's end`)
    }
    assert.equal(
      sheet()?.querySelectorAll('button[aria-label^="Why: "]').length,
      3,
      "and only a row that cannot start carries the mark",
    )
    // A press on the mark shows the reason, which is the only place it is said: a fingertip has no hover.
    await click(whyButton("No repositories"))
    await until(
      async () => wordsOf(find('[data-slot="tooltip-content"]')) === "No repositories",
      "the reason in a tooltip",
    )

    await click(rowButton("Maze"))
    await until(async () => pill()?.getAttribute("aria-label") === "Project: Maze", "the pick")
    assert.ok(wordsOf(pill()).includes("Maze"), "the pill reads the project's name")
    assert.ok(!sheet(), "the sheet shuts on the pick")

    // Opened again, the row the pill holds is drawn as the picked one.
    await openSheet()
    await until(async () => rows().length === 6, "the sheet's rows again")
    assert.equal(
      rowButton("Maze")?.getAttribute("aria-checked"),
      "true",
      "the project the pill holds is the row drawn as picked",
    )
    assert.equal(
      rowButton("Chat")?.getAttribute("aria-checked"),
      "false",
      "and Chat is no longer the choice",
    )
  })
})

/**
 * The search is the list's own rule, not this sheet's: past six rows a reader is looking one row up
 * rather than reading them all, so the field stands over the list and narrows it — what the row
 * draws, which is the project's name.
 */
test("a list past six rows carries the search, and it narrows the projects", async () => {
  const host = "sheet-search"
  const alpha = botProfile(host, { id: "bot-a", botId: "bot-1", name: "Alpha", createdAt: 1 })
  await seed([alpha])
  serve({
    [host]: [
      MAZE,
      HOME,
      BROKEN,
      CLONING,
      NO_REPOS,
      wire("p_two", "Second"),
      wire("p_three", "Third"),
    ],
  })

  await mount(screen(), async () => {
    await openSheet()
    await until(async () => rows().length === 8, "the chat row and seven projects")
    assert.ok(search(), "seven projects is a list looked up in, so the field stands over it")
    // It reads what the row shows: a project's description is not on the row, so a word only the
    // description holds is not a match.
    await type(search(), "halls")
    await until(async () => rows().length === 1, "the rows the search left")
    assert.deepEqual(rows(), ["Chat"], "a description is not a thing the picker's search answers")
    await type(search(), "maze")
    await until(async () => rows().length === 2, "the chat row and the search's one project")
    assert.ok(rows()[1].includes("Maze"), "the row the search kept")
    await type(search(), "")
    await until(async () => rows().length === 8, "every row again")
  })
})

/**
 * One pill, one surface: the width decides whether the project list is a phone's sheet or the menu
 * beside the pill (ADR 0237), as it does for the bot's.
 */
test("the project pill is a sheet on a phone and a menu on a laptop", async () => {
  const host = "sheet-form"
  const alpha = botProfile(host, { id: "bot-a", botId: "bot-1", name: "Alpha", createdAt: 1 })
  await seed([alpha])
  serve({ [host]: [MAZE, HOME] })

  await mount(screen(), async () => {
    await openSheet()
    assert.equal(
      find("[data-popup-form]")?.getAttribute("data-popup-form"),
      "sheet",
      "a phone gets the bottom sheet every pop-up is",
    )
  })

  await mount(
    screen(),
    laptop(async () => {
      await until(async () => Boolean(pill()), "the project pill")
      await click(pill())
      await until(async () => Boolean(find("[data-popup-form]")), "the pick surface")
      assert.equal(
        find("[data-popup-form]")?.getAttribute("data-popup-form"),
        "menu",
        "a laptop gets the menu beside the pill, not a drawer across the screen",
      )
      assert.deepEqual(
        findAll('[data-popup-form] [role="radio"]').map((one) => wordsOf(one)),
        ["Chat", "Maze", "Smart Home"],
        "with the Chat row and the bot's projects inside it",
      )
    }),
  )
})

test("switching bots keeps the project on the same host and empties it on another", async () => {
  const shared = "sheet-shared"
  const other = "sheet-other"
  const alpha = botProfile(shared, { id: "bot-a", botId: "bot-1", name: "Alpha", createdAt: 1 })
  const beta = botProfile(shared, { id: "bot-b", botId: "bot-2", name: "Beta", createdAt: 2 })
  const gamma = botProfile(other, { id: "bot-c", botId: "bot-3", name: "Gamma", createdAt: 3 })
  await seed([alpha, beta, gamma])
  serve({ [shared]: [MAZE, HOME], [other]: [] })

  await mount(screen(), async () => {
    await openSheet()
    await until(async () => rows().length === 3, "Chat and Alpha's projects")
    await click(rowButton("Maze"))
    await until(async () => pill()?.getAttribute("aria-label") === "Project: Maze", "the pick")

    // Two bots on one server share its projects, so the pick survives the switch.
    await switchBot("Beta")
    await until(async () => pill()?.getAttribute("aria-label") === "Project: Maze", "kept on Beta")

    // Another host is another project list: the pick empties, and going back does not restore it.
    await switchBot("Gamma")
    await until(async () => pill()?.getAttribute("aria-label") === "Start with: Chat", "emptied on Gamma")
    await switchBot("Alpha")
    assert.equal(pill()?.getAttribute("aria-label"), "Start with: Chat", "the emptied pick is gone")
  })
})

test("a bot with no projects says so and offers New project, which opens the Projects list", async () => {
  const host = "sheet-none"
  const delta = botProfile(host, { id: "bot-d", botId: "bot-4", name: "Delta", createdAt: 1 })
  await seed([delta])
  serve({ [host]: [] })

  await mount(screen(), async () => {
    await openSheet()
    await until(
      async () => (sheet()?.textContent ?? "").includes("No projects on Delta."),
      "the line",
    )
    assert.deepEqual(rows(), ["Chat"], "the chat row and no project to pick")
    await click(findText('[role="dialog"] button', "New project"))
    await until(async () => path() === "/projects", "the Projects list")
  })
})
