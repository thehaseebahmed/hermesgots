/**
 * The empty start of a new session: the bot's coin and its line, and under the line a new code
 * session's repository pills, chosen or switched off by a tap, sorted A to Z into a simple centred vertical list.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import type { Bot } from "@/components/bots"
import { RepoList, StartEmpty } from "@/components/start-empty"
import { DAY_PARTS, dayPartGreetings } from "@/lib/start-greeting"
import { mount } from "./component-kit"

const bot = {
  id: "p1",
  name: "Hermes",
  host: "hermes.invalid",
  face: { hue: 140, tone: 0, glyph: 0, lobes: 5, phase: 0.2 },
  presence: "online",
} as unknown as Bot

const repo = (name: string) => ({ name, path: `/w/${name}` })
const GROUP = 'ul[aria-label="Repositories"]'

test("a chosen repository is a muted pill with a mark and an off one is dashed", async () => {
  await mount(
    <RepoList repos={[repo("hermesgots"), repo("website")]} selected={["/w/hermesgots"]} onToggle={() => {}} />,
    async () => {
      const list = document.querySelector(GROUP)
      assert.ok(list, "the group names itself Repositories")
      const pills = [...document.querySelectorAll(`${GROUP} button`)]
      assert.equal(pills.length, 2, "one pill a repository")
      const [on, off] = pills
      assert.match(on.getAttribute("class") ?? "", /\bbg-muted\b/, "a chosen pill keeps the muted grey")
      assert.match(on.textContent ?? "", /hermesgots/)
      assert.ok(on.querySelector("svg"), "the pill wears its repository mark")
      assert.equal(on.getAttribute("aria-pressed"), "true")
      assert.match(
        off.getAttribute("class") ?? "",
        /\bborder-dashed\b/,
        "a switched-off pill takes the dashed outline",
      )
      assert.doesNotMatch(off.getAttribute("class") ?? "", /\bbg-muted\b/)
      assert.equal(off.getAttribute("aria-pressed"), "false")
    },
  )
})

test("tapping a repository pill asks to switch that folder path", async () => {
  const tapped: string[] = []
  await mount(
    <RepoList
      repos={[repo("hermesgots"), repo("website")]}
      selected={["/w/hermesgots", "/w/website"]}
      onToggle={(path) => tapped.push(path)}
    />,
    async () => {
      const off = document.querySelectorAll(`${GROUP} button`)[1]
      await act(async () => {
        off?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
      })
      assert.deepEqual(tapped, ["/w/website"], "the pill names its own folder path")
    },
  )
})

test("the start empty state draws the bot's coin and its line, and no list where there are no repositories", async () => {
  await mount(<StartEmpty bot={bot} />, async () => {
    assert.ok(document.querySelector("[data-start-coin]"), "the coin is marked for the header morph")
    const said = document.querySelector("h1")?.textContent ?? ""
    assert.ok(
      DAY_PARTS.some((part) => dayPartGreetings(part).includes(said)),
      "the greeting greets from one of the day's variations",
    )
    assert.match(
      document.querySelector("h1")?.nextElementSibling?.textContent ?? "",
      /Ask me to look into something/,
      "the bot's line sits under the greeting",
    )
    assert.equal(document.querySelector(GROUP), null, "nothing under the text")
    assert.equal(
      [...document.querySelectorAll("button")].length,
      0,
      "the empty start offers no suggestion buttons",
    )
  })
})

test("a code start draws its repositories under the line", async () => {
  await mount(
    <StartEmpty bot={bot} repos={[repo("hermesgots")]} selected={["/w/hermesgots"]} onToggle={() => {}} />,
    async () => {
      const list = document.querySelector(GROUP)
      assert.ok(list, "the repositories stand under the line")
      assert.match(list?.textContent ?? "", /hermesgots/)
    },
  )
})

test("repositories are listed A to Z in one simple vertical column", async () => {
  await mount(
    <RepoList
      repos={[repo("website"), repo("hermesgots"), repo("docs"), repo("gots")]}
      selected={[]}
      onToggle={() => {}}
    />,
    async () => {
      const list = document.querySelector(GROUP)
      assert.ok(list, "the list names itself Repositories")
      const items = [...(list?.children ?? [])]
      assert.deepEqual(
        items.map((item) => item.querySelector("button")?.textContent?.trim()),
        ["docs", "gots", "hermesgots", "website"],
        "pills sort by name whatever order the host lists the folders in",
      )
      for (const item of items) {
        assert.equal(item.tagName, "LI", "one repository to a list item")
        assert.equal(item.querySelectorAll("button").length, 1, "one toggle button to a repository")
      }
      const classes = list.getAttribute("class") ?? ""
      assert.match(classes, /\bflex-col\b/, "the list stacks pills vertically")
      assert.match(classes, /\bitems-center\b/, "pills sit centred in the column")
      assert.doesNotMatch(classes, /\bflex-wrap\b|\bflex-row\b/, "nothing sits side by side")
    },
  )
})
