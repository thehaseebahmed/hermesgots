/**
 * Code: one story per moment, the live screen started at that moment, filling the canvas and laid
 * out for the width the Viewport toolbar sets. Each story is named and tagged as its moment in
 * `docs/specs/code.md`, which holds what the moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { CodeScreen } from "./code-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Code",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const NewSession: Story = {
  name: "New code session",
  tags: ["new-in-the-app"],
  render: () => <Screen><CodeScreen start="new" /></Screen>,
}

export const SelectRepositories: Story = {
  name: "Select repositories",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CodeScreen start="repos" />
    </Screen>
  ),
}

export const Home: Story = {
  name: "Code",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CodeScreen start="home" />
    </Screen>
  ),
}

export const Approval: Story = {
  name: "A command to allow",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CodeScreen start="approval" />
    </Screen>
  ),
}

export const Work: Story = {
  name: "The work sheet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CodeScreen start="work" />
    </Screen>
  ),
}

export const Agent: Story = {
  name: "A sub-agent reading",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CodeScreen start="agent" />
    </Screen>
  ),
}

export const File: Story = {
  name: "A changed file",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CodeScreen start="file" />
    </Screen>
  ),
}

export const Plan: Story = {
  name: "A plan to read",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CodeScreen start="plan" />
    </Screen>
  ),
}

export const Session: Story = {
  name: "A session at work",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CodeScreen start="session" />
    </Screen>
  ),
}

export const Question: Story = {
  name: "A question",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <CodeScreen start="question" />
    </Screen>
  ),
}

export const Ready: Story = {
  name: "Checks passed",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CodeScreen start="ready" />
    </Screen>
  ),
}

export const Started: Story = {
  name: "Start from the home",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CodeScreen start="started" />
    </Screen>
  ),
}

export const SessionMenu: Story = {
  name: "Session options",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CodeScreen start="session-menu" />
    </Screen>
  ),
}

export const Archive: Story = {
  name: "Archive a session",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CodeScreen start="archive" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "No sessions yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CodeScreen start="empty" />
    </Screen>
  ),
}

export const Super: Story = {
  name: "A super agent",
  tags: ["future"],
  render: () => (
    <Screen>
      <CodeScreen start="super" />
    </Screen>
  ),
}

export const Select: Story = {
  name: "Hold to select",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <CodeScreen start="select" />
    </Screen>
  ),
}
