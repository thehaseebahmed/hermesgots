/**
 * The reducer: what a run's events do to the thread, event by event, with the shapes recorded from
 * Hermes 0.22.5.
 */
import assert from "node:assert/strict"
import test from "node:test"

import type { RunEvent } from "@/chat-next/api"
import {
  initial,
  reduce,
  threadTurns,
  wantsCommandWords,
  type ThreadState,
  type Waiting,
} from "@/chat-next/state"
import { questionAt } from "@/lib/clarify"
import type { Row } from "@/chat-next/fold"
import { events as recordedEvents, fixture as recorded } from "./chat-next-fixtures.ts"
import { NOTE, stored } from "./progress-reminder-fixture.ts"

/** Plays events into a thread that has just sent a turn. */
function play(events: RunEvent[]): ThreadState {
  return events.reduce<ThreadState>(
    (state, event) => reduce(state, { type: "run", event }),
    reduce(initial, { type: "sent", user: "go" }),
  )
}

const calls = (state: ThreadState) =>
  threadTurns(state)
    .at(-1)!
    .parts.flatMap((part) => (part.kind === "tools" ? part.calls : []))

/** What the drawn cards read, question by question: the answers a call's result lists. */
const answers = (state: ThreadState) =>
  calls(state).flatMap((call) => {
    if (!call.result) return []
    const responses: { user_response?: string }[] = JSON.parse(call.result).responses ?? []
    return responses.map((one) => one.user_response)
  })

/** The question a run waits on, as the run's status and its `clarify.request` both carry it. */
const PROMPT: Waiting = {
  kind: "question",
  run: "r",
  promptId: "p1",
  generation: 1,
  question: "Tea?",
  choices: ["yes", "no"],
  multiSelect: false,
}

const PROMPT_ROWS: Row[] = [
  { id: 1, role: "user", content: "go" },
  {
    id: 2,
    role: "assistant",
    content: "",
    finish_reason: "tool_calls",
    tool_calls: [{ id: "c1", function: { name: "clarify", arguments: "{}" } }],
  },
]

/** The row the agent wrote when it made a call of two questions, as the thread reads it. */
const CALL_ROWS: Row[] = [
  { id: 1, role: "user", content: "go" },
  {
    id: 2,
    role: "assistant",
    content: "",
    finish_reason: "tool_calls",
    tool_calls: [
      {
        id: "c1",
        function: {
          name: "clarify",
          arguments: JSON.stringify({
            questions: [
              { question: "Tea?", choices: ["yes", "no"] },
              { question: "Sugar?", choices: ["yes", "no"] },
            ],
          }),
        },
      },
    ],
  },
]

/** The key the two-question call above is filed under: the card's own, from the call's questions. */
const CALL_KEY = "call:Tea?\u0000Sugar?"

/** A turn that finished: what a thread holds above the turn a later question is asked in. */
const FINISHED: Row[] = [
  { id: 1, role: "user", content: "go" },
  { id: 2, role: "assistant", content: "Done.", finish_reason: "stop" },
]

/** A page that has joined run `r` and read its question off the run's own status. */
const RAISED: ThreadState = reduce(reduce(initial, { type: "attach", run: "r" }), {
  type: "waiting",
  waiting: PROMPT,
})

/** A thread that sent a turn with *Show progress reminders* read as `on`, then played `events`. */
const playWith = (on: boolean, events: RunEvent[]) => {
  const sent = reduce(initial, { type: "sent", user: "go" })
  return events.reduce<ThreadState>(
    (state, event) => reduce(state, { type: "run", event }),
    reduce(sent, { type: "reminders", on }),
  )
}

const parts = (state: ThreadState) => threadTurns(state).at(-1)!.parts

test("with the switch on, a refusal becomes a row of its own where the call was", () => {
  const state = playWith(true, [
    { event: "tool.started", tool: "read_file", tool_call_id: "A" },
    { event: "tool.started", tool: "read_file", tool_call_id: "B" },
    { event: "tool.completed", tool: "read_file", tool_call_id: "A", preview: stored(NOTE) },
  ])
  const kinds = parts(state).map((part) => part.kind)
  assert.deepEqual(kinds, ["reminder", "tools"], "the note stands where A was, B after it")
  const reminder = parts(state).find((part) => part.kind === "reminder")
  assert.equal(
    reminder?.kind === "reminder" ? reminder.note : undefined,
    NOTE,
    "the note the host wrote, unmodified",
  )
  assert.deepEqual(
    calls(state).map((call) => call.id),
    ["B"],
    "the group beside it counts only the call that ran",
  )
})

test("with the switch off, the refusal is dropped exactly as before", () => {
  const state = playWith(false, [
    { event: "tool.started", tool: "read_file", tool_call_id: "A" },
    { event: "tool.started", tool: "read_file", tool_call_id: "B" },
    { event: "tool.completed", tool: "read_file", tool_call_id: "A", preview: stored(NOTE) },
  ])
  assert.equal(
    parts(state).some((part) => part.kind === "reminder"),
    false,
    "no row is drawn",
  )
  assert.deepEqual(
    calls(state).map((call) => call.id),
    ["B"],
  )
})

test("a refusal with no running call still lands, at the reply's end", () => {
  const state = playWith(true, [
    { event: "tool.started", tool: "read_file", tool_call_id: "A" },
    { event: "tool.completed", tool: "read_file", tool_call_id: "ghost", preview: stored(NOTE) },
  ])
  assert.deepEqual(
    parts(state).map((part) => part.kind),
    ["tools", "reminder"],
    "nothing matched, so the note follows what was drawn",
  )
  assert.deepEqual(
    calls(state).map((call) => call.id),
    ["A"],
    "the call it was about is untouched",
  )
})

test("a call's result lands on the call it names, whichever order the calls complete in", () => {
  const state = play([
    { event: "tool.started", tool: "terminal", tool_call_id: "A" },
    { event: "tool.started", tool: "terminal", tool_call_id: "B" },
    { event: "tool.completed", tool: "terminal", tool_call_id: "B", preview: "result of B" },
    { event: "tool.completed", tool: "terminal", tool_call_id: "A", preview: "result of A" },
  ])
  assert.deepEqual(
    calls(state).map((call) => [call.id, call.result]),
    [
      ["A", "result of A"],
      ["B", "result of B"],
    ],
  )
})

test("a call keeps the id the host gave it, so the transcript's row for it is the same call", () => {
  const transcript = JSON.parse(recorded("multi-reader.transcript.json")).data as {
    tool_calls?: { id: string }[] | null
  }[]
  const inTranscript = transcript.flatMap((row) => row.tool_calls ?? []).map((call) => call.id)
  const events = recordedEvents<RunEvent>("multi-reader.events.sse")
  const state = play(events)
  assert.deepEqual(
    calls(state).map((call) => call.id),
    inTranscript,
    "the ids on the live events are the ids the transcript holds",
  )
  assert.ok(
    calls(state).every((call) => call.result !== undefined),
    "every call completed",
  )
})

test("an approval request is a wait until the host says it is settled", () => {
  const events = recordedEvents<RunEvent>("approval-v22.events.sse")
  const request = events.findIndex((event) => event.event === "approval.request")
  const settled = events.findIndex((event) => event.event === "approval.settled")
  assert.ok(request >= 0 && settled > request, "the recording has both")
  const waiting = play(events.slice(0, request + 1)).waiting
  assert.equal(waiting?.kind, "approval")
  assert.equal(
    waiting?.kind === "approval" && waiting.command,
    "rm -rf /tmp/gots-approval-fixture-does-not-exist",
  )
  assert.equal(
    play(events.slice(0, settled + 1)).waiting,
    undefined,
    "the card goes once it is settled",
  )
})

test("a run's status and its stream describe the same approval, so a late follower sees what an early one did", () => {
  const status = JSON.parse(recorded("approval-v22.status.json")) as {
    status: string
    pending_controls: {
      kind: string
      prompt_id: string
      execution_generation: number
      command: string
      choices: string[]
    }[]
  }
  const request = recordedEvents<RunEvent>("approval-v22.events.sse").find(
    (event) => event.event === "approval.request",
  )!
  const [pending] = status.pending_controls
  assert.equal(status.status, "waiting_for_approval")
  assert.deepEqual(
    [
      pending.kind,
      pending.prompt_id,
      pending.execution_generation,
      pending.command,
      pending.choices,
    ],
    ["approval", request.prompt_id, request.execution_generation, request.command, request.choices],
  )
})

test("a question is a wait until the host says it is settled", () => {
  const prompt = {
    kind: "clarify",
    prompt_id: "p1",
    execution_generation: 1,
    question: "Tea?",
    choices: ["yes", "no"],
    multi_select: false,
  }
  const state = play([{ event: "clarify.request", run_id: "r", ...prompt } as RunEvent])
  assert.deepEqual(state.waiting, {
    kind: "question",
    run: "r",
    promptId: "p1",
    generation: 1,
    question: "Tea?",
    choices: ["yes", "no"],
    multiSelect: false,
  })
  const after = reduce(state, {
    type: "run",
    event: { event: "clarify.settled", prompt_id: "p1" } as RunEvent,
  })
  assert.equal(after.waiting, undefined)
})

test("the answer the app gave is the call's result, since the served turn's completion carries none", () => {
  const state = play([
    { event: "tool.started", tool: "clarify", tool_call_id: "c1" } as RunEvent,
    {
      event: "clarify.request",
      run_id: "r",
      prompt_id: "p1",
      execution_generation: 1,
      question: "Tea?",
      choices: ["yes", "no"],
    } as RunEvent,
    // Hermes's served turn says only that the call ended: its event carries no result.
    { event: "tool.completed", tool: "clarify", tool_call_id: "c1", preview: "" } as RunEvent,
  ])
  assert.deepEqual(
    calls(state).map((call) => call.result),
    [""],
    "nothing but the stream's own (empty) preview so far",
  )
  const result = JSON.stringify({
    responses: [
      {
        question: "Tea?",
        choices_offered: ["yes", "no"],
        status: "answered",
        user_response: "yes",
      },
    ],
    outcome: "submitted",
  })
  const after = reduce(state, {
    type: "answered",
    answer: { question: "Tea?", choicesOffered: ["yes", "no"], value: "yes" },
  })
  assert.equal(after.waiting, undefined, "the card goes")
  assert.deepEqual(
    calls(after).map((call) => call.result),
    [result],
    "the answer is what the thread's card reads",
  )
  // The transcript's own row is what the next read takes, so the answer touches nothing else: the
  // rows and what the turn cost are the very objects they were.
  assert.equal(after.rows, state.rows)
  assert.equal(after.stats, state.stats)

  // The host's completion lands after the answer, carrying no result of its own: the answer stays.
  const completed = reduce(after, {
    type: "run",
    event: {
      event: "tool.completed",
      tool: "clarify",
      tool_call_id: "c1",
      preview: "",
    } as RunEvent,
  })
  assert.deepEqual(
    calls(completed).map((call) => call.result),
    [result],
    "an empty completion never empties an answered call",
  )

  // A call that asked a second question is answered once per prompt: both answers stay, in order.
  const sugar = reduce(
    { ...completed, waiting: { ...state.waiting!, promptId: "p2", question: "Sugar?" } },
    {
      type: "answered",
      answer: { question: "Sugar?", choicesOffered: ["yes", "no"], value: "no" },
    },
  )
  assert.deepEqual(
    JSON.parse(calls(sugar)[0].result ?? "{}").responses,
    [
      {
        question: "Tea?",
        choices_offered: ["yes", "no"],
        status: "answered",
        user_response: "yes",
      },
      {
        question: "Sugar?",
        choices_offered: ["yes", "no"],
        status: "answered",
        user_response: "no",
      },
    ],
    "one call's answers are all of them",
  )
})

test("the answers the plugin gave are the call's result, each once, as they go in", () => {
  // The plugin answers a handed form's prompts itself (`plugin/clarify_answers.py`), so no card
  // answer writes them: what it says it gave is what the thread's card reads, never "No answer".
  const state = play([
    { event: "tool.started", tool: "clarify", tool_call_id: "c1" } as RunEvent,
    {
      event: "clarify.request",
      run_id: "r",
      prompt_id: "p1",
      execution_generation: 1,
      question: "Tea?",
      choices: ["yes", "no"],
    } as RunEvent,
  ])
  const handed = reduce(
    reduce(state, {
      type: "clarify-form",
      key: "call:Tea?",
      taken: { form: {}, answeredPrompt: "q0", handed: true },
    }),
    { type: "clarify-hold", run: "r", key: "call:Tea?", hold: "h1" },
  )
  assert.equal(handed.clarifyForm?.call, "c1", "the form names the call it was handed for")
  assert.equal(
    reduce(handed, { type: "handed-given", hold: "h0", given: [{ question: "Tea?", answer: "yes" }] }),
    handed,
    "an account under another hold is not this form's",
  )
  const one = reduce(handed, {
    type: "handed-given",
    hold: "h1",
    given: [{ question: "Tea?", answer: "yes" }],
  })
  assert.deepEqual(answers(one), ["yes"], "the first answer is on the call")
  const done = reduce(
    reduce(one, {
      type: "run",
      event: {
        event: "tool.completed",
        tool: "clarify",
        tool_call_id: "c1",
        preview: "",
      } as RunEvent,
    }),
    {
      type: "handed-given",
      hold: "h1",
      given: [
        { question: "Tea?", answer: "yes" },
        { question: "Sugar?", answer: "" },
      ],
    },
  )
  const responses = JSON.parse(calls(done)[0].result ?? "{}").responses
  assert.deepEqual(
    responses.map((r: { question: string }) => r.question),
    ["Tea?", "Sugar?"],
    "both answers stand, each once, a skip included",
  )
  const again = reduce(done, {
    type: "handed-given",
    hold: "h1",
    given: [
      { question: "Tea?", answer: "yes" },
      { question: "Sugar?", answer: "" },
    ],
  })
  assert.equal(again, done, "a read that says nothing new changes nothing")
})

test("a second call in the run never takes the first call's answers", () => {
  // Hermes asks a second clarify call in the same run once the first is settled. The first call's
  // answers belong to its own hold and its own call: written onto the second, they drew the first
  // sheet again after the bot's reply and left the second sheet's answers nowhere.
  const asked = play([
    { event: "tool.started", tool: "clarify", tool_call_id: "c1" } as RunEvent,
    {
      event: "clarify.request",
      run_id: "r",
      prompt_id: "p1",
      execution_generation: 1,
      question: "Tea?",
      choices: ["yes", "no"],
    } as RunEvent,
  ])
  const handed = reduce(
    reduce(asked, {
      type: "clarify-form",
      key: "call:Tea?",
      taken: { form: {}, answeredPrompt: "q0", handed: true },
    }),
    { type: "clarify-hold", run: "r", key: "call:Tea?", hold: "h1" },
  )
  const second = [
    { event: "tool.completed", tool: "clarify", tool_call_id: "c1", preview: "" },
    { event: "tool.started", tool: "clarify", tool_call_id: "c2" },
  ].reduce<ThreadState>(
    (state, event) => reduce(state, { type: "run", event: event as RunEvent }),
    handed,
  )
  const late = reduce(second, {
    type: "handed-given",
    hold: "h1",
    given: [{ question: "Tea?", answer: "yes" }],
  })
  const [first, next] = calls(late)
  assert.equal(JSON.parse(first.result ?? "{}").responses?.[0]?.user_response, "yes")
  assert.equal(next.result, undefined, "the second call is untouched by the first call's account")
})

test("an answer this page wrote outlives the run being joined again", () => {
  // The stream a phone follows dies and the page joins the same run again: the host replays its
  // events from the start, and its clarify completion carries no result — so the call is rebuilt
  // with nothing on it and the thread's card went back to "No answer" until the transcript's own row
  // landed, which a chat left open never reads. The answer this page gave is the page's own fact.
  const answered = reduce(
    play([
      { event: "tool.started", tool: "clarify", tool_call_id: "c1" } as RunEvent,
      {
        event: "clarify.request",
        run_id: "r",
        prompt_id: "p1",
        execution_generation: 1,
        question: "Tea?",
        choices: ["yes", "no"],
      } as RunEvent,
      { event: "tool.completed", tool: "clarify", tool_call_id: "c1", preview: "" } as RunEvent,
    ]),
    {
      type: "answered",
      answer: { question: "Tea?", choicesOffered: ["yes", "no"], value: "yes" },
    },
  )
  assert.deepEqual(answers(answered), ["yes"], "the card reads the answer the moment it is given")

  let rejoined = reduce(answered, { type: "attach", run: "r" })
  rejoined = reduce(rejoined, {
    type: "run",
    event: { event: "tool.started", tool: "clarify", tool_call_id: "c1" } as RunEvent,
  })
  rejoined = reduce(rejoined, {
    type: "run",
    event: {
      event: "tool.completed",
      tool: "clarify",
      tool_call_id: "c1",
      preview: "",
    } as RunEvent,
  })
  assert.deepEqual(
    answers(rejoined),
    ["yes"],
    "and it is still the answer once the replay has rebuilt the call",
  )

  // The transcript's copy is drawn while the call's next question waits: the host writes the call's
  // result row only when the whole call returns, so that copy holds the call and no answer either.
  let joined = reduce(initial, { type: "transcript", rows: PROMPT_ROWS })
  joined = reduce(joined, { type: "attach", run: "r" })
  joined = reduce(joined, {
    type: "run",
    event: { event: "tool.started", tool: "clarify", tool_call_id: "c1" } as RunEvent,
  })
  joined = reduce(joined, {
    type: "answered",
    answer: { question: "Tea?", choicesOffered: ["yes", "no"], value: "yes" },
  })
  const asked = reduce(joined, {
    type: "waiting",
    waiting: { ...PROMPT, promptId: "p2", question: "Sugar?" },
  })
  assert.deepEqual(answers(asked), ["yes"], "the copy drawn while a run waits reads it too")
})

test("an answer given before the replay has rebuilt the call is kept and drawn", () => {
  // A join reads the run's status before it replays the call: the transcript's copy of the turn is
  // what the card is on when the answer is given, and this page's own turn holds no call yet.
  let joined = reduce(initial, { type: "transcript", rows: PROMPT_ROWS })
  joined = reduce(joined, { type: "attach", run: "r" })
  joined = reduce(joined, { type: "waiting", waiting: PROMPT })
  assert.equal(
    calls(joined)[0]?.result,
    undefined,
    "the copy on screen holds the call and no answer",
  )

  const answered = reduce(joined, {
    type: "answered",
    answer: { question: "Tea?", choicesOffered: ["yes", "no"], value: "yes" },
  })
  assert.deepEqual(answers(answered), ["yes"], "the answer is drawn at once")
  const reopened = reduce(reduce(answered, { type: "attach", run: "r" }), {
    type: "transcript",
    rows: PROMPT_ROWS,
    final: true,
  })
  assert.deepEqual(answers(reopened), ["yes"], "and the thread keeps it when it is read again")
})

test("the answers already given stand through a rejoin, before the next one", () => {
  // One call asks several questions, one prompt at a time, and the stream dies between two of them:
  // the replay rebuilds the call with an empty preview, so the next answer has to merge into what
  // this page already recorded rather than into nothing.
  let state = reduce(
    play([
      { event: "tool.started", tool: "clarify", tool_call_id: "c1" } as RunEvent,
      {
        event: "clarify.request",
        run_id: "r",
        prompt_id: "p1",
        execution_generation: 1,
        question: "Tea?",
        choices: ["yes", "no"],
      } as RunEvent,
      { event: "tool.completed", tool: "clarify", tool_call_id: "c1", preview: "" } as RunEvent,
    ]),
    { type: "answered", answer: { question: "Tea?", choicesOffered: ["yes", "no"], value: "yes" } },
  )
  state = reduce(state, { type: "attach", run: "r" })
  state = reduce(state, {
    type: "run",
    event: { event: "tool.started", tool: "clarify", tool_call_id: "c1" } as RunEvent,
  })
  state = reduce(state, {
    type: "run",
    event: {
      event: "tool.completed",
      tool: "clarify",
      tool_call_id: "c1",
      preview: "",
    } as RunEvent,
  })
  assert.deepEqual(answers(state), ["yes"], "the first answer is still drawn after the rebuild")

  state = reduce(state, {
    type: "run",
    event: {
      event: "clarify.request",
      run_id: "r",
      prompt_id: "p2",
      execution_generation: 2,
      question: "Sugar?",
      choices: ["yes", "no"],
    } as RunEvent,
  })
  const second = reduce(state, {
    type: "answered",
    answer: { question: "Sugar?", choicesOffered: ["yes", "no"], value: "no" },
  })
  assert.deepEqual(answers(second), ["yes", "no"], "the card lists both answers of the one call")
})

test("a call the host filled itself keeps the host's result", () => {
  // The transcript's own row for the call carries the answer the host recorded; what this page
  // wrote is only ever a stand-in for the time before that row lands.
  const host: Row[] = [
    ...PROMPT_ROWS,
    {
      id: 3,
      role: "tool",
      tool_call_id: "c1",
      content: JSON.stringify({
        responses: [
          {
            question: "Tea?",
            choices_offered: ["yes", "no"],
            status: "answered",
            user_response: "no",
          },
        ],
      }),
    },
  ]
  const answered = reduce(
    play([
      { event: "tool.started", tool: "clarify", tool_call_id: "c1" } as RunEvent,
      { event: "tool.completed", tool: "clarify", tool_call_id: "c1", preview: "" } as RunEvent,
    ]),
    { type: "answered", answer: { question: "Tea?", choicesOffered: ["yes", "no"], value: "yes" } },
  )
  const whole = reduce(answered, { type: "transcript", rows: host, final: true })
  assert.deepEqual(answers(whole), ["no"], "the host's own result stands over the page's")
})

test("a block of thinking waits for the word or call it led to, and leads it", () => {
  const state = play([
    { event: "reasoning.available", text: "I should look first." },
    { event: "tool.started", tool: "terminal", tool_call_id: "A" },
    { event: "reasoning.available", text: "Now the answer." },
    { event: "message.delta", delta: "Done." },
  ])
  const turn = threadTurns(state).at(-1)!
  assert.equal(turn.pendingThought, undefined, "nothing is left waiting")
  assert.equal(calls(state)[0].thought, "I should look first.")
  const text = turn.parts.at(-1)
  assert.equal(text?.kind === "text" && text.thought, "Now the answer.")
})

test("thinking heard before anything follows it is kept on the turn", () => {
  const turn = threadTurns(play([{ event: "reasoning.available", text: "Thinking." }])).at(-1)!
  assert.equal(turn.pendingThought, "Thinking.")
})

test("an interim line the deltas did not carry is words of the reply, and one they did is not", () => {
  const state = play([
    { event: "message.interim", text: "Looking into it." },
    { event: "message.interim", text: "Already seen.", already_streamed: true },
    { event: "message.delta", delta: "Done." },
  ])
  const texts = threadTurns(state)
    .at(-1)!
    .parts.flatMap((part) => (part.kind === "text" ? [part.text] : []))
  assert.deepEqual(texts, ["Looking into it.\n\nDone."])
})

const row = (id: number): Row => ({
  id,
  role: id % 2 ? "user" : "assistant",
  content: `row ${id}`,
  finish_reason: id % 2 ? null : "stop",
})
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, at) => row(from + at))
const ids = (rows: Row[]) => rows.map((one) => one.id)

test("the reducer puts an older page above the rows and says whether the chat is whole", () => {
  let state = reduce(initial, { type: "transcript", rows: range(71, 120), more: true })
  assert.equal(state.partial, true)
  state = reduce(state, { type: "older", rows: range(21, 70), last: false })
  assert.deepEqual(ids(state.rows), ids(range(21, 120)))
  assert.equal(state.partial, true)
  state = reduce(state, { type: "older", rows: range(1, 20), last: true })
  assert.deepEqual(ids(state.rows), ids(range(1, 120)))
  assert.equal(state.partial, undefined, "a short page leaves nothing unread")
  assert.equal(state.status, "ready")
})

test("a read that joins the rows held leaves unread what was unread; one that does not decides it", () => {
  let state = reduce(initial, { type: "transcript", rows: range(71, 120), more: true })
  state = reduce(state, { type: "transcript", rows: range(71, 130) })
  assert.equal(state.partial, true)
  state = reduce(state, { type: "transcript", rows: range(1, 130), more: false })
  assert.equal(state.partial, undefined)
})

test("an older page does not disturb a turn this device is running", () => {
  let state = reduce(initial, { type: "transcript", rows: range(71, 120), more: true })
  state = reduce(state, { type: "sent", user: "and now?" })
  const live = state.live
  state = reduce(state, { type: "older", rows: range(21, 70), last: false })
  assert.equal(state.running, true)
  assert.equal(state.live, live)
})

test("the thread's turns come from the reducer's partial flag", () => {
  const state = reduce(initial, {
    type: "transcript",
    rows: [{ id: 70, role: "assistant", content: "tail", finish_reason: "stop" }, row(71)],
    more: true,
  })
  assert.deepEqual(
    threadTurns(state).map((turn) => turn.cut ?? false),
    [true, false],
  )
  const whole = reduce(state, { type: "older", rows: [row(69)], last: true })
  assert.deepEqual(
    threadTurns(whole).map((turn) => [turn.user, turn.cut ?? false]),
    [
      ["row 69", false],
      ["row 71", false],
    ],
    "the older page is the cut turn's request",
  )
})

test("a run joined from its start never draws the reply smaller than the transcript's copy of it", () => {
  const row = (id: number, rest: Partial<Row>): Row => ({ id, timestamp: id, ...rest }) as Row
  const rows = [
    row(1, { role: "user", content: "go" }),
    row(2, {
      role: "assistant",
      content: "",
      tool_calls: [
        { id: "A", function: { name: "terminal", arguments: "{}" } },
        { id: "B", function: { name: "terminal", arguments: "{}" } },
      ],
    }),
    row(3, { role: "tool", tool_call_id: "A", content: "{}" }),
    row(4, { role: "tool", tool_call_id: "B", content: "{}" }),
  ]
  const held = reduce(initial, { type: "transcript", rows })
  const callsOf = (state: ThreadState) =>
    threadTurns(state)
      .at(-1)!
      .parts.flatMap((part) => (part.kind === "tools" ? part.calls : []))
  assert.equal(callsOf(held).length, 2)
  let state = reduce(held, { type: "attach" })
  assert.equal(callsOf(state).length, 2, "the moment it joins, the transcript's turn stands")
  state = reduce(state, {
    type: "run",
    event: { event: "tool.started", tool: "terminal", tool_call_id: "A" },
  })
  assert.equal(callsOf(state).length, 2, "the replay's first call does not shrink it")
  state = reduce(state, {
    type: "run",
    event: { event: "tool.started", tool: "terminal", tool_call_id: "B" },
  })
  assert.equal(callsOf(state).length, 2, "caught up, the live turn is the one drawn")
  state = reduce(state, {
    type: "run",
    event: { event: "tool.started", tool: "terminal", tool_call_id: "C" },
  })
  assert.equal(callsOf(state).length, 3, "and it goes on past the transcript's copy")
})

test("a replay that never reaches the transcript's copy is let go when the run ends", () => {
  const row = (id: number, rest: Partial<Row>): Row => ({ id, timestamp: id, ...rest }) as Row
  const held = reduce(initial, {
    type: "transcript",
    rows: [
      row(1, { role: "user", content: "go" }),
      row(2, {
        role: "assistant",
        content: "A long answer the host wrote.",
        finish_reason: "stop",
      }),
    ],
  })
  let state = reduce(held, { type: "attach" })
  const textOf = (one: ThreadState) =>
    threadTurns(one)
      .at(-1)!
      .parts.flatMap((part) => (part.kind === "text" ? [part.text] : []))
      .join("")
  assert.equal(textOf(state), "A long answer the host wrote.", "the transcript's copy stands first")
  state = reduce(state, { type: "run", event: { event: "message.delta", delta: "Short." } })
  assert.equal(
    textOf(state),
    "A long answer the host wrote.",
    "a shorter replay does not replace it",
  )
  state = reduce(state, { type: "run", event: { event: "run.completed" } })
  assert.equal(textOf(state), "Short.", "the run's end is the live turn's to say")
})

test("a call the progress reminder refused leaves no card in the live thread", () => {
  // The live reducer is the other place a card is drawn: the run shows the note for the whole turn
  // unless this drops it, and only the next transcript read would tidy it away (ADR 0068).
  const state = play([
    { event: "tool.started", tool: "read_file", tool_call_id: "A" },
    { event: "tool.completed", tool: "read_file", tool_call_id: "A", preview: stored() },
  ])
  assert.deepEqual(calls(state), [], "the note is the host's, so the card goes")
})

test("a completion naming no call still drops the refused card, and only that one", () => {
  const refused = play([
    { event: "tool.started", tool: "read_file", tool_call_id: "A" },
    { event: "tool.completed", tool: "read_file", preview: stored() } as RunEvent,
  ])
  assert.deepEqual(calls(refused), [], "matched by tool where the wire names no call id")

  const ordinary = play([
    { event: "tool.started", tool: "read_file", tool_call_id: "A" },
    { event: "tool.completed", tool: "read_file", preview: "export const a = 1" } as RunEvent,
  ])
  assert.equal(calls(ordinary).length, 1, "a completion with no id and no note changes nothing")
})

test("a status read raises the wait a late subscriber never heard, and never one that settled", () => {
  // A host sends a prompt's request only to the subscribers it has at the time, so a page that joins
  // a run already waiting reads the wait off the run's own status instead.
  const attached = reduce(initial, { type: "attach", run: "r" })
  const raised = reduce(attached, { type: "waiting", waiting: PROMPT })
  assert.deepEqual(raised.waiting, PROMPT, "the prompt the status carries is drawn")
  // A join of the run the wait was read for keeps it — the read may land before the join does — and
  // another run's wait is not carried over.
  assert.deepEqual(
    reduce(raised, { type: "attach", run: "r" }).waiting,
    PROMPT,
    "the run's own wait survives its join",
  )
  assert.equal(
    reduce(raised, { type: "attach", run: "another" }).waiting,
    undefined,
    "a wait of another run goes",
  )
  assert.equal(reduce(raised, { type: "waiting", waiting: { ...PROMPT } }), raised, "once only")

  // A prompt that settles while the read is out is not raised again, whichever end settled it.
  const settled = reduce(raised, {
    type: "run",
    event: { event: "clarify.settled", prompt_id: "p1" } as RunEvent,
  })
  assert.equal(settled.waiting, undefined, "the card goes")
  assert.equal(
    reduce(settled, { type: "waiting", waiting: { ...PROMPT } }).waiting,
    undefined,
    "the read still carrying it lands nothing",
  )
  const answered = reduce(raised, {
    type: "answered",
    answer: { question: "Tea?", choicesOffered: ["yes", "no"], value: "yes" },
  })
  assert.equal(
    reduce(answered, { type: "waiting", waiting: { ...PROMPT } }).waiting,
    undefined,
    "the answer this screen gave is not undone by it",
  )
})

test("a wait outlives a read that could not see the run end, and goes when the turn does", () => {
  // The wait is the run's to settle, not the page's: a stream that dies while the run holds a prompt
  // ends the follow without ending the run, and neither a whole read of the transcript nor a read that
  // failed says anything about the prompt. Only the turn's own end (a final row, or a failed turn,
  // which `fold` finishes too), an answer given here, or the host's `*.settled` event takes it away.
  const raised = RAISED
  const whole = reduce(raised, { type: "transcript", rows: PROMPT_ROWS, final: true })
  assert.deepEqual(whole.waiting, PROMPT, "a whole read of an unfinished turn keeps the question")
  assert.equal(whole.running, false, "the read still takes the page out of its follow")
  assert.equal(
    reduce(raised, { type: "failed", error: "Can't reach the host." }).waiting,
    PROMPT,
    "a read that failed settles nothing",
  )
  assert.deepEqual(
    reduce(reduce(raised, { type: "failed", error: "Can't reach the host." }), {
      type: "waiting",
      waiting: { ...PROMPT },
    }).waiting,
    PROMPT,
    "and the next read that finds it is not turned away as already settled",
  )
  const ended = reduce(raised, {
    type: "transcript",
    rows: [
      ...PROMPT_ROWS,
      { id: 3, role: "assistant", content: "Tea it is.", finish_reason: "stop" },
    ],
    final: true,
  })
  assert.equal(ended.waiting, undefined, "a finished turn waits on nothing")
})

test("the host naming no run ends a wait the page never saw settle", () => {
  // A run stopped from another device, or one whose window closed, ends while this page's stream is
  // gone: no `clarify.settled` arrives and the transcript's turn is not finished, so the host's own
  // list of runs is the only answer — and it lists a run that still holds a prompt.
  const attached = reduce(initial, { type: "attach", run: "r" })
  const raised = RAISED
  assert.equal(
    reduce(attached, { type: "gone", run: "r" }),
    attached,
    "nothing waited, so nothing changed",
  )
  assert.equal(
    reduce(raised, { type: "gone", run: "another" }).waiting,
    PROMPT,
    "a run that is not the one being waited on settles nothing",
  )
  const gone = reduce(raised, { type: "gone", run: "r" })
  assert.equal(gone.waiting, undefined, "the form goes with the run the host no longer lists")
  assert.equal(
    reduce(gone, { type: "waiting", waiting: { ...PROMPT } }).waiting,
    undefined,
    "and a status read still carrying the prompt does not put it back",
  )
})

test("a run held on a prompt draws the transcript's copy, which carries the question's call", () => {
  // A host sends a prompt's request only to the subscribers it had at the time, so a join's rebuilt
  // copy can hold no question at all.
  const streamed: Turn = {
    user: "go",
    parts: [],
    done: false,
    delivered: [],
  }
  const held: ThreadState = {
    ...initial,
    status: "ready",
    rows: PROMPT_ROWS,
    live: { turn: streamed, replaces: true },
    waiting: PROMPT,
  }
  const drawn = threadTurns(held).at(-1)!
  assert.ok(
    drawn.parts.some(
      (part) => part.kind === "tools" && part.calls.some((c) => c.name === "clarify"),
    ),
    "the question's call is drawn while the run waits",
  )
  assert.equal(
    threadTurns({ ...held, waiting: undefined }).at(-1),
    streamed,
    "the streamed copy is drawn once nothing waits",
  )
})

test("a question asked on this device's own turn still draws that turn", () => {
  // The copy rule is about a join: the streamed turn stands in for the transcript's own turn and can
  // hold less of it. A turn this device sent is not a copy of anything — comparing it against the
  // previous turn would drop the request and the reply that are not in the transcript yet.
  const state = {
    ...reduce(
      { ...initial, status: "ready", rows: FINISHED },
      { type: "sent", user: "go again", at: 1 },
    ),
    waiting: PROMPT,
  }
  assert.equal(threadTurns(state).at(-1)?.user, "go again", "the turn just sent is drawn")
})

/** The steer rows a turn is drawn with. */
const steers = (state: ThreadState) =>
  threadTurns(state)
    .at(-1)!
    .parts.flatMap((part) => (part.kind === "steer" ? [part.text] : []))

const STEER_ROW = (id: number): Row =>
  ({
    id,
    timestamp: id,
    role: "user",
    display_kind: "steer",
    content:
      "[OUT-OF-BAND USER MESSAGE — a direct message]\nplease slow down\n[/OUT-OF-BAND USER MESSAGE]",
  }) as Row

test("a steer the host took stands in the reply at once, and its own row does not draw it twice", () => {
  let state = play([{ event: "message.delta", delta: "Working.", seq: 1 } as RunEvent])
  assert.deepEqual(steers(state), [], "nothing steered yet")
  state = reduce(state, { type: "steer-drawn", send: "s1", text: "please slow down" })
  assert.deepEqual(
    steers(state),
    ["please slow down"],
    "the words stand in the reply the moment the host takes them",
  )
  // The host writes its row when the run reads the steer; the read that brings it here comes later.
  state = reduce(state, {
    type: "transcript",
    rows: [
      { id: 1, role: "user", content: "go" },
      { id: 2, role: "assistant", content: "Working." },
      STEER_ROW(3),
    ],
  })
  assert.deepEqual(
    steers(state),
    ["please slow down"],
    "the row is that same steer, not a second one",
  )
})

/** A queued message as the plugin lists it, without files. */
const queued = (id: string, text: string) => ({ id, text, files: [] })

test("the item the plugin took for a queued message is drawn at once, behind the ones already waiting", () => {
  let state = reduce(initial, { type: "queue", items: [queued("q1", "first")], paused: false })
  state = reduce(state, { type: "queue-item", item: queued("q2", "sent a moment ago") })
  assert.deepEqual(
    state.queue?.items.map((item) => item.text),
    ["first", "sent a moment ago"],
    "the item waits behind everything queued before it",
  )
  assert.equal(
    reduce(state, { type: "queue-item", item: queued("q2", "sent a moment ago") }),
    state,
    "and a second answer for the same item draws nothing",
  )
  assert.equal(
    reduce(state, {
      type: "queue",
      items: [queued("q1", "first"), queued("q2", "sent a moment ago")],
      paused: false,
    }),
    state,
    "a read that holds the same queue changes nothing, so the page draws nothing again",
  )
})

test("a message the plugin already started is drawn before the page joins, and its run fills it in", () => {
  const started = [{ ...queued("q1", "the queued one"), run: "r2" }]
  let state = reduce(initial, { type: "queue", items: [], paused: false, started })
  const texts = () => threadTurns(state).map((turn) => turn.user)
  assert.deepEqual(texts(), ["the queued one"], "drawn though no run is followed yet")
  state = reduce(state, { type: "attach", run: "r2" })
  state = reduce(state, {
    type: "run",
    event: { event: "message.delta", delta: "On it.", seq: 1 } as RunEvent,
  })
  assert.deepEqual(
    texts(),
    ["the queued one"],
    "the joined run fills that turn, never a second one",
  )
  assert.equal(threadTurns(state).at(-1)?.parts.length, 1)
})

test("a steer the host refused comes back out of the reply, and nothing of it stands there", () => {
  let state = play([{ event: "message.delta", delta: "Working.", seq: 1 } as RunEvent])
  state = reduce(state, { type: "steer-drawn", send: "s1", text: "please slow down" })
  assert.deepEqual(steers(state), ["please slow down"], "drawn the moment it was sent")
  state = reduce(state, { type: "unsteered", send: "s1" })
  assert.deepEqual(steers(state), [], "and gone once the host says it never reached the agent")
})

test("the host's files settle the part, and an answer for a reply that moved adds nothing", () => {
  let state = play([{ event: "message.delta", delta: "Working.", seq: 1 } as RunEvent])
  state = reduce(state, { type: "steer-drawn", send: "s1", text: "please slow down" })
  const files = [{ name: "notes.txt", type: "text/plain", size: 5, image: false, path: "/h/n" }]
  const settled = reduce(state, { type: "steer-settled", send: "s1", files })
  assert.deepEqual(steers(settled), ["please slow down"], "one steer")
  assert.deepEqual(
    settled.live?.turn.parts.filter((part) => part.kind === "steer")[0].files,
    files,
    "carrying the file the host saved",
  )
  const next = reduce(state, { type: "sent", send: "t2", user: "next", at: 2 })
  assert.equal(
    reduce(next, { type: "steer-settled", send: "s1", files }),
    next,
    "a part the reply no longer holds takes no answer",
  )
})

test("a steer sent while a rejoined run replays stands on the copy the replay draws", () => {
  const ROWS: Row[] = [
    { id: 1, role: "user", content: "go" },
    { id: 2, role: "assistant", content: "Working." },
  ]
  let state = reduce(initial, { type: "transcript", rows: ROWS })
  state = reduce(state, { type: "attach", run: "r" })
  assert.notEqual(state.live?.replay, undefined, "the run is replaying its own events")
  state = reduce(state, { type: "steer-drawn", send: "s1", text: "please slow down" })
  assert.deepEqual(
    steers(state),
    ["please slow down"],
    "and the words stand without waiting for it",
  )
  // The replay catches up with the copy it was joined from.
  state = reduce(state, {
    type: "run",
    event: { event: "message.delta", delta: "More words.", seq: 1 } as RunEvent,
  })
  assert.equal(state.live?.replay, undefined, "the replay is over")
  assert.deepEqual(steers(state), ["please slow down"], "and the steer is drawn once, not twice")
})

test("a steer is drawn from the transcript alone when this page draws no reply", () => {
  const held = reduce(initial, {
    type: "transcript",
    rows: [
      { id: 1, role: "user", content: "go" },
      { id: 2, role: "assistant", content: "Working." },
      STEER_ROW(3),
    ],
  })
  const before = threadTurns(held).at(-1)!.parts
  const after = threadTurns(
    reduce(held, { type: "steer-drawn", send: "s1", text: "please slow down" }),
  ).at(-1)!.parts
  assert.deepEqual(after, before, "with no live turn there is nothing to draw it on")
  assert.deepEqual(
    after.flatMap((part) => (part.kind === "steer" ? [part.text] : [])),
    ["please slow down"],
    "the transcript's own row is the one that draws it",
  )
})

/** The arguments a real run wrote for a call that asked three questions, asked one at a time. */
const ASK_CALL: Row = {
  id: 3,
  role: "assistant",
  content: "",
  finish_reason: "tool_calls",
  tool_calls: [
    {
      id: "c3",
      function: {
        name: "clarify",
        arguments: JSON.stringify({
          questions: [
            { question: "Which environment?", choices: ["staging", "production"] },
            { question: "Which services?", choices: ["api", "worker"], multi_select: true },
            { question: "Who reviews it?" },
          ],
        }),
      },
    },
  ],
}

/** A page joined to a run whose call asked three questions, with one prompt heard. */
const ASKING: ThreadState = reduce(
  reduce(reduce(initial, { type: "attach", run: "r" }), {
    type: "waiting",
    waiting: { ...PROMPT, promptId: "c3-0", question: "Which environment?" },
  }),
  { type: "transcript", rows: [{ id: 1, role: "user", content: "go" }, ASK_CALL], final: false },
)

test("a question draws the questions of the call that asked it, on the page the host is on", () => {
  assert.deepEqual(
    ASKING.questionSet?.map((one) => one.question),
    ["Which environment?", "Which services?", "Who reviews it?"],
    "every question the agent put in one call",
  )
  assert.equal(questionAt(ASKING.questionSet ?? [], "Which environment?"), 0, "and the page asked")
  const moved = reduce(ASKING, {
    type: "run",
    event: {
      event: "clarify.request",
      run_id: "r",
      prompt_id: "c3-1",
      execution_generation: 1,
      question: "Which services?",
      choices: ["api", "worker"],
      multi_select: true,
    },
  })
  assert.equal(questionAt(moved.questionSet ?? [], "Which services?"), 1, "the card turns with it")
  assert.equal(moved.questionSet?.length, 3, "with the call's other questions still on it")
})

test("a question already answered is not raised again by a replayed stream", () => {
  const answered = reduce(ASKING, { type: "answered" })
  assert.equal(answered.waiting, undefined, "the answer takes the card away")
  const replayed = reduce(answered, {
    type: "run",
    event: {
      event: "clarify.request",
      run_id: "r",
      prompt_id: "c3-0",
      execution_generation: 1,
      question: "Which environment?",
      choices: ["staging", "production"],
      multi_select: false,
    },
  })
  assert.equal(replayed.waiting, undefined, "a stream replayed from further back does not undo it")
})

test("a rejoin replays the questions already answered, and the card stays on the one asked", () => {
  const ask = (promptId: string, question: string) => ({
    type: "run" as const,
    event: {
      event: "clarify.request",
      run_id: "r",
      prompt_id: promptId,
      execution_generation: 1,
      question,
      choices: [],
      multi_select: false,
    },
  })
  const answered = (question: string) => ({
    type: "answered" as const,
    answer: { question, choicesOffered: null, value: "" },
  })

  let state = reduce(ASKING, answered("Which environment?"))
  // The host's own settle arrives after the answer, with no question waiting on it.
  state = reduce(state, {
    type: "run",
    event: { event: "clarify.settled", run_id: "r", prompt_id: "c3-0", execution_generation: 1 },
  })
  assert.equal(state.questionSet?.length, 3, "and the call's questions outlive the settle")
  state = reduce(state, ask("c3-1", "Which services?"))
  state = reduce(state, answered("Which services?"))
  state = reduce(state, ask("c3-2", "Who reviews it?"))
  assert.equal(
    questionAt(state.questionSet ?? [], "Who reviews it?"),
    2,
    "the host is on the third",
  )

  // The stream is joined again: every request this call made is replayed, from its first.
  const replayed = reduce(
    reduce(state, ask("c3-0", "Which environment?")),
    ask("c3-1", "Which services?"),
  )
  assert.equal(replayed.waiting?.promptId, "c3-2", "and the card is still on the question asked")
  assert.equal(
    questionAt(replayed.questionSet ?? [], replayed.waiting?.question ?? ""),
    2,
    "not walked back through the call's questions",
  )
})

test("a page answered with no question waiting is not raised again by a replay", () => {
  const ask = (promptId: string, question: string) => ({
    type: "run" as const,
    event: {
      event: "clarify.request",
      run_id: "r",
      prompt_id: promptId,
      execution_generation: 1,
      question,
      choices: [],
      multi_select: false,
    },
  })
  // The answer closes the card, so nothing is waiting when the stream is joined again and replays
  // the request this page already answered.
  const answered = reduce(ASKING, {
    type: "answered",
    answer: { question: "Which environment?", choicesOffered: null, value: "staging" },
  })
  assert.equal(answered.waiting, undefined, "the card is gone")
  const replayed = reduce(answered, ask("c3-0", "Which environment?"))
  assert.equal(replayed.waiting, undefined, "and the replayed request does not bring it back")
  assert.equal(replayed.questionSet?.length, 3, "the call's questions are still known")
  // The run's own next question is still raised.
  assert.equal(reduce(replayed, ask("c3-1", "Which services?")).waiting?.promptId, "c3-1")
})

test("a chat's record of its compactions wakes the thread only when it says something new", () => {
  // The page dispatches the record whenever the chat's record moves, and a rebuilt set is the same record:
  // a new state here wakes the store's fold, and its write, for nothing.
  const none = reduce(initial, { type: "summaries", summaries: undefined })
  assert.equal(none, initial, "a chat with no compactions says nothing")
  assert.equal(
    reduce(none, { type: "summaries", summaries: new Set() }),
    none,
    "nor does an empty one",
  )
  const one = reduce(none, { type: "summaries", summaries: new Set([4]) })
  assert.deepEqual([...(one.summaries ?? [])], [4], "the record's rows are kept")
  assert.equal(
    reduce(one, { type: "summaries", summaries: new Set([4]) }),
    one,
    "read again, unchanged",
  )
  const two = reduce(one, { type: "summaries", summaries: new Set([4, 9]) })
  assert.deepEqual([...(two.summaries ?? [])], [4, 9], "a record that moved lands")
  const emptied = reduce(two, { type: "summaries", summaries: undefined })
  assert.equal(emptied.summaries, undefined, "a chat whose record is gone stops naming rows")
})

test("a call streamed as a count of commands is worded whole from its transcript row, mid-run", () => {
  const streamed = play([
    {
      event: "tool.started",
      tool: "terminal",
      tool_call_id: "t1",
      preview: "which gh + 3 commands",
    },
    { event: "tool.started", tool: "terminal", tool_call_id: "t2", preview: "ls -la" },
    { event: "tool.completed", tool: "terminal", tool_call_id: "t1", preview: "" },
  ])
  assert.equal(wantsCommandWords(streamed), true, "a count waits on the transcript")
  const whole = JSON.stringify({ command: "which gh; gh auth status; echo a; echo b" })
  const rows: Row[] = [
    { id: 1, role: "user", content: "go" },
    {
      id: 2,
      role: "assistant",
      content: "",
      finish_reason: "tool_calls",
      tool_calls: [
        { id: "t1", function: { name: "terminal", arguments: whole } },
        {
          id: "t2",
          function: { name: "terminal", arguments: JSON.stringify({ command: "ls -la" }) },
        },
      ],
    },
  ]
  const read = reduce(streamed, { type: "transcript", rows })
  assert.deepEqual(
    calls(read).map((call) => call.arguments),
    [whole, undefined],
    "the counted call takes its row's arguments, a plain one is left as streamed",
  )
  assert.equal(wantsCommandWords(read), false)
  const early = reduce(streamed, { type: "transcript", rows: [rows[0]] })
  assert.equal(early, streamed, "a row the host has not written yet changes nothing")
})

/**
 * Hermes 0.23.1's wording of a question on any surface but its own local viewers: the question the
 * agent wrote, a newline, then a localized hint to type "skip" (`gateway.clarify.skip_hint`).
 */
const HINT = '\nReply "skip" to skip this question.'

const askedLive = (promptId: string, question: string) =>
  ({
    event: "clarify.request",
    run_id: "r",
    kind: "clarify",
    prompt_id: promptId,
    execution_generation: 1,
    question: question + HINT,
    choices: ["Red (Recommended)", "Blue"],
    multi_select: false,
  }) as RunEvent

const LIVE_CALL: Row[] = [
  { id: 1, role: "user", content: "hi" },
  {
    id: 2,
    role: "assistant",
    content: "Two quick questions.",
    finish_reason: "tool_calls",
    tool_calls: [
      {
        id: "call_1",
        function: {
          name: "clarify",
          arguments: JSON.stringify({
            questions: [
              { question: "Which colour?", choices: ["Red", "Blue"] },
              { question: "Which size?", choices: ["Small", "Large"] },
              { question: "Any notes?" },
            ],
          }),
        },
      },
    ],
  },
]

test("an answer that lands after the next question's request leaves that question up", () => {
  // The order a live Hermes 0.23.1 run was seen to deliver: the answer's settle and the next
  // question's request reach the stream before the answer's own POST comes back.
  const before = play([
    { event: "tool.started", run_id: "r", tool: "clarify", tool_call_id: "call_1" } as RunEvent,
    askedLive("p1", "Which colour?"),
    { event: "clarify.settled", run_id: "r", prompt_id: "p1", execution_generation: 1 } as RunEvent,
    askedLive("p2", "Which size?"),
  ])
  assert.equal(before.waiting?.promptId, "p2", "the stream raised the second question")
  const after = reduce(before, {
    type: "answered",
    promptId: "p1",
    answer: { question: "Which colour?" + HINT, choicesOffered: ["Red", "Blue"], value: "Blue" },
  })
  assert.equal(after.waiting?.promptId, "p2", "the first answer leaves the second question up")
  const status = reduce(after, { type: "waiting", waiting: { ...after.waiting! } })
  assert.equal(status.waiting?.promptId, "p2", "and a status read still carrying it keeps it")
})

test("a question Hermes asks with its skip hint is found in the call that asked it", () => {
  let state = play([
    { event: "tool.started", run_id: "r", tool: "clarify", tool_call_id: "call_1" } as RunEvent,
    askedLive("p1", "Which colour?"),
  ])
  state = reduce(state, { type: "transcript", rows: LIVE_CALL })
  assert.equal(state.questionSet?.length, 3, "the card holds the call's three questions")
  assert.equal(questionAt(state.questionSet!, state.waiting!.question), 0, "on the first page")
})

test("between two questions of one call, the one just answered holds the card's place", () => {
  // Hermes settles an answer and asks the call's next question a moment later: nothing waits in
  // between, and the composer would stand there for that moment.
  let state = play([
    { event: "tool.started", run_id: "r", tool: "clarify", tool_call_id: "call_1" } as RunEvent,
    askedLive("p1", "Which colour?"),
  ])
  state = reduce(state, { type: "transcript", rows: LIVE_CALL })
  const settle = (prompt: string) =>
    ({
      event: "clarify.settled",
      run_id: "r",
      prompt_id: prompt,
      execution_generation: 1,
    }) as RunEvent
  const settled = reduce(state, { type: "run", event: settle("p1") })
  assert.equal(settled.waiting, undefined, "nothing waits")
  assert.equal(settled.between?.promptId, "p1", "the answered question holds the place")
  const next = reduce(settled, { type: "run", event: askedLive("p2", "Which size?") })
  assert.equal(next.waiting?.promptId, "p2")
  assert.equal(next.between, undefined, "the next question takes it")

  // The answer's own response landing first holds it the same way.
  const answered = reduce(state, {
    type: "answered",
    promptId: "p1",
    answer: { question: "Which colour?", choicesOffered: ["Red", "Blue"], value: "Blue" },
  })
  assert.equal(answered.between?.promptId, "p1")

  // The call's last question has nothing to hold the place for.
  const last = reduce(reduce(state, { type: "run", event: askedLive("p3", "Any notes?") }), {
    type: "run",
    event: settle("p3"),
  })
  assert.equal(last.between, undefined, "the last question leaves the composer")

  // A run that ends lets go, and so does the page's own wait running out.
  assert.equal(
    reduce(settled, { type: "run", event: { event: "run.completed", run_id: "r" } as RunEvent })
      .between,
    undefined,
  )
  assert.equal(reduce(settled, { type: "between-lapsed" }).between, undefined)
})

test("a send's saved files land on the message it drew, and on no other", () => {
  const photo = { name: "photo.png", type: "image/png", size: 24, image: true }
  const sent = reduce(initial, { type: "sent", user: "look", send: "s1", files: [photo] })
  const files = (state: ThreadState) => threadTurns(state).at(-1)!.files ?? []

  const saved = reduce(sent, {
    type: "saved",
    send: "s1",
    files: [{ ...photo, path: "/host/photo.png" }],
  })
  assert.equal(files(saved)[0].path, "/host/photo.png", "the path the host saved it at")

  assert.equal(
    reduce(sent, { type: "saved", send: "s2", files: [{ ...photo, path: "/host/other.png" }] }),
    sent,
    "another send's files leave this message as it was",
  )
  assert.equal(
    reduce(saved, { type: "saved", send: "s1", files: [{ ...photo, path: "/host/photo.png" }] }),
    saved,
    "the same files again write nothing",
  )
  assert.equal(
    reduce(sent, { type: "saved", send: "s1", files: [] }),
    sent,
    "an empty list is not the drawn message's to empty",
  )
})

test("a form a call's card took is held with its run, and goes when the run does", () => {
  const SET = [
    { id: "q0", question: "Tea?", choices: ["yes", "no"], multiSelect: false },
    { id: "q1", question: "Sugar?", choices: ["yes", "no"], multiSelect: false },
  ]
  const TAKEN = {
    form: {
      q0: { choices: ["staging"], other: "", usingOther: false },
      q1: { choices: ["api"], other: "", usingOther: false },
    },
    answeredPrompt: "q0",
  }
  const held = reduce(RAISED, { type: "clarify-form", key: "call:Tea?", taken: TAKEN })
  assert.deepEqual(
    held.clarifyForm,
    { run: "r", key: "call:Tea?", taken: TAKEN },
    "the form is filed under the run that asked it and the card's key for the call",
  )
  assert.equal(
    reduce(held, { type: "clarify-form", key: "call:Tea?", taken: { ...TAKEN } }).clarifyForm,
    held.clarifyForm,
    "the same form given again writes nothing",
  )
  assert.equal(
    reduce(held, { type: "clarify-form", key: "call:Tea?" }).clarifyForm,
    undefined,
    "a card handing the form back takes it out of the thread",
  )
  assert.equal(
    reduce(held, { type: "attach", run: "another" }).clarifyForm,
    undefined,
    "another run's join drops what an older one took",
  )
  assert.equal(
    reduce(held, { type: "attach", run: "r" }).clarifyForm,
    held.clarifyForm,
    "the same run joined again keeps it, as the chat opened on another visit is",
  )
  assert.equal(
    reduce(held, { type: "gone", run: "r" }).clarifyForm,
    undefined,
    "the host naming no run leaves nothing owed",
  )
  const ended = reduce(held, {
    type: "transcript",
    rows: [...PROMPT_ROWS, { id: 3, role: "assistant", content: "Done.", finish_reason: "stop" }],
    final: true,
  })
  assert.equal(ended.clarifyForm, undefined, "and a turn that finished owes no further answer")
  // The run's own ending takes the form with the rest of its call, before any read lands.
  const runEnded = reduce(held, {
    type: "run",
    event: { event: "run.completed", run_id: "r" } as RunEvent,
  })
  assert.equal(runEnded.clarifyForm, undefined, "and the run's ending is enough on its own")
  // The host taking an answer is what the form keeps as its marker: a page that died before that
  // landed leaves nothing to skip, so the question it may have missed is asked again rather than
  // left unanswerable.
  const withSet = { ...held, questionSet: SET }
  assert.equal(withSet.clarifyForm?.delivered, undefined, "a send in flight is no marker yet")
  const settledForm = reduce(withSet, {
    type: "answered",
    promptId: "p1",
    answer: { question: "Tea?", choicesOffered: ["yes", "no"], value: "yes" },
  })
  assert.equal(settledForm.clarifyForm?.delivered, "q0", "the host's answer stamps the question it took")
  const nextPrompt = reduce(settledForm, {
    type: "waiting",
    waiting: { ...PROMPT, promptId: "p2", question: "Sugar?" },
  })
  assert.equal(
    reduce(nextPrompt, { type: "clarify-form", key: "call:Tea?", taken: TAKEN }).clarifyForm
      ?.delivered,
    "q0",
    "and the next send of the same call keeps what the host has already taken",
  )
  // A settle that lands while the answered card holds the place — no prompt on screen — is still the
  // run's: the form it took goes, or a later run asking the same words would be answered by it.
  assert.equal(
    reduce({ ...held, waiting: undefined }, { type: "gone", run: "r" }).clarifyForm,
    undefined,
    "a host that stops holding the run clears a form the card already answered from",
  )
  assert.equal(
    reduce(reduce(initial, { type: "sent", user: "go" }), {
      type: "clarify-form",
      key: "call:Tea?",
      taken: TAKEN,
    }).clarifyForm,
    undefined,
    "a form taken where no prompt is being asked is dropped rather than kept for another",
  )
})

test("a call's question set survives a read that lands between two of its prompts", () => {
  let state = reduce(initial, { type: "attach", run: "r" })
  state = reduce(state, { type: "transcript", rows: CALL_ROWS, final: true })
  state = reduce(state, { type: "waiting", waiting: { ...PROMPT, question: "Tea?" } })
  assert.deepEqual(
    state.questionSet?.map((one) => one.id),
    ["q0", "q1"],
    "the call's questions are read off its row",
  )
  const took = reduce(state, {
    type: "clarify-form",
    key: "call:Tea?\u0000Sugar?",
    taken: { form: { q0: { choices: ["yes"], other: "", usingOther: false } }, answeredPrompt: "q0" },
  })
  const settled = reduce(took, {
    type: "answered",
    promptId: "p1",
    answer: { question: "Tea?", choicesOffered: ["yes", "no"], value: "yes" },
  })
  // The host thinks about the call's next question, and a read lands meanwhile: the turn is not over,
  // and the newest page a big chat is served need not carry the row the call was made in.
  const read = reduce(settled, {
    type: "transcript",
    rows: [{ id: 3, role: "assistant", content: "", tool_calls: [] }],
    final: true,
  })
  assert.deepEqual(
    read.questionSet?.map((one) => one.id),
    ["q0", "q1"],
    "the set the form is filed under outlives a read that does not name it",
  )
  const next = reduce(read, {
    type: "waiting",
    waiting: { ...PROMPT, promptId: "p2", question: "Sugar?" },
  })
  assert.deepEqual(
    next.questionSet?.map((one) => one.question),
    ["Tea?", "Sugar?"],
    "so the next prompt of the call is still the same call, and the form is handed to it",
  )
})

test("a run joined again between two prompts keeps the call's set, and the form filed under it", () => {
  let state = reduce(initial, { type: "attach", run: "r" })
  state = reduce(state, { type: "transcript", rows: CALL_ROWS, final: true })
  state = reduce(state, { type: "waiting", waiting: { ...PROMPT, question: "Tea?" } })
  state = reduce(state, {
    type: "clarify-form",
    key: CALL_KEY,
    taken: { form: { q0: { choices: ["yes"], other: "", usingOther: false } }, answeredPrompt: "q0" },
  })
  state = reduce(state, {
    type: "answered",
    promptId: "p1",
    answer: { question: "Tea?", choicesOffered: ["yes", "no"], value: "yes" },
  })
  // The stream drops and the page joins the run it was already on: the replay omits the call's
  // prompt, and nothing has been read of the next question yet.
  const again = reduce(state, { type: "attach", run: "r" })
  assert.deepEqual(
    again.questionSet?.map((one) => one.id),
    ["q0", "q1"],
    "the set the form is filed under outlives a re-join of its own run",
  )
  assert.equal(again.clarifyForm?.key, CALL_KEY, "and the form taken is still this run's")
  assert.deepEqual(again.answeredPrompts, ["p1"], "and what this run already settled is not asked again")

  // Another run's join is not this one: what this run held goes with it.
  const other = reduce(state, { type: "attach", run: "r2" })
  assert.equal(other.questionSet, undefined, "another run does not inherit the call's set")
  assert.equal(other.clarifyForm, undefined, "nor the form taken under it")
})

// The steers this device sent stand in the thread until the transcript writes their rows, wherever
// the live turn that drew them went: Hermes writes a steer's row only once the agent reads it, after
// the tool call running then, and the live turn is rebuilt from nothing when the run is joined again.
const ASKED: Row[] = [{ id: 1, role: "user", content: "go" }]
const runningTurn = () =>
  reduce(reduce(initial, { type: "transcript", rows: ASKED }), { type: "attach", run: "run_1" })
const steersDrawn = (state: ThreadState) =>
  (threadTurns(state).at(-1)?.parts ?? []).flatMap((part) =>
    part.kind === "steer" ? [part.text] : [],
  )
const steered = (state: ThreadState) =>
  reduce(state, { type: "steer-drawn", send: "s1", text: "also lint" })

test("a steer drawn with no live turn to stand in stands at the foot of the last turn", () => {
  const state = steered(reduce(initial, { type: "transcript", rows: ASKED }))
  assert.equal(state.live, undefined)
  assert.deepEqual(steersDrawn(state), ["also lint"])
})

test("a steer outlives the run being joined again, which rebuilds the live turn from nothing", () => {
  const state = steered(runningTurn())
  assert.deepEqual(steersDrawn(state), ["also lint"])
  const rejoined = reduce(state, { type: "attach", run: "run_1" })
  assert.deepEqual(rejoined.live?.turn.parts, [], "the rejoined turn holds nothing of its own")
  assert.deepEqual(steersDrawn(rejoined), ["also lint"])
})

test("a steer goes once its row lands, drawn once", () => {
  const landed = reduce(steered(runningTurn()), {
    type: "transcript",
    rows: [...ASKED, { id: 2, role: "user", display_kind: "steer", content: "also lint" }],
    final: true,
  })
  assert.equal(landed.steering, undefined)
  assert.deepEqual(steersDrawn(landed), ["also lint"])
})

test("a copy that reads as finished mid-run keeps the steers it does not hold", () => {
  const read = reduce(steered(reduce(initial, { type: "transcript", rows: ASKED })), {
    type: "transcript",
    rows: [...ASKED, { id: 2, role: "assistant", content: "Starting the build." }],
  })
  assert.deepEqual(steersDrawn(read), ["also lint"])
})

test("a steer the host never took, nothing running, or the run's end takes it out", () => {
  const state = steered(runningTurn())
  assert.equal(reduce(state, { type: "unsteered", send: "s1" }).steering, undefined)
  assert.equal(reduce(state, { type: "steers-lapsed" }).steering, undefined)
  const ended = reduce(state, {
    type: "run",
    event: { event: "run.completed", run_id: "run_1" } as RunEvent,
  })
  assert.equal(ended.steering, undefined)
})

// What the reader sent stays where it was drawn when the run is joined again: the turn on screen is
// the copy the replay stands on, and a steer keeps its place among the reply's words (ADR 0233).
const played = (state: ThreadState, events: RunEvent[]) =>
  events.reduce<ThreadState>((held, event) => reduce(held, { type: "run", event }), state)
const START: RunEvent[] = [
  { event: "message.delta", delta: "Starting the build." },
  { event: "tool.started", tool: "terminal", tool_call_id: "A" },
]
const kindsOf = (state: ThreadState) =>
  parts(state).map((part) => (part.kind === "text" ? part.text : part.kind))

test("a sent turn the host has written no row for stays drawn while a join replays it", () => {
  const sent = reduce(initial, { type: "sent", send: "m1", user: "go", at: 1 })
  const joined = reduce(sent, { type: "attach", run: "run_1" })
  assert.equal(threadTurns(joined).at(-1)?.user, "go", "the message stands through the join")
  assert.equal(joined.live?.replaces, false, "and replaces no turn the transcript holds")
})

test("a join keeps the words on screen until the replay holds as many", () => {
  const streamed = played(reduce(initial, { type: "sent", send: "m1", user: "go" }), START)
  const joined = reduce(streamed, { type: "attach", run: "run_1" })
  assert.deepEqual(kindsOf(joined), ["Starting the build.", "tools"], "nothing is typed out again")
  const caught = played(joined, START)
  assert.equal(caught.live?.replay, undefined, "the replay is over once it holds them")
  assert.deepEqual(kindsOf(caught), ["Starting the build.", "tools"])
})

test("a steer keeps its place in a reply joined again, above the words written after it", () => {
  const streamed = played(reduce(initial, { type: "sent", send: "m1", user: "go" }), START)
  const sent = steered(streamed)
  const replayed = played(reduce(sent, { type: "attach", run: "run_1" }), [
    ...START,
    { event: "tool.completed", tool: "terminal", tool_call_id: "A" },
    { event: "message.delta", delta: "Noted." },
  ])
  assert.deepEqual(kindsOf(replayed), ["Starting the build.", "tools", "steer", "Noted."])
})
