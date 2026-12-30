/**
 * The question's own line in the thread. While the run waits the form is in the composer slot, so
 * the thread says only that it waits — a card there would repeat the question beside the one being
 * answered (reported as a question card drawn twice). Once answered, the call's result is the card's
 * only source: the message a screen like chat-next draws carries no `clarify` of its own.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { MessageItem } from "@/components/chat/message-item"
import type { Message, ToolEvent } from "@/lib/db"
import { findAll, mount, text } from "./component-kit.tsx"

const QUESTION = "Which logs should I count as old?"

const clarify: ToolEvent = {
  toolCallId: "call-question",
  tool: "clarify",
  label: QUESTION,
  status: "running",
  startedAt: 1,
  contentOffset: 0,
}

const reply = (tool: ToolEvent): Message => ({
  id: "m-1",
  conversationId: "c-1",
  role: "assistant",
  content: "",
  status: "streaming",
  createdAt: 1,
  tools: [tool],
})

async function drawn(message: Message) {
  let body = ""
  await mount(<MessageItem message={message} showStats />, async () => {
    body = text()
  })
  return body
}

test("a question still waiting says so in one line, with no card of its own", async () => {
  const body = await drawn(reply(clarify))
  assert.equal(
    body.split("Waiting for your answer").length - 1,
    1,
    `one waiting line, not two: "${body}"`,
  )
  assert.doesNotMatch(body, new RegExp(QUESTION), `the question is the composer's: "${body}"`)
  assert.equal(
    findAll("[data-slot=card]").length,
    0,
    `no card of the question's own in the thread: "${body}"`,
  )
  assert.doesNotMatch(body, /Ask again/, `nothing was missed: "${body}"`)
})

test("an answered call reads its answer, without the form", async () => {
  const answered: ToolEvent = {
    ...clarify,
    status: "completed",
    endedAt: 2,
    result: JSON.stringify({
      responses: [
        {
          question: QUESTION,
          choices_offered: ["Older than 90 days"],
          status: "answered",
          user_response: "Older than 90 days",
        },
      ],
      outcome: "submitted",
    }),
  }
  const body = await drawn(reply(answered))
  assert.match(body, /Answered/, `the card says it was answered: "${body}"`)
  assert.match(body, /Older than 90 days/, `the answer is shown: "${body}"`)
  assert.doesNotMatch(body, /No answer|Ask again/, `nothing is owed: "${body}"`)
})

test("a skipped question reads as an answer of its own, drawn like the others", async () => {
  const mixed: ToolEvent = {
    ...clarify,
    status: "completed",
    endedAt: 2,
    result: JSON.stringify({
      responses: [
        {
          question: "Which colour?",
          choices_offered: ["Red", "Blue"],
          status: "answered",
          user_response: "Red",
        },
        { question: "Which size?", choices_offered: ["Small", "Large"], status: "skipped" },
      ],
      outcome: "submitted",
    }),
  }
  await mount(<MessageItem message={reply(mixed)} showStats />, async () => {
    const bubbles = findAll("[data-slot=card] p").filter((one) =>
      /^(Red|Skipped)$/.test(one.textContent ?? ""),
    )
    assert.deepEqual(
      bubbles.map((one) => one.textContent),
      ["Red", "Skipped"],
      "an answer and a skipped one, in the order asked",
    )
    assert.equal(
      bubbles[1].className,
      bubbles[0].className,
      "the skipped one wears the answer's own look",
    )
  })
})

test("a call that ended with nothing said of it claims no outcome while its turn runs", async () => {
  // Hermes's stream completes a clarify with no result; the answer reaches the call a moment later,
  // from the card or from the plugin giving a handed form's answers. "No answer" there is wrong.
  const ended: ToolEvent = { ...clarify, status: "completed", endedAt: 2, result: "" }
  let body = ""
  await mount(<MessageItem message={reply(ended)} showStats busy />, async () => {
    body = text()
  })
  assert.doesNotMatch(
    body,
    /No answer|Ask again|Waiting for your answer/,
    `nothing claimed: "${body}"`,
  )
  // Once the turn is over a call that still holds nothing never got an answer, and says so.
  const over = await drawn({ ...reply(ended), status: "complete" })
  assert.match(over, /No answer/, `a call nothing answered reads as such: "${over}"`)
})
