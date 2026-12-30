import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"

import { BOTS } from "./bots"
import { ApprovalCard, QuestionCard } from "./docked-cards"
import { HubScope } from "./hub-scope"

const meta = {
  title: "Redesign/Molecules/Docked cards",
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <HubScope bot={BOTS[0]} className="w-[390px]">
        <Story />
      </HubScope>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** Drawn in the composer's place. The command always shows; the sentence is its plain description. */
export const Approval: Story = {
  render: () => (
    <ApprovalCard
      botName="Hermes"
      plain="Delete the old node_modules folder"
      command="rm -rf node_modules"
    />
  ),
}
/** What Hermes says about an approval: why it asked, where it runs, what it can reach and its
 *  effect. The command stays on the card; why and reach open in the Why this? sheet. An older host
 *  draws nothing behind that row. */
export const ApprovalWithContext: Story = {
  render: () => (
    <ApprovalCard
      botName="Hermes"
      plain="Delete the app’s packages and download them again"
      command="rm -rf node_modules && pnpm install"
      why="Asked because approvals are set to Manual and no saved approval for this chat or profile covers this."
      runsOn="device"
      boundary={{
        host: "device",
        availability: "verified",
        mounts: { scope: "device" },
        network: { policy: "unrestricted" },
      }}
      effect={{
        action: "delete",
        recipients: ["node_modules"],
        reversible: false,
      }}
    />
  ),
}
export const ApprovalUnavailable: Story = {
  render: () => (
    <ApprovalCard
      botName="Hermes"
      plain="Delete the old logs"
      command="rm -rf /var/log/app"
      runsOn="device"
      boundary={{
        host: "device",
        availability: "unavailable",
        mounts: { scope: "device" },
        network: { policy: "unrestricted" },
      }}
    />
  ),
}
export const ApprovalOnceOrDeny: Story = {
  render: () => (
    <ApprovalCard
      botName="Hermes"
      plain="Delete the old logs"
      command="rm -rf /var/log/app"
      offered={["no", "once"]}
    />
  ),
}
/** Several choices tick; a page per question. */
export const Question: Story = {
  render: () => <QuestionDemo />,
}
export const OneChoice: Story = {
  render: () => (
    <QuestionCard
      botName="Hermes"
      page={2}
      pages={2}
      question="Open it as a draft?"
      choices={["Yes, as a draft", "No, ready for review"]}
    />
  ),
}

function QuestionDemo() {
  const [picked, setPicked] = useState<string[]>(["Lint"])
  return (
    <QuestionCard
      botName="Hermes"
      page={1}
      pages={2}
      question="Which checks should run on it?"
      choices={["Lint", "Tests", "Build"]}
      multi
      picked={picked}
      onPick={(c) => setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]))}
    />
  )
}
