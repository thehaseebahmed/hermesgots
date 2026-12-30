/**
 * Pure rules for managing Hermes profiles from Gots: which profile slug a bot represents, how its
 * URL moves on create or rename, and which bot stands for each host when creating a new profile.
 * Import-free but for pure siblings, so `scripts/test-bot-profiles.mjs` runs it directly.
 */
import { groupByHost, hostOriginUrl } from "./host-peers-pure.ts"
import { multiplexedProfile } from "./host-url.ts"

/** Plugin feature names advertised by `plugin/profiles.py` in `/api/plugins/gots/info`. */
export const PROFILE_FEATURES = {
  create: "profiles_create",
  rename: "profiles_rename",
  delete: "profiles_delete",
} as const

export interface ProfileBotRef {
  id: string
  name: string
  baseUrl: string
  apiKey: string
  hostId?: string
  hermesProfile?: string
  disabled?: boolean
}

/** The canonical Hermes profile name a bot points at: its registry profile, its `/p/<name>` path, or `default`. */
export function profileSlugOf(bot: Pick<ProfileBotRef, "baseUrl" | "hermesProfile">): string {
  const fromRegistry = typeof bot.hermesProfile === "string" ? bot.hermesProfile.trim() : ""
  if (fromRegistry) return fromRegistry
  return multiplexedProfile(bot.baseUrl) ?? "default"
}

/** True when the bot is the host's built-in `default` profile (~/.hermes). */
export function isDefaultProfile(bot: Pick<ProfileBotRef, "baseUrl" | "hermesProfile">): boolean {
  return profileSlugOf(bot).toLowerCase() === "default"
}

/** API base URL (`/v1`) for a profile served on the same host as `hostBaseUrl`. */
export function profileBaseUrl(hostBaseUrl: string, slug: string): string {
  const root = hostOriginUrl(hostBaseUrl)
  const clean = slug.trim().toLowerCase()
  return clean === "default" ? `${root}/v1` : `${root}/p/${encodeURIComponent(clean)}/v1`
}

/**
 * One representative bot per distinct Hermes host, preferring the host's `default` profile when
 * present so host-level actions (like creating a new profile) target the root listener first.
 */
export function hostRepresentatives<T extends ProfileBotRef>(bots: readonly T[]): T[] {
  const usable = bots.filter((bot) => !bot.disabled && bot.baseUrl?.trim() && bot.apiKey?.trim())
  return groupByHost(usable, { includeDisabled: false }).map(
    (group) => group.bots.find((bot) => isDefaultProfile(bot)) ?? group.bots[0],
  )
}
