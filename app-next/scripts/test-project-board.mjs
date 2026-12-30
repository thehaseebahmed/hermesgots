/** The Projects board: what the host answers, and which lane each session and issue lands in. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  boardOf,
  cloningOf,
  coinOf,
  dayWords,
  flowOfBoard,
  groupPrs,
  lastLineOf,
  monthYearOf,
  newestFiles,
  projectOrder,
  projectsIn,
  prsBatchIn,
  readyIssuesIn,
  reposOf,
  sessionRepos,
  usageIn,
  usageShares,
} from "../src/lib/project-board.ts"

const NOW = new Date(2026, 11, 15, 18, 0).getTime()
const DAY = 86_400_000
const when = (at) => dayWords(at, NOW)

const session = (over = {}) => ({
  id: "s1",
  title: "Smoother drawer",
  at: NOW - 60_000,
  running: false,
  helpers: 0,
  prs: [],
  ...over,
})
const pr = (over = {}) => ({
  repo: "o/r",
  number: 212,
  title: "",
  state: "open",
  checks: "success",
  url: "https://github.com/o/r/pull/212",
  ...over,
})

test("an answer with no list is a failed read, and records it can't read are left out", () => {
  assert.throws(() => projectsIn({}))
  const projects = projectsIn({
    projects: [
      {
        id: "p",
        name: "Gots",
        created_at: 10,
        pinned_at: 20,
        folders: [{ path: "/x/r", git: true, repo: "o/r", branch: "main" }],
      },
      { id: 4 },
    ],
  })
  assert.equal(projects.length, 1)
  assert.equal(projects[0].createdAt, 10_000)
  assert.equal(projects[0].pinnedAt, 20_000)
  assert.deepEqual(reposOf(projects[0]), [["o/r", "main"]])
})

test("a host that shares projects reports which agents each one is attached to", () => {
  const [shared, old, partial] = projectsIn({
    projects: [
      { id: "p", name: "Gots", folders: [], agents: ["default", "scout"] },
      { id: "o", name: "Old", folders: [] },
      { id: "q", name: "Mixed", folders: [], agents: ["scout", 4, null] },
    ],
  })
  assert.deepEqual(shared.agents, ["default", "scout"])
  assert.equal(old.agents, undefined, "an older host names no agents")
  assert.deepEqual(partial.agents, ["scout"], "only profile names are read")
})

test("a board card carries the bot whose session it is", () => {
  const board = boardOf({
    sessions: [
      session({ id: "a", bot: "p1", wait: { kind: "question", text: "Which branch?" } }),
      session({ id: "b", bot: "p2", running: true }),
    ],
    now: NOW,
    when,
    botName: "Hermes",
  })
  assert.equal(board.needs.find((c) => c.id === "a")?.who, "p1")
  assert.equal(board.working.find((c) => c.id === "b")?.who, "p2")
  assert.ok(
    board.todo.every((c) => c.who === undefined),
    "issue cards carry no bot coin",
  )
})

test("pinned projects come first, then the most recently worked on", () => {
  const p = (id, over) => ({
    id,
    name: id,
    description: null,
    createdAt: 1,
    status: "ready",
    archived: false,
    folders: [],
    ...over,
  })
  const order = [
    p("old", { lastActiveAt: 5 }),
    p("pin", { pinnedAt: 1 }),
    p("new", { lastActiveAt: 9 }),
  ]
    .sort(projectOrder)
    .map((x) => x.id)
  assert.deepEqual(order, ["pin", "new", "old"])
})

test("a cloning project says how far along it is", () => {
  const cloning = cloningOf({
    id: "c",
    name: "c",
    description: null,
    createdAt: 1,
    status: "cloning",
    archived: false,
    folders: [
      { path: "a", git: true, repo: "o/a", branch: null, label: null, status: "done" },
      { path: "b", git: true, repo: "o/b", branch: null, label: null, status: "cloning" },
    ],
  })
  assert.equal(cloning.words, "Cloning 2 of 2 repositories")
  assert.equal(cloning.part, 50)
})

test("a coin is the same every time for one project", () => {
  assert.deepEqual(coinOf("gots"), coinOf("gots"))
  const { hue, lobes, phase } = coinOf("gots")
  assert.ok(hue >= 0 && hue < 360 && lobes >= 5 && lobes <= 9 && phase >= 0 && phase < 1)
})

test("a waiting session needs you, with the button its wait asks for", () => {
  const board = boardOf({
    sessions: [session({ wait: { kind: "plan", text: "Plan ready for review" } })],
    now: NOW,
    when,
    botName: "Hermes",
  })
  assert.equal(board.needs.length, 1)
  assert.deepEqual(board.needs[0].acts, [{ id: "plan", t: "Read the plan" }])
})

test("a pull request whose checks passed opens on GitHub and the board carries no Merge act", () => {
  const board = boardOf({
    sessions: [session({ prs: [pr()] })],
    now: NOW,
    when,
    botName: "Hermes",
  })
  assert.equal(board.needs[0].sub, "#212 checks passed")
  assert.deepEqual(
    board.needs[0].acts.map((a) => a.id),
    ["github"],
  )
  assert.ok(
    !board.needs.some((c) => c.acts?.some((a) => a.id === "merge" || a.t === "Merge")),
    "no card offers Merge",
  )
})

test("failed checks need you; a draft's don't", () => {
  const failed = boardOf({
    sessions: [session({ prs: [pr({ checks: "failure" })] })],
    now: NOW,
    when,
    botName: "Hermes",
  })
  assert.equal(failed.needs[0].sub, "Checks failed on #212")
  const draft = boardOf({
    sessions: [session({ prs: [pr({ state: "draft", checks: "failure" })] })],
    now: NOW,
    when,
    botName: "Hermes",
  })
  assert.equal(draft.needs.length, 0)
  assert.equal(draft.working[0].faded, true)
})

test("running sessions work, resting ones fade under them, merged ones are done this week only", () => {
  const board = boardOf({
    sessions: [
      session({ id: "rest", at: NOW - DAY }),
      session({ id: "run", running: true, helpers: 2 }),
      session({ id: "merged", prs: [pr({ state: "merged", mergedAt: NOW - 2 * DAY })] }),
      session({ id: "old", prs: [pr({ state: "merged", mergedAt: NOW - 9 * DAY })] }),
    ],
    now: NOW,
    when,
    botName: "Hermes",
  })
  assert.deepEqual(
    board.working.map((c) => c.id),
    ["run", "rest"],
  )
  assert.equal(board.working[0].sub, "Working · 2 sub-agents")
  assert.equal(board.working[1].sub, "Resting since yesterday")
  assert.deepEqual(
    board.done.map((c) => c.id),
    ["merged"],
  )
  assert.match(board.done[0].sub, /^Merged #212 on /)
})

test("issues ready for the bot are to-dos, and blocked ones say what they wait on", () => {
  const issues = readyIssuesIn({
    ready: [{ repo: "o/r", number: 231, title: "Dark mode", url: "u" }],
    blocked: [{ repo: "o/r", number: 233, title: "Offline", blockers: [{ number: 229 }] }],
  })
  const board = boardOf({
    sessions: [],
    issues,
    now: NOW,
    when,
    botName: "Hermes",
  })
  assert.equal(board.todo[0].sub, "Ready for Hermes")
  assert.equal(board.todo[1].sub, "Waits on #229")
  assert.equal(board.todo[1].blocked, true)
  assert.throws(() => readyIssuesIn({}))
})

test("a card's pills count what needs you, works and is left; resting only when nothing else is", () => {
  const busy = boardOf({
    sessions: [
      session({ id: "a", running: true }),
      session({ id: "b", wait: { kind: "question", text: "x" } }),
    ],
    now: NOW,
    when,
    botName: "Hermes",
  })
  assert.deepEqual(flowOfBoard(busy), [
    ["needs", 1],
    ["working", 1],
  ])
  const quiet = boardOf({
    sessions: [session()],
    now: NOW,
    when,
    botName: "Hermes",
  })
  assert.deepEqual(flowOfBoard(quiet), [["rest", 1]])
})

test("the card's last line is the newest news, else when it was last worked on", () => {
  const project = {
    id: "p",
    name: "p",
    description: null,
    createdAt: NOW - 5 * DAY,
    lastActiveAt: NOW - DAY,
    status: "ready",
    archived: false,
    folders: [],
  }
  assert.deepEqual(lastLineOf(project, undefined, NOW), {
    last: "Last worked",
    lastTime: { short: "1d ago", full: "1 day ago", at: NOW - DAY },
  })
  const board = boardOf({
    sessions: [session({ prs: [pr()] })],
    now: NOW,
    when,
    botName: "Hermes",
  })
  assert.deepEqual(lastLineOf(project, board, NOW), {
    last: "Latest: Smoother drawer · #212 checks passed",
    lastTime: { short: "1m ago", full: "1 minute ago", at: NOW - 60_000 },
  })
  const running = boardOf({
    sessions: [session({ running: true, at: NOW - 6 * 60_000 })],
    now: NOW,
    when,
    botName: "Hermes",
  })
  assert.equal(running.working[0].at, NOW, "working sorts at now")
  assert.deepEqual(
    lastLineOf(project, running, NOW).lastTime,
    {
      short: "6m ago",
      full: "6 minutes ago",
      at: NOW - 6 * 60_000,
    },
    "activity age comes from the actual change, not the lane's ordering clock",
  )
  assert.deepEqual(lastLineOf({ ...project, archived: true }, board, NOW), { last: "Archived" })
  assert.deepEqual(
    lastLineOf({ ...project, status: "failed", error: "Clone failed" }, board, NOW),
    {
      last: "Clone failed",
    },
  )
})

test("pull requests by session, usage shares that add up, and Made lately newest first", () => {
  const prs = prsBatchIn({
    prs: { s1: [{ number: 1, state: "merged", merged_at: 5 }, { number: "x" }] },
  })
  assert.equal(prs.s1.length, 1)
  assert.equal(prs.s1[0].mergedAt, 5000)
  const usage = usageIn({
    sessions: 2,
    input_tokens: 41,
    output_tokens: 9,
    cache_write_tokens: 12,
    cache_read_tokens: 38,
    cost_usd: 1.5,
    threads: [
      { id: "a", title: "A", models: [{ cost_usd: 1 }] },
      { id: "b", models: [{ cost_usd: 0.5 }] },
    ],
  })
  assert.equal(
    usageShares(usage).reduce((n, [, v]) => n + v, 0),
    100,
  )
  assert.deepEqual(
    usage.biggest.map((b) => b.id),
    ["a", "b"],
  )
  const files = newestFiles(
    [
      {
        name: "f",
        files: [
          { name: "a", path: "a", at: 1 },
          { name: "c", path: "c", at: 3 },
        ],
      },
      { name: "g", files: [{ name: "b", path: "b", at: 2 }] },
    ],
    2,
  )
  assert.deepEqual(
    files.map((f) => f.name),
    ["c", "b"],
  )
})

test("a start's repositories are the project's git folders not being removed, each with its path", () => {
  const [project] = projectsIn({
    projects: [
      {
        id: "p",
        name: "Gots",
        created_at: 10,
        folders: [
          { path: "/w/hermesgots", git: true, repo: "gotsfather/hermesgots", branch: "main" },
          { path: "/w/notes", git: false, label: "Notes" },
          { path: "/w/website", git: true, label: "Website", branch: "main" },
          { path: "/w/old", git: true, repo: "gotsfather/old", status: "removing" },
        ],
      },
    ],
  })
  assert.deepEqual(sessionRepos(project), [
    { name: "gotsfather/hermesgots", path: "/w/hermesgots" },
    { name: "Website", path: "/w/website" },
  ])
  const [folderOnly] = projectsIn({
    projects: [{ id: "p", name: "Gots", folders: [{ path: "/w/notes", git: false }] }],
  })
  assert.deepEqual(sessionRepos(folderOnly), [], "a project with no git folder has no repositories")
})

test("a card says when it last moved and marks finished work done, while issues carry no stamp", () => {
  const board = boardOf({
    sessions: [
      session({ id: "wait", wait: { kind: "plan", text: "Plan ready" } }),
      session({ id: "run", at: NOW - DAY, running: true }),
      session({ id: "merged", prs: [pr({ state: "merged", mergedAt: NOW - 2 * DAY })] }),
    ],
    issues: { ready: [{ repo: "o/r", number: 231, title: "Dark mode", url: "u", blockers: [] }], blocked: [] },
    now: NOW,
    when,
    botName: "Hermes",
  })
  assert.equal(board.needs[0].stamp, "Updated Dec 2026")
  assert.equal(board.working[0].stamp, `Updated ${monthYearOf(NOW - DAY)}`)
  assert.equal(board.done[0].done, true)
  assert.equal(board.done[0].stamp, `Updated ${monthYearOf(NOW - 2 * DAY)}`)
  assert.equal(board.todo[0].stamp, undefined, "an issue has no timestamp to invent")
  assert.ok(!board.needs.some((c) => c.done), "only finished cards are done")
})

test("a card carries its issue number, labels, task progress, last update and pull requests", () => {
  assert.equal(monthYearOf(new Date(2024, 10, 5).getTime()), "Nov 2024")
  const issues = readyIssuesIn({
    ready: [
      {
        repo: "o/r",
        number: 231,
        title: "Dark mode",
        url: "u",
        labels: ["bug", "app-next", "needs design", "extra"],
        label_colors: { bug: "d73a4a", "app-next": "1d9" },
        updated_at: "2024-11-05T12:00:00Z",
        tasks: { done: 1, total: 3 },
        blockers: [],
      },
    ],
    blocked: [],
  })
  assert.deepEqual(issues.ready[0].labels, ["bug", "app-next", "needs design", "extra"])
  assert.deepEqual(issues.ready[0].labelColors, { bug: "d73a4a", "app-next": "1d9" })
  assert.deepEqual(issues.ready[0].tasks, { done: 1, total: 3 })
  assert.equal(monthYearOf(issues.ready[0].updatedAt), "Nov 2024")
  const board = boardOf({
    sessions: [
      session({
        id: "s1",
        bot: "p1",
        issueNumber: 265,
        labels: ["ready-for-agent", "enhancement"],
        labelColors: { enhancement: "a2eeef" },
        tasks: { done: 2, total: 4 },
        prs: [pr({ number: 212 })],
        wait: { kind: "plan", text: "Plan ready" },
      }),
    ],
    issues: {
      ready: [
        {
          repo: "o/r",
          number: 231,
          title: "Dark mode",
          url: "u",
          labels: ["bug"],
          labelColors: { bug: "d73a4a" },
          updatedAt: new Date(2024, 10, 5).getTime(),
          tasks: { done: 1, total: 3 },
          blockers: [],
        },
      ],
      blocked: [],
    },
    now: NOW,
    when,
    botName: "Hermes",
  })
  assert.equal(board.needs[0].issueNumber, 265)
  assert.deepEqual(board.needs[0].labels, ["ready-for-agent", "enhancement"])
  assert.deepEqual(board.needs[0].labelColors, { enhancement: "a2eeef" })
  assert.deepEqual(board.needs[0].tasks, { done: 2, total: 4 })
  assert.equal(board.needs[0].prs?.[0].number, 212)
  assert.equal(board.todo[0].issueNumber, 231)
  assert.deepEqual(board.todo[0].labels, ["bug"])
  assert.deepEqual(board.todo[0].labelColors, { bug: "d73a4a" })
  assert.deepEqual(board.todo[0].tasks, { done: 1, total: 3 })
  assert.equal(board.todo[0].stamp, "Updated Nov 2024")
})

test("a card's PRs group in the sheet as Checks Failing, Ready, Draft, Done", () => {
  const grouped = groupPrs([
    pr({ number: 5, state: "merged" }),
    pr({ number: 4, state: "closed" }),
    pr({ number: 3, state: "draft", checks: "success" }),
    pr({ number: 9, state: "open", checks: "pending" }),
    pr({ number: 2, state: "open", checks: "failure" }),
    pr({ number: 1, state: "open", checks: "success" }),
  ])
  assert.deepEqual(
    grouped.map((group) => group.label),
    ["Checks Failing", "Ready", "Draft", "Done"],
  )
  assert.deepEqual(
    grouped.map((group) => group.prs.map((one) => one.number)),
    [[2], [1], [3, 9], [5, 4]],
  )
})
