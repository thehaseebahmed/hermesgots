/**
 * What a bot's Gots plugin says it can do, plus the plugin request helpers and the hook that follows
 * change frames. The `/info` fetch and its shared types live in `plugin-info-core.ts`, so the host
 * stream can ask for features without importing the hook that watches the stream.
 */
import { useEffect, useState } from "react"

import { NO_PROFILES, SETTINGS_KINDS, useHostChanges } from "@/lib/host-stream"
import {
  PluginRefused,
  forgetPluginInfo,
  hostProfileOf,
  pluginInfo,
  type HostConnection,
  type PluginInfo,
} from "@/lib/plugin-info-core"
import { pluginRequest, readRefusal, type PluginRequestOptions } from "@/lib/plugin-request"
import { onReconnect } from "@/lib/reach"
import { useAllProfiles } from "@/lib/shared-records"

export {
  PluginRefused,
  forgetPluginInfo,
  hasFeature,
  hostProfileOf,
  hostSpeaks,
  pluginFeatures,
  pluginInfo,
  updateTarget,
} from "@/lib/plugin-info-core"
export type { HostConnection, HostRuntime, PluginInfo } from "@/lib/plugin-info-core"

/**
 * The plugin's answer for a page that draws from it: undefined while it's asked, null when the
 * host didn't answer. A `settings` frame drops the kept answer and asks again at once.
 */
export function usePluginInfo(host: HostConnection | undefined): PluginInfo | null | undefined {
  const baseUrl = host?.baseUrl
  const apiKey = host?.apiKey
  const profiles = useAllProfiles()
  const profile = hostProfileOf(profiles, host)
  const [answer, setAnswer] = useState<{ key: string; info: PluginInfo | null }>()
  const [round, setRound] = useState(0)
  const key = `${baseUrl}\n${apiKey}`
  // This device's network coming back is what makes the capabilities worth asking again: the page
  // drew them from a copy while it was gone. A settings frame is the other reason to ask again.
  const [back, setBack] = useState(0)
  useEffect(() => onReconnect(() => setBack((n) => n + 1)), [])
  useHostChanges(profile ? [profile] : NO_PROFILES, SETTINGS_KINDS, () => {
    if (baseUrl !== undefined && apiKey !== undefined) forgetPluginInfo({ baseUrl, apiKey })
    setRound((n) => n + 1)
  })
  useEffect(() => {
    if (baseUrl === undefined || apiKey === undefined) return
    let gone = false
    void pluginInfo({ baseUrl, apiKey }).then((info) => {
      if (!gone) setAnswer({ key: `${baseUrl}\n${apiKey}`, info: info ?? null })
    })
    return () => {
      gone = true
    }
    // `back` is the reconnect and `round` a settings frame: the read is made again because the
    // answer may have moved.
  }, [baseUrl, apiKey, back, round])
  return answer?.key === key ? answer.info : undefined
}

/**
 * A request to a bot's plugin with the key and a timeout, its answer as it came. Throws
 * `PluginRefused`, with the plugin's own words where it gave some, on a status that isn't ok.
 */
export async function pluginFetch(
  host: HostConnection,
  path: string,
  options: PluginRequestOptions = {},
): Promise<Response> {
  const response = await pluginRequest(host, path, options)
  if (!response.ok) {
    const { message, code, syncServer } = await readRefusal(response)
    throw new PluginRefused(
      message ?? `The host answered ${response.status}.`,
      response.status,
      code,
      syncServer,
    )
  }
  return response
}

/** Plain JSON to and from a bot's plugin, with the key and a timeout. Throws on a status that isn't ok. */
export async function pluginCall<T = unknown>(
  host: HostConnection,
  path: string,
  {
    body,
    ...options
  }: Omit<PluginRequestOptions, "type" | "body"> & { body?: unknown } = {},
): Promise<T> {
  const response = await pluginFetch(host, path, {
    ...options,
    ...(body === undefined ? {} : { body: JSON.stringify(body), type: "application/json" }),
  })
  return (await response.json().catch(() => ({}))) as T
}

/** A file's bytes from a bot's plugin, read with the key. */
export async function pluginBlob(host: HostConnection, path: string, signal?: AbortSignal) {
  return (await pluginFetch(host, path, { signal })).blob()
}

/** Bytes sent to a bot's plugin as they are, with the key; its JSON answer back. */
export async function pluginUpload<T = unknown>(
  host: HostConnection,
  path: string,
  file: Blob,
  signal?: AbortSignal,
): Promise<T> {
  const response = await pluginFetch(host, path, {
    body: file,
    type: file.type || "application/octet-stream",
    signal,
  })
  return (await response.json().catch(() => ({}))) as T
}

/** The routes of one of the plugin's lists: `/meetings`, `/meetings/<id>`, `/meetings/<id>/retry`. */
export const listRoutes =
  (list: string) =>
  (id = "", route = "") =>
    `/${list}${id ? `/${encodeURIComponent(id)}` : ""}${route}`

/** The item a host's answer has to carry. */
export function mustBe<T>(item: T | undefined | null): T {
  if (!item) throw new PluginRefused("The host's answer couldn't be read.", 502)
  return item
}

/** A removal where an item the host no longer has counts as done. */
export async function goneIsDone(remove: () => Promise<unknown>) {
  try {
    await remove()
  } catch (error) {
    if (error instanceof PluginRefused && error.status === 404) return
    throw error
  }
}
