/**
 * A host that sends no tool id on `tool.started` gets a call id made for the run: the run and the
 * event's place repeat from turn to turn, so an id built from them alone would read the last
 * turn's recorded answers onto the next turn's clarify call.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { initial, reduce, threadTurns, type RunEvent, type ThreadEvent } from "@/chat-next/state"

const started = (run: string): ThreadEvent => ({
  type: "run",
  event: { event: "tool.started", tool: "clarify", preview: "", run_id: run, seq: 0 } as RunEvent,
})
const asked = (run: string, prompt: string, question: string): ThreadEvent => ({
  type: "run",
  event: {
    event: "clarify.request",
    run_id: run,
    prompt_id: prompt,
    clarify_id: "cl1",
    execution_generation: 1,
    question,
    choices: ["staging", "production"],
  } as RunEvent,
})
const answered = (prompt: string, question: string): ThreadEvent => ({
  type: "answered",
  promptId: prompt,
  answer: { question, choicesOffered: ["staging", "production"], value: "staging" },
})
const clarifyOf = (state: ReturnType<typeof reduce>) =>
  threadTurns(state)
    .at(-1)
    ?.parts.flatMap((part) => (part.kind === "tools" ? part.calls : []))
    .find((call) => call.name === "clarify")

test("a new turn's clarify call does not inherit the last turn's answers", () => {
  let state = reduce(initial, { type: "transcript", rows: [], more: false })
  state = reduce(state, { type: "attach", run: "r1" })
  state = reduce(state, { type: "sent", user: "first", at: 1 })
  state = reduce(state, started("r1"))
  state = reduce(state, asked("r1", "p1", "Which environment should this run against?"))
  state = reduce(state, answered("p1", "Which environment should this run against?"))
  const first = clarifyOf(state)
  assert.ok(first?.result?.includes("staging"), "the answer was written onto the first call")
  assert.equal(Object.keys(state.answers ?? {}).length, 1, "the page kept the answer for its call")

  state = reduce(state, { type: "sent", user: "second", at: 2 })
  assert.equal(state.answers, undefined, "a new turn starts with no recorded answers")
  state = reduce(state, { type: "attach", run: "r2" })
  state = reduce(state, started("r2"))
  state = reduce(state, asked("r2", "p2", "Which services are in scope?"))
  const second = clarifyOf(state)
  assert.ok(second, "the second turn's clarify call is drawn")
  assert.notEqual(second.id, first.id, "the second turn's call id is its own run's")
  assert.equal(second.result, undefined, "the second turn's call starts unanswered")
})
