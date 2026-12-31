import type { Meta, StoryObj } from "@storybook/react-vite"

import { receiptOf, type Receipt } from "@/lib/clarify-receipt"
import { AskedCard } from "./asked-card"
import { BOTS } from "./bots"
import { HubScope } from "./hub-scope"

const meta = {
  title: "Redesign/Molecules/Answered question",
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <HubScope bot={BOTS[0]} className="flex w-[390px] max-w-full flex-col gap-3">
        <Story />
      </HubScope>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

interface Asked {
  question: string
  choices?: string[]
  multi_select?: boolean
}

const replied = (
  question: string,
  choices: string[] | null,
  status: "answered" | "skipped" | "unanswered",
  user_response: string | string[] | null,
) => ({ question, choices_offered: choices, status, user_response })

const receipt = (
  questions: Asked[],
  responses: ReturnType<typeof replied>[],
  outcome = "submitted",
): Receipt =>
  receiptOf({
    arguments: JSON.stringify({ questions }),
    result: JSON.stringify({ responses, outcome }),
  }) ?? { questions: [] }

const drawer: Asked = {
  question: "Where should the drawer remember it was open?",
  choices: ["On this device (Recommended)", "Synced to the host", "Not at all"],
}
const drawerOffered = ["On this device", "Synced to the host", "Not at all"]

/** A single answer picked; the recommendation was another choice. */
export const PickedOne: Story = {
  name: "Picked one",
  render: () => (
    <AskedCard
      bot={BOTS[0]}
      model={receipt(
        [drawer],
        [replied(drawer.question, drawerOffered, "answered", "Synced to the host")],
      )}
    />
  ),
}

/** The recommended choice is also the pick. */
export const PickedRecommended: Story = {
  name: "Picked the recommended one",
  render: () => (
    <AskedCard
      bot={BOTS[0]}
      model={receipt(
        [drawer],
        [replied(drawer.question, drawerOffered, "answered", "On this device")],
      )}
    />
  ),
}

/** Multi-select: every pick filled. */
export const PickedSeveral: Story = {
  name: "Picked several",
  render: () => (
    <AskedCard
      bot={BOTS[0]}
      model={receipt(
        [
          {
            question: "Which checks should run on it?",
            choices: ["Lint", "Tests", "Build"],
            multi_select: true,
          },
        ],
        [
          replied("Which checks should run on it?", ["Lint", "Tests", "Build"], "answered", [
            "Lint",
            "Tests",
          ]),
        ],
      )}
    />
  ),
}

/** The quote first, then what was passed on. */
export const OwnWords: Story = {
  name: "Own words, with choices",
  render: () => (
    <AskedCard
      bot={BOTS[0]}
      model={receipt(
        [
          {
            question: "What should the setting be called?",
            choices: ["Drawer memory (Recommended)", "Remember drawer", "Keep drawer open"],
          },
        ],
        [
          replied(
            "What should the setting be called?",
            ["Drawer memory", "Remember drawer", "Keep drawer open"],
            "answered",
            "Call it Restore drawer, it matches the other toggles",
          ),
        ],
      )}
    />
  ),
}

/** A question that offered none. */
export const OwnWordsOnly: Story = {
  name: "Own words, no choices",
  render: () => (
    <AskedCard
      bot={BOTS[0]}
      model={receipt(
        [{ question: "Anything to add to the PR description?" }],
        [
          replied(
            "Anything to add to the PR description?",
            null,
            "answered",
            "Mention it fixes the jump on Android",
          ),
        ],
      )}
    />
  ),
}

/** Status skipped in the result. */
export const Skipped: Story = {
  name: "Skipped",
  render: () => (
    <AskedCard
      bot={BOTS[0]}
      model={receipt(
        [
          {
            question: "Record a demo GIF for the PR?",
            choices: ["Yes, add it to the PR (Recommended)", "No"],
          },
        ],
        [
          replied(
            "Record a demo GIF for the PR?",
            ["Yes, add it to the PR", "No"],
            "skipped",
            null,
          ),
        ],
      )}
    />
  ),
}

/** Status unanswered: the wait ran out. */
export const NoAnswer: Story = {
  name: "No answer",
  render: () => (
    <AskedCard
      bot={BOTS[0]}
      model={receipt(
        [
          {
            question: "Record a demo GIF for the PR?",
            choices: ["Yes, add it to the PR (Recommended)", "No"],
          },
        ],
        [
          replied(
            "Record a demo GIF for the PR?",
            ["Yes, add it to the PR", "No"],
            "unanswered",
            null,
          ),
        ],
      )}
    />
  ),
}

/** The wait ran out and the card can answer: a press picks a choice, and Send sends it. */
export const AnswerItNow: Story = {
  name: "Answer it now",
  render: () => (
    <AskedCard
      bot={BOTS[0]}
      model={receipt(
        [
          {
            question: "Record a demo GIF for the PR?",
            choices: ["Yes, add it to the PR (Recommended)", "No"],
          },
        ],
        [
          replied(
            "Record a demo GIF for the PR?",
            ["Yes, add it to the PR", "No"],
            "unanswered",
            null,
          ),
        ],
      )}
      onAnswer={async () => true}
    />
  ),
}

/** A set whose wait ran out: one full-width Send answers bar sends every answered pair as numbered text. */
export const AnswerSetNow: Story = {
  name: "Answer a set now",
  render: () => (
    <AskedCard
      bot={BOTS[0]}
      model={receipt(
        [
          {
            question: "Open it as a draft?",
            choices: ["Yes, as a draft (Recommended)", "No, ready for review"],
          },
          {
            question: "Which checks should run on it?",
            choices: ["Lint", "Tests", "Build"],
          },
        ],
        [
          replied(
            "Open it as a draft?",
            ["Yes, as a draft", "No, ready for review"],
            "unanswered",
            null,
          ),
          replied("Which checks should run on it?", ["Lint", "Tests", "Build"], "unanswered", null),
        ],
        "timed_out",
      )}
      onAnswer={async () => true}
    />
  ),
}

/** One card, numbered; a skip inside a set gets its own tag. */
export const SetOfQuestions: Story = {
  name: "A set of questions",
  render: () => (
    <AskedCard
      bot={BOTS[0]}
      model={receipt(
        [
          {
            question: "Open it as a draft?",
            choices: ["Yes, as a draft (Recommended)", "No, ready for review"],
          },
          {
            question: "Which checks should run on it?",
            choices: ["Lint", "Tests", "Build"],
          },
        ],
        [
          replied(
            "Open it as a draft?",
            ["Yes, as a draft", "No, ready for review"],
            "answered",
            "Yes, as a draft",
          ),
          replied("Which checks should run on it?", ["Lint", "Tests", "Build"], "skipped", null),
        ],
      )}
    />
  ),
}

/** Any choice over 28 characters: a list, not chips. */
export const LongChoices: Story = {
  name: "Long choices",
  render: () => (
    <AskedCard
      bot={BOTS[0]}
      model={receipt(
        [
          {
            question: "How strict should the check be?",
            choices: [
              "Refuse the step and say what to do instead (Recommended)",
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
    />
  ),
}

const regions = ["Amsterdam (Recommended)", "Frankfurt", "London", "Paris", "Stockholm", "Dublin"]
const regionsOffered = ["Amsterdam", "Frankfurt", "London", "Paris", "Stockholm", "Dublin"]
const regionCard = () =>
  receipt(
    [{ question: "Which region should the host run in?", choices: regions }],
    [replied("Which region should the host run in?", regionsOffered, "answered", "Stockholm")],
  )

/** Over 4: picked, recommended, then the first others; the rest fold. */
export const ManyChoicesFolded: Story = {
  name: "Many choices, folded",
  render: () => <AskedCard bot={BOTS[0]} model={regionCard()} />,
}

/** A tap on "+N more" opens them in place. */
export const ManyChoicesOpened: Story = {
  name: "Many choices, opened",
  render: () => <AskedCard bot={BOTS[0]} model={regionCard()} defaultOpen />,
}
