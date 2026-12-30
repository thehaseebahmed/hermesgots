import { MIN_PLUGIN_VERSION } from "./plugin-version.ts"
import { versionParts } from "./version-compare.ts"

/** This build: `<package version> · <short commit>`. */
export const APP_VERSION = __APP_VERSION__

/** Whether a plugin version is older than the app needs; an unknown or unreadable one isn't. */
export function pluginOutdated(version: string | undefined) {
  const have = version ? versionParts(version) : null
  const need = versionParts(MIN_PLUGIN_VERSION)
  if (!have || !need) return false
  for (let i = 0; i < 3; i++) {
    if (have[i] !== need[i]) return have[i] < need[i]
  }
  return false
}
