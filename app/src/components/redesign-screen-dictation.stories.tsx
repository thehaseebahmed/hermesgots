/**
 * Dictation: one story per moment, the screen started at that moment, filling the canvas and laid
 * out for the width the Viewport toolbar sets. Each story is named and tagged as its moment in
 * `docs/specs/dictation.md`, which holds what the moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { DictationScreen } from "./dictation-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Dictation",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Off: Story = {
  name: "Off",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="off" />
    </Screen>
  ),
}

export const Setup: Story = {
  name: "Turning it on",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="setup" />
    </Screen>
  ),
}

export const On: Story = {
  name: "On",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <DictationScreen start="on" />
    </Screen>
  ),
}

export const Grant: Story = {
  name: "Permission missing",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="grant" />
    </Screen>
  ),
}

export const Resize: Story = {
  name: "Bubble, Resize",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="resize" />
    </Screen>
  ),
}

export const Pick: Story = {
  name: "Transcription Bot",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <DictationScreen start="pick" />
    </Screen>
  ),
}

export const Local: Story = {
  name: "On this device",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="local" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "Not selected",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="empty" />
    </Screen>
  ),
}

export const Missing: Story = {
  name: "Model, nothing downloaded",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="missing" />
    </Screen>
  ),
}

export const Models: Story = {
  name: "Model",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="models" />
    </Screen>
  ),
}

export const Smart: Story = {
  name: "Smart cleanup",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="smart" />
    </Screen>
  ),
}

export const NoSmart: Story = {
  name: "Smart cleanup off",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="nosmart" />
    </Screen>
  ),
}

export const Cleaned: Story = {
  name: "Cleaned up",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <DictationScreen start="changed" />
    </Screen>
  ),
}

export const VoiceInput: Story = {
  name: "Voice input",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="voice" />
    </Screen>
  ),
}

export const Unchanged: Story = {
  name: "Cleaned up, nothing to change",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="unchanged" />
    </Screen>
  ),
}

export const Hold: Story = {
  name: "Hold to dictate",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="hold" />
    </Screen>
  ),
}

export const HoldAllow: Story = {
  name: "Hold to dictate, not allowed yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="hold-allow" />
    </Screen>
  ),
}

export const HoldRestart: Story = {
  name: "Hold to dictate, restart to hear the key",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="hold-restart" />
    </Screen>
  ),
}

export const HoldKey: Story = {
  name: "Hold key",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="hold-key" />
    </Screen>
  ),
}

export const HoldDune: Story = {
  name: "Holding, Dune",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="hold-dune" />
    </Screen>
  ),
}

export const HoldCompact: Story = {
  name: "Holding, compact",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="hold-compact" />
    </Screen>
  ),
}

export const HoldResizeDune: Story = {
  name: "Hold to dictate, Resize",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="hold-resize" />
    </Screen>
  ),
}

export const HoldResizeCompact: Story = {
  name: "Hold to dictate, Resize compact",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="hold-resize-compact" />
    </Screen>
  ),
}

export const HoldBot: Story = {
  name: "Hold to dictate, a bot hears it",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="hold-bot" />
    </Screen>
  ),
}

export const HoldApple: Story = {
  name: "Hold to dictate, Apple Speech",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <DictationScreen start="hold-apple" />
    </Screen>
  ),
}
