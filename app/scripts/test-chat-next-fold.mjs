import assert from "node:assert/strict"
import test from "node:test"

import { drawnWordsOf, foldTurns } from "../src/chat-next/fold.ts"
import { messagesOf } from "../src/chat-next/messages.ts"
import { attachmentsText, marker } from "../src/lib/attachment-text.ts"
import { mentionText } from "../src/lib/mention-marker.ts"
import { pointText } from "../src/lib/point-marker.ts"
import { retryText } from "../src/lib/retry-message.ts"
import { durableUserRow } from "./host-row.mjs"
import { kinds, recorded } from "./chat-next-fixtures.ts"

const fixture = recorded("sky-blue.transcript.json")

// A real 1x1 PNG, so the fake host commits bytes the way the host's own sniffing accepts them.
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg=="

const row = (id, role, content, extra = {}) => ({ id, role, content, ...extra })
const said = (turn) =>
  turn.parts.flatMap((part) => (part.kind === "text" ? [part.text] : [])).join("\n\n")

test("one request and the fourteen rows the host wrote for it fold into a single turn", () => {
  const turns = foldTurns(fixture.data)
  assert.equal(turns.length, 1)
  assert.match(turns[0].user, /^Do these steps in order/)
})

test("a turn's reply keeps its words and its calls in the order the host wrote them", () => {
  const [turn] = foldTurns(fixture.data)
  assert.deepEqual(
    turn.parts.map((part) => part.kind),
    ["text", "tools", "text"],
  )
  assert.equal(turn.parts[0].text, "I'll work through these in order.")
  assert.match(turn.parts[2].text, /^All six steps are done/)
  assert.match(turn.parts[2].text, /# Why the Sky Is Blue/)
})

test("a row's own time lands on the words it wrote, a steer's included", () => {
  const turns = foldTurns([
    row(1, "user", "Check the log", { timestamp: 100 }),
    row(2, "assistant", "On it.", { timestamp: 101 }),
    row(3, "user", "Any news?", { timestamp: 105, display_kind: "steer" }),
    row(4, "assistant", "All quiet.", { timestamp: 106, finish_reason: "stop" }),
  ])
  assert.equal(turns.length, 1)
  assert.equal(turns[0].at, 100_000)
  assert.deepEqual(
    turns[0].parts.map((part) => [part.kind, part.at]),
    [
      ["text", 101_000],
      ["steer", 105_000],
      ["text", 106_000],
    ],
  )
})

test("every call joins the one run of calls and takes its result from the row that answers it", () => {
  const [turn] = foldTurns(fixture.data)
  const calls = turn.parts[1].calls
  assert.equal(calls.length, 8)
  assert.deepEqual(
    calls.map((call) => call.name),
    [
      "todo_list",
      "todo_list",
      "terminal",
      "read_file",
      "terminal",
      "todo_list",
      "todo_list",
      "todo_list",
    ],
  )
  assert.ok(
    calls.every((call) => typeof call.result === "string"),
    "each call has its result",
  )
  assert.match(calls[2].result, /hello from fixture/)
})

test("an assistant row with no words draws no text of its own", () => {
  const turns = foldTurns([
    row(1, "user", "go"),
    row(2, "assistant", "", {
      tool_calls: [{ id: "a", type: "function", function: { name: "terminal", arguments: "{}" } }],
    }),
    row(3, "tool", "{}", { tool_call_id: "a", tool_name: "terminal" }),
    row(4, "assistant", "done"),
  ])
  assert.deepEqual(
    turns[0].parts.map((part) => part.kind),
    ["tools", "text"],
  )
})

test("each user row starts the next turn", () => {
  const turns = foldTurns([
    row(1, "user", "one"),
    row(2, "assistant", "first"),
    row(3, "user", "two"),
    row(4, "assistant", "second"),
  ])
  assert.deepEqual(
    turns.map((turn) => [turn.user, turn.parts[0].text]),
    [
      ["one", "first"],
      ["two", "second"],
    ],
  )
})

test("every notice Hermes writes in the user's place is a wake turn, not their message", () => {
  // Each row below is the host's own input, named by what wrote it: one process's completion (the
  // reported one), a process killed at `(exit code -15, SIGTERM)`, the two batch headers the gateway
  // writes, a fan-out of subagent delegations, a watch hit, and the watch machinery's note. A batch
  // header and a subagent's delivery folded this way already; none of the others may draw as a
  // bubble of the user's, which is what a lone completion did before this case existed.
  const notices = {
    "one completion":
      "[IMPORTANT: Background process proc_1b09e4cc2f43 completed normally (exit code 0).\n" +
      "Command: cd ~/apps/penpot && docker compose pull\n" +
      "Output:\na4b15ce15012 Pull complete\n" +
      "]",
    "a killed process":
      "[IMPORTANT: Background process proc_4a73fc955a completed (exit code -15, SIGTERM).\n" +
      "Command: pnpm dev\nOutput:\n]",
    "the gateway's coalesced batch":
      "[IMPORTANT: 2 background processes completed for this session.\n" +
      "Treat these results as one completion batch and send at most one consolidated user-facing response.]",
    "the busy session's fold":
      "[IMPORTANT: 2 background process results arrived while this session was busy. Treat them as one " +
      "batch and give one consolidated response; preserve failures and actionable results.]",
    "a subagent fan-out":
      "[IMPORTANT: 2 background subagent delegations completed for this session. Treat these results as " +
      "one completion batch and send at most one consolidated user-facing response.]",
    "a watched process":
      '[IMPORTANT: Background process proc_9c1 matched watch pattern "ERROR".\nMatched output:\nboom]',
    "the watch machinery":
      "[IMPORTANT: Watch-pattern overflow: >200 matches in a minute for proc_9c1]",
  }
  for (const [what, notice] of Object.entries(notices)) {
    const turns = foldTurns([
      row(1, "user", "pull the images in the background"),
      row(2, "assistant", "Pulling — I'll say when it's done.", { finish_reason: "stop" }),
      row(3, "user", notice, { display_kind: "internal_notification" }),
      row(4, "assistant", "Done; the exporter image is up to date.", { finish_reason: "stop" }),
    ])
    assert.equal(turns.length, 2, `${what}: the request's turn and the wake turn`)
    assert.equal(turns[1].wake, true, `${what}: the notice starts the wake turn`)
    assert.equal(turns[1].user, "", `${what}: and carries no request of the user's`)
    assert.equal(said(turns[1]), "Done; the exporter image is up to date.", `${what}: only the reply draws`)
    assert.equal(drawnWordsOf(row(3, "user", notice)), "", `${what}: nor does the thread list draw it`)
  }
  // A message of the user's that merely opens on the same words is still theirs.
  const mine = row(5, "user", "[IMPORTANT: my pull keeps dying — read the log before you answer.]")
  assert.equal(foldTurns([mine])[0].user, mine.content)
})

// The states recorded from a real host while a run was going (session gots-fixture-events-2).
test("a turn is done only when its last row is an assistant row that made no call and says why it stopped", () => {
  const user = row(1, "user", "go")
  const calling = row(2, "assistant", "", {
    finish_reason: "tool_calls",
    tool_calls: [{ id: "a", type: "function", function: { name: "terminal", arguments: "{}" } }],
  })
  const result = row(3, "tool", "{}", { tool_call_id: "a", tool_name: "terminal" })
  const stop = row(4, "assistant", "done", { finish_reason: "stop" })
  const done = (...rows) => foldTurns(rows)[0].done
  assert.equal(done(user), false, "only the request written")
  assert.equal(done(user, calling), false, "a call made, no result yet")
  assert.equal(done(user, calling, result), false, "a result in, no reply yet")
  assert.equal(done(user, calling, result, stop), true, "the reply is written")
  assert.equal(foldTurns(fixture.data)[0].done, true, "the recorded session's one turn")
})

test("a turn recorded from v0.22.5 folds the same way: four calls with their results, then the reply", () => {
  const [turn] = foldTurns(recorded("multi-reader.transcript.json").data)
  assert.equal(turn.done, true)
  const calls = turn.parts.flatMap((part) => (part.kind === "tools" ? part.calls : []))
  assert.equal(calls.length, 4)
  assert.ok(
    calls.every((call) => typeof call.result === "string"),
    "each call has its result",
  )
  assert.equal(turn.parts.at(-1).kind, "text", "the turn ends on its reply")
})

test("a request's attachment markers are its files, not its words", () => {
  const photo = {
    id: "a",
    name: "sky.jpg",
    type: "image/jpeg",
    size: 2048,
    image: true,
    path: "/h/sky.jpg",
  }
  const notes = { id: "b", name: "notes.md", type: "text/markdown", size: 512, path: "/h/notes.md" }
  // Written the way every send writes it, then kept by the host as the request's own row.
  const content = attachmentsText("What's in these?", [photo, notes])
  const [turn] = foldTurns([
    row(1, "user", content),
    row(2, "assistant", "A sky and a list.", { finish_reason: "stop" }),
  ])
  assert.equal(turn.user, "What's in these?")
  assert.deepEqual(turn.files, [
    { name: "sky.jpg", type: "image/jpeg", size: 2048, image: true, path: "/h/sky.jpg" },
    { name: "notes.md", type: "text/markdown", size: 512, image: false, path: "/h/notes.md" },
  ])
})

test("a request the host committed a photo for folds the same as it was sent", () => {
  const photo = { id: "a", name: "sky.jpg", type: "image/jpeg", size: 2048, image: true, path: "/h/sky.jpg" }
  const content = durableUserRow([
    { type: "text", text: "What's in these?" },
    { type: "text", text: marker(photo) },
    { type: "image_url", image_url: { url: PNG } },
  ])
  assert.match(content, /^What's in these\?\n\n\[Image attached at: /, "the hint lands with the words")
  const [turn] = foldTurns([
    row(1, "user", content),
    row(2, "assistant", "A sky.", { finish_reason: "stop" }),
  ])
  assert.equal(turn.user, "What's in these?")
  assert.deepEqual(turn.files, [
    { name: "sky.jpg", type: "image/jpeg", size: 2048, image: true, path: "/h/sky.jpg" },
  ])
})

test("a photo the host's row named folds with the flag that keeps it off the wire", () => {
  const content = ["look", "", "[Image attached at: /c/native-inputs/abc/api_abc.jpg]", "[screenshot]"].join(
    "\n",
  )
  const [turn] = foldTurns([row(1, "user", content), row(2, "assistant", "A sky.", { finish_reason: "stop" })])
  assert.equal(turn.user, "look")
  assert.equal(turn.files[0].host, true, "the retry path can still tell it was never the user's file")
})

test("a request with no attachments carries no files", () => {
  const [turn] = foldTurns([row(1, "user", "Just words.")])
  assert.equal(turn.files, undefined)
})

test("a steer goes on the reply it steered, without the marker Hermes wraps it in", () => {
  const turns = foldTurns([
    row(1, "user", "Write a poem"),
    row(2, "assistant", "", {
      tool_calls: [{ id: "c1", function: { name: "terminal", arguments: "{}" } }],
    }),
    row(3, "tool", "{}", { tool_call_id: "c1" }),
    row(
      4,
      "user",
      "[OUT-OF-BAND USER MESSAGE — sent while you worked]\nMake it rhyme\n[/OUT-OF-BAND USER MESSAGE]",
      {
        display_kind: "steer",
      },
    ),
    row(5, "assistant", "Roses are red.", { finish_reason: "stop" }),
  ])
  assert.equal(turns.length, 1, "a steer opens no turn")
  assert.deepEqual(
    turns[0].parts.map((part) => part.kind),
    ["tools", "steer", "text"],
  )
  assert.equal(turns[0].parts[1].text, "Make it rhyme")
})

test("a steer's file is not its words", () => {
  const file = {
    id: "f",
    name: "notes.md",
    type: "text/markdown",
    size: 40,
    image: false,
    path: "/h/notes.md",
  }
  const turns = foldTurns([
    row(1, "user", "Write a poem"),
    row(2, "assistant", "Here it comes.", { finish_reason: "stop" }),
    row(3, "user", attachmentsText("Make it rhyme", [file]), { display_kind: "steer" }),
  ])
  const steered = turns[0].parts.find((part) => part.kind === "steer")
  assert.equal(steered.text, "Make it rhyme")
})

test("a failed turn's row ends the turn and keeps the host's words, not as a reply", () => {
  const turns = foldTurns([
    row(1, "user", "Connect my office"),
    row(2, "assistant", "Your request was not processed.", { display_kind: "failed_turn" }),
    row(3, "user", "Something else"),
    row(4, "assistant", "Your request was not processed.", { display_kind: "failed_turn" }),
  ])
  assert.deepEqual(
    turns.map((turn) => [turn.done, turn.failed?.text, turn.parts.length]),
    [
      [true, "Your request was not processed.", 0],
      [true, "Your request was not processed.", 0],
    ],
  )
})

test("a marked row folds to its words, its points and its mentions, and no row draws their markers", () => {
  const total = { label: "The total", selector: "#total" }
  const pick = { name: "Weekly review", kind: "session", id: "gots-abc" }
  const notes = {
    id: "f",
    name: "notes.md",
    type: "text/markdown",
    size: 40,
    image: false,
    path: "/h/notes.md",
  }
  // Written the way every send writes it, and peeled the way every reader peels it: the words, then
  // the point lines, then the mention lines, then the files.
  const content = attachmentsText(mentionText(pointText("Split the total by week", [total]), [pick]), [
    notes,
  ])
  const turns = foldTurns([
    row(1, "user", content),
    row(2, "assistant", "Done.", { finish_reason: "stop" }),
  ])
  assert.equal(turns[0].user, "Split the total by week", "the words alone")
  assert.deepEqual(turns[0].points, [total], "the point the words pointed at")
  assert.deepEqual(turns[0].mentions, [pick], "and the session they named")
  assert.deepEqual(
    turns[0].files?.map((file) => file.name),
    ["notes.md"],
    "the files still ride with them",
  )
  const drawn = messagesOf("chat", turns)
    .map((one) => one.content)
    .join("\n")
  assert.equal(drawn.includes("[POINT"), false, "no row of the thread draws the point's line")
  assert.equal(drawn.includes("[MENTION"), false, "and no row draws the mention's")
})

test("a failed turn keeps when the host wrote its failed row", () => {
  const [dated] = foldTurns([
    row(1, "user", "Connect my office", { timestamp: 100 }),
    row(2, "assistant", "no", { timestamp: 101, display_kind: "failed_turn" }),
  ])
  assert.equal(dated.failedAt, 101_000)
  const [undated] = foldTurns([
    row(1, "user", "Connect my office"),
    row(2, "assistant", "no", { display_kind: "failed_turn" }),
  ])
  assert.equal(undated.failedAt, undefined, "a row with no time gives the turn none")
})

test("a retry row opens its own turn and draws no bubble for it", () => {
  const turns = foldTurns([
    row(1, "user", "Connect my office", { timestamp: 100 }),
    row(2, "assistant", "Your request was not processed.", {
      timestamp: 101,
      display_kind: "failed_turn",
    }),
    row(3, "user", retryText("Connect my office"), { timestamp: 102 }),
    row(4, "assistant", "Here is how.", { timestamp: 103, finish_reason: "stop" }),
  ])
  assert.equal(turns.length, 2, "the turn that failed, then the answer to the retry")
  const [failed, answered] = turns
  assert.equal(failed.user, "Connect my office", "the failed turn keeps the request it ran")
  assert.equal(failed.failed?.text, "Your request was not processed.")
  assert.equal(answered.retry, true, "the turn says it is a retry")
  assert.equal(
    answered.user,
    "Connect my office",
    "and keeps the request it re-asks, which a second failure asks again with",
  )
  assert.deepEqual(kinds(answered), ["text"], "its answer is the turn's own words")
  assert.equal(said(answered), "Here is how.")
  assert.equal(
    JSON.stringify(turns).includes("RETRY"),
    false,
    "the markers reach no word of the thread",
  )
})

test("a retry draws no request row, so a thread of one reads as its answer alone", () => {
  const drawn = messagesOf(
    "chat",
    foldTurns([
      row(3, "user", retryText("Connect my office"), { timestamp: 102 }),
      row(4, "assistant", "Here is how.", { timestamp: 103, finish_reason: "stop" }),
    ]),
  )
  assert.deepEqual(
    drawn.map((one) => [one.role, one.content]),
    [["assistant", "Here is how."]],
    "no empty bubble, and no header",
  )
})

test("a failed turn the next turn asks again stays, with everything it did", () => {
  const failed = (id) => row(id, "assistant", "no", { display_kind: "failed_turn" })
  const turns = foldTurns([
    row(1, "user", "Connect my office"),
    failed(2),
    row(3, "user", "Connect my office"),
    failed(4),
    row(5, "user", "Connect my office"),
    row(6, "assistant", "Here is how.", { finish_reason: "stop" }),
  ])
  assert.deepEqual(
    turns.map((turn) => [turn.user, turn.failed?.text]),
    [
      ["Connect my office", "no"],
      ["Connect my office", "no"],
      ["Connect my office", undefined],
    ],
  )
  assert.equal(turns[2].parts[0].text, "Here is how.")
})
