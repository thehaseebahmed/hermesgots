/**
 * The host's shelf: the plugin's `shelf` routes (`plugin/shelf.py`). One shelf per host, which every
 * bot on it saves to and answers from. The host reads what's saved with the app closed, so the app
 * only lists, saves, asks and changes; an item and an answer are read back as the host writes them.
 */
import type { ShelfAnswer, ShelfItem, ShelfKind, ShelfState } from "@/components/shelf-data"
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { readAnswer } from "@/lib/host-answers"
import { dayWords } from "@/lib/meeting-plan"
import {
  PluginRefused,
  pluginBlob,
  pluginCall,
  pluginUpload,
  type HostConnection,
} from "@/lib/plugin-info"

/** The features each part of Shelf needs from the host's `/info`. */
export const SHELF_FEATURES = {
  /** The place itself: save, read, search, change. */
  shelf: "shelf",
  /** Ask your shelf. */
  ask: "shelf_ask",
} as const

/** An item as the host answers with it. */
export interface HostShelfItem {
  id: string
  bot: string
  saved_by: "you" | "bot"
  how: string
  kind: string
  url: string | null
  file_name: string | null
  source: string
  title: string
  why: string
  take: string
  summary: string
  points: string[]
  tags: string[]
  note: string | null
  minutes: number | null
  state: string
  step: string | null
  error: string | null
  done: boolean
  later_until: number | null
  unread: boolean
  session_id: string | null
  created_at: number
  /** A count in the list, the outline when read on its own. */
  parts: number | { n: number; title: string; minutes: number }[]
  used?: { session_id: string; bot: string; at: number }[]
}

export interface HostShelfAsk {
  id: string
  question: string
  state: "asking" | "ready" | "failed"
  answer: { text: string; used: ShelfAnswer["used"]; searched: number } | null
  error: string | null
}

const KINDS: ShelfKind[] = ["read", "watch", "listen", "notes"]
const STATES: ShelfState[] = ["reading", "ready", "failed", "link"]
const HOWS = ["share", "app", "upload", "chat", "routine"] as const

const path = (id = "", route = "") => `/shelf${id ? `/${encodeURIComponent(id)}` : ""}${route}`

const str = (v: unknown) => (typeof v === "string" ? v : "")

/** A host's bot name in words: its profile name, or this bot's own for the default profile. */
export const saverName = (bot: string, own: string) =>
  !bot || bot === "default" ? own : bot.charAt(0).toUpperCase() + bot.slice(1)

/** An item as the screen draws it, from the host's answer, in words for `now`. */
export function shelfItem(raw: HostShelfItem, now: number, own: string): ShelfItem {
  const kind = KINDS.find((k) => k === raw.kind) ?? "read"
  const state = STATES.find((s) => s === raw.state) ?? "ready"
  const how = HOWS.find((h) => h === raw.how) ?? "app"
  const step = raw.step === "summarising" || raw.step === "reading" ? raw.step : "fetching"
  const fresh = now - raw.created_at < 5 * 60_000
  return {
    id: raw.id,
    bot: raw.bot,
    who: raw.saved_by === "bot" ? "bot" : "you",
    how,
    kind,
    source: str(raw.source),
    url: raw.url ?? undefined,
    file: raw.file_name ?? undefined,
    when: fresh ? "Just now" : dayWords(raw.created_at, now).split(" at ")[0],
    title: str(raw.title) || str(raw.url) || str(raw.file_name) || "Untitled",
    why: str(raw.why),
    take: str(raw.take),
    summary: str(raw.summary),
    points: Array.isArray(raw.points) ? raw.points.filter((p) => typeof p === "string") : [],
    parts: Array.isArray(raw.parts) ? raw.parts : [],
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t) => typeof t === "string") : [],
    note: raw.note ?? undefined,
    minutes: raw.minutes ?? undefined,
    state,
    step: state === "reading" ? step : undefined,
    error: raw.error ?? undefined,
    done: Boolean(raw.done),
    unread: Boolean(raw.unread),
    used: (raw.used ?? []).map((u) => ({
      kind: "chat" as const,
      title: `A chat with ${saverName(u.bot, own)}`,
      when: dayWords(u.at, now).split(" at ")[0],
      session: u.session_id,
      bot: u.bot,
    })),
  }
}

function mustBe<T extends { id: string }>(item: T | undefined) {
  if (!item?.id) throw new PluginRefused("The host's answer couldn't be read.", 502)
  return item
}

/** Everything on the shelf, newest first, and why the host can't read new items if it can't. */
export async function listShelf(host: HostConnection, signal?: AbortSignal) {
  const { value } = await readAnswer(host.baseUrl, "shelf", "list", async () => {
    const answer = await pluginCall<{ items?: HostShelfItem[]; unavailable?: string | null }>(
      host,
      path(),
      { signal },
    )
    return { items: answer.items ?? [], unavailable: answer.unavailable ?? "" }
  })
  return value
}

/** One item with its outline and where it was used. */
export async function readShelfItem(host: HostConnection, id: string, signal?: AbortSignal) {
  const { value } = await readAnswer(host.baseUrl, "shelf", id, async () =>
    mustBe((await pluginCall<{ item?: HostShelfItem }>(host, path(id), { signal })).item),
  )
  return value
}

/** Saves a link or some text for the host to read. The same link twice answers with the first. */
export async function saveToShelf(
  host: HostConnection,
  input: { url?: string; text?: string; title?: string; why?: string; how: "share" | "app" },
) {
  return mustBe(
    (
      await pluginCall<{ item?: HostShelfItem }>(host, path(), {
        body: input,
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      })
    ).item,
  )
}

/** Saves a file as it is, up to the host's 10 MB. */
export async function uploadToShelf(host: HostConnection, file: Blob, name: string, why = "") {
  const query = new URLSearchParams({ name, ...(why ? { why } : {}) })
  const said = await pluginUpload<{ item?: HostShelfItem }>(
    host,
    `${path("upload")}?${query}`,
    file,
    AbortSignal.timeout(120_000),
  )
  return mustBe(said.item)
}

/** Changes what you can change: why, title, summary, tags, done, put off until, or read now. */
export async function changeShelfItem(
  host: HostConnection,
  id: string,
  change: {
    why?: string
    title?: string
    summary?: string
    tags?: string[]
    done?: boolean
    later_until?: number | null
    opened?: boolean
  },
) {
  return mustBe(
    (
      await pluginCall<{ item?: HostShelfItem }>(host, path(id), {
        body: change,
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      })
    ).item,
  )
}

async function step(host: HostConnection, id: string, route: string, body: object = {}) {
  return (
    await pluginCall<{ item?: HostShelfItem }>(host, path(id, route), {
      body,
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    })
  ).item
}

/** Has the host try reading it again. */
export const retryShelfItem = async (host: HostConnection, id: string) =>
  mustBe(await step(host, id, "/retry"))

/** Gives the host the text to read, for a page it couldn't reach. */
export const pasteShelfText = async (host: HostConnection, id: string, text: string) =>
  mustBe(await step(host, id, "/paste", { text }))

/** Keeps only the link, found by its title. */
export const keepShelfLink = async (host: HostConnection, id: string) =>
  mustBe(await step(host, id, "/link"))

/** Takes it off the shelf. One already gone counts as done. */
export async function removeShelfItem(host: HostConnection, id: string) {
  try {
    await step(host, id, "/remove")
  } catch (error) {
    if (error instanceof PluginRefused && error.status === 404) return
    throw error
  }
}

/**
 * An ask as the screen reads it. The host names the part it gave the model, from 0, or none when the
 * item is one part; the screen says it from 1.
 */
function askFrom(raw: unknown): HostShelfAsk {
  const ask = mustBe(raw as HostShelfAsk | undefined)
  if (!ask.answer) return ask
  const used = (ask.answer.used as { part?: unknown }[]).map((u) => ({
    ...(u as ShelfAnswer["used"][number]),
    part: typeof u.part === "number" && u.part >= 0 ? String(u.part + 1) : undefined,
  }))
  return { ...ask, answer: { ...ask.answer, used } }
}

/** Asks the shelf; the host answers in the background, read back with `readShelfAsk`. */
export async function askShelf(host: HostConnection, question: string) {
  return askFrom(
    (
      await pluginCall<{ ask?: HostShelfAsk }>(host, path("ask"), {
        body: { question },
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      })
    ).ask,
  )
}

export async function readShelfAsk(host: HostConnection, id: string, signal?: AbortSignal) {
  return askFrom(
    (
      await pluginCall<{ ask?: HostShelfAsk }>(host, `/shelf/asks/${encodeURIComponent(id)}`, {
        signal,
      })
    ).ask,
  )
}

/**
 * An address the phone's browser can open an uploaded file at without the key: the host signs it
 * for this file alone, for a few minutes.
 */
export async function shelfFileUrl(host: HostConnection, id: string) {
  const answer = await pluginCall<{ url?: unknown }>(host, path(id, "/file/url"), {
    body: {},
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  if (typeof answer.url !== "string" || !/^https?:\/\//.test(answer.url))
    throw new PluginRefused("The host's answer couldn't be read.", 502)
  return answer.url
}

/** An uploaded file's bytes, read with the key. */
export async function readShelfFile(host: HostConnection, id: string) {
  return pluginBlob(host, path(id, "/file"), AbortSignal.timeout(120_000))
}
