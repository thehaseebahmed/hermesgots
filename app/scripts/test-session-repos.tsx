/**
 * A session's repositories, drawn as a vertical list of named rows: each with its repository mark and
 * its name, never its branch, the chosen rows keeping the grey and a row switched off taking the
 * dashed outline. Each row is as wide as its own name, and the rows stand on the
 * list's centre line rather than on the widest one's left edge.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { EmptyChatState } from "@/components/chat/empty-states"
import { RepoChoice } from "@/components/repo-choice"
import { carries, click, findAll, find, mount, text, wordsOf } from "./component-kit.tsx"

const repos = [
  { name: "acme/app", branch: "main", base: true },
  { name: "acme/site", branch: "release/2.0", base: true },
  { name: "acme/docs", branch: "main", base: true },
]

const rows = () => findAll('[aria-label="Repositories"] li')

test("one row per repository, in order, named without its branch", async () => {
  await mount(<RepoChoice repos={repos} selected={repos.map((repo) => repo.name)} />, async () => {
    const list = find('[aria-label="Repositories"]')
    assert.ok(list, "the list is named for a screen reader")
    assert.equal(list.tagName, "UL", "the whole list is one ul")
    assert.deepEqual(
      rows().map((row) => wordsOf(row)),
      ["acme/app", "acme/site", "acme/docs"],
      "one row per repository, in the order given",
    )
    assert.ok(!text().includes("new branch from"), "no row says it starts a branch")
    assert.ok(
      rows().every((row) => row.querySelector("svg[aria-hidden]")),
      "every row keeps the repository's own mark beside its name",
    )
    assert.ok(!list.className.includes("w-full"), "the list is not the width of its column")
    assert.ok(list.className.includes("w-fit"), "it is as wide as its widest pill")
    assert.ok(
      rows().every((row) => row.className.includes("w-fit")),
      "and each pill is as wide as its own name rather than the list's",
    )
    assert.ok(!text().includes("main"), "no row names a branch")
    assert.ok(!text().includes("release/2.0"), "no row names the branch it starts from")
  })
})

test("the pills stand on the list's centre line, each at its own width", async () => {
  await mount(<RepoChoice repos={repos} selected={repos.map((repo) => repo.name)} />, async () => {
    const list = find('[aria-label="Repositories"]')
    assert.ok(
      carries(list, "items-center"),
      "the list centres its rows on one line rather than starting them at its left edge",
    )
    assert.ok(!carries(list, "items-start"), "so none of them starts at that edge")
    assert.ok(
      rows().every((row) => carries(row, "w-fit")),
      "while each pill stays as wide as its own name, not the list's",
    )
  })
})

test("the chosen rows keep the grey and a row off takes the dashed outline", async () => {
  await mount(<RepoChoice repos={repos} selected={["acme/app", "acme/docs"]} />, async () => {
    const [app, site, docs] = rows()
    for (const on of [app, docs]) {
      assert.ok(on.className.includes("bg-muted"), "a chosen row keeps the grey")
      assert.ok(!on.className.includes("border-dashed"), "and has no outline")
    }
    assert.ok(!site.className.includes("bg-muted"), "a row off loses its fill")
    assert.ok(site.className.includes("border-dashed"), "and takes the dashed outline")
    assert.ok(site.className.includes("text-muted-foreground"), "and the muted ink")
  })
})

test("a press switches the row it names, and an inert list has nothing to press", async () => {
  const toggled: string[] = []
  await mount(
    <RepoChoice
      repos={repos}
      selected={["acme/app", "acme/site", "acme/docs"]}
      onToggle={(name) => toggled.push(name)}
    />,
    async () => {
      const buttons = findAll('[aria-label="Repositories"] button')
      assert.equal(buttons.length, 3, "each row is a press")
      assert.deepEqual(
        buttons.map((button) => button.getAttribute("aria-pressed")),
        ["true", "true", "true"],
        "a chosen row is pressed",
      )
      await click(buttons[1])
      assert.deepEqual(toggled, ["acme/site"], "one press names its own repository once")
    },
  )
  await mount(<RepoChoice repos={repos} selected={[]} />, async () => {
    assert.equal(rows().length, 3, "an inert list still names every repository")
    assert.equal(findAll('[aria-label="Repositories"] button').length, 0, "with nothing to press")
  })
})

test("the empty state draws a session's repositories as one all-chosen list", async () => {
  await mount(<EmptyChatState botId="bubble" configured session={{ repos }} />, async () => {
    assert.deepEqual(
      rows().map((row) => wordsOf(row)),
      ["acme/app", "acme/site", "acme/docs"],
      "the row per repository",
    )
    assert.ok(
      rows().every((row) => row.className.includes("bg-muted")),
      "each of them chosen",
    )
    assert.equal(findAll('[aria-label="Repositories"] button').length, 0, "and nothing to press")
    assert.ok(!text().includes("new branch from"), "no branch it starts from")
    assert.ok(!text().includes("release/2.0"), "and no branch named")
  })
})
