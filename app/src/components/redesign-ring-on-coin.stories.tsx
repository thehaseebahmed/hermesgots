/**
 * A code session's header pill, every state in the hand-off's table: the ring round the bot coin,
 * the dot for a pull request's checks, and the line. Each story draws the phone pill and the wider
 * pill together; Storybook's Mode toolbar gives light and dark.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { BOTS } from "./bots"
import { HubScope } from "./hub-scope"
import { ThreadBar, type ThreadProgress } from "./thread-bar"

const meta = {
  title: "Redesign/Molecules/Ring on coin",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const bot = BOTS[0]
const noop = () => {}

const progress = (over: Partial<ThreadProgress>): ThreadProgress => ({
  frac: 5 / 7,
  spin: false,
  line: "5 of 7 · Update the changelog",
  lineTone: "muted",
  dot: null,
  label: "Smoother drawer. 5 of 7 steps done. Now: Update the changelog. Open the work.",
  open: noop,
  ...over,
})

/** Both widths of one state: each shows that state's own line, the phone pill above the tablet pill. */
function EveryWidth({ value }: { value: ThreadProgress | null }) {
  const bar = (phone: boolean) => (
    <div className={phone ? "w-[390px]" : "w-[600px]"}>
      <ThreadBar
        bot={bot}
        title="Smoother drawer"
        line={value ? value.line : "Gots · feat/smoother-drawer"}
        lineTone={value ? value.lineTone : "mono"}
        progress={value}
        backTo="Code"
        onBack={noop}
        onMenu={noop}
        phone={phone}
      />
    </div>
  )
  return (
    <HubScope bot={bot} className="flex flex-col gap-4 rounded-3xl bg-background p-4">
      {bar(true)}
      {bar(false)}
    </HubScope>
  )
}

export const Working: Story = {
  name: "Working, with to-dos",
  render: () => <EveryWidth value={progress({})} />,
}

export const Starting: Story = {
  name: "Busy, no to-dos yet",
  render: () => (
    <EveryWidth
      value={progress({
        frac: null,
        spin: true,
        line: "Working",
        label: "Smoother drawer. Working. Open the work.",
      })}
    />
  ),
}

export const Waiting: Story = {
  name: "Waiting for you",
  render: () => (
    <EveryWidth
      value={progress({
        frac: 3 / 7,
        line: "Waiting for you",
        lineTone: "info",
        label: "Smoother drawer. Waiting for you. Open the work.",
      })}
    />
  ),
}

export const AllDone: Story = {
  name: "All to-dos done",
  render: () => (
    <EveryWidth
      value={progress({
        frac: 1,
        line: "All 7 done",
        label: "Smoother drawer. All 7 steps done. Open the work.",
      })}
    />
  ),
}

export const ChecksRunning: Story = {
  name: "Pull request, checks running",
  render: () => (
    <EveryWidth
      value={progress({
        frac: 1,
        line: "#212 checks running",
        label: "Smoother drawer. Pull request 212, checks running. Open the work.",
      })}
    />
  ),
}

export const ChecksPassed: Story = {
  name: "Pull request, checks passed",
  render: () => (
    <EveryWidth
      value={progress({
        frac: 1,
        line: "#212 checks passed",
        lineTone: "green",
        dot: "green",
        label: "Smoother drawer. Pull request 212, checks passed. Open the work.",
      })}
    />
  ),
}

export const ChecksPassedMore: Story = {
  name: "More than one open pull request",
  render: () => (
    <EveryWidth
      value={progress({
        frac: 1,
        line: "#212 checks passed +1",
        lineTone: "green",
        dot: "green",
        label: "Smoother drawer. Pull request 212, checks passed. Open the work.",
      })}
    />
  ),
}

export const ChecksFailed: Story = {
  name: "Pull request, checks failed",
  render: () => (
    <EveryWidth
      value={progress({
        frac: 1,
        line: "#212 checks failed",
        lineTone: "danger",
        dot: "red",
        label: "Smoother drawer. Pull request 212, checks failed. Open the work.",
      })}
    />
  ),
}

export const Draft: Story = {
  name: "Draft",
  render: () => (
    <EveryWidth
      value={progress({
        frac: 1,
        line: "#212 draft",
        label: "Smoother drawer. Pull request 212, draft. Open the work.",
      })}
    />
  ),
}

export const Merged: Story = {
  name: "Merged",
  render: () => (
    <EveryWidth
      value={progress({
        frac: 1,
        line: "#212 merged",
        label: "Smoother drawer. Pull request 212, merged. Open the work.",
      })}
    />
  ),
}

export const Plain: Story = {
  name: "Resolved, or nothing to show",
  render: () => (
    <EveryWidth value={null} />
  ),
}
