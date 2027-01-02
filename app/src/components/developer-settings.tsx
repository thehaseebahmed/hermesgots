/**
 * Settings › Developer: this device's app-side feature flags. Its Labs group holds the Workflows
 * flag, off until turned on. Its Composer group holds the Model
 * selector switch (ADR 0299), its External agents group holds the OpenAI & Anthropic agents switch
 * (ADR 0298), its Browser group holds the Kimi WebBridge switch (ADR 0306), and its Models group
 * opens the provider Speed test (ADR 0330).
 */
import { BotIcon, CableIcon, CpuIcon, FlaskConicalIcon, TimerIcon } from "lucide-react"

import { SettingsRow, SettingsSection } from "@/components/profile-parts"
import {
  composerModelPickerShown,
  kimiWebBridgeShown,
  openaiAnthropicAgentsShown,
  workflowsShown,
} from "@/lib/developer-settings"
import type { DeviceSettings } from "@/lib/device-settings"

export function DeveloperSettings({
  settings,
  onWorkflows,
  onComposerModelPicker,
  onOpenaiAnthropicAgents,
  onKimiWebBridge,
  onSpeedTest,
}: {
  settings?: DeviceSettings
  onWorkflows: (on: boolean) => void
  onComposerModelPicker: (on: boolean) => void
  onOpenaiAnthropicAgents: (on: boolean) => void
  onKimiWebBridge: (on: boolean) => void
  /** Opens the Speed test page; no row where the page can't be opened. */
  onSpeedTest?: () => void
}) {
  return (
    <>
      <SettingsSection title="Labs">
        <SettingsRow
          icon={FlaskConicalIcon}
          title="Workflows"
          checked={workflowsShown(settings)}
          onCheckedChange={onWorkflows}
        />
      </SettingsSection>
      <SettingsSection title="Composer">
        <SettingsRow
          icon={CpuIcon}
          title="Model selector"
          checked={composerModelPickerShown(settings)}
          onCheckedChange={onComposerModelPicker}
        />
      </SettingsSection>
      <SettingsSection title="External agents">
        <SettingsRow
          icon={BotIcon}
          title="OpenAI & Anthropic agents"
          checked={openaiAnthropicAgentsShown(settings)}
          onCheckedChange={onOpenaiAnthropicAgents}
        />
      </SettingsSection>
      <SettingsSection title="Browser">
        <SettingsRow
          icon={CableIcon}
          title="Kimi WebBridge"
          checked={kimiWebBridgeShown(settings)}
          onCheckedChange={onKimiWebBridge}
        />
      </SettingsSection>
      {onSpeedTest && (
        <SettingsSection title="Models">
          <SettingsRow
            icon={TimerIcon}
            title="Speed test"
            sub="One model on several providers"
            onClick={onSpeedTest}
          />
        </SettingsSection>
      )}
    </>
  )
}
