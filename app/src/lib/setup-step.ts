/**
 * The steps of first run. `mac` stands in for `link` in the Mac app when the user makes this Mac the
 * host instead (ADR 0345).
 */
export type Step = "welcome" | "link" | "mac" | "meet"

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
  return bots > 0 ? "meet" : "link"
}
