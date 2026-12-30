/**
 * The Projects list as the app's third list (G2, G3): one flat band of rows — the pins in the order
 * they were made, the oldest on top, then the most recently active — under two pills, All and
 * Archived, where Archived is the only pill that draws a project the reader put away. The pill a
 * device pressed is the pill it opens on, read against the pills the list actually offers. The foot
 * carries the list's one way to start a project, and the bar carries no refresh (G5).
 *
 * The device is seeded with its kept copy of the projects (`hostCache`, as `test-projects-cache`
 * writes one) and every host's read refused — one answers `info` alone where a case needs a bot that
 * advertises projects — so the band is read from what this device holds and the pills are the
 * screen's own. A pill writes through `saveChatFilter` to the settings row the app really reads, so
 * mounting the page again reads the pill it was left on.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter } from "react-router"

import { db, type Profile } from "@/lib/db"
import type { HermesProject } from "@/lib/hermes"
import { projectsCacheKey } from "@/lib/projects"
import { ProjectsPage } from "@/routes/projects"

import {
  atWidth,
  botProfile,
  click,
  find,
  findAll,
  json,
  laptop,
  mount,
  seedSettings,
  text,
  type,
  until,
  wordsOf,
} from "./component-kit.tsx"

const AT = 1_790_000_000_000
const HOUR = 3_600_000
const KEPT = "/projects"

/** One ready project as the plugin hands it over, with its one repo. */
function project(id: string, name: string, patch: Partial<HermesProject> = {}): HermesProject {
  return {
    id,
    name,
    description: null,
    createdAt: AT,
    status: "ready",
    archived: false,
    folders: [
      { path: `/hermes/projects/${id}`, label: id, git: true, repo: `gots/${id}`, branch: null },
    ],
    ...patch,
  }
}

/** A device holding this bot, with no pill pressed and this copy of its projects. */
async function seedDevice(bot: Profile, projects: HermesProject[], pill?: string) {
  await seedSettings({
    developer: true,
    activeProfileId: bot.id,
    ...(pill ? { chatFilters: { [KEPT]: pill } } : {}),
  })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.conversations.clear()
  await db.messages.clear()
  await db.hostCache.clear()
  await db.hostCache.put({ key: projectsCacheKey(bot), value: projects })
}

/** Every request refused: this device's copy is all the band has to draw from. */
function refuseAll() {
  globalThis.fetch = (async () =>
    json({ error: { message: "The host is away." } }, 503)) as unknown as typeof fetch
}

/**
 * A host that answers `info` with these features and refuses every other read: the band is still the
 * copy this device kept, and what the screen offers to start is read off the answer it remembered.
 */
function featureHost(features: string[]) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info")) return json({ name: "gots", features })
    return json({ error: { message: "The host is away." } }, 503)
  }) as unknown as typeof fetch
}

const listScreen = () => (
  <MemoryRouter>
    <ProjectsPage />
  </MemoryRouter>
)

/** A host that answers the projects read, counting every one it takes. */
function countingHost(projects: HermesProject[]) {
  const asked = { reads: 0 }
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/projects")) {
      asked.reads += 1
      return json({ object: "gots.projects", projects })
    }
    if (url.pathname.endsWith("/plugins/gots/info")) return json({ name: "gots", features: [] })
    return json({ error: { message: "The host is away." } }, 503)
  }) as unknown as typeof fetch
  return asked
}

/**
 * A host that holds its projects read until the test lets it go, answering the nth read it took with
 * the nth answer given. Every other route answers at once, so a cancel's write lands while the read it
 * interrupts is still in the air.
 */
function heldHost(answers: HermesProject[][]) {
  const asked = { reads: 0 }
  const held: (() => void)[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/projects")) {
      const answer = answers[Math.min(asked.reads, answers.length - 1)]
      asked.reads += 1
      await new Promise<void>((resolve) => held.push(resolve))
      return json({ object: "gots.projects", projects: answer })
    }
    if (url.pathname.endsWith("/plugins/gots/info")) return json({ name: "gots", features: [] })
    if (url.pathname.endsWith("/remove")) return json({ object: "gots.project" })
    return json({ error: { message: "The host is away." } }, 503)
  }) as unknown as typeof fetch
  return {
    asked,
    release: (index: number) => {
      const resolve = held[index]
      assert.ok(resolve, `the host holds a read at ${index}`)
      resolve()
    },
  }
}

/** The band's rows, in the order they stand. */
const rows = () => findAll("[data-slot=project-rows] li").map((li) => wordsOf(li))

/** A pill by the word it wears. */
const pill = (name: string) =>
  findAll('[aria-label="Filter projects"] button').find((b) => b.textContent === name)!

/** Presses a pill, letting its write and the live query that reads it land. */
const press = (name: string) =>
  act(async () => {
    pill(name).click()
  })

test("a host that never answers stops the loading line", async () => {
  const bot = botProfile("projects-silent", { id: "bot-silent", name: "Silent" })
  // First in this file: the store `projects.ts` keeps is module state, and only a file that has not
  // read a host yet holds no list at all — which is the one state this case is about.
  await seedDevice(bot, [])
  await db.hostCache.clear()
  refuseAll()

  await mount(listScreen(), async () => {
    await until(
      async () => !text().includes("Loading projects…"),
      "the loading line to clear",
      5_000,
    )

    assert.ok(
      !text().includes("No projects yet."),
      "a screen that read nothing says nothing rather than that the reader has no projects",
    )
    assert.equal(rows().length, 0, "and no row stands under it")
  })
})

test("Projects is one flat band, the oldest pin on top, under two pills", async () => {
  const bot = botProfile("projects-band", { id: "bot-band", name: "Bander" })
  await seedDevice(bot, [
    project("pin-first", "Pinned oldest", {
      pinnedAt: AT - 10 * HOUR,
      lastActiveAt: AT - 90 * HOUR,
    }),
    project("pin-later", "Pinned newest", { pinnedAt: AT - HOUR, lastActiveAt: AT }),
    project("busy", "Worked on recently", { lastActiveAt: AT - 2 * HOUR }),
    project("quiet", "Quiet for days", { lastActiveAt: AT - 50 * HOUR }),
    project("put-away", "Set aside", { archived: true, pinnedAt: AT - 100 * HOUR }),
  ])
  refuseAll()

  await mount(listScreen(), async () => {
    await until(async () => rows().length === 4, "the four live rows in one band")

    assert.ok(rows()[0].includes("Pinned oldest"), "the oldest pin stands on top")
    assert.ok(rows()[1].includes("Pinned newest"), "then the pin made after it")
    assert.ok(
      rows()[2].includes("Worked on recently"),
      "and the live rows by how recently they moved",
    )
    assert.ok(rows()[3].includes("Quiet for days"))
    assert.equal(
      findAll('[data-slot="project-rows"]').length,
      1,
      "one list holds every row, rather than a group per state",
    )
    assert.equal(
      findAll('section[aria-label="Archived"]').length,
      0,
      "no Archived group folds a row away",
    )
    assert.equal(findAll("h2").length, 0, "and no heading groups a row")
    assert.deepEqual(
      findAll('[aria-label="Filter projects"] button').map((b) => b.textContent),
      ["All", "Archived"],
      "the two pills stand under the bar",
    )
  })
})

test("All hides an archived project, and Archived alone draws it", async () => {
  const bot = botProfile("projects-pill", { id: "bot-pill", name: "Piller" })
  await seedDevice(bot, [
    project("live", "The live project", { lastActiveAt: AT }),
    project("archived", "The put-away project", { archived: true, lastActiveAt: AT - HOUR }),
  ])
  refuseAll()

  await mount(listScreen(), async () => {
    await until(async () => rows().length === 1, "the live project alone under All")
    assert.ok(rows()[0].includes("The live project"))
    assert.ok(!text().includes("The put-away project"), "All drops what the reader archived")

    await press("Archived")
    await until(
      async () => rows().length === 1 && rows()[0].includes("The put-away project"),
      "Archived",
    )
    assert.ok(!text().includes("The live project"), "and Archived keeps only what was set aside")

    await press("All")
    await until(
      async () => rows().length === 1 && rows()[0].includes("The live project"),
      "All again",
    )
  })
})

test("a pill with nothing under it says so as Code's list does, and offers the way back", async () => {
  const bot = botProfile("projects-empty-pill", { id: "bot-empty-pill", name: "Empty Pill" })
  await seedDevice(bot, [project("live", "The live project", { lastActiveAt: AT })])
  refuseAll()

  await mount(listScreen(), async () => {
    await until(async () => rows().length === 1, "the live project under All")

    await press("Archived")
    await until(async () => text().includes("No archived projects."), "the empty pill's sentence")
    assert.equal(rows().length, 0, "nothing stands under the pill")

    // The one shape Code's list says its own miss in: centred, with room around it, and one press
    // from the rows the pill hid.
    const sentence = findAll("p").find((one) => wordsOf(one).includes("No archived projects."))
    assert.ok(sentence, "the sentence stands in a paragraph of its own")
    assert.ok(sentence.parentElement?.className.includes("text-center"), "centred")
    assert.ok(sentence.parentElement?.className.includes("py-8"), "with the miss's room around it")

    const showAll = findAll("button").find((one) => wordsOf(one) === "Show all")
    assert.ok(showAll, "Show all is offered beside the empty pill")
    await click(showAll)
    await until(async () => rows().length === 1, "the band the pill hid")
    assert.ok(rows()[0].includes("The live project"), "back on All's rows")
  })
})

test("the pill this device pressed is the pill it opens on, and one it does not offer reads as All", async () => {
  const bot = botProfile("projects-kept-pill", { id: "bot-kept-pill", name: "Kept Pill" })
  await seedDevice(bot, [
    project("live", "The live project", { lastActiveAt: AT }),
    project("archived", "The put-away project", { archived: true, lastActiveAt: AT - HOUR }),
  ])
  refuseAll()

  await mount(listScreen(), async () => {
    await until(async () => rows().length === 1, "the live project under All")
    await press("Archived")
    await until(
      async () => rows().length === 1 && rows()[0].includes("The put-away project"),
      "Archived",
    )
  })

  // The write is this device's: opening the page again reads the pill it was left on.
  await mount(listScreen(), async () => {
    await until(async () => rows().length === 1, "the band the pill left")
    assert.ok(
      rows()[0].includes("The put-away project"),
      "the Archived pill is the one it opens on",
    )
    assert.equal(pill("Archived").getAttribute("aria-pressed"), "true", "and it is drawn pressed")
  })

  // A pill kept by a screen this list has no pill for — Code's Resolved — is no pill of this list's.
  await seedSettings({
    developer: true,
    activeProfileId: bot.id,
    chatFilters: { [KEPT]: "resolved" },
  })
  await mount(listScreen(), async () => {
    await until(async () => rows().length === 1, "the band under All")
    assert.ok(rows()[0].includes("The live project"), "an unknown pill reads as All")
    assert.equal(pill("All").getAttribute("aria-pressed"), "true", "and All is drawn pressed")
  })

  assert.ok(
    !rows().some((row) => row.includes("The put-away project")),
    "and Archived's row stays out",
  )
})

test("the search is the foot's on a phone and the bar's on a laptop, and a miss says so", async () => {
  const bot = botProfile("projects-search", { id: "bot-search", name: "Searcher" })
  await seedDevice(bot, [
    project("web", "Web console", { lastActiveAt: AT }),
    project("notes", "Field notes", { lastActiveAt: AT - HOUR }),
  ])
  refuseAll()

  // A phone: the field is the foot's, a circle opens it, and the words narrow the band under it.
  await atWidth(390, async () => {
    await mount(listScreen(), async () => {
      await until(async () => rows().length === 2, "both projects on a phone")
      assert.equal(findAll('header input[type="search"]').length, 0, "the bar holds no field")
      const toggle = find('[data-slot="list-foot"] [data-search-toggle]')
      assert.ok(toggle, "the search is the foot's")
      await click(toggle)
      await until(
        async () => Boolean(find('[data-slot="list-foot"] #chats-search')),
        "the foot's field",
      )
      assert.ok(
        find('[data-slot="list-foot"] [data-search-close]'),
        "and the field has a way out beside it that is not Escape",
      )

      await type(find("#chats-search"), "web")
      await until(async () => rows().length === 1, "the row the name keeps")
      assert.ok(rows()[0].includes("Web console"), "the words narrow the band")
    })
  })()

  // A laptop: the same field stands in the bar, above the pills, and the foot holds no search at all.
  await laptop(async () => {
    await mount(listScreen(), async () => {
      await until(async () => rows().length === 2, "both projects on a laptop")
      const field = find('header input[type="search"]')
      assert.ok(field, "the search stands in the bar")
      assert.equal(
        field.getAttribute("aria-label"),
        "Search projects",
        "named for what it searches",
      )
      assert.equal(
        findAll('[data-slot="list-foot"] [data-search-toggle]').length,
        0,
        "the foot holds no circle",
      )
      assert.equal(findAll('[data-slot="list-foot"] input').length, 0, "and no field")

      await type(field, "Field notes")
      await until(async () => rows().length === 1, "the row the name keeps")
      assert.ok(rows()[0].includes("Field notes"))

      await type(find('header input[type="search"]'), "quasar")
      await until(async () => text().includes("No projects match."), "the miss")
      assert.equal(rows().length, 0, "no row stands under the words")

      const showAll = findAll("button").find((one) => wordsOf(one) === "Show all")
      assert.ok(showAll, "Show all is offered beside the miss")
      await click(showAll)
      await until(async () => rows().length === 2, "the whole band back")
      assert.ok(
        rows().some((row) => row.includes("Web console")),
        "every row the search hid",
      )
    })
  })()
})

test("the bar holds no refresh, and New project is the foot's one circle", async () => {
  const bot = botProfile("projects-foot", { id: "bot-foot", name: "Footer" })
  await seedDevice(bot, [
    project("web", "Web console", { lastActiveAt: AT }),
    project("notes", "Field notes", { lastActiveAt: AT - HOUR }),
  ])
  // A bot whose connection advertises projects, so the list has something to start.
  featureHost(["projects"])

  await atWidth(390, async () => {
    await mount(listScreen(), async () => {
      await until(async () => rows().length === 2, "the band from this device's copy")

      assert.deepEqual(
        {
          refresh: findAll('header [aria-label="Refresh"]').length,
          pills: findAll("button").filter((one) => wordsOf(one) === "New project").length,
        },
        { refresh: 0, pills: 0 },
        "the bar holds no refresh, and New project stands as no pill of its own",
      )

      await until(
        async () => Boolean(find('[data-slot="list-foot"] button[aria-label="New project"]')),
        "the foot's circle, where a bot advertises projects",
      )
      assert.equal(
        findAll('button[aria-label="New project"]').length,
        1,
        "New project is the foot's one circle",
      )

      await click(find('[data-slot="list-foot"] button[aria-label="New project"]'))
      await until(
        async () => Boolean(find('[data-popup-form] [data-slot="sheet-title"]')),
        "the New project sheet",
      )
      assert.equal(
        wordsOf(find('[data-popup-form] [data-slot="sheet-title"]')),
        "New project",
        "the sheet the circle opens",
      )
      assert.ok(find("[data-popup-form] #project-name"), "with the form to name it in")
    })
  })()
})

test("where no bot answers for projects, no circle stands and the search keeps its way out", async () => {
  const bot = botProfile("projects-no-foot", { id: "bot-no-foot", name: "Nobody" })
  await seedDevice(bot, [project("web", "Web console", { lastActiveAt: AT })])
  // No connection answers at all, so no bot's plugin advertises projects.
  refuseAll()

  await atWidth(390, async () => {
    await mount(listScreen(), async () => {
      await until(async () => rows().length === 1, "the band from this device's copy")
      const toggle = find('[data-slot="list-foot"] [data-search-toggle]')
      assert.ok(toggle, "the search is still the foot's")
      await click(toggle)
      await until(
        async () => Boolean(find('[data-slot="list-foot"] #chats-search')),
        "the foot's field",
      )

      assert.equal(
        findAll('button[aria-label="New project"]').length,
        0,
        "no circle stands where no bot advertises projects",
      )
      assert.ok(
        find('[data-slot="list-foot"] [data-search-close]'),
        "and the field keeps a close control of its own",
      )
    })
  })()
})

test("a bot row's write does not read the hosts again", async () => {
  const bot = botProfile("projects-one-read", { id: "bot-one-read", name: "Once" })
  const projects = [project("web", "Web console", { lastActiveAt: AT })]
  await seedDevice(bot, projects)
  const asked = countingHost(projects)

  await mount(listScreen(), async () => {
    await until(async () => asked.reads > 0, "the screen's first read of the host")
    // A read that a settling pass fired lands here, so the count compared is the steady one.
    await new Promise((resolve) => setTimeout(resolve, 200))
    const before = asked.reads

    // A bot's own row is rewritten by sync and by a rename, and neither is a project's move.
    await act(async () => {
      await db.profiles.put({ ...bot, name: "Renamed" })
    })
    await new Promise((resolve) => setTimeout(resolve, 200))

    assert.equal(asked.reads, before, "a write to the bots table asks the hosts for nothing")
    assert.ok(text().includes("Web console"), "and the band it already had stands where it was")
  })
})

test("a change's hand-back reads the host again, and the band is the answer after it", async () => {
  const bot = botProfile("projects-fresh", { id: "bot-fresh", name: "Fresh" })
  const cloning = project("cloning", "The cloning project", { status: "cloning", folders: [] })
  await seedDevice(bot, [cloning])
  // The first read is the one the screen opened with: it was sent before the cancel, so its answer
  // still holds the row. The second is the read the cancel asked for.
  const host = heldHost([
    [cloning],
    [project("made", "The project just made", { lastActiveAt: AT })],
  ])

  await mount(listScreen(), async () => {
    await until(() => host.asked.reads === 1, "the screen's read, held at the host")
    await until(() => text().includes("The cloning project"), "the row this device kept")

    await click(find('button[aria-label="Cancel The cloning project"]'))
    await until(
      () => host.asked.reads === 2,
      "a read of its own after the cancel, rather than the one already on its way",
      2_000,
    )

    // The read sent before the cancel answers first, with the row still in it; the one asked for
    // after it answers second. The band is the second.
    await act(async () => host.release(0))
    await new Promise((resolve) => setTimeout(resolve, 50))
    await act(async () => host.release(1))
    await until(
      () => rows().some((row) => row.includes("The project just made")),
      "the answer the change asked for",
    )
    assert.equal(rows().length, 1, "one row, as the host answered after the change")
    assert.ok(
      !text().includes("The cloning project"),
      "the cancelled row is not drawn again by the answer sent before it",
    )
  })
})

test("a device with no copy of the list, and a host that never answers, says it is loading", async () => {
  const bot = botProfile("projects-slow", { id: "bot-slow", name: "Slow" })
  await seedDevice(bot, [])
  await db.hostCache.clear()
  // The read never comes back: the wait is real, so the line is the truth.
  heldHost([[project("never", "A project nobody sees")]])

  await mount(listScreen(), async () => {
    await until(
      () => text().includes("Loading projects…"),
      "the loading line, once the wait is real",
    )
  })
})
