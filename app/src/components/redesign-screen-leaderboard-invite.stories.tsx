/**
 * Leaderboard invitation: the card on day three and the climb it opens, a moment a story, filling
 * the canvas. Each is named and tagged as its moment in `docs/specs/leaderboard-invite.md`. Start with
 * Day three and press through: the buttons carry on from any moment, and the world can be dragged.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { LeaderboardInviteScreen } from "./leaderboard-invite-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Leaderboard invitation",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Invite: Story = {
  name: "Day three",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <LeaderboardInviteScreen start="invite" />
    </Screen>
  ),
}

export const Arrive: Story = {
  name: "Three steps up",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <LeaderboardInviteScreen start="arrive" />
    </Screen>
  ),
}

export const Board: Story = {
  name: "Climb the board",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <LeaderboardInviteScreen start="board" />
    </Screen>
  ),
}

export const SignIn: Story = {
  name: "An open place",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <LeaderboardInviteScreen start="signin" />
    </Screen>
  ),
}

export const Share: Story = {
  name: "What goes public",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <LeaderboardInviteScreen start="share" />
    </Screen>
  ),
}

export const Joined: Story = {
  name: "On the board",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <LeaderboardInviteScreen start="joined" />
    </Screen>
  ),
}

export const Refused: Story = {
  name: "Not invited yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <LeaderboardInviteScreen start="refused" />
    </Screen>
  ),
}
