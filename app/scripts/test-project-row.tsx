/**
 * One project's row, drawn on its own rather than through the list that holds it: the three shapes
 * the Projects list settles on are read here, at the row, so a change to what a row says is pinned
 * by the row's own test and not only by the screen above it.
 *
 * A ready row names its repos and opens its page, a cloning row says how far it has got and drops
 * the project from its own button, and a failed one says why in the warning tone and still opens the
 * page. The boundary is the one the row really crosses: `/plugins/gots/projects/<id>/remove`.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"

import { ProjectItem } from "@/components/project-row"
import { db } from "@/lib/db"
import type { HermesProject } from "@/lib/hermes"
import type { ProjectRow } from "@/lib/project-list"

import {
  absent,
  botProfile,
  click,
  findAll,
  find,
  json,
  labelled,
  mount,
  seedSettings,
  text,
  until,
  wordsOf,
} from "./component-kit.tsx"

const BOT = botProfile("row", { id: "bot-1", name: "LobsterInk" })
const PROJECT_ID = "lobsterink-work"
const NAME = "LobsterInk work"
const DESCRIPTION = "The private thing, and its second half"
const AT = 1_790_000_000_000
const ERROR = "GitHub refused access to lobsterink/private-thing."

/** One project as the plugin hands it over, in the shape a row is built from. */
function project(patch: Partial<HermesProject> = {}): HermesProject {
  return {
    id: PROJECT_ID,
    name: NAME,
    description: DESCRIPTION,
    createdAt: AT,
    status: "ready",
    archived: false,
    folders: [
      {
        path: `/hermes/projects/${PROJECT_ID}/thing-one`,
        label: "thing-one",
        git: true,
        repo: "lobsterink/thing-one",
        branch: null,
        status: "done",
      },
      {
        path: `/hermes/projects/${PROJECT_ID}/thing-two`,
        label: "thing-two",
        git: true,
        repo: "lobsterink/thing-two",
        branch: null,
        status: "done",
      },
    ],
    ...patch,
  }
}

/** A project's row, with the key the list files it under. */
function row(patch: Partial<HermesProject> = {}): ProjectRow {
  return { key: PROJECT_ID, profile: BOT, project: project(patch), at: AT }
}

/**
 * What the bot's host answers: the remove a cancel posts is recorded, so a case reads the write the
 * row really made rather than the button it pressed.
 */
function host() {
  const asked: { method: string; path: string }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    asked.push({ method: init?.method ?? "GET", path: url.pathname })
    if (url.pathname.endsWith(`/projects/${PROJECT_ID}/remove`))
      return json({ object: "gots.project", removed: true })
    return json({})
  }) as typeof fetch
  return asked
}

async function seedBot() {
  await db.profiles.clear()
  await db.profiles.put(BOT)
  await seedSettings()
}

/** The row alone, in a router of its own: it is a link, so it needs one to open in. */
const rowScreen = (one: ProjectRow, onChanged = () => {}) => (
  <MemoryRouter>
    <ProjectItem row={one} onChanged={onChanged} />
  </MemoryRouter>
)

test("a ready project's row says one thing about itself: the description, never its repos beside it", async () => {
  await seedBot()
  host()

  await mount(rowScreen(row({ pinnedAt: AT - 1_000 })), async () => {
    const link = find(`a[href="/projects/${BOT.id}/${PROJECT_ID}"]`)
    assert.ok(link, "the ready row opens the project's page")

    assert.ok(wordsOf(link).includes(NAME), "the project's name")

    const line = find('[data-slot="row-line"]')
    assert.ok(wordsOf(line).includes(DESCRIPTION), "the description, where the project has one")
    assert.ok(!wordsOf(line).includes("lobsterink/thing-one"), "and its repos are not said beside it")
    assert.equal(findAll('[data-slot="row-line"]').length, 1, "one line, never a second under it")
    assert.ok(find('[aria-label="Pinned"]'), "a pinned project says so")

    const mark = find('[data-slot="row-mark"]')
    assert.ok(mark?.querySelector('[role="img"]'), "the bot's own face stands on the row")
    assert.equal(findAll("button").length, 0, "a ready row carries no control of its own")
  })
})

test("a project with nothing to say about itself names its repos instead", async () => {
  await seedBot()
  host()

  await mount(rowScreen(row({ description: null })), async () => {
    const line = find('[data-slot="row-line"]')
    assert.ok(
      wordsOf(line).includes("lobsterink/thing-one, lobsterink/thing-two"),
      "the repositories, where there is no description",
    )
  })
})

test("a project still cloning says how far it has got, and cancels from its own button", async () => {
  await seedBot()
  const asked = host()
  let changed = 0

  const cloning = row({
    status: "cloning",
    folders: project().folders.map((folder) => ({ ...folder, status: "queued" })),
  })

  await mount(
    rowScreen(cloning, () => {
      changed += 1
    }),
    async () => {
      await until(() => text().includes("Cloning 1 of 2"), "the clone's progress")

      assert.ok(!text().includes(DESCRIPTION), "a cloning row draws no description")
      absent(`a[href*="${PROJECT_ID}"]`, "a project still cloning has no page to open")

      const cancel = labelled("button", `Cancel ${NAME}`)
      assert.ok(cancel, "the clone can be cancelled")
      await click(cancel)

      await until(
        () =>
          asked.some(
            (one) => one.method === "POST" && one.path.endsWith(`/projects/${PROJECT_ID}/remove`),
          ),
        "the remove the cancel posted",
      )
      assert.equal(changed, 1, "the row hands the change back to the list that holds it")
    },
  )
})

test("a failed project's row says why in the warning tone, and still opens the page", async () => {
  await seedBot()
  host()

  const failed = row({
    description: null,
    status: "failed",
    error: `${ERROR}\nfatal: repository not found`,
  })

  await mount(rowScreen(failed), async () => {
    const line = find('[data-slot="row-line"]')
    assert.ok(wordsOf(line).includes(ERROR), "the host's own reason")
    assert.ok(
      (line?.getAttribute("class") ?? "").includes("text-warning"),
      "the line is drawn in the warning tone",
    )

    const link = find(`a[href="/projects/${BOT.id}/${PROJECT_ID}"]`)
    assert.ok(link, "the failed row still opens its page")
    assert.equal(findAll("button").length, 0, "and carries no control of its own")
  })
})

test("a failed clone the host gave no reason for says the app's own words", async () => {
  await seedBot()
  host()

  await mount(rowScreen(row({ description: null, status: "failed" })), async () => {
    const line = find('[data-slot="row-line"]')
    assert.ok(
      wordsOf(line).includes("Couldn't clone the project's repositories."),
      "the row's own sentence",
    )
  })
})

test("a project's row wears the muted disc at rest", async () => {
  await seedBot()
  host()

  /** The disc behind the row's mark, read by its classes rather than its look. */
  const disc = () =>
    find('[data-slot="row-mark"] span.relative > span:first-child')?.getAttribute("class") ?? ""

  await mount(rowScreen(row()), async () => {
    assert.ok(disc().includes("bg-muted"), "a ready project's disc is the app's grey")
    assert.ok(disc().includes("text-muted-foreground"), "and its glyph takes the muted ink")
    assert.ok(!disc().includes("bg-primary"), "not the green a row falls back to")
  })

  const cloning = row({
    status: "cloning",
    folders: project().folders.map((folder) => ({ ...folder, status: "queued" })),
  })
  await mount(rowScreen(cloning), async () => {
    assert.ok(disc().includes("bg-muted"), "a cloning project's disc is the same grey")
    assert.ok(!disc().includes("bg-primary"), "its spinner, not the colour, says it is in flight")
  })

  await mount(rowScreen(row({ status: "failed" })), async () => {
    assert.ok(disc().includes("bg-warning/15"), "a failed clone keeps the warning tone")
  })
})
