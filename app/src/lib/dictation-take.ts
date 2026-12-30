/**
 * A take the Bubble kept for History: the row the app posts to its bot's host. Import-free so the
 * unit tier pins the shape the plugin's `dictations.record` reads.
 */

/** What the phone hands over for a take whose words found no field. */
export interface KeptTake {
  id: string
  at: number
  profileId: string
  text: string
  heard?: string
  ms: number
  level?: string
  cleaned?: boolean
  provider?: string
  model?: string
}

/** What a take that finished in the app's own composer hands over for its History row. */
export interface ComposerTake {
  id: string
  /** When the words were said, on this device's clock. */
  at: number
  profileId: string
  /** The words that landed: the cleanup reply where it answered, else the words as heard. */
  text: string
  /** The words heard before cleanup; empty where nothing kept them apart. */
  heard: string
  ms: number
  /** Whether the phone's Smart model answered this take: cleanup ran, even if it changed nothing. */
  smart?: boolean
  /** The level a host tidied the take at, where a host heard it. */
  level?: string
  /** Whether that cleanup changed the words. */
  cleaned?: boolean
  provider?: string
  model?: string
}

/** One dictation row as a host's `/dictations` answers it. */
export interface HostDictation {
  id: string
  text: string
  heard?: string
  level?: string
  cleaned?: boolean
  provider?: string
  model?: string
  words: number
  ms: number
  at: number
  seenAt: number
}

/** The words in a take: whitespace splits, so a hyphenated word is one. */
export function countWords(text: string): number {
  const trimmed = text.trim()
  return trimmed ? trimmed.split(/\s+/).length : 0
}

/** The levels a take may be cleaned at, weakest first — the host's own names. */
const LEVELS = new Set(["none", "light", "medium", "high", "smart"])

/** A cleanup field only when the phone named a value this app knows. */
function named(value: unknown, bound = 60): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, bound) : undefined
}

/**
 * The take as the plugin's `dictations.record` reads it: its words, who heard them, and what
 * tidied them. A blank take is nothing to post, and an empty cleanup field is left out rather than
 * sent as an empty name.
 */
export function dictationBody(take: KeptTake) {
  const text = take.text.trim()
  if (!text) return null
  const heard = take.heard?.trim()
  const level = LEVELS.has(take.level ?? "") ? take.level : undefined
  const provider = named(take.provider)
  const model = named(take.model)
  return {
    id: take.id,
    text,
    ...(heard ? { heard } : {}),
    ...(level ? { level } : {}),
    ...(typeof take.cleaned === "boolean" ? { cleaned: take.cleaned } : {}),
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    words: countWords(text),
    ms: Math.max(0, Math.round(take.ms)),
    at: Math.max(0, Math.round(take.at)),
  }
}

/**
 * A take that finished in the app's own composer, as the row its bot's host keeps. The phone's Smart
 * model is what tidied a take it answered, so the row names `smart` even where the reply repeats the
 * words it was given: History says cleanup ran, and `cleaned` says whether the words moved. A host's
 * level stands in where a host heard the take instead. Null when nothing was heard: no words, no row.
 */
export function composerTake(take: ComposerTake): KeptTake | null {
  const text = take.text.trim()
  if (!text) return null
  const heard = take.heard.trim()
  const smart = take.smart === true
  const level = smart ? "smart" : take.level
  // A host answers whether its own cleanup changed the words; the phone's model leaves the words
  // where its reply is the words it was given.
  const cleaned = smart ? (heard ? text !== heard : false) : take.cleaned
  return {
    id: take.id,
    at: take.at,
    profileId: take.profileId,
    text,
    ...(heard ? { heard } : {}),
    ms: Math.max(0, Math.round(take.ms)),
    ...(level ? { level } : {}),
    ...(typeof cleaned === "boolean" ? { cleaned } : {}),
    ...(take.provider ? { provider: take.provider } : {}),
    ...(take.model ? { model: take.model } : {}),
  }
}

/** One row as the host's list answers it, or null where the answer isn't a row this app can draw. */
export function readHostDictation(raw: unknown): HostDictation | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  if (typeof row.id !== "string" || !row.id || typeof row.text !== "string") return null
  const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0)
  const heard = named(row.heard, 20_000)
  const provider = named(row.provider)
  const model = named(row.model)
  const level = LEVELS.has(String(row.level ?? "")) ? String(row.level) : undefined
  return {
    id: row.id,
    text: row.text,
    ...(heard ? { heard } : {}),
    ...(level ? { level } : {}),
    ...(row.cleaned === true ? { cleaned: true } : {}),
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    words: num(row.words),
    ms: num(row.ms),
    at: num(row.at),
    seenAt: num(row.seenAt ?? row.seen_at),
  }
}
