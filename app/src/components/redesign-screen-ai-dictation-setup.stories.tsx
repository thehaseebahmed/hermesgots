import type { Meta, StoryObj } from "@storybook/react-vite"
import { Screen, SCREEN_PARAMETERS } from "./screen-story"
import { AIDictationSetupPreview } from "./ai-dictation-setup-preview"
const meta = {
  title: "Redesign/Screens/AI Dictation setup",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>
export const Intro: Story = {
  name: "Offer help at the switch",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <AIDictationSetupPreview start="intro" />
    </Screen>
  ),
}
export const Model: Story = {
  name: "Find the Model row",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <AIDictationSetupPreview start="model" />
    </Screen>
  ),
}
export const Picker: Story = {
  name: "Real model picker",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <AIDictationSetupPreview start="picker" />
    </Screen>
  ),
}
export const Downloading: Story = {
  name: "Downloading model",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <AIDictationSetupPreview start="downloading" />
    </Screen>
  ),
}
export const Downloaded: Story = {
  name: "Turn on AI Dictation",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <AIDictationSetupPreview start="downloaded" />
    </Screen>
  ),
}
export const Try: Story = {
  name: "Offer local practice",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <AIDictationSetupPreview start="try" />
    </Screen>
  ),
}
export const Practice: Story = {
  name: "Local practice",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <AIDictationSetupPreview start="practice" />
    </Screen>
  ),
}
export const Heard: Story = {
  name: "Local transcript",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <AIDictationSetupPreview start="heard" />
    </Screen>
  ),
}
export const Done: Story = {
  name: "Practice complete",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <AIDictationSetupPreview start="done" />
    </Screen>
  ),
}
export const Failed: Story = {
  name: "Download failed",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <AIDictationSetupPreview start="failed" />
    </Screen>
  ),
}

export const Permission: Story = {
  name: "Bubble permissions",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <AIDictationSetupPreview start="permission" platform="android" />
    </Screen>
  ),
}
export const Configured: Story = {
  name: "Existing setup found by the guide",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <AIDictationSetupPreview start="configured" />
    </Screen>
  ),
}
export const ReviewModel: Story = {
  name: "Review the existing model",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <AIDictationSetupPreview start="review-model" />
    </Screen>
  ),
}
