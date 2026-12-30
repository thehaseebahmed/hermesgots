/**
 * The one start screen, from the chat it opens on to the session a project makes of it: picking a
 * project through the sheet brings the project's repositories under the bot's face, every one chosen
 * on a first visit, a tap switching one off and on again, Send disabled with its line while none is
 * chosen — and the first send making one session in the folders still chosen, handed to that session's
 * own screen as a new chat hands its first message over. Opening, picking a bot and typing write
 * nothing until the press.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"

import { NewStartScreen } from "@/components/new-start-screen"
import { projectKey } from "@/lib/project-list"
import { projectRecordKey, reposRecordKey } from "@/lib/code-choice"
import { db, type Conversation } from "@/lib/db"
import {
  Path,
  botProfile,
  click,
  composerField,
  find,
  findAll,
  findText,
  json,
  missing,
  mount,
  path,
  seedSettings,
  sendPress,
  type,
  withNotes,
  until,
  wordsOf,
} from "./component-kit.tsx"

const bot = botProfile("code-start", { id: "bot-start", name: "Starter" })

const folder = (at: string) => ({
  path: `/hermes/projects/${at}`,
  label: null,
  is_primary: false,
  git: true,
  repo: `mock-user/${at}`,
  branch: "main",
})

/** A project in the plugin's own wire shape, as `GET /plugins/gots/projects` answers it. */
const MAZE = {
  id: "p_maze",
  name: "Maze",
  description: null,
  created_at: 1_780_000_000,
  last_active: 1_790_000_000,
  status: "ready",
  error: null,
  archived: false,
  folders: [{ ...folder("app"), is_primary: true }, folder("site"), folder("docs")],
}

/** A second project of the same bot, for a route that names one the memory doesn't. */
const ATLAS = {
  ...MAZE,
  id: "p_atlas",
  name: "Atlas",
  folders: [{ ...folder("atlas"), is_primary: true }],
}

/** A project a chip keeps because a session of it is open, though it can take no new one. */
const OLD = { ...MAZE, id: "p_old", name: "Old", archived: true }

/** The bot's host, answering its projects where the sheet reads them and nothing else. */
function serve() {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/projects"))
      return json({ object: "gots.projects", projects: [MAZE, ATLAS, OLD] })
    return json({})
  }) as typeof fetch
}

/** What the session's own screen would read from the address it was handed. */
const Handed = () => {
  const state = useLocation().state as { handover?: { text: string } } | null
  return <p data-handed>{state?.handover?.text ?? ""}</p>
}

const screen = (state?: { project?: string; bot?: string; locked?: boolean }) => (
  <MemoryRouter initialEntries={[{ pathname: "/new", state }]}>
    <Path />
    <Routes>
      <Route path="/new" element={<NewStartScreen slot="route" />} />
      <Route path="/c/:id" element={<Handed />} />
    </Routes>
  </MemoryRouter>
)

const pill = () =>
  find(
    '[data-slot="composer-slot"] button[aria-label^="Start with"], [data-slot="composer-slot"] button[aria-label^="Project:"]',
  )
const header = () => wordsOf(find('[data-slot="header-title"]'))
const sheet = () => find('[role="dialog"]')
const rows = () => findAll('[aria-label="Repositories"] li')
const toggles = () => findAll('[aria-label="Repositories"] button')
const sendButton = () => find('button[aria-label="Send"]')

async function seeded() {
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.conversations.clear()
  await db.drafts.clear()
  await db.codeChoices.clear()
  serve()
}

/** Picks Maze through the sheet, and waits for its repositories to stand under the face. */
async function pickMaze() {
  await until(async () => Boolean(pill()), "the project pill")
  await click(pill())
  await until(async () => Boolean(sheet()), "the project sheet")
  await until(async () => Boolean(findText('[role="dialog"] button', "Maze")), "the project's row")
  await click(findText('[role="dialog"] button', "Maze"))
  await until(async () => pill()?.getAttribute("aria-label") === "Project: Maze", "the pick")
  await until(async () => rows().length === 3, "the project's repositories")
}

test("the start screen draws a bot pill and a composer, opens on a chat, and typing writes nothing", async () => {
  await seeded()
  await mount(screen(), async () => {
    await until(async () => Boolean(composerField()), "the composer")
    const pill = find('[data-slot="composer-slot"] button[aria-label^="Bot:"]')
    assert.equal(
      pill?.getAttribute("aria-label"),
      "Bot: Starter",
      "the composer's own bot pill, naming the bot the session would go to",
    )
    assert.equal(
      header(),
      "New chat",
      "the bar names the screen an address can be reloaded at, opened on a chat",
    )
    assert.equal(
      find('[data-slot="composer-slot"] button[aria-label^="Start with"]')?.getAttribute("aria-label"),
      "Start with: Chat",
      "and the pill says what the first send would start",
    )

    await type(composerField(), "Fix the flaky test")
    assert.equal(await db.conversations.count(), 0, "typing writes no chat and no session")
  })
})

test("a project's repositories stand under the face, every one chosen on a first visit", async () => {
  await seeded()
  await mount(screen(), async () => {
    await until(() => Boolean(composerField()), "the composer")
    assert.equal(
      find('[data-slot="composer-slot"] button[aria-label^="Start with"]')?.getAttribute("aria-label"),
      "Start with: Chat",
      "without a project the screen is a chat",
    )
    assert.equal(rows().length, 0, "and there is no repository list before one is picked")

    await pickMaze()
    assert.equal(header(), "New session", "the pick turns the screen into a session")
    assert.deepEqual(
      rows().map(wordsOf),
      ["mock-user/app", "mock-user/site", "mock-user/docs"],
      "one row per repository, in the project's order",
    )
    assert.deepEqual(
      toggles().map((button) => button.getAttribute("aria-pressed")),
      ["true", "true", "true"],
      "every one chosen on a first visit",
    )
    assert.ok(
      rows().every((row) => row.className.includes("bg-muted")),
      "each chosen row keeps the grey",
    )
    assert.ok(
      rows().every((row) => !row.className.includes("border-dashed")),
      "and none takes the dashed outline",
    )
  })
})

test("a tap switches a repository off and on again", async () => {
  await seeded()
  await mount(screen(), async () => {
    await pickMaze()
    await click(toggles()[1])
    const [app, site] = rows()
    assert.ok(app.className.includes("bg-muted"), "the row left alone keeps its fill")
    assert.ok(!site.className.includes("bg-muted"), "the row switched off loses its grey")
    assert.ok(site.className.includes("border-dashed"), "and takes the dashed outline")
    assert.equal(toggles()[1].getAttribute("aria-pressed"), "false", "and says it is off")

    await click(toggles()[1])
    assert.ok(rows()[1].className.includes("bg-muted"), "a second tap switches it back on")
    assert.ok(!rows()[1].className.includes("border-dashed"), "with the outline gone")
    assert.equal(toggles()[1].getAttribute("aria-pressed"), "true", "and says it is on")
  })
})

test("nothing chosen says so in passing and leaves Send disabled, and the field takes the words", async () => {
  await seeded()
  await withNotes(async (said) => {
    await mount(screen(), async () => {
      await pickMaze()
      for (let index = 0; index < 3; index += 1) await click(toggles()[index])
      assert.ok(
        rows().every((row) => row.className.includes("border-dashed")),
        "every repository switched off",
      )
      assert.deepEqual(
        said,
        ["Select a repository to start a session."],
        "the last one switched off says what to do, once",
      )
      assert.ok(sendButton()?.hasAttribute("disabled"), "Send is disabled")
      const field = composerField()
      assert.ok(field && !field.hasAttribute("disabled"), "and the field still takes the words")
      await type(field, "Fix the flaky test")
      assert.equal(composerField()?.value, "Fix the flaky test", "the words stay in the field")
      await sendPress()
      assert.equal(await db.conversations.count(), 0, "and no send is made")
    })
  })
})

test("the first send makes the session in the chosen repositories", async () => {
  await seeded()
  await mount(screen(), async () => {
    await pickMaze()
    // The third repository switched off: the session starts in the two still chosen.
    await click(toggles()[2])
    await type(composerField(), "Fix the flaky test")
    await sendPress()
    await until(async () => (await db.conversations.count()) === 1, "the session")
    const [row] = await db.conversations.toArray()
    assert.equal(row.profileId, bot.id, "the session is the bot's")
    assert.equal(row.projectId, "p_maze", "in the project picked")
    assert.deepEqual(
      row.startRepos,
      ["/hermes/projects/app", "/hermes/projects/site"],
      "in the folders still chosen, by path",
    )
    assert.equal(row.mode, "auto", "with the mode the screen held")
    await until(async () => path().startsWith("/c/"), "the session's own screen")
    assert.equal(path(), `/c/${row.id}`, "the address of the session just made")
    assert.equal(find("[data-handed]")?.textContent, "Fix the flaky test", "handed its first turn")
  })
})

test("the project the account remembers keeps its remembered repositories", async () => {
  await seeded()
  // A start made on another device, pulled with the account's `code` document: two of Maze's three
  // repositories, the third left out.
  await db.codeChoices.put({ id: projectRecordKey(bot.id), at: 1, projectId: "p_maze" })
  await db.codeChoices.put({
    id: reposRecordKey(bot.id, "p_maze"),
    at: 2,
    paths: ["/hermes/projects/app", "/hermes/projects/site"],
  })
  await mount(screen(), async () => {
    await pickMaze()
    assert.deepEqual(
      toggles().map((button) => button.getAttribute("aria-pressed")),
      ["true", "true", "false"],
      "the remembered set open, the repository it left out still switched off",
    )
    await type(composerField(), "Carry on")
    assert.ok(
      sendButton() && !sendButton()?.hasAttribute("disabled"),
      "so the next message starts the session without a pick",
    )
  })
})

test("a project carried on the route wins over the remembered one", async () => {
  await seeded()
  await db.codeChoices.put({ id: projectRecordKey(bot.id), at: 1, projectId: "p_maze" })
  await mount(screen({ project: projectKey(bot, "p_atlas") }), async () => {
    await until(
      async () => pill()?.getAttribute("aria-label") === "Project: Atlas",
      "the project the route names",
    )
    await until(async () => rows().length === 1, "its repositories")
    assert.deepEqual(rows().map(wordsOf), ["mock-user/atlas"], "not the remembered project's")
  })
})

test("a carried project that cannot take a session opens on a chat instead", async () => {
  await seeded()
  // An archived project is still a chip while a session of it is open, and the chip carries it here
  // as if the reader had filtered to it. It must not open as one to start in: the send would write a
  // session the host refuses on every turn, with every repository chosen and no line saying why.
  await mount(screen({ project: projectKey(bot, "p_old") }), async () => {
    await until(() => Boolean(pill()), "the start pill")
    assert.equal(
      pill()?.getAttribute("aria-label"),
      "Start with: Chat",
      "the pill names the chat, not the archived project",
    )
    assert.equal(rows().length, 0, "and no repository stands under the face")
    const field = composerField()
    assert.ok(field, "the composer")
    await type(field, "Fix the flaky test")
    assert.ok(
      sendButton() && !sendButton()?.hasAttribute("disabled"),
      "and the words start a chat rather than a session in the archived project",
    )
  })
})

test("a remembered project the bot no longer has leaves the screen on a chat", async () => {
  await seeded()
  await db.codeChoices.put({ id: projectRecordKey(bot.id), at: 1, projectId: "p_gone" })
  await mount(screen(), async () => {
    await until(() => Boolean(composerField()), "the composer")
    await until(() => Boolean(pill()), "the start pill")
    assert.equal(pill()?.getAttribute("aria-label"), "Start with: Chat", "the pill names the chat")
    assert.equal(header(), "New chat", "the screen says it would start a chat")
    assert.equal(rows().length, 0, "with no repositories under the face")
  })
})

test("a send remembers the project and the repositories for the next visit", async () => {
  await seeded()
  await mount(screen(), async () => {
    await pickMaze()
    await click(toggles()[2])
    await type(composerField(), "Fix the flaky test")
    await sendPress()
    await until(async () => (await db.codeChoices.count()) === 2, "the remembered choice")
    const records = await db.codeChoices.toArray()
    const project = records.find((row) => row.id === projectRecordKey(bot.id))
    const repos = records.find((row) => row.id === reposRecordKey(bot.id, "p_maze"))
    assert.equal(project?.projectId, "p_maze", "the bot's last started project")
    assert.deepEqual(
      repos?.paths,
      ["/hermes/projects/app", "/hermes/projects/site"],
      "and that project's repositories as they were when the session started",
    )
    assert.ok(
      (project?.at ?? 0) > 0 && project?.at === repos?.at,
      "both at the moment of the start",
    )
  })
})

test("a second send while the session is being made makes no second one", async () => {
  await seeded()
  // The session's write waits until the case lets it, so both presses land while it is in flight.
  const add = db.conversations.add
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  db.conversations.add = ((row: Conversation) =>
    held.then(() => add.call(db.conversations, row))) as typeof add
  try {
    await mount(screen(), async () => {
      await pickMaze()
      await type(composerField(), "Fix the flaky test")
      await sendPress()
      await type(composerField(), "And again")
      await sendPress()
      assert.equal(await db.conversations.count(), 0, "nothing is written while the write is held")
      release()
      await until(async () => (await db.conversations.count()) === 1, "the one session")
      assert.equal(await db.conversations.count(), 1, "a second press makes no second one")
    })
  } finally {
    db.conversations.add = add
  }
})

test("a bot switch keeps the project picked, and another host falls back to a chat", async () => {
  // Two bots on one host share their projects, so a switch between them keeps the pick. A bot on
  // another host is another list: the screen falls back to a chat, and going back to the first bot
  // does not restore the emptied pick.
  const alpha = botProfile("same-host", { id: "bot-a", botId: "bot-1", name: "Alpha", createdAt: 1 })
  const beta = botProfile("same-host", { id: "bot-b", botId: "bot-2", name: "Beta", createdAt: 2 })
  const gamma = botProfile("other-host", { id: "bot-c", botId: "bot-3", name: "Gamma", createdAt: 3 })
  await seedSettings({ developer: true, activeProfileId: alpha.id })
  await db.profiles.clear()
  await db.profiles.bulkPut([alpha, beta, gamma])
  await db.conversations.clear()
  await db.codeChoices.clear()
  await db.codeChoices.bulkPut([
    { id: projectRecordKey(alpha.id), at: 1, projectId: "p_maze" },
    { id: projectRecordKey(beta.id), at: 1, projectId: "p_atlas" },
  ])
  serve()
  const botPill = () => find('[data-slot="composer-slot"] button[aria-label^="Bot:"]')
  const switchTo = async (name: string) => {
    await click(botPill())
    await until(
      async () => Boolean(findText('[data-popup-form] [role="radio"]', name)),
      `${name} in the bot picker`,
    )
    await click(findText('[data-popup-form] [role="radio"]', name))
    await until(async () => botPill()?.getAttribute("aria-label") === `Bot: ${name}`, `${name}`)
  }
  await mount(screen(), async () => {
    await pickMaze()
    await switchTo("Beta")
    assert.equal(
      pill()?.getAttribute("aria-label"),
      "Project: Maze",
      "the same host keeps the project the screen opened on",
    )
    await switchTo("Gamma")
    assert.equal(
      pill()?.getAttribute("aria-label"),
      "Start with: Chat",
      "another host is another project list, so the pick clears",
    )
    await switchTo("Alpha")
    assert.equal(
      pill()?.getAttribute("aria-label"),
      "Start with: Chat",
      "back on the first bot, the emptied pick is not restored",
    )
  })
})

test("a locked start opens on the project it was handed, with no pill to change it", async () => {
  // The project's own screen hands over the project, its bot and the lock: the reader typed the
  // words already knowing where they go, so the two pills that would ask again are gone. The
  // repositories stay the reader's, since a session in the wrong folders is nobody's decision but
  // theirs.
  await seeded()
  await mount(
    screen({ project: projectKey(bot, "p_maze"), bot: bot.id, locked: true }),
    async () => {
      await until(() => Boolean(composerField()), "the composer")
      assert.equal(header(), "New session", "the bar names the session it would start")
      assert.equal(
        missing('[data-slot="composer-slot"] button[aria-label^="Bot:"]'),
        true,
        "no bot pill stands over the composer",
      )
      assert.equal(
        missing('[data-slot="composer-slot"] button[aria-label^="Start with"]'),
        true,
        "and no project pill beside it",
      )
      await until(async () => rows().length === 3, "the project's repositories")
      assert.deepEqual(
        toggles().map((button) => button.getAttribute("aria-pressed")),
        ["true", "true", "true"],
        "the repositories are still the reader's to switch",
      )
      await type(composerField(), "Fix the flaky test")
      await sendPress()
      await until(async () => (await db.conversations.count()) === 1, "the session")
      const [row] = await db.conversations.toArray()
      assert.equal(row.projectId, "p_maze", "the session is in the project the screen was opened on")
      assert.equal(row.profileId, bot.id, "and it is that bot's")
      await until(async () => path().startsWith("/c/"), "the session's own screen")
    },
  )
})

test("a locked start uses the bot the project was opened for, not the one that would open", async () => {
  // Two bots on one host share its projects, so the host alone does not say which of them starts:
  // the screen the reader pressed the button on does.
  await seeded()
  const other = botProfile("code-start", {
    id: "bot-other",
    botId: "bot-2",
    name: "Zulu",
    createdAt: 2,
  })
  await db.profiles.put(other)
  await mount(
    screen({ project: projectKey(bot, "p_maze"), bot: other.id, locked: true }),
    async () => {
      await until(async () => rows().length === 3, "the project's repositories")
      await type(composerField(), "Fix the flaky test")
      await sendPress()
      await until(async () => (await db.conversations.count()) === 1, "the session")
      const [row] = await db.conversations.toArray()
      assert.equal(row.profileId, other.id, "the bot the project's screen was opened for")
    },
  )
})

test("a lock on a project that can't take a session still asks", async () => {
  // The lock is what a project's own button hands over, and that button is only drawn where the
  // project can take a session. A lock that arrived with one that cannot would leave a reader on a
  // chat with no pill to start anything, so the lock holds only while the project opened.
  await seeded()
  await mount(
    screen({ project: projectKey(bot, "p_old"), bot: bot.id, locked: true }),
    async () => {
      await until(() => Boolean(composerField()), "the composer")
      assert.equal(header(), "New chat", "the archived project opens as a chat")
      assert.equal(
        missing('[data-slot="composer-slot"] button[aria-label^="Bot:"]'),
        false,
        "and the bot pill stands, since the lock has nothing to hold",
      )
      assert.equal(
        pill()?.getAttribute("aria-label"),
        "Start with: Chat",
        "as does the project pill",
      )
    },
  )
})
