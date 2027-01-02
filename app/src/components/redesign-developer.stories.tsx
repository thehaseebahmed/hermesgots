/** Settings › Developer, on its own: Labs (Workflows), Composer, External agents, Browser and Models groups with their switches off and on. */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { DeveloperSettings } from "./developer-settings"
import { BOTS } from "./bots"
import { HubScope } from "./hub-scope"

const meta = {
  title: "Redesign/Molecules/Developer",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const noop = () => undefined

export const Off: Story = {
  render: () => (
    <HubScope bot={BOTS[0]} className="mx-auto flex w-[390px] max-w-full flex-col gap-6">
      <DeveloperSettings
        settings={{ developer: true }}
        onWorkflows={noop}
        onComposerModelPicker={noop}
        onOpenaiAnthropicAgents={noop}
        onKimiWebBridge={noop}
        onSpeedTest={noop}
      />
    </HubScope>
  ),
}

export const On: Story = {
  render: () => (
    <HubScope bot={BOTS[0]} className="mx-auto flex w-[390px] max-w-full flex-col gap-6">
      <DeveloperSettings
        settings={{
          developer: true,
          workflows: true,
          composerModelPicker: true,
          openaiAnthropicAgents: true,
          kimiWebBridge: true,
        }}
        onWorkflows={noop}
        onComposerModelPicker={noop}
        onOpenaiAnthropicAgents={noop}
        onKimiWebBridge={noop}
        onSpeedTest={noop}
      />
    </HubScope>
  ),
}

/** The wide page's measure: Settings stands at 600 px on a tablet or desktop. */
export const Wide: Story = {
  render: () => (
    <HubScope bot={BOTS[0]} className="mx-auto flex w-[600px] max-w-full flex-col gap-6">
      <DeveloperSettings
        settings={{
          developer: true,
          workflows: true,
          composerModelPicker: true,
          openaiAnthropicAgents: true,
          kimiWebBridge: true,
        }}
        onWorkflows={noop}
        onComposerModelPicker={noop}
        onOpenaiAnthropicAgents={noop}
        onKimiWebBridge={noop}
        onSpeedTest={noop}
      />
    </HubScope>
  ),
}
