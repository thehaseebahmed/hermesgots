/**
 * The Projects list's own copy on this device (G4): a list a host answered is kept, so a cold open
 * draws the projects before any host answers, and every surface that lists them — the list, a
 * project's page and Code's chips — reads that one copy. A bot that leaves takes its connection's
 * copy with it.
 *
 * The boundary is the plugin's own `/plugins/gots/projects`, answered or refused; the device's copy
 * is the `hostCache` row the app really writes, read back here rather than assumed.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, deleteProfile, updateProfile, type Conversation, type Profile } from "@/lib/db"
import type { HermesProject } from "@/lib/hermes"
import { projectsCacheKey } from "@/lib/projects"
import { CodePage } from "@/routes/code"
import { ProjectPage } from "@/routes/project"
import { ProjectsPage } from "@/routes/projects"

import {
  atWidth,
  botProfile,
  click,
  find,
  findAll,
  json,
  labelled,
  missing,
  mount,
  seedSettings,
  text,
  until,
  wordsOf,
} from "./component-kit.tsx"

/** One ready project as the plugin hands it over, with its one repo. */
function project(id: string, name: string): HermesProject {
  return {
    id,
    name,
    description: `${name} keeps its repos here`,
    createdAt: 1_790_000_000_000,
    status: "ready",
    archived: false,
    folders: [
      {
        path: `/hermes/projects/${id}`,
        label: id,
        git: true,
        repo: `gots/${id}`,
        branch: null,
      },
    ],
  }
}

/** A device holding these bots, with no kept copy of anything and nothing said in a chat. */
async function seedDevice(bots: Profile[], chats: Conversation[] = []) {
  await seedSettings({ developer: true, activeProfileId: bots[0]?.id })
  await db.profiles.clear()
  await db.profiles.bulkPut(bots)
  await db.conversations.clear()
  await db.conversations.bulkPut(chats)
  await db.messages.clear()
  await db.hostCache.clear()
}

const keep = (profile: Profile, projects: HermesProject[]) =>
  db.hostCache.put({ key: projectsCacheKey(profile), value: projects })

/** Every request refused: a host that never answers, which is the state the copy has to cover. */
function refuseAll() {
  globalThis.fetch = (async () =>
    json({ error: { message: "The host is away." } }, 503)) as unknown as typeof fetch
}

const listScreen = () => (
  <MemoryRouter initialEntries={["/projects"]}>
    <Routes>
      <Route path="/projects" element={<ProjectsPage />} />
      <Route path="/projects/:profileId/:projectId" element={<p>the project</p>} />
    </Routes>
  </MemoryRouter>
)

const projectScreen = (botId: string, projectId: string) => (
  <MemoryRouter initialEntries={[`/projects/${botId}/${projectId}`]}>
    <Routes>
      <Route path="/projects/:profileId/:projectId" element={<ProjectPage />} />
      <Route path="/projects" element={<p>the list</p>} />
    </Routes>
  </MemoryRouter>
)

/** The menu's children in the order they are drawn, a rule between groups drawn as its own mark. */
const drawn = () =>
  [...(document.querySelector('[data-slot="dropdown-menu-content"]')?.children ?? [])].map((child) =>
    child.getAttribute("data-slot") === "dropdown-menu-separator" ? "—" : wordsOf(child),
  )

test("a cold open draws this device's copy before any host answers", async () => {
  const bot = botProfile("projects-kept", { id: "bot-kept", name: "Keeper" })
  const NAME = "The kept project"
  await seedDevice([bot])
  await keep(bot, [project("p-kept", NAME)])
  refuseAll()

  await mount(listScreen(), async () => {
    await until(() => text().includes(NAME), "the kept project's row")

    assert.ok(
      !text().includes("Loading projects…"),
      "a list this device holds is never drawn as still loading",
    )
    assert.ok(document.querySelector(`a[href="/projects/${bot.id}/p-kept"]`), "the row opens it")
  })
})

test("a read that lands is kept, and drawn", async () => {
  const bot = botProfile("projects-answer", { id: "bot-answer", name: "Answerer" })
  const NAME = "The answered project"
  await seedDevice([bot])
  globalThis.fetch = (async () =>
    json({ object: "gots.projects", projects: [project("p-answer", NAME)] })) as typeof fetch

  await mount(listScreen(), async () => {
    await until(() => text().includes(NAME), "the answered project's row")

    // The answer is the device's copy now: the read that landed wrote it, so the next open needs no
    // host at all.
    const kept = await db.hostCache.get(projectsCacheKey(bot))
    assert.ok(kept, "the answer is kept under the connection")
    const projects = kept.value as HermesProject[]
    assert.equal(projects.length, 1, "the whole answer")
    assert.equal(projects[0].name, NAME, "as the host answered it")
  })
})

test("a bot that leaves takes its copy with it", async () => {
  const gone = botProfile("projects-leave-gone", { id: "bot-gone", name: "Gone" })
  const kept = botProfile("projects-leave-kept", { id: "bot-kept", name: "Kept" })
  await seedDevice([gone, kept])
  await keep(gone, [project("p-gone", "The departed project")])
  await keep(kept, [project("p-heard", "The project still here")])
  refuseAll()

  await mount(listScreen(), async () => {
    await until(
      () => text().includes("The departed project") && text().includes("The project still here"),
      "both kept lists",
    )

    await act(async () => {
      await deleteProfile(gone.id)
    })
    await until(() => !text().includes("The departed project"), "the departed bot's row to go")

    assert.ok(text().includes("The project still here"), "the bot still here keeps its rows")
    assert.equal(
      await db.hostCache.get(projectsCacheKey(gone)),
      undefined,
      "the departed connection's copy went with it",
    )
  })
})

test("a bot re-added on a connection this device held opens on the host, not the memory", async () => {
  const back = botProfile("projects-back", { id: "bot-back", name: "Back" })
  await seedDevice([back])
  await keep(back, [project("p-back", "The remembered project")])
  refuseAll()

  await mount(listScreen(), async () => {
    await until(() => text().includes("The remembered project"), "the kept project's row")
    await act(async () => {
      await deleteProfile(back.id, { last: true })
    })
    await until(() => !text().includes("The remembered project"), "the row to go with its bot")
  })

  // The same bot added again: its kept copy went with the delete, so only a host could answer this
  // connection now — and the store must not answer instead, from the list it still held for it.
  await act(async () => {
    await db.profiles.put(back)
  })
  await mount(listScreen(), async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    assert.ok(
      !text().includes("The remembered project"),
      "the list it left is not drawn for the bot that came back",
    )
  })
})

test("a project's page draws the kept project with the host away", async () => {
  const bot = botProfile("projects-page", { id: "bot-page", name: "Pager" })
  const NAME = "The page's kept project"
  await seedDevice([bot])
  await keep(bot, [project("p-page", NAME)])
  refuseAll()

  await mount(
    <MemoryRouter initialEntries={[`/projects/${bot.id}/p-page`]}>
      <Routes>
        <Route path="/projects/:profileId/:projectId" element={<ProjectPage />} />
        <Route path="/projects" element={<p>the list</p>} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(() => text().includes(NAME), "the kept project's page")
      assert.ok(text().includes("gots/p-page"), "its repos, from the same kept answer")
    },
  )
})

test("Code's chips draw the kept projects with the host away", async () => {
  const bot = botProfile("projects-code", { id: "bot-code", name: "Coder" })
  const NAME = "The chip's kept project"
  await seedDevice(
    [bot],
    [
      {
        id: "s-kept",
        profileId: bot.id,
        projectId: "p-chip",
        title: "A session in the kept project",
        hermesSessionId: "s-kept-hermes",
        createdAt: 10,
        updatedAt: 20,
        changedAt: 20,
      },
    ],
  )
  await keep(bot, [project("p-chip", NAME)])
  refuseAll()

  await mount(
    <MemoryRouter>
      <CodePage />
    </MemoryRouter>,
    async () => {
      await until(() => text().includes("A session in the kept project"), "the seeded session")

      const chips = findAll('[aria-label="Filter sessions"] button').map((one) => one.textContent)
      assert.ok(chips.includes(NAME), "the chip comes from the kept list")
    },
  )
})

test("an answer with no list in it keeps the copy this device holds", async () => {
  const bot = botProfile("projects-bodyless", { id: "bot-bodyless", name: "Quiet" })
  const NAME = "The project an unreadable answer must not take"
  await seedDevice([bot])
  await keep(bot, [project("p-bodyless", NAME)])
  // A 200 whose body carries no `projects` array: a proxy, an older plugin, a body this build cannot
  // read. It is not the host saying the connection has no projects.
  globalThis.fetch = (async () => json({})) as unknown as typeof fetch

  await mount(listScreen(), async () => {
    await until(() => text().includes(NAME), "the project the device kept")
    const held = await db.hostCache.get(projectsCacheKey(bot))
    assert.ok(
      (held?.value as HermesProject[] | undefined)?.some((one) => one.name === NAME),
      "the kept answer is still the one the host gave, not an empty one",
    )
  })
})

test("a twin bot leaving keeps the answers its connection's other bot reads", async () => {
  const server = { baseUrl: "https://twins.example", apiKey: "key-1" }
  const one = botProfile("twin-one", { id: "bot-twin-1", name: "Twin one", ...server })
  const two = botProfile("twin-two", { id: "bot-twin-2", name: "Twin two", ...server })
  await seedDevice([one, two])
  await keep(one, [project("p-twin", "The project they share")])
  refuseAll()

  await mount(listScreen(), async () => {
    await until(() => text().includes("The project they share"), "the shared kept list")

    await act(async () => {
      await deleteProfile(one.id)
    })
    assert.ok(
      await db.hostCache.get(projectsCacheKey(two)),
      "the connection's copy stays for the bot still on it",
    )
    assert.ok(
      text().includes("The project they share"),
      "and the twin's list still draws it",
    )
  })
})

test("a bot moved to another address takes the old connection's answers with it", async () => {
  const server = { baseUrl: "https://moved.example", apiKey: "key-1" }
  const mover = botProfile("mover-one", { id: "bot-mover", name: "Mover", ...server })
  const twin = botProfile("mover-twin", { id: "bot-mover-twin", name: "Twin", ...server })
  await seedDevice([mover, twin])
  await keep(mover, [project("p-moved", "The project it leaves behind")])
  refuseAll()

  // A twin still reads the old connection, so its answers stay.
  await updateProfile(mover.id, { baseUrl: "https://elsewhere.example" })
  assert.ok(await db.hostCache.get(projectsCacheKey(twin)), "the twin's answers stay")

  // The last bot to leave the old connection takes them.
  await updateProfile(twin.id, { baseUrl: "https://elsewhere.example" })
  assert.equal(
    await db.hostCache.get(projectsCacheKey(twin)),
    undefined,
    "the old connection's answers go with the last bot that read them",
  )
})

test("a project's bar draws its own glyph alone, and no head beside a list", async () => {
  const bot = botProfile("projects-head", { id: "bot-head", name: "Header" })
  await seedDevice([bot])
  await keep(bot, [project("p-head", "The headed project")])
  refuseAll()

  // Alone — a phone has no list beside it — the bar carries the project's own glyph.
  await atWidth(390, async () => {
    await mount(projectScreen(bot.id, "p-head"), async () => {
      await until(() => text().includes("The headed project"), "the project's page")
      assert.ok(find('[data-head="project"]'), "the project's glyph stands in the bar's head box")
      assert.equal(findAll('[data-head="project"]').length, 1, "one head, not two")
      assert.ok(
        text().includes("Header · gots/p-head"),
        "the title and its subtitle stand exactly as they did",
      )
    })
  })()

  // Beside its list the row already draws the project, so the bar draws no head at all.
  await atWidth(1440, async () => {
    await mount(projectScreen(bot.id, "p-head"), async () => {
      await until(() => text().includes("The headed project"), "the project beside its list")
      assert.equal(missing('[data-head="project"]'), true, "no head where a list stands beside it")
    })
  })()
})

test("a project's menu is the one shape: Usage, Edit and AFK, then Select, Pin and Archive, then Delete", async () => {
  const bot = botProfile("projects-menu", { id: "bot-menu", name: "Menus" })
  const kept = project("p-menu", "The menu's project")
  await seedDevice([bot])
  await keep(bot, [kept])
  // The host answers with its project and advertises AFK, so the bar offers the whole menu.
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info")) return json({ features: ["afk"] })
    if (url.pathname.endsWith("/plugins/gots/projects")) return json({ projects: [kept] })
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch

  await mount(projectScreen(bot.id, "p-menu"), async () => {
    await until(() => Boolean(labelled("button", "Project options")), "the project's `…`")
    await click(labelled("button", "Project options"))
    await until(() => findAll('[role="menuitem"]').length > 0, "the menu open")
    assert.deepEqual(
      drawn(),
      ["Usage", "Edit", "AFK", "—", "Select", "Pin", "Archive", "—", "Delete"],
      "what stands above, then the marks, then the ending — the groups in their one order",
    )
  })
})
