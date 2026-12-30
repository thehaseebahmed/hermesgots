/** What a tool row puts beside its verb, and what its sheet says (ADR 0096, ADR 0098). */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { createRoot } from "react-dom/client"

import { MessageItem } from "@/components/chat/message-item"
import type { Message, ToolEvent } from "@/lib/db"
import { ShowThoughtsProvider } from "@/lib/show-thoughts-provider"
import { PR_TOOL } from "@/lib/tools"
import { click, find, findAll, missing, mount, seedSettings, settle, until } from "./component-kit.tsx"

/** A call as the thread keeps it: its tool and the label its arguments were worded into. */
function call(toolCallId: string, tool: string, label: string): ToolEvent {
  return { toolCallId, tool, label, status: "completed", startedAt: 1, endedAt: 2 }
}

function reply(tools: ToolEvent[]): Message {
  return {
    id: "m-1",
    conversationId: "c-1",
    role: "assistant",
    content: "",
    status: "done",
    createdAt: 2,
    tools,
  }
}

/** Each call's own row in the sheet the group opens, which is where its words are read. */
const callRows = () => findAll("ol li").map((row) => (row.textContent ?? "").trim())

test("a row drops an envelope's arguments but keeps words that only open on a brace", async () => {
  // A pull request call's transcript label is its arguments as JSON; a terminal command that starts
  // with `{` is not an envelope, so its words stay on the row.
  await mount(
    <MessageItem
      message={reply([
        call("c-brace", "terminal", "{ cat package.json; }"),
        call("c-pr", PR_TOOL, '{"action":"status","number":7}'),
      ])}
    />,
    async () => {
      await click(find('[data-slot="tool-group"]'))
      const rows = callRows()
      assert.equal(rows[0], "Ran { cat package.json; }", "the command's own words")
      assert.doesNotMatch(rows[1], /\{/, "the arguments never stand in for the row's words")
      assert.equal(rows[1], "Checked a pull request", "and the action words the call itself")
    },
  )
})

test("a failed group says so under its words, and its own row keeps the muted tone", async () => {
  await mount(
    <MessageItem
      message={reply([
        {
          ...call("c-fail", "terminal", "ls -la"),
          status: "failed",
          error: "Exited 2",
        },
      ])}
    />,
    async () => {
      const row = find('[data-slot="tool-group"]')
      const label = row?.querySelector("span")
      assert.equal(
        row?.firstElementChild,
        label,
        "the words lead the row: no mark stands ahead of them (ADR 0092)",
      )
      assert.equal(row?.querySelector('[data-slot="work-sign"]'), null, "and no sign is drawn")
      assert.doesNotMatch(
        label?.className ?? "",
        /text-destructive/,
        "the row's own words keep the muted tone: what failed is said under them (ADR 0096)",
      )
      assert.match(
        row?.getAttribute("aria-label") ?? "",
        /(^|,\s)failed$/,
        "the row's own name is what says it failed",
      )
      const reason = find('[data-slot="tool-group-reason"]')
      assert.equal(reason?.textContent, "Exited 2", "the host's reason stands under the label")
      assert.match(
        reason?.className ?? "",
        /text-destructive/,
        "and carries the failure's colour alone",
      )
      assert.doesNotMatch(
        reason?.className ?? "",
        /pl-6/,
        "on the row's own edge: there is no sign to clear",
      )
      assert.equal(
        reason?.previousElementSibling?.getAttribute("data-slot"),
        "tool-group",
        "and it follows the row it explains",
      )
    },
  )
})

/**
 * jsdom measures nothing, so a case that needs a fit lends the page its own widths — the row's
 * `clientWidth`, and the width of a line drawn in it. Answers the undo, since these prototypes outlive
 * the case.
 */
function withLayout(room: number) {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => room })
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get(this: Element) {
      return (this.textContent ?? "").length * 7
    },
  })
  return () => {
    for (const name of ["clientWidth", "offsetWidth"])
      delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
  }
}

test("a cut row says its count, and the sheet it opens names the whole run", async () => {
  // The row needs a width for a cut to exist at all: with no room the fit leaves every phrase in the
  // line, and the heading assertion below would be comparing it with itself.
  const calls = [
    call("c-1", "terminal", "ls"),
    call("c-2", "read_file", "/etc/hosts"),
    call("c-3", "patch", "/etc/hosts"),
    call("c-4", "write_file", "/etc/notes"),
  ]
  const restore = withLayout(220)
  try {
    await mount(<MessageItem message={reply(calls)} />, async () => {
      const row = find('[data-slot="tool-group"]')
      assert.match(
        row?.textContent ?? "",
        /\(\+\d+\)$/,
        "the row cuts its line, and says how many phrases it left out",
      )
      await click(row)
      const heading = find("h2")
      assert.equal(
        heading?.textContent,
        "Ran a command, read a file, edited a file, created a file",
        "while the heading says every phrase the run holds",
      )
      assert.doesNotMatch(heading?.textContent ?? "", /\(\+\d+\)/, "and carries no cut count")
      assert.equal(callRows().length, 4, "with one row per call beneath it")
    })
  } finally {
    restore()
  }
})

test("a call the reader refused wears no failure, and its sheet says so", async () => {
  await mount(
    <MessageItem
      message={reply([
        {
          ...call("c-no", "terminal", "rm -rf /var/log"),
          status: "refused",
          result: JSON.stringify({
            output: "",
            exit_code: -1,
            error: "BLOCKED: Command denied by user.",
            status: "blocked",
          }),
        },
      ])}
    />,
    async () => {
      const row = find('[data-slot="tool-group"]')
      assert.doesNotMatch(row?.getAttribute("aria-label") ?? "", /failed/, "the row is not a failure")
      assert.ok(missing('[data-slot="tool-group-reason"]'), "and draws no reason under it")
      await click(row)
      await click(find("ol li button"))
      const sheets = [...document.querySelectorAll("[data-popup-form]")]
        .map((one) => one.textContent ?? "")
        .join(" ")
      assert.match(sheets, /Refused/, "the call's sheet says it was refused, not Completed")
      assert.doesNotMatch(sheets, /Exit code/, "and reports no exit code for a command that never ran")
      assert.equal(
        document.querySelectorAll("[data-popup-form] .text-destructive").length,
        0,
        "nothing in its sheet wears the failure's colour",
      )
    },
  )
})

/** The row's timeline, read as what each item of the list is, in the order it stands. */
const timeline = () =>
  findAll("ol li").map((row) => (row.getAttribute("data-slot") === "thought" ? "thought" : "call"))

/** One stretch of a reply's thinking, as its row keeps it. */
const run = (text: string, afterToolId?: string) => ({
  text,
  ...(afterToolId ? { afterToolId } : {}),
})

test("a thought reads in the row's list where it fell, and never splits the row", async () => {
  await mount(
    <MessageItem
      message={{
        ...reply([call("c-1", "terminal", "ls"), call("c-2", "read_file", "parse.ts")]),
        reasoningRuns: [run("Weighing the parser first."), run("Its blocks, then.", "c-1")],
      }}
    />,
    async () => {
      const rows = findAll('[data-slot="tool-group"]')
      assert.equal(rows.length, 1, "one row holds both calls and the thinking between them")
      assert.equal(
        rows[0].querySelector('[data-slot="work-label"]')?.textContent,
        "Ran a command, read a file",
        "the row says only what it ran, never that it thought",
      )
      const name = rows[0].getAttribute("aria-label") ?? ""
      assert.doesNotMatch(name, /thought/i, "and its name says nothing of thinking either")

      await click(rows[0])
      assert.deepEqual(
        timeline(),
        ["thought", "call", "thought", "call"],
        "the list reads the thought that opened it, the call, the thought it led into, and the call after",
      )
      const thoughts = findAll('[data-slot="thought"]')
      assert.equal(thoughts.length, 2, "each stretch is its own row inside the one row")
      assert.ok(
        thoughts[0].querySelector("svg"),
        "each thought is led by a brain mark of its own",
      )
      assert.match(thoughts[0].textContent ?? "", /Weighing the parser first/, "its words read")
      assert.match(thoughts[1].textContent ?? "", /Its blocks, then/, "in the order they came")
      assert.ok(
        !thoughts[0].textContent?.includes("Read it all"),
        "a thought short enough to read whole offers no control",
      )
    },
  )
})

test("three runs of calls with a thought between each still draw one row", async () => {
  // The shape the reader reported: run, thought, run, thought, run — never three rows of work.
  const tools = [
    call("c-1", "terminal", "ls"),
    call("c-2", "terminal", "pwd"),
    call("c-3", "terminal", "git status"),
    call("c-4", "read_file", "a.ts"),
    call("c-5", "read_file", "b.ts"),
    call("c-6", "read_file", "c.ts"),
    call("c-7", "terminal", "git diff"),
    call("c-8", "terminal", "git log"),
    call("c-9", "terminal", "git branch"),
  ]
  await mount(
    <MessageItem
      message={{
        ...reply(tools),
        reasoningRuns: [run("Opened on the branch."), run("Then the files.", "c-3"), run("Now the history.", "c-6")],
      }}
    />,
    async () => {
      const rows = findAll('[data-slot="tool-group"]')
      assert.equal(rows.length, 1, "the whole reply's back-to-back work is one row")
      assert.equal(
        rows[0].querySelector('[data-slot="work-label"]')?.textContent,
        "Ran 6 commands, read 3 files",
        "and it says what it ran, nothing of thinking",
      )
      await click(rows[0])
      assert.deepEqual(
        timeline(),
        [
          "thought",
          "call",
          "call",
          "call",
          "thought",
          "call",
          "call",
          "call",
          "thought",
          "call",
          "call",
          "call",
        ],
        "its list reads every call and every stretch in the order they happened",
      )
    },
  )
})

test("with Show thoughts off, the sheet lists its calls alone and no thought is drawn", async () => {
  await seedSettings({ showThoughts: false })
  await mount(
    <ShowThoughtsProvider>
      <MessageItem
        message={{
          ...reply([call("c-1", "terminal", "ls"), call("c-2", "read_file", "parse.ts")]),
          reasoningRuns: [run("Weighing the parser first."), run("Its blocks, then.", "c-1")],
        }}
      />
    </ShowThoughtsProvider>,
    async () => {
      const rows = findAll('[data-slot="tool-group"]')
      assert.equal(rows.length, 1, "the work row is still one row")
      assert.equal(
        rows[0].querySelector('[data-slot="work-label"]')?.textContent,
        "Ran a command, read a file",
        "and says what it ran",
      )
      await click(rows[0])
      // The switch is read live, so the list settles on the calls once settings answer.
      await until(async () => findAll('[data-slot="thought"]').length === 0, "the thoughts to go")
      assert.deepEqual(timeline(), ["call", "call"], "its list is the calls alone")
      assert.equal(findAll('[data-slot="thought-item"]').length, 0, "no thought reads anywhere")
    },
  )
  // Back to the state every other case here expects: this device ships with thoughts shown.
  await seedSettings({})
})

test("with Show thoughts off, a reply that only thought draws no row at all", async () => {
  await seedSettings({ showThoughts: false })
  await mount(
    <ShowThoughtsProvider>
      <MessageItem
        message={{ ...reply([]), reasoningRuns: [run("Only thinking, and nothing run.")] }}
      />
    </ShowThoughtsProvider>,
    async () => {
      await until(
        async () => !find('[data-slot="tool-group"]'),
        "the row that holds only thinking to go",
      )
      assert.ok(
        missing('[data-slot="tool-group"]'),
        "a row with nothing but thinking to say is not drawn",
      )
    },
  )
  await seedSettings({})
})

test("with Show thoughts off, a hidden thought is never drawn before the settings row answers", async () => {
  await seedSettings({ showThoughts: false })
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  try {
    // The first render, before the settings query has answered: a stretch a reader has hidden must
    // not stand even for one frame, which is why an unanswered switch draws no thinking (ADR 0206).
    act(() => {
      root.render(
        <ShowThoughtsProvider>
          <MessageItem
            message={{ ...reply([]), reasoningRuns: [run("Only thinking, and nothing run.")] }}
          />
        </ShowThoughtsProvider>,
      )
    })
    assert.equal(
      container.querySelectorAll('[data-slot="tool-group"]').length,
      0,
      "the row that would hold only thinking is not drawn on the first paint",
    )
    await settle()
    assert.equal(
      container.querySelectorAll('[data-slot="tool-group"]').length,
      0,
      "and none stands once the settings row has answered either",
    )
  } finally {
    act(() => root.unmount())
    container.remove()
  }
  await seedSettings({})
})

test("a thought is drawn whole in the list, with no control over it", async () => {
  const long = `${"The parser keeps its scan. ".repeat(8)}That is the whole of it.`
  await mount(
    <MessageItem
      message={{ ...reply([call("c-1", "terminal", "ls")]), reasoningRuns: [run(long, "c-1")] }}
    />,
    async () => {
      await click(find('[data-slot="tool-group"]'))
      const item = find('[data-slot="thought-item"]')
      const words = item?.querySelector('[data-slot="markdown"]')
      // A DOM without layout measures nothing, so the cap cannot close here: what this pins is that
      // the list draws every word and holds no control of its own (ADR 0217) — the browser flow reads
      // where the cap closes.
      assert.match(words?.textContent ?? "", /That is the whole of it\./, "every word is drawn")
      assert.doesNotMatch(
        words?.className ?? "",
        /\bline-clamp-\d\b/,
        "nothing is cut at a line",
      )
      assert.equal(
        [...(item?.querySelectorAll("button") ?? [])].filter((one) =>
          /Read it all|Show less/.test(one.textContent ?? ""),
        ).length,
        0,
        "and no control stands over it",
      )
    },
  )
})
