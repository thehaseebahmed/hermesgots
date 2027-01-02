/**
 * Settings › Community: the live leaderboard page over sample people, a moment a story. Each is named and
 * tagged as its moment in `docs/specs/community-board.md`.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { CommunityBoardPreview } from "./community-board-preview"
import { Screen, SCREEN_PARAMETERS } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Community leaderboard",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Solo: Story = {
  name: "Just you",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CommunityBoardPreview start="solo" />
    </Screen>
  ),
}

export const Community: Story = {
  name: "Around you",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CommunityBoardPreview start="community" />
    </Screen>
  ),
}

export const Visitor: Story = {
  name: "Not joined yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CommunityBoardPreview start="visitor" />
    </Screen>
  ),
}

export const Pending: Story = {
  name: "Awaiting first report",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CommunityBoardPreview start="pending" />
    </Screen>
  ),
}

export const Crowd: Story = {
  name: "Fifty people",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CommunityBoardPreview start="crowd" />
    </Screen>
  ),
}

export const Failed: Story = {
  name: "Can’t read the board",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CommunityBoardPreview start="failed" />
    </Screen>
  ),
}
