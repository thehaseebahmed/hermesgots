import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState, type ComponentProps } from "react"

import { BOTS, THREE } from "./bots"
import { Roster } from "./roster"

const meta = {
  title: "Redesign/Molecules/Roster",
  component: Roster,
  parameters: { layout: "padded" },
  args: { bots: THREE, current: THREE[0], recent: ["scout", "courier"] },
} satisfies Meta<typeof Roster>

export default meta
type Story = StoryObj<typeof meta>
type StoryArgs = ComponentProps<typeof Roster>

/** Seven bots or fewer: one flat list, the bot you used last first. */
export const ThreeBots: Story = {}
/** Beside the sidebar: no notch, because the card that opens it sits beside the panel. */
export const BesideTheSidebar: Story = { args: { noArrow: true } }
/** A finger sliding onto Scout lights its row and says who you'll get. */
export const Sliding: Story = { args: { sliding: "scout" } }
/** More than seven: search on top, then Recent, Needs you, and each host A to Z. */
export const TwentyBots: Story = {
  args: { bots: BOTS, recent: ["scout", "courier", "atlas"] },
  render: (args) => <TwentyBotsDemo {...args} />,
}
export const Search: Story = { args: { bots: BOTS, query: "co" } }
export const NoMatch: Story = { args: { bots: BOTS, query: "Gardener" } }
/** Only one bot: Roster says so and offers to make another. */
export const OneBot: Story = { args: { bots: [BOTS[0]], recent: [] } }
/** A super agent on top, apart from the bots it speaks for. Future only. */
export const WithSuperAgent: Story = { args: { bots: BOTS, superAgent: true } }

function TwentyBotsDemo(args: StoryArgs) {
  const [query, setQuery] = useState("")
  return <Roster {...args} query={query} onQueryChange={setQuery} />
}
