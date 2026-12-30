/**
 * Header and Roster: one story per moment, the live screen started at that moment, filling the
 * canvas and laid out for the width the Viewport toolbar sets. Each story is named and tagged as
 * its moment in `docs/specs/header.md`, which holds what the moment shows; the tests hold the two
 * together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { HeaderRosterScreen } from "./header-roster-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Header and Roster",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Rest: Story = {
  name: "At rest",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HeaderRosterScreen start="rest" bots={3} />
    </Screen>
  ),
}

export const Holding: Story = {
  name: "Holding",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HeaderRosterScreen start="holding" bots={3} />
    </Screen>
  ),
}

export const Open: Story = {
  name: "Roster opens",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HeaderRosterScreen start="open" bots={3} />
    </Screen>
  ),
}

export const Slide: Story = {
  name: "Sliding",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HeaderRosterScreen start="slide" bots={3} />
    </Screen>
  ),
}

export const Grouped: Story = {
  name: "Grouped",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HeaderRosterScreen start="grouped" bots={20} />
    </Screen>
  ),
}

export const Search: Story = {
  name: "Search",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HeaderRosterScreen start="search" bots={20} />
    </Screen>
  ),
}

export const Nomatch: Story = {
  name: "No match",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HeaderRosterScreen start="nomatch" bots={20} />
    </Screen>
  ),
}

export const Super: Story = {
  name: "With the super agent",
  tags: ["future"],
  render: () => (
    <Screen>
      <HeaderRosterScreen start="super" bots={20} />
    </Screen>
  ),
}
