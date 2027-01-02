/** Settings › Developer, on its own: its Labs (Workflows) and Dictation (with a phone's Smart model and Dictation test rows), Composer, External agents and Browser groups with their switches off and on. */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { DeveloperSettings, SmartEngineSheet } from "./developer-settings"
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
        onSmartCleanup={noop}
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
          smartCleanup: true,
          composerModelPicker: true,
          openaiAnthropicAgents: true,
          kimiWebBridge: true,
        }}
        onWorkflows={noop}
        onSmartCleanup={noop}
        smartEngines
        onSmartEngine={noop}
        onDictationTest={noop}
        onComposerModelPicker={noop}
        onOpenaiAnthropicAgents={noop}
        onKimiWebBridge={noop}
        onSpeedTest={noop}
      />
    </HubScope>
  ),
}

export const ComposerOnly: Story = {
  render: () => (
    <HubScope bot={BOTS[0]} className="mx-auto flex w-[390px] max-w-full flex-col gap-6">
      <DeveloperSettings
        settings={{ developer: true, composerModelPicker: true }}
        onWorkflows={noop}
        onSmartCleanup={noop}
        onComposerModelPicker={noop}
        onOpenaiAnthropicAgents={noop}
        onKimiWebBridge={noop}
        onSpeedTest={noop}
      />
    </HubScope>
  ),
}

/** The Smart model row pressed: the sheet over the page, with the engine behind Smart checked. */
export const SmartModel: Story = {
  render: () => (
    <HubScope bot={BOTS[0]} className="mx-auto flex w-[390px] max-w-full flex-col gap-6">
      <DeveloperSettings
        settings={{ developer: true, smartCleanup: true, smartEngine: "muesli" }}
        onWorkflows={noop}
        onSmartCleanup={noop}
        smartEngines
        onSmartEngine={noop}
        onDictationTest={noop}
        onComposerModelPicker={noop}
        onOpenaiAnthropicAgents={noop}
        onKimiWebBridge={noop}
        onSpeedTest={noop}
      />
      <SmartEngineSheet chosen="muesli" onPick={noop} onClose={noop} />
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
          smartCleanup: true,
          composerModelPicker: true,
          openaiAnthropicAgents: true,
          kimiWebBridge: true,
        }}
        onWorkflows={noop}
        onSmartCleanup={noop}
        smartEngines
        onSmartEngine={noop}
        onDictationTest={noop}
        onComposerModelPicker={noop}
        onOpenaiAnthropicAgents={noop}
        onKimiWebBridge={noop}
        onSpeedTest={noop}
      />
    </HubScope>
  ),
}
