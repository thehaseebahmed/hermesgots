/**
 * A reply's thinking, as the thread and its work row draw it (ADR 0202, ADR 0205): the thread draws
 * one row of work — every back-to-back call of the reply, and the thinking that fell among them — and
 * every thought reads inside that row's list, in the order it came, led by a brain mark and read
 * whole. The thread itself draws no row of thinking.
 *
 * What the row says of itself is `workTimeline`'s and `thoughtSpan`'s in `thinking.ts`; what the
 * footer says is `statusLineOf`'s. This file reads what a reader sees.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { db, type Message, type Settings, type ToolEvent } from "@/lib/db"
import { BUSY_WORDS } from "@/lib/busy-words"
import { THINKING_WORD, type ReasoningRun } from "@/lib/thinking"
import {
  botProfile,
  chatScreen,
  click,
  expanded,
  find,
  findAll,
  json,
  missing,
  mount,
  onlyWorkRow,
  saysThinking,
  seedChat,
  settle,
  withReducedMotion,
  workRows,
} from "./component-kit.tsx"

/** A bot with no key keeps the current screen, the one whose thread is this device's own rows —
 * which is what every reply here is drawn from. */
const bot = botProfile("thinking", { name: "Thinking", apiKey: undefined })

const ASK = "Where does the parser read a reply?"
const REASONING = "Read `parse.ts` first, then its blocks."
const SECOND = "Its blocks are what matter."
const ANSWER = "The parser reads it, then keeps its blocks."

/** Thinking written the way a model writes it: bold, a list and a fence, no plain parallel to them. */
const MARKDOWN = [
  "**Read the parser first**, then its blocks:",
  "",
  "- `parse.ts` keeps the scan",
  "- its blocks are what matter",
  "",
  "```ts",
  "const blocks = markdownBlocks(text)",
  "```",
].join("\n")

const run = (text: string, extra: Partial<ReasoningRun> = {}): ReasoningRun => ({ text, ...extra })

/** A working-out long enough to run well past the sheet's first screen, with a last line to look for. */
const LONG = [...Array.from({ length: 6 }, () => MARKDOWN), "The scan is cheap in the end."].join(
  "\n\n",
)

function call(toolCallId: string, tool = "terminal", label = "ls"): ToolEvent {
  return {
    toolCallId,
    tool,
    label,
    status: "completed",
    startedAt: 2,
    contentOffset: 0,
  }
}

function turn(reply: Partial<Message> & { id: string }): Message[] {
  return [
    {
      id: "ask",
      conversationId: "",
      role: "user",
      content: ASK,
      status: "done",
      createdAt: 1,
    },
    {
      conversationId: "",
      role: "assistant",
      content: "",
      status: "done",
      createdAt: 2,
      ...reply,
    },
  ]
}

function host(transcript: unknown[] = []) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (/\/api\/sessions\/[^/]+\/messages$/.test(url.pathname)) return json({ data: transcript })
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
}

async function screen(
  projectId: string | undefined,
  messages: Message[],
  body: () => Promise<void>,
  settings: Partial<Omit<Settings, "id">> = {},
) {
  const id = projectId ? "session-1" : "chat-1"
  await seedChat({ id, projectId, messages, profile: bot, settings })
  await mount(chatScreen(id), body)
}

/** The footer's working line: what the turn is doing, said under the reply. */
const workingLine = () => find("[data-slot=status-line]")

const statusWords = () => find("[data-slot=status-words]")?.textContent ?? ""
const statusLoader = () => workingLine()?.querySelector('[data-slot="spinner"]')

/** Every thought the open row's list draws, in the order it stands. */
const thoughts = () => findAll("[data-slot=thought]")

/** The words of the thoughts the open list holds, in one string. */
const listBody = () =>
  findAll("[data-slot=thought-item]")
    .map((one) => one.textContent ?? "")
    .join(" ")

/** Whether the row is at work: its own words pulse rather than a sign leading them (ADR 0092). */
const pulses = (line: Element) => line.hasAttribute("data-working")

const screenText = () => document.body.textContent ?? ""

const item = (line: Element) => {
  const found = line.closest("[data-slot=message-scroller-item]")
  assert.ok(found, "the row belongs to the reply's turn")
  return found
}

const leafWith = (root: Element, needle: string) =>
  [...root.querySelectorAll("*")].find(
    (one) => one.children.length === 0 && one.textContent?.includes(needle),
  )

const follows = (first: Element, second: Element) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)

/** The words a work row says of itself, never the ruler it measures them with. */
const rowWords = (row: Element) => row.querySelector("[data-slot=work-label]")?.textContent ?? ""

/** The one row the reply's work is drawn as. */
const toolRow = (root: Element) => {
  const found = root.querySelector("[data-slot=tool-group]")
  assert.ok(found, "the row was drawn")
  return found
}

async function stream(id: string) {
  await db.messages.put({ ...(await db.messages.get(id))!, status: "streaming" })
  await settle()
}

const WRITING = new RegExp(`(${BUSY_WORDS.writing.join("|")})…`)
const WRITING_WHOLE = new RegExp(`^(${BUSY_WORDS.writing.join("|")})…$`)
/** The rotating words the line wears, as against the row's own literal one. */
const ROTATING_THINKING = new RegExp(`(${BUSY_WORDS.thinking.join("|")})…`)
const ROTATING_WHOLE = new RegExp(`^(${BUSY_WORDS.thinking.join("|")})…$`)

test("a reply's thinking reads in its row's list, and the thread draws no row of it", async () => {
  host()
  const id = "streaming"
  await screen(undefined, turn({ id, reasoningRuns: [run(REASONING)] }), async () => {
    await stream(id)
    const row = onlyWorkRow()
    assert.equal(
      rowWords(row),
      THINKING_WORD,
      "the row owns its word: its own, in sentence case, not the pool's",
    )
    assert.equal(row.querySelector("[data-slot=spinner]"), null, "no sign ahead of the words")
    assert.ok(pulses(row), "the row is at work, and its own words are what pulse")
    assert.match(row.className, /(^|\s)text-muted-foreground(\s|$)/, "in the row's own muted colour")
    assert.equal(row.getAttribute("aria-expanded"), "false", "its list starts shut")
    assert.equal(row.getAttribute("aria-haspopup"), "dialog", "and says it opens a sheet")
    assert.ok(
      missing("[data-slot=thought-item]"),
      "with nothing of the run on the page until it is asked for",
    )
    assert.ok(
      missing("[data-slot=status-line]"),
      "the footer says nothing: the row is the one place the turn's thinking is named",
    )
    assert.ok(missing("[data-slot=thinking-line]"), "and no row of thinking stands in the thread")
  })
})

test("a reply running a call says it in its own row, and no line repeats the call", async () => {
  host()
  const id = "running-call"
  const working: ToolEvent = { ...call("call-1"), status: "running", endedAt: undefined }
  await screen(undefined, turn({ id, tools: [working] }), async () => {
    await stream(id)
    const row = onlyWorkRow()
    assert.equal(rowWords(row), "Running a command", "the row's words say what it runs")
    assert.ok(pulses(row), "and they pulse, which is how a row says it is at work (ADR 0092)")
    assert.equal(row.querySelector("[data-slot=spinner]"), null, "with no sign ahead of them")
    assert.ok(
      missing("[data-slot=status-line]"),
      "and no line under the reply either: its row is the only account of the call",
    )
    assert.doesNotMatch(
      find('[data-slot="bar-line"]')?.textContent ?? "",
      /Running a command/,
      "and the bar over the thread does not repeat the call either, in words or a spinner (ADR 0218)",
    )
  })
})

test("a reply that never thinks draws no row, and the line says it is thinking instead", async () => {
  host()
  const id = "no-reasoning"
  await screen(undefined, turn({ id }), async () => {
    await stream(id)
    assert.equal(workRows().length, 0, "no word of thinking has arrived, so no row is drawn")
    const line = workingLine()
    assert.ok(line, "and the footer's line says the turn is working from its first moment")
    assert.match(
      statusWords(),
      ROTATING_WHOLE,
      "in the thinking word the line wears until a row of thinking arrives, standing whole",
    )
    assert.ok(statusLoader(), "beside a loader")
    assert.match(
      line!.className,
      /(^|\s)text-muted-foreground(\s|$)/,
      "and the pair read muted, never in the accent",
    )

    await db.messages.put({ ...(await db.messages.get(id))!, content: ANSWER })
    await settle()
    assert.equal(workRows().length, 0, "the model never thought, so no row appears")
    assert.match(screenText(), WRITING, "and the line goes on saying what the reply is doing")
    const footer = document.querySelector('[data-slot="status-line"]')
    assert.ok(footer?.classList.contains("min-h-[29px]"), "on the work rows' own height")
  })
})

test("behind a finished call, a reply that never thought draws no thought in its row", async () => {
  host()
  const id = "quiet-after-call"
  const TEXT = "I read the parser first."
  await screen(
    undefined,
    turn({
      id,
      content: TEXT,
      tools: [{ ...call("call-1"), contentOffset: TEXT.length }],
    }),
    async () => {
      await stream(id)
      const row = toolRow(document.body)
      assert.equal(
        row.querySelector("[data-slot=thought-span]"),
        null,
        "a row that thought nothing says nothing of thinking",
      )
      await click(row)
      assert.equal(thoughts().length, 0, "and its list holds no thought at all")
      assert.ok(workingLine(), "the line goes on naming what the reply is doing")
      assert.match(statusWords(), ROTATING_THINKING, "with nothing above it saying thinking")
    },
  )
})

test("a tap opens the whole working-out in the row's list, which never closes itself", async () => {
  host()
  const id = "sheet"
  await screen(undefined, turn({ id, reasoningRuns: [run(REASONING)] }), async () => {
    await stream(id)
    await click(onlyWorkRow())
    assert.equal(expanded(onlyWorkRow()), "true", "a tap opens the row's list")
    assert.match(listBody(), /then its blocks/, "the run's words read in it")
    assert.ok(
      !item(onlyWorkRow()).contains(find('[data-slot="thought-item"]')),
      "the words read in the sheet, not in the thread under the row",
    )

    // The answer begins: the row's label is what changes, and the sheet stays put.
    await db.messages.put({ ...(await db.messages.get(id))!, content: ANSWER })
    await settle()
    assert.equal(rowWords(onlyWorkRow()), "Thought it through", "the thinking has ended")
    assert.equal(expanded(onlyWorkRow()), "true", "and the sheet the reader opened stays open")
    assert.match(listBody(), /then its blocks/, "still holding the run's words")

    await db.messages.put({ ...(await db.messages.get(id))!, status: "stopped" })
    await settle()
    assert.equal(expanded(onlyWorkRow()), "true", "the turn ending closes nothing either")
  })
})

test("a row that holds only a thought reads it whole in the list it opens", async () => {
  host()
  const id = "whole-thought"
  await screen(undefined, turn({ id, reasoningRuns: [run(LONG)], content: ANSWER }), async () => {
    await click(onlyWorkRow())
    const thought = find("[data-slot=thought-item]")
    assert.ok(thought, "the list holds the thought")
    const box = thought!.firstElementChild as HTMLElement
    assert.equal(
      box.style.maxHeight,
      "",
      "no cap: the row holds nothing else the thought would bury (ADR 0227)",
    )
    assert.doesNotMatch(box.className, /overflow-hidden/, "and nothing of it is clipped away")
    assert.equal(thought!.getAttribute("role"), null, "so the thought is no target at all")
    assert.equal(thought!.getAttribute("aria-expanded"), null, "and claims nothing hidden")
    assert.equal(thought!.hasAttribute("tabindex"), false, "and is no stop of its own")
    assert.ok(missing("[data-slot=thought-more]"), "and no shadow closes over the words")
  })
})

test("a row that also ran calls keeps its thought capped", async () => {
  host()
  const id = "capped-thought"
  await screen(
    undefined,
    turn({
      id,
      tools: [call("call-1")],
      reasoningRuns: [run(LONG, { afterToolId: "call-1" })],
    }),
    async () => {
      await click(onlyWorkRow())
      const thought = find("[data-slot=thought-item]")
      assert.ok(thought, "the list holds the thought beside the call")
      const box = thought!.firstElementChild as HTMLElement
      assert.ok(box.style.maxHeight, "the cap still applies, since the call sits under it")
      assert.match(box.className, /overflow-hidden/, "and the words past it stay clipped (ADR 0217)")
    },
  )
})

test("the list reads the run as the reply's own markdown, with nothing over it", async () => {
  host()
  await screen(
    undefined,
    turn({ id: "markdown", reasoningRuns: [run(LONG)], content: ANSWER }),
    async () => {
      await click(onlyWorkRow())
      // The renderer is the app's own, loaded off the startup path; ask for it as a reply does.
      await import("@/components/chat/markdown-renderer")
      await settle()

      const body = find('[data-slot="thought-item"]')
      assert.ok(body, "the list is open")
      assert.equal(
        body.querySelector("strong")?.textContent,
        "Read the parser first",
        "**bold** draws as a <strong>, not as its markers",
      )
      const entries = [...body.querySelectorAll("li")].map((one) => one.textContent?.trim())
      assert.deepEqual(
        entries.slice(0, 2),
        ["parse.ts keeps the scan", "its blocks are what matter"],
        "a list draws as list items",
      )
      assert.match(
        body.querySelector("pre code")?.textContent ?? "",
        /markdownBlocks\(text\)/,
        "a fence draws as code, as it does in the reply",
      )

      // Every word is in the list; where a long run stops is the cap's to measure, and a DOM without
      // layout has no height to measure it against (ADR 0217).
      assert.match(listBody(), /The scan is cheap in the end/, "every word of the run is drawn")
      assert.equal(
        [...body.querySelectorAll("button")].filter((one) =>
          /Read it all|Show less/.test(one.textContent ?? ""),
        ).length,
        0,
        "and nothing stands over it: no cut, no Read it all",
      )
    },
  )
})

test("a run this device measured reads in whole seconds, not the stats line's figure", async () => {
  host()
  const reply = {
    id: "watched",
    reasoningRuns: [run(REASONING, { spanMs: 12_000 })],
    content: ANSWER,
    stats: { tokens: 40, estimated: false, durationMs: 12_000 },
  }
  await screen(undefined, turn(reply), async () => {
    assert.equal(rowWords(onlyWorkRow()), "Thought for 12s", "the span this device measured")
    assert.equal(expanded(onlyWorkRow()), "false", "its list starts shut over an answer")
    assert.ok(!pulses(onlyWorkRow()), "and nothing pulses for a run that ended")
    assert.match(screenText(), /12\.0s/, "and the turn's own duration stays in the stats line")
  })
})

test("a restored reply reads Thought it through and keeps its duration in the stats", async () => {
  host()
  const reply = {
    id: "restored",
    reasoningRuns: [run(REASONING)],
    content: ANSWER,
    stats: { tokens: 40, estimated: false, durationMs: 12_000 },
  }
  await screen(undefined, turn(reply), async () => {
    const row = onlyWorkRow()
    assert.equal(rowWords(row), "Thought it through", "nothing here measured it, so no number")
    assert.doesNotMatch(rowWords(row), /\d/, "no figure at all")
    assert.equal(expanded(row), "false", "and its list shut")
    assert.match(screenText(), /12\.0s/, "while the reply's stats still show its own duration")
  })
})

test("a stopped or failed reply keeps its run, its words in the row's list", async () => {
  host()
  const messages: Message[] = [
    ...turn({ id: "stopped", reasoningRuns: [run(REASONING)], status: "stopped" }),
    {
      id: "failed",
      conversationId: "",
      role: "assistant",
      content: "",
      reasoningRuns: [run(REASONING)],
      status: "error",
      statusText: "The host dropped the run.",
      createdAt: 3,
    },
  ]
  await screen(undefined, messages, async () => {
    const found = workRows()
    assert.equal(found.length, 2, "each reply keeps what arrived")
    for (const row of found) {
      assert.equal(rowWords(row), "Thought it through", "with no span measured")
      assert.equal(expanded(row), "false", "and its list shut")
    }
    assert.match(screenText(), /Stopped/, "the stopped reply says so")
    assert.match(screenText(), /The host dropped the run\./, "and the failed one says why")
    await click(found[0])
    assert.match(listBody(), /parse\.ts/, "its thinking still there, in the list")
  })
})

test("a reply with no thinking of its own draws no row", async () => {
  host()
  const messages: Message[] = [
    ...turn({ id: "empty", reasoningRuns: [], content: ANSWER }),
    {
      id: "blank",
      conversationId: "",
      role: "assistant",
      content: ANSWER,
      reasoningRuns: [run("  \n\t ")],
      status: "done",
      createdAt: 3,
    },
  ]
  await screen(undefined, messages, async () => {
    assert.equal(workRows().length, 0, "empty and whitespace-only thinking draw nothing")
  })
})

test("a row the reader opened stays open when the first call lands", async () => {
  host()
  const id = "stays-open"
  await screen(undefined, turn({ id, reasoningRuns: [run(REASONING)] }), async () => {
    await stream(id)
    await click(onlyWorkRow())
    assert.equal(expanded(onlyWorkRow()), "true", "the reader opened the row's list")
    await db.messages.put({
      ...(await db.messages.get(id))!,
      tools: [call("call-1")],
      reasoningRuns: [run(REASONING), run(SECOND, { afterToolId: "call-1" })],
    })
    await settle()
    assert.equal(expanded(onlyWorkRow()), "true", "and the call landing does not shut it")
    assert.match(listBody(), /then its blocks/, "the stretch that followed reads in it at once")
  })
})

test("the footer names what the turn is doing, and a live thought inside a row leaves it the word", async () => {
  host()
  const id = "status-footer"
  const TEXT = "I read the parser first."
  await screen(undefined, turn({ id, content: TEXT }), async () => {
    await stream(id)
    const line = workingLine()
    assert.ok(line, "the footer says what the turn is doing")
    assert.match(statusWords(), WRITING_WHOLE, "the words stand whole, untyped")
    assert.ok(statusLoader(), "and a loader turns beside them")

    // A call lands and the model thinks behind it: the row holds the thought, and the line says the
    // turn is thinking, since the row itself does not.
    await db.messages.put({
      ...(await db.messages.get(id))!,
      tools: [{ ...call("call-1"), contentOffset: TEXT.length }],
      reasoningRuns: [run(REASONING, { afterToolId: "call-1" })],
    })
    await settle()
    assert.ok(workingLine(), "the line still carries the turn's saying")
    assert.match(statusWords(), ROTATING_WHOLE, "now in its thinking word")
    await click(toolRow(document.body))
    assert.match(listBody(), /then its blocks/, "while the thought reads in the row's list")
  })
})

test("the tool group's row spins while a call runs, and is still once it lands", async () => {
  host()
  const id = "running-call"
  const TEXT = "I read the parser first."
  await screen(
    undefined,
    turn({
      id,
      content: TEXT,
      tools: [{ ...call("call-1"), status: "running", contentOffset: TEXT.length }],
    }),
    async () => {
      await stream(id)
      const group = toolRow(document.body)
      assert.ok(pulses(group), "the calls' row pulses while a call runs")
      assert.ok(missing("[data-slot=status-line]"), "and the footer leaves the saying to it")

      await db.messages.put({
        ...(await db.messages.get(id))!,
        tools: [{ ...call("call-1"), contentOffset: TEXT.length }],
      })
      await settle()
      assert.ok(!pulses(toolRow(document.body)), "and nothing pulses once the call has landed")
    },
  )
})

test("reduced motion stills the pulse rather than taking the words away", async () => {
  host()
  const id = "still-ring"
  await withReducedMotion(async () => {
    await screen(undefined, turn({ id, reasoningRuns: [run(REASONING)] }), async () => {
      await stream(id)
      const row = onlyWorkRow()
      assert.ok(saysThinking(rowWords(row)), "the row still says what the turn is doing")
      assert.ok(
        row.querySelector('[data-slot="work-label"]'),
        "and the words are the marked box the stylesheet breathes, which is where motion-safe decides it",
      )
    })
  })
})

test("a reply whose thinking is broken by tool calls reads each thought in the row it fell in", async () => {
  host()
  const messages = turn({
    id: "broken-by-calls",
    content: "I read the parser first.\n\nThen I kept its blocks.",
    tools: [call("call-1"), call("call-2", "read_file", "parse.ts")],
    reasoningRuns: [run(REASONING), run(SECOND, { afterToolId: "call-1" })],
  })
  await screen(undefined, messages, async () => {
    const rows = workRows()
    assert.equal(rows.length, 1, "one row holds both calls and the thinking between them")
    const box = item(rows[0])

    await click(rows[0])
    assert.equal(thoughts().length, 2, "the row of the first call holds both thoughts inside it")
    const both = thoughts().map((one) => one.textContent ?? "")
    assert.match(both[0], /then its blocks/, "the one that opened the reply reads first")
    assert.match(both[1], /blocks are what matter/, "and the one after the call reads under it")

    const text = leafWith(box, "I read the parser first.")
    assert.ok(text, "the reply's text is in that turn")
    assert.ok(follows(rows[0], text), "the row draws above the words that followed it")
  })
})

test("a thought after a question's call reads behind the card it followed", async () => {
  host()
  const ask: ToolEvent = {
    toolCallId: "ask-1",
    tool: "clarify",
    label: "Which parser?",
    status: "completed",
    startedAt: 2,
    contentOffset: 0,
  }
  const messages = turn({
    id: "card-thought",
    tools: [ask, call("call-1")],
    reasoningRuns: [
      run("Weighing the parser first."),
      run("Its blocks are what matter.", { afterToolId: "ask-1" }),
    ],
  })
  await screen(undefined, messages, async () => {
    const rows = workRows()
    assert.equal(
      rows.length,
      2,
      "the thought after the question's call draws a row of its own, behind its card",
    )
    await click(rows[0])
    assert.match(listBody(), /blocks are what matter/, "and the stretch reads there, not nowhere")
    assert.doesNotMatch(listBody(), /Weighing the parser first/, "with only its own stretch in it")
  })
})

test("a row that thought says nothing of it, whatever its stretches measured", async () => {
  host()
  const reply = (id: string, watches: (number | undefined)[]) => ({
    id,
    content: ANSWER,
    tools: [call("call-1")],
    reasoningRuns: [
      run(REASONING, { spanMs: watches[0] }),
      run("What the call printed.", { afterToolId: "call-1", spanMs: watches[1] }),
    ],
  })
  await screen(undefined, turn(reply("merged-watched", [3_000, 5_000])), async () => {
    const [row] = workRows()
    assert.equal(rowWords(row), "Ran a command", "the row says what it ran, and nothing of thinking")
    assert.doesNotMatch(
      row.getAttribute("aria-label") ?? "",
      /thought/i,
      "and its name says nothing of it either, measured or not",
    )
  })
  // A transcript rebuilt on another device carried a span onto one stretch only.
  await screen(undefined, turn(reply("merged-unwatched", [3_000, undefined])), async () => {
    const [row] = workRows()
    assert.doesNotMatch(
      row.getAttribute("aria-label") ?? "",
      /thought/i,
      "the same with one stretch unmeasured",
    )
    assert.doesNotMatch(row.getAttribute("aria-label") ?? "", /\d/, "never a count, nor a time")
  })
})

test("a row whose newest stretch still streams says nothing of it", async () => {
  host()
  const id = "streaming-in-a-row"
  const messages = turn({
    id,
    tools: [call("call-1")],
    reasoningRuns: [run(REASONING, { afterToolId: "call-1" })],
  })
  await screen(undefined, messages, async () => {
    await stream(id)
    const row = toolRow(document.body)
    assert.doesNotMatch(
      row.getAttribute("aria-label") ?? "",
      /thought/i,
      "the row says nothing of the stretch arriving in it",
    )
    assert.equal(expanded(row), "false", "with its list shut until a tap")
    await click(row)
    assert.match(listBody(), /then its blocks/, "holding the stretch still arriving")
  })
})

test("a steer and an answered approval leave each stretch in the row of its own call", async () => {
  host()
  const reply = "I read the parser first.\n\nThen I kept its blocks."
  const messages = turn({
    id: "broken",
    content: reply,
    status: "done",
    tools: [call("call-1", "terminal", "ls")],
    reasoningRuns: [run(REASONING), run(SECOND, { afterToolId: "call-1" })],
    approval: {
      runId: "run-1",
      description: "Read parse.ts",
      choices: ["once", "deny"],
      resolved: "once",
      contentOffset: 0,
      requestedAt: 1_500,
    },
    steers: [
      { id: "steer-1", text: "And its blocks?", contentOffset: reply.indexOf("Then"), at: 2 },
    ],
  })
  await screen(undefined, messages, async () => {
    const found = workRows()
    assert.equal(found.length, 1, "the breaks add no row")
    const box = item(found[0])
    const first = leafWith(box, "I read the parser first.")
    assert.ok(first, "the reply's first text is in that turn")
    assert.ok(follows(found[0], first), "with the row drawn above the text")
    const steer = leafWith(box, "And its blocks?")
    assert.ok(steer, "the steer sits where it reached the agent")
    assert.ok(follows(toolRow(box), steer), "below what it ran, where it happened")
    await click(found[0])
    assert.equal(thoughts().length, 2, "both stretches read in its list")
    assert.match(listBody(), /parse\.ts/, "the one before the call")
    assert.match(listBody(), /blocks are what matter/, "and the one after it")
  })
})

test("a reply stored before runs draws its thinking in the row of its call", async () => {
  host()
  const messages = turn({
    id: "old-shape",
    reasoning: `${REASONING}\n\n${SECOND}`,
    content: ANSWER,
    tools: [call("call-1")],
  })
  await screen(undefined, messages, async () => {
    const row = onlyWorkRow()
    assert.equal(rowWords(row), "Ran a command", "the row is the calls it ran, and nothing of its thought")
    assert.doesNotMatch(row.getAttribute("aria-label") ?? "", /thought/i, "and says nothing of thinking")
    await click(row)
    assert.match(listBody(), /blocks are what matter/, "holding all of it")
  })
})

test("while the turn waits on the user, the working line says so beside the pulsing row", async () => {
  host()
  const id = "waiting"
  const messages = turn({
    id,
    reasoningRuns: [run(REASONING)],
    approval: {
      runId: "run-1",
      description: "Read parse.ts",
      choices: ["once", "deny"],
      requestedAt: 1_500,
    },
  })
  await screen(undefined, messages, async () => {
    await stream(id)
    assert.ok(pulses(onlyWorkRow()), "the thinking is still arriving, so the row pulses")
    assert.match(screenText(), /Waiting for your approval…/, "waiting on the user is named")
    assert.equal(
      statusWords(),
      "Waiting for your approval…",
      "a line waiting on the reader says its words whole",
    )
    assert.ok(statusLoader(), "and its loader keeps turning, because the line is still live")
    assert.match(
      workingLine()!.className,
      /(^|\s)text-muted-foreground(\s|$)/,
      "the waiting line stands muted, like every state of the line",
    )
  })
})

test("a pending approval words the bar as the reply's foot words it", async () => {
  host()
  const id = "page-waiting"
  const messages = turn({
    id,
    approval: {
      runId: "run-1",
      description: "Read parse.ts",
      choices: ["once", "deny"],
      requestedAt: 1_500,
    },
  })
  await screen(undefined, messages, async () => {
    await stream(id)
    assert.equal(statusWords(), "Waiting for your approval…", "the foot words the wait whole")
    assert.equal(
      find('[data-slot="bar-word"]')?.textContent ?? "",
      statusWords(),
      "and the bar over the thread says the same",
    )
  })
})

test("a coding session's thread draws the same rows, in place, as the same reply in a chat", async () => {
  host()
  const reply = {
    id: "session-reply",
    tools: [call("call-1"), call("call-2", "read_file", "parse.ts")],
    reasoningRuns: [run(REASONING, { spanMs: 3_000 }), run(SECOND, { afterToolId: "call-2" })],
    content: ANSWER,
  }
  await screen(undefined, turn(reply), async () => {
    const chat = workRows()
    assert.equal(chat.length, 1, "a chat draws the reply's work as one row")
    assert.equal(
      rowWords(chat[0]),
      "Ran a command, read a file",
      "saying what it ran, and nothing of thinking",
    )
    assert.doesNotMatch(
      chat[0].getAttribute("aria-label") ?? "",
      /thought/i,
      "and its name claims nothing of the stretches it holds",
    )
  })
  await screen("project-1", turn(reply), async () => {
    assert.match(screenText(), /The parser reads it/, "the session draws the reply")
    const session = workRows()
    assert.equal(session.length, 1, "and the same row, as a chat does")
    const box = item(session[0])
    const answer = leafWith(box, "The parser reads it")
    assert.ok(answer, "the reply's own words are in that turn")
    assert.ok(follows(session[0], answer), "the row drawn above the words it led into")

    await db.messages.put({
      ...(await db.messages.get("session-reply"))!,
      content: "",
      status: "streaming",
      // A live turn's newest run hasn't ended, so it carries no span to read a number from.
      reasoningRuns: [run(REASONING), run(SECOND, { afterToolId: "call-2" })],
    })
    await settle()
    const streaming = workRows()
    assert.equal(streaming.length, 1, "a streaming session keeps its row")
    assert.equal(pulses(toolRow(document.body)), false, "no call runs, so the row holds still")
    assert.doesNotMatch(
      toolRow(document.body).getAttribute("aria-label") ?? "",
      /thought/i,
      "while its name says nothing of the stretch it holds",
    )
    await click(streaming[0])
    assert.match(listBody(), /parse\.ts/, "a tap opens the list here as well")

    await db.messages.put({
      ...(await db.messages.get("session-reply"))!,
      content: ANSWER,
      status: "done",
    })
    await settle()
    assert.equal(workRows().length, 1, "the answer draws no row of its own")
    assert.equal(expanded(workRows()[0]), "true", "and the list the reader opened stays open")
  })
})
