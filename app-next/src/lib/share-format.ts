/**
 * A delivered mission as it is shared with someone who has no Gots: the envelope the app seals
 * (`share-crypto.ts`) and the share page opens. Its `mission` is the plugin's own wire shape, cut
 * down to what a reader needs, so the page reads it with the same `missionOf` the app does.
 *
 * Version 1 is frozen: `scripts/fixtures/share-v1/` holds one envelope per type, and the page must
 * keep drawing them. A change to what a share carries is a new version with its own reader.
 *
 * Everything the page opens is a stranger's input. The reader keeps only the fields below, bounds
 * the document's size and depth, keeps a link only where it is `http(s)` and a picture only where it
 * is Wikimedia Commons's, and draws text only as text.
 */
import {
  missionOf,
  type Format,
  type HostMission,
  type HostType,
  type VisitImage,
} from "./research-plan.ts"

/** The types that can be shared. */
export const SHAREABLE: readonly HostType[] = ["learn", "compare", "verify", "literature", "visit"]

/** The envelope's version. */
export const SHARE_VERSION = 1

/**
 * The fields of the plugin's mission a share carries. Who ran it (the bot, its models) and how it
 * got there (revisions, follow-ups, suggestions, diagnostics, errors) never travel, nor the question
 * as it was typed.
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

/** A visit's brief as the page draws it. */
const VISIT_KEPT = ["place", "covers", "month", "stay_kinds", "plan", "day_trips"] as const
/** What the visitor eats, likes, spends and noted, shared only when they include it. */
const VISIT_PREFERENCES = ["diets", "diet_note", "interests", "budget", "stay_note"] as const

/** What the sharer chooses: a visit's preferences and a verification's searches start off. */
export interface ShareOptions {
  preferences: boolean
  searches: boolean
}

type Raw = Record<string, unknown>
export const isRaw = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value)
const rows = (value: unknown) => (Array.isArray(value) ? value.filter(isRaw) : [])

function privateVisit(raw: Raw, options: ShareOptions): Raw {
  const visit = raw.visit
  if (!isRaw(visit)) return raw
  const brief: Raw = {}
  for (const key of options.preferences ? [...VISIT_KEPT, ...VISIT_PREFERENCES] : VISIT_KEPT)
    if (key in visit) brief[key] = visit[key]
  const out: Raw = { ...raw, visit: brief }
  if (options.preferences) return out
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

/** The envelope the share page opens: the host's own mission, cut to what the sharer chose. */
export function shareEnvelope(raw: Raw, options: ShareOptions, now = Date.now()) {
  if (!SHAREABLE.includes(raw.type as HostType))
    throw new Error("This kind of mission can't be shared yet.")
  if (raw.stage !== "delivered") throw new Error("Only a finished mission can be shared.")
  const mission: Raw = {}
  for (const key of CARRIED) if (key in raw) mission[key] = structuredClone(raw[key])
  if (options.searches && isRaw(raw.searches)) mission.searches = structuredClone(raw.searches)
  return {
    v: SHARE_VERSION,
    type: raw.type,
    sharedAt: now,
    mission: privateVisit(mission, options),
  }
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

/** A picture where it is Wikimedia Commons's own, the one host the page's policy allows. */
function commonsImage(image: VisitImage | undefined): VisitImage | undefined {
  if (!image) return undefined
  try {
    const url = new URL(image.url)
    if (url.protocol !== "https:" || url.hostname !== "upload.wikimedia.org") return undefined
    return { ...image, url: url.href, page: safeUrl(image.page ?? "") || undefined }
  } catch {
    return undefined
  }
}

function safeMission(mission: HostMission): HostMission {
  const visit = mission.outputs?.visit
  return {
    ...mission,
    ledger: mission.ledger && {
      ...mission.ledger,
      sources: mission.ledger.sources.map((source) => ({ ...source, url: safeUrl(source.url) })),
    },
    outputs: mission.outputs && {
      ...mission.outputs,
      ...(visit && {
        visit: {
          ...visit,
          cover: commonsImage(visit.cover),
          cards: visit.cards.map((card) => ({ ...card, image: commonsImage(card.image) })),
        },
      }),
    },
  }
}

/** What each type but Learn is delivered as; a Learn mission is any of the formats it was made in. */
const SOLE: Partial<Record<HostType, Format>> = {
  compare: "memo",
  verify: "verdict",
  literature: "review",
  visit: "visit",
}

/** The Learn formats a share holds, in the order the page offers them. */
export const learnFormats = (mission: HostMission) =>
  (["guide", "quiz", "glossary"] as const).filter((format) => mission.outputs?.[format]?.length)

export interface SharedMission {
  mission: HostMission
  sharedAt: number
}

const READ = new Set<string>([...CARRIED, "searches"])

export function readShare(value: unknown): SharedMission {
  if (!isRaw(value)) throw new ShareReadError("This share is damaged.")
  if (typeof value.v === "number" && value.v > SHARE_VERSION)
    throw new ShareNewerError(
      "This share was made by a newer Gots than this page. The page catches up on its own, so try again later.",
    )
  if (value.v !== SHARE_VERSION) throw new ShareReadError("This share is damaged.")
  const type = value.type as HostType
  if (!SHAREABLE.includes(type))
    throw new ShareReadError("This share is a kind of mission this page can't show.")
  const raw = value.mission
  if (!isRaw(raw) || raw.type !== type) throw new ShareReadError("This share is damaged.")
  bounded(raw)
  const kept: Raw = {}
  for (const [key, field] of Object.entries(raw)) if (READ.has(key)) kept[key] = field
  const sharedAt = typeof value.sharedAt === "number" && value.sharedAt > 0 ? value.sharedAt : 0
  // `busy`, `making` and `error` are not read, so nothing on the page is ever at work.
  const read = missionOf({ ...kept, id: "shared", stage: "delivered", created_at: sharedAt })
  if (!read) throw new ShareReadError("This share is damaged.")
  const mission = safeMission(read)
  const sole = SOLE[type]
  if (sole ? !mission.outputs?.[sole] : !learnFormats(mission).length)
    throw new ShareReadError("This share has nothing to show.")
  return { mission, sharedAt }
}
