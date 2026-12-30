import { useEffect, useState } from "react"

import { connectionKey } from "@/lib/connection"
import { db, updateProfile, type ModelChoice, type Profile } from "@/lib/db"
import { getModelInfo, getPluginFeatures, setHostModel, type ModelInfo } from "@/lib/hermes"
import { samePick } from "@/lib/model-pick"

const FRESH_MS = 60_000
// A refresh probes every endpoint on the host, so a server whose endpoint stays empty isn't asked
// again on every open.
const REFRESH_MS = 10 * 60_000
const refreshed = new Map<string, number>()
const cache = new Map<string, { at: number; info: Promise<ModelInfo | null> }>()
const listeners = new Set<() => void>()

type Server = Pick<Profile, "baseUrl" | "apiKey">

function forget(profile: Server) {
  cache.delete(connectionKey(profile))
  for (const listener of listeners) listener()
}

/**
 * Makes `choice` the bot's default model. Where the plugin can, that's the host's main model, so
 * Hermes's other surfaces and its dashboard run it too and the bot keeps no default of its own;
 * otherwise it stays the bot's own. Throws with Hermes's reason when the host refuses it.
 */
export async function setDefaultModel(profile: Profile, choice: ModelChoice | undefined) {
  if (choice) {
    const features = await getPluginFeatures(profile).catch((): string[] => [])
    if (features.includes("host_model")) {
      await setHostModel(profile, choice)
      forget(profile)
      choice = undefined
    }
  }
  await updateProfile(profile.id, { modelChoice: choice })
}

/**
 * Hermes lists a custom endpoint's models (an OpenRouter added under `custom_providers`, say) only
 * once it has probed that endpoint, which a plain read does just for the current provider. So an
 * endpoint that came back empty gets one refresh, after which Hermes's cache serves it.
 */
async function loadModelInfo(server: Server, key: string) {
  const info = await getModelInfo(server)
  if (!info?.unprobed || Date.now() - (refreshed.get(key) ?? 0) < REFRESH_MS) return info
  refreshed.set(key, Date.now())
  return (await getModelInfo(server, { refresh: true })) ?? info
}

/**
 * Remembers the model the host just reported on its bot, so a screen can show it while the host is
 * read again. Written through `updateProfile` so the change syncs, and only when it moved.
 */
async function rememberHostModel(profileId: string | undefined, info: ModelInfo | null) {
  const seen = info?.model ? { provider: info.provider ?? "", model: info.model } : undefined
  if (!seen || !profileId) return
  const saved = await db.profiles.get(profileId)
  if (!saved || samePick(saved.hostModel, seen)) return
  await updateProfile(profileId, { hostModel: seen })
}

/**
 * The host's model behind a bot, from the same cache the pickers read, for the code paths that
 * aren't a screen — the provider a chat's limits are read for, say. One call a minute however many
 * ask: a warm entry answers without the host. It doesn't write the bot's remembered copy: that bumps
 * the bot's clock, and this is a read.
 */
export function modelInfoFor({ baseUrl, apiKey }: Server) {
  const key = connectionKey({ baseUrl, apiKey })
  let entry = cache.get(key)
  if (!entry || Date.now() - entry.at > FRESH_MS) {
    entry = { at: Date.now(), info: loadModelInfo({ baseUrl, apiKey }, key) }
    cache.set(key, entry)
  }
  return entry.info
}

/**
 * Asks the host to read its models again and drops what this connection had cached, so every picker
 * of the bot reads the new answer. A host that refused, or never answered, keeps the cache:
 * dropping it would only make every picker ask again for an answer this one could not get.
 */
export async function refreshModelInfo(profile: Server): Promise<boolean> {
  const info = await getModelInfo(profile, { refresh: true })
  if (!info) return false
  forget(profile)
  // This read just probed every endpoint, so the re-read the forget causes is stamped against
  // probing again: a host whose custom endpoint still comes back empty would otherwise be asked
  // for a second full probe for an answer this one has already been and got.
  refreshed.set(connectionKey(profile), Date.now())
  return true
}

/** The host's model and the models it's configured for, shared by every picker on its server. */
export function useModelInfo(profile?: (Server & { id?: string }) | null) {
  const baseUrl = profile?.baseUrl ?? ""
  const apiKey = profile?.apiKey ?? ""
  const profileId = profile?.id
  const key = connectionKey({ baseUrl, apiKey })
  const [state, setState] = useState<{ key: string; info: ModelInfo | null }>()
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const listener = () => setVersion((v) => v + 1)
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }, [])

  useEffect(() => {
    if (!baseUrl) return
    let cancelled = false
    // `modelInfoFor` answers with the entry's read, so the entry is known by the read it holds.
    const read = modelInfoFor({ baseUrl, apiKey })
    void read.then(async (info) => {
      // A read that was still out when a refresh landed answers afterwards with the list the
      // refresh just replaced: the entry it came from is no longer this connection's, so it is
      // not an answer to anything any more — not for the list on screen, and not for the bot's
      // remembered host model.
      if (cancelled || cache.get(key)?.info !== read) return
      setState({ key, info })
      await rememberHostModel(profileId, info)
    })
    return () => {
      cancelled = true
    }
  }, [key, baseUrl, apiKey, version, profileId])

  return state?.key === key ? state.info : undefined
}

/** A model id without its vendor prefix, for a pill: `anthropic/claude-sonnet-4.5` → `claude-sonnet-4.5`. */
export function shortModel(model: string) {
  return model.slice(model.lastIndexOf("/") + 1)
}

/** `provider/model`, or the model alone when the host didn't name its provider. */
export function fullModel({ provider, model }: { provider?: string; model: string }) {
  return provider ? `${provider}/${model}` : model
}

/** The model the host reports behind a bot, as the choice a pick would be. */
export function hostChoice(info: ModelInfo | null | undefined): ModelChoice | undefined {
  return info?.model ? { provider: info.provider ?? "", model: info.model } : undefined
}

export function botModel(
  profile: Pick<Profile, "modelChoice" | "hostModel">,
  info?: ModelInfo | null,
): ModelChoice | undefined {
  return profile.modelChoice ?? hostChoice(info) ?? profile.hostModel
}

/**
 * The model a chat's screens name: the pick the composer's picker let through, else the host's own
 * read of the model it runs, else the host model the bot's row keeps, and only then the bot's
 * app-side default — which a turn never names, because its plugin could not write it to the host.
 * Not "the model a chat runs next": a send answers that itself, and this is what the header, the
 * Usage sheet and the limit banner say (ADR 0193).
 */
export function shownModel(
  pick: ModelChoice | undefined,
  profile: Pick<Profile, "modelChoice" | "hostModel"> | null | undefined,
  info?: ModelInfo | null,
): ModelChoice | undefined {
  return (
    pick ?? (profile ? (hostChoice(info) ?? profile.hostModel ?? profile.modelChoice) : undefined)
  )
}
