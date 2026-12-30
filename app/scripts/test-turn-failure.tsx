// The failed card and the path that feeds it: a classified provider failure keeps its typed fields
// from the host's failure route through the thread state and row, and the card draws the short
// reason with the raw words underneath; an older host's words alone render as before.
import assert from "node:assert/strict"
import test from "node:test"

import { VoiceProvider } from "@/components/block-actions"
import { Failed } from "@/components/chat-parts"
import { chatRows } from "@/chat-next/rows"
import { initial, reduce, threadTurns } from "@/chat-next/state"

import { click, find, mount } from "./component-kit.tsx"

const NOW = 1_800_000_000_000

const row = (id, role, content, extra = {}) => ({ id, role, content, ...extra })

test("a host failure's typed fields reach the failed turn and its row", () => {
  let state = reduce(initial, {
    type: "transcript",
    more: false,
    rows: [
      row(1, "user", "Check the backup"),
      row(2, "assistant", "Your request was not processed.", {
        display_kind: "failed_turn",
        timestamp: 100,
      }),
    ],
  })
  state = reduce(state, {
    type: "host-failure",
    text: "429 from the provider",
    at: 100_000,
    failureClass: "rate_limit",
    retryable: true,
    resetsAt: NOW + 12 * 60_000,
    attempts: 2,
  })
  const turns = threadTurns(state)
  assert.deepEqual(turns[0].failed, {
    text: "429 from the provider",
    failureClass: "rate_limit",
    retryable: true,
    resetsAt: NOW + 12 * 60_000,
    attempts: 2,
  })
  assert.deepEqual(chatRows({ turns, now: NOW }).at(-1), {
    k: "failed",
    id: "t0-failed",
    t: "429 from the provider",
    request: "Check the backup",
    at: 100_000,
    failureClass: "rate_limit",
    retryable: true,
    resetsAt: NOW + 12 * 60_000,
    attempts: 2,
  })
})

test("a notice row with no time takes its age from when the host said the run gave up", () => {
  let state = reduce(initial, {
    type: "transcript",
    more: false,
    rows: [
      row(1, "user", "Check the backup"),
      row(2, "assistant", "Your request was not processed.", { display_kind: "failed_turn" }),
    ],
  })
  assert.equal(threadTurns(state)[0].failedAt, undefined, "the notice row says no time")
  state = reduce(state, { type: "host-failure", text: "429 from the provider", at: 100_000 })
  const turns = threadTurns(state)
  assert.equal(turns[0].failedAt, 100_000)
  assert.equal(chatRows({ turns, now: NOW }).at(-1).at, 100_000)
})

test("a host failure with words alone leaves the turn and row as an older host's", () => {
  let state = reduce(initial, {
    type: "transcript",
    more: false,
    rows: [
      row(1, "user", "Check the backup"),
      row(2, "assistant", "Your request was not processed.", {
        display_kind: "failed_turn",
        timestamp: 100,
      }),
    ],
  })
  state = reduce(state, {
    type: "host-failure",
    text: "You have used up this account's usage for now.",
    at: 100_000,
  })
  const [turn] = threadTurns(state)
  assert.deepEqual(turn.failed, { text: "You have used up this account's usage for now." })
  assert.deepEqual(chatRows({ turns: [turn], now: NOW }).at(-1), {
    k: "failed",
    id: "t0-failed",
    t: "You have used up this account's usage for now.",
    request: "Check the backup",
    at: 100_000,
  })
})

const strip = () =>
  [...document.querySelectorAll('[data-slot="reply-actions"] > *')].map(
    (one) => one.getAttribute("aria-label") ?? (one.tagName === "TIME" ? "time" : one.tagName),
  )

test("a failed turn ends on a reply's row, with Try again in the thread symbol's place", async () => {
  let retried = 0
  const voice = { speak: async () => new Blob() }
  await mount(
    <VoiceProvider host={voice}>
      <Failed
        text="The model refused the key."
        at={NOW - 5 * 60_000}
        now={NOW}
        onRetry={() => {
          retried += 1
        }}
      />
    </VoiceProvider>,
    async () => {
      assert.deepEqual(strip(), ["Copy this text", "Read it aloud", "Try again", "time"])
      assert.equal(find("time")?.textContent, "5m ago", "the age reads against the pinned clock")
      assert.equal(find('button[aria-label="Make it a thread"]'), null, "nothing to quote")
      assert.equal(
        [...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Try again"),
        false,
        "no big Try again button under the words",
      )
      assert.match(
        find('button[aria-label="Try again"] svg')?.getAttribute("class") ?? "",
        /lucide-play/,
        "a play symbol",
      )
      await click(find('button[aria-label="Try again"]'))
      assert.equal(retried, 1)
    },
  )
})

test("a failed turn on a host with no voice, or one still at work, leaves those symbols out", async () => {
  await mount(<Failed text="The model refused the key." now={NOW} />, async () => {
    assert.deepEqual(strip(), ["Copy this text"], "no Read it aloud, no Try again, no age")
  })
})

test("the failed card draws a known class's reason, hint, raw words and Try again", async () => {
  let retried = 0
  await mount(
    <Failed
      text="You have used up this account's usage for now."
      failureClass="rate_limit"
      retryable
      resetsAt={NOW + 12 * 60_000}
      attempts={2}
      now={NOW}
      onRetry={() => {
        retried += 1
      }}
    />,
    async () => {
      assert.deepEqual(
        [...document.querySelectorAll("p")].map((p) => p.textContent),
        [
          "Rate limited by the provider — retryable, resets in 12 min, after 2 attempts",
          "You have used up this account's usage for now.",
        ],
      )
      await click(find('button[aria-label="Try again"]'))
      assert.equal(retried, 1, "Try again asks the turn again")
    },
  )
})

test("both lines of the failed card wrap an unbroken provider text", async () => {
  const long = "provider-error-".repeat(10)
  await mount(<Failed text={long} failureClass="rate_limit" now={NOW} />, async () => {
    const lines = [...document.querySelectorAll("p")]
    assert.equal(lines.length, 2, "the short reason and the raw words")
    for (const line of lines) assert.ok(line.classList.contains("break-words"), line.textContent)
  })
})

test("the failed card falls back to the raw words alone when the class is unknown or absent", async () => {
  await mount(
    <Failed text="Provider said something new." failureClass="a_newer_reason" now={NOW} />,
    async () => {
      assert.deepEqual(
        [...document.querySelectorAll("p")].map((p) => p.textContent),
        ["Provider said something new."],
      )
      assert.equal(find('button[aria-label="Try again"]'), null)
    },
  )
  await mount(<Failed text="The model provider didn't respond." now={NOW} />, async () => {
    assert.deepEqual(
      [...document.querySelectorAll("p")].map((p) => p.textContent),
      ["The model provider didn't respond."],
    )
    assert.equal(find('button[aria-label="Try again"]'), null)
  })
})
