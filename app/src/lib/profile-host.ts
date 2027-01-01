/**
 * What the bot profile reads and writes on the bot's host through its Gots plugin: its three files
 * (`profile-files`), its model and fallbacks (`model`, `fallbacks`), the browser sessions it opened
 * (`browser/sessions`) and deleting its Hermes profile (`profiles/<name>`). The routes are in
 * `app/src/lib/hermes.ts`, each behind the feature the plugin advertises for it.
 */
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { readAnswer } from "@/lib/host-answers"
import { readModels, type ModelMenu } from "@/chat-next/api"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"
import type { ModelChoice } from "@/lib/db"

/** Deleting a profile waits out Hermes's gateway settle and the directory's removal. */
const PROFILE_WRITE_TIMEOUT_MS = 30_000

/** The ids the plugin keeps the three files under, in the order the profile draws them. */
export const PROFILE_FILE_IDS = ["soul", "user", "memory"] as const
export type ProfileFileId = (typeof PROFILE_FILE_IDS)[number]

export interface ProfileFile {
  id: string
  /** Where it stands under the bot's home, as the host spells it. */
  path: string
  text: string
  /** When it last changed, in milliseconds, or null where it has never been written. */
  modified: number | null
}

function filesOf(body: unknown): ProfileFile[] {
  const files = (body as { files?: unknown } | null)?.files
  if (!Array.isArray(files)) return []
  return files.flatMap((one: Record<string, unknown>) =>
    one && typeof one.id === "string" && typeof one.text === "string"
      ? [
          {
            id: one.id,
            path: typeof one.path === "string" ? one.path : "",
            text: one.text,
            modified: typeof one.modified === "number" ? one.modified : null,
          },
        ]
      : [],
  )
}

/** All three files, in one read, so a tile and the editor it opens agree. */
export async function readProfileFiles(host: HostConnection, signal?: AbortSignal) {
  return filesOf(await pluginCall(host, "/profile-files", { signal }))
}

/** Writes one file whole, answering with all three as they now stand. */
export async function writeProfileFile(host: HostConnection, id: string, text: string) {
  return filesOf(
    await pluginCall(host, "/profile-files", {
      body: { id, text },
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    }),
  )
}

/** Removes one file, answering with all three: its tile then reads as never written. */
export async function removeProfileFile(host: HostConnection, id: string) {
  return filesOf(
    await pluginCall(host, "/profile-files/remove", {
      body: { id },
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    }),
  )
}

/** Picks as the host records them: both halves named, or left out. */
function picks(value: unknown): ModelChoice[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    const { provider, model } = (entry ?? {}) as { provider?: unknown; model?: unknown }
    return typeof provider === "string" && typeof model === "string" && provider && model
      ? [{ provider: provider.trim(), model: model.trim() }]
      : []
  })
}

/** Makes a model the bot's own in its host's config, which every chat without a pick then runs on. */
export async function setHostModel(
  host: HostConnection,
  choice: ModelChoice,
): Promise<ModelChoice> {
  const answer = await pluginCall<{ provider?: unknown; model?: unknown }>(host, "/model", {
    body: choice,
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return {
    provider:
      typeof answer.provider === "string" && answer.provider ? answer.provider : choice.provider,
    model: typeof answer.model === "string" && answer.model ? answer.model : choice.model,
  }
}

/** The models the host falls back to after the bot's own, in the order it tries them. */
export async function readFallbacks(host: HostConnection, signal?: AbortSignal) {
  return picks(
    (await pluginCall<{ fallbacks?: unknown }>(host, "/fallbacks", { signal })).fallbacks,
  )
}

/**
 * The bot's model menu from its host (`/api/model/options`, Hermes's own route), kept on the device
 * so the profile's Model row opens from the last answer while the host is asked again.
 */
export async function readModelMenu(
  host: HostConnection,
  { refresh = false, signal }: { refresh?: boolean; signal?: AbortSignal } = {},
) {
  return readAnswer<ModelMenu>(
    host.baseUrl,
    "model",
    "menu",
    () => readModels({ server: host.baseUrl, key: host.apiKey ?? "" }, { refresh, signal }),
    { ask: "user" },
  )
}

/** Makes `fallbacks` the bot's chain, in order; an empty list clears it. Answers with what it holds. */
export async function saveFallbacks(host: HostConnection, fallbacks: ModelChoice[]) {
  const answer = await pluginCall<{ fallbacks?: unknown }>(host, "/fallbacks", {
    body: { fallbacks },
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return picks(answer.fallbacks)
}

/**
 * The model the bot's subagents run on, or none where they run on the bot's own. Custom is a
 * delegation the config file points at an endpoint of its own, which a pick here would replace.
 */
export async function readDelegation(host: HostConnection, signal?: AbortSignal) {
  const answer = await pluginCall<{ delegation?: unknown; custom?: unknown }>(host, "/delegation", {
    signal,
  })
  return { pick: picks([answer.delegation])[0], custom: answer.custom === true }
}

/** Makes `pick` the subagents' model; none clears it, so they run on the bot's own. */
export async function saveDelegation(host: HostConnection, pick: ModelChoice | undefined) {
  const answer = await pluginCall<{ delegation?: unknown }>(host, "/delegation", {
    body: { delegation: pick ?? null },
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return picks([answer.delegation])[0]
}

export interface BrowserSession {
  id: string
  /** When it opened, as the host writes it. */
  at: string
  url: string
  title: string
  /** The plugin's own browser, or the reader's Chrome through the bridge. */
  browser: "builtin" | "chrome"
}

/** One row each time the bot asked for a browser, newest first. */
export async function readBrowserSessions(host: HostConnection, signal?: AbortSignal) {
  const { sessions } = await pluginCall<{ sessions?: unknown }>(host, "/browser/sessions", {
    signal,
  })
  return (Array.isArray(sessions) ? sessions : []).flatMap(
    (raw: Record<string, unknown>): BrowserSession[] =>
      raw && typeof raw.id === "string"
        ? [
            {
              id: raw.id,
              at: typeof raw.at === "string" ? raw.at : "",
              url: typeof raw.url === "string" ? raw.url : "",
              title: typeof raw.title === "string" ? raw.title : "",
              browser:
                raw.browser === "webbridge" || raw.browser === "browse" ? "chrome" : "builtin",
            },
          ]
        : [],
  )
}

/** Closes the tab a session opened; the row is forgotten even where the page had already gone. */
export async function closeBrowserSession(host: HostConnection, id: string) {
  const { closed } = await pluginCall<{ closed?: unknown }>(host, "/browser/sessions/close", {
    body: { id },
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return { closed: closed === true }
}

/** Deletes a named Hermes profile and its data on the host (`plugin/profiles.py`). */
export async function deleteHostProfile(host: HostConnection, name: string) {
  return pluginCall<{ settlement_pending?: boolean }>(
    host,
    `/profiles/${encodeURIComponent(name)}`,
    { method: "DELETE", signal: AbortSignal.timeout(PROFILE_WRITE_TIMEOUT_MS) },
  )
}
