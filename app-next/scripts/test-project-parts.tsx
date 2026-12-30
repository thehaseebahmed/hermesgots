/**
 * A card in a project board lane, laid out row by row: the issue number beside its bot coin; the
 * title with no status mark (the lane says the state); label pills with colour dots and the task
 * ring X/Y, all in one wrapping row; and the month-year update beside a small ghost PR icon that
 * opens the card's PRs grouped by status.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { BOTS } from "@/components/bots"
import { PROJECTS_ON_HOST, type LaneCardData } from "@/components/projects-data"
import { LaneCard, NewProjectCard, ProjectCard } from "@/components/project-parts"
import { DeviceProvider } from "@/components/responsive"
import type { PullRequest } from "@/lib/project-board"
import { click, find, mount } from "./component-kit"

const hermes = BOTS[0]
const PR: PullRequest = {
  repo: "gotsfather/hermesgots",
  number: 212,
  title: "Roster on tablet",
  state: "open",
  checks: "success",
  url: "https://github.com/gotsfather/hermesgots/pull/212",
}

const card: LaneCardData = {
  id: "i231",
  title: "Dark mode for Canvas",
  sub: "Ready for Hermes",
  tone: "info",
  issueNumber: 231,
  labels: ["bug", "app-next", "design", "extra"],
  labelColors: { bug: "d73a4a", "app-next": "1d76db" },
  tasks: { done: 1, total: 3 },
  stamp: "Updated Nov 2024",
  prs: [PR],
}

test("the New project tile and actual project cards use the same fixed footprint", async () => {
  await mount(
    <div>
      <ProjectCard project={PROJECTS_ON_HOST.gots} />
      <NewProjectCard />
    </div>,
    async () => {
      for (const selector of ["[data-project-card]", "[data-project-new-card]"]) {
        const card = find(selector)!
        assert.ok(card.classList.contains("h-[176px]"))
        assert.ok(card.classList.contains("w-full"))
        assert.ok(card.classList.contains("rounded-3xl"))
      }
    },
  )
})

test("a lane card draws its issue number and coin, plain title, colour-dotted label pills, task ring and month-year foot", async () => {
  await mount(<LaneCard card={card} bot={hermes} />, async () => {
    const root = document.querySelector("[data-lane-card]")!
    assert.ok(root, "the lane card is marked for layout checks")
    const [top, facts, foot] = [...root.children]
    const [head, titleRow] = [...top.children]
    assert.match(
      top.getAttribute("class") ?? "",
      /\bgap-1\b/,
      "the issue row sits close above the title",
    )
    assert.equal(head.textContent, "#231", "row 1 names the issue number")
    assert.ok(
      head.querySelector('[role="img"][aria-label^="Hermes"]'),
      "row 1 ends with the bot coin",
    )
    assert.equal(titleRow.textContent, "Dark mode for Canvas")
    assert.equal(
      titleRow.querySelector("svg"),
      null,
      "the lane names the state, so the title has no status icon",
    )
    const pills = [...facts.children]
    assert.equal(pills.length, 5, "three labels, one overflow pill, the task pill last")
    assert.deepEqual(
      pills.slice(0, 3).map((pill) => pill.textContent),
      ["bug", "app-next", "design"],
      "at most three labels are shown, first",
    )
    const [bugPill, nextPill, designPill, overflowPill, progress] = pills
    assert.equal(
      bugPill.querySelector('[data-label-dot="color"]')?.getAttribute("data-label-color"),
      "#d73a4a",
      "a label with a GitHub colour gets its coloured dot",
    )
    assert.equal(
      nextPill.querySelector('[data-label-dot="color"]')?.getAttribute("data-label-color"),
      "#1d76db",
    )
    assert.ok(
      designPill.querySelector('[data-label-dot="grey"]'),
      "a label without a colour gets the grey dot",
    )
    assert.equal(overflowPill.textContent, "+1 label", "the overflow pill counts hidden labels")
    assert.equal(overflowPill.querySelector("[data-label-dot]"), null)
    assert.match(progress.textContent ?? "", /1\/3/)
    assert.ok(
      progress.querySelector('[role="img"][aria-label="1 of 3 steps done"]'),
      "the task pill carries its ring",
    )
    for (const pill of pills) assert.match(pill.getAttribute("class") ?? "", /\brounded-full\b/)
    assert.equal(foot.textContent, "Updated Nov 2024", "the foot uses the month-year date format")
    const pr = foot.querySelector('button[aria-label="Pull requests: Dark mode for Canvas"]')!
    assert.ok(pr, "the foot ends with the PR icon when the card has PRs")
    assert.match(pr.getAttribute("class") ?? "", /\bsize-6\b/)
    assert.match(
      pr.getAttribute("class") ?? "",
      /\bbg-transparent\b/,
      "the PR icon is a ghost icon",
    )
    assert.doesNotMatch(pr.getAttribute("class") ?? "", /size-\[34px\]/)
    assert.ok(pr.querySelector("svg")?.classList.contains("size-4"))
    assert.equal(root.querySelector('button[aria-label^="Start"]'), null)
  })
})

test("labels over three collapse into one +X labels pill, and a card with no tasks or PRs omits them", async () => {
  const many: LaneCardData = {
    ...card,
    id: "many",
    labels: ["a", "b", "c", "d", "e"],
    labelColors: undefined,
    tasks: undefined,
    prs: undefined,
  }
  const none: LaneCardData = {
    id: "none",
    title: "Bare card",
    sub: "",
    stamp: "Updated Oct 2026",
  }
  await mount(
    <div>
      <LaneCard card={many} />
      <LaneCard card={none} />
    </div>,
    async () => {
      const [manyCard, noneCard] = [...document.querySelectorAll("[data-lane-card]")]
      const facts = manyCard.children[1]
      const pills = [...facts.children]
      assert.equal(pills.length, 4, "three labels plus +2 labels")
      assert.equal(pills[3].textContent, "+2 labels")
      assert.ok(pills[0].querySelector('[data-label-dot="grey"]'))
      assert.equal(facts.querySelector('[role="img"]'), null, "no task ring without tasks")
      assert.equal(
        manyCard.querySelector('button[aria-label^="Pull requests"]'),
        null,
        "no PR icon without PRs",
      )
      assert.equal(
        noneCard.textContent,
        "SessionBare cardUpdated Oct 2026",
        "a session without an issue says Session in the top left",
      )
    },
  )
})

test("task progress shows the done and total tasks and its ring", async () => {
  const taskCard: LaneCardData = {
    id: "run",
    title: "Smoother drawer",
    sub: "",
    issueNumber: 265,
    tasks: { done: 2, total: 3 },
    stamp: "Updated Nov 2024",
  }
  await mount(<LaneCard card={taskCard} />, async () => {
    const progress = document.querySelector("[data-card-facts] > span:last-child")!
    assert.ok(progress, "the progress pill is drawn")
    assert.ok(progress.textContent?.includes("2/3"), "the progress pill carries X/Y")
    assert.ok(
      progress.querySelector('[role="img"][aria-label="2 of 3 steps done"]'),
      "ring reads out its progress",
    )
  })
})

test("the PR icon opens a Pull Requests sheet on phone and tablet, a dropdown on desktop, and its rows open the PRs", async () => {
  for (const device of ["phone", "tablet"] as const) {
    await mount(
      <DeviceProvider device={device}>
        <LaneCard card={card} bot={hermes} />
      </DeviceProvider>,
      async () => {
        await click(find('button[aria-label="Pull requests: Dark mode for Canvas"]'))
        const sheet = find(`[role="dialog"][aria-label="Pull requests: Dark mode for Canvas"]`)
        assert.ok(sheet?.classList.contains("m-sheet"), `${device} gets a bottom sheet`)
        assert.match(sheet?.textContent ?? "", /Pull Requests/)
        assert.ok(
          find('[role="menu"][aria-label="Pull requests: Dark mode for Canvas"]'),
          "the sheet holds the PR menu",
        )
        assert.match(sheet?.textContent ?? "", /Roster on tablet/)
      },
    )
  }
  const opened: string[] = []
  const original = window.open
  window.open = ((url: string) => {
    opened.push(url)
    return null
  }) as typeof window.open
  try {
    await mount(
      <DeviceProvider device="desktop">
        <LaneCard card={card} bot={hermes} />
      </DeviceProvider>,
      async () => {
        await click(find('button[aria-label="Pull requests: Dark mode for Canvas"]'))
        assert.equal(find('[role="dialog"]'), null, "no sheet on desktop")
        const menu = find('[role="menu"][aria-label="Pull requests: Dark mode for Canvas"]')
        assert.ok(menu, "the dropdown is open")
        assert.match(menu?.parentElement?.getAttribute("style") ?? "", /position: fixed/)
        const row = [...document.querySelectorAll('[role="menuitem"]')].find((item) =>
          (item.textContent ?? "").includes("Roster on tablet"),
        )
        assert.ok(row, "the PR row names the PR")
        await click(row!)
        assert.deepEqual(opened, [PR.url], "the row opens the PR on GitHub")
      },
    )
  } finally {
    window.open = original
  }
})

test("PRs are grouped in the sheet as Checks Failing, Ready, Draft, Done", async () => {
  const pr = (number: number, title: string, over: Partial<PullRequest>): PullRequest => ({
    repo: "gotsfather/hermesgots",
    number,
    title,
    state: "open",
    checks: "success",
    url: `https://github.com/gotsfather/hermesgots/pull/${number}`,
    ...over,
  })
  const grouped: LaneCardData = {
    ...card,
    id: "grouped",
    title: "Grouped PRs",
    prs: [
      pr(5, "Merged thing", { state: "merged" }),
      pr(4, "Draft thing", { state: "draft" }),
      pr(3, "Ready thing", { state: "open", checks: "success" }),
      pr(2, "Failing thing", { state: "open", checks: "failure" }),
      pr(1, "Pending thing", { state: "open", checks: "pending" }),
    ],
  }
  await mount(
    <DeviceProvider device="phone">
      <LaneCard card={grouped} bot={hermes} />
    </DeviceProvider>,
    async () => {
      await click(find('button[aria-label="Pull requests: Grouped PRs"]'))
      assert.deepEqual(
        [...document.querySelectorAll("[data-pr-group]")].map((heading) => heading.textContent),
        ["Checks Failing", "Ready", "Draft", "Done"],
        "groups come in the requested order",
      )
      const rows = [...document.querySelectorAll('[role="menuitem"]')].map(
        (row) => row.textContent ?? "",
      )
      assert.equal(rows.length, 5, "all five PRs are drawn")
      assert.match(rows[0], /#2 Failing thing/)
      assert.match(rows[1], /#3 Ready thing/)
      assert.match(rows[2], /#4 Draft thing/)
      assert.match(rows[3], /#1 Pending thing/)
      assert.match(rows[4], /#5 Merged thing/)
    },
  )
})

test("a running or done title has no mark before it, while a meeting item keeps its tick", async () => {
  const run: LaneCardData = { ...card, id: "run", spin: true, tone: "green", prs: undefined }
  const done: LaneCardData = {
    ...card,
    id: "done",
    done: true,
    faded: true,
    spin: false,
    prs: undefined,
  }
  const meeting: LaneCardData = {
    id: "a1",
    title: "Add a Today view to Threads",
    sub: "Haseeb",
    issueNumber: 269,
    tick: true,
    stamp: "Updated Nov 2026",
  }
  let ticked = 0
  await mount(
    <div>
      <LaneCard card={run} bot={hermes} />
      <LaneCard card={done} bot={hermes} />
      <LaneCard card={meeting} bot={hermes} onTick={() => (ticked += 1)} />
    </div>,
    async () => {
      const [runCard, doneCard, meetingCard] = [...document.querySelectorAll("[data-lane-card]")]
      assert.equal(runCard.querySelector("[data-card-title] svg"), null, "no running mark")
      assert.equal(doneCard.querySelector("[data-card-title] svg"), null, "no done mark")
      const tick = meetingCard.querySelector(
        '[role="checkbox"][aria-label="Done: Add a Today view to Threads"]',
      )
      assert.ok(tick?.closest("[data-card-title]"), "the meeting tick stays in the title row")
      await click(tick)
      assert.equal(ticked, 1)
    },
  )
})
