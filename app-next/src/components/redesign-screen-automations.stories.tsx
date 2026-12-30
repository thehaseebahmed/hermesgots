/**
 * Automations: one story per moment, the live screen started at that moment and laid out for the width
 * the Viewport toolbar sets. Each is named and tagged as its moment in `docs/specs/automations.md`;
 * the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { AutomationsScreen } from "./automations-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Automations",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Start: Story = {
  name: "Nothing made yet",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="start" />
    </Screen>
  ),
}

export const Blank: Story = {
  name: "Started with nothing",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="blank" />
    </Screen>
  ),
}

export const List: Story = {
  name: "The steps",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="list" />
    </Screen>
  ),
}

export const Way: Story = {
  name: "A side path, opened",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="way" />
    </Screen>
  ),
}

export const Add: Story = {
  name: "Adding a step",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="add" />
    </Screen>
  ),
}

export const Step: Story = {
  name: "Setting up a step",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="step" />
    </Screen>
  ),
}

export const Unfinished: Story = {
  name: "A step that isn’t finished",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="unfinished" />
    </Screen>
  ),
}

export const When: Story = {
  name: "What starts it",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="when" />
    </Screen>
  ),
}

export const Map: Story = {
  name: "The map, a tap away",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="map" />
    </Screen>
  ),
}

export const Going: Story = {
  name: "A run",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="going" />
    </Screen>
  ),
}

export const Waits: Story = {
  name: "A run waits on you",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="waits" />
    </Screen>
  ),
}

export const Failed: Story = {
  name: "A run that stopped",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="failed" />
    </Screen>
  ),
}

export const Done: Story = {
  name: "A run that finished",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="done" />
    </Screen>
  ),
}

export const Said: Story = {
  name: "What a step said",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="said" />
    </Screen>
  ),
}

export const Runs: Story = {
  name: "Its runs",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="runs" />
    </Screen>
  ),
}

export const Delete: Story = {
  name: "Delete",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <AutomationsScreen start="delete" />
    </Screen>
  ),
}
