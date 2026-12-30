/**
 * Shelf: one story per moment, the live screen started at that moment, filling the canvas and laid
 * out for the width the Viewport toolbar sets. Each story is named and tagged as its moment in
 * `docs/specs/shelf.md`, which holds what the moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { SCREEN_PARAMETERS, Screen } from "./screen-story"
import { ShelfScreen } from "./shelf-screen"

const meta = {
  title: "Redesign/Screens/Shelf",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Home: Story = {
  name: "Shelf",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ShelfScreen start="home" />
    </Screen>
  ),
}

export const Saving: Story = {
  name: "Save from any app",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <ShelfScreen start="saving" />
    </Screen>
  ),
}

export const Chat: Story = {
  name: "Save and ask in chat",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <ShelfScreen start="chat" />
    </Screen>
  ),
}

export const Item: Story = {
  name: "A saved item",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <ShelfScreen start="item" />
    </Screen>
  ),
}

export const Pick: Story = {
  name: "One thing for your time",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ShelfScreen start="pick" />
    </Screen>
  ),
}

export const Shared: Story = {
  name: "Shared by a host’s bots",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <ShelfScreen start="shared" />
    </Screen>
  ),
}

export const Ask: Story = {
  name: "Ask your shelf",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <ShelfScreen start="ask" />
    </Screen>
  ),
}

export const Reading: Story = {
  name: "Still reading",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <ShelfScreen start="reading" />
    </Screen>
  ),
}

export const Loading: Story = {
  name: "Reading the shelf",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <ShelfScreen start="loading" />
    </Screen>
  ),
}

export const Failed: Story = {
  name: "Couldn’t read it",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <ShelfScreen start="failed" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "Nothing saved yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ShelfScreen start="empty" />
    </Screen>
  ),
}

export const Super: Story = {
  name: "Everyone’s shelf",
  tags: ["future"],
  render: () => (
    <Screen>
      <ShelfScreen start="super" />
    </Screen>
  ),
}
