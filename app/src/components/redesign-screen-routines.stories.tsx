/**
 * Routines: one story per moment, the live screen started at that moment, filling the canvas and
 * laid out for the width the Viewport toolbar sets. Each story is named and tagged as its moment
 * in `docs/specs/routines.md`, which holds what the moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { RoutinesScreen } from "./routines-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Routines",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Home: Story = {
  name: "Routines",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoutinesScreen start="home" />
    </Screen>
  ),
}

export const Failing: Story = {
  name: "A failing routine",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoutinesScreen start="failing" />
    </Screen>
  ),
}

export const Run: Story = {
  name: "One run",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <RoutinesScreen start="run" />
    </Screen>
  ),
}

export const RunReading: Story = {
  name: "Reading a run",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <RoutinesScreen start="runreading" />
    </Screen>
  ),
}

export const Answer: Story = {
  name: "An answer from the inbox",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoutinesScreen start="answer" />
    </Screen>
  ),
}

export const Answered: Story = {
  name: "An answer you followed up",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoutinesScreen start="answered" />
    </Screen>
  ),
}

export const New: Story = {
  name: "Set it up yourself",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <RoutinesScreen start="new" />
    </Screen>
  ),
}

export const Routine: Story = {
  name: "One routine",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoutinesScreen start="routine" />
    </Screen>
  ),
}

export const Running: Story = {
  name: "Running now",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <RoutinesScreen start="running" />
    </Screen>
  ),
}

export const Edit: Story = {
  name: "Edit",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <RoutinesScreen start="edit" />
    </Screen>
  ),
}

export const Started: Story = {
  name: "Ask in plain words",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoutinesScreen start="started" />
    </Screen>
  ),
}

export const Delete: Story = {
  name: "Delete",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <RoutinesScreen start="delete" />
    </Screen>
  ),
}

export const Loading: Story = {
  name: "Reading the routines",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <RoutinesScreen start="loading" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "No routines yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoutinesScreen start="empty" />
    </Screen>
  ),
}

export const Super: Story = {
  name: "Everyone’s routines",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <RoutinesScreen start="super" />
    </Screen>
  ),
}

export const Select: Story = {
  name: "Hold to select",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <RoutinesScreen start="select" />
    </Screen>
  ),
}
