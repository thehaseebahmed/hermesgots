/**
 * Setup: one story per moment, first run started at that moment and laid out for the width the
 * Viewport toolbar sets. Each plays on from there, up to the last button. Each is named and tagged as
 * its moment in `docs/specs/setup.md`; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { SCREEN_PARAMETERS, Screen } from "./screen-story"
import { SetupPreview } from "./setup/setup-preview"

const meta = {
  title: "Redesign/Screens/Setup",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Welcome: Story = {
  name: "Welcome",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="welcome" />
    </Screen>
  ),
}

export const MacWelcome: Story = {
  name: "Welcome in the Mac app",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="mac-welcome" />
    </Screen>
  ),
}

export const Link: Story = {
  name: "Linking a host",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="link" />
    </Screen>
  ),
}

export const Linking: Story = {
  name: "Waiting for the host",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="linking" />
    </Screen>
  ),
}

export const Wrong: Story = {
  name: "A refused key",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="wrong" />
    </Screen>
  ),
}

export const Asking: Story = {
  name: "Asking where to sign in",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="asking" />
    </Screen>
  ),
}

export const ApiKey: Story = {
  name: "Linking with an API key instead",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="api-key" />
    </Screen>
  ),
}

export const NoHermes: Story = {
  name: "A host with no Hermes sign-in",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="no-hermes" />
    </Screen>
  ),
}

export const Address: Story = {
  name: "Another address signed you in",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="address" />
    </Screen>
  ),
}

export const StartAgain: Story = {
  name: "A sign-in to start again",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="start-again" />
    </Screen>
  ),
}

export const ConfirmLink: Story = {
  name: "Confirm a host link",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="confirm-link" />
    </Screen>
  ),
}

export const ThisMac: Story = {
  name: "Setting up this Mac",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="mac" />
    </Screen>
  ),
}

export const One: Story = {
  name: "One bot joined",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="one" />
    </Screen>
  ),
}

export const Four: Story = {
  name: "Another bot’s look",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="four" />
    </Screen>
  ),
}

export const Away: Story = {
  name: "A bot whose host is away",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="away" />
    </Screen>
  ),
}

export const Synced: Story = {
  name: "Bots that already have faces",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="synced" />
    </Screen>
  ),
}

export const Unsaved: Story = {
  name: "A change that wasn’t saved",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SetupPreview start="unsaved" />
    </Screen>
  ),
}
