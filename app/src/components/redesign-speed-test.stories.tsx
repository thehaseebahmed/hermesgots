/**
 * Settings › Developer › Speed test: a new test's form, a test running, measuring concurrent
 * requests, finished, stopped short, one contestant's sessions, a host that can't run one and a
 * Gots CLI host's refusal, which keeps the Bot row so a host that can is one tap away.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"

import type { ModelMenu } from "@/chat-next/api"
import {
  EMPTY_DRAFT,
  pickModel,
  type SessionState,
  type SpeedConcurrency,
  type SpeedContestant,
  type SpeedDraft,
  type SpeedScores,
  type SpeedTest,
} from "@/lib/speed-test"
import { BOTS } from "./bots"
import { HubScope } from "./hub-scope"
import { SessionsSheet, SpeedForm, SpeedTestView } from "./speed-test"

const meta = {
  title: "Redesign/Molecules/Speed test",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const noop = () => undefined

const MENU: ModelMenu = {
  model: "anthropic/claude-sonnet-4.5",
  provider: "openrouter",
  providers: [
    { slug: "openrouter", name: "OpenRouter", models: ["anthropic/claude-sonnet-4.5"] },
    { slug: "anthropic", name: "Anthropic", models: ["claude-sonnet-4-5-20250929"] },
    { slug: "copilot", name: "GitHub Copilot", models: ["claude-sonnet-4.5"] },
  ],
}

const spread = (median: number, min: number, max: number, n = 5) => ({ median, min, max, n })
const NOW = Date.UTC(2026, 11, 24, 15, 0) / 1000

interface Figures {
  job: number
  first: number
  rate: number
  cache: number | null
  cost: number | null
}

/** A contestant whose sessions stand as `states` says, its figures worked round the ones given. */
function contestant(
  provider: string,
  model: string,
  { job, first, rate, cache, cost }: Figures,
  states: SessionState[],
  concurrency?: SpeedConcurrency,
  more: Partial<SpeedContestant["summary"]> = {},
): SpeedContestant {
  const ended = states.filter((one) => one === "passed" || one === "failed").length
  const passed = states.filter((one) => one === "passed").length
  return {
    provider,
    model,
    concurrency,
    summary: {
      done: ended,
      passed,
      counted: ended,
      fell_back: 0,
      job_s: spread(job, job * 0.8, job * 1.4, passed),
      first_token_s: spread(first, first * 0.7, first * 1.9, ended),
      tokens_per_s: spread(rate, rate * 0.85, rate * 1.1, ended),
      cache: cache === null ? null : spread(cache, cache * 0.6, Math.min(1, cache * 1.2), ended),
      calls: spread(7, 6, 9),
      tokens: 120_000,
      cost_usd: cost,
      served_as: [],
      ...more,
    },
    sessions: states.map((state, i) => {
      const over = state === "passed" || state === "failed"
      return {
        n: i + 1,
        state,
        started_at: over ? NOW + i * 60 : null,
        ended_at: over ? NOW + i * 60 + job + i * 3 : null,
        calls: over ? 7 : 0,
        check: state === "failed" ? "parse_amount('12.',) wasn't refused" : undefined,
        figures: over
          ? {
              first_token_s: first + i * 0.05,
              tokens_per_s: rate - i,
              cache: cache && cache - 0.05,
            }
          : undefined,
      }
    }),
  }
}

/** The host's scores for a story: each row a round's, by contestant, and the final ones. */
function scores(rows: (number | null)[][], final: (number | null)[], probed: boolean): SpeedScores {
  const rounds = rows.map((row, i) => {
    const top = Math.max(...row.map((one) => one ?? 0))
    return {
      n: i + 1,
      scores: row,
      best: row.flatMap((one, at) => (one && one === top ? [at] : [])),
    }
  })
  return {
    rounds,
    final,
    won: final.map((_, i) => rounds.filter((one) => one.best.includes(i)).length),
    weights: probed
      ? { job_s: 43, first_token_s: 21, tokens_per_s: 21, concurrency: 15 }
      : { job_s: 50, first_token_s: 25, tokens_per_s: 25 },
  }
}

const P = "passed"
const OPENROUTER = { job: 48, first: 1.4, rate: 62, cache: 0.71, cost: 0.31 }
const ANTHROPIC = { job: 39, first: 0.82, rate: 74, cache: 0.78, cost: 0.27 }
const COPILOT = { job: 61, first: 2.3, rate: 48, cache: null, cost: null }

const FINISHED: SpeedTest = {
  id: "20261224-150000-a1b2c3",
  task: "ledger-v1",
  mode: "one",
  runs: 5,
  state: "finished",
  created_at: NOW,
  finished_at: NOW + 900,
  done: 15,
  total: 15,
  probe: true,
  probing: null,
  scores: scores(
    [
      [74, 100, 58],
      [81, 98, 55],
      [96, 88, 61],
      [70, 100, 0],
      [77, 97, 52],
    ],
    [83, 90, 42],
    true,
  ),
  contestants: [
    contestant(
      "openrouter",
      "anthropic/claude-sonnet-4.5",
      OPENROUTER,
      [P, P, P, P, P],
      { held: 32, ended: "top", at: 32 },
      { served_as: ["claude-sonnet-4-5-20250929"] },
    ),
    contestant("anthropic", "claude-sonnet-4-5-20250929", ANTHROPIC, [P, P, P, P, P], {
      held: 16,
      ended: "refused",
      at: 32,
      error: "429 Number of concurrent connections has exceeded your rate limit",
    }),
    contestant("copilot", "claude-sonnet-4.5", COPILOT, [P, P, P, "failed", P], {
      held: 4,
      ended: "slowed",
      at: 8,
    }),
  ],
}

const RUNNING: SpeedTest = {
  ...FINISHED,
  id: "20261224-160000-d4e5f6",
  state: "running",
  finished_at: null,
  done: 7,
  scores: scores(
    [
      [76, 100, 57],
      [97, 91, 60],
      [null, null, null],
      [null, null, null],
      [null, null, null],
    ],
    [87, 96, 59],
    false,
  ),
  contestants: [
    contestant("openrouter", "anthropic/claude-sonnet-4.5", OPENROUTER, [
      P,
      P,
      P,
      "queued",
      "queued",
    ]),
    contestant("anthropic", "claude-sonnet-4-5-20250929", ANTHROPIC, [
      P,
      P,
      "running",
      "queued",
      "queued",
    ]),
    contestant("copilot", "claude-sonnet-4.5", COPILOT, [P, P, "queued", "queued", "queued"]),
  ],
}

const PROBING: SpeedTest = {
  ...FINISHED,
  state: "running",
  finished_at: null,
  probing: 1,
  scores: scores(
    FINISHED.scores.rounds.map((one) => one.scores),
    [80, 97, 45],
    false,
  ),
  contestants: FINISHED.contestants.map((one, i) => (i ? { ...one, concurrency: null } : one)),
}

const TIED: SpeedTest = {
  ...FINISHED,
  id: "20261223-150000-a1b2c4",
  state: "stopped",
  runs: 10,
  done: 3,
  total: 20,
  scores: scores([[88, 88], ...Array.from({ length: 9 }, () => [null, null])], [88, 88], false),
  contestants: [
    contestant("openrouter", "anthropic/claude-sonnet-4.5", OPENROUTER, [
      P,
      P,
      ...Array.from({ length: 8 }, (): SessionState => "stopped"),
    ]),
    contestant("anthropic", "claude-sonnet-4-5-20250929", OPENROUTER, [
      P,
      ...Array.from({ length: 9 }, (): SessionState => "stopped"),
    ]),
  ],
}

const ALONE: SpeedTest = {
  ...FINISHED,
  done: 5,
  total: 5,
  scores: {
    rounds: FINISHED.scores.rounds.map(({ n }) => ({ n, scores: [null], best: [] })),
    final: [null],
    won: [0],
    weights: {},
  },
  contestants: [FINISHED.contestants[1]],
}

const PICKED = pickModel(MENU, EMPTY_DRAFT, {
  provider: "openrouter",
  model: "anthropic/claude-sonnet-4.5",
})

function Form({ start }: { start: SpeedDraft }) {
  const [draft, setDraft] = useState(start)
  return (
    <SpeedForm
      draft={draft}
      menu={MENU}
      bot="Hermes"
      onBot={noop}
      onDraft={setDraft}
      onModel={() => setDraft(PICKED)}
      onAdd={noop}
      onStart={noop}
    />
  )
}

function Page({
  latest,
  earlier = [],
  draft = EMPTY_DRAFT,
}: {
  latest?: SpeedTest
  earlier?: SpeedTest[]
  draft?: SpeedDraft
}) {
  return (
    <HubScope bot={BOTS[0]} className="mx-auto flex w-[390px] max-w-full flex-col gap-6">
      <SpeedTestView
        latest={latest}
        earlier={earlier}
        menu={MENU}
        form={<Form start={draft} />}
        onSessions={noop}
        onNew={noop}
        onStop={noop}
        onRemove={noop}
        onOpen={noop}
      />
    </HubScope>
  )
}

export const NewTest: Story = { render: () => <Page /> }

export const Picking: Story = { render: () => <Page draft={PICKED} /> }

export const Running: Story = { render: () => <Page latest={RUNNING} /> }

export const Concurrency: Story = { render: () => <Page latest={PROBING} /> }

export const Finished: Story = { render: () => <Page latest={FINISHED} earlier={[TIED]} /> }

export const Tied: Story = { render: () => <Page latest={TIED} /> }

export const Alone: Story = { render: () => <Page latest={ALONE} /> }

export const Sessions: Story = {
  render: () => (
    <HubScope bot={BOTS[0]}>
      <SessionsSheet test={FINISHED} at={1} menu={MENU} onClose={noop} />
    </HubScope>
  ),
}

export const NoPlugin: Story = {
  render: () => (
    <HubScope bot={BOTS[0]} className="mx-auto flex w-[390px] max-w-full flex-col gap-6">
      <SpeedTestView
        unsupported="Needs Gots plugin 0.173.0 or newer on this host."
        earlier={[]}
        menu={MENU}
        form={null}
        onSessions={noop}
        onNew={noop}
        onStop={noop}
        onOpen={noop}
      />
    </HubScope>
  ),
}

export const CliHost: Story = {
  render: () => (
    <HubScope bot={BOTS[0]} className="mx-auto flex w-[390px] max-w-full flex-col gap-6">
      <SpeedTestView
        unsupported="A Gots CLI host races no providers."
        bot={BOTS[0].name}
        onBot={noop}
        earlier={[]}
        menu={MENU}
        form={null}
        onSessions={noop}
        onNew={noop}
        onStop={noop}
        onOpen={noop}
      />
    </HubScope>
  ),
}
