/** What a bot's host answers for Search (`plugin/search.py`): the words, found inside its things. */
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"

export const SEARCH_FEATURE = "search"

export type HostHitKind = "chat" | "meeting" | "research" | "shelf"
const KINDS: HostHitKind[] = ["chat", "meeting", "research", "shelf"]

const textOf = (v: unknown) => (typeof v === "string" ? v.trim() : "")
const numberOf = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined)
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const objectOf = (v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined

export interface HostLine {
  mine: boolean
  text: string
}

export interface HostHit {
  kind: HostHitKind
  /** The session a chat began as, else the thing's own id. */
  id: string
  title: string
  at: number
  /** How many places in it hold the words. */
  count: number
  /** The newest of them, cut to a passage. */
  text: string
  /** Whether you said it; unset where nobody did. */
  mine?: boolean
  before?: HostLine
  after?: HostLine
  /** Where in a meeting it was said, in seconds. */
  second?: number
}

function lineOf(raw: unknown): HostLine | undefined {
  const line = objectOf(raw)
  const text = textOf(line?.text)
  return text ? { mine: line?.by === "you", text } : undefined
}

export function hitsIn(body: unknown): HostHit[] {
  return listOf(objectOf(body)?.hits).flatMap((raw) => {
    const hit = objectOf(raw)
    const kind = KINDS.find((one) => one === hit?.kind)
    const id = textOf(hit?.id)
    const text = textOf(hit?.text)
    if (!hit || !kind || !id || !text) return []
    const second = numberOf(hit.second)
    return [
      {
        kind,
        id,
        title: textOf(hit.title),
        at: numberOf(hit.at) ?? 0,
        count: numberOf(hit.count) ?? 1,
        text,
        ...(kind === "chat" ? { mine: hit.by === "you" } : {}),
        before: lineOf(hit.before),
        after: lineOf(hit.after),
        ...(second === undefined ? {} : { second }),
      },
    ]
  })
}

export async function searchInside(host: HostConnection, words: string, signal: AbortSignal) {
  const body = await pluginCall(host, `/search?q=${encodeURIComponent(words)}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
  })
  // A kind the host couldn't read is named in `missed`, and one that holds more than it answered in
  // `cut`.
  const { missed, cut } = objectOf(body) ?? {}
  return {
    hits: hitsIn(body),
    missed: listOf(missed).length > 0,
    cut: KINDS.filter((kind) => listOf(cut).includes(kind)),
  }
}
