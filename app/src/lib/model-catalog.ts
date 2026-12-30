/**
 * What models.dev says about a model: price band, context window, whether it reads images and
 * whether it reasons. The picker asks for it when it opens; it is read once per app run and kept in
 * memory, and a picker that can't reach it still lists every model, with nothing beside them.
 */
import { lastSegment, normalise } from "./model-match.ts"

export const MODELS_DEV_URL = "https://models.dev/api.json"

interface Entry {
  limit?: { context?: unknown }
  modalities?: { input?: unknown }
  reasoning?: unknown
  cost?: { input?: unknown; output?: unknown }
}

export type Catalog = Record<string, { models?: Record<string, Entry> }>

export interface ModelFacts {
  /** models.dev lists the model; an unlisted one has nothing else to show. */
  listed: boolean
  context?: number
  vision?: boolean
  reasoning?: boolean
  /** The price band, 1 to 5. */
  tier?: number
  /** USD per million tokens, blended as 5 × input + output: what Price sorts by. */
  cost?: number
}

/** The upper bound of each price band, in blended USD per million tokens. */
const BANDS = [2, 8, 25, 80]
export const TOP_TIER = BANDS.length + 1

const tierOf = (cost: number) => {
  const band = BANDS.findIndex((max) => cost < max)
  return band === -1 ? TOP_TIER : band + 1
}

function costOf(entry: Entry) {
  const input = entry.cost?.input
  const output = entry.cost?.output
  return typeof input === "number" && typeof output === "number" ? 5 * input + output : undefined
}

function entryIn(models: Record<string, Entry> | undefined, model: string) {
  if (!models) return undefined
  if (models[model]) return models[model]
  const full = normalise(model)
  const short = lastSegment(full)
  for (const [id, entry] of Object.entries(models)) {
    const one = normalise(id)
    if (one === full || lastSegment(one) === short) return entry
  }
  return undefined
}

/** The model's entry: under its own provider first, since Hermes's ids don't always match. */
function entryOf(catalog: Catalog, provider: string, model: string) {
  const own = entryIn(catalog[provider]?.models, model)
  if (own) return own
  for (const one of Object.values(catalog)) {
    const found = entryIn(one?.models, model)
    if (found) return found
  }
  return undefined
}

const cache = new WeakMap<Catalog, Map<string, ModelFacts>>()

export function factsOf(catalog: Catalog | undefined, provider: string, model: string): ModelFacts {
  if (!catalog) return { listed: false }
  let known = cache.get(catalog)
  if (!known) cache.set(catalog, (known = new Map()))
  const key = `${provider}/${model}`
  const kept = known.get(key)
  if (kept) return kept
  const entry = entryOf(catalog, provider, model)
  const context = entry?.limit?.context
  const input = entry?.modalities?.input
  const cost = entry ? costOf(entry) : undefined
  const facts: ModelFacts = entry
    ? {
        listed: true,
        context: typeof context === "number" && context > 0 ? context : undefined,
        vision: Array.isArray(input) ? input.includes("image") : undefined,
        reasoning: typeof entry.reasoning === "boolean" ? entry.reasoning : undefined,
        tier: cost === undefined ? undefined : tierOf(cost),
        cost,
      }
    : { listed: false }
  known.set(key, facts)
  return facts
}

/** A context window as a row says it: "1M", "200k". */
export function contextWords(tokens: number | undefined) {
  if (!tokens) return ""
  if (tokens >= 1_000_000) return `${+(tokens / 1_000_000).toFixed(1)}M`
  return `${Math.round(tokens / 1000)}k`
}

const isCatalog = (data: unknown): data is Catalog =>
  typeof data === "object" && data !== null && !Array.isArray(data) && Object.keys(data).length > 0

let read: Promise<Catalog | undefined> | undefined

/** models.dev's catalog, once per app run; undefined when it can't be reached (asked again later). */
export function loadCatalog(): Promise<Catalog | undefined> {
  read ??= fetch(MODELS_DEV_URL)
    .then((response) => (response.ok ? response.json() : undefined))
    .then((data: unknown) => (isCatalog(data) ? data : undefined))
    .catch(() => undefined)
    .then((catalog) => {
      if (!catalog) read = undefined
      return catalog
    })
  return read
}
