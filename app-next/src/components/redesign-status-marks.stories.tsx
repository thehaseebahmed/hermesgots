import type { Meta, StoryObj } from "@storybook/react-vite"

import { PRESENCE_WORDS, type Presence as PresenceKind } from "./bots"
import { CountBadge, StatusDot } from "./status-marks"

const meta = {
  title: "Redesign/Atoms/Status marks",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Presence: Story = {
  render: () => (
    <ul className="flex flex-col gap-2">
      {(Object.keys(PRESENCE_WORDS) as PresenceKind[]).map((p) => (
        <li key={p} className="flex items-center gap-2 text-sm">
          <StatusDot presence={p} size={10} /> {PRESENCE_WORDS[p]}
        </li>
      ))}
    </ul>
  ),
}

/** How many other bots wait on you. Nothing shows at 0. */
export const Count: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <CountBadge count={0} />
      <CountBadge count={1} />
      <CountBadge count={4} />
      <CountBadge count={12} />
    </div>
  ),
}
