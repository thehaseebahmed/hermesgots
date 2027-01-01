/**
 * The call a live question came out of. Hermes asks a call's questions one prompt at a time, so the
 * prompt names one question; the call row the agent wrote is the only place the set survives.
 *
 * The arguments and questions below are the ones a real run on this host wrote — a clarify call with
 * four questions, asked as four prompts — cut to the three a phone has to page through.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  clarifyRead,
  clarifyResult,
  clarifyUnwire,
  clarifyWire,
  questionAt,
} from "../src/lib/clarify.ts"
import { questionsAround, questionsOf } from "../src/lib/clarify-questions.ts"

const ASKED = JSON.stringify({
  questions: [
    {
      question: "The card family's two looks:",
      choices: [
        "Keep the split: a card that waits on you floats and wears its own colour; a card that records what happened lies flat and muted",
        "One shell and one header for every card, asking or recorded, so the family is one piece",
      ],
    },
    {
      question: 'The "Recommended" badge:',
      choices: [
        "Keep it: a badge on the suggested choice, which never has to be picked",
        "Drop the badge and tint the suggested choice's row instead, so the recommendation is part of the choice rather than a stamp on it",
      ],
    },
    {
      question:
        "The reason a send was refused, which the thread never shows once the toast has gone:",
      choices: [
        'Keep it out: the row says "Not sent" and no more, as ADR 0071 has it',
        "Put the reason in the row under the bubble, muted and truncated, so a reader coming back later knows why",
      ],
      multi_select: false,
    },
  ],
})

const row = (name, argumentsText) => ({
  tool_calls: [{ function: { name, arguments: argumentsText } }],
})

test("the questions a question belongs to are the call's that put it", () => {
  const questions = questionsOf(ASKED)
  assert.equal(questions.length, 3)
  assert.equal(
    questions[0].id,
    "q0",
    "a question without an id of its own is numbered by its place",
  )
  assert.ok(questions[0].choices?.length, "its choices come with it")

  assert.deepEqual(
    questionsAround('The "Recommended" badge:', [row("clarify", ASKED)])?.map(
      (one) => one.question,
    ),
    [
      "The card family's two looks:",
      'The "Recommended" badge:',
      "The reason a send was refused, which the thread never shows once the toast has gone:",
    ],
    "the whole call comes back, in the order the agent put it",
  )
})

test("a question no call put is no set at all", () => {
  assert.equal(questionsAround("Which logs count as old?", [row("clarify", ASKED)]), undefined)
  assert.equal(questionsAround("Which logs count as old?", []), undefined)
})

test("only a clarify call's questions count, and the newest call that put one wins", () => {
  assert.equal(
    questionsAround("Later", [
      row("terminal", JSON.stringify({ questions: [{ question: "Later" }] })),
    ]),
    undefined,
    "a call that is not the clarify tool asks nothing",
  )
  const rows = [
    row("clarify", JSON.stringify({ questions: [{ question: "Earlier" }] })),
    row("clarify", JSON.stringify({ questions: [{ question: "Later" }] })),
  ]
  assert.deepEqual(
    questionsAround("Later", rows)?.map((one) => one.question),
    ["Later"],
    "the newest call holding the question is the one read",
  )
})

test("arguments the transcript cut short, or never wrote, ask nothing", () => {
  assert.deepEqual(questionsOf(""), [])
  assert.deepEqual(questionsOf('{"questions": [{"question": "unfin'), [])
  assert.deepEqual(questionsOf('{"questions": []}'), [])
  assert.deepEqual(questionsOf('{"questions": [{"question": "  "}]}'), [])
})

test("a question the agent asked alone is still a set, of one", () => {
  const alone = JSON.stringify({ questions: [{ question: "Which environment?" }] })
  assert.deepEqual(questionsAround("Which environment?", [row("clarify", alone)]), [
    { id: "q0", question: "Which environment?" },
  ])
})

test("a question Hermes words with its own hint after it is still the question the call put", () => {
  // Hermes 0.23.1 adds a newline and a localized "skip" hint to every question it asks off its own
  // local viewers, so the prompt's words are the row's, then more.
  const set = questionsOf(ASKED)
  const hinted = `${set[1].question}\nReply "skip" to skip this question.`
  assert.equal(questionAt(set, hinted), 1)
  assert.equal(questionsAround(hinted, [row("clarify", ASKED)])?.length, set.length)
  assert.equal(
    questionAt(set, `${set[1].question} and more`),
    -1,
    "words run on are another question",
  )
})

test("an exact match wins over a question that is another's first line", () => {
  const set = [
    { id: "q0", question: "Which?\nThe long one" },
    { id: "q1", question: "Which?" },
  ]
  assert.equal(questionAt(set, "Which?\nThe long one"), 0)
  assert.equal(questionAt(set, "Which?"), 1)
  assert.equal(questionAt(set, "Which?\nReply skip"), 1)
})

test("a response of Hermes's own word for a skip reads as a question skipped", () => {
  // Through Hermes 0.23.1's run route a skipped question comes back answered, as the word it was
  // sent with.
  const result = (responses) => JSON.stringify({ responses, outcome: "submitted" })
  const read = clarifyRead(
    result([
      {
        question: "Which colour?",
        choices_offered: ["Red", "Blue"],
        status: "answered",
        user_response: "Red",
      },
      {
        question: "Which size?",
        choices_offered: ["Small", "Large"],
        status: "answered",
        user_response: "skip",
      },
      {
        question: "Any notes?",
        choices_offered: null,
        status: "answered",
        user_response: " Skip ",
      },
      { question: "Why?", choices_offered: null, status: "answered", user_response: "skip it" },
    ]),
  )
  assert.deepEqual(
    read.asked.map((one) => one.answers),
    [["Red"], [], [], ["skip it"]],
    "the word alone is a skip, whatever its case; a sentence with it in is an answer",
  )
  const offered = clarifyRead(
    result([
      {
        question: "Next?",
        choices_offered: ["go", "skip"],
        status: "answered",
        user_response: "skip",
      },
    ]),
  )
  assert.deepEqual(offered.asked[0].answers, ["skip"], "a choice the question offered is an answer")
})

test("an answer goes to Hermes's run route in the shape it reads back", () => {
  // Hermes splits a multi-select answer only when it is a JSON list: picks joined with a comma were
  // recorded as one choice, "Auth, Search".
  assert.equal(clarifyWire(["Auth", "Search"]), '["Auth","Search"]', "several picks are a list")
  assert.equal(clarifyWire(["Auth, with a comma"]), '["Auth, with a comma"]', "one pick is too")
  assert.equal(clarifyWire("Postgres"), "Postgres", "one answer is its words")
  assert.equal(clarifyWire(null), "", "a skipped question has none")
  assert.equal(clarifyWire([]), "", "and so has one with nothing picked")
})

test("an answer the app recorded for itself reads as the picks it sent, not the JSON they went as", () => {
  const sent = clarifyWire(["Auth", "Search"])
  assert.deepEqual(clarifyUnwire(sent, true), ["Auth", "Search"], "a list sent is a list kept")
  assert.deepEqual(
    clarifyUnwire("typed it", true),
    ["typed it"],
    "an Other typed alone is one pick",
  )
  assert.equal(clarifyUnwire("Postgres", false), "Postgres", "one answer is its words")
  assert.equal(clarifyUnwire('["a"]', false), '["a"]', "a single-select answer is never parsed")
  assert.equal(clarifyUnwire("", true), null, "a skipped question has none")
  const read = clarifyRead(
    clarifyResult(
      [
        {
          question: "Which features?",
          choicesOffered: ["Auth", "Search"],
          answer: clarifyUnwire(sent, true),
        },
      ],
      "submitted",
    ),
  )
  assert.deepEqual(read.asked[0].answers, ["Auth", "Search"], "the thread draws two picks")
})

// A clarify call as its Receipt card: every state, a set, long choices, more than four choices
// and an older result with no responses.
import { answerText, receiptOf } from "../src/lib/clarify-receipt.ts"

test("an answer sent for a timed-out set is numbered pairs separated by a blank line", () => {
  const question = "Record a demo GIF for the PR?"
  assert.equal(
    answerText([{ at: 0, question, answers: ["Yes"] }]),
    `Q1. ${question}\nA1. Yes`,
    "the question and the answer carry their number",
  )
  assert.equal(
    answerText([{ at: 0, question: `  ${question}  `, answers: [" Yes "] }]),
    `Q1. ${question}\nA1. Yes`,
    "the question and the answer are trimmed, never sent with the room around them",
  )
  assert.equal(
    answerText([
      { at: 0, question: "Which checks should run on it?", answers: ["Lint", "Tests", " Build "] },
    ]),
    "Q1. Which checks should run on it?\nA1. Lint, Tests, Build",
    "several picks read as one line, in the order they were picked",
  )
  assert.equal(
    answerText([
      {
        at: 0,
        question: "Which checks should run on it?",
        answers: ["Lint"],
        words: "and the docs check too",
      },
    ]),
    "Q1. Which checks should run on it?\nA1. Lint\nand the docs check too",
    "words of your own go on a line after the picks, so nothing given is dropped",
  )
  assert.equal(
    answerText([
      {
        at: 0,
        question: "Record a demo GIF for the PR?",
        answers: [],
        words: " Yes, on the settings screen ",
      },
    ]),
    "Q1. Record a demo GIF for the PR?\nA1. Yes, on the settings screen",
    "words alone are the answer",
  )
  assert.equal(
    answerText([
      { at: 0, question: "Open it as a draft?", answers: ["Yes"] },
      {
        at: 1,
        question: "Which checks should run on it?",
        answers: ["Tests"],
        words: "and the docs",
      },
    ]),
    "Q1. Open it as a draft?\nA1. Yes\n\nQ2. Which checks should run on it?\nA2. Tests\nand the docs",
    "each answered question is a numbered pair, with a blank line between pairs",
  )
  assert.equal(
    answerText([{ at: 1, question: "Which checks should run on it?", answers: ["Tests"] }]),
    "Q2. Which checks should run on it?\nA2. Tests",
    "a pair keeps the question's place in the set",
  )
  assert.equal(
    answerText([
      { at: 0, question: "Open it as a draft?", answers: [] },
      { at: 1, question: "Which checks should run on it?", answers: ["Tests"] },
    ]),
    "Q2. Which checks should run on it?\nA2. Tests",
    "a question left blank is no pair",
  )
  assert.equal(
    answerText([{ at: 0, question: "", answers: ["Yes"] }]),
    "",
    "no question is no message",
  )
  assert.equal(answerText([{ at: 0, question, answers: [] }]), "", "nothing picked is no message")
  assert.equal(
    answerText([{ at: 0, question, answers: ["  "] }]),
    "",
    "words of only space are no message either",
  )
})

const reply = (responses, outcome = "submitted") => JSON.stringify({ responses, outcome })
const receiptCall = (questions, responses, outcome = "submitted", extra = {}) => ({
  arguments: JSON.stringify({ questions }),
  result: reply(responses, outcome),
  ...extra,
})

test("a receipt reads every question state from a clarify call", () => {
  const question = "Where should the drawer remember it was open?"
  const choices = ["On this device", "Synced to the host", "Not at all"]
  const picked = receiptOf(
    receiptCall(
      [{ question, choices }],
      [
        {
          question,
          choices_offered: choices,
          status: "answered",
          user_response: "Synced to the host",
        },
      ],
    ),
  )
  assert.deepEqual(picked?.questions[0].choices, [
    { text: "On this device", picked: false },
    { text: "Synced to the host", picked: true },
    { text: "Not at all", picked: false },
  ])
  assert.equal(picked?.questions[0].state, "answered")
  assert.equal(picked?.questions[0].words, undefined)

  const several = receiptOf(
    receiptCall(
      [
        {
          question: "Which checks should run on it?",
          choices: ["Lint", "Tests", "Build"],
          multi_select: true,
        },
      ],
      [
        {
          question: "Which checks should run on it?",
          choices_offered: ["Lint", "Tests", "Build"],
          status: "answered",
          user_response: ["Lint", "Tests"],
        },
      ],
    ),
  )
  assert.deepEqual(
    several?.questions[0].choices.map((one) => [one.text, one.picked]),
    [
      ["Lint", true],
      ["Tests", true],
      ["Build", false],
    ],
  )
  assert.equal(several?.questions[0].multi, true)

  const own = receiptOf(
    receiptCall(
      [
        {
          question: "What should the setting be called?",
          choices: ["Drawer memory", "Remember drawer"],
        },
      ],
      [
        {
          question: "What should the setting be called?",
          choices_offered: ["Drawer memory", "Remember drawer"],
          status: "answered",
          user_response: "Call it Restore drawer, it matches the other toggles",
        },
      ],
    ),
  )
  assert.equal(own?.questions[0].words, "Call it Restore drawer, it matches the other toggles")
  assert.equal(
    own?.questions[0].choices.every((one) => !one.picked),
    true,
  )

  const mixed = receiptOf(
    receiptCall(
      [{ question: "Which?", choices: ["Auth", "Search"], multi_select: true }],
      [
        {
          question: "Which?",
          choices_offered: ["Auth", "Search"],
          status: "answered",
          user_response: ["Auth", "Also email"],
        },
      ],
    ),
  )
  assert.equal(mixed?.questions[0].words, "Also email", "real picks stay and own words quote")
  assert.deepEqual(
    mixed?.questions[0].choices.map((one) => [one.text, one.picked]),
    [
      ["Auth", true],
      ["Search", false],
    ],
  )

  const open = receiptOf(
    receiptCall(
      [{ question: "Anything to add to the PR description?" }],
      [
        {
          question: "Anything to add to the PR description?",
          status: "answered",
          user_response: "Mention it fixes the jump on Android",
        },
      ],
    ),
  )
  assert.equal(open?.questions[0].choices.length, 0)
  assert.equal(open?.questions[0].words, "Mention it fixes the jump on Android")

  const skip = receiptOf(
    receiptCall(
      [{ question: "Record a demo GIF for the PR?", choices: ["Yes, add it to the PR", "No"] }],
      [
        {
          question: "Record a demo GIF for the PR?",
          choices_offered: ["Yes, add it to the PR", "No"],
          status: "skipped",
          user_response: null,
        },
      ],
    ),
  )
  assert.equal(skip?.questions[0].state, "skipped")
  assert.equal(
    skip?.questions[0].choices.every((one) => !one.picked),
    true,
  )

  const skipWord = receiptOf(
    receiptCall(
      [{ question: "Size?", choices: ["Small", "Large"] }],
      [
        {
          question: "Size?",
          choices_offered: ["Small", "Large"],
          status: "answered",
          user_response: "skip",
        },
      ],
    ),
  )
  assert.equal(skipWord?.questions[0].state, "skipped")
  const offeredSkip = receiptOf(
    receiptCall(
      [{ question: "Next?", choices: ["go", "skip"] }],
      [
        {
          question: "Next?",
          choices_offered: ["go", "skip"],
          status: "answered",
          user_response: "skip",
        },
      ],
    ),
  )
  assert.equal(offeredSkip?.questions[0].state, "answered")
  assert.deepEqual(
    offeredSkip?.questions[0].choices.map((one) => [one.text, one.picked]),
    [
      ["go", false],
      ["skip", true],
    ],
  )

  const unanswered = receiptOf(
    receiptCall(
      [{ question: "Record a demo GIF for the PR?", choices: ["Yes", "No"] }],
      [
        {
          question: "Record a demo GIF for the PR?",
          choices_offered: ["Yes", "No"],
          status: "unanswered",
          user_response: null,
        },
      ],
    ),
  )
  assert.equal(unanswered?.questions[0].state, "unanswered")
  const timedOut = receiptOf(
    receiptCall(
      [{ question: "Record a demo GIF for the PR?", choices: ["Yes", "No"] }],
      [
        {
          question: "Record a demo GIF for the PR?",
          choices_offered: ["Yes", "No"],
          status: "answered",
          user_response: "Yes",
        },
      ],
      "timed_out",
    ),
  )
  assert.equal(timedOut?.questions[0].state, "answered")
  assert.deepEqual(
    timedOut?.questions[0].choices.map((one) => [one.text, one.picked]),
    [
      ["Yes", true],
      ["No", false],
    ],
    "an answer given before the wait ran out keeps its pick, whatever the outcome",
  )
  const laterTimeout = receiptOf(
    receiptCall(
      [
        { question: "Open it as a draft?", choices: ["Yes", "No"] },
        { question: "Which checks should run on it?", choices: ["Lint", "Tests"] },
      ],
      [
        {
          question: "Open it as a draft?",
          choices_offered: ["Yes", "No"],
          status: "answered",
          user_response: "Yes",
        },
        {
          question: "Which checks should run on it?",
          choices_offered: ["Lint", "Tests"],
          status: "unanswered",
          user_response: null,
        },
      ],
      "timed_out",
    ),
  )
  assert.deepEqual(
    laterTimeout?.questions.map((one) => [
      one.state,
      one.choices.filter((c) => c.picked).map((c) => c.text),
    ]),
    [
      ["answered", ["Yes"]],
      ["unanswered", []],
    ],
    "a later question's timeout leaves the first question's answer highlighted",
  )
})

test("a receipt set keeps the call's order, strips hints and marks the first pick", () => {
  const set = [
    {
      question: 'Open it as a draft?\nReply "skip" to skip this question.',
      choices: ["Yes, as a draft (Recommended)", "No, ready for review"],
    },
    {
      question: "Which checks should run on it?",
      choices: ["Lint", "Tests", "Build"],
      multi_select: true,
    },
  ]
  const card = receiptOf({
    arguments: JSON.stringify({ questions: set }),
    result: reply([
      {
        question: "Which checks should run on it?",
        choices_offered: ["Lint", "Tests", "Build"],
        status: "skipped",
        user_response: null,
      },
      {
        question: 'Open it as a draft?\nReply "skip" to skip this question.',
        choices_offered: ["Yes, as a draft", "No, ready for review"],
        status: "answered",
        user_response: "Yes, as a draft",
      },
    ]),
  })
  assert.deepEqual(
    card?.questions.map((one) => one.question),
    ["Open it as a draft?", "Which checks should run on it?"],
    "the call's order wins",
  )
  assert.deepEqual(card?.questions[0].choices, [
    { text: "Yes, as a draft", picked: true, recommended: true },
    { text: "No, ready for review", picked: false },
  ])
  assert.equal(card?.questions[1].state, "skipped")
})

test("a receipt lists long choices and folds more than four", () => {
  const long = receiptOf(
    receiptCall(
      [
        {
          question: "How strict should the check be?",
          choices: ["Refuse the step and say what to do instead", "Warn in the result"],
        },
      ],
      [
        {
          question: "How strict should the check be?",
          choices_offered: ["Refuse the step and say what to do instead", "Warn in the result"],
          status: "answered",
          user_response: "Warn in the result",
        },
      ],
    ),
  )
  assert.equal(long?.questions[0].list, true)
  const short = receiptOf(
    receiptCall(
      [{ question: "Size?", choices: ["Exactly twenty eight chars!", "No"] }],
      [
        {
          question: "Size?",
          choices_offered: ["Exactly twenty eight chars!", "No"],
          status: "answered",
          user_response: "No",
        },
      ],
    ),
  )
  assert.equal(short?.questions[0].list, false, "28 characters still draws chips")

  const many = ["Amsterdam", "Frankfurt", "London", "Paris", "Stockholm", "Dublin"]
  const folded = receiptOf(
    receiptCall(
      [{ question: "Which region should the host run in?", choices: many }],
      [
        {
          question: "Which region should the host run in?",
          choices_offered: many,
          status: "answered",
          user_response: "Stockholm",
        },
      ],
    ),
  )
  assert.deepEqual(
    folded?.questions[0].shown,
    [0, 1, 4],
    "mark, first other, then each pick in order",
  )
  assert.equal(folded?.questions[0].choices.length, 6, "the fold keeps every choice")
  const withMark = receiptOf({
    arguments: JSON.stringify({
      questions: [
        {
          question: "Which region should the host run in?",
          choices: ["Amsterdam (Recommended)", ...many.slice(1)],
        },
      ],
    }),
    result: reply([
      {
        question: "Which region should the host run in?",
        choices_offered: many,
        status: "answered",
        user_response: "Stockholm",
      },
    ]),
  })
  assert.equal(withMark?.questions[0].choices[0].recommended, true)
  assert.deepEqual(withMark?.questions[0].shown, [0, 1, 4], "the mark is one of the first three")
})

test("a receipt reads an old result from the call's label and its answers", () => {
  const old = receiptOf({
    arguments: "",
    label: "Which colour?",
    result: JSON.stringify({ user_response: "Red", outcome: "submitted" }),
  })
  assert.deepEqual(old, {
    questions: [
      {
        question: "Which colour?",
        choices: [{ text: "Red", picked: true }],
        state: "answered",
        list: false,
        multi: false,
      },
    ],
  })
  const plainText = receiptOf({ arguments: "", label: "Which colour?", result: "Red" })
  assert.deepEqual(plainText?.questions[0].choices, [{ text: "Red", picked: true }])
  assert.equal(receiptOf({ arguments: "", label: "Which colour?", result: "" }), null)
  assert.equal(
    receiptOf({ arguments: "", label: "Which colour?" }),
    null,
    "a waiting call gets no card",
  )
})

test("a receipt reads an old transcript result from the call's arguments", () => {
  const card = receiptOf({
    arguments: JSON.stringify({ question: "Which logs?" }),
    result: JSON.stringify({ user_response: "Older than 90 days", outcome: "submitted" }),
  })
  assert.equal(
    card?.questions[0].question,
    "Which logs?",
    "a transcript call has arguments, not a label",
  )
  assert.deepEqual(card?.questions[0].choices, [{ text: "Older than 90 days", picked: true }])
})

test("a receipt keeps a question whose response omits the question text", () => {
  const card = receiptOf({
    arguments: JSON.stringify({
      questions: [
        { question: "First?", choices: ["Yes", "No"] },
        { question: "Second?", choices: ["A", "B"] },
      ],
    }),
    result: reply([
      { choices_offered: ["Yes", "No"], status: "answered", user_response: "Yes" },
      { question: "Second?", choices_offered: ["A", "B"], status: "answered", user_response: "A" },
    ]),
  })
  assert.deepEqual(
    card?.questions.map((one) => one.question),
    ["First?", "Second?"],
  )
})

test("a receipt with every choice picked leaves nothing to fold", () => {
  const picks = ["A", "B", "C", "D", "E"]
  const card = receiptOf(
    receiptCall(
      [{ question: "Pick?", choices: picks, multi_select: true }],
      [{ question: "Pick?", choices_offered: picks, status: "answered", user_response: picks }],
    ),
  )
  assert.equal(card?.questions[0].shown, undefined)
})
