import type { Meta, StoryObj } from "@storybook/react-vite"

import { BOTS } from "./bots"
import { FaceButton } from "./face-button"
import { FloatingHeader } from "./floating-header"
import { HubScope } from "./hub-scope"

const hermes = BOTS[0]

const meta = {
  title: "Redesign/Molecules/Header",
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <HubScope
        bot={hermes}
        className="relative h-40 w-[390px] overflow-hidden rounded-3xl bg-background ring-1 ring-border"
      >
        <Story />
      </HubScope>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** The face alone: tap for the profile, hold (or press the down arrow) for Roster. */
export const Face: Story = {
  render: () => (
    <div className="flex h-full items-center justify-center">
      <FaceButton bot={hermes} others={1} />
    </div>
  ),
}
export const FaceHolding: Story = {
  render: () => (
    <div className="flex h-full items-center justify-center">
      <FaceButton bot={hermes} others={1} holding />
    </div>
  ),
}
export const FaceWorking: Story = {
  render: () => (
    <div className="flex h-full items-center justify-center">
      <FaceButton bot={{ ...hermes, presence: "busy" }} others={0} />
    </div>
  ),
}
export const FaceWaiting: Story = {
  render: () => (
    <div className="flex h-full items-center justify-center">
      <FaceButton bot={{ ...hermes, presence: "waiting" }} others={0} />
    </div>
  ),
}
export const FaceFailed: Story = {
  render: () => (
    <div className="flex h-full items-center justify-center">
      <FaceButton bot={{ ...hermes, presence: "stuck" }} others={0} />
    </div>
  ),
}
/** Three floating buttons over a fade, with no bar and no words. */
export const FloatingHeaderAtRest: Story = {
  render: () => <FloatingHeader bot={hermes} others={1} />,
}
export const FloatingHeaderOffline: Story = {
  render: () => <FloatingHeader bot={{ ...hermes, presence: "offline" }} others={0} />,
}
