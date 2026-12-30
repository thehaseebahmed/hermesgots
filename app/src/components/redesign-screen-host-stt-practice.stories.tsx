import type { Meta, StoryObj } from "@storybook/react-vite"
import { HostSttPracticePreview } from "./host-stt-practice-preview"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Host STT practice",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const Mic: Story = {
  name: "Try the real composer",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostSttPracticePreview start="mic" />
    </Screen>
  ),
}

export const Listening: Story = {
  name: "Stop your recording",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostSttPracticePreview start="listening" />
    </Screen>
  ),
}

export const Live: Story = {
  name: "Stop live cloud dictation",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostSttPracticePreview start="live" />
    </Screen>
  ),
}

export const Processing: Story = {
  name: "Writing your words",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostSttPracticePreview start="processing" />
    </Screen>
  ),
}

export const Heard: Story = {
  name: "Words in your draft",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostSttPracticePreview start="heard" />
    </Screen>
  ),
}

export const Failed: Story = {
  name: "Try recording again",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostSttPracticePreview start="failed" />
    </Screen>
  ),
}
