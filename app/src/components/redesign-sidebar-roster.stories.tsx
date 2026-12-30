import type { Meta, StoryObj } from "@storybook/react-vite"

import { BOTS, THREE } from "./bots"
import { SidebarRosterBoard } from "./sidebar-roster"

const meta = {
  title: "Redesign/Molecules/Sidebar roster",
  component: SidebarRosterBoard,
  parameters: { layout: "fullscreen" },
  args: { frame: "sidebar", bots: THREE },
} satisfies Meta<typeof SidebarRosterBoard>

export default meta
type Story = StoryObj<typeof meta>

/** The card, shut: no status of its own, a badge for the bots that need you. */
export const Shut: Story = { args: { open: false } }

/** The card grows down into a panel over the places, the card at its top. */
export const ThreeBots: Story = {}
export const TwentyBots: Story = { args: { bots: BOTS } }
export const OneBot: Story = { args: { bots: [BOTS[0]] } }

/** The collapsed rail: the panel opens beside the coin, the coin staying in the rail. */
export const RailTwentyBots: Story = {
  args: { frame: "rail", bots: BOTS },
}
/** The phone's menu: Roster opens in the drawer, not on the main coin. */
export const PhoneTwentyBots: Story = {
  args: { frame: "phone", bots: BOTS },
}
export const PhoneThreeBots: Story = { args: { frame: "phone" } }
