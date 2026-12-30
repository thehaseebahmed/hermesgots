/**
 * Project Details' bar, its strip, its menu and its first panel (G5, G7, G8): the header draws the
 * project's description and its archived line and no repository chips, the title block — the title
 * and the line under it — is the press that opens "Edit project", the strip runs Sessions, Library
 * and Pull requests, opening on Sessions, and that panel lists this project's own sessions as Code
 * does. Edit has left the "…" menu; Usage leads it, then AFK, Pin, Archive and Delete, and the Usage
 * row opens the project's usage as a sheet.
 *
 * Mounted at the route over a seeded device and a faked host, because the claim is the page's own
 * wiring. A sheet's content lives in a portal, so a sheet is read off `document`. Geometry — the
 * block's 44px — is the sweep's; a DOM without layout measures nothing.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { createRoot } from "react-dom/client"

import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router"

import { ProjectPage } from "@/routes/project"
import { OLDER_MERGES_NOTE } from "@/components/chat/pr-look"
import { db, type Conversation, type Profile } from "@/lib/db"
import type { HermesProject } from "@/lib/hermes"
import { projectKey } from "@/lib/project-list"
import { markRead } from "@/lib/read-marks"

import {
  absent,
  botProfile,
  carries,
  click,
  find,
  findAll,
  findText,
  labelled,
  laptop,
  missing,
  mount,
  Path,
  path,
  pressDown,
  projectHost,
  seedSettings,
  text,
  until,
  wordsOf,
} from "./component-kit.tsx"

const PROJECT_ID = "p_page"
const REPO = "mock-user/maze"

function project(patch: Partial<HermesProject> = {}): HermesProject {
  return {
    id: PROJECT_ID,
    name: "Maze",
    description: "A maze to solve",
    createdAt: 1,
    status: "ready",
    archived: false,
    folders: [
      { path: `/hermes/projects/${PROJECT_ID}/maze`, label: "maze", git: true, repo: REPO },
    ],
    ...patch,
  }
}

/**
 * The page over its own connection: a bot whose name is the case's, so the plugin's answer and the
 * projects list a case's host gave are never the ones the case before it left remembered. A session
 * is seeded too, since a project's page reads them as it opens.
 */
async function standUp(
  name: string,
  patch: Partial<HermesProject> = {},
  settings: Parameters<typeof seedSettings>[0] = {},
) {
  const bot = botProfile(`project-page-${name}`, { id: `bot-page-${name}`, name: "Page bot" })
  await seedSettings({ developer: true, activeProfileId: bot.id, ...settings })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.conversations.clear()
  await db.conversations.bulkPut([
    {
      id: `s-${name}`,
      profileId: bot.id,
      projectId: PROJECT_ID,
      title: "A session in the project",
      hermesSessionId: `s-${name}-hermes`,
      createdAt: 10,
      updatedAt: 20,
      changedAt: 20,
    },
  ])
  projectHost({ host: `project-page-${name}`, projects: [project(patch)], features: ["afk"] })
  return bot
}

/**
 * The page over its own connection, with a way to the project whose id is `to` beside it: the list
 * beside a project moves from one to another at one address, without the route itself leaving.
 */
const at = (bot: Profile, to?: string) => (
  <MemoryRouter initialEntries={[`/projects/${bot.id}/${PROJECT_ID}`]}>
    <Path />
    {to && <Link to={`/projects/${bot.id}/${to}`}>Open {to}</Link>}
    <Routes>
      <Route path="/projects/:profileId/:projectId" element={<ProjectPage />} />
      <Route path="/projects" element={<p>the projects list</p>} />
      <Route path="/new" element={<LandedStart />} />
      <Route path="/c/:id" element={<LandedChat />} />
    </Routes>
  </MemoryRouter>
)

/**
 * The start screen, as the address and the state a press hands it: the project it opens on, the bot
 * it will start as, the screen the way back lands on, and whether the pills are locked away.
 */
const LandedStart = () => {
  const state = useLocation().state as {
    project?: string
    bot?: string
    from?: string
    locked?: boolean
    projects?: boolean
    home?: boolean
  } | null
  const lane = state?.projects ? "projects" : state?.home ? "home" : "plain"
  return (
    <p data-start={state?.locked ? "locked" : "open"} data-landed={lane}>
      {[state?.project, state?.bot, state?.from].join(" ")}
    </p>
  )
}

/** The page opened from the list, which hands it the project it already read. */
const handedOver = (bot: Profile) => (
  <MemoryRouter
    initialEntries={[
      { pathname: `/projects/${bot.id}/${PROJECT_ID}`, state: { project: project() } },
    ]}
  >
    <Path />
    <Routes>
      <Route path="/projects/:profileId/:projectId" element={<ProjectPage />} />
    </Routes>
  </MemoryRouter>
)

/**
 * The page as Home's tree opened it: the press carried the tree's own lane (`HOME_STATE`), which is
 * what keeps the tree in the lane beside the session a row of its panel opens (ADR 0236).
 */
const openedByHome = (bot: Profile) => (
  <MemoryRouter
    initialEntries={[
      { pathname: `/projects/${bot.id}/${PROJECT_ID}`, state: { home: true } },
    ]}
  >
    <Path />
    <Routes>
      <Route path="/projects/:profileId/:projectId" element={<ProjectPage />} />
      <Route path="/" element={<p>the tree</p>} />
      <Route path="/c/:id" element={<LandedChat />} />
    </Routes>
  </MemoryRouter>
)

/**
 * The chat a row opens, as the address says it: the session it names, and which lane the press kept —
 * Code's tag, Home's, or none at all.
 */
const LandedChat = () => {
  const { pathname, state } = useLocation()
  const lane = state as { code?: boolean; home?: boolean; projects?: boolean } | null
  const landed = lane?.home
    ? "home"
    : lane?.projects
      ? "projects"
      : lane?.code
        ? "code"
        : "plain"
  return <p data-landed={landed}>{pathname}</p>
}

/** A session on a project, seeded with its own clock: a started one is what the list draws. */
const sessionRow = ({
  id,
  profileId,
  projectId,
  title,
  hermesSessionId,
  createdAt,
  updatedAt,
}: Pick<
  Conversation,
  "id" | "profileId" | "projectId" | "title" | "hermesSessionId" | "createdAt" | "updatedAt"
>): Conversation => ({
  id,
  profileId,
  projectId,
  title,
  hermesSessionId,
  createdAt,
  updatedAt,
  changedAt: updatedAt,
})

const sheet = () => find('[role="dialog"]')
const sheetTitle = () => wordsOf(find('[role="dialog"] h2'))
const titlePress = () => find("[data-chat-settings-open]")
const menuRows = () => findAll('[role="menuitem"]').map(wordsOf)
const optionsButton = () => labelled("button", "Project options")
const strip = () => findAll('[data-slot="tabs-trigger"]')
const stripWords = () => strip().map(wordsOf)
const activeTab = () => strip().find((one) => one.getAttribute("aria-selected") === "true") ?? null
/** The panel on screen, and the block its content starts in. */
const panel = () => find('[data-slot="tabs-content"]')
const panelBody = () => panel()?.firstElementChild ?? null
/** The rows a section draws, by the name it is a section of. */
const sectionRows = (label: string) =>
  findAll(`section[aria-label="${label}"] [data-slot="session-rows"] li`)
/** One of the Pull requests tab's two groups, by the label it is a section of. */
const group = (label: string) => find(`section[aria-label="${label}"]`)
/** The totals a project's usage sheet draws: each stat's label and its number, as the row's pair. */
const totals = () =>
  [...(find('[role="dialog"] dl')?.children ?? [])].map((row) => [...row.children].map(wordsOf))

test("the header draws the description and the archived line, and no repository chip", async () => {
  const bot = await standUp("chips", { archived: true })

  await mount(at(bot), async () => {
    await until(() => text().includes("A maze to solve"), "the project's description")

    assert.ok(text().includes("Archived"), "the archived line still stands")
    const line = wordsOf(find('[data-slot="header-line"]'))
    assert.ok(line.includes("Page bot"), "the line names the bot")
    assert.ok(line.includes(REPO), "and the repository")

    // A chip is the list item `RepoChips` draws, its words the repository's name. A span reading the
    // same name is the line above, which is why the claim is about the chip and not the words.
    const chips = findAll("li").filter((one) => wordsOf(one) === REPO)
    assert.equal(chips.length, 0, "no repository chip is drawn")
  })
})

test("pressing the title opens Edit project", async () => {
  const bot = await standUp("title")

  await mount(at(bot), async () => {
    await until(() => Boolean(titlePress()), "the header's title as a press")
    await click(titlePress())
    await until(() => Boolean(sheet()), "the Edit project sheet, from the title")
    assert.equal(sheetTitle(), "Edit project", "the sheet names what it edits")
  })
})

test("pressing the line under the title opens it too", async () => {
  const bot = await standUp("line")

  await mount(at(bot), async () => {
    await until(() => Boolean(find('[data-slot="header-line"]')), "the line under the title")
    await click(find('[data-slot="header-line"]'))
    await until(() => Boolean(sheet()), "the Edit project sheet, from the line")
    assert.equal(sheetTitle(), "Edit project", "one block, one press, either line")
  })
})

test("the back control leaves for the projects list and opens nothing", async () => {
  const bot = await standUp("back")

  await mount(at(bot), async () => {
    await until(() => Boolean(labelled("button", "Back to Projects")), "the back control")
    const back = labelled("button", "Back to Projects")
    assert.ok(
      !find('[data-slot="header-middle"]')?.contains(back),
      "the back control is no part of the title's press",
    )

    await click(back)
    await until(() => path() === "/projects", "the projects list")
    absent('[role="dialog"]', "the press opened no sheet")
  })
})

/** The project opened by its own address, with the tree it lands on while Projects is hidden. */
const atWithHome = (bot: Profile) => (
  <MemoryRouter initialEntries={[`/projects/${bot.id}/${PROJECT_ID}`]}>
    <Path />
    <Routes>
      <Route path="/projects/:profileId/:projectId" element={<ProjectPage />} />
      <Route path="/" element={<p>the tree</p>} />
    </Routes>
  </MemoryRouter>
)

test("the back control lands Home while the three list screens are hidden", async () => {
  // Developer's **Hide Chat, Projects and Code**: a project's way back names the tree it lands on,
  // never the list this device does not draw.
  const bot = await standUp("hidden-back")
  await seedSettings({ developer: true, activeProfileId: bot.id, hideListScreens: true })

  await mount(atWithHome(bot), async () => {
    await until(() => Boolean(labelled("button", "Back to Home")), "the back control")
    assert.equal(
      missing('button[aria-label="Back to Projects"]'),
      true,
      "the hidden list is not named",
    )
    await click(labelled("button", "Back to Home"))
    await until(() => path() === "/", "the tree")
  })
})

test("the strip runs Sessions, Library and Pull requests, and a project opens on Sessions", async () => {
  const bot = await standUp("strip")
  // A project with no sessions yet, so the panel the strip opens on says what it has.
  await db.conversations.clear()

  await mount(at(bot), async () => {
    await until(() => strip().length > 0, "the tab strip")

    assert.deepEqual(
      stripWords(),
      ["Sessions", "Library", "Pull requests"],
      "three tabs, in that order",
    )
    assert.equal(wordsOf(activeTab()), "Sessions", "a fresh project opens on its sessions")
    assert.ok(!stripWords().includes("Usage"), "Usage has left the strip for the menu")
    assert.ok(
      text().includes("No sessions yet."),
      "and the panel drawn is the sessions one, saying what it has",
    )
  })
})

test("the strip keeps no gutter of its own, and every panel carries its own", async () => {
  const bot = await standUp("gutters")

  await mount(at(bot), async () => {
    await until(() => Boolean(find('[data-slot="tabs"]')), "the tab strip")

    const column = find('[data-slot="tabs"]')
    assert.ok(
      !/(^|\s)(p|px|pl|pr)-/.test(column?.getAttribute("class") ?? ""),
      "the strip carries no gutter of its own, so its hairline spans the reading column",
    )

    assert.ok(
      carries(find('[data-slot="tabs-content"]'), "px-4"),
      "the Sessions panel carries the gutter its rows stand inside",
    )
    assert.ok(
      carries(panelBody(), "py-6"),
      "and starts its rows with the breathing room the Pull requests panel has",
    )

    await click(strip()[1])
    await until(() => text().includes("No files yet."), "the Library panel")
    const library = find('[data-slot="tabs-content"]')
    assert.ok(
      [...(library?.querySelectorAll("*") ?? [])].some((one) => carries(one, "px-3")),
      "the Library panel keeps the gutter its own tree draws",
    )

    await click(strip()[2])
    await until(() => text().includes("No pull requests yet."), "the Pull requests panel")
    assert.ok(
      carries(find('[data-slot="tabs-content"]'), "px-4"),
      "the Pull requests panel carries the gutter its rows stand inside",
    )
    assert.ok(
      carries(panelBody(), "py-6"),
      "and starts its rows on the same line as the Sessions panel's",
    )
  })
})

test("a project opens reading a closed session's live pull request, and it leaves Open", async () => {
  const bot = await standUp("held")
  // A session that shipped and closed, its merge landing after the close: the copy this device holds
  // still says open, and the list never reads a closed row again.
  await db.conversations.update("s-held", {
    resolvedAt: 2,
    worktree: {
      branch: "hermes/held",
      repos: [{ name: REPO, branch: "hermes/held" }],
      instructions: "",
    },
    prs: [
      {
        repo: REPO,
        number: 7,
        title: "Held open",
        state: "open",
        checks: "success",
        url: `https://github.com/${REPO}/pull/7`,
        at: 1,
      },
    ],
  })
  const asked = projectHost({
    host: "project-page-held",
    projects: [project()],
    features: ["afk", "prs"],
    prs: {
      "s-held-hermes": [
        {
          repo: REPO,
          number: 7,
          title: "Held open",
          state: "merged",
          checks: null,
          url: `https://github.com/${REPO}/pull/7`,
        },
      ],
    },
  })
  const heldReads = () =>
    asked.filter((call) => call.path.endsWith("/plugins/gots/sessions/s-held-hermes/prs")).length

  await mount(at(bot), async () => {
    await until(() => strip().length > 0, "the tab strip")
    // The project's own open is the read: the Pull requests tab is never pressed to start one, so
    // the tab is already right the moment the reader reaches it.
    await until(
      () => heldReads() === 1,
      "the closed session's own route, asked as the project opened",
    )
    assert.equal(wordsOf(activeTab()), "Sessions", "asked before the tab was ever opened")
    await click(strip()[2])
    await until(() => wordsOf(activeTab()) === "Pull requests", "the Pull requests tab")
    await until(
      () => Boolean(group("Done")?.textContent?.includes("Held open")),
      "the merged row under Done",
    )
    assert.equal(
      heldReads(),
      1,
      "one read, made on the project's open, and none the tab's own",
    )
    assert.ok(
      !(group("Open")?.textContent ?? "").includes("Held open"),
      "and the row is no longer drawn under Open",
    )
    assert.equal(
      (await db.conversations.get("s-held"))?.prs?.[0].state,
      "merged",
      "the device's copy took the host's answer",
    )
  })
})

/** A pull request a closed session still holds: merged, `daysAgo` days before now. */
const mergedPr = (number: number, title: string, daysAgo: number) => ({
  repo: REPO,
  number,
  title,
  state: "merged" as const,
  checks: null,
  url: `https://github.com/${REPO}/pull/${number}`,
  at: 1,
  mergedAt: Date.now() - daysAgo * 24 * 60 * 60_000,
})

/** A session that shipped and closed, holding the pull requests it is given. */
const closedWith = (
  bot: Profile,
  id: string,
  prs: ReturnType<typeof mergedPr>[],
): Conversation => ({
  ...sessionRow({
    id,
    profileId: bot.id,
    projectId: PROJECT_ID,
    title: id,
    hermesSessionId: `${id}-hermes`,
    createdAt: 10,
    updatedAt: 20,
  }),
  resolvedAt: 21,
  prs,
})

test("the Pull requests tab draws the week's merges, and says where the rest are", async () => {
  const bot = await standUp("week")
  // Nothing reads a closed row, so the copy the device holds is the one the tab draws.
  await db.conversations.bulkPut([
    closedWith(bot, "s-week-new", [mergedPr(11, "This week's merge", 2)]),
    closedWith(bot, "s-week-old", [mergedPr(10, "Last month's merge", 30)]),
  ])

  await mount(at(bot), async () => {
    await until(() => strip().length > 0, "the tab strip")
    await click(strip()[2])
    await until(() => Boolean(group("Done")), "the Done group")

    assert.ok(
      (group("Done")?.textContent ?? "").includes("This week's merge"),
      "the week's merge is drawn",
    )
    assert.ok(
      !text().includes("Last month's merge"),
      "and the one merged a month ago is not",
    )
    assert.ok(
      panelBody()?.lastElementChild?.textContent?.includes(OLDER_MERGES_NOTE),
      "the line under the list says where it went",
    )
    const note = [...(panelBody()?.querySelectorAll("p") ?? [])].at(-1)
    assert.ok(carries(note, "text-center"), "and it is centred under the list")
    assert.ok(
      carries(note, "text-muted-foreground/80"),
      "in the quiet tone a footnote wears, under the rows' own",
    )
  })
})

test("a tab whose merges are all older than a week says where they went, not that it has none", async () => {
  const bot = await standUp("all-old")
  await db.conversations.bulkPut([
    closedWith(bot, "s-all-old", [mergedPr(10, "Last month's merge", 30)]),
  ])

  await mount(at(bot), async () => {
    await until(() => strip().length > 0, "the tab strip")
    await click(strip()[2])
    await until(() => text().includes(OLDER_MERGES_NOTE), "the line saying where merges go")

    assert.ok(
      !text().includes("No pull requests yet."),
      "the tab does not claim the project has none",
    )
    absent('section[aria-label="Done"]', "and no empty group is drawn")
  })
})

test("a project opens on Sessions and lists its own sessions as Code does", async () => {
  const bot = await standUp("rows")
  await db.conversations.clear()
  await db.conversations.bulkPut([
    sessionRow({
      id: "s-rows-wait",
      profileId: bot.id,
      projectId: PROJECT_ID,
      title: "The one that waits",
      hermesSessionId: "h-rows-wait",
      createdAt: 10,
      updatedAt: 20,
    }),
    sessionRow({
      id: "s-rows-read",
      profileId: bot.id,
      projectId: PROJECT_ID,
      title: "The one read here",
      hermesSessionId: "h-rows-read",
      createdAt: 30,
      updatedAt: 40,
    }),
    sessionRow({
      id: "s-rows-other",
      profileId: bot.id,
      projectId: "p_other",
      title: "Another project's",
      hermesSessionId: "h-rows-other",
      createdAt: 10,
      updatedAt: 20,
    }),
  ])
  markRead("s-rows-read", 25)
  // The first waits on a plan, as the host's own `runs/live` says.
  projectHost({
    host: "project-page-rows",
    projects: [project()],
    features: ["afk"],
    waiting: { "h-rows-wait": { kind: "plan" } },
  })

  const rows = () => findAll('[data-slot="session-rows"] li')
  const rowSaying = (words: string) => rows().find((one) => wordsOf(one).includes(words)) ?? null

  await mount(at(bot), async () => {
    await until(() => rows().length === 2, "this project's two sessions")
    const listed = rows().map(wordsOf)
    assert.ok(
      listed.some((one) => one.includes("The one that waits")),
      "the waiting session is listed",
    )
    assert.ok(
      listed.some((one) => one.includes("The one read here")),
      "and so is the idle one",
    )
    assert.ok(
      !listed.some((one) => one.includes("Another project's")),
      "another project's session is not",
    )

    assert.equal(
      rowSaying("The one that waits")?.querySelector("a")?.getAttribute("href"),
      "/c/s-rows-wait",
      "the waiting row opens its own chat",
    )
    assert.equal(
      rowSaying("The one read here")?.querySelector("a")?.getAttribute("href"),
      "/c/s-rows-read",
      "and the idle row its own",
    )

    await until(
      () =>
        Boolean(rowSaying("The one that waits")?.textContent?.includes("Plan ready for review")),
      "the wait's word on its row",
    )
    assert.ok(
      !rowSaying("The one read here")?.textContent?.includes("Plan ready for review"),
      "a row that waits on nothing says no reason",
    )

    assert.ok(
      Boolean(rowSaying("The one read here")?.querySelector("[data-unread]")),
      "activity since the mark dots the row",
    )
    assert.ok(
      !rowSaying("The one that waits")?.querySelector("[data-unread]"),
      "a row no read point reaches wears no dot",
    )
  })

  for (const id of ["s-rows-wait", "s-rows-read"]) {
    await mount(at(bot), async () => {
      const link = () => find(`[data-slot="session-rows"] a[href="/c/${id}"]`)
      await until(() => Boolean(link()), `the row that opens ${id}`)
      await click(link())
      await until(() => path() === `/c/${id}`, `the chat of ${id}`)
      assert.equal(
        find("[data-landed]")?.getAttribute("data-landed"),
        "code",
        "the chat opened with Code's state",
      )
    })
  }
})

test("a project Home opened hands its sessions back to the tree's lane", async () => {
  // The project stands in the lane beside Home's tree (ADR 0236), so a row of its panel is the tree's
  // item rather than Code's: the press carries the tree's tag, and the session opens beside the tree
  // with the row the reader pressed marked in it — never the Code list whose record holds the session.
  const bot = await standUp("from-home")

  await mount(openedByHome(bot), async () => {
    const link = () => find(`[data-slot="session-rows"] a[href="/c/s-from-home"]`)
    await until(() => Boolean(link()), "the row that opens the session")
    await click(link())
    await until(() => path() === "/c/s-from-home", "the session's chat")
    assert.equal(
      find("[data-landed]")?.getAttribute("data-landed"),
      "home",
      "the chat opened with Home's state, not Code's",
    )
  })
})

test(
  "a project the Projects list opened hands its sessions that list's lane",
  // At the split width the project stands in the pane beside the Projects list, so a session its panel
  // opens replaces it there and the list stays — never Code's (ADR 0236).
  laptop(async () => {
    const bot = await standUp("from-projects")

    await mount(at(bot), async () => {
      const link = () => find(`[data-slot="session-rows"] a[href="/c/s-from-projects"]`)
      await until(() => Boolean(link()), "the row that opens the session")
      await click(link())
      await until(() => path() === "/c/s-from-projects", "the session's chat")
      assert.equal(
        find("[data-landed]")?.getAttribute("data-landed"),
        "projects",
        "the chat opened with the Projects list's state, not Code's",
      )
    })
  }),
)

test("a project opened after another opens on Sessions, with the last one's sheet shut", async () => {
  const bot = await standUp("identity")
  const beta = "p_identity_beta"
  // Beta's own session, and Beta beside the project the page first stands on.
  await db.conversations.put(
    sessionRow({
      id: "s-identity-beta",
      profileId: bot.id,
      projectId: beta,
      title: "Beta's own session",
      hermesSessionId: "h-identity-beta",
      createdAt: 10,
      updatedAt: 20,
    }),
  )
  projectHost({
    host: "project-page-identity",
    projects: [project(), project({ id: beta, name: "Beta" })],
    features: ["afk"],
  })

  await mount(at(bot, beta), async () => {
    await until(() => strip().length > 0, "the tab strip")
    await click(strip()[2])
    await until(
      () => wordsOf(activeTab()) === "Pull requests",
      "Pull requests open on the first project",
    )

    // A sheet open over the first project, so the next one has one to inherit.
    await click(optionsButton())
    await until(() => menuRows().includes("Usage"), "the menu")
    await click(findText('[role="menuitem"]', "Usage"))
    await until(() => Boolean(sheet()), "the Usage sheet on the first project")

    await click(findText("a", `Open ${beta}`))
    await until(() => path() === `/projects/${bot.id}/${beta}`, "the next project's address")
    assert.equal(wordsOf(activeTab()), "Sessions", "the next project opens on its sessions")
    await until(() => missing('[role="dialog"]'), "the last project's sheet shut with it", 3_000)
    await until(() => text().includes("Beta's own session"), "and the next project's own row")
  })
})

test("a project whose bot has left the device draws no other bot's sessions", async () => {
  const bot = await standUp("orphan")
  // Another bot, with a session in the same project's id: the page has no server of its own to read,
  // and every server's sessions would answer for it.
  const other = botProfile("project-page-orphan-other", {
    id: "bot-orphan-other",
    name: "Other bot",
  })
  await db.profiles.put(other)
  await db.conversations.put(
    sessionRow({
      id: "s-orphan-other",
      profileId: other.id,
      projectId: PROJECT_ID,
      title: "Another bot's session",
      hermesSessionId: "h-orphan-other",
      createdAt: 10,
      updatedAt: 20,
    }),
  )
  await db.profiles.delete(bot.id)

  await mount(at(bot), async () => {
    await until(() => strip().length > 0, "the tab strip")
    const panel = () => find('[data-slot="tabs-content"]')?.textContent ?? ""
    await until(
      () => panel().includes("No sessions yet.") || panel().includes("Another bot's session"),
      "the panel's read",
    )
    assert.ok(!panel().includes("Another bot's session"), "another bot's session is not drawn here")
    assert.ok(panel().includes("No sessions yet."), "the panel says the project has none")
  })
})

test("the panel never says it has no sessions while its own are being read", async () => {
  const bot = await standUp("flash")
  // The list hands the project over, so the strip is drawn before the sessions read answers — the
  // paint the reader would see an empty line in. Every committed state is read as it lands.
  const said: string[] = []
  const watch = new MutationObserver(() => {
    const words = document.body.textContent ?? ""
    if (words.includes("No sessions yet.")) said.push(words.slice(-120))
  })
  watch.observe(document.body, { childList: true, subtree: true, characterData: true })
  try {
    await mount(handedOver(bot), async () => {
      await until(
        () => findAll('[data-slot="session-rows"] li').length === 1,
        "the project's session",
      )
    })
  } finally {
    watch.disconnect()
  }
  assert.deepEqual(
    said,
    [],
    `the panel said it had no sessions ${said.length} time(s) before its read`,
  )
})

test("the panel leads with what the reader pinned, as Code does", async () => {
  const bot = await standUp("pinned")
  // The pinned one moved last at 20; the unpinned one at 40, so last activity alone would lead it.
  await db.conversations.update(`s-pinned`, { pinned: true })
  await db.conversations.put(
    sessionRow({
      id: "s-pinned-newer",
      profileId: bot.id,
      projectId: PROJECT_ID,
      title: "The newer session",
      hermesSessionId: "h-pinned-newer",
      createdAt: 30,
      updatedAt: 40,
    }),
  )

  await mount(at(bot), async () => {
    await until(() => findAll('[data-slot="session-rows"] li').length === 2, "both sessions")
    const first = wordsOf(findAll('[data-slot="session-rows"] li')[0])
    assert.ok(first.includes("A session in the project"), "the pinned session leads")
  })
})

test("the Sessions tab draws its rows in sections, Closed last and folded", async () => {
  const bot = await standUp("sections")
  await db.conversations.clear()
  await db.conversations.bulkPut([
    {
      ...sessionRow({
        id: "s-sec-pinned",
        profileId: bot.id,
        projectId: PROJECT_ID,
        title: "The pinned one",
        hermesSessionId: "h-sec-pinned",
        createdAt: 10,
        updatedAt: 20,
      }),
      pinned: true,
    },
    sessionRow({
      id: "s-sec-wait",
      profileId: bot.id,
      projectId: PROJECT_ID,
      title: "The one that waits",
      hermesSessionId: "h-sec-wait",
      createdAt: 11,
      updatedAt: 20,
    }),
    sessionRow({
      id: "s-sec-idle",
      profileId: bot.id,
      projectId: PROJECT_ID,
      title: "The one at rest",
      hermesSessionId: "h-sec-idle",
      createdAt: 12,
      updatedAt: 20,
    }),
    sessionRow({
      id: "s-sec-done",
      profileId: bot.id,
      projectId: PROJECT_ID,
      title: "The finished one",
      hermesSessionId: "h-sec-done",
      createdAt: 13,
      updatedAt: 20,
    }),
  ])
  await db.conversations.update("s-sec-done", { resolvedAt: 30 })
  // Archived, and claiming to be idle: the tab is the only place this row is drawn, and Closed is
  // where it belongs whatever its state says.
  await db.conversations.put({
    ...sessionRow({
      id: "s-sec-shelved",
      profileId: bot.id,
      projectId: PROJECT_ID,
      title: "The shelved one",
      hermesSessionId: "h-sec-shelved",
      createdAt: 14,
      updatedAt: 20,
    }),
    archived: true,
  })
  projectHost({
    host: "project-page-sections",
    projects: [project()],
    features: ["afk"],
    waiting: { "h-sec-wait": { kind: "plan" } },
  })

  await mount(at(bot), async () => {
    const headings = () =>
      findAll("[data-slot=session-sections] section").map((one) => one.getAttribute("aria-label"))
    await until(async () => headings().length >= 3, "the sections")
    assert.deepEqual(
      headings(),
      ["Pinned", "Waiting for input", "Idle", "Closed"],
      "Pinned, then what needs the reader, then what rests, then what is put away — Running empty is left out",
    )
    assert.ok(text().includes("The pinned one"), "the pinned session is drawn")
    assert.ok(text().includes("The one that waits"), "the waiting one is drawn")
    assert.ok(text().includes("The one at rest"), "the idle one is drawn")
    assert.equal(text().includes("The finished one"), false, "a closed session starts folded away")
    assert.equal(text().includes("The shelved one"), false, "and an archived one with it")

    await click(find('section[aria-label="Closed"] [data-slot=collapsible-trigger]'))
    await until(() => text().includes("The finished one"), "the folded session once asked for")
    await until(
      () => text().includes("The shelved one"),
      "and the archived one under the same heading",
    )
  })
})

test("the Closed section draws 50 sessions at a time", async () => {
  const bot = await standUp("closed-page")
  await db.conversations.clear()
  // Two pages and one: the first 50 are drawn, then the control draws the next 50, and the last
  // one comes alone. Each is a started session — its activity later than its start — or the list
  // draws none of them.
  await db.conversations.bulkPut(
    Array.from({ length: 101 }, (_, i) => ({
      ...sessionRow({
        id: `s-closed-${i}`,
        profileId: bot.id,
        projectId: PROJECT_ID,
        title: `Closed session ${i}`,
        hermesSessionId: `h-closed-${i}`,
        createdAt: 10,
        updatedAt: 20 + i,
      }),
      resolvedAt: 100,
    })),
  )

  await mount(at(bot), async () => {
    await until(() => Boolean(find('section[aria-label="Closed"]')), "the Closed section")
    await click(find('section[aria-label="Closed"] [data-slot=collapsible-trigger]'))
    await until(() => sectionRows("Closed").length === 50, "the first page of closed sessions")

    assert.equal(sectionRows("Closed").length, 50, "a page is 50 rows")
    assert.ok(
      wordsOf(find('section[aria-label="Closed"] h2')).includes("101"),
      "the heading counts the section, not the rows drawn",
    )
    assert.ok(
      wordsOf(find('[data-slot="show-more"]')).includes("Show more"),
      "and the control names no count, only that there is more",
    )

    await click(find('[data-slot="show-more"]'))
    await until(() => sectionRows("Closed").length === 100, "the second page of closed sessions")
    assert.ok(
      Boolean(find('[data-slot="show-more"]')),
      "a page at a time, until one is left",
    )

    await click(find('[data-slot="show-more"]'))
    await until(() => sectionRows("Closed").length === 101, "the last closed session")
    assert.ok(
      missing('[data-slot="show-more"]'),
      "the control goes once every closed session is drawn",
    )
  })
})

test("a project whose bot is missing says it has no sessions rather than drawing nothing", async () => {
  const bot = await standUp("gone")
  // The bot's row is gone — its account was signed out, say — while the sessions it held here are
  // not.
  await db.profiles.clear()

  await mount(at(bot), async () => {
    await until(() => strip().length > 0, "the tab strip")
    await until(() => text().includes("No sessions yet."), "the panel saying what it has")
    assert.ok(
      text().includes("No sessions yet."),
      "the sessions panel says it has none, as the list drawn from the rows says",
    )
  })
})

test("the menu holds Usage, Edit, AFK, Pin, Archive and Delete", async () => {
  const bot = await standUp("menu")

  await mount(at(bot), async () => {
    await until(() => Boolean(optionsButton()), "the project's options")
    await click(optionsButton())
    await until(() => menuRows().length > 0, "the menu open")

    const rows = menuRows()
    assert.deepEqual(
      rows,
      ["Usage", "Edit", "AFK", "Select", "Pin", "Archive", "Delete"],
      "what the menu holds, in its order",
    )
  })
})

test("with AFK off the menu leaves AFK out, so a project offers no way to be left to work", async () => {
  // Developer Settings' AFK switch, off: the host still advertises `afk`, and the menu draws no row
  // for it and opens no pop-up (ADR 0254).
  const bot = await standUp("afk-off", {}, { afk: false })

  await mount(at(bot), async () => {
    await until(() => Boolean(optionsButton()), "the project's options")
    await click(optionsButton())
    await until(() => menuRows().length > 0, "the menu open")
    assert.deepEqual(
      menuRows(),
      ["Usage", "Edit", "Select", "Pin", "Archive", "Delete"],
      "every row but AFK's",
    )
  })
})

test("the menu's Usage opens a sheet of the project's totals, and closes back", async () => {
  const bot = await standUp("usage")
  // The host's own answer to `GET projects/{id}/usage`, so the sheet draws a project's numbers
  // rather than the zeroes an unanswered read falls back to.
  const asked = projectHost({
    host: "project-page-usage",
    projects: [project()],
    features: ["afk"],
    usage: {
      sessions: 3,
      input_tokens: 3000,
      output_tokens: 1200,
      cache_read_tokens: 4800,
      cache_write_tokens: 1000,
      cost_usd: 0.42,
      threads: [],
    },
  })
  const usageReads = () => asked.filter((call) => call.path.endsWith("/usage")).length

  await mount(at(bot), async () => {
    await until(() => Boolean(optionsButton()), "the project's options")
    absent('[role="dialog"]', "Usage is not drawn until it is asked for")

    await click(optionsButton())
    await until(() => menuRows().includes("Usage"), "Usage in the menu")
    await click(findText('[role="menuitem"]', "Usage"))
    await until(() => Boolean(sheet()), "the Usage sheet")

    assert.equal(sheetTitle(), "Usage", "the sheet names the read")
    assert.ok(wordsOf(sheet()).includes("Breakdown"), "and draws the split by kind of token")
    assert.deepEqual(
      totals().slice(0, 2),
      [
        ["Sessions", "3"],
        ["Tokens", "10k"],
      ],
      "the totals are the host's answer, drawn in the view's own stats",
    )

    await click(labelled("button", "Close"))
    await until(() => missing('[role="dialog"]'), "the sheet closed back to the page")

    // Mounted only while open: a second open reads the host again rather than the last answer.
    await click(optionsButton())
    await until(() => menuRows().includes("Usage"), "the menu again")
    await click(findText('[role="menuitem"]', "Usage"))
    await until(() => Boolean(sheet()), "the Usage sheet again")
    assert.equal(usageReads(), 2, "each open asks the host afresh")
  })
})

test("a held finger starts a selection in the Sessions panel, and the bar stands at the foot", async () => {
  const bot = await standUp("pick")
  const rows = () => findAll("[data-slot=session-rows] li")
  const count = () => wordsOf(find('[data-slot="selection-count"]'))
  await mount(at(bot), async () => {
    await until(async () => rows().length === 1, "the session row")
    await pressDown(rows()[0].querySelector("a"))
    await until(async () => Boolean(find('[data-slot="selection-bar"]')), "the selection bar")
    assert.equal(count(), "1 selected", "the held row is picked")
    assert.equal(
      find('[data-slot="row-pick"]')?.getAttribute("aria-pressed"),
      "true",
      "and the row says so",
    )
    // The bar's menu is the way in, so it is put away while the mode stands.
    await until(() => missing('button[aria-label="Project options"]'), "the menu put away")
    // Every row here is a code session of this project, so Resolve is the pick's own.
    await until(() => !find('[data-slot="select-resolve"]')?.hasAttribute("disabled"), "the verbs")
    await click(find('[data-slot="select-resolve"]'))
    await until(
      async () => Boolean((await db.conversations.get("s-pick"))?.resolvedAt),
      "the session resolved",
    )
    await until(() => missing('[data-slot="selection-bar"]'), "and the mode put away")
  })
})

/** The project's own button: the one control that stands over its Sessions panel. */
const startButton = () => labelled("button", "New session")

test("the project's button opens the start screen set to it, with no pick to make", async () => {
  const bot = await standUp("start")
  await mount(at(bot), async () => {
    await until(async () => Boolean(startButton()), "the New session button")
    await click(startButton())
    await until(() => path() === "/new", "the start screen")
    const landed = find("[data-start]")
    assert.equal(landed?.getAttribute("data-start"), "locked", "opened locked, with no pill to ask")
    assert.equal(
      wordsOf(landed),
      // The key's own newlines read as the space `wordsOf` joins words with.
      `${projectKey({ baseUrl: bot.baseUrl, apiKey: bot.apiKey }, PROJECT_ID).replace(/\n/g, " ")} ${bot.id} /projects/${bot.id}/${PROJECT_ID}`,
      "on this project, as this bot, with this screen as the way back",
    )
  })
})

test("the button stands on Sessions alone", async () => {
  const bot = await standUp("start-tab")
  await mount(at(bot), async () => {
    await until(async () => Boolean(startButton()), "the New session button")
    await click(strip()[1])
    await until(() => activeTab()?.textContent === "Library", "the Library tab")
    assert.equal(missing("button[aria-label=\"New session\"]"), true, "a read carries no such button")
    await click(strip()[0])
    await until(async () => Boolean(startButton()), "back on the sessions")
  })
})

test("a project that can't take a session draws no button", async () => {
  const archived = await standUp("start-archived", { archived: true })
  await mount(at(archived), async () => {
    await until(async () => Boolean(find('[data-slot="header-line"]')), "the page")
    assert.equal(
      missing('button[aria-label="New session"]'),
      true,
      "an archived project starts nothing",
    )
  })

  const cloning = await standUp("start-cloning", { status: "cloning" })
  await mount(at(cloning), async () => {
    await until(() => text().includes("Clone") || text().includes("cloning"), "the clone notice")
    assert.equal(
      missing('button[aria-label="New session"]'),
      true,
      "nor does one still being made",
    )
  })
})

test(
  "the button keeps the Projects lane the screen stands in",
  // Beside the Projects list a project is that list's item, so the start it opens — and the session
  // that start makes — is the list's too (ADR 0236). A press that forgot the lane would close the
  // list it was standing beside.
  laptop(async () => {
    const bot = await standUp("start-lane")
    await mount(at(bot), async () => {
      await until(async () => Boolean(startButton()), "the New session button")
      await click(startButton())
      await until(() => path() === "/new", "the start screen")
      assert.equal(
        find("[data-landed]")?.getAttribute("data-landed"),
        "projects",
        "the list beside the project stays beside the start",
      )
    })
  }),
)

test("a selection puts the button away", async () => {
  const bot = await standUp("start-pick")
  await mount(at(bot), async () => {
    await until(async () => findAll("[data-slot=session-rows] li").length === 1, "the session row")
    await pressDown(find('[data-slot=session-rows] li a'))
    await until(() => Boolean(find('[data-slot="selection-bar"]')), "the selection bar")
    assert.equal(
      missing('button[aria-label="New session"]'),
      true,
      "a pick's bar holds the screen, and the button stands down with the menu",
    )
  })
})
