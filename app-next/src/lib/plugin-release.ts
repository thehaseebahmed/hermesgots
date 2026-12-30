/**
 * The newest Gots a host can update to. A Hermes host updates the plugin with
 * `hermes plugins update gots`, a `git pull` of the branch it was installed from, `main` of the
 * public repo, so the `version:` `plugin.yaml` carries there is the one an update lands. A Gots CLI
 * host (it names its runtime) updates with `gots update`, which installs `@hermesgots/cli`, so
 * `cli/package.json` on `main` names the version that lands — the release workflow keeps that
 * manifest, the `cli-v<version>` tag and `CLI_VERSION` equal. Asked once an hour; a miss is asked
 * again next time.
 */
import { useEffect, useState } from "react"

import { READ_TIMEOUT_MS } from "./freshness.ts"
import type { HostRuntime } from "./plugin-info.ts"
import { compareVersions } from "./version-compare.ts"

export const PLUGIN_MANIFEST_URL =
  "https://raw.githubusercontent.com/thehaseebahmed/hermesgots/main/plugin/plugin.yaml"

export const CLI_MANIFEST_URL =
  "https://raw.githubusercontent.com/thehaseebahmed/hermesgots/main/cli/package.json"

const KEPT_MS = 60 * 60_000

/** The `version:` a plugin manifest names, or undefined where it names none. */
export function manifestVersion(text: string): string | undefined {
  return /^version:\s*["']?([^"'\s#]+)/m.exec(text)?.[1]
}

/** The `version` a package manifest names, or undefined where it names none or isn't one. */
export function packageVersion(text: string): string | undefined {
  try {
    const parsed = JSON.parse(text) as { version?: unknown }
    const version = typeof parsed.version === "string" ? parsed.version.trim() : ""
    return version || undefined
  } catch {
    return undefined
  }
}

/** Whether `latest` is newer than the version a host runs; unknown either side is no. */
export function updateAvailable(running: string | undefined, latest: string | undefined) {
  if (!running || !latest) return false
  return compareVersions(latest, running.trim()) === 1
}

const kept = new Map<string, { at: number; version: Promise<string | undefined> }>()

/** One manifest's newest version, kept for the hour; a miss is not kept. */
function newest(url: string, read: (text: string) => string | undefined) {
  const held = kept.get(url)
  if (held && Date.now() - held.at < KEPT_MS) return held.version
  const version = fetch(url, { signal: AbortSignal.timeout(READ_TIMEOUT_MS) })
    .then((response) => (response.ok ? response.text() : ""))
    .then(read)
    .catch(() => undefined)
    .then((found) => {
      if (!found && kept.get(url)?.version === version) kept.delete(url)
      return found
    })
  kept.set(url, { at: Date.now(), version })
  return version
}

/** The newest published plugin version. */
export function latestPluginVersion(): Promise<string | undefined> {
  return newest(PLUGIN_MANIFEST_URL, manifestVersion)
}

/** The newest published Gots CLI version. */
export function latestCliVersion(): Promise<string | undefined> {
  return newest(CLI_MANIFEST_URL, packageVersion)
}

/** The newest version this host can update to: the CLI's on a host that names a runtime, else the plugin's. */
export function latestHostVersion(runtime: HostRuntime | undefined): Promise<string | undefined> {
  return runtime ? latestCliVersion() : latestPluginVersion()
}

/**
 * The newest version the host can update to, or undefined until (or unless) it is read. Asked only
 * once the host has named its own `running` version, since there is nothing to compare it with before.
 */
export function useLatestHostVersion(runtime: HostRuntime | undefined, running: string | undefined) {
  const [latest, setLatest] = useState<string>()
  const known = Boolean(running)
  useEffect(() => {
    if (!known) return
    let gone = false
    void latestHostVersion(runtime).then((found) => !gone && setLatest(found))
    return () => {
      gone = true
    }
  }, [known, runtime])
  return latest
}
