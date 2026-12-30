/**
 * The routine line above its answer, every state on the hand-off's states sheet: today, earlier
 * this week, older, a long answer, two runs in a row, pressed, keyboard focus, a long name that
 * cuts, a run with no run id and a line with nothing to open. Light and dark come from Mode.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import type { ReactNode } from "react"

import { RoutineLine, RoutineMessage } from "./chat-parts"

const meta = {
  title: "Redesign/Molecules/Routine line",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

function State({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      <div className="w-[390px] max-w-full rounded-2xl bg-background px-4 py-3 text-foreground">
        {children}
      </div>
    </section>
  )
}

const WORDS =
  "3 pull requests wait on your review. Main is green. Build 1.9.2 went to testers at 6:40. Nothing failed overnight."

const LONG_ANSWER =
  "Three pull requests wait on your review:\n\n" +
  "- **Fix the drawer** by Sam — checks passed\n" +
  "- **Routine line** by Ali — checks running\n" +
  "- **Android build** by Jo — one test failed\n\n" +
  "Main is green and nothing else failed overnight."

function EveryState() {
  return (
    <div className="flex flex-wrap items-start gap-6">
      <State label="Today">
        <RoutineMessage
          text={WORDS}
          routine={{ name: "Morning brief", when: "7:00", runId: "run-brief-7", onOpen: noop }}
        />
      </State>
      <State label="Earlier this week">
        <RoutineMessage
          text="Nothing changed since Friday. Two pull requests still wait on your review."
          routine={{ name: "Morning brief", when: "Mon 7:00", runId: "run-brief-mon", onOpen: noop }}
        />
      </State>
      <State label="Older">
        <RoutineMessage
          text="Returns from Lisbon start at €86 on Tuesday and €94 on Wednesday."
          routine={{ name: "Lisbon fares", when: "3 Dec, 7:00", runId: "run-fares-3", onOpen: noop }}
        />
      </State>
      <State label="Long answer">
        <RoutineMessage
          text={LONG_ANSWER}
          routine={{ name: "Morning brief", when: "7:00", runId: "run-brief-7", onOpen: noop }}
        />
      </State>
      <State label="Two runs in a row">
        <div className="flex flex-col gap-3">
          <RoutineMessage
            text={WORDS}
            routine={{ name: "Morning brief", when: "7:00", runId: "run-brief-7", onOpen: noop }}
          />
          <RoutineMessage
            text="Returns from Lisbon start at €86 on Tuesday and €94 on Wednesday."
            routine={{ name: "Lisbon fares", when: "7:05", runId: "run-fares-7", onOpen: noop }}
          />
        </div>
      </State>
      <State label="Pressed">
        <RoutineMessage
          text="Returns from Lisbon start at €86 on Tuesday and €94 on Wednesday."
          routine={{
            name: "Lisbon fares",
            when: "7:05",
            runId: "run-fares-7",
            onOpen: noop,
            pressed: true,
          }}
        />
      </State>
      <State label="Keyboard focus">
        <RoutineMessage
          text="Returns from Lisbon start at €86 on Tuesday and €94 on Wednesday."
          routine={{
            name: "Lisbon fares",
            when: "7:05",
            runId: "run-fares-7",
            onOpen: noop,
            focused: true,
          }}
        />
      </State>
      <State label="Long routine name">
        <RoutineMessage
          text="Five open pull requests are older than a week."
          routine={{
            name: "Weekly look at every open pull request older than a week",
            when: "Fri 9:00",
            runId: "run-weekly-9",
            onOpen: noop,
          }}
        />
      </State>
      <State label="No run named — opens the routine's page">
        <RoutineLine name="Morning brief" when="7:00" jobId="job-brief" onOpen={noop} />
      </State>
      <State label="Nothing to open — plain line, no arrow">
        <RoutineLine name="Morning brief" when="3 Dec, 7:00" />
      </State>
    </div>
  )
}

export const EveryStateOfRoutineLine: Story = {
  name: "Every state",
  render: () => <EveryState />,
}
