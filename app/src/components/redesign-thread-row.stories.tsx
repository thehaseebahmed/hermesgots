import type { Meta, StoryObj } from "@storybook/react-vite"

import { BOTS } from "./bots"
import { HubScope } from "./hub-scope"
import { ThreadRow } from "./thread-row"
import { THREADS } from "./threads-data"

const byId = (id: string) => THREADS.find((t) => t.id === id) ?? THREADS[0]

const meta = {
  title: "Redesign/Molecules/Thread row",
  component: ThreadRow,
  parameters: { layout: "padded" },
  args: { thread: byId("login") },
  decorators: [
    (Story) => (
      <HubScope bot={BOTS[0]} className="w-[390px]">
        <Story />
      </HubScope>
    ),
  ],
} satisfies Meta<typeof ThreadRow>

export default meta
type Story = StoryObj<typeof meta>

/** A coding session waiting on you: the app's own wait text in the line's place. */
export const SessionWaiting: Story = {}
export const RoomWaiting: Story = { args: { thread: byId("sat") } }
export const Working: Story = { args: { thread: byId("photo") } }
export const ChecksPassed: Story = { args: { thread: byId("cal") } }
export const Pinned: Story = { args: { thread: byId("therm") } }
export const Muted: Story = { args: { thread: byId("school") } }
export const Selecting: Story = { args: { thread: byId("dent"), selecting: true, picked: true } }
