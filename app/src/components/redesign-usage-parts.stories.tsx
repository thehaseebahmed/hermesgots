/**
 * The pieces of the Usage board: a tank at each level it can stand at, everything an account
 * reports, and the sidebar's button.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"

import { byNeed } from "@/lib/provider-usage"
import { HOME, NOW, UNREAD } from "./usage-data"
import { AccountLimits, UsageButton } from "./usage-parts"
import { tintStyle, UsageTank } from "./usage-tank"

const meta = {
  title: "Redesign/Molecules/Usage parts",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

function PressTanks() {
  const [splash, setSplash] = useState(0)
  const tanks = [
    { name: "Room", left: 82, evenLeft: 60, standing: "room", bots: ["atlas"] },
    { name: "Shared", left: 48, evenLeft: 55, standing: "room", bots: ["hermes", "scout"] },
    { name: "Low", left: 14, evenLeft: 33, standing: "low", bots: ["coder"] },
    { name: "Out", left: 0, standing: "out", bots: ["chef"], back: "Back\nThu 8:12 PM" },
    { name: "No level", standing: "room", bots: ["lens"] },
  ] as const
  return (
    <div className="grid max-w-[720px] grid-cols-5 gap-4">
      {tanks.map(({ name, bots, ...tank }) => (
        <button
          key={name}
          type="button"
          onClick={() => setSplash(splash + 1)}
          className="flex flex-col gap-2 text-sm font-medium"
          style={tintStyle(name)}
        >
          <UsageTank {...tank} bots={[...bots]} height={200} coin={48} splash={splash} />
          {name}
        </button>
      ))}
    </div>
  )
}

export const Tanks: Story = { name: "Tank", render: () => <PressTanks /> }

export const Limits: Story = {
  name: "Account limits",
  render: () => (
    <div className="flex max-w-[358px] flex-col gap-8">
      {[...byNeed(HOME, NOW).slice(0, 2), ...UNREAD.slice(1, 3)].map((account) => (
        <AccountLimits key={`${account.id} ${account.problem}`} account={account} now={NOW} />
      ))}
    </div>
  ),
}

export const Button: Story = {
  name: "Sidebar button",
  render: () => (
    <div className="flex gap-3">
      <UsageButton />
      <UsageButton current />
    </div>
  ),
}
