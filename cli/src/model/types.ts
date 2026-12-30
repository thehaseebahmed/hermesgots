export const CLI_VERSION = "0.1.0"
export const SCHEMA_VERSION = 1
export const PLUGIN_PREFIX = "/api/plugins/gots"

export const SYNC_DOC_NAMES = [
  "bots",
  "prompts",
  "settings",
  "shares",
  "code",
  "appearance",
] as const

export type SyncDocName = (typeof SYNC_DOC_NAMES)[number]

export const MAX_SYNC_DOC_BYTES = 1024 * 1024
/** A bot's own name: as long as the app's other name fields take, since every header draws it. */
export const MAX_DISPLAY_NAME_LENGTH = 60
export const MAX_CHAT_VALUE_BYTES = 64 * 1024
export const MAX_ITEM_ID_LENGTH = 256
export const MEMBERS_TIMEOUT_MS = 2000

export type AgentKind = "claude" | "codex"

export interface ProfileConfig {
  name: string
  agent: AgentKind
  displayName: string
  previousNames: string[]
}

export interface HostConfig {
  schema: number
  url: string
  origins: string[]
  profiles: ProfileConfig[]
}

export interface KeysFile {
  schema: number
  keys: Record<string, string>
}

export interface SyncGroupState {
  schema: number
  hostId: string | null
  group: string | null
  syncServer: string | null
}

export interface SyncMember {
  hostId: string
  name: string
  address: string
}

export interface SyncMembersFile {
  schema: number
  members: Record<string, SyncMember[]>
}

export interface SyncDocRecord {
  schema: number
  etag: string
  data: Record<string, unknown>
  updatedAt: number
}

export interface DetectedAgent {
  kind: AgentKind
  path: string
  version: string | null
}
