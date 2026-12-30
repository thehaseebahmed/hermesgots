/**
 * Projects: one story per moment, the live screen started at that moment, filling the canvas and
 * laid out for the width the Viewport toolbar sets. Each story is named and tagged as its moment
 * in `docs/specs/projects.md`, which holds what the moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { ProjectsScreen } from "./projects-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Projects",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Home: Story = {
  name: "Projects",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProjectsScreen start="home" />
    </Screen>
  ),
}

export const Project: Story = {
  name: "One project",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProjectsScreen start="project" />
    </Screen>
  ),
}

export const New: Story = {
  name: "New project",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProjectsScreen start="new" />
    </Screen>
  ),
}

export const Started: Story = {
  name: "Start from To do",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProjectsScreen start="started" />
    </Screen>
  ),
}

export const Files: Story = {
  name: "All files",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProjectsScreen start="files" />
    </Screen>
  ),
}

export const Cloning: Story = {
  name: "While it clones",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProjectsScreen start="cloning" />
    </Screen>
  ),
}

export const Menu: Story = {
  name: "The … menu",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProjectsScreen start="menu" />
    </Screen>
  ),
}

export const Usage: Story = {
  name: "Usage",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProjectsScreen start="usage" />
    </Screen>
  ),
}

export const Loading: Story = {
  name: "Reading the projects",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ProjectsScreen start="loading" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "No projects yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ProjectsScreen start="empty" />
    </Screen>
  ),
}

export const Super: Story = {
  name: "A super agent",
  tags: ["future"],
  render: () => (
    <Screen>
      <ProjectsScreen start="super" />
    </Screen>
  ),
}
