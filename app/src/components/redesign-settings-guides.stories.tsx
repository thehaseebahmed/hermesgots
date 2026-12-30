import type { Meta, StoryObj } from "@storybook/react-vite"
import { fn } from "storybook/test"
import { GuidesCard, GuidesBotPicker } from "./settings-guides"

const meta = {
  title: "Redesign/Molecules/Settings guides",
  component: GuidesCard,
  args: { onHostStt: fn(), onTalk: fn() },
  decorators: [
    (Story) => (
      <main className="mx-auto w-full max-w-[600px] p-4">
        <Story />
      </main>
    ),
  ],
} satisfies Meta<typeof GuidesCard>
export default meta
type Story = StoryObj<typeof meta>
export const Available: Story = {}
export const NativeDevice: Story = { args: { onAIDictation: fn() } }
export const NativeDeviceWithoutBot: Story = {
  args: { onAIDictation: fn(), disabled: true, description: "Link a bot to use this guide" },
}
export const NoLinkedBot: Story = {
  args: { disabled: true, description: "Link a bot to use this guide" },
}

export const CheckingHost: Story = {
  args: { disabled: true, description: "Checking the host…" },
}
export const HostNotice: Story = {
  args: { notice: "Hermes’s host doesn’t offer this guide. Update its Gots plugin and try again." },
}
export const ChooseBot: Story = {
  render: (args) => (
    <>
      <GuidesCard {...args} />
      <GuidesBotPicker
        profiles={[
          {
            id: "hermes",
            botId: "hermes",
            name: "Hermes",
            baseUrl: "https://hermes.example/v1",
            apiKey: "",
            model: "",
            createdAt: 1,
            updatedAt: 1,
          },
          {
            id: "atlas",
            botId: "atlas",
            name: "Atlas",
            baseUrl: "https://atlas.example/v1",
            apiKey: "",
            model: "",
            createdAt: 1,
            updatedAt: 1,
          },
        ]}
        onPick={fn()}
        onClose={fn()}
      />
    </>
  ),
}
