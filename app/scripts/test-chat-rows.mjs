// The redesign's chat rows, drawn from a thread's turns: what each kind of part becomes.
import assert from "node:assert/strict"
import test from "node:test"

import {
  chatRows,
  dayLabel,
  settledWork,
  titleOf,
  withWork,
  wordsOf,
} from "../src/chat-next/rows.ts"

const NOW = new Date(2026, 11, 15, 12).getTime()
const turn = (fields) => ({ user: "", parts: [], done: true, delivered: [], ...fields })

test("a question and its answer draw a bubble, a day line and the bot's words", () => {
  const rows = chatRows({
    turns: [turn({ user: "Is it on?", at: NOW, parts: [{ kind: "text", text: "Yes." }] })],
    now: NOW,
  })
  assert.deepEqual(
    rows.map((row) => [row.k, row.t]),
    [
      ["day", "Today"],
      ["me", "Is it on?"],
      ["bot", "Yes."],
    ],
  )
})

test("a stretch of calls is one work block, titled by its kinds, each call showing what it ran", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Check the log",
        parts: [
          {
            kind: "tools",
            calls: [
              {
                id: "1",
                name: "terminal",
                arguments: '{"command":"tail -n 40 app.log"}',
                result: '{"output":"ok","exit_code":0}',
              },
              {
                id: "2",
                name: "read_file",
                arguments: '{"path":"/var/log/app.log"}',
                result: "{}",
              },
            ],
          },
          { kind: "text", text: "All quiet." },
        ],
      }),
    ],
  })
  const work = rows.find((row) => row.k === "work")
  assert.equal(work.title, "Ran a command, read a file")
  assert.equal(work.done, true)
  assert.deepEqual(work.steps, [
    { kind: "command", t: "Ran a command", input: "tail -n 40 app.log", output: ["ok"], exit: 0 },
    { kind: "read", t: "Read app.log", input: "/var/log/app.log" },
  ])
})

test("a call with no result in the turn being written is still running", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Go",
        done: false,
        parts: [{ kind: "tools", calls: [{ id: "1", name: "terminal", label: "ls" }] }],
      }),
    ],
    running: true,
  })
  const work = rows.find((row) => row.k === "work")
  assert.equal(work.done, false)
  assert.equal(work.title, "Running a command")
})

test("every message carries when it was sent, and the reply's end carries its own words to thread", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Send me the chart",
        at: NOW - 5 * 60_000,
        parts: [
          { kind: "text", text: "Here it is.", at: NOW - 4 * 60_000 },
          { kind: "tools", calls: [{ id: "1", name: "terminal", label: "ls files" }] },
          {
            kind: "text",
            text: "It took a moment.\n\nMEDIA:/opt/data/files/chart.png",
            at: NOW - 60_000,
          },
        ],
      }),
    ],
    now: NOW,
  })
  const mine = rows.find((row) => row.k === "me")
  assert.equal(mine.at, NOW - 5 * 60_000)
  const words = rows.filter((row) => row.k === "bot")
  assert.equal(words[0].at, NOW - 4 * 60_000)
  assert.equal(words[0].quote, undefined, "only the reply's end offers a thread")
  assert.equal(words[1].at, NOW - 60_000)
  assert.equal(
    words[1].quote,
    "Here it is.\n\nIt took a moment.",
    "a thread quotes every block of the reply, with the file's tag out",
  )
})

test("a reply whose last words are blank still ends on the block a reader sees", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Is it on?",
        at: NOW,
        parts: [
          { kind: "text", text: "Yes, at 3:12." },
          { kind: "text", text: "   " },
        ],
      }),
    ],
    now: NOW,
  })
  const words = rows.filter((row) => row.k === "bot")
  assert.equal(words.length, 1, "a part of only space draws no row")
  assert.equal(words[0].quote, "Yes, at 3:12.", "so the row that does draw carries the thread")
})

test("your own steer carries the moment it was sent", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Check the log",
        at: NOW,
        parts: [
          { kind: "tools", calls: [{ id: "1", name: "terminal", label: "tail app.log" }] },
          { kind: "steer", text: "Any news?", at: NOW + 2 * 60_000 },
        ],
      }),
    ],
    now: NOW,
  })
  assert.equal(rows.find((row) => row.t === "Any news?").at, NOW + 2 * 60_000)
})

test("the words being written carry the caret; a stopped turn's are marked stopped", () => {
  const live = chatRows({
    turns: [turn({ user: "Hi", done: false, parts: [{ kind: "text", text: "Hel" }] })],
    running: true,
  })
  assert.equal(live.at(-1).caret, true)
  const stopped = chatRows({
    turns: [
      turn({
        user: "Hi",
        done: false,
        parts: [
          { kind: "tools", calls: [{ id: "1", name: "terminal", label: "sleep 9" }] },
          { kind: "text", text: "Hel" },
        ],
      }),
    ],
    running: true,
    stopped: new Set([0]),
  })
  assert.equal(stopped.find((row) => row.k === "work").title, "Stopped")
  assert.equal(stopped.at(-1).stopped, true)
})

test("thinking with no calls is a block of its own, the thought in its own words", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Why?",
        parts: [
          { kind: "text", text: "Because.", thought: "Let me see.\nMore.", thoughtSpanMs: 4000 },
        ],
      }),
    ],
  })
  const work = rows.find((row) => row.k === "work")
  assert.equal(work.title, "Thought for 4s")
  assert.deepEqual(work.steps, [{ kind: "thought", t: "Let me see.\nMore." }])
})

test("a failed turn says why and keeps its request to ask again", () => {
  const rows = chatRows({
    turns: [turn({ user: "Do it", failed: { text: "The model refused the key." } })],
  })
  assert.deepEqual(rows.at(-1), {
    k: "failed",
    id: "t0-failed",
    t: "The model refused the key.",
    request: "Do it",
  })
})

test("a failed turn's row carries when the host gave up, for the age its symbols end on", () => {
  const rows = chatRows({
    turns: [turn({ user: "Do it", failed: { text: "No." }, failedAt: 1_800_000_000_000 })],
  })
  assert.equal(rows.at(-1).at, 1_800_000_000_000)
})

test("a classified failed turn keeps its typed fields on the row", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Do it",
        failed: {
          text: "429 from the provider",
          failureClass: "rate_limit",
          retryable: true,
          resetsAt: 1_800_000_720_000,
          attempts: 3,
        },
      }),
    ],
  })
  assert.deepEqual(rows.at(-1), {
    k: "failed",
    id: "t0-failed",
    t: "429 from the provider",
    request: "Do it",
    failureClass: "rate_limit",
    retryable: true,
    resetsAt: 1_800_000_720_000,
    attempts: 3,
  })
})

test("a helper the turn set to work is a card under its call", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Get quotes",
        parts: [
          {
            kind: "tools",
            calls: [{ id: "1", name: "delegate_task", arguments: '{"goal":"Heat pump quotes"}' }],
          },
        ],
      }),
    ],
    cards: [[{ goal: "Heat pump quotes", status: "running" }]],
  })
  const helper = rows.find((row) => row.k === "helper")
  assert.equal(helper.t, "Heat pump quotes")
  assert.equal(helper.sub, "Running")
})

test("a helper's card names its model and status when its child is known", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Get quotes",
        parts: [
          {
            kind: "tools",
            calls: [{ id: "1", name: "delegate_task", arguments: '{"goal":"Heat pump quotes"}' }],
          },
        ],
      }),
    ],
    cards: [
      [
        {
          goal: "Heat pump quotes",
          status: "failed",
          agent: { id: "c1", goal: "Heat pump quotes", model: "opencode-go/deepseek-v4.1-flash", status: "failed" },
        },
      ],
    ],
  })
  const helper = rows.find((row) => row.k === "helper")
  assert.equal(helper.sub, "opencode-go/deepseek-v4.1-flash - Failed")
})

test("messages that didn't go stand at the end", () => {
  const row = { id: "u1", text: "Still there?", at: NOW, attachments: [] }
  const rows = chatRows({ turns: [], unsent: [row], now: NOW })
  assert.deepEqual(rows.at(-1), { k: "unsent", id: "u1", t: "Still there?", row })
})

test("days read as today, yesterday, then the date", () => {
  assert.equal(dayLabel(NOW, NOW), "Today")
  assert.equal(dayLabel(NOW - 86_400_000, NOW), "Yesterday")
  assert.notEqual(dayLabel(NOW - 5 * 86_400_000, NOW), "Yesterday")
})

test("a stretch with nothing to name is still a title", () => {
  assert.equal(titleOf([]), "Working")
  assert.equal(
    wordsOf({
      tool: "web_search",
      label: "heat pumps",
      status: "completed",
      toolCallId: "1",
      startedAt: 0,
    }),
    "Searched the web",
  )
  const skill = { tool: "skill_view", label: "canvas-craft", toolCallId: "1", startedAt: 0 }
  assert.equal(wordsOf({ ...skill, status: "running" }), "Reading a skill")
  assert.equal(wordsOf({ ...skill, status: "completed" }), "Read a skill")
})

test("an approval answer keeps its line under the turn that asked, and clarify marks draw none", () => {
  const rows = chatRows({
    turns: [
      turn({ user: "Fix it", at: NOW - 60_000, parts: [{ kind: "text", text: "On it." }] }),
      turn({ user: "Open a PR", at: NOW, parts: [{ kind: "text", text: "Opened." }] }),
    ],
    answers: [
      { turn: 0, text: "You didn’t allow it", deny: true },
      { turn: 1, text: "You answered in your own words", said: "Make it a draft", clarify: true },
      { turn: 1, text: "You allowed it once" },
    ],
    now: NOW,
  })
  assert.deepEqual(
    rows.filter((row) => row.k !== "day").map((row) => [row.k, row.t, row.deny ?? false]),
    [
      ["me", "Fix it", false],
      ["bot", "On it.", false],
      ["answer", "You didn’t allow it", true],
      ["me", "Open a PR", false],
      ["bot", "Opened.", false],
      ["answer", "You allowed it once", false],
    ],
  )
})

test("a compaction divider stands only between drawn messages, once in a gap", () => {
  const kindsOf = (turns) =>
    chatRows({ turns, now: NOW })
      .filter((row) => row.k !== "day")
      .map((row) => row.k)
  assert.deepEqual(
    kindsOf([
      turn({ user: "hello", parts: [{ kind: "text", text: "hi" }, { kind: "compaction" }] }),
    ]),
    ["me", "bot"],
    "a trailing divider has nothing below it",
  )
  assert.deepEqual(
    kindsOf([turn({ user: "", parts: [{ kind: "compaction" }, { kind: "text", text: "hi" }] })]),
    ["bot"],
    "a leading divider has nothing above it",
  )
  assert.deepEqual(
    kindsOf([
      turn({ user: "u1", parts: [{ kind: "text", text: "a1" }, { kind: "compaction" }] }),
      turn({ user: "", parts: [{ kind: "compaction" }, { kind: "text", text: "a2" }] }),
    ]),
    ["me", "bot", "compaction", "bot"],
    "two dividers in one gap draw one",
  )
  assert.deepEqual(
    kindsOf([
      turn({ user: "u1", parts: [{ kind: "text", text: "a1" }] }),
      turn({ user: "", parts: [{ kind: "compaction" }, { kind: "text", text: "a2" }] }),
      turn({ user: "u2", parts: [{ kind: "text", text: "a3" }] }),
    ]),
    ["me", "bot", "compaction", "bot", "me", "bot"],
    "a divider between two drawn messages draws",
  )
})

test("an answer stays when the transcript's whole-second turn replaces the live one", () => {
  const answers = [{ turn: 3, text: "You allowed it once" }]
  const lines = (at) =>
    chatRows({ turns: [turn({ user: "Run it", at })], origin: 3, answers, now: NOW })
      .filter((row) => row.k === "answer")
      .map((row) => row.t)
  assert.deepEqual(lines(NOW + 123), ["You allowed it once"])
  assert.deepEqual(lines(NOW), ["You allowed it once"])
})

test("a stopped turn stays drawn stopped once the next message has finished it", () => {
  const turns = [
    turn({
      user: "Hi",
      parts: [
        { kind: "tools", calls: [{ id: "1", name: "terminal", label: "sleep 9" }] },
        { kind: "text", text: "Hel" },
      ],
    }),
    turn({ user: "Again", parts: [{ kind: "text", text: "Sure." }] }),
  ]
  const rows = chatRows({ turns, stopped: new Set([5]), origin: 5 })
  assert.equal(rows.find((row) => row.k === "work").title, "Stopped")
  assert.equal(rows.find((row) => row.k === "bot" && row.t === "Hel").stopped, true)
  assert.equal(rows.find((row) => row.k === "bot" && row.t === "Sure.").stopped, undefined)
})

test("helpers no call claims still get their cards at the end of the turn", () => {
  const rows = chatRows({
    turns: [turn({ user: "", carried: true, parts: [{ kind: "text", text: "Picking up." }] })],
    cards: [[{ goal: "Heat pump quotes", status: "done" }]],
  })
  assert.deepEqual(rows.at(-1), {
    k: "helper",
    id: "t0-o0",
    t: "Heat pump quotes",
    sub: "Done",
  })
})

test("thinking before a call joins the call's block, and the folded line counts its steps", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Look",
        parts: [
          {
            kind: "tools",
            calls: [
              {
                id: "1",
                name: "terminal",
                label: "ls",
                thought: "Where is it?",
                thoughtSpanMs: 2000,
              },
            ],
          },
        ],
      }),
    ],
  })
  const work = rows.filter((row) => row.k === "work")
  assert.deepEqual(
    work.map((row) => row.title),
    ["Ran a command"],
  )
  assert.deepEqual(
    work[0].steps.map((step) => step.kind),
    ["thought", "command"],
  )
  assert.equal(work[0].sub, "2 steps")
})

test("a timed stretch says how long it worked: its thinking, then first call to last", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Look",
        parts: [
          {
            kind: "tools",
            calls: [
              {
                id: "1",
                name: "terminal",
                label: "ls",
                thought: "Where is it?",
                thoughtSpanMs: 2000,
                startedAt: 10_000,
                endedAt: 13_000,
              },
              { id: "2", name: "terminal", label: "pwd", startedAt: 20_000, endedAt: 56_000 },
            ],
          },
          { kind: "text", text: "Found it." },
        ],
      }),
    ],
  })
  const work = rows.find((row) => row.k === "work")
  assert.equal(work.title, "Worked for 48s")
  assert.equal(work.sub, "3 steps")
})

test("a stretch with an untimed call keeps the title that names its calls", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Look",
        parts: [
          {
            kind: "tools",
            calls: [
              { id: "1", name: "terminal", label: "ls", startedAt: 10_000, endedAt: 13_000 },
              { id: "2", name: "terminal", label: "pwd" },
            ],
          },
          { kind: "text", text: "Found it." },
        ],
      }),
    ],
  })
  assert.equal(rows.find((row) => row.k === "work").title, "Ran 2 commands")
})

test("a watched thought keeps its measured span once the transcript has replaced the stream", () => {
  const rows = chatRows({
    turns: [
      turn({
        row: 7,
        user: "Why?",
        parts: [{ kind: "text", text: "Because.", thought: "Weighing it" }],
      }),
    ],
    thinking: { 7: [{ text: "Weighing it", spanMs: 1200 }] },
    now: NOW,
  })
  assert.equal(rows.find((row) => row.k === "work")?.title, "Thought for 1s")
})

const call = (id, name, args, result) => ({
  id,
  name,
  arguments: JSON.stringify(args),
  ...(result === undefined
    ? {}
    : { result: typeof result === "string" ? result : JSON.stringify(result) }),
})

test("todo calls draw no step of their own; the list lives in the work panel", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Plan the move",
        parts: [
          {
            kind: "tools",
            calls: [
              call(
                "1",
                "todo_list",
                { todos: [{ id: "1", content: "Pack", status: "in_progress" }] },
                { revision: 1, todos: [{ id: "1", content: "Pack", status: "in_progress" }] },
              ),
              call("2", "terminal", { command: "ls" }, { output: "ok", exit_code: 0 }),
              call(
                "3",
                "tool_call",
                { calls: [{ name: "todo_list", arguments: "{}" }] },
                { revision: 2, todos: [] },
              ),
              call(
                "4",
                "tool_call",
                { calls: [{ name: "todo_list", arguments: "{}" }, { name: "todo", arguments: "{}" }] },
                { revision: 3, todos: [] },
              ),
            ],
          },
          { kind: "text", text: "On it." },
        ],
      }),
    ],
  })
  const work = rows.find((row) => row.k === "work")
  assert.deepEqual(
    work?.steps.map((step) => step.kind),
    ["command"],
    "only the command draws",
  )
  assert.equal(work?.title, "Ran a command")
  assert.equal(work?.sub, "1 step")
})

test("a stretch of only todo calls leaves no work block", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Plan it",
        parts: [
          {
            kind: "tools",
            calls: [
              call(
                "1",
                "todo_list",
                { todos: [] },
                { revision: 1, todos: [] },
              ),
            ],
          },
          { kind: "text", text: "Planned." },
        ],
      }),
    ],
  })
  assert.equal(
    rows.some((row) => row.k === "work"),
    false,
  )
  assert.equal(rows.at(-1)?.t, "Planned.")
})

test("thinking and calls between the bot's words are one block; words end it", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Why slow?",
        parts: [
          { kind: "text", text: "", thought: "Check the link first.", thoughtSpanMs: 3000 },
          {
            kind: "tools",
            calls: [
              call(
                "1",
                "terminal",
                { command: "iperf3 -c nas" },
                { output: "97 Mbits/sec", exit_code: 0 },
              ),
            ],
          },
          {
            kind: "text",
            text: "The link is fine.",
            thought: "So it's the script.",
            thoughtSpanMs: 2000,
          },
          {
            kind: "tools",
            calls: [call("2", "read_file", { path: "/srv/backup.sh" }, "{}")],
          },
          { kind: "text", text: "Found it." },
        ],
      }),
    ],
  })
  assert.deepEqual(
    rows.map((row) => [
      row.k,
      row.k === "work" ? row.steps.map((step) => step.kind).join("+") : row.t,
    ]),
    [
      ["me", "Why slow?"],
      ["work", "thought+command+thought"],
      ["bot", "The link is fine."],
      ["work", "read"],
      ["bot", "Found it."],
    ],
  )
  assert.equal(rows[1].id, "t0-0-thought")
  assert.equal(rows[1].sub, "3 steps")
})

test("the block at the end of a reply being written is at work, even between calls", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Go",
        done: false,
        parts: [
          {
            kind: "tools",
            calls: [call("1", "terminal", { command: "ls" }, { output: "a", exit_code: 0 })],
          },
        ],
      }),
    ],
    running: true,
  })
  const work = rows.find((row) => row.k === "work")
  assert.equal(work.done, false)
  assert.equal(work.title, "Running a command")
})

test("an at-work block names only one call, the latest, in the continuous", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Go",
        done: false,
        parts: [
          {
            kind: "tools",
            calls: [
              call("1", "terminal", { command: "ls" }, { output: "a", exit_code: 0 }),
              call("2", "browser_snapshot", {}, "{}"),
            ],
          },
        ],
      }),
    ],
    running: true,
  })
  const work = rows.find((row) => row.k === "work")
  assert.equal(work.done, false)
  assert.equal(
    work.title,
    "Browsing a page",
    "the status names the one call it is on now, in the continuous, not a list of what happened",
  )
})

test("the call still running wins over a later finished one", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Go",
        done: false,
        parts: [
          {
            kind: "tools",
            calls: [
              call("1", "terminal", { command: "ls" }),
              call("2", "browser_snapshot", {}, "{}"),
            ],
          },
        ],
      }),
    ],
    running: true,
  })
  const work = rows.find((row) => row.k === "work")
  assert.equal(work.title, "Running a command")
})

test("reads and searches in a row fold into one step that lists them", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Fix the test",
        parts: [
          {
            kind: "tools",
            calls: [
              call("1", "read_file", { path: "/app/auth.ts" }, "{}"),
              call("2", "read_file", { path: "/app/cookies.ts" }, "{}"),
              call("3", "search_files", { pattern: "setCookie" }, "{}"),
              call(
                "4",
                "terminal",
                { command: "pnpm test" },
                { output: "Tests: 1 failed", exit_code: 1 },
              ),
            ],
          },
          { kind: "text", text: "One fails." },
        ],
      }),
    ],
  })
  const work = rows.find((row) => row.k === "work")
  assert.equal(work.steps.length, 2)
  assert.deepEqual(work.steps[0], {
    kind: "read",
    t: "Read 2 files, searched code",
    items: ["auth.ts", "cookies.ts", "“setCookie”"],
  })
  assert.equal(work.steps[1].failed, true)
  assert.equal(work.steps[1].exit, 1)
  assert.equal(work.sub, "4 steps · 1 failed")
})

test("an edit shows its diff, and the folded line counts the lines it changed", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Lift the cap",
        parts: [
          {
            kind: "tools",
            calls: [
              call(
                "1",
                "patch",
                { path: "/srv/backup.sh", old_string: "a --limit", new_string: "a" },
                {
                  success: true,
                  diff: "--- a/srv/backup.sh\n+++ b/srv/backup.sh\n@@ -1,2 +1,2 @@\n export X=1\n-a --limit\n+a\n",
                },
              ),
            ],
          },
          { kind: "text", text: "Done." },
        ],
      }),
    ],
  })
  const work = rows.find((row) => row.k === "work")
  assert.equal(work.title, "Edited a file")
  assert.equal(work.sub, "1 step")
  assert.equal(work.added, 1)
  assert.equal(work.removed, 1)
  assert.deepEqual(work.steps[0].diff, [
    { k: "ctx", t: "export X=1", n: 1 },
    { k: "del", t: "a --limit", n: 2 },
    { k: "add", t: "a", n: 2 },
  ])
})

test("a helper card ends the block, so the work after it is a block of its own", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Get quotes",
        parts: [
          {
            kind: "tools",
            calls: [call("1", "delegate_task", { goal: "Heat pump quotes" })],
          },
          {
            kind: "tools",
            calls: [call("2", "terminal", { command: "ls" }, { output: "", exit_code: 0 })],
          },
        ],
      }),
    ],
    cards: [[{ goal: "Heat pump quotes", status: "running" }]],
  })
  assert.deepEqual(
    rows.map((row) => row.k),
    ["me", "work", "helper", "work"],
  )
})

test("each answered clarify ends its work block and draws its receipt", () => {
  const asked = (id, question, choices, answer) =>
    call(
      id,
      "clarify",
      { questions: [{ question, choices }] },
      {
        responses: [{ question, choices_offered: choices, status: "answered", user_response: answer }],
        outcome: "submitted",
      },
    )
  const first = asked("c1", "Open it as a draft?", ["Yes", "No"], "Yes")
  const second = asked("c2", "Run the checks?", ["Lint", "Tests"], "Tests")
  const rows = chatRows({
    turns: [
      turn({
        user: "Open a PR",
        parts: [
          {
            kind: "tools",
            calls: [
              call("t1", "terminal", { command: "git status" }, { output: "", exit_code: 0 }),
              first,
              second,
            ],
          },
          { kind: "text", text: "Done." },
        ],
      }),
    ],
  })
  assert.deepEqual(
    rows.map((row) => row.k),
    ["me", "work", "asked", "work", "asked", "bot"],
  )
  assert.deepEqual(
    rows.filter((row) => row.k === "asked").map((row) => row.call.id),
    ["c1", "c2"],
    "both answers draw their cards where their calls stood",
  )
  assert.deepEqual(
    rows.filter((row) => row.k === "work").map((row) => row.steps.length),
    [2, 1],
  )
})

test("a hand-off is open until the chat moves on, and only the newest one is", () => {
  const stuck = (id, tab) =>
    call(id, "browse_handoff", { tab, message: "Sign in." }, { waiting: true, tab, message: "Sign in." })
  const asking = (user, id, tab) =>
    turn({ user, parts: [{ kind: "tools", calls: [stuck(id, tab)] }, { kind: "text", text: "Over to you." }] })
  const open = (rows) => rows.filter((row) => row.k === "stuck").map((row) => [row.tab, row.open])
  const turns = [asking("Buy it", "h1", 7), asking("I’m done", "h2", 8)]
  assert.deepEqual(open(chatRows({ turns })), [[7, false], [8, true]])
  const queued = [{ id: "q1", text: "I’m done in “Shop”. Carry on." }]
  assert.deepEqual(open(chatRows({ turns, queued })), [[7, false], [8, false]])
  const refused = call("h3", "browse_handoff", {}, { error: "Gone.", code: "no_tab" })
  assert.deepEqual(
    open(chatRows({ turns: [turn({ user: "Hi", parts: [{ kind: "tools", calls: [refused] }] })] })),
    [],
  )
})

test("work in your Chrome draws its tab under it, live only while that work goes on", () => {
  const look = { id: "b1", name: "browse_snapshot", arguments: '{"tab":7}', result: "- link" }
  const kinds = (rows) => rows.map((row) => (row.k === "browsing" ? `browsing:${row.live}` : row.k))
  const working = chatRows({
    turns: [turn({ user: "Find my parcel", done: false, parts: [{ kind: "tools", calls: [look] }] })],
    running: true,
  })
  assert.deepEqual(kinds(working), ["me", "work", "browsing:true"])
  const said = chatRows({
    turns: [
      turn({
        user: "Find my parcel",
        parts: [
          { kind: "tools", calls: [look] },
          { kind: "text", text: "It comes today." },
          { kind: "tools", calls: [{ id: "t1", name: "terminal", arguments: '{"command":"ls"}', result: "{}" }] },
        ],
      }),
    ],
  })
  assert.deepEqual(kinds(said), ["me", "work", "browsing:false", "bot", "work"])
  // A simple chat keeps the work for the reply it made, with the tab standing between them.
  const reply = withWork(said).find(({ row }) => row.k === "bot")
  assert.equal(reply.work.k, "work")
})

test("work on the bot's phone draws the phone under it, live only while that work goes on", () => {
  const tap = { id: "p1", name: "phone_click", arguments: '{"x":10,"y":20}', result: "{}" }
  const kinds = (rows) => rows.map((row) => (row.k === "phoning" ? `phoning:${row.live}` : row.k))
  const working = chatRows({
    turns: [turn({ user: "Mute my phone", done: false, parts: [{ kind: "tools", calls: [tap] }] })],
    running: true,
  })
  assert.deepEqual(kinds(working), ["me", "work", "phoning:true"])
  const said = chatRows({
    turns: [
      turn({
        user: "Mute my phone",
        parts: [
          { kind: "tools", calls: [tap] },
          { kind: "text", text: "It's on Do Not Disturb." },
        ],
      }),
    ],
  })
  assert.deepEqual(kinds(said), ["me", "work", "phoning:false", "bot"])
  const reply = withWork(said).find(({ row }) => row.k === "bot")
  assert.equal(reply.work.k, "work")
})

test("a clarify call with no result yet draws no asked row", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Ask me",
        parts: [
          {
            kind: "tools",
            calls: [call("c1", "clarify", { questions: [{ question: "Ready?" }] })],
          },
        ],
      }),
    ],
  })
  assert.deepEqual(
    rows.map((row) => row.k),
    ["me", "work"],
  )
})

test("an answered clarify receipt splits the work row at its call", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Open a PR",
        parts: [
          {
            kind: "tools",
            calls: [
              call("t1", "terminal", { command: "git status" }, { output: "", exit_code: 0 }),
              call(
                "c1",
                "clarify",
                { questions: [{ question: "Open it as a draft?", choices: ["Yes", "No"] }] },
                {
                  responses: [
                    {
                      question: "Open it as a draft?",
                      choices_offered: ["Yes", "No"],
                      status: "answered",
                      user_response: "Yes",
                    },
                  ],
                  outcome: "submitted",
                },
              ),
              call("t2", "terminal", { command: "git diff" }, { output: "", exit_code: 0 }),
            ],
          },
          { kind: "text", text: "Done." },
        ],
      }),
    ],
  })
  assert.deepEqual(
    rows.map((row) => row.k),
    ["me", "work", "asked", "work", "bot"],
  )
  assert.deepEqual(
    rows.filter((row) => row.k === "work").map((row) => row.steps.length),
    [2, 1],
    "the question's own step stays above its card, and the call after it draws below",
  )
  assert.equal(rows.find((row) => row.k === "asked")?.call.id, "c1")
  assert.equal(
    new Set(rows.map((row) => row.id)).size,
    rows.length,
    "split work rows keep distinct ids",
  )
})

test("a routine turn's bot row carries its line, matched to the run that started before it", () => {
  const runAt = new Date(2026, 11, 15, 7, 0).getTime()
  const rows = chatRows({
    turns: [
      turn({
        routine: true,
        routineName: "Morning brief",
        routineJobId: "job-a",
        at: runAt + 30_000,
        parts: [{ kind: "text", text: "Main is green." }],
      }),
    ],
    now: NOW,
    routine: {
      runs: {
        "job-a": [
          { id: "exec-1", session: "run-session", at: runAt },
          { id: "exec-2", session: "later", at: runAt + 3_600_000 },
        ],
      },
    },
  })
  const bot = rows.find((row) => row.k === "bot")
  assert.equal(bot?.t, "Main is green.")
  assert.equal(bot?.routine?.name, "Morning brief")
  assert.equal(bot?.routine?.jobId, "job-a")
  assert.equal(bot?.routine?.runId, "run-session", "the run before the note, not the one after")
  assert.equal(bot?.routine?.at, runAt, "the line shows the run's time, not the note's")
  assert.equal(
    bot?.routine?.when,
    new Date(runAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }),
  )
  assert.equal(rows.some((row) => row.k === "me"), false, "a routine note draws no bubble of yours")
})

test("a marked routine row with no job finds its routine and run by time", () => {
  const runAt = new Date(2026, 11, 15, 7, 0).getTime()
  const rows = chatRows({
    turns: [turn({ routine: true, at: runAt + 20_000, parts: [{ kind: "text", text: "Done." }] })],
    now: NOW,
    routine: {
      all: [
        {
          id: "job-a",
          name: "Morning brief",
          runs: [{ id: "exec-1", session: "run-session", at: runAt }],
        },
      ],
    },
  })
  const bot = rows.find((row) => row.k === "bot")
  assert.equal(bot?.routine?.name, "Morning brief")
  assert.equal(bot?.routine?.jobId, "job-a")
  assert.equal(bot?.routine?.runId, "run-session")
})

test("a routine line keeps its name and job when the host's runs are not read yet", () => {
  const rows = chatRows({
    turns: [
      turn({
        routine: true,
        routineName: "Morning brief",
        routineJobId: "job-a",
        at: NOW - 60_000,
        parts: [{ kind: "text", text: "Main is green." }],
      }),
    ],
    now: NOW,
  })
  const bot = rows.find((row) => row.k === "bot")
  assert.equal(bot?.routine?.name, "Morning brief")
  assert.equal(bot?.routine?.jobId, "job-a")
  assert.equal(bot?.routine?.runId, undefined)
})

test("your bubble carries the names it mentioned, for it to accent", () => {
  const rows = chatRows({
    turns: [
      turn({
        user: "Ask @Scout",
        mentions: [{ name: "Scout", kind: "bot", id: "scout" }],
        parts: [{ kind: "text", text: "Asked." }],
      }),
    ],
  })
  assert.deepEqual(rows.find((row) => row.k === "me").names, ["Scout"])
})

test("a stretch that left the chat at work keeps its steps, with none of them still running", () => {
  const [work] = chatRows({
    turns: [
      turn({
        done: false,
        parts: [
          {
            kind: "tools",
            calls: [
              { id: "a", name: "terminal", label: "pnpm lint", result: "ok" },
              { id: "b", name: "terminal", label: "pnpm test" },
            ],
          },
        ],
      }),
    ],
    running: true,
  })
  assert.equal(work.done, false)
  assert.equal(work.steps.at(-1).running, true)
  const settled = settledWork(work)
  assert.equal(settled.done, true)
  assert.equal(settled.title, "Ran 2 commands", "it says what it did, not what it is on")
  assert.equal(settled.steps.length, 2, "every step stays")
  assert.ok(settled.steps.every((step) => !step.running))
  assert.equal(settledWork(settled), settled, "one that is over is left as it is")
})
