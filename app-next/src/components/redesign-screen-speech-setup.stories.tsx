import type { Meta, StoryObj } from "@storybook/react-vite"
import { Screen, SCREEN_PARAMETERS } from "./screen-story"
import { SpeechSetupPreview } from "./speech-setup-preview"

const meta = {
  title: "Redesign/Screens/Host STT setup",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const Intro: Story = {
  name: "Offer help",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="intro" />
    </Screen>
  ),
}

export const ReplayIntro: Story = {
  name: "Replay setup",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="replay-intro" />
    </Screen>
  ),
}

export const ConfiguredOffer: Story = {
  name: "Try current setup",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="configured-offer" configured />
    </Screen>
  ),
}

export const CheckingSetup: Story = {
  name: "Checking bot setup",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="checking-setup" />
    </Screen>
  ),
}

export const SetupFailed: Story = {
  name: "Couldn’t read bot setup",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="setup-failed" />
    </Screen>
  ),
}

export const Route: Story = {
  name: "Host or cloud",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="route" />
    </Screen>
  ),
}

export const AddProvider: Story = {
  name: "Find Add new provider",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="add-provider" />
    </Screen>
  ),
}

export const Providers: Story = {
  name: "Select a speech provider",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="providers" />
    </Screen>
  ),
}

export const ExistingKey: Story = {
  name: "Keep a saved key",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="existing-key" />
    </Screen>
  ),
}

export const NewKey: Story = {
  name: "Configure a new provider",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="new-key" />
    </Screen>
  ),
}

export const Return: Story = {
  name: "Go back to profile",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="return" />
    </Screen>
  ),
}

export const Model: Story = {
  name: "Find Speech to text",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="model" />
    </Screen>
  ),
}

export const Picker: Story = {
  name: "Choose a model",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="picker" />
    </Screen>
  ),
}

export const PickerOne: Story = {
  name: "One available provider",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="picker-one" />
    </Screen>
  ),
}

export const PickerTwo: Story = {
  name: "Two available providers",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="picker-two" />
    </Screen>
  ),
}

export const PickerMany: Story = {
  name: "Four available providers",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="picker-many" />
    </Screen>
  ),
}

export const PickerLoading: Story = {
  name: "Speech models loading",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="picker-loading" />
    </Screen>
  ),
}

export const PickerEmpty: Story = {
  name: "No speech models yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="picker-empty" />
    </Screen>
  ),
}

export const Refresh: Story = {
  name: "Refresh model list",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="refresh" />
    </Screen>
  ),
}

export const Enable: Story = {
  name: "Enable Host STT",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="enable" />
    </Screen>
  ),
}

export const Practice: Story = {
  name: "Try in a new thread",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <SpeechSetupPreview start="practice" />
    </Screen>
  ),
}
