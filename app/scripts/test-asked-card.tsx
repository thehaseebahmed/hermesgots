/** The Receipt card: every state it draws, its screen-reader words and its choice folding. */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import { AskedCard } from "@/components/asked-card"
import { BOTS } from "@/components/bots"
import { receiptOf, type Receipt } from "@/lib/clarify-receipt"
import { click, find, mount, settle } from "./component-kit.tsx"

const replied = (
  question: string,
  choices: string[] | null,
  status: "answered" | "skipped" | "unanswered",
  user_response: string | string[] | null,
) => ({ question, choices_offered: choices, status, user_response })

const card = (
  questions: { question: string; choices?: string[]; multi_select?: boolean }[],
  responses: ReturnType<typeof replied>[],
  outcome = "submitted",
): Receipt =>
  receiptOf({
    arguments: JSON.stringify({ questions }),
    result: JSON.stringify({ responses, outcome }),
  }) ?? { questions: [] }

const button = (words: string) =>
  [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === words) ?? null

test("a receipt card draws chips, quotes, tags and screen-reader words", async () => {
  const question = "Where should the drawer remember it was open?"
  const choices = ["On this device", "Synced to the host", "Not at all"]
  await mount(
    <AskedCard
      bot={BOTS[0]}
      model={card(
        [{ question, choices: ["On this device (Recommended)", ...choices.slice(1)] }],
        [replied(question, choices, "answered", "Synced to the host")],
      )}
    />,
    async () => {
      const figure = find("figure")
      assert.ok(figure)
      assert.equal(figure.getAttribute("aria-label"), `Hermes asked: ${question}`)
      assert.match(figure.textContent ?? "", /Hermes asked/)
      assert.equal(find('[data-choice="Synced to the host"]')?.getAttribute("data-picked"), "true")
      assert.equal(find('[data-choice="Not at all"]')?.getAttribute("data-picked"), null)
      assert.ok(find('[aria-label="Recommended"]'), "the marked choice carries its star label")
      assert.match(figure.textContent ?? "", /picked/)
    },
  )

  await mount(
    <AskedCard
      bot={BOTS[0]}
      model={card(
        [
          {
            question: "What should the setting be called?",
            choices: ["Drawer memory", "Remember drawer"],
          },
        ],
        [
          replied(
            "What should the setting be called?",
            ["Drawer memory", "Remember drawer"],
            "answered",
            "Call it Restore drawer, it matches the other toggles",
          ),
        ],
      )}
    />,
    async () => {
      const text = document.body.textContent ?? ""
      assert.match(text, /Call it Restore drawer, it matches the other toggles/)
      assert.match(text, /Instead of/)
      assert.equal(find('[data-choice="Drawer memory"]')?.getAttribute("data-picked"), null)
    },
  )

  await mount(
    <AskedCard
      bot={BOTS[0]}
      model={card(
        [{ question: "Record a demo GIF for the PR?", choices: ["Yes", "No"] }],
        [replied("Record a demo GIF for the PR?", ["Yes", "No"], "skipped", null)],
      )}
    />,
    async () => {
      assert.match(document.body.textContent ?? "", /Skipped/)
      assert.equal(find("figure")?.getAttribute("data-state"), "skipped")
      assert.equal(document.querySelectorAll("[data-picked]").length, 0)
    },
  )

  await mount(
    <AskedCard
      bot={BOTS[0]}
      model={card(
        [{ question: "Record a demo GIF for the PR?", choices: ["Yes", "No"] }],
        [replied("Record a demo GIF for the PR?", ["Yes", "No"], "unanswered", null)],
      )}
    />,
    async () => {
      assert.match(document.body.textContent ?? "", /No answer/)
      assert.equal(find("figure")?.getAttribute("data-state"), "unanswered")
      assert.equal(button("Send"), null, "a card with nothing to send from offers no answer")
    },
  )
})

test("a question whose wait ran out answers in place and sends the question and the answer", async () => {
  const question = "Record a demo GIF for the PR?"
  const choices = ["Yes", "No"]
  const sent: string[] = []
  const model = card([{ question, choices }], [replied(question, choices, "unanswered", null)])
  const send = () => button("Send")
  await mount(
    <AskedCard
      bot={BOTS[0]}
      model={model}
      onAnswer={async (text) => {
        sent.push(text)
        return true
      }}
    />,
    async () => {
      assert.equal(send()?.hasAttribute("disabled"), true, "nothing picked is nothing to send")
      await click(button("Yes"))
      assert.equal(
        find('[data-choice="Yes"]')?.getAttribute("aria-pressed"),
        "true",
        "a choice takes a press and shows it",
      )
      assert.equal(find('[data-choice="Yes"]')?.tagName, "BUTTON")
      await click(send())
      assert.deepEqual(
        sent,
        [`Q1. ${question}\nA1. Yes`],
        "the question and the answer carry their number",
      )
      assert.equal(
        find('[data-choice="Yes"]')?.getAttribute("data-picked"),
        "true",
        "the pick stays filled once it is sent",
      )
      assert.doesNotMatch(
        find("figure")?.textContent ?? "",
        /No answer/,
        "an answered card stops saying the wait ran out",
      )
      assert.equal(send(), null, "the form goes once the answer is sent")
    },
  )
})

test("a timed-out set sends one numbered message from one Send", async () => {
  const first = "Open it as a draft?"
  const second = "Which checks should run on it?"
  const model = card(
    [
      { question: first, choices: ["Yes, as a draft", "No, ready for review"] },
      { question: second, choices: ["Lint", "Tests", "Build"], multi_select: true },
    ],
    [
      replied(first, ["Yes, as a draft", "No, ready for review"], "unanswered", null),
      replied(second, ["Lint", "Tests", "Build"], "unanswered", null),
    ],
    "timed_out",
  )
  const sent: string[] = []
  await mount(
    <AskedCard
      bot={BOTS[0]}
      model={model}
      onAnswer={async (text) => {
        sent.push(text)
        return true
      }}
    />,
    async () => {
      const sends = () =>
        [...document.querySelectorAll("button")].filter(
          (one) => one.textContent?.trim() === "Send answers",
        )
      assert.equal(sends().length, 1, "the set has one Send answers button, at the end of the card")
      assert.equal(sends()[0]?.hasAttribute("disabled"), true, "nothing picked is nothing to send")
      await click(button("Yes, as a draft"))
      assert.equal(sends()[0]?.hasAttribute("disabled"), false, "one pick alone makes Send live")
      await click(button("Tests"))
      await click(button("Build"))
      await click(sends()[0]!)
      assert.deepEqual(
        sent,
        [`Q1. ${first}\nA1. Yes, as a draft\n\nQ2. ${second}\nA2. Tests, Build`],
        "the set goes as one text with a numbered pair per question",
      )
      assert.equal(sends().length, 0, "the form goes once the set is sent")
    },
  )
})

test("a set with one answered question sends only the timed-out one under its own number", async () => {
  const first = "Open it as a draft?"
  const second = "Which checks should run on it?"
  const model = card(
    [
      { question: first, choices: ["Yes, as a draft", "No, ready for review"] },
      { question: second, choices: ["Lint", "Tests", "Build"] },
    ],
    [
      replied(first, ["Yes, as a draft", "No, ready for review"], "answered", "Yes, as a draft"),
      replied(second, ["Lint", "Tests", "Build"], "unanswered", null),
    ],
    "timed_out",
  )
  const sent: string[] = []
  await mount(
    <AskedCard
      bot={BOTS[0]}
      model={model}
      onAnswer={async (text) => {
        sent.push(text)
        return true
      }}
    />,
    async () => {
      await click(button("Tests"))
      await click(button("Send answers"))
      assert.deepEqual(sent, [`Q2. ${second}\nA2. Tests`])
    },
  )
})

test("a refused answer keeps the form, and a pick beside words sends both", async () => {
  const question = "Which checks should run on it?"
  const choices = ["Lint", "Tests", "Build"]
  const sent: string[] = []
  const model = card([{ question, choices }], [replied(question, choices, "unanswered", null)])
  let take = false
  await mount(
    <AskedCard
      bot={BOTS[0]}
      model={model}
      onAnswer={async (text) => {
        sent.push(text)
        return take
      }}
    />,
    async () => {
      await click(button("Tests"))
      await click(button("Send"))
      assert.deepEqual(sent, [`Q1. ${question}\nA1. Tests`])
      assert.ok(button("Send"), "a refusal hands the form back rather than claiming it went")

      await click(button("Answer in my own words"))
      const field = find('textarea[aria-label="Your answer in your own words"]')
      assert.ok(field, "the card takes words of your own")
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
          field,
          "Lint and tests, but not the build",
        )
        field!.dispatchEvent(new Event("input", { bubbles: true }))
      })
      await settle()
      assert.equal(
        find('[data-choice="Tests"]')?.getAttribute("aria-pressed"),
        "true",
        "a pick made before typing still shows, because it still goes",
      )
      take = true
      await click(button("Send"))
      assert.equal(
        sent.at(-1),
        `Q1. ${question}\nA1. Tests\nLint and tests, but not the build`,
        "the pick and the words both go, nothing given is dropped",
      )
      assert.match(
        find("figure")?.textContent ?? "",
        /Lint and tests, but not the build/,
        "the card quotes the words it sent",
      )
      assert.equal(
        find('[data-choice="Tests"]')?.getAttribute("data-picked"),
        "true",
        "and keeps the pick filled",
      )
    },
  )
})

test("a receipt card draws a set with numbers and an inner tag", async () => {
  const first = "Open it as a draft?"
  const second = "Which checks should run on it?"
  await mount(
    <AskedCard
      bot={BOTS[0]}
      model={card(
        [
          { question: first, choices: ["Yes, as a draft", "No, ready for review"] },
          { question: second, choices: ["Lint", "Tests", "Build"] },
        ],
        [
          replied(
            first,
            ["Yes, as a draft", "No, ready for review"],
            "answered",
            "Yes, as a draft",
          ),
          replied(second, ["Lint", "Tests", "Build"], "skipped", null),
        ],
      )}
    />,
    async () => {
      const text = document.body.textContent ?? ""
      assert.match(text, /2 questions/)
      assert.match(text, /1 of 2/)
      assert.match(text, /2 of 2/)
      assert.equal(document.querySelectorAll("[data-question]").length, 2)
      assert.match(find('[data-question="2"]')?.textContent ?? "", /Skipped/)
      assert.doesNotMatch(find('[data-question="1"]')?.textContent ?? "", /Skipped/)
    },
  )
})

test("a receipt card lists long choices and folds more than four", async () => {
  await mount(
    <AskedCard
      bot={BOTS[0]}
      model={card(
        [
          {
            question: "How strict should the check be?",
            choices: [
              "Refuse the step and say what to do instead",
              "Warn in the result, never block the work",
            ],
          },
        ],
        [
          replied(
            "How strict should the check be?",
            [
              "Refuse the step and say what to do instead",
              "Warn in the result, never block the work",
            ],
            "answered",
            "Warn in the result, never block the work",
          ),
        ],
      )}
    />,
    async () => {
      assert.ok(find('[data-layout="list"]'))
      assert.equal(find('[data-layout="chips"]'), null)
      assert.equal(
        find('[data-choice="Warn in the result, never block the work"]')?.getAttribute(
          "data-picked",
        ),
        "true",
      )
    },
  )

  const regions = ["Amsterdam", "Frankfurt", "London", "Paris", "Stockholm", "Dublin"]
  const many = card(
    [{ question: "Which region should the host run in?", choices: regions }],
    [replied("Which region should the host run in?", regions, "answered", "Stockholm")],
  )
  await mount(<AskedCard bot={BOTS[0]} model={many} />, async () => {
    assert.equal(document.querySelectorAll("[data-choice]").length, 3)
    assert.equal(find('[data-choice="Stockholm"]')?.getAttribute("data-picked"), "true")
    const more = button("+3 more")
    assert.ok(more, "the folded choices offer +3 more")
    await click(more)
    assert.equal(document.querySelectorAll("[data-choice]").length, 6)
    const fewer = button("Show fewer")
    assert.ok(fewer)
    await click(fewer)
    assert.equal(document.querySelectorAll("[data-choice]").length, 3)
    assert.ok(button("+3 more"))
  })
})

test("a receipt card shows every pick when over four are all picked", async () => {
  const picks = ["A", "B", "C", "D", "E"]
  const model = card(
    [{ question: "Pick?", choices: picks, multi_select: true }],
    [replied("Pick?", picks, "answered", picks)],
  )
  await mount(<AskedCard bot={BOTS[0]} model={model} />, async () => {
    assert.equal(document.querySelectorAll("[data-choice]").length, 5)
    assert.equal(button("Show fewer"), null)
    assert.equal(button("+0 more"), null)
  })
})
