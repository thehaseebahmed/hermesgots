/**
 * Automations: one story per moment, the live screen started at that moment and laid out for the width
 * the Viewport toolbar sets. Each is named and tagged as its moment in `docs/specs/automations.md`;
 * the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { AutomationsScreen, type AutomationsStart } from "./automations-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Automations",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const moment = (name: string, start: AutomationsStart, tag = "works-today"): Story => ({
  name,
  tags: [tag],
  render: () => (
    <Screen>
      <AutomationsScreen start={start} />
    </Screen>
  ),
})

export const Start: Story = moment("Nothing made yet", "start", "new-in-the-app")
export const Blank: Story = moment("Started with nothing", "blank")
export const List: Story = moment("The steps", "list")
export const Way: Story = moment("A loop, opened", "way")
export const Add: Story = moment("Adding a step", "add")
export const Tools: Story = moment("Picking a tool", "tools")
export const Step: Story = moment("Setting up a tool", "step")
export const Input: Story = moment("An input from an earlier step", "input")
export const Ask: Story = moment("Asking a bot", "ask")
export const Code: Story = moment("Running code", "code")
export const NoCode: Story = moment("A host that can’t run code", "nocode")
export const If: Story = moment("An If", "if")
export const Each: Story = moment("For each item", "each")
export const Repeat: Story = moment("Repeat until", "repeat")
export const Unfinished: Story = moment("A step that isn’t finished", "unfinished")
export const When: Story = moment("What starts it", "when")
export const Allow: Story = moment("Turning it on", "allow")
export const Map: Story = moment("The map, a tap away", "map")
export const Going: Story = moment("A run", "going")
export const Failed: Story = moment("A run that failed", "failed")
export const Done: Story = moment("A run that finished", "done")
export const Said: Story = moment("What a step returned", "said")
export const Loop: Story = moment("A step in a loop", "loop")
export const Runs: Story = moment("Its runs", "runs")
export const Both: Story = moment("Changed on two devices", "both")
export const Delete: Story = moment("Delete", "delete")
