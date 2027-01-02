/**
 * Settings › Developer: this device's app-side feature flags. Its Labs group holds the Workflows
 * flag, off until turned on. Its Dictation group holds the Smart
 * Cleanup switch (ADR 0279) and, on a phone or in the Mac app with Smart Cleanup on, the Smart model
 * row that picks which model stands behind Smart (ADR 0318) and the Dictation test that compares them
 * (ADR 0343), its Composer group holds the Model selector switch
 * (ADR 0299), its External agents group holds the OpenAI & Anthropic agents switch (ADR 0298), and
 * its Browser group holds the Kimi WebBridge switch (ADR 0306), and its Models group opens the
 * provider Speed test (ADR 0330).
 */
import {
  BotIcon,
  BrainIcon,
  CableIcon,
  CheckIcon,
  CpuIcon,
  FlaskConicalIcon,
  SparklesIcon,
  TimerIcon,
} from "lucide-react"
import { useState } from "react"

import { SettingsRow, SettingsSection } from "@/components/profile-parts"
import { BottomSheet } from "@/components/sheets"
import {
  composerModelPickerShown,
  kimiWebBridgeShown,
  openaiAnthropicAgentsShown,
  smartCleanupShown,
  workflowsShown,
} from "@/lib/developer-settings"
import type { DeviceSettings } from "@/lib/device-settings"
import { SMART_ENGINES, smartEngine, type SmartEngineId } from "@/lib/local-model"
import { cn } from "@/lib/utils"

export function DeveloperSettings({
  settings,
  onWorkflows,
  onSmartCleanup,
  smartEngines = false,
  onSmartEngine,
  onComposerModelPicker,
  onOpenaiAnthropicAgents,
  onKimiWebBridge,
  onSpeedTest,
  onDictationTest,
}: {
  settings?: DeviceSettings
  onWorkflows: (on: boolean) => void
  onSmartCleanup: (on: boolean) => void
  /** Whether this device runs Smart itself and can switch the model behind it: a phone or the Mac app. */
  smartEngines?: boolean
  onSmartEngine?: (engine: SmartEngineId) => void
  onComposerModelPicker: (on: boolean) => void
  onOpenaiAnthropicAgents: (on: boolean) => void
  onKimiWebBridge: (on: boolean) => void
  /** Opens the Speed test page; no row where the page can't be opened. */
  onSpeedTest?: () => void
  /** Opens the Dictation test page; no row where the device has no models of its own. */
  onDictationTest?: () => void
}) {
  const [picking, setPicking] = useState(false)
  const engine = smartEngine(settings?.smartEngine)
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
      <SettingsSection title="Dictation">
        <SettingsRow
          icon={SparklesIcon}
          title="Smart Cleanup"
          checked={smartCleanupShown(settings)}
          onCheckedChange={onSmartCleanup}
        />
        {smartEngines && smartCleanupShown(settings) && onSmartEngine && (
          <SettingsRow
            icon={BrainIcon}
            title="Smart model"
            value={engine.title}
            onClick={() => setPicking(true)}
          />
        )}
        {onDictationTest && (
          <SettingsRow
            icon={FlaskConicalIcon}
            title="Dictation test"
            sub="The same samples on every model"
            onClick={onDictationTest}
          />
        )}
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
      {picking && onSmartEngine && (
        <SmartEngineSheet
          chosen={engine.id}
          onPick={(id) => {
            setPicking(false)
            if (id !== engine.id) onSmartEngine(id)
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  )
}

/** The models Smart can run; the one picked is downloaded from the Model sheet like any other. */
export function SmartEngineSheet({
  chosen,
  onPick,
  onClose,
}: {
  chosen: SmartEngineId
  onPick: (id: SmartEngineId) => void
  onClose: () => void
}) {
  return (
    <BottomSheet label="Smart model" onClose={onClose}>
      <p className="px-1 pb-2 text-lg font-semibold">Smart model</p>
      {SMART_ENGINES.map((one) => {
        const on = one.id === chosen
        return (
          <button
            key={one.id}
            type="button"
            aria-pressed={on}
            data-sound="select"
            onClick={() => onPick(one.id)}
            className={cn(
              "flex min-h-[60px] w-full items-center gap-3 rounded-[14px] px-2.5 text-left",
              on ? "bg-success/10" : "hover:bg-accent",
            )}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[15px] font-medium">{one.title}</span>
              <span className="text-[13px] text-muted-foreground">
                {one.sizeLabel} · {one.detail}
              </span>
            </span>
            {on && <CheckIcon aria-label="Chosen" className="size-5 shrink-0 text-success-ink" />}
          </button>
        )
      })}
    </BottomSheet>
  )
}
