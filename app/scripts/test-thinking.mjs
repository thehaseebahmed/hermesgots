import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import {
  anchoredKept,
  appendThinking,
  carrySpans,
  closeRun,
  formatThoughtSpan,
  forgetRuns,
  noteRunThinking,
  replyFacts,
  runsOf,
  runsWithSpans,
  statusLineOf,
  thoughtSpan,
  threadLineOf,
  thinkingLabel,
  thinkingRows,
  watchedSpan,
  workTimeline,
} from "../src/lib/thinking.ts"

const source = (path) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")

test("a turn's thinking is kept in runs, one per stretch between tool calls", () => {
  let runs
  runs = appendThinking(runs, undefined, "Weighing the logs. ", false)
  runs = appendThinking(runs, undefined, "The rotations are the bulk.", false)
  assert.equal(runs.length, 1, "two deltas with no call between them are one run")
  assert.equal(runs[0].text, "Weighing the logs. The rotations are the bulk.")
  assert.equal(runs[0].afterToolId, undefined, "the run before any call sits at the top")

  runs = appendThinking(runs, "call-1", "Listing them, then.", false)
  assert.equal(runs.length, 2, "a call between two stretches starts a new run")
  assert.equal(runs[1].afterToolId, "call-1", "anchored to the call that broke it")
  assert.equal(runs[1].text, "Listing them, then.", "and carries only its own stretch")
  assert.equal(runs[0].text, "Weighing the logs. The rotations are the bulk.", "the first is kept")

  runs = appendThinking(runs, "call-2", "Nothing else will read them.", false)
  assert.deepEqual(
    runs.map((run) => run.afterToolId),
    [undefined, "call-1", "call-2"],
    "in arrival order, each after its own call",
  )
})

test("a whole reasoning block joins the run it continues with a blank line", () => {
  const once = appendThinking(undefined, undefined, "First piece.", true)
  const twice = appendThinking(once, undefined, "Second piece.", true)
  assert.equal(twice.length, 1, "with no call between them, one run")
  assert.equal(twice[0].text, "First piece.\n\nSecond piece.", "blocks are paragraphs")
  const delta = appendThinking(twice, undefined, " and it continues.", false)
  assert.equal(delta[0].text, "First piece.\n\nSecond piece. and it continues.", "a delta joins on")
})

test("the same anchor keeps growing its run, so a steer or an approval breaks nothing", () => {
  let runs = appendThinking(undefined, undefined, "Before the question. ", false)
  // The user answers; the model resumes with no call between.
  runs = appendThinking(runs, undefined, "After the question.", false)
  assert.equal(runs.length, 1, "no tool call started, so the stretch is one run")
  assert.equal(
    runs[0].afterToolId,
    undefined,
    "drawn where it began, not at the top of a second row",
  )
})

test("a stretch this device watched keeps the span it took on its own run", () => {
  const once = appendThinking(undefined, undefined, "Weighing it.", true, 12_000)
  assert.deepEqual(
    once,
    [{ text: "Weighing it.", spanMs: 12_000 }],
    "the run the block opened carries the span it was watched for",
  )
  const after = appendThinking(once, "call-1", "Then listing it.", true, 3_000)
  assert.equal(after.length, 2, "a stretch after a call is a run of its own")
  assert.equal(after[1].spanMs, 3_000, "with the span that stretch took")
  assert.equal(after[0].spanMs, 12_000, "and the run above keeps its own")
  const open = appendThinking(after, "call-2", "Still working.", true)
  assert.equal(open[2].spanMs, undefined, "a stretch nobody watched carries no span")
})

test("a stretch that continues a run adds its time, and an unwatched one takes the run's away", () => {
  const once = appendThinking(undefined, undefined, "Weighing it.", true, 12_000)
  const twice = appendThinking(once, undefined, "Then listing it.", true, 3_000)
  assert.equal(twice.length, 1, "no call between them, so one run")
  assert.equal(twice[0].spanMs, 15_000, "and the run claims both stretches it holds")
  const unmeasured = appendThinking(twice, undefined, "And more.", true)
  assert.equal(
    unmeasured[0].spanMs,
    undefined,
    "a stretch nobody watched takes the whole run's span: a sum over it would claim less",
  )
})

test("the runs a reply draws are the transcript's with this device's spans, else the ones it kept", () => {
  const kept = [
    { text: "Weighing it.", spanMs: 12_000 },
    { text: "Then listing it.", afterToolId: "call-1", spanMs: 3_000 },
  ]
  assert.deepEqual(
    runsWithSpans([{ text: "Weighing it." }], kept),
    [{ text: "Weighing it.", spanMs: 12_000 }],
    "a transcript run with the same words takes the span this device measured",
  )
  assert.deepEqual(
    runsWithSpans(
      [{ text: "Then listing it.", afterToolId: "call_host" }],
      [{ text: "Then listing it.", afterToolId: "call_stream", spanMs: 3_000 }],
    ),
    [{ text: "Then listing it.", afterToolId: "call_host", spanMs: 3_000 }],
    "an anchor a stream named and a transcript did not is still the same stretch by its words",
  )
  assert.deepEqual(
    runsWithSpans([], kept),
    kept,
    "a transcript with no runs of its own draws the kept ones",
  )
  assert.equal(runsWithSpans(undefined, undefined), undefined, "nothing either way")
})

test("a kept run anchored to a call the reply does not draw loses that anchor", () => {
  const kept = [
    { text: "Weighing it.", afterToolId: "live-0-2", spanMs: 12_000 },
    { text: "Then listing it.", afterToolId: "call_9f", spanMs: 3_000 },
  ]
  assert.deepEqual(
    anchoredKept(kept, new Set(["live-0-2"])),
    [
      { text: "Weighing it.", afterToolId: "live-0-2", spanMs: 12_000 },
      { text: "Then listing it.", spanMs: 3_000 },
    ],
    "the call this reply draws keeps its stretch; the one it never drew leaves it unanchored",
  )
})

test("a span is a stretch's first delta to its last, never less than nothing", () => {
  assert.equal(watchedSpan({ firstAt: 1_000, lastAt: 13_000 }), 12_000, "first delta to last")
  assert.equal(watchedSpan({ firstAt: 5_000, lastAt: 5_000 }), 0, "one delta is no time at all")
  assert.equal(
    watchedSpan({ firstAt: 5_000, lastAt: 4_000 }),
    0,
    "a clock that went backwards claims none of it",
  )
  assert.equal(watchedSpan(undefined), undefined, "nothing watched, nothing measured")
})

test("nothing empty is ever a run", () => {
  assert.deepEqual(
    appendThinking(undefined, "call-1", "", false),
    [],
    "an empty delta adds nothing",
  )
  const runs = appendThinking(undefined, "call-1", "Something.", false)
  assert.deepEqual(
    appendThinking(runs, "call-2", "", true),
    runs,
    "and an empty block does not open a row",
  )
})

test("appendThinking never mutates the array it was given", () => {
  const runs = appendThinking(undefined, undefined, "First.", false)
  const grown = appendThinking(runs, undefined, " More.", false)
  assert.notEqual(grown, runs, "a caller's array is not mutated under it")
  assert.notEqual(grown[0], runs[0], "nor the run object")
  assert.equal(runs[0].text, "First.", "so a flushed row cannot be rewritten in place")
  // An empty piece adds nothing, so there is nothing to copy: the same array comes back untouched.
  assert.equal(
    appendThinking(runs, undefined, "", false),
    runs,
    "and an empty delta copies nothing",
  )
})

test("a row stored before runs folds into one run at the top", () => {
  assert.deepEqual(runsOf({ reasoning: "It thought this." }), [{ text: "It thought this." }])
  assert.deepEqual(runsOf({}), [], "no thinking, no run")
  assert.deepEqual(
    runsOf({
      reasoning: "old",
      reasoningRuns: [{ text: "one" }, { text: "two", afterToolId: "c" }],
    }),
    [{ text: "one" }, { text: "two", afterToolId: "c" }],
    "runs win when a row carries both",
  )
})

test("the rows a reply draws are its runs, marked where the turn still thinks", () => {
  const [row] = thinkingRows({
    content: "",
    status: "streaming",
    reasoningRuns: [{ text: "Weighing it." }],
  })
  assert.equal(row.thinking, true, "the reply's newest run has no words still arriving")
  assert.equal(row.key, "run-0", "keyed by its place, as every drawn row is")

  const afterCall = thinkingRows({
    content: "Text.",
    status: "streaming",
    reasoningRuns: [{ text: "Quiet.", afterToolId: "c1" }],
    tools: [{ toolCallId: "c1", status: "completed", contentOffset: 5 }],
  })
  assert.equal(afterCall.length, 1, "the run after the call is the row that says its quiet")
  assert.equal(afterCall[0].thinking, true, "so it turns its loader")

  const done = thinkingRows({
    content: "Text.",
    status: "done",
    reasoningRuns: [{ text: "Weighing it." }],
  })
  assert.equal(done[0].thinking, false, "a reply done thinking draws its run without the loader")
})

test("a turn with no word of thinking draws no row at all", () => {
  assert.deepEqual(
    thinkingRows({ content: "", status: "streaming" }),
    [],
    "the turn works but its model has said nothing: the status line says so, not an empty row",
  )
  assert.deepEqual(
    thinkingRows({
      content: "Text.",
      status: "streaming",
      tools: [{ toolCallId: "c1", status: "completed", contentOffset: 5 }],
    }),
    [],
    "the quiet behind a call draws no row either, so nothing stands below the call it is about",
  )
  assert.deepEqual(
    thinkingRows({ content: "", status: "streaming", waiting: true }),
    [],
    "a turn waiting on the reader is the footer's line to say, not the row's",
  )
  assert.deepEqual(
    thinkingRows({ content: "", status: "streaming", statusText: "Context is compacting…" }),
    [],
    "the host's own status names what is happening, so no row joins it",
  )
  assert.deepEqual(
    thinkingRows({
      content: "",
      status: "streaming",
      tools: [{ toolCallId: "c1", status: "running", contentOffset: 0 }],
    }),
    [],
    "a call still running is its own row's to say",
  )
})

test("a run still thinking reads as thinking, span or not", () => {
  assert.equal(thinkingLabel({ thinking: true }), "Thinking…", "an open row says so")
  assert.equal(thinkingLabel({ thinking: true, spanMs: 12_000 }), "Thinking…", "even mid-stretch")
})

test("a run this device measured reads the number, in whole seconds", () => {
  assert.equal(thinkingLabel({ thinking: false, spanMs: 12_000 }), "Thought for 12s")
  assert.equal(thinkingLabel({ thinking: false, spanMs: 63_000 }), "Thought for 1m 3s")
  assert.equal(thinkingLabel({ thinking: false, spanMs: 400 }), "Thought for 1s", "a glance is 1s")
})

test("a run with no span measured reads that it thought it through", () => {
  const label = thinkingLabel({ thinking: false })
  assert.equal(label, "Thought it through", "no number, and no bare Thought")
  assert.doesNotMatch(label, /\d/, "no figure at all")
  assert.doesNotMatch(label, / for$/, 'no stray "for"')
})

test("the span formatter is whole seconds, rounded", () => {
  assert.equal(formatThoughtSpan(59_000), "59s")
  assert.equal(formatThoughtSpan(60_000), "1m 0s")
  assert.equal(formatThoughtSpan(61_000), "1m 1s")
  assert.equal(formatThoughtSpan(12_400), "12s")
  assert.equal(formatThoughtSpan(12_600), "13s")
})

test("a run's span is its first delta to its last, not the turn's", () => {
  noteRunThinking("span-run", 0, 1_000)
  noteRunThinking("span-run", 0, 5_000)
  assert.equal(
    closeRun("span-run", 0),
    4_000,
    "its first delta to its last, so the wait after it is not thinking",
  )
  assert.equal(closeRun("span-run", 0), undefined, "a span is measured once")

  noteRunThinking("span-run", 1, 40_000)
  noteRunThinking("span-run", 1, 42_000)
  assert.equal(closeRun("span-run", 1), 2_000, "a later run measures its own stretch")
})

test("a delta that lands after the run closed changes nothing", () => {
  noteRunThinking("late-run", 0, 1_000)
  noteRunThinking("late-run", 0, 5_000)
  assert.equal(closeRun("late-run", 0), 4_000)
  noteRunThinking("late-run", 0, 60_000)
  assert.equal(closeRun("late-run", 0), undefined, "the run keeps the span it measured")
})

test("closing a run nothing watched measures nothing", () => {
  assert.equal(closeRun("never-watched", 0), undefined, "no delta, no span")
  noteRunThinking("watched-elsewhere", 0, 1_000)
  assert.equal(closeRun("watched-elsewhere", 1), undefined, "index 1 was never watched")
  assert.equal(closeRun("watched-elsewhere", 0), 0, "the run it watched keeps what it measured")
})

test("a replacement resets what was measured for that reply", () => {
  noteRunThinking("replaced", 0, 1_000)
  noteRunThinking("replaced", 0, 9_000)
  forgetRuns("replaced")
  assert.equal(closeRun("replaced", 0), undefined, "the rebuilt reply measures afresh")
})

test("a transcript's run keeps the span the same run measured here", () => {
  const local = [
    { text: "one", spanMs: 12_000 },
    { text: "two", afterToolId: "c", spanMs: 3_000 },
  ]
  const fromHost = [{ text: "one" }, { text: "two", afterToolId: "c" }]
  assert.deepEqual(
    carrySpans(fromHost, local),
    [
      { text: "one", spanMs: 12_000 },
      { text: "two", afterToolId: "c", spanMs: 3_000 },
    ],
    "the same run, in the same place, keeps its number",
  )
  assert.deepEqual(
    carrySpans([{ text: "one" }, { text: "rewritten" }], local),
    [{ text: "one", spanMs: 12_000 }, { text: "rewritten" }],
    "a run whose text moved gets no span it did not measure",
  )
  assert.equal(carrySpans(undefined, local), undefined, "nothing from the host, nothing to carry")
  assert.deepEqual(carrySpans([{ text: "one" }], undefined), [{ text: "one" }], "nothing local")
})

test("a transcript's run keeps its span though a row arrived above it", () => {
  const local = [
    { text: "one", spanMs: 12_000 },
    { text: "two", afterToolId: "c", spanMs: 3_000 },
  ]
  assert.deepEqual(
    carrySpans(
      [
        { text: "one" },
        { text: "another run", afterToolId: "x" },
        { text: "two", afterToolId: "c" },
      ],
      local,
    ),
    [
      { text: "one", spanMs: 12_000 },
      { text: "another run", afterToolId: "x" },
      { text: "two", afterToolId: "c", spanMs: 3_000 },
    ],
    "a run is matched by the call it follows and its own words, not by its place",
  )
  assert.deepEqual(
    carrySpans(
      [{ text: "a" }, { text: "b" }],
      [
        { text: "a", spanMs: 1_000 },
        { text: "b", spanMs: 2_000 },
      ],
    ),
    [
      { text: "a", spanMs: 1_000 },
      { text: "b", spanMs: 2_000 },
    ],
    "two runs with no call between them are matched in the order they arrived",
  )
})


test("a work row lists each thought where it fell, between the calls it broke", () => {
  const run = (key, afterToolId) => ({
    key,
    text: key,
    thinking: false,
    ...(afterToolId ? { afterToolId } : {}),
  })
  const tools = [{ toolCallId: "c1" }, { toolCallId: "c2" }]
  const shape = (items) =>
    items.map((one) =>
      one.kind === "call" ? `call:${tools[one.index].toolCallId}` : `thought:${one.run.key}`,
    )

  assert.deepEqual(
    shape(workTimeline(tools, [run("top"), run("after-1", "c1"), run("after-2", "c2")])),
    ["thought:top", "call:c1", "thought:after-1", "call:c2", "thought:after-2"],
    "each thought follows the call it came after, and the last one still ends the list",
  )
  assert.deepEqual(
    shape(workTimeline(tools, [])),
    ["call:c1", "call:c2"],
    "a row that never thought lists its calls alone",
  )
  assert.deepEqual(
    shape(workTimeline([{ toolCallId: "c1" }], [run("only")])),
    ["thought:only", "call:c1"],
    "thinking before the first call opens the list",
  )
  assert.deepEqual(
    shape(workTimeline([], [run("a"), run("b")])),
    ["thought:a", "thought:b"],
    "a row handed no call is its thinking alone",
  )
  assert.deepEqual(
    shape(workTimeline(tools, [run("from elsewhere", "c-elsewhere")])),
    ["call:c1", "call:c2", "thought:from elsewhere"],
    "a run anchored to a call this row doesn't draw follows the last one it does",
  )
  assert.deepEqual(
    shape(workTimeline(tools, [run("first", "c1"), run("second", "c1")])),
    ["call:c1", "thought:first", "thought:second", "call:c2"],
    "two stretches after one call keep the order they arrived in",
  )
})

test("a row's span is the sum of its runs, and none where one went unwatched", () => {
  assert.equal(thoughtSpan([]), undefined, "no thinking is nothing to claim")
  assert.equal(
    thoughtSpan([{ spanMs: 3_000 }, { spanMs: 5_000 }]),
    8_000,
    "a row adds the spans it watched",
  )
  assert.equal(
    thoughtSpan([{ spanMs: 3_000 }, {}]),
    undefined,
    "one unmeasured stretch disqualifies the sum",
  )
})

test("the foot of a reply says one thing: its line, its count, or nothing", () => {
  const working = { status: "streaming", activity: "Writing…" }

  assert.deepEqual(
    statusLineOf({ ...working, thinks: true }),
    undefined,
    "a thought row above already says the turn is thinking, so no line joins it",
  )
  assert.deepEqual(
    statusLineOf({ ...working, runningCall: true }),
    undefined,
    "a call running is its own row's to say",
  )
  assert.deepEqual(
    statusLineOf({ ...working, waiting: true, activity: "Waiting for your answer" }),
    { text: "Waiting for your answer", count: "none", countLoader: false },
    "the wait words take the busy words' place, and keep the line live",
  )
  assert.deepEqual(
    statusLineOf({ ...working, count: 2, countShown: true }),
    { text: "Writing…", count: "suffix", countLoader: false },
    "the count rides the words, and the line's one loader serves both",
  )
  assert.deepEqual(
    statusLineOf({ status: "streaming", runningCall: true, count: 2, countShown: true }),
    { count: "alone", countLoader: false },
    "with a call running the line says only the count, and turns no second loader",
  )
  assert.deepEqual(
    statusLineOf({ status: "done", count: 2, countShown: true }),
    { count: "alone", countLoader: true },
    "a finished turn's count is the line's only words, and its loader turns in the blue",
  )
  assert.deepEqual(
    statusLineOf({ status: "done", count: 2, countShown: false }),
    undefined,
    "a finished reply with nothing at work draws no line at all",
  )
  assert.deepEqual(
    statusLineOf({ status: "done", count: 0, countShown: true }),
    undefined,
    "and a count of nothing is no count",
  )
  assert.equal(
    statusLineOf({ status: "error", activity: "Writing…" }),
    undefined,
    "a reply that failed wears its error where the line would stand",
  )
  assert.equal(
    statusLineOf({ status: "stopped", activity: "Writing…" }),
    undefined,
    'and a stopped one wears "Stopped" there',
  )
})

test("the thread draws one live row, and the count rides it", () => {
  const working = { status: "streaming", activity: "Writing…" }

  assert.deepEqual(
    threadLineOf({ running: 1, reply: working }),
    { text: "Writing…", count: "suffix", countLoader: false },
    "the reply's own line holds the count, riding its words",
  )
  assert.deepEqual(
    threadLineOf({ running: 1, reply: { status: "done" } }),
    { count: "alone", countLoader: true },
    "a finished reply's line is the count alone, its loader turning in the blue",
  )
  assert.equal(
    threadLineOf({ running: 1, reply: { status: "error" } }),
    undefined,
    "a reply that failed draws no line for the count to ride, so none is drawn",
  )
  assert.deepEqual(
    threadLineOf({ running: 1 }),
    { count: "alone", countLoader: false },
    "with no reply to speak for, the count stands on the thread's own row, turning no loader",
  )
  assert.equal(
    threadLineOf({ running: 0 }),
    undefined,
    "and with nothing to say the thread draws no row at all",
  )
})

test("a reply's facts are read off its own row", () => {
  const facts = replyFacts(
    {
      status: "streaming",
      content: "",
      approval: { resolved: undefined },
      tools: [{ toolCallId: "t-1", status: "running", contentOffset: 0 }],
      reasoningRuns: [{ text: "Weighing it." }],
    },
    "Thinking…",
  )
  assert.equal(facts.waiting, true, "an unresolved approval is a reply waiting on the reader")
  assert.equal(facts.runningCall, true, "and a call with no result is still running")
  assert.equal(
    facts.thinks,
    false,
    "a reply whose work row holds a call leaves the thinking word to its line",
  )
  assert.equal(facts.activity, "Thinking…")
  // A reply that only thought has no call for its line to leave the word to, so its row says it.
  assert.equal(
    replyFacts({ status: "streaming", content: "", reasoningRuns: [{ text: "Weighing it." }] }).thinks,
    true,
    "a reply with no call at all says thinking on its own row",
  )
  assert.deepEqual(
    replyFacts(
      {
        status: "done",
        content: "It is done.",
        approval: { resolved: "once" },
        clarify: { resolved: "timed_out" },
      },
      "Writing…",
    ),
    { status: "done", waiting: false, runningCall: false, thinks: false, activity: "Writing…" },
    "an answered prompt is not a wait, and a finished reply is not thinking",
  )
})

test("thinking.ts still reaches nothing", () => {
  const here = source("../src/lib/thinking.ts")
  assert.doesNotMatch(here, /^[ \t]*(?:import|export)\b.*\bfrom\b/m, "no module is reached")
  assert.doesNotMatch(here, /\bimport\s*\(/, "and nothing is loaded on demand")
  for (const token of ["dexie", "indexeddb", "localstorage", "sessionstorage"]) {
    assert.ok(!here.toLowerCase().includes(token), `nothing here touches ${token}`)
  }
})
