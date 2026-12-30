/**
 * Usage: one story per moment, the live screen started at that moment, filling the canvas and laid
 * out for the width the Viewport toolbar sets. Each story is named and tagged as its moment in
 * `docs/specs/usage.md`, which holds what the moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { SCREEN_PARAMETERS, Screen } from "./screen-story"
import { UsageScreen } from "./usage-screen"

const meta = {
  title: "Redesign/Screens/Usage",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Home: Story = {
  name: "Every account",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <UsageScreen start="home" />
    </Screen>
  ),
}

export const Ahead: Story = {
  name: "Two days ahead",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <UsageScreen start="ahead" />
    </Screen>
  ),
}

export const Menu: Story = {
  name: "From the sidebar",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <UsageScreen start="menu" />
    </Screen>
  ),
}

export const Today: Story = {
  name: "With today’s plugin",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <UsageScreen start="today" />
    </Screen>
  ),
}

export const Few: Story = {
  name: "Fewer providers",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <UsageScreen start="few" />
    </Screen>
  ),
}

export const Spent: Story = {
  name: "Two run out",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <UsageScreen start="spent" />
    </Screen>
  ),
}

export const Unread: Story = {
  name: "When one can’t be read",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <UsageScreen start="unread" />
    </Screen>
  ),
}

export const Loading: Story = {
  name: "First read",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <UsageScreen start="loading" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "Nothing to show yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <UsageScreen start="empty" />
    </Screen>
  ),
}

export const Later: Story = {
  name: "More providers, later",
  tags: ["future"],
  render: () => (
    <Screen>
      <UsageScreen start="later" />
    </Screen>
  ),
}

export const Logins: Story = {
  name: "Two accounts, one provider",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <UsageScreen start="logins" />
    </Screen>
  ),
}

export const Many: Story = {
  name: "More than ten",
  tags: ["future"],
  render: () => (
    <Screen>
      <UsageScreen start="many" />
    </Screen>
  ),
}
