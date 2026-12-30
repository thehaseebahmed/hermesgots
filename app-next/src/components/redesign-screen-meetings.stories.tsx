/**
 * Meetings: one story per moment, the live screen started at that moment, filling the canvas and
 * laid out for the width the Viewport toolbar sets. Each story is named and tagged as its moment
 * in `docs/specs/meetings.md`, which holds what the moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { MeetingsScreen } from "./meetings-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Meetings",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Home: Story = {
  name: "Meetings",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MeetingsScreen start="home" />
    </Screen>
  ),
}

export const Meeting: Story = {
  name: "One meeting",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MeetingsScreen start="meeting" />
    </Screen>
  ),
}

export const Reading: Story = {
  name: "Reading the notes",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MeetingsScreen start="reading" />
    </Screen>
  ),
}

export const Recording: Story = {
  name: "Recording",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MeetingsScreen start="recording" />
    </Screen>
  ),
}

export const Ask: Story = {
  name: "Ask about it",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MeetingsScreen start="ask" />
    </Screen>
  ),
}

export const Working: Story = {
  name: "Transcribing",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MeetingsScreen start="working" />
    </Screen>
  ),
}

export const Failed: Story = {
  name: "It stopped",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MeetingsScreen start="failed" />
    </Screen>
  ),
}

export const Topic: Story = {
  name: "One topic",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MeetingsScreen start="topic" />
    </Screen>
  ),
}

export const Transcript: Story = {
  name: "The transcript",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MeetingsScreen start="transcript" />
    </Screen>
  ),
}

export const Upload: Story = {
  name: "Upload",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MeetingsScreen start="upload" />
    </Screen>
  ),
}

export const Ending: Story = {
  name: "Stop recording?",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MeetingsScreen start="ending" />
    </Screen>
  ),
}

export const Loading: Story = {
  name: "Reading the meetings",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MeetingsScreen start="loading" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "No meetings yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MeetingsScreen start="empty" />
    </Screen>
  ),
}

export const Super: Story = {
  name: "Everyone’s meetings",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <MeetingsScreen start="super" />
    </Screen>
  ),
}

export const Select: Story = {
  name: "Hold to select",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <MeetingsScreen start="select" />
    </Screen>
  ),
}
