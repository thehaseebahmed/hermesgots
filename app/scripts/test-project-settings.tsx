/**
 * The Edit project sheet, mounted on its own: the project's repositories, the picker that stages
 * another, and the write Save makes of the staged pick.
 *
 * Behaviour only: a DOM without layout measures nothing, so the picker's 15rem height and its scroll
 * are the sweep's.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import { ProjectSettings } from "@/components/project-settings"
import { db, type Conversation } from "@/lib/db"
import type { HermesProject } from "@/lib/hermes"

import {
  botProfile,
  click,
  find,
  findText,
  labelled,
  missing,
  mount,
  projectHost,
  seedSettings,
  settle,
  until,
  wordsOf,
} from "./component-kit.tsx"

const HOST = "project-settings"
const BOT = botProfile(HOST, { id: "bot-settings", name: "Settings bot" })

// The plugin sends a settled folder with no `status` at all — one is there only while a repo is
// being added or removed — which is what the sheet's removal question hangs off.
const PROJECT: HermesProject = {
  id: "p_maze",
  name: "Maze",
  description: "A maze to solve",
  createdAt: 1,
  status: "ready",
  archived: false,
  folders: [
    {
      path: "/hermes/projects/p_maze/maze",
      label: "maze",
      git: true,
      repo: "mock-user/maze",
      branch: "main",
    },
    {
      path: "/hermes/projects/p_maze/engine",
      label: "engine",
      git: true,
      repo: "mock-user/engine",
      branch: null,
    },
  ],
}

const HOST_REPOS = [
  { fullName: "mock-user/api", description: "The service behind it" },
  { fullName: "mock-user/notes", description: null },
]

async function seed() {
  await seedSettings({ developer: true, activeProfileId: BOT.id })
  await db.profiles.clear()
  await db.profiles.put(BOT)
}

const sheet = () => find('[role="dialog"]')
const saveButton = () => findText('button[type="submit"]', "Save")
const settings = (onChanged: () => void = () => {}, onOpenChange: (open: boolean) => void = () => {}) => (
  <ProjectSettings
    open
    onOpenChange={onOpenChange}
    profile={BOT}
    project={PROJECT}
    onChanged={onChanged}
  />
)

test("the sheet lists the project's repos, and the picker stages a repo without writing it", async () => {
  await seed()
  projectHost({ host: HOST, repos: HOST_REPOS })

  await mount(settings(), async () => {
    await until(() => Boolean(sheet()), "the Edit project sheet")
    assert.equal(wordsOf(find('[role="dialog"] h2')), "Edit project", "the sheet names what it edits")

    assert.ok(labelled("button", "Remove mock-user/maze"), "a repo the project holds")
    assert.ok(labelled("button", "Remove mock-user/engine"), "and the other")
    assert.ok(!labelled("button", "Remove mock-user/api"), "never one it does not")

    const save = saveButton()
    assert.ok(save?.hasAttribute("disabled"), "nothing has changed, so Save writes nothing")

    await click(findText("button", "Add context"))
    await until(() => Boolean(find('[role="dialog"] input[type="search"]')), "the picker's search")
    const pick = findText("button", "mock-user/api")
    assert.ok(pick, "the host's repo the project has not got")
    await click(pick)

    assert.ok(labelled("button", "Remove mock-user/api"), "the pick is drawn as the project's now")
    assert.ok(!find('[role="dialog"] input[type="search"]'), "and the picker closes on the pick")
    assert.ok(!saveButton()?.hasAttribute("disabled"), "Save offers itself once a repo is staged")
  })
})

test("the sheet suggests no repository it has not got; the picker is how one is added", async () => {
  await seed()
  projectHost({ host: HOST, repos: HOST_REPOS })

  await mount(settings(), async () => {
    await until(() => Boolean(findText("button", "Add context")), "the sheet's rows")

    assert.ok(labelled("button", "Remove mock-user/maze"), "a repo the project holds")
    assert.ok(labelled("button", "Remove mock-user/engine"), "and the other")

    // Open the picker: the host's list landing is what its rows prove, and it is the way a repo
    // the project has not got is offered at all.
    await click(findText("button", "Add context"))
    await until(() => Boolean(findText("button", "mock-user/api")), "the picker's rows")

    // Close it without picking: nothing takes the picker's place.
    await click(findText("button", "Add context"))
    await settle()
    assert.ok(
      missing('button[aria-label="Add mock-user/api"]'),
      "no suggestion to add a repo the project has not got",
    )
    assert.ok(missing('button[aria-label="Add mock-user/notes"]'), "nor the other")
    assert.ok(
      missing('[role="dialog"] [class*="border-dashed"]'),
      "and no dashed suggestion row",
    )

    // Add context still opens the picker, and a row in it still stages the project's repo.
    await click(findText("button", "Add context"))
    await until(() => Boolean(findText("button", "mock-user/api")), "the picker's rows again")
    await click(findText("button", "mock-user/api"))
    assert.ok(labelled("button", "Remove mock-user/api"), "the pick is drawn as the project's now")
  })
})

test("a removed repository takes the project's drafts with it", async () => {
  await seed()
  const row = (id: string, extra: Partial<Conversation>) => ({
    id,
    profileId: BOT.id,
    title: "Session",
    hermesSessionId: `gots-${id}`,
    createdAt: 1_000,
    updatedAt: 1_000,
    changedAt: 1_000,
    ...extra,
  })
  await db.conversations.bulkPut([
    // A draft: nothing was sent in it, and its words are saved.
    row("c-draft", { projectId: "p_maze", draftAt: 1_001, draftText: "half a thought" }),
    // A session that was sent in.
    row("c-started", { projectId: "p_maze", updatedAt: 2_000 }),
    // Another project's draft, which this removal says nothing about.
    row("c-elsewhere", { projectId: "p_other" }),
  ])
  projectHost({ host: HOST, repos: HOST_REPOS })

  await mount(settings(), async () => {
    await until(() => Boolean(labelled("button", "Remove mock-user/maze")), "the sheet's repos")
    await click(labelled("button", "Remove mock-user/maze"))
    // The form's own submit, since a DOM without a browser does not submit on the button's click.
    await act(async () => {
      saveButton()
        ?.closest("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    await until(() => Boolean(find('[role="alertdialog"]')), "the question")
    assert.match(
      wordsOf(find('[role="alertdialog"]')),
      /a session with nothing sent in it/,
      "the question says the project's drafts go",
    )

    await click(findText('[role="alertdialog"] button', "Remove"))
    await until(async () => !(await db.conversations.get("c-draft")), "the draft's row to go")
    assert.ok(await db.conversations.get("c-started"), "a session that was sent in stays")
    assert.ok(await db.conversations.get("c-elsewhere"), "another project's draft stays")
  })
})

test("Save writes the staged repository to the project", async () => {
  await seed()
  const asked = projectHost({ host: HOST, repos: HOST_REPOS })
  let changed = 0
  let closed = 0

  await mount(
    settings(
      () => {
        changed += 1
      },
      (open) => {
        if (!open) closed += 1
      },
    ),
    async () => {
      await until(() => Boolean(findText("button", "Add context")), "the sheet's repos")
      await click(findText("button", "Add context"))
      await until(() => Boolean(findText("button", "mock-user/api")), "the picker's rows")
      await click(findText("button", "mock-user/api"))

      const save = saveButton()
      assert.ok(save, "Save is offered")
      // The form's own submit, since a DOM without a browser does not submit on the button's click.
      await act(async () => {
        save.closest("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
      })

      await until(
        () => asked.some((one) => one.method === "POST" && one.path.endsWith("/projects/p_maze/repos")),
        "the repo Save adds",
      )
      const add = asked.find(
        (one) => one.method === "POST" && one.path.endsWith("/projects/p_maze/repos"),
      )
      assert.deepEqual(add?.body, { repo: "mock-user/api" }, "the one repo that was staged")
      assert.ok(
        !asked.some((one) => one.method === "POST" && one.path.endsWith("/projects/p_maze")),
        "the name and goal did not move, so nothing renames the project",
      )

      await until(() => changed === 1 && closed === 1, "the sheet hands the change back and shuts")
    },
  )
})
