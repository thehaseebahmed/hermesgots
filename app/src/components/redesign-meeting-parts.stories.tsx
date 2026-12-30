/**
 * The pieces of the Meetings board: a meeting on its way, a to-do from a meeting, a meeting's
 * card, the strip of how it went and one of its lists of moments.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import {
  HowItWent,
  MeetingCard,
  MomentSection,
  Tally,
  TodoRow,
  WorkCard,
} from "./meeting-parts"
import { MEETINGS_SEED, lenWords } from "./meetings-data"

const meta = {
  title: "Redesign/Molecules/Meeting parts",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const m1 = MEETINGS_SEED[0]

export const OnItsWay: Story = {
  name: "Being written up",
  render: () => (
    <div className="grid w-[880px] grid-cols-2 gap-3">
      <WorkCard
        title="Podcast interview prep"
        sub={`Today at 08:31 · ${lenWords(2640)}`}
        state="Transcribing · 3 of 9"
        spin
        steps={[
          { t: "Upload", fill: 1, done: true },
          { t: "Transcribe", fill: 3 / 9, now: true },
          { t: "Write", fill: 0 },
        ]}
      />
      <WorkCard
        title="Client call with Northwind"
        sub={`Yesterday at 17:05 · ${lenWords(2040)} · Gots app`}
        state="Stopped while transcribing"
        failed
        act="Try again"
        steps={[
          { t: "Upload", fill: 1, done: true },
          { t: "Transcribe", fill: 5 / 7, now: true },
          { t: "Write", fill: 0 },
        ]}
      />
      <WorkCard
        title="Unfinished recording"
        sub={`Today at 08:12 · ${lenWords(732)} · Gots app`}
        state="On this device, not sent yet"
        local
        act="Send"
        steps={[]}
      />
    </div>
  ),
}

export const ToDo: Story = {
  name: "To-do row",
  render: () => (
    <div className="flex w-[640px] flex-col divide-y divide-border rounded-3xl bg-card px-2 ring-1 ring-border">
      {m1.mom
        .filter((m) => m.k === "todo")
        .map((m) => (
          <TodoRow key={m.at} todo={m} from={m1.t} canStart />
        ))}
    </div>
  ),
}

export const Card: Story = {
  name: "Meeting card",
  render: () => (
    <div className="grid w-[880px] grid-cols-2 gap-3">
      {MEETINGS_SEED.slice(0, 2).map((x) => (
        <MeetingCard
          key={x.id}
          meta={`${x.day} · ${lenWords(x.len)}`}
          title={x.t}
          summary={x.summary}
          topics={x.topics}
          moments={x.mom}
        />
      ))}
    </div>
  ),
}

export const Tallies: Story = {
  name: "Tally",
  render: () => <Tally moments={m1.mom} />,
}

export const Went: Story = {
  name: "How it went",
  render: () => (
    <div className="flex flex-col gap-8">
      <div className="w-[760px]">
        <HowItWent len={m1.len} topics={m1.topics} moments={m1.mom} wide />
      </div>
      <div className="w-[358px]">
        <HowItWent len={m1.len} topics={m1.topics} moments={m1.mom} wide={false} />
      </div>
    </div>
  ),
}

export const Moments: Story = {
  name: "Decided, To do, Left open",
  render: () => (
    <div className="flex w-[640px] flex-col gap-6">
      {(["decision", "todo", "open"] as const).map((k) => (
        <MomentSection
          key={k}
          kind={k}
          items={m1.mom.filter((m) => m.k === k).map((m) => ({ m }))}
        />
      ))}
    </div>
  ),
}
