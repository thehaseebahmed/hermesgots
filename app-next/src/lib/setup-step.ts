/**
 * `mac` stands in for `link` in the Mac app when the user makes this Mac the host instead
 * (ADR 0345): it is never in a flow of its own, and the progress bar reads it as `link`.
 */
export type Step = "welcome" | "link" | "mac" | "found" | "meet"

/**
 * The steps first run walks, in order. A bot that already wears a face was set up before — on
 * another device, and pulled from sync — so "Make it yours" is skipped and the flow ends the setup.
 */
export function setupFlow(hasFace: boolean): Step[] {
  return hasFace ? ["welcome", "link", "found"] : ["welcome", "link", "found", "meet"]
}

/** The host this device syncs with, stored locally when the first host links. */
export interface SyncServerRecord {
  url: string
  key: string
  /** The sync group id every later host joins. */
  group: string
}

/** What this device keeps locally when setup decides where to stand. */
export interface DeviceState {
  syncServer: SyncServerRecord | null
  bots: number
}

/** Where setup starts for what this device already knows. */
export function setupStep({ syncServer, bots }: DeviceState): Step {
  if (!syncServer) return "welcome"
  return bots > 0 ? "found" : "link"
}
