import { useEffect, useMemo, useState } from "react"

import { updateProfile, type Profile } from "@/lib/db"
import {
  checkHealth,
  isDefaultProfile,
  type HermesConfig,
  profileBaseUrl,
  profileSlugOf,
  renameHostProfile,
} from "@/lib/hermes"
import { hostOriginUrl, serverRoot } from "@/lib/host-url"
import { deviceHasNoNetwork, onReconnect } from "@/lib/reach"
import { syncNow } from "@/lib/sync"

/** How long a host gets to answer before its bot reads as offline. */
const HEALTH_TIMEOUT_MS = 6000
const NO_HOSTS: Record<string, boolean> = {}

export { hostLabel } from "@/lib/host-url"

/**
 * Whether each bot's host answers: undefined while it's being asked, then true or false. Each host
 * is asked once per list, through its first bot's address and key, however many profiles it has.
 *
 * A device with no network asks none of them and settles nothing: a host that was never asked is not
 * a host that isn't answering, and a bot named offline for a plane's sake is a lie about its host. The
 * probe is made again the moment the network is back.
 */
export function useHostAnswers(bots: Profile[]) {
  const asks = new Map<string, HermesConfig>()
  for (const bot of bots) {
    const host = hostOriginUrl(bot.baseUrl)
    if (!asks.has(host)) asks.set(host, { baseUrl: bot.baseUrl, apiKey: bot.apiKey })
  }
  // The list's identity changes on every read; the hosts, addresses and keys are what is asked.
  const key = JSON.stringify([...asks])
  const [answers, setAnswers] = useState<{ key: string; byHost: Record<string, boolean> }>()
  const [back, setBack] = useState(0)
  useEffect(() => onReconnect(() => setBack((n) => n + 1)), [])
  useEffect(() => {
    if (deviceHasNoNetwork()) return
    const controller = new AbortController()
    const settle = (host: string, ok: boolean) => {
      if (controller.signal.aborted) return
      setAnswers((a) => ({ key, byHost: { ...(a?.key === key ? a.byHost : {}), [host]: ok } }))
    }
    for (const [host, config] of JSON.parse(key) as [string, HermesConfig][]) {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(HEALTH_TIMEOUT_MS)])
      checkHealth(config, signal).then(
        () => settle(host, true),
        () => settle(host, false),
      )
    }
    return () => controller.abort()
  }, [key, back])
  // Answers from an earlier list are dropped, so a bot never shows its old host's answer.
  const byHost = answers?.key === key ? answers.byHost : NO_HOSTS
  return useMemo(
    () =>
      Object.fromEntries(bots.map((bot) => [bot.id, byHost[hostOriginUrl(bot.baseUrl)]])) as Record<
        string,
        boolean | undefined
      >,
    [bots, byHost],
  )
}

/**
 * Renames a bot on its host, which owns the name: `default` keeps its slug and takes a display
 * name; any other profile is renamed, so its address moves. A Gots CLI profile keeps its own name,
 * which is the address its sessions and keys live at, and takes the display name alone (ADR 0348),
 * so the answer names the same profile that was asked for.
 */
export async function renameBot(profile: Profile, name: string) {
  const slug = profileSlugOf(profile)
  const renamed = await renameHostProfile(profile, { name: slug, newName: name })
  if (isDefaultProfile(profile) || renamed.name === slug) {
    await updateProfile(profile.id, { name: renamed.display_name || name })
  } else {
    const baseUrl = renamed.base_url
      ? `${serverRoot(renamed.base_url)}/v1`
      : profileBaseUrl(profile.baseUrl, renamed.name)
    await updateProfile(profile.id, {
      name: renamed.display_name || renamed.name,
      baseUrl,
      hermesProfile: renamed.name,
    })
  }
  await syncNow()
}
