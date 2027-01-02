/**
 * The pieces of the Code board: the cards for a session that needs you (a command, a plan, a
 * question), a working session, a row ready or resting, the thread's tool lines and plan,
 * the card that waits in the box's place, the box's pills and the work panel.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import { MapIcon, ShieldAlertIcon, XCircleIcon } from "lucide-react"
import { useState } from "react"

import { botById } from "./bots"
import { SESSIONS } from "./code-data"
import {
  NeedCard,
  NeedView,
  PlanCard,
  PrPill,
  SessionRow,
  SlotCard,
  ToolLine,
  WorkingCard,
  WorkingRow,
} from "./code-parts"
import { WorkPanel } from "./code-screen"
import { ThreadRow } from "./thread-row"

const meta = {
  title: "Redesign/Molecules/Code parts",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const by = (id: string) => SESSIONS.find((s) => s.id === id) ?? SESSIONS[0]

export const Needs: Story = {
  name: "Needs you cards",
  render: () => (
    <div className="grid w-[960px] grid-cols-3 gap-3">
      <NeedCard
        session={by("sync")}
        acts={[{ t: "Allow once", dark: true }, { t: "Always" }, { t: "Deny" }]}
      />
      <NeedCard session={by("drawer")} acts={[{ t: "Read the plan", dark: true }]} />
      <NeedCard session={by("faces")} acts={[{ t: "Before" }, { t: "After" }, { t: "Open" }]} />
    </div>
  ),
}

export const FailedChecks: Story = {
  name: "Failed checks and approvals",
  render: () => (
    <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-5 md:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-3">
        <NeedView
          tone="danger"
          why="Checks failed on #42"
          icon={XCircleIcon}
          title="Roster on tablet"
          where="Gots app - feat/roster-tablet"
          acts={[{ t: "GitHub" }]}
        />
        <NeedCard session={by("sync")} acts={[{ t: "Allow once", dark: true }, { t: "Deny" }]} />
      </div>
      <div className="flex min-w-0 flex-col">
        <ThreadRow
          thread={{
            id: "failed",
            kind: "session",
            title: "Roster on tablet",
            line: "Gots app - feat/roster-tablet",
            need: { project: "Gots app", words: "Checks failed on #42", failed: true },
            state: "waiting",
            when: "14:24",
            day: 0,
            bot: botById("hermes"),
          }}
        />
        <ThreadRow
          thread={{
            id: "approval",
            kind: "session",
            title: "Sync the week",
            line: "Gots app - feat/sync-week",
            need: {
              project: "Gots app",
              words: "Approve npm install --save-dev @playwright/test",
              failed: false,
            },
            state: "waiting",
            when: "14:18",
            day: 0,
            bot: botById("hermes"),
          }}
        />
        <WorkingRow
          title="Trade the coin for the ring"
          project="Gots app"
          step="Draw the ring"
          when="14:10"
          bot={botById("hermes")}
        />
      </div>
    </div>
  ),
}

export const Working: Story = {
  name: "Working rows",
  render: () => (
    <div className="flex w-[560px] flex-col">
      <WorkingCard session={by("storybook")} />
      <WorkingCard session={by("tags")} face />
      <WorkingRow
        title="Rename the settings keys"
        project="Gots app"
        step="Measure the settle at 390"
        when="11:05"
      />
    </div>
  ),
}

/** Tap the first row to move its list on: with no list it wears the coin, then the ring takes over. */
function LineupRows() {
  const [done, setDone] = useState(-1)
  return (
    <div className="flex max-w-[560px] flex-col gap-0.5">
      <WorkingRow
        title="Trade the coin for the ring"
        project="Gots app"
        step={done < 0 ? "Working" : "Draw the ring"}
        steps={done < 0 ? undefined : { done, total: 4 }}
        when="14:24"
        bot={botById("hermes")}
        onOpen={() => setDone(done >= 4 ? -1 : done + 1)}
      />
      <WorkingRow
        title="Move the backups to the new disk"
        project="Homelab"
        step="Copy the snapshots"
        steps={{ done: 3, total: 5 }}
        helpers={2}
        when="14:18"
        unread
        bot={botById("homelab")}
      />
      <WorkingRow
        title="Rename the settings keys"
        project="Parcel tracker"
        step="Working"
        when="11:05"
        bot={botById("courier")}
      />
    </div>
  )
}

export const LineupWorking: Story = {
  name: "Working rows in Lineup",
  render: () => <LineupRows />,
}

export const Rows: Story = {
  name: "Ready and resting rows",
  render: () => (
    <div className="flex w-[560px] flex-col">
      <SessionRow
        ready
        title="Roster on tablet"
        sub="Gots app - feat/roster-tablet"
        acts={[{ t: "GitHub" }]}
      />
      <SessionRow title="Meetings export" sub="Gots app - feat/meetings-export" />
    </div>
  ),
}

export const Thread: Story = {
  name: "Thread items",
  render: () => (
    <div className="flex w-[560px] flex-col gap-3">
      {by("storybook").tools.map((t) => (
        <ToolLine key={t.what} tool={t} />
      ))}
      <ToolLine tool={{ verb: "Write the Atoms stories", what: "" }} spin />
      <PlanCard steps={by("drawer").plan ?? []} />
    </div>
  ),
}

export const Slots: Story = {
  name: "Waits in the box’s place",
  render: () => (
    <div className="flex w-[640px] flex-col gap-4">
      <SlotCard
        title="Allow this command?"
        icon={ShieldAlertIcon}
        box={by("sync").cmd}
        note="Hermes runs it in this session’s own copy of the project, on fix/sync-test"
        acts={[{ t: "Once", dark: true }, { t: "This session" }, { t: "Always" }, { t: "Deny" }]}
      />
      <SlotCard
        title="The plan is ready"
        icon={MapIcon}
        note="On Auto, Hermes makes changes and runs commands without asking. With Accept edits, it asks before running commands."
        acts={[{ t: "Start on Auto", dark: true }, { t: "Start with Accept edits" }, { t: "Keep planning" }]}
      />
    </div>
  ),
}

export const Pills: Story = {
  name: "Box pills",
  render: () => (
    <div className="flex flex-wrap gap-2">
      <PrPill n={214} passed={false} />
      <PrPill n={212} passed />
    </div>
  ),
}

export const Panel: Story = {
  name: "Work panel",
  render: () => (
    <div className="flex items-start gap-4">
      {["storybook", "sync", "roster"].map((id) => (
        <div key={id} className="w-[340px]">
          <WorkPanel session={by(id)} />
        </div>
      ))}
    </div>
  ),
}
