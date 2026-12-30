/**
 * A delivered mission as it is shared with someone who has no Gots: the envelope the app seals
 * (`share-crypto.ts`) and the page opens. Its `mission` is the plugin's own wire shape, cut down to
 * what a reader needs, so the page reads it with the same `toMission` the app does and every type
 * the views draw is drawn the same way in both places.
 *
 * Version 1 is frozen: `scripts/fixtures/share-v1/` holds one envelope per type, and the page must
 * keep drawing them. A change to what a share carries is a new version with its own reader.
 *
 * Everything the page opens is a stranger's input. The reader keeps only the fields below, bounds
 * the document's size and depth, keeps a link only where it is `http(s)` and a picture only where it
 * is Wikimedia Commons's, and draws text only as text.
 */
import {
  MISSION_TYPES,
  toMission,
  type Mission,
  type MissionType,
  type OutputFormat,
  type VisitImage,
} from "@/lib/research-model"

export const SHARE_VERSION = 1

/** The types that can be shared: the ones a mission can be delivered as today. */
export const SHAREABLE: readonly MissionType[] = MISSION_TYPES.filter((t) => t.ready).map(
  (t) => t.id,
)

/** The output a shared mission is drawn from: a guide's own format, every other type's one. */
export const sharedFormat = (mission: Mission): OutputFormat =>
  mission.type === "learn" ? mission.format : (SOLE[mission.type] ?? "guide")
const SOLE: Partial<Record<MissionType, OutputFormat>> = {
  compare: "memo",
  verify: "verdict",
  literature: "review",
  visit: "visit",
}

/**
 * What the sharer chooses. A visit's diets, budget and notes are personal, and a verification's
 * searches say what the reader looked for, so both start off. The question as typed never travels,
 * and a claim's quote always does: it is the evidence the reader checks.
 */
export interface ShareOptions {
  preferences: boolean
  searches: boolean
}

export const DEFAULT_SHARE_OPTIONS: ShareOptions = { preferences: false, searches: false }

export interface ShareEnvelope {
  v: typeof SHARE_VERSION
  type: MissionType
  /** When it was shared, in ms; the page says so. */
  sharedAt: number
  mission: Record<string, unknown>
}

/**
 * The fields of the plugin's mission a share carries. Who ran it — the bot, its models, the profile —
 * and how it got there — revisions, follow-ups, suggestions, diagnostics, errors — never travel.
 */
const CARRIED = [
  "type",
  "title",
  "goal",
  "format",
  "audience",
  "depth",
  "outline",
  "source_kinds",
  "formats",
  "found",
  "claims",
  "options",
  "criteria",
  "decision",
  "restatement",
  "parts",
  "terms",
  "strictness",
  "verdict",
  "review",
  "funnel",
  "visit",
  "ledger",
  "outputs",
] as const
const CHOSEN = ["searches"] as const
const READ = new Set<string>([...CARRIED, ...CHOSEN])

type Raw = Record<string, unknown>
const isRaw = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value)
const rows = (value: unknown) => (Array.isArray(value) ? value.filter(isRaw) : [])

/** A visit's brief as the page draws it: where, what it covers, when, the kinds of stay and the plan. */
const VISIT_KEPT = ["place", "covers", "month", "stay_kinds", "plan", "day_trips"] as const
/** What the visitor eats, likes, spends and noted, which travel only where the sharer keeps them. */
const VISIT_PREFERENCES = ["diets", "diet_note", "interests", "budget", "stay_note"] as const

/**
 * A visit's brief cut to what the page reads, by name, so a field the plugin adds later never
 * travels until it is named here; without its preferences where the sharer kept them back.
 */
function privateVisit(raw: Raw, options: ShareOptions): Raw {
  const visit = raw.visit
  if (!isRaw(visit)) return raw
  const brief: Raw = {}
  const keys = options.preferences ? [...VISIT_KEPT, ...VISIT_PREFERENCES] : VISIT_KEPT
  for (const key of keys) if (key in visit) brief[key] = visit[key]
  const out: Raw = { ...raw, visit: brief }
  if (options.preferences) return out
  // The venues and the claims say the diets too, and the hidden count is a count against them.
  const outputs = raw.outputs
  if (isRaw(outputs) && isRaw(outputs.visit))
    out.outputs = {
      ...outputs,
      visit: {
        ...outputs.visit,
        hidden: 0,
        venues: rows(outputs.visit.venues).map((venue) => ({ ...venue, diets: [] })),
      },
    }
  const ledger = raw.ledger
  if (isRaw(ledger))
    out.ledger = {
      ...ledger,
      claims: rows(ledger.claims).map(({ diet: _diet, ...claim }) => claim),
    }
  return out
}

export function shareEnvelope(raw: Raw, options: ShareOptions, now = Date.now()): ShareEnvelope {
  const type = raw.type as MissionType
  if (!SHAREABLE.includes(type)) throw new Error("This kind of mission can't be shared yet.")
  if (raw.stage !== "delivered") throw new Error("Only a delivered mission can be shared.")
  const mission: Raw = {}
  for (const key of CARRIED) if (key in raw) mission[key] = structuredClone(raw[key])
  if (options.searches && isRaw(raw.searches)) mission.searches = structuredClone(raw.searches)
  return { v: SHARE_VERSION, type, sharedAt: now, mission: privateVisit(mission, options) }
}

/** Why an opened envelope can't be drawn, in words the page shows. */
export class ShareReadError extends Error {}

/** A share made by a newer Gots than the page reading it: the page catches up, so it can be retried. */
export class ShareNewerError extends ShareReadError {}

const MAX_NODES = 60_000
const MAX_DEPTH = 24
const MAX_TEXT = 20_000

function bounded(value: unknown) {
  let nodes = 0
  const walk = (node: unknown, depth: number) => {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH)
      throw new ShareReadError("This share is too large.")
    if (typeof node === "string" && node.length > MAX_TEXT)
      throw new ShareReadError("This share is too large.")
    if (Array.isArray(node)) for (const item of node) walk(item, depth + 1)
    else if (isRaw(node)) for (const item of Object.values(node)) walk(item, depth + 1)
  }
  walk(value, 0)
}

export function safeUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : ""
  } catch {
    return ""
  }
}

/** Pictures come from Wikimedia Commons's own host, which is the one the page's policy allows. */
export function commonsImage(image: VisitImage | undefined): VisitImage | undefined {
  if (!image) return undefined
  try {
    const url = new URL(image.url)
    if (url.protocol !== "https:" || url.hostname !== "upload.wikimedia.org") return undefined
    return { ...image, url: url.href, page: safeUrl(image.page) }
  } catch {
    return undefined
  }
}

const withImages = <T extends { image?: VisitImage }>(items: T[]) =>
  items.map((item) => ({ ...item, image: commonsImage(item.image) }))

function safeMission(mission: Mission): Mission {
  const ledger = mission.ledger && {
    ...mission.ledger,
    sources: mission.ledger.sources.map((source) => ({ ...source, url: safeUrl(source.url) })),
  }
  const visit = mission.outputs?.visit
  const outputs = mission.outputs && {
    ...mission.outputs,
    visit: visit && {
      ...visit,
      cover: commonsImage(visit.cover),
      places: withImages(visit.places),
      dishes: withImages(visit.dishes),
      venues: withImages(visit.venues),
      areas: withImages(visit.areas),
      stays: withImages(visit.stays),
    },
  }
  return { ...mission, ledger, outputs }
}

export interface SharedMission {
  mission: Mission
  sharedAt: number
}

export function readShare(value: unknown): SharedMission {
  if (!isRaw(value)) throw new ShareReadError("This share is damaged.")
  if (typeof value.v === "number" && value.v > SHARE_VERSION)
    throw new ShareNewerError(
      "This share was made by a newer Gots than this page. The page catches up on its own, so try again later.",
    )
  if (value.v !== SHARE_VERSION) throw new ShareReadError("This share is damaged.")
  const type = value.type as MissionType
  if (!SHAREABLE.includes(type))
    throw new ShareReadError("This share is a kind of mission this page can't show.")
  const raw = value.mission
  if (!isRaw(raw) || raw.type !== type) throw new ShareReadError("This share is damaged.")
  bounded(raw)
  const kept: Raw = {}
  for (const [key, field] of Object.entries(raw)) if (READ.has(key)) kept[key] = field
  const sharedAt = typeof value.sharedAt === "number" && value.sharedAt > 0 ? value.sharedAt : 0
  // `busy`, `making` and `error` are not read, so nothing on the page is ever at work.
  const mission = safeMission(
    toMission({ ...kept, id: "shared", stage: "delivered", created_at: sharedAt }, ""),
  )
  if (!mission.outputs?.[sharedFormat(mission)])
    throw new ShareReadError("This share has nothing to show.")
  return { mission, sharedAt }
}
