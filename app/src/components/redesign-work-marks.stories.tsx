/**
 * The marks Projects, Code and Routines share: a project's letter Coin, what a project or session is
 * doing, a session's step ring, a routine's run strip, the lines a change added and removed, a home's
 * filter chips and its lead line.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"

import {
  FilterChips,
  FlowPill,
  LeadLine,
  LetterCoin,
  LineDiff,
  RunStrip,
  StepRing,
  type Run,
} from "./work-marks"

const meta = {
  title: "Redesign/Atoms/Work marks",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const LetterCoins: Story = {
  name: "Letter Coin",
  render: () => (
    <div className="flex items-center gap-3">
      <LetterCoin hue={150} lobes={7} phase={0.2} letter="G" />
      <LetterCoin hue={255} lobes={5} phase={0.6} letter="W" />
      <LetterCoin hue={30} lobes={9} phase={0.4} letter="H" />
      <LetterCoin hue={70} lobes={6} phase={0.1} letter="F" size={40} />
    </div>
  ),
}

export const Flow: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <FlowPill flow="needs">3 need you</FlowPill>
      <FlowPill flow="working">2 working</FlowPill>
      <FlowPill flow="todo">6 to-dos</FlowPill>
      <FlowPill flow="rest">1 resting</FlowPill>
    </div>
  ),
}

export const Steps: Story = {
  name: "Step ring",
  render: () => (
    <div className="flex items-center gap-4">
      <StepRing done={0} total={4} />
      <StepRing done={2} total={4} />
      <StepRing done={3} total={6} />
      <StepRing done={5} total={5} />
      <StepRing done={99} total={99} />
      <StepRing done={99} total={99} size={44} />
    </div>
  ),
}

const RUNS: Run[] = [null, null, "ok", "ok", "ok", "fail", "ok", "ok", "ok", "fail", "fail", "fail"]

/** Oldest first. Grey where there was no run yet. With `onPick`, each bar opens its run. */
export const Runs: Story = {
  name: "Run strip",
  render: () => (
    <div className="flex flex-col gap-3">
      <RunStrip runs={RUNS} label="Last 12 runs: 6 succeeded, 4 failed, 2 not run yet" />
      <RunStrip runs={RUNS} label="Last 12 runs" height={24} onPick={() => {}} />
    </div>
  ),
}

export const Diff: Story = {
  name: "Line diff",
  render: () => (
    <div className="flex gap-4">
      <LineDiff add={12} rem={4} />
      <LineDiff add={148} rem={0} />
    </div>
  ),
}

function Chips() {
  const [v, setV] = useState("all")
  return (
    <FilterChips
      label="Which project"
      value={v}
      onChange={setV}
      items={[
        { key: "all", name: "All", count: 5 },
        { key: "needs", name: "Needs you", count: 3, dot: "bg-info" },
        { key: "archived", name: "Archived", count: 2 },
      ]}
    />
  )
}

export const Filter: Story = { name: "Filter chips", render: () => <Chips /> }

export const Lead: Story = {
  name: "Lead line",
  render: () => (
    <LeadLine
      parts={[
        { t: "2 projects need you", tone: "info" },
        { t: ", " },
        { t: "3 sessions working", tone: "green" },
        { t: " and 7 to-dos" },
      ]}
    />
  ),
}
