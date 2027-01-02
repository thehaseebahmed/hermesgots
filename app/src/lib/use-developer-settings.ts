import { useLiveQuery } from "dexie-react-hooks"

import {
  composerModelPickerShown,
  developerShown,
  kimiWebBridgeShown,
  openaiAnthropicAgentsShown,
  smartCleanupShown,
  workflowsShown,
} from "@/lib/developer-settings"
import { getSettings } from "@/lib/device-settings"

/** Whether this device has revealed Developer settings; undefined until the settings row is read. */
export function useDeveloperShown(): boolean | undefined {
  return useLiveQuery(async () => developerShown(await getSettings()), [])
}

/** Whether Developer's Labs › Workflows switch is on; undefined until the settings row is read. */
export function useWorkflowsShown(): boolean | undefined {
  return useLiveQuery(async () => workflowsShown(await getSettings()), [])
}

/** Whether Developer's Smart Cleanup switch is on; undefined until the settings row is read. */
export function useSmartCleanupShown(): boolean | undefined {
  return useLiveQuery(async () => smartCleanupShown(await getSettings()), [])
}

/** Whether Developer's Model selector switch is on; undefined until the settings row is read. */
export function useComposerModelPickerShown(): boolean | undefined {
  return useLiveQuery(async () => composerModelPickerShown(await getSettings()), [])
}

/** Whether Developer's OpenAI & Anthropic agents switch is on; undefined until the settings row is read. */
export function useOpenaiAnthropicAgentsShown(): boolean | undefined {
  return useLiveQuery(async () => openaiAnthropicAgentsShown(await getSettings()), [])
}

/** Whether Developer's Kimi WebBridge switch is on; undefined until the settings row is read. */
export function useKimiWebBridgeShown(): boolean | undefined {
  return useLiveQuery(async () => kimiWebBridgeShown(await getSettings()), [])
}
