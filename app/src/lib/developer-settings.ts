/**
 * The app's developer settings: off on a fresh device until five quick taps on the Settings
 * version reveal them, and each flag off until turned on from the Developer page. Import-free, so
 * the unit tier pins the defaults, the tap window and the Smart Cleanup gate without a phone.
 */

/** Taps on the Settings version that reveal Developer settings. */
export const DEVELOPER_TAPS = 5

/** Every counted tap has to land inside this many milliseconds. */
export const DEVELOPER_TAP_WINDOW_MS = 2_000

/** Whether this device has revealed Developer settings. */
export function developerShown(settings: { developer?: boolean } | null | undefined): boolean {
  return settings?.developer === true
}

/** Whether Workflows (automations) show: Developer settings and the Labs › Workflows flag both on. */
export function workflowsShown(
  settings: { developer?: boolean; workflows?: boolean } | null | undefined,
): boolean {
  return developerShown(settings) && settings?.workflows === true
}

/** Whether Smart cleanup is shown and runs: Developer settings and its own switch both on. */
export function smartCleanupShown(
  settings: { developer?: boolean; smartCleanup?: boolean } | null | undefined,
): boolean {
  return developerShown(settings) && settings?.smartCleanup === true
}

/** Whether the composer's model selector is drawn: Developer settings and its own switch both on. */
export function composerModelPickerShown(
  settings: { developer?: boolean; composerModelPicker?: boolean } | null | undefined,
): boolean {
  return developerShown(settings) && settings?.composerModelPicker === true
}

/** Whether OpenAI and Anthropic external-agent kinds show: Developer settings and their switch both on. */
export function openaiAnthropicAgentsShown(
  settings: { developer?: boolean; openaiAnthropicAgents?: boolean } | null | undefined,
): boolean {
  return developerShown(settings) && settings?.openaiAnthropicAgents === true
}

/** Whether Kimi WebBridge is offered as a way into your Chrome: Developer settings and its switch both on. */
export function kimiWebBridgeShown(
  settings: { developer?: boolean; kimiWebBridge?: boolean } | null | undefined,
): boolean {
  return developerShown(settings) && settings?.kimiWebBridge === true
}

const DIRECT_AGENT_KINDS = new Set(["anthropic", "openai"])

/** Whether an external-agent kind shows: A2A and MCP always, OpenAI and Anthropic only with their switch. */
export function agentKindAllowed(kind: string, apiAgentsShown: boolean): boolean {
  return !DIRECT_AGENT_KINDS.has(kind) || apiAgentsShown
}

/** Keeps the version taps still inside the window and says whether the latest one unlocks Developer. */
export function tapUnlock(
  taps: readonly number[],
  now: number,
): { taps: number[]; unlock: boolean } {
  const recent = [...taps.filter((at) => now - at < DEVELOPER_TAP_WINDOW_MS), now]
  if (recent.length >= DEVELOPER_TAPS) return { taps: [], unlock: true }
  return { taps: recent, unlock: false }
}
