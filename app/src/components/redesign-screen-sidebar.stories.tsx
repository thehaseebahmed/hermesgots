/**
 * The quiet sidebar: one story per moment, laid out for the width the Viewport toolbar sets. Each
 * story is named and tagged as its moment in `docs/specs/sidebar.md`; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { QuietSideScreen } from "./quiet-side-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Sidebar",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Day: Story = {
  name: "A day with Hermes",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <QuietSideScreen start="day" />
    </Screen>
  ),
}

export const Busy: Story = {
  name: "A busy day",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <QuietSideScreen start="busy" />
    </Screen>
  ),
}

export const Calm: Story = {
  name: "Nothing going on",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <QuietSideScreen start="calm" />
    </Screen>
  ),
}

export const Threads: Story = {
  name: "The list from the rail",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <QuietSideScreen start="threads" />
    </Screen>
  ),
}

export const Find: Story = {
  name: "Find or start",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <QuietSideScreen start="find" />
    </Screen>
  ),
}

export const Places: Story = {
  name: "Every place",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <QuietSideScreen start="places" />
    </Screen>
  ),
}

export const Edit: Story = {
  name: "Edit the places",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <QuietSideScreen start="edit" />
    </Screen>
  ),
}

export const Roster: Story = {
  name: "Switch bots",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <QuietSideScreen start="roster" />
    </Screen>
  ),
}

export const Lineup: Story = {
  name: "Every bot’s threads",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <QuietSideScreen start="lineup" />
    </Screen>
  ),
}

export const Offline: Story = {
  name: "The bot is offline",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <QuietSideScreen start="offline" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "A new bot",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <QuietSideScreen start="empty" />
    </Screen>
  ),
}
