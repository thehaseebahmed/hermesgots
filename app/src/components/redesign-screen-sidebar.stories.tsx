/**
 * The sidebar as the bot's day: one story per moment, laid out for the width the Viewport toolbar
 * sets. Each story is named and tagged as its moment in `docs/specs/sidebar.md`, which holds what the
 * moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { SCREEN_PARAMETERS, Screen } from "./screen-story"
import { SideDayScreen } from "./side-day-screen"

const meta = {
  title: "Redesign/Screens/Sidebar",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Day: Story = {
  name: "A day with Hermes",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <SideDayScreen start="day" />
    </Screen>
  ),
}

export const Approve: Story = {
  name: "A command to allow",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SideDayScreen start="approve" />
    </Screen>
  ),
}

export const Quiet: Story = {
  name: "Nothing waiting",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SideDayScreen start="quiet" />
    </Screen>
  ),
}

export const Earlier: Story = {
  name: "What finished earlier",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SideDayScreen start="earlier" />
    </Screen>
  ),
}

export const Find: Story = {
  name: "Find or start",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SideDayScreen start="find" />
    </Screen>
  ),
}

export const Places: Story = {
  name: "Every place",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SideDayScreen start="places" />
    </Screen>
  ),
}

export const Edit: Story = {
  name: "Edit the places",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SideDayScreen start="edit" />
    </Screen>
  ),
}

export const Roster: Story = {
  name: "Switch bots",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SideDayScreen start="roster" />
    </Screen>
  ),
}

export const Peek: Story = {
  name: "Answer from the rail",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <SideDayScreen start="peek" />
    </Screen>
  ),
}

export const Lineup: Story = {
  name: "Every bot’s day",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <SideDayScreen start="lineup" />
    </Screen>
  ),
}

export const Offline: Story = {
  name: "The bot is offline",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SideDayScreen start="offline" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "A new bot",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SideDayScreen start="empty" />
    </Screen>
  ),
}
