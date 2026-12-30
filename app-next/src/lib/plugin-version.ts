/**
 * The oldest Gots plugin the app works with, and whether a bot's plugin is older. Today's app keeps
 * the same floor (`app/src/lib/plugin-version.ts`), so a bot reads as out of date in both apps at
 * once; raise both together. Import-free but for its sibling, so a unit test reads it.
 */
import { compareVersions } from "./version-compare.ts"

export const MIN_PLUGIN_VERSION = "0.141.0"

/**
 * Whether a plugin version is older than the app needs; an unknown or unreadable one isn't. Only its
 * three numbers count, so a prerelease of the floor (`0.141.0-rc.1`) has what the floor has, as
 * today's app judges it. A host that names a runtime is a Gots CLI host, which runs no Gots plugin
 * and updates with `gots update`: the version it reports is the CLI's, so the plugin's floor says
 * nothing about it and no version reads as out of date.
 */
export function pluginOutdated(version: string | undefined, runtime?: string) {
  if (runtime || !version) return false
  return compareVersions(version.trim().replace(/-.*$/, ""), MIN_PLUGIN_VERSION) === -1
}
