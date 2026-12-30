/**
 * The pieces of the Code board: the cards for a session that needs you (a command, a plan, a
 * question), a working session, a row ready or resting, the thread's tool lines and plan,
 * the card that waits in the box's place, the box's pills and the work panel.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import { MapIcon, ShieldAlertIcon } from "lucide-react"

import { SESSIONS } from "./code-data"
import {
  NeedCard,
  PlanCard,
  PrPill,
  SessionRow,
  SlotCard,
  ToolLine,
  WorkingCard,
  WorkingRow,
} from "./code-parts"
import { WorkPanel } from "./code-screen"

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

export const Working: Story = {
  name: "Working rows",
  render: () => (
    <div className="flex w-[560px] flex-col">
      <WorkingCard session={by("storybook")} />
      <WorkingCard session={by("tags")} face />
      <WorkingRow
        title="Rename the settings keys"
        where="Gots app · chore/settings-keys"
        step="Measure the settle at 390"
        when="11:05"
      />
    </div>
  ),
}

export const Rows: Story = {
  name: "Ready and resting rows",
  render: () => (
    <div className="flex w-[560px] flex-col">
      <SessionRow
        ready
        title="Roster on tablet"
        sub="#212 · all 7 checks passed · Gots app"
        acts={[{ t: "GitHub" }]}
      />
      <SessionRow title="Meetings export" sub="Idle since yesterday · Gots app" />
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
