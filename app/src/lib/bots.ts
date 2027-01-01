import { useEffect, useMemo, useRef, useState } from "react"

import { updateProfile, type Profile } from "@/lib/db"
import {
  checkBot,
  isDefaultProfile,
  type HermesConfig,
  profileBaseUrl,
  profileSlugOf,
  renameHostProfile,
} from "@/lib/hermes"
import { hostOriginUrl, serverRoot } from "@/lib/host-url"
import { deviceHasNoNetwork, onReconnect, reachFor, subscribeReach } from "@/lib/reach"
import { syncNow } from "@/lib/sync"

/** How long a host gets to answer before its bot reads as offline. */
const HEALTH_TIMEOUT_MS = 6000
/** How long after a failed probe the host is asked again, doubling to the cap. */
export const HOST_RETRY_MS = 2_000
export const HOST_RETRY_MAX_MS = 30_000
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
  const misses = useRef(0)
  useEffect(() => onReconnect(() => setBack((n) => n + 1)), [])
  useEffect(() => {
    if (deviceHasNoNetwork()) return
    const controller = new AbortController()
    const configs = JSON.parse(key) as [string, HermesConfig][]
    let pending = configs.length
    let failed = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const settle = (host: string, ok: boolean) => {
      if (controller.signal.aborted) return
      setAnswers((a) => ({ key, byHost: { ...(a?.key === key ? a.byHost : {}), [host]: ok } }))
    }
    const done = () => {
      pending -= 1
      if (pending > 0 || controller.signal.aborted) return
      if (!failed) {
        misses.current = 0
        return
      }
      misses.current += 1
      const wait = Math.min(
        HOST_RETRY_MAX_MS,
        HOST_RETRY_MS * 2 ** Math.min(misses.current - 1, 4),
      )
      timer = setTimeout(() => setBack((n) => n + 1), wait)
    }
    for (const [host, config] of configs) {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(HEALTH_TIMEOUT_MS)])
      checkBot(config, signal).then(
        () => {
          settle(host, true)
          done()
        },
        () => {
          failed += 1
          settle(host, false)
          done()
        },
      )
    }
    // Any answer from the host clears its away mark; a failed probe then asks it again at once.
    const stopReach = subscribeReach(() => {
      if (controller.signal.aborted) return
      if (configs.some(([, config]) => reachFor(config) === "online")) setBack((n) => n + 1)
    })
    return () => {
      controller.abort()
      stopReach()
      if (timer) clearTimeout(timer)
    }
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
