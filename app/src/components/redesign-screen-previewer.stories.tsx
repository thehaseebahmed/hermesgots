/**
 * The Previewer: one story per moment, the live screen started at that moment, filling the canvas
 * and laid out for the width the Viewport toolbar sets. Each story is named and tagged as its moment
 * in `docs/specs/previewer.md`, which holds what the moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { PreviewerScreen } from "./previewer-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Previewer",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Image: Story = {
  name: "A picture",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <PreviewerScreen start="image" />
    </Screen>
  ),
}

export const Note: Story = {
  name: "A note",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <PreviewerScreen start="note" />
    </Screen>
  ),
}

export const Write: Story = {
  name: "Change a note",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <PreviewerScreen start="write" />
    </Screen>
  ),
}

export const Soul: Story = {
  name: "Soul, User and Memory",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <PreviewerScreen start="soul" />
    </Screen>
  ),
}

export const Discard: Story = {
  name: "Leave without saving",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <PreviewerScreen start="discard" />
    </Screen>
  ),
}

export const Page: Story = {
  name: "A page",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <PreviewerScreen start="page" />
    </Screen>
  ),
}

export const File: Story = {
  name: "Any other file",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <PreviewerScreen start="file" />
    </Screen>
  ),
}

export const Loading: Story = {
  name: "While it opens",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <PreviewerScreen start="loading" />
    </Screen>
  ),
}

export const Failed: Story = {
  name: "Couldn’t open it",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <PreviewerScreen start="failed" />
    </Screen>
  ),
}
