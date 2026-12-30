/**
 * A session's work list: one list without boxes, pull requests ordered and folded, done steps
 * folded with the current step highlighted, changes by file name with a format icon and every
 * section left out when it has nothing to show.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { WorkAside, WorkList } from "@/components/code-parts"
import type { PullRequest } from "@/lib/project-board"
import { absent, click, find, mount } from "./component-kit"

const pr = (number: number, state: PullRequest["state"], over: Partial<PullRequest> = {}): PullRequest => ({
  repo: "gotsfather/hermesgots",
  number,
  title: `Pull ${number}`,
  state,
  checks: null,
  url: `https://github.com/gotsfather/hermesgots/pull/${number}`,
  ...over,
})

const STEPS = [
  { t: "Read the failing test", kind: "done" as const },
  { t: "Find what changed", kind: "done" as const },
  { t: "Run the sync tests", kind: "done" as const },
  { t: "Fix the cause", kind: "done" as const },
  { t: "Write a case", kind: "done" as const },
  { t: "Update the changelog", kind: "doing" as const },
  { t: "Record a demo GIF", kind: "todo" as const },
]

const CHANGES = [
  { path: "app-next/src/components/drawer.tsx", add: 96, rem: 22 },
  { path: "app-next/src/components/drawer.test.tsx", add: 28, rem: 4 },
  { path: "app-next/src/lib/spring.ts", add: 41, rem: 0 },
  { path: "android/app/src/main/MainActivity.kt", add: 9, rem: 11 },
  { path: "CHANGELOG.md", add: 6, rem: 0 },
]

const text = (selector: string) => find(selector)?.textContent ?? ""

test("the work list folds done steps, finished pull requests and lists changed files by name", async () => {
  const prs = [
    pr(212, "open", { title: "Smoother drawer", checks: "success" }),
    pr(31, "open", {
      repo: "gotsfather/hermesgots-site",
      title: "Document the drawer",
      checks: "pending",
    }),
    pr(210, "draft", { title: "Draft drawer", url: null }),
    pr(211, "open", { title: "Failed checks", checks: "failure" }),
    pr(209, "closed", { title: "Drawer spring" }),
    pr(205, "merged", { title: "Old merged" }),
  ]
  await mount(
    <WorkList
      prs={prs}
      steps={STEPS}
      changes={CHANGES}
      helpers={[
        { id: "h1", goal: "Check the Android build", state: "running" },
        { id: "h2", goal: "Look for other drawers", state: "done" },
      ]}
      made={[{ name: "plan.md" }, { name: "drawer-before.png" }]}
      onOpenChange={() => undefined}
      onOpenMade={() => undefined}
      onOpenHelper={() => undefined}
    />,
    async () => {
      const sections = [...document.querySelectorAll("section")].map((s) => s.getAttribute("aria-label"))
      assert.deepEqual(sections, ["Pull requests", "Steps", "Changes", "Sub-agents", "Library"])

      assert.equal(find('section[aria-label="Pull requests"] h3')?.textContent, "Pull requests4 open")

      const links = [...document.querySelectorAll('section[aria-label="Pull requests"] a')]
      assert.deepEqual(
        links.map((a) => a.getAttribute("href")?.split("/").pop()),
        ["211", "212", "31", "209", "205"].slice(0, 3),
        "failed checks first, then open and draft newest first",
      )
      assert.ok(
        find(
          'a[aria-label="Pull request 212, Smoother drawer, gotsfather/hermesgots, checks passed. Opens GitHub."]',
        ),
        "a pull request row is a link whose label names the pull request",
      )
      const list = text('section[aria-label="Pull requests"]')
      assert.match(list, /#211 Failed checks/)
      assert.match(list, /Checks failed/)
      assert.match(list, /Checks running/)
      assert.match(list, /#210 Draft drawer/)
      assert.match(list, /#31 Document the drawer/)
      const draftRow = [...document.querySelectorAll('section[aria-label="Pull requests"] li')].find(
        (li) => li.textContent?.includes("#210 Draft drawer"),
      )
      assert.ok(draftRow, "the draft pull request is drawn")
      assert.equal(draftRow?.querySelector("a"), null, "no url from the host means the row is not a link")
      assert.equal(
        draftRow?.querySelector('svg[class*="lucide-external-link"]'),
        null,
        "and it has no arrow",
      )
      assert.ok(list.includes("2 closed earlier"))
      assert.ok(!list.includes("#209 Drawer spring"), "finished rows start folded")

      const fold = [...document.querySelectorAll('section[aria-label="Pull requests"] button')].find((b) =>
        b.textContent?.includes("closed earlier"),
      )
      assert.equal(fold?.getAttribute("aria-expanded"), "false")
      assert.equal(
        document.querySelector('section[aria-label="Pull requests"] li')?.querySelector("button")
          ?.textContent,
        "2 closed earlier",
        "the fold sits under the heading, above the live rows",
      )
      await click(fold ?? null)
      assert.equal(fold?.getAttribute("aria-expanded"), "true")
      const opened = [...document.querySelectorAll('section[aria-label="Pull requests"] li')].map(
        (li) => li.textContent?.trim() ?? "",
      )
      assert.match(opened[1] ?? "", /^#209 Drawer spring/, "the finished rows open under the fold")
      assert.match(opened[2] ?? "", /^#205 Old merged/)
      assert.match(opened[3] ?? "", /^#211 Failed checks/, "above the live rows")
      assert.match(text('section[aria-label="Pull requests"]'), /#209 Drawer spring/)
      assert.match(text('section[aria-label="Pull requests"]'), /Closed/)
      assert.match(text('section[aria-label="Pull requests"]'), /Merged/)

      const steps = find('section[aria-label="Steps"]')
      assert.ok(steps, "the steps section shows")
      assert.match(steps?.textContent ?? "", /5 of 7/)
      assert.ok(find('button[aria-expanded="false"]'), "the done steps start folded")
      assert.ok(steps?.textContent?.includes("5 done"))
      assert.ok(!steps?.textContent?.includes("Read the failing test"))
      assert.ok(steps?.textContent?.includes("Update the changelog"))
      assert.ok(steps?.textContent?.includes("Record a demo GIF"))
      assert.ok(
        steps?.querySelector(".bg-primary\\/12")?.textContent?.includes("Update the changelog"),
        "the step in progress is highlighted",
      )
      const stepFold = [...(steps?.querySelectorAll("button") ?? [])].find((b) =>
        b.textContent?.includes("5 done"),
      )
      await click(stepFold ?? null)
      assert.ok(steps?.textContent?.includes("Read the failing test"), "the done steps open in place")

      assert.equal(find('section[aria-label="Changes"] h3 span:last-child')?.textContent, "+180 −37")
      const changeRows = [...document.querySelectorAll('section[aria-label="Changes"] li')]
      const changeText = changeRows.map((li) => li.textContent?.trim())
      assert.deepEqual(changeText, [
        "CHANGELOG.md+6 −0",
        "drawer.test.tsx+28 −4",
        "drawer.tsx+96 −22",
        "MainActivity.kt+9 −11",
        "spring.ts+41 −0",
      ])
      assert.ok(
        changeRows.every((li) => !/\/$/.test(li.textContent?.trim() ?? "")),
        "no folder rows stand in the list",
      )
      assert.equal(
        changeRows.find((li) => li.textContent?.includes("spring.ts"))?.querySelector("button")?.getAttribute("title"),
        "app-next/src/lib/spring.ts",
        "hovering a row names its full path",
      )
      assert.ok(
        changeRows
          .find((li) => li.textContent?.includes("drawer.tsx"))
          ?.querySelector('svg[class*="lucide-file-code"]'),
        "a code file wears its format icon at the start",
      )
      assert.ok(
        changeRows
          .find((li) => li.textContent?.includes("CHANGELOG.md"))
          ?.querySelector('svg[class*="lucide-file-text"]'),
        "a text file wears the text icon",
      )
      assert.equal(
        changeRows[0]?.querySelector(".h-1\\.5"),
        null,
        "the proportional diff bar before the numbers is gone",
      )
      assert.ok(find('button[aria-label="Open the edits to lib/spring.ts"]'))

      assert.match(text('section[aria-label="Sub-agents"]'), /1 working/)
      const helpers = [...(find('section[aria-label="Sub-agents"]')?.querySelectorAll("li") ?? [])]
      assert.deepEqual(
        helpers.map((li) => li.textContent?.trim()),
        ["Check the Android buildRunning", "Look for other drawersDone"],
        "working rows come first and finished rows stay listed",
      )
      assert.equal(
        find('section[aria-label="Sub-agents"]')?.querySelectorAll("button").length,
        2,
        "each sub-agent row is a button",
      )
      assert.match(text('section[aria-label="Library"]'), /plan\.md/)
      assert.ok(find('button[aria-label="Open plan.md"]'))
    },
  )
})

test("all done steps fold as All N done, and a list with no pull request omits that section", async () => {
  const done = STEPS.map((s) => ({ ...s, kind: "done" as const }))
  await mount(<WorkList steps={done} />, async () => {
    absent('section[aria-label="Pull request"]', "no pull request means no section")
    absent('section[aria-label="Pull requests"]')
    assert.match(text('section[aria-label="Steps"]'), /7 of 7/)
    assert.match(text('section[aria-label="Steps"]'), /All 7 done/)
    absent('section[aria-label="Changes"]')
    assert.equal(find('section[aria-label="Steps"] button')?.getAttribute("aria-expanded"), "false")
  })
})

test("every pending step is listed after the fold, not only the next one", async () => {
  const steps = [
    { t: "One", kind: "done" as const },
    { t: "Two", kind: "doing" as const },
    { t: "Three", kind: "todo" as const },
    { t: "Four", kind: "todo" as const },
    { t: "Five", kind: "todo" as const },
    { t: "Six", kind: "todo" as const },
  ]
  await mount(<WorkList steps={steps} />, async () => {
    const section = find('section[aria-label="Steps"]')
    assert.match(section?.textContent ?? "", /1 of 6/)
    const rows = [...document.querySelectorAll('section[aria-label="Steps"] li')].map(
      (li) => li.textContent?.trim() ?? "",
    )
    assert.deepEqual(rows, ["1 done", "Two", "Three", "Four", "Five", "Six"])
    assert.equal(
      section?.querySelectorAll(".bg-primary\\/12").length,
      1,
      "only the step in progress is highlighted",
    )
  })
  await mount(<WorkList steps={steps.slice(0, 1).concat(steps.slice(2))} />, async () => {
    const rows = [...document.querySelectorAll('section[aria-label="Steps"] li')].map(
      (li) => li.textContent?.trim() ?? "",
    )
    assert.deepEqual(rows, ["1 done", "Three", "Four", "Five", "Six"])
  })
})

test("finished pull requests show whole when none is live, and closed ones fold beside live ones", async () => {
  await mount(
    <WorkList prs={[pr(212, "open", { checks: "success" }), pr(209, "closed"), pr(205, "merged")]} />,
    async () => {
      const list = text('section[aria-label="Pull requests"]')
      assert.ok(list.includes("2 closed earlier"))
      assert.match(list, /#212 Pull 212/)
    },
  )
  await mount(<WorkList prs={[pr(209, "closed"), pr(205, "merged")]} />, async () => {
    const list = text('section[aria-label="Pull requests"]')
    assert.ok(!list.includes("closed earlier"), "no fold when nothing is open")
    assert.match(list, /#209 Pull 209/)
    assert.match(list, /#205 Pull 205/)
  })
})

test("the work list keeps finished and stopped sub-agents and opens a row", async () => {
  const opened: string[] = []
  await mount(
    <WorkList
      helpers={[
        { id: "f", goal: "Finished one", state: "done" },
        { id: "r", goal: "Running one", state: "running" },
        { id: "i", goal: "Idle one", state: "idle" },
        { id: "x", goal: "Failed one", state: "failed" },
      ]}
      onOpenHelper={(one) => opened.push(one.id)}
    />,
    async () => {
      const section = find('section[aria-label="Sub-agents"]')!
      assert.equal(section.querySelector("h3")?.textContent, "Sub-agents1 working")
      const rows = [...section.querySelectorAll("li")].map((li) => li.textContent?.trim() ?? "")
      assert.deepEqual(rows, [
        "Running oneRunning",
        "Finished oneDone",
        "Idle oneIdle",
        "Failed oneFailed",
      ])
      assert.ok(section.querySelector('svg[class*="lucide-check"]'), "a finished row wears a check")
      assert.ok(section.querySelector('svg[class*="lucide-pause"]'), "an idle row wears a pause")
      const buttons = [...section.querySelectorAll("button")]
      assert.equal(buttons.length, 4, "each sub-agent row is a button")
      await click(buttons[1] ?? null)
      assert.deepEqual(opened, ["f"], "the row opens its sub-agent")
    },
  )
  await mount(
    <WorkList helpers={[{ id: "f", goal: "Finished one", state: "done" }]} />,
    async () => {
      const section = find('section[aria-label="Sub-agents"]')
      assert.ok(section, "a section with only finished sub-agents stays")
      assert.equal(section?.querySelector("h3")?.textContent, "Sub-agents", "and counts no working")
    },
  )
})

test("Library files cap at eight rows while the heading counts all of them", async () => {
  const made = Array.from({ length: 9 }, (_, i) => ({ name: `file-${i}.md` }))
  await mount(<WorkList made={made} />, async () => {
    assert.equal(find('section[aria-label="Library"] h3')?.textContent, "Library9")
    assert.equal(document.querySelectorAll('section[aria-label="Library"] li').length, 8)
  })
})

test("every step row shares the same horizontal padding so its icon lines up", async () => {
  await mount(<WorkList steps={STEPS} />, async () => {
    assert.ok(
      find('section[aria-label="Steps"] ul')?.classList.contains("gap-0.5"),
      "rows stack 2px apart so a hovered row and the running step never meet",
    )
    const rows = [
      ...document.querySelectorAll(
        'section[aria-label="Steps"] li > button, section[aria-label="Steps"] li > span',
      ),
    ]
    const steps = rows.map((row) => row.textContent ?? "")
    assert.ok(steps.some((t) => t.includes("5 done")))
    assert.ok(steps.some((t) => t.includes("Update the changelog")))
    assert.ok(steps.some((t) => t.includes("Record a demo GIF")))
    for (const row of rows) {
      assert.ok(row.classList.contains("-mx-2"), "row pulls out by the same amount")
      assert.ok(row.classList.contains("px-2"), "and pads in by the same amount")
    }
  })
})

test("hoverable work rows wear the running step's inset rounded highlight", async () => {
  await mount(
    <WorkList
      steps={STEPS}
      changes={CHANGES}
      made={[{ name: "plan.md" }]}
      onOpenChange={() => undefined}
      onOpenMade={() => undefined}
    />,
    async () => {
      const fold = [...document.querySelectorAll('section[aria-label="Steps"] button')].find((b) =>
        b.textContent?.includes("5 done"),
      )
      const change = document.querySelector('section[aria-label="Changes"] button')
      const library = document.querySelector('section[aria-label="Library"] button')
      for (const row of [fold, change, library]) {
        assert.ok(row, "the row is drawn")
        assert.ok(row.classList.contains("-mx-2"), "pulls out past the list gutter")
        assert.ok(row.classList.contains("w-[calc(100%+1rem)]"), "and widens with it")
        assert.ok(row.classList.contains("rounded-[10px]"), "with the running step's corners")
        assert.ok(row.classList.contains("px-2"), "and the same inner padding")
        assert.ok(row.classList.contains("hover:bg-accent"), "the hover fill")
      }
    },
  )
})

test("the work aside caps at 560 px and slides in from the right", async () => {
  await mount(<WorkAside device="desktop">The work</WorkAside>, async () => {
    const aside = find('aside[aria-label="The work"]')
    assert.ok(aside?.classList.contains("max-w-[560px]"))
    assert.ok(aside?.classList.contains("min-w-[340px]"))
    assert.ok(aside?.classList.contains("m-aside"), "named for the page change it opens with")
    assert.ok(aside?.hasAttribute("data-arrives"), "a panel landing on a standing page grows in")
  })
  await mount(<WorkAside device="tablet">The work</WorkAside>, async () => {
    const aside = find('aside[aria-label="The work"]')
    assert.ok(aside?.classList.contains("max-w-[560px]"))
    assert.ok(aside?.classList.contains("min-w-[300px]"))
  })
})

test("a work panel drawn with the page that opens it moves with that page, not on its own", async () => {
  const root = document.documentElement
  root.dataset.page = "forward"
  try {
    await mount(<WorkAside device="desktop">The work</WorkAside>, async () => {
      const aside = find('aside[aria-label="The work"]')
      assert.ok(aside, "the panel is drawn")
      assert.equal(aside.hasAttribute("data-arrives"), false, "no entrance of its own mid-change")
    })
  } finally {
    delete root.dataset.page
  }
})

test("a group that joins a drawn list unfolds in; the ones it opened with do not", async () => {
  const { act } = await import("react")
  const { createRoot } = await import("react-dom/client")
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => root.render(<WorkList steps={STEPS} />))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    const steps = container.querySelector('section[aria-label="Steps"]')
    assert.ok(steps, "the steps are drawn")
    assert.equal(steps.closest(".m-arrive"), null, "a group drawn with its list stands still")
    await act(async () => root.render(<WorkList steps={STEPS} changes={CHANGES} />))
    const changes = container.querySelector('section[aria-label="Changes"]')
    assert.ok(changes?.closest(".m-arrive"), "a group that comes later unfolds into place")
    assert.equal(
      container.querySelector('section[aria-label="Steps"]')?.closest(".m-arrive"),
      null,
      "the group already there is left as it was",
    )
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
