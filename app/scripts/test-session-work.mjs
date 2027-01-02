/** Code: a session's mode, workspace, close and changes, and which band each session lands in. */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import {
  changesByFile,
  changesOf,
  closeIn,
  codeBoardOf,
  codeLead,
  codeLine,
  fileKindOf,
  MODE_LINES,
  MODE_WORDS,
  modeOf,
  needWords,
  nextMode,
  PLAN_HINT,
  planApprovalMessage,
  prHeading,
  prLine,
  prOrder,
  prRows,
  RESTING_MS,
  sessionPr,
  sessionProgress,
  shortPath,
  startReposOf,
  startsCode,
  workspaceIn,
} from "../src/lib/session-work.ts"

const pr = (number, state, checks = null) => ({
  repo: "gotsfather/hermesgots",
  number,
  title: `PR ${number}`,
  state,
  checks,
  url: `https://github.com/thehaseebahmed/hermesgots/pull/${number}`,
})

const NOW = 100 * 86_400_000

const session = (id, extra = {}) => ({
  id,
  session: `s-${id}`,
  title: `Title ${id}`,
  project: "Gots",
  at: NOW - 1000,
  running: false,
  helpers: 0,
  prs: [],
  ...extra,
})

test("a stored mode: an older build's theseus is Auto, nothing stored is Auto, an unknown name is Accept edits", () => {
  assert.equal(modeOf("theseus"), "auto")
  assert.equal(modeOf(undefined), "auto")
  assert.equal(modeOf("plan"), "plan")
  assert.equal(modeOf("default"), "accept_edits")
  assert.equal(nextMode("plan"), "accept_edits")
  assert.equal(nextMode("accept_edits"), "auto")
  assert.equal(nextMode("auto"), "plan")
})

test("the mode words and the lines under the Mode switch are exact", () => {
  assert.deepEqual(MODE_WORDS, { plan: "Plan", accept_edits: "Accept edits", auto: "Auto" })
  assert.deepEqual(MODE_LINES, {
    plan: "Plans first, then waits for your OK.",
    accept_edits: "Makes changes, and asks before running commands.",
    auto: "Makes changes and runs commands without asking.",
  })
})

test("Code starts a session only where the host lists its projects and session workspaces", () => {
  // A Gots CLI host's list, which once left `sessions` out and so drew no composer at all.
  const cli = ["sync_host", "chats", "draft_text", "projects", "sessions", "closes", "skills"]
  assert.equal(startsCode(cli), true)
  assert.equal(startsCode(["projects", "prs_batch", "sessions", "todos"]), true)
  assert.equal(startsCode(["projects", "closes"]), false, "no workspace routes, no start")
  assert.equal(startsCode(["sessions"]), false, "no projects, nothing to start in")
  assert.equal(startsCode(undefined), false, "a host not yet read starts nothing")
})

test("a workspace answer: its repos and mode, and nothing for another session's record", () => {
  const body = {
    workspace: {
      session_id: "s1",
      project_id: "gots",
      branch: "gots/drawer",
      repos: [{ name: "gotsfather/hermesgots" }, { branch: "x" }],
      mode: "plan",
      plan_pending: true,
      plan_file: "plans/drawer.md",
    },
    instructions: "Work in /w",
  }
  const ws = workspaceIn(body, "s1")
  assert.deepEqual(ws?.repos, [{ name: "gotsfather/hermesgots", branch: "gots/drawer" }])
  assert.equal(ws?.mode, "plan")
  assert.equal(ws?.planPending, true)
  assert.equal(ws?.planFile, "plans/drawer.md")
  assert.equal(ws?.instructions, "Work in /w")
  assert.equal(ws?.blocked, null)
  assert.equal(workspaceIn(body, "s2"), null, "a stale record is not this session's")
  assert.equal(workspaceIn({}, "s1"), null)
})

test("Start under a plan names the saved plan, or just goes ahead", () => {
  assert.equal(planApprovalMessage(null), "Go ahead with the plan.")
  assert.match(planApprovalMessage("plans/a.md"), /^Go ahead with the plan in `plans\/a\.md`\./)
})

test("a close's answer counts the kept worktrees", () => {
  assert.deepEqual(closeIn({ state: "done", kept: ["a", "b"] }), {
    state: "done",
    kept: 2,
    error: null,
  })
  assert.equal(closeIn({ state: "weird" }).state, "none")
  assert.equal(closeIn({ state: "failed", error: "busy" }).error, "busy")
  // The host records a close that couldn't finish as done, with its error.
  assert.equal(closeIn({ state: "done", error: "a branch wouldn't go" }).state, "failed")
  assert.equal(closeIn({ state: "closing", kept: [] }).state, "closing")
})

test("changes: a write's lines and a patch's diff, summed per file, most changed first", () => {
  const turns = [
    {
      parts: [
        {
          kind: "tools",
          calls: [
            { name: "write_file", arguments: JSON.stringify({ path: "a.ts", content: "1\n2\n" }) },
            {
              name: "patch",
              arguments: JSON.stringify({ path: "b.ts" }),
              result: JSON.stringify({ diff: "--- b\n+++ b\n+x\n+y\n+z\n-w" }),
            },
            { name: "read_file", arguments: JSON.stringify({ path: "c.ts" }) },
          ],
        },
        { kind: "text" },
      ],
    },
    {
      parts: [
        {
          kind: "tools",
          calls: [
            {
              name: "patch",
              arguments: JSON.stringify({ path: "a.ts" }),
              result: JSON.stringify({ diff: "+q" }),
            },
            { name: "write_file", arguments: "not json" },
            {
              name: "write_file",
              arguments: JSON.stringify({ path: "d.ts", content: "never\nwritten" }),
              result: JSON.stringify({ success: false, error: "permission denied" }),
            },
          ],
        },
      ],
    },
  ]
  const changes = changesOf(turns)
  assert.deepEqual(
    changes.map(({ path, add, rem }) => ({ path, add, rem })),
    [
      { path: "b.ts", add: 3, rem: 1 },
      { path: "a.ts", add: 3, rem: 0 },
    ],
  )
  assert.equal(changes[1].calls.length, 2, "a file keeps each edit that changed it, oldest first")
  assert.equal(changes[1].calls[1].name, "patch")
  assert.ok(!changes.some((c) => c.path === "d.ts"), "a write that failed changed nothing")
  assert.equal(shortPath("/app/src/lib/x.ts"), "lib/x.ts")
})

test("the board: a wait needs you, work runs, a green PR is ready, the rest rest", () => {
  const sessions = [
    session("wait", { wait: { kind: "question", count: 2 }, running: true }),
    session("run", { running: true, branch: "gots/run" }),
    session("help", { helpers: 1 }),
    session("failed", { prs: [pr(3, "open", "failure")] }),
    session("green", { prs: [pr(4, "open", "success")], branch: "feat/green" }),
    session("nochecks", { prs: [pr(5, "open")] }),
    session("draft", { prs: [pr(6, "draft", "success")] }),
    session("old", { at: NOW - RESTING_MS - 1 }),
    session("done", { resolvedAt: NOW - 5, branch: "feat/done" }),
    session("donelong", { resolvedAt: NOW - RESTING_MS - 1 }),
  ]
  const board = codeBoardOf(sessions, NOW)
  const ids = (cards) => cards.map((c) => c.id)
  assert.deepEqual(ids(board.needs), ["wait", "failed"])
  assert.deepEqual(ids(board.working), ["run", "help"])
  assert.deepEqual(ids(board.ready), ["green", "nochecks"])
  assert.deepEqual(ids(board.resting), ["draft"])
  assert.deepEqual(ids(board.resolved), ["done", "donelong"])
  assert.equal(codeLine("Gots", "gots/run"), "Gots - gots/run")
  assert.equal(codeLine("Gots"), "Gots")
  assert.equal(board.working[0].where, "Gots - gots/run")
  assert.equal(board.ready[0].where, "Gots - feat/green")
  assert.equal(board.ready[1].where, "Gots")
  assert.equal(board.resolved[0].where, "Gots - feat/done")
  assert.equal("sub" in board.ready[0], false, "a card carries no old status line")
  assert.deepEqual(codeLead(board), { needs: 2, working: 2 })
})

test("a session with a background job works and says so", () => {
  const board = codeBoardOf([session("dev", { jobs: 1 }), session("still", { branch: "gots/idle" })], NOW)
  assert.deepEqual(board.working.map((card) => card.id), ["dev"])
  assert.equal(board.working[0].jobs, 1)
  assert.equal(board.resting.find((card) => card.id === "dev"), undefined)
  assert.equal(board.resting.find((card) => card.id === "still").where, "Gots - gots/idle")
  const progress = sessionProgress({ work: true, jobs: 2 })
  assert.equal(progress.line, "2 jobs running")
  assert.equal(progress.spin, true)
  assert.equal(
    sessionProgress({ work: true, jobs: 1, items: [{ content: "a", status: "completed" }] }).line,
    "1 job running",
  )
})

test("a Needs you card says what the session wants", () => {
  const board = codeBoardOf(
    [
      session("a", { wait: { kind: "approval", command: "rm -rf build" } }),
      session("b", { wait: { kind: "plan" } }),
      session("c", { wait: { kind: "question", count: 1 } }),
      session("d", { wait: { kind: "stalled", reason: "Out of credit" } }),
      session("e", { prs: [pr(9, "open", "failure")] }),
    ],
    NOW,
  )
  assert.deepEqual(board.needs.map(needWords).sort(), [
    "Approve rm -rf build",
    "Awaiting your answer",
    "Checks failed on #9",
    "Out of credit",
    "Plan ready for review",
  ])
})

test("a session's pull request: a failed one first, then a green one, then the newest open", () => {
  assert.equal(sessionPr([pr(1, "open", "success"), pr(2, "open", "failure")])?.number, 2)
  assert.equal(sessionPr([pr(1, "draft"), pr(2, "open", "success")])?.number, 2)
  assert.equal(sessionPr([pr(1, "draft"), pr(4, "draft"), pr(9, "merged")])?.number, 4)
  assert.equal(sessionPr([pr(1, "closed"), pr(2, "merged")])?.number, 2)
  assert.equal(sessionPr([]), undefined)
  assert.deepEqual(prLine(pr(1, "merged")), { words: "merged", tone: "muted" })
  assert.deepEqual(prLine(pr(1, "open", "failure")), { words: "checks failed", tone: "danger" })
  assert.deepEqual(prLine(pr(1, "open", "pending")), { words: "checks running", tone: "muted" })
  assert.deepEqual(prLine(pr(1, "open", "success")), { words: "checks passed", tone: "green" })
  assert.deepEqual(prLine(pr(1, "open")), { words: "checks passed", tone: "green" })
})

test("pull requests order failed first, open and draft newest first, merged and closed last", () => {
  const list = [
    pr(5, "merged"),
    pr(2, "open", "success"),
    pr(9, "closed"),
    pr(4, "draft"),
    pr(7, "open", "failure"),
    pr(6, "open"),
    pr(8, "open", "failure"),
  ]
  assert.deepEqual(
    prOrder(list).map((p) => p.number),
    [8, 7, 6, 4, 2, 9, 5],
  )
})

test("finished pull requests fold only when live ones are beside them", () => {
  const live = prRows([pr(5, "merged"), pr(2, "open", "success")])
  assert.deepEqual(
    live.rows.map((p) => p.number),
    [2],
  )
  assert.deepEqual(
    live.folded.map((p) => p.number),
    [5],
  )
  const allDone = prRows([pr(9, "closed"), pr(5, "merged")])
  assert.deepEqual(
    allDone.rows.map((p) => p.number),
    [9, 5],
  )
  assert.deepEqual(allDone.folded, [])
  const draft = prRows([pr(4, "draft"), pr(5, "merged")])
  assert.deepEqual(
    draft.rows.map((p) => p.number),
    [4],
  )
  assert.equal(draft.folded.length, 1)
})

test("a session's pull request heading is singular for one and counts open or draft ones", () => {
  assert.deepEqual(prHeading([pr(2, "open", "success")]), {
    name: "Pull request",
    note: "1 open",
  })
  assert.deepEqual(prHeading([pr(2, "open", "success"), pr(3, "merged")]), {
    name: "Pull requests",
    note: "1 open",
  })
  assert.deepEqual(prHeading([pr(3, "merged")]), { name: "Pull request" })
})

test("changed files sort by file name alphabetically, the path breaking a tie", () => {
  const changes = [
    { path: "app/src/components/drawer.tsx", add: 96, rem: 22 },
    { path: "app/src/lib/spring.ts", add: 41, rem: 0 },
    { path: "app/src/components/drawer.test.tsx", add: 28, rem: 4 },
    { path: "android/app/src/main/MainActivity.kt", add: 9, rem: 11 },
    { path: "app/src/index.css", add: 2, rem: 4 },
    { path: "CHANGELOG.md", add: 6, rem: 0 },
    { path: "app/src/other/drawer.tsx", add: 1, rem: 0 },
  ]
  assert.deepEqual(
    changesByFile(changes).map((f) => f.path),
    [
      "CHANGELOG.md",
      "app/src/components/drawer.test.tsx",
      "app/src/components/drawer.tsx",
      "app/src/other/drawer.tsx",
      "app/src/index.css",
      "android/app/src/main/MainActivity.kt",
      "app/src/lib/spring.ts",
    ],
  )
})

test("a changed file's icon kind comes from its extension, with a plain file elsewhere", () => {
  assert.equal(fileKindOf("app/src/components/drawer.tsx"), "code")
  assert.equal(fileKindOf("app/src/index.css"), "code")
  assert.equal(fileKindOf("package.json"), "json")
  assert.equal(fileKindOf("CHANGELOG.md"), "text")
  assert.equal(fileKindOf("assets/logo.png"), "image")
  assert.equal(fileKindOf("demo.mp4"), "video")
  assert.equal(fileKindOf("voice.mp3"), "audio")
  assert.equal(fileKindOf("bundle.zip"), "archive")
  assert.equal(fileKindOf("data.csv"), "sheet")
  assert.equal(fileKindOf("docker-compose.yml"), "config")
  assert.equal(fileKindOf(".env"), "file")
  assert.equal(fileKindOf("Makefile"), "file")
})

test("the plan hint is the plugin's own line, word for word", () => {
  const source = readFileSync(new URL("../../plugin/prompt_builder.py", import.meta.url), "utf8")
  const block = /^PLAN_HINT = \(\n([\s\S]*?)\n\)/m.exec(source)
  assert.ok(block, "prompt_builder.py still sets PLAN_HINT")
  const plugin = [...block[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]).join("")
  assert.equal(PLAN_HINT, plugin)
})

const step = (content, status) => ({ content, status })
const seven = [
  step("Read the plan", "completed"),
  step("Open the drawer", "completed"),
  step("Measure the open", "completed"),
  step("Keep the list still", "completed"),
  step("Update the changelog", "completed"),
  step("Compare the cover", "in_progress"),
  step("Write the notes", "pending"),
]

test("session progress: the in-progress step fills the ring, the cancelled step is left out", () => {
  assert.deepEqual(
    sessionProgress({ busy: true, items: [...seven, step("Dropped", "cancelled")] }),
    {
      frac: 5 / 7,
      spin: false,
      line: "5 of 7 · Compare the cover",
      tone: "muted",
      dot: null,
    },
  )
})

test("session progress: with no step in progress, the next pending step is named", () => {
  const items = [
    step("One", "completed"),
    step("Two", "completed"),
    step("Three", "pending"),
    step("Four", "pending"),
  ]
  assert.equal(sessionProgress({ busy: true, items }).line, "2 of 4 · Three")
})

test("session progress: busy with no to-dos turns a quarter arc and says Working", () => {
  assert.deepEqual(sessionProgress({ busy: true, items: [] }), {
    frac: null,
    spin: true,
    line: "Working",
    tone: "muted",
    dot: null,
  })
})

test("session progress: waiting for you keeps the count or an empty ring", () => {
  assert.deepEqual(sessionProgress({ waiting: true, items: seven, busy: true }), {
    frac: 5 / 7,
    spin: false,
    line: "Waiting for you",
    tone: "info",
    dot: null,
  })
  assert.deepEqual(sessionProgress({ waiting: true, items: [] }), {
    frac: null,
    spin: false,
    line: "Waiting for you",
    tone: "info",
    dot: null,
  })
})

test("session progress: all done, checks running, passed, failed, more than one, draft and merged", () => {
  const done = seven.slice(0, 5).map((item) => ({ ...item, status: "completed" }))
  assert.deepEqual(sessionProgress({ items: done }), {
    frac: 1,
    spin: false,
    line: "All 5 done",
    tone: "muted",
    dot: null,
  })
  assert.deepEqual(sessionProgress({ items: [], prs: [pr(212, "open", "pending")] }), {
    frac: 1,
    spin: false,
    line: "#212 checks running",
    tone: "muted",
    dot: null,
  })
  assert.deepEqual(sessionProgress({ items: seven, prs: [pr(212, "open", "success")] }), {
    frac: 5 / 7,
    spin: false,
    line: "#212 checks passed",
    tone: "green",
    dot: "green",
  })
  assert.deepEqual(sessionProgress({ items: [], prs: [pr(212, "open", "failure")] }), {
    frac: 1,
    spin: false,
    line: "#212 checks failed",
    tone: "danger",
    dot: "red",
  })
  assert.deepEqual(
    sessionProgress({
      items: [],
      prs: [pr(212, "open", "success"), pr(213, "open", "pending")],
    }),
    {
      frac: 1,
      spin: false,
      line: "#212 checks passed +1",
      tone: "green",
      dot: "green",
    },
  )
  assert.deepEqual(sessionProgress({ items: [], prs: [pr(212, "draft", "success")] }), {
    frac: 1,
    spin: false,
    line: "#212 draft",
    tone: "muted",
    dot: null,
  })
  assert.deepEqual(sessionProgress({ items: [], prs: [pr(212, "merged")] }), {
    frac: 1,
    spin: false,
    line: "#212 merged",
    tone: "muted",
    dot: null,
  })
})

test("session progress: the priority order and nothing to show", () => {
  // Waiting beats checks failed.
  assert.equal(
    sessionProgress({ waiting: true, items: seven, prs: [pr(212, "open", "failure")] }).line,
    "Waiting for you",
  )
  // Merged always shows a full ring, even with steps left.
  assert.equal(sessionProgress({ items: seven, prs: [pr(212, "merged")] }).frac, 1)
  // More than one open pull request appends the rest, muted, to the line in every state.
  const two = [pr(1, "open", "failure"), pr(2, "open", "success")]
  assert.equal(sessionProgress({ items: [], prs: two }).line, "#1 checks failed +1")
  assert.equal(sessionProgress({ waiting: true, items: seven, prs: two }).line, "Waiting for you +1")
  const running = [pr(1, "open", "success"), pr(2, "open", "pending")]
  assert.equal(
    sessionProgress({ busy: true, items: seven, prs: running }).line,
    "5 of 7 · Compare the cover +1",
  )
  // Checks failed beats working on steps.
  assert.equal(
    sessionProgress({ busy: true, items: seven, prs: [pr(212, "open", "failure")] }).line,
    "#212 checks failed",
  )
  // Working on steps beats a passing pull request, which still wears its green dot.
  const steps = sessionProgress({ busy: true, items: seven, prs: [pr(212, "open", "success")] })
  assert.equal(steps.line, "5 of 7 · Compare the cover")
  assert.equal(steps.dot, "green")
  // The pull request beats all done.
  const done = seven.slice(0, 5).map((item) => ({ ...item, status: "completed" }))
  assert.equal(
    sessionProgress({ items: done, prs: [pr(212, "open", "pending")] }).line,
    "#212 checks running",
  )
  // Resolved or empty is null.
  assert.equal(sessionProgress({ resolved: true, busy: true, items: seven }), null)
  assert.equal(sessionProgress({ items: [], busy: false, prs: [] }), null)
  // Work that is not steps still has a pill to open the work sheet.
  assert.ok(sessionProgress({ work: true }))
})

test("a session's chosen repositories are the paths its conversation keeps, and nothing else is a list", () => {
  assert.deepEqual(startReposOf({ startRepos: ["/w/hermesgots", "/w/website"] }), [
    "/w/hermesgots",
    "/w/website",
  ])
  assert.equal(startReposOf({}), undefined, "a record with no list asks for every repository")
  assert.equal(startReposOf({ startRepos: "hermesgots" }), undefined)
  assert.equal(startReposOf({ startRepos: [1] }), undefined, "a list that is not paths is no list")
})
