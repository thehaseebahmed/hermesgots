/**
 * Threads: one story per moment, the live screen started at that moment, filling the canvas and
 * laid out for the width the Viewport toolbar sets. Each story is named and tagged as its moment
 * in `docs/specs/threads.md`, which holds what the moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { ThreadsScreen } from "./threads-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Threads",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const All: Story = {
  name: "All",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ThreadsScreen start="all" />
    </Screen>
  ),
}

export const Scrolled: Story = {
  name: "Scrolled down",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ThreadsScreen start="scrolled" />
    </Screen>
  ),
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("main")
    if (page) page.scrollTop = 120
  },
}

export const Archived: Story = {
  name: "Archived",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ThreadsScreen start="archived" />
    </Screen>
  ),
}

export const Select: Story = {
  name: "Hold to select",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ThreadsScreen start="select" />
    </Screen>
  ),
}

export const Menu: Story = {
  name: "One thread’s options",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ThreadsScreen start="menu" />
    </Screen>
  ),
}

export const Pinfull: Story = {
  name: "Five pins at most",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ThreadsScreen start="pinfull" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "No threads yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ThreadsScreen start="empty" />
    </Screen>
  ),
}

export const Waiting: Story = {
  name: "Waiting on you",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ThreadsScreen start="waiting" />
    </Screen>
  ),
}

export const Resolved: Story = {
  name: "Resolved",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ThreadsScreen start="resolved" />
    </Screen>
  ),
}

export const Readonly: Story = {
  name: "Read-only",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ThreadsScreen start="readonly" />
    </Screen>
  ),
}

export const Sending: Story = {
  name: "Start one from the list",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ThreadsScreen start="sending" />
    </Screen>
  ),
}

export const Work: Story = {
  name: "Work beside it",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ThreadsScreen start="work" />
    </Screen>
  ),
}
