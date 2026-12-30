/**
 * A bot's research missions as its host holds them (`plugin/research.py`), read field by field, and
 * the shapes the Research place draws from them: a card for the home, the answer of a delivered
 * mission in its kind's own shape, the brief and the outline gate as forms, and the bodies those
 * forms post. The board's mock draws the same shapes, so its types live here too. Import-free but for
 * its siblings, so a unit test reads it.
 */
import { dayWords, groupOf } from "./meeting-plan.ts"

// --- the shapes the screen draws -------------------------------------------------------------

/** The five kinds of mission the plugin runs; the host calls a review `literature`. */
export type Kind = "learn" | "compare" | "verify" | "review" | "visit"

export type SourceKind =
  "papers" | "docs" | "articles" | "videos" | "forums" | "official" | "guides" | "reviews"

/** Where a mission stands, as the screen draws it. A brief and an outline wait for the person. */
export type Stage =
  | "drafting"
  | "brief"
  | "outlining"
  | "scope"
  | "reading"
  | "writing"
  | "reviewing"
  | "failed"
  | "done"

export type Depth = "overview" | "deep"

/** A mission as a card and a page's header draw it. */
export interface Mission {
  id: string
  kind: Kind
  /** The bot whose host runs it. */
  who: string
  stage: Stage
  at: string
  title: string
  q?: string
  goal?: string
  format?: string
  aud?: string
  depth: Depth
  outline?: string[]
  /** A comparison's options and what it judges them on, as the brief names them. */
  options?: string[]
  criteria?: string[]
  look?: Partial<Record<SourceKind, boolean>>
  src?: number
  claims?: number
  srcMax?: number
  part?: number
  parts?: number
  error?: string
  group?: "week" | "earlier"
  /** Finished or started just now, so its card rises in. */
  fresh?: boolean
  /** How far through its stage it is, from 0 to 100, where the host's own counts say. */
  fill?: number
  /** What its count says, in the host's own measures, where the stage's default won't do. */
  meter?: string
}

export interface Source {
  t: string
  site: string
  kind: SourceKind
  quote: string
  /** The page itself; the board's sources have none. */
  url?: string
}

/** A run of words and the claim it rests on ("" for none: flagged "No source"), and any others. */
export type Seg = [text: string, claim: string, more?: string[]]

export type Verdict =
  | "Supported"
  | "Partly supported"
  | "Disputed"
  | "Thin evidence"
  | "Refuted"
  | "Not supported"
  | "Can’t tell"

/** One score out of 10: why, the claims behind it, and whether it rests on none ("thin"). */
export interface Cell {
  score: number | null
  why: Seg[]
  thin: boolean
}

/** A comparison as the host decided it, every part kept apart, its options in ranking order. */
export interface Memo {
  opts: string[]
  /** Each criterion, its weight (1 to 5) and every option's score on it. */
  rows: { name: string; weight: number; cells: Cell[] }[]
  /** Each option's weighted total out of 100, or null where the host sent no ranking. */
  totals: (number | null)[]
  /** The option in first place (or -1 when the host names none, as when every option is ruled
   *  out), and the one it was a close call with (or -1). */
  best: number
  close: number
  /** Points between the first two, where the host ranked them. */
  margin?: number
  /** An option a claim rules out: the criterion it fails and the claim that shows it. */
  out: { option: number; row: number; claim: string }[]
  verdict: Seg[][]
  flip: Seg[][]
  /** Each option's case, and its answer to the others, as paragraphs. */
  cases: { name: string; case: Seg[][]; answer: Seg[][] }[]
  /** The model that scored it, where the host says. */
  judge?: string
}

/** The host's audit trail for a delivered narrative review. Missing legacy values stay unknown. */
export type PaperScreen = "found" | "include" | "unsure" | "exclude" | "unscreened"
export type PaperLevel = "full" | "abstract" | "metadata"
export type PaperField = "question" | "design" | "sample" | "finding" | "limitation"
export interface PaperMeta {
  doi?: string
  year?: number
  venue?: string
  authors: string[]
  preprint?: boolean
  screening?: PaperScreen
  reason?: string
  failedCriterion?: string
  level?: PaperLevel
  dropped?: number
}
export interface ReviewFunnel {
  found?: number
  duplicates?: number
  screened?: number
  included?: number
  unsure?: number
  unscreened?: number
  excluded?: [reason: string, count: number][]
  /** When the index was searched. */
  searchedAt?: number
}
export interface ReviewMethod {
  index?: string
  field?: string
  fromYear?: number
  toYear?: number
  criteria?: string[]
  queries?: string[]
  cap?: number
  preprints?: boolean
}
interface StoredReviewTheme {
  id: string
  title: string
  claims: string[]
  papers?: number
  full?: number
}
interface ReviewAudit {
  method?: ReviewMethod
  funnel?: ReviewFunnel
  read?: Partial<Record<PaperLevel, number>>
  dropped?: number
  disagreements: { a: string; b: string; theme: string; about: string }[]
  references: { source: string; text: string }[]
}
export interface ReviewDetails extends ReviewAudit {
  question: string
  themes: (StoredReviewTheme & { paragraphs: Seg[][] })[]
  gaps: Seg[][]
  papers: (PaperMeta & { id: string })[]
  fields: Record<string, PaperField>
}

/** Stored verification output: preserve the host's decision rather than counting evidence again. */
type VerifyStance = Exclude<VerdictLabel, "partly_supported">
export interface VerifyPart {
  part: string
  stance?: VerifyStance
  direction?: "supports" | "refutes"
  supporting?: number
  refuting?: number
  for: string[]
  against: string[]
}
interface VerifyTag {
  claim: string
  part: string
  stance: "supports" | "refutes" | "context"
}
export interface Verification {
  restatement: string
  original: string
  terms: string[]
  strictness?: Strictness
  parts: (VerifyPart & { text: string })[]
  independentSources?: number
  uncheckedLeads?: number
  checkedAt?: number
  change: Seg[][]
  searches?: { for: string[]; against: string[] }
  findings: {
    id: string
    part?: string
    lane?: "for" | "against"
    stance?: VerifyTag["stance"]
    judgedParts: string[]
  }[]
}

/** Travel guide cards as stored by the host. A missing picture, point or fact stays missing. */
export type VisitPart = "places" | "food" | "stay"
export type VisitCardKind = "place" | "dish" | "venue" | "area" | "stay"
export type VisitDietLevel = "certified" | "stated" | "reported"
export type VisitFactKind =
  "hours" | "entry" | "duration" | "best_time" | "rate" | "meals" | "booking"
export interface VisitImage {
  url: string
  alt: string
  credit: string
  license: string
  page?: string
}
export interface VisitFact {
  kind: VisitFactKind
  value: string
  claim: string
}
export interface VisitPoint {
  lat: number
  lng: number
}
interface StoredVisitCard {
  id: string
  category: VisitCardKind
  name: string
  kind: string
  area: string
  group?: "city" | "reach"
  travel: string
  cuisine: string
  price: string
  suits: string
  image?: VisitImage
  tags: string[]
  facts: VisitFact[]
  point?: VisitPoint
  areaId?: string
  diets: { diet: Diet; level?: VisitDietLevel; claim: string }[]
  unconfirmed?: boolean
  checkedAt?: number
}
export interface VisitCard extends StoredVisitCard {
  why: Seg[][]
  history: Seg[][]
  practical: Seg[][]
}
export interface VisitGuide {
  brief?: VisitBrief
  cover?: VisitImage
  glance: Seg[][]
  centre: { title: string; paragraphs: Seg[][] }[]
  history: Seg[][]
  cards: VisitCard[]
  hidden?: number
  checkedAt?: number
  located: VisitPart[]
}

/** What a finished mission came back with, in the shapes its page draws. */
export interface Content {
  sum: string
  /** The answer with its claims, where the host cites it; `sum` is its plain words. */
  sumSegs?: Seg[]
  src: Record<string, Source>
  /** A claim's words, its source, the words on the page it was checked against, and whether it
   *  couldn't be checked (its page couldn't be read again). */
  cl: Record<string, [text: string, source: string, quote?: string, unchecked?: boolean]>
  secs: [title: string, segs: Seg[]][]
  /** Learn's original paragraphs and cited extract, kept separate from the library card preview. */
  guide?: [title: string, paragraphs: Seg[][], question?: string][]
  learnSummary?: Seg[]
  quiz?: [q: string, opts: string[], answer: number, cite?: string][]
  gloss?: [term: string, says: string, claim: string][]
  opts?: string[]
  crit?: [name: string, scores: number[]][]
  /** The option the host's ranking puts first; the board works it out from the scores. */
  best?: number
  /** The option it was a close call with, or -1. */
  close?: number
  /** A comparison in full, where the host decided it. */
  memo?: Memo
  verdict?: Verdict
  verification?: Verification
  pro?: Seg[]
  con?: Seg[]
  funnel?: string
  review?: ReviewDetails
  visit?: [part: string, holds: string][]
  visitGuide?: VisitGuide
  stats: [name: string, value: string][]
  nsrc: number
  nclaims: number
  revs: [what: string, when: string][]
}

// --- the host's mission, read -----------------------------------------------------------------

export type HostType = "learn" | "compare" | "verify" | "literature" | "visit"
export type HostStage = "brief" | "scope" | "reading" | "drafting" | "reviewing" | "delivered"
export type Format = "guide" | "quiz" | "glossary" | "memo" | "verdict" | "review" | "visit"
export type VisitSection = "centre" | "places" | "food" | "stay"
export type Diet = "vegan" | "vegetarian" | "pescatarian" | "halal" | "kosher" | "gluten_free"
export type StayKind = "hotel" | "rental"
export type Budget = "any" | "budget" | "mid" | "luxury"
export type Strictness = "any" | "reputable"
export type VerdictLabel =
  "supported" | "partly_supported" | "disputed" | "not_supported" | "refuted" | "cant_tell" | "thin"

export interface Span {
  text: string
  cites?: string[]
  flagged?: boolean
}

export interface HostSection {
  title: string
  /** The follow-up this section answers, on guides an earlier plugin wrote. */
  question?: string
  paragraphs: Span[][]
}

export interface HostSource {
  id: string
  title: string
  url: string
  kind: SourceKind
  /** A review's paper: where its screening stands. */
  screening?: string
  paper?: PaperMeta
}

export interface HostClaim {
  id: string
  text: string
  source: string
  snippet: string
  confidence: "supported" | "uncertain"
  stance?: "supports" | "refutes" | "context"
  field?: PaperField
  part?: string
  lane?: "for" | "against"
  visitPlace?: string
  visitChecked?: boolean
}

export interface Choice {
  provider: string
  model: string
}

export interface VisitBrief {
  place: { name: string; region: string; country: string }
  covers: VisitSection[]
  diets: Diet[]
  dietNote: string
  /** 1 to 12, or 0 for any time of year. */
  month: number
  interests: string
  stayKinds: StayKind[]
  budget: Budget
  stayNote: string
  plan: Record<VisitSection, string[]>
  dayTrips: boolean
}

export interface ReviewBrief {
  field: string
  fromYear?: number
  toYear?: number
  criteria: string[]
  queries: string[]
  cap: number
  preprints: boolean
}

export interface HostRevision {
  number: number
  reason: "first" | "followup" | "rewrite"
  questions: string[]
  model?: Choice
  at: number
  /** Delivered format snapshots, when the host returns them. */
  outputs?: Outputs
}

/** The judge's score of one option on one criterion; flagged when no claim or reason backs it. */
interface HostScore {
  score: number | null
  reason: string
  claims: string[]
  flagged: boolean
}

interface Outputs {
  guide?: HostSection[]
  quiz?: { question: string; choices: string[]; answer: number; cite: string }[]
  glossary?: { term: string; definition: string; cite: string }[]
  memo?: {
    options: { id: string; name: string; case: Span[][]; rebuttal: Span[][] }[]
    scores?: Record<string, Record<string, HostScore>>
    ruledOut: { option: string; criterion: string; claim: string }[]
    verdict: Span[][]
    flip: Span[][]
    judge?: Choice
  }
  verdict?: {
    label: VerdictLabel
    why: string
    parts: VerifyPart[]
    independentSources?: number
    uncheckedLeads?: number
    checkedAt?: number
    tags?: VerifyTag[]
    change: Span[][]
  }
  review?: ReviewAudit & {
    themes: (StoredReviewTheme & { paragraphs: Span[][] })[]
    gaps: Span[][]
  }
  visit?: {
    cover?: VisitImage
    glance: Span[][]
    centre: HostSection[]
    history: Span[][]
    cards: (StoredVisitCard & { why: Span[][]; history: Span[][]; practical: Span[][] })[]
    hidden?: number
    checkedAt?: number
    located: VisitPart[]
  }
}

export interface HostMission {
  id: string
  type: HostType
  input: string
  title: string
  goal: string
  format: Format
  audience: string
  depth: Depth
  outline: string[]
  sources: SourceKind[]
  stage: HostStage
  busy?: "brief" | "outline"
  error: string
  createdAt: number
  updatedAt: number
  found: number
  claims: number
  written: number
  formats: Format[]
  making?: Format
  /** Follow-up rounds so far; absent when the host takes none. */
  followups?: number
  suggestions: string[]
  pending?: "followup" | "rewrite"
  options: { id: string; name: string }[]
  criteria: { id: string; name: string; weight: number }[]
  decision?: {
    ranking: { option: string; total: number }[]
    leader?: string
    margin?: number
    close: boolean
  }
  restatement: string
  parts: { id: string; text: string }[]
  terms: string[]
  uncheckable: string
  strictness?: Strictness
  review?: ReviewBrief
  funnel?: { found: number; screened: number; included: number }
  visit?: VisitBrief
  /** Each verification lane's claims so far, read from the ledger. */
  lanes?: { for: number; against: number }
  searches?: { for: string[]; against: string[] }
  diagnostics?: {
    searches: number
    claims: number
    cap: number
    supported: number
    refused: number
    unreadable: number
  }
  /** Only once the mission itself has been read, not from the list. */
  ledger?: { sources: HostSource[]; claims: HostClaim[] }
  outputs?: Outputs
  revisions?: HostRevision[]
}

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : undefined
const text = (v: unknown) => (typeof v === "string" ? v : "")
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0)
// A missing count is unknown, not zero. Older deliveries may not have all fields.
const count = (v: unknown) =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : undefined
const PAPER_SCREENS = ["found", "include", "unsure", "exclude", "unscreened"] as const
const PAPER_LEVELS = ["full", "abstract", "metadata"] as const
const PAPER_FIELDS = ["question", "design", "sample", "finding", "limitation"] as const
const optionalPick = <T extends string>(v: unknown, of: readonly T[]): T | undefined =>
  of.includes(v as T) ? (v as T) : undefined
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const rows = (v: unknown) =>
  list(v)
    .map(obj)
    .filter((r): r is Raw => Boolean(r))
const strings = (v: unknown) => list(v).filter((s): s is string => typeof s === "string")
const pick = <T extends string>(v: unknown, of: readonly T[], or: T): T =>
  of.includes(v as T) ? (v as T) : or
const picks = <T extends string>(v: unknown, of: readonly T[]) =>
  strings(v).filter((s): s is T => of.includes(s as T))

const TYPES = ["learn", "compare", "verify", "literature", "visit"] as const
const STAGES = ["brief", "scope", "reading", "drafting", "reviewing", "delivered"] as const
const FORMATS = ["guide", "quiz", "glossary", "memo", "verdict", "review", "visit"] as const
export const LEARN_SOURCES = ["papers", "docs", "articles", "videos", "forums"] as const
export const VISIT_SOURCES = ["official", "guides", "reviews", "forums"] as const
const KINDS_OF_SOURCE = [...LEARN_SOURCES, "official", "guides", "reviews"] as const
export const SECTIONS = ["centre", "places", "food", "stay"] as const
export const DIETS = [
  "vegan",
  "vegetarian",
  "pescatarian",
  "halal",
  "kosher",
  "gluten_free",
] as const
export const DIET_NAMES: Record<Diet, string> = {
  vegan: "Vegan",
  vegetarian: "Vegetarian",
  pescatarian: "Pescatarian",
  halal: "Halal",
  kosher: "Kosher",
  gluten_free: "Gluten-free",
}
const STAY_KINDS = ["hotel", "rental"] as const
const BUDGETS = ["any", "budget", "mid", "luxury"] as const
const LABELS = [
  "supported",
  "partly_supported",
  "disputed",
  "not_supported",
  "refuted",
  "cant_tell",
  "thin",
] as const

/** Paragraphs of spans; a paragraph the host keeps as plain words (a verdict's "what would change
 *  this") reads as one uncited span. */
const spansOf = (v: unknown): Span[][] =>
  list(v).map((p) =>
    typeof p === "string"
      ? [{ text: p }]
      : rows(p).map((s) => ({
          text: text(s.text),
          ...(strings(s.cites).length ? { cites: strings(s.cites) } : {}),
          ...(s.flagged ? { flagged: true } : {}),
        })),
  )
const sectionsOf = (v: unknown): HostSection[] =>
  rows(v).map((s) => ({
    title: text(s.title),
    ...(text(s.question) ? { question: text(s.question) } : {}),
    paragraphs: spansOf(s.paragraphs),
  }))
const choiceOf = (v: unknown): Choice | undefined => {
  const c = obj(v)
  return c && typeof c.model === "string"
    ? { provider: text(c.provider), model: c.model }
    : undefined
}

function visitOf(v: unknown): VisitBrief | undefined {
  const visit = obj(v)
  if (!visit) return undefined
  const place = obj(visit.place) ?? {}
  const plan = obj(visit.plan) ?? {}
  const month = num(visit.month)
  return {
    place: { name: text(place.name), region: text(place.region), country: text(place.country) },
    covers: picks(visit.covers, SECTIONS),
    diets: picks(visit.diets, DIETS),
    dietNote: text(visit.diet_note),
    month: month >= 1 && month <= 12 ? month : 0,
    interests: text(visit.interests),
    stayKinds: picks(visit.stay_kinds, STAY_KINDS),
    budget: pick(visit.budget, BUDGETS, "any"),
    stayNote: text(visit.stay_note),
    plan: {
      centre: strings(plan.centre),
      places: strings(plan.places),
      food: strings(plan.food),
      stay: strings(plan.stay),
    },
    dayTrips: visit.day_trips !== false,
  }
}

function reviewOf(v: unknown): ReviewBrief | undefined {
  const r = obj(v)
  if (!r) return undefined
  const year = (y: unknown) => (num(y) > 0 ? num(y) : undefined)
  return {
    field: text(r.field),
    fromYear: year(r.from_year),
    toYear: year(r.to_year),
    criteria: strings(r.criteria),
    queries: strings(r.queries),
    cap: num(r.cap) || 25,
    preprints: r.preprints !== false,
  }
}

const VISIT_PARTS = ["places", "food", "stay"] as const
const VISIT_FACTS = ["hours", "entry", "duration", "best_time", "rate", "meals", "booking"] as const
const DIET_LEVELS = ["certified", "stated", "reported"] as const
const checkedTime = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v > 0 && !Number.isNaN(new Date(v).getTime())
    ? v
    : undefined

/** Never treat an arbitrary host string as a runnable URL. */
function visitUrl(v: unknown): string | undefined {
  try {
    const url = new URL(text(v))
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : undefined
  } catch {
    return undefined
  }
}
function visitImageOf(v: unknown): VisitImage | undefined {
  const img = obj(v)
  const url = visitUrl(img?.url)
  // Commons pictures are credited; the mock has an explicit stand-in credit.
  if (!img || !url || !text(img.credit).trim()) return undefined
  return {
    url,
    alt: text(img.alt),
    credit: text(img.credit),
    license: text(img.license),
    page: visitUrl(img.page),
  }
}
function visitPointOf(v: unknown): VisitPoint | undefined {
  const p = obj(v)
  const lat = p?.lat
  const lng = p?.lng
  return typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    (lat !== 0 || lng !== 0)
    ? { lat, lng }
    : undefined
}
function visitCards(v: unknown, category: VisitCardKind): NonNullable<Outputs["visit"]>["cards"] {
  return rows(v).flatMap((p, i) => {
    const name = text(p.name).trim()
    if (!name) return []
    return [
      {
        id: text(p.id) || `${category}-${i + 1}`,
        category,
        name,
        kind: text(p.kind),
        area: text(p.area),
        group: p.group === "city" || p.group === "reach" ? p.group : undefined,
        travel: text(p.travel),
        cuisine: text(p.cuisine),
        price: ["$", "$$", "$$$", "$$$$"].includes(text(p.price)) ? text(p.price) : "",
        suits: text(p.suits),
        image: visitImageOf(p.image),
        tags: strings(p.tags)
          .filter((t) => t.trim())
          .slice(0, 3),
        facts: rows(p.facts).flatMap((f) =>
          VISIT_FACTS.includes(f.kind as VisitFactKind) && text(f.value) && text(f.claim)
            ? [{ kind: f.kind as VisitFactKind, value: text(f.value), claim: text(f.claim) }]
            : [],
        ),
        point: visitPointOf(p.point),
        areaId: text(p.area_id) || undefined,
        diets: rows(p.diets).flatMap((d) =>
          DIETS.includes(d.diet as Diet) && text(d.claim)
            ? [
                {
                  diet: d.diet as Diet,
                  level: DIET_LEVELS.includes(d.level as VisitDietLevel)
                    ? (d.level as VisitDietLevel)
                    : undefined,
                  claim: text(d.claim),
                },
              ]
            : [],
        ),
        unconfirmed: typeof p.unconfirmed === "boolean" ? p.unconfirmed : undefined,
        checkedAt: checkedTime(p.checked_at),
        why: spansOf(category === "dish" ? p.line : p.why),
        history: spansOf(p.history),
        practical: spansOf(p.practical),
      },
    ]
  })
}

function paperOf(s: Raw): PaperMeta {
  return {
    doi: text(s.doi) || undefined,
    year: num(s.year) > 0 ? num(s.year) : undefined,
    venue: text(s.venue) || undefined,
    authors: strings(s.authors),
    preprint: typeof s.preprint === "boolean" ? s.preprint : undefined,
    screening: optionalPick(s.screening, PAPER_SCREENS),
    reason: text(s.screen_reason) || undefined,
    failedCriterion: text(s.screen_fails) || undefined,
    level: optionalPick(s.evidence_level, PAPER_LEVELS),
    dropped: count(s.dropped),
  }
}

function reviewMethodOf(v: unknown): ReviewMethod | undefined {
  const m = obj(v)
  return (
    m && {
      index: text(m.index) || undefined,
      field: text(m.field) || undefined,
      fromYear: num(m.from_year) > 0 ? num(m.from_year) : undefined,
      toYear: num(m.to_year) > 0 ? num(m.to_year) : undefined,
      criteria: Array.isArray(m.criteria) ? strings(m.criteria) : undefined,
      queries: Array.isArray(m.queries) ? strings(m.queries) : undefined,
      cap: count(m.cap),
      preprints: typeof m.preprints === "boolean" ? m.preprints : undefined,
    }
  )
}

function reviewFunnelOf(v: unknown): ReviewFunnel | undefined {
  const f = obj(v)
  if (!f) return undefined
  const excluded = obj(f.excluded)
  const searchedAt = num(f.searched_at)
  return {
    found: count(f.found),
    duplicates: count(f.duplicates),
    screened: count(f.screened),
    included: count(f.included),
    unsure: count(f.unsure),
    unscreened: count(f.unscreened),
    excluded:
      excluded &&
      Object.entries(excluded).flatMap(([reason, value]) => {
        const n = count(value)
        return n === undefined ? [] : [[reason, n] as [string, number]]
      }),
    searchedAt: searchedAt > 0 && searchedAt <= 8.64e15 ? searchedAt : undefined,
  }
}

function outputsOf(v: unknown): Outputs | undefined {
  const o = obj(v)
  if (!o) return undefined
  const out: Outputs = {}
  const guide = obj(o.guide)
  if (guide) out.guide = sectionsOf(guide.sections)
  const quiz = obj(o.quiz)
  if (quiz)
    out.quiz = rows(quiz.questions).map((q) => ({
      question: text(q.question),
      choices: strings(q.choices),
      answer: num(q.answer),
      cite: text(q.cite),
    }))
  const glossary = obj(o.glossary)
  if (glossary)
    out.glossary = rows(glossary.terms).map((t) => ({
      term: text(t.term),
      definition: text(t.definition),
      cite: text(t.cite),
    }))
  const memo = obj(o.memo)
  if (memo) {
    const scores = obj(memo.scores)
    out.memo = {
      options: rows(memo.options).map((m) => ({
        id: text(m.id),
        name: text(m.name),
        case: spansOf(m.case),
        rebuttal: spansOf(m.rebuttal),
      })),
      scores:
        scores && Object.keys(scores).length
          ? Object.fromEntries(
              Object.entries(scores).map(([option, cells]): [string, Record<string, HostScore>] => [
                option,
                Object.fromEntries(
                  Object.entries(obj(cells) ?? {}).map(([criterion, v]): [string, HostScore] => {
                    const cell = obj(v) ?? {}
                    const score = typeof cell.score === "number" ? cell.score : null
                    return [
                      criterion,
                      {
                        score,
                        reason: text(cell.reason),
                        claims: strings(cell.claims),
                        flagged: Boolean(cell.flagged) || score === null,
                      },
                    ]
                  }),
                ),
              ]),
            )
          : undefined,
      ruledOut: rows(memo.ruled_out).map((r) => ({
        option: text(r.option),
        criterion: text(r.criterion),
        claim: text(r.claim),
      })),
      verdict: spansOf(memo.verdict),
      flip: spansOf(memo.flip),
      ...(choiceOf(memo.judged_by) ? { judge: choiceOf(memo.judged_by) } : {}),
    }
  }
  const verdict = obj(o.verdict)
  const said = obj(verdict?.verdict)
  if (verdict && said && LABELS.includes(said.label as VerdictLabel))
    out.verdict = {
      label: said.label as VerdictLabel,
      why: text(said.why),
      parts: rows(said.parts).map((p) => ({
        part: text(p.part),
        ...(LABELS.includes(p.stance as VerdictLabel) && p.stance !== "partly_supported"
          ? { stance: p.stance as VerifyStance }
          : {}),
        ...(p.direction === "supports" || p.direction === "refutes"
          ? { direction: p.direction }
          : {}),
        ...(count(p.supporting) !== undefined ? { supporting: count(p.supporting) } : {}),
        ...(count(p.refuting) !== undefined ? { refuting: count(p.refuting) } : {}),
        for: strings(p.for),
        against: strings(p.against),
      })),
      ...(count(said.sources) !== undefined ? { independentSources: count(said.sources) } : {}),
      ...(count(said.leads) !== undefined ? { uncheckedLeads: count(said.leads) } : {}),
      ...(num(verdict.checked_at) > 0 ? { checkedAt: num(verdict.checked_at) } : {}),
      ...(Array.isArray(verdict.tags)
        ? {
            tags: rows(verdict.tags).flatMap((t): VerifyTag[] =>
              t.stance === "supports" || t.stance === "refutes" || t.stance === "context"
                ? [{ claim: text(t.claim), part: text(t.part), stance: t.stance }]
                : [],
            ),
          }
        : {}),
      change: spansOf(verdict.change),
    }
  const review = obj(o.review)
  if (review) {
    const read = obj(review.read)
    out.review = {
      themes: rows(review.themes).map((t, i) => ({
        id: text(t.id) || `theme-${i + 1}`,
        title: text(t.title),
        claims: strings(t.claims),
        papers: count(t.papers),
        full: count(t.full),
        paragraphs: spansOf(t.paragraphs),
      })),
      gaps: spansOf(review.gaps),
      method: reviewMethodOf(review.method),
      funnel: reviewFunnelOf(review.funnel),
      read:
        read &&
        Object.fromEntries(
          PAPER_LEVELS.flatMap((level) => {
            const n = count(read[level])
            return n === undefined ? [] : [[level, n]]
          }),
        ),
      dropped: count(review.dropped),
      disagreements: rows(review.disagreements).flatMap((d) =>
        text(d.a) && text(d.b)
          ? [{ a: text(d.a), b: text(d.b), theme: text(d.theme), about: text(d.about) }]
          : [],
      ),
      references: rows(review.references).flatMap((r) =>
        text(r.source) && text(r.text) ? [{ source: text(r.source), text: text(r.text) }] : [],
      ),
    }
  }
  const visit = obj(o.visit)
  if (visit)
    out.visit = {
      cover: visitImageOf(visit.cover),
      glance: spansOf(visit.glance),
      centre: sectionsOf(visit.centre),
      history: spansOf(visit.history),
      cards: [
        ...visitCards(visit.places, "place"),
        ...visitCards(visit.dishes, "dish"),
        ...visitCards(visit.venues, "venue"),
        ...visitCards(visit.areas, "area"),
        ...visitCards(visit.stays, "stay"),
      ],
      hidden: count(visit.hidden),
      checkedAt: checkedTime(visit.checked_at),
      located: picks(visit.located, VISIT_PARTS),
    }
  return out
}

/** One mission as the host sent it, or undefined when it isn't one. */
export function missionOf(v: unknown): HostMission | undefined {
  const raw = obj(v)
  if (!raw || !text(raw.id)) return undefined
  const type = pick(raw.type, TYPES, "learn")
  const ledger = obj(raw.ledger)
  const decision = obj(raw.decision)
  const searches = obj(raw.searches)
  const funnel = obj(raw.funnel)
  const diag = obj(raw.diagnostics)
  const pending = obj(raw.pending)?.reason
  const claims: HostClaim[] = rows(ledger?.claims).map((c) => ({
    id: text(c.id),
    text: text(c.text),
    source: text(c.source),
    snippet: text(c.snippet),
    confidence: c.confidence === "uncertain" ? "uncertain" : "supported",
    ...(c.stance === "supports" || c.stance === "refutes" || c.stance === "context"
      ? { stance: c.stance }
      : {}),
    ...(type === "literature" && optionalPick(c.field, PAPER_FIELDS)
      ? { field: optionalPick(c.field, PAPER_FIELDS) }
      : {}),
    ...(text(c.part) ? { part: text(c.part) } : {}),
    ...(c.lane === "for" || c.lane === "against" ? { lane: c.lane } : {}),
    ...(type === "visit"
      ? { visitPlace: text(c.place) || undefined, visitChecked: c.confidence === "supported" }
      : {}),
  }))
  const lanesOf = (lane: string) => rows(ledger?.claims).filter((c) => c.lane === lane).length
  return {
    id: text(raw.id),
    type,
    input: text(raw.input),
    title: text(raw.title),
    goal: text(raw.goal),
    format: pick(raw.format, FORMATS, "guide"),
    audience: text(raw.audience),
    depth: raw.depth === "deep" ? "deep" : "overview",
    outline: strings(raw.outline),
    sources: picks(raw.source_kinds, KINDS_OF_SOURCE),
    stage: pick(raw.stage, STAGES, "brief"),
    ...(raw.busy === "brief" || raw.busy === "outline" ? { busy: raw.busy } : {}),
    error: text(raw.error),
    createdAt: num(raw.created_at),
    updatedAt: num(raw.updated_at) || num(raw.created_at),
    found: num(raw.found),
    claims: num(raw.claims),
    written: num(raw.written),
    formats: picks(raw.formats, FORMATS),
    ...(FORMATS.includes(raw.making as Format) ? { making: raw.making as Format } : {}),
    ...(Array.isArray(raw.followups) ? { followups: raw.followups.length } : {}),
    suggestions: strings(raw.suggestions),
    ...(pending === "followup" || pending === "rewrite" ? { pending } : {}),
    options: rows(raw.options).map((o) => ({ id: text(o.id), name: text(o.name) })),
    criteria: rows(raw.criteria).map((k) => ({
      id: text(k.id),
      name: text(k.name),
      weight: num(k.weight) || 1,
    })),
    ...(decision
      ? {
          decision: {
            ranking: rows(decision.ranking).map((r) => ({
              option: text(r.option),
              total: num(r.total),
            })),
            ...(text(decision.leader) ? { leader: text(decision.leader) } : {}),
            ...(typeof decision.margin === "number" ? { margin: decision.margin } : {}),
            close: Boolean(decision.close),
          },
        }
      : {}),
    restatement: text(raw.restatement),
    parts: rows(raw.parts).map((p) => ({ id: text(p.id), text: text(p.text) })),
    terms: strings(raw.terms),
    uncheckable: text(raw.uncheckable),
    ...(raw.strictness === "any" || raw.strictness === "reputable"
      ? { strictness: raw.strictness }
      : {}),
    ...(type === "literature" ? { review: reviewOf(raw.review) } : {}),
    ...(funnel && funnel.searched_at
      ? {
          funnel: {
            found: num(funnel.found),
            screened: num(funnel.screened),
            included: num(funnel.included),
          },
        }
      : {}),
    ...(type === "visit" ? { visit: visitOf(raw.visit) } : {}),
    ...(type === "verify" && ledger
      ? { lanes: { for: lanesOf("for"), against: lanesOf("against") } }
      : {}),
    ...(type === "verify" && searches
      ? { searches: { for: strings(searches.for), against: strings(searches.against) } }
      : {}),
    ...(diag
      ? {
          diagnostics: {
            searches: num(diag.searches),
            claims: num(diag.claims),
            cap: num(diag.cap),
            supported: num(diag.supported),
            refused: num(diag.refused),
            unreadable: num(diag.unreadable),
          },
        }
      : {}),
    ...(ledger
      ? {
          ledger: {
            sources: rows(ledger.sources).map((s) => ({
              id: text(s.id),
              title: text(s.title),
              url: text(s.url),
              kind: s.screening ? "papers" : pick(s.kind, KINDS_OF_SOURCE, "articles"),
              ...(text(s.screening) ? { screening: text(s.screening) } : {}),
              ...(type === "literature" ? { paper: paperOf(s) } : {}),
            })),
            claims,
          },
        }
      : {}),
    ...(obj(raw.outputs) ? { outputs: outputsOf(raw.outputs) } : {}),
    ...(Array.isArray(raw.revisions)
      ? {
          revisions: rows(raw.revisions).map((r) => ({
            number: num(r.number) || 1,
            reason: pick(r.reason, ["first", "followup", "rewrite"] as const, "first"),
            questions: strings(r.questions),
            ...(choiceOf(r.model) ? { model: choiceOf(r.model) } : {}),
            at: num(r.at),
            ...(obj(r.outputs) ? { outputs: outputsOf(r.outputs) } : {}),
          })),
        }
      : {}),
  }
}

/** The list route's answer: every mission, and the host's words when Research can't run there. */
export function missionsOf(body: unknown): { missions: HostMission[]; unavailable: string } {
  const b = obj(body)
  return {
    missions: list(b?.missions)
      .map(missionOf)
      .filter((m): m is HostMission => Boolean(m)),
    unavailable: text(b?.unavailable),
  }
}

/** A step's answer: the mission as it now stands. */
export const oneMission = (body: unknown) => missionOf(obj(body)?.mission)

// --- what the screen draws --------------------------------------------------------------------

export const kindOf = (type: HostType): Kind => (type === "literature" ? "review" : type)
export const typeOf = (kind: Kind): HostType => (kind === "review" ? "literature" : kind)

/** The plugin feature a kind needs beyond `research`; a host without it can't start one. */
export const KIND_FEATURE: Record<Kind, string> = {
  learn: "research",
  compare: "research_compare",
  verify: "research_verify",
  review: "research_literature",
  visit: "research_visit",
}

/** Whether the host is still doing the mission's current step, so the screen keeps reading it. */
export const isWorking = (m: HostMission) =>
  !m.error &&
  (Boolean(m.busy) || ["reading", "drafting", "reviewing"].includes(m.stage) || Boolean(m.making))

export function stageOf(m: HostMission): Stage {
  if (m.error) return "failed"
  if (m.stage === "brief") return m.busy ? "drafting" : "brief"
  if (m.stage === "scope") return m.busy ? "outlining" : "scope"
  if (m.stage === "reading") return "reading"
  if (m.stage === "drafting") return "writing"
  if (m.stage === "reviewing") return "reviewing"
  return "done"
}

/** How many pieces the first format is written in, as the host counts `written`. */
function piecesOf(m: HostMission) {
  if (m.type === "compare") return 2 * m.options.length + 1
  if (m.type === "visit") return (m.visit?.covers.length ?? 4) + 1
  if (m.type === "learn" && m.format === "guide") return Math.max(1, m.outline.length)
  return 1
}

/** The claims a typical reading gathers, which the reading bar fills towards. */
function expectedClaims(m: HostMission) {
  if (m.type === "compare") return Math.max(3, m.options.length * m.criteria.length * 1.5)
  if (m.type === "verify") return Math.max(1, m.parts.length) * 6
  if (m.type === "literature") return (m.review?.cap ?? 25) * 4
  if (m.type === "visit") return (m.visit?.covers.length ?? 4) * 8
  return Math.max(1, m.outline.length) * 4
}

const percent = (n: number, of: number) =>
  Math.max(4, Math.min(96, Math.round((n / (of || 1)) * 100)))

/** What a working mission's count says, in the host's own measures. */
function meterFor(m: HostMission): string | undefined {
  if (m.stage === "reading") {
    if (m.type === "verify" && m.lanes) return `${m.lanes.for} for · ${m.lanes.against} against`
    if (m.type === "literature")
      return m.funnel
        ? `${m.funnel.screened} of ${m.funnel.found} screened · ${m.funnel.included} included`
        : "Searching the index"
    return `${m.found} sources · ${m.claims} claims`
  }
  if (m.stage === "drafting") {
    if (m.making) return `Making the ${m.making}`
    if (m.type === "verify") return "Weighing the evidence"
    if (m.type === "literature") return "Finding the themes"
    const n = piecesOf(m)
    return n > 1
      ? `${m.type === "compare" ? "Step" : "Section"} ${Math.min(n, m.written + 1)} of ${n}`
      : "Writing it up"
  }
  return undefined
}

const FORMAT_NAMES: Record<Format, string> = {
  guide: "Guide",
  quiz: "Quiz",
  glossary: "Glossary",
  memo: "Memo",
  verdict: "Verdict",
  review: "Narrative review",
  visit: "Visit guide",
}
export const formatName = (f: Format) => FORMAT_NAMES[f]
export const formatOf = (name: string): Format =>
  (Object.entries(FORMAT_NAMES).find(([, n]) => n === name)?.[0] as Format) ?? "guide"

/** A mission as its card draws it. */
export function cardOf(m: HostMission, who: string, now: number): Mission {
  const stage = stageOf(m)
  const pieces = piecesOf(m)
  const meter = meterFor(m)
  const fill =
    m.stage === "reading"
      ? percent(m.claims, expectedClaims(m))
      : m.stage === "drafting"
        ? percent(m.written, pieces)
        : undefined
  return {
    id: m.id,
    kind: kindOf(m.type),
    who,
    stage,
    at: dayWords(m.createdAt, now),
    title: m.title || m.input.slice(0, 80) || "Research",
    q: m.input,
    goal: m.goal,
    format: formatName(m.format),
    aud: m.audience,
    depth: m.depth,
    outline: m.outline,
    look: Object.fromEntries(m.sources.map((k) => [k, true])),
    src: m.found,
    claims: m.claims,
    part: Math.min(pieces, m.written + 1),
    parts: pieces,
    ...(m.error ? { error: m.error } : {}),
    group: groupOf(m.createdAt, now) === "week" ? "week" : "earlier",
    ...(fill !== undefined ? { fill } : {}),
    ...(meter ? { meter } : {}),
  }
}

const VERDICT_NAMES: Record<VerdictLabel, Verdict> = {
  supported: "Supported",
  partly_supported: "Partly supported",
  disputed: "Disputed",
  not_supported: "Not supported",
  refuted: "Refuted",
  cant_tell: "Can’t tell",
  thin: "Thin evidence",
}

/** A page's host, as a source's line names it. */
export function siteOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return url
  }
}

/** Paragraphs of spans as one run of segments, a space between paragraphs. */
export function segsOf(paragraphs: Span[][]): Seg[] {
  const out: Seg[] = []
  paragraphs.forEach((p, i) =>
    p.forEach((s, j) => {
      const words = i > 0 && j === 0 ? ` ${s.text}` : s.text
      const [first = "", ...more] = s.flagged ? [] : (s.cites ?? [])
      out.push(more.length ? [words, first, more] : [words, first])
    }),
  )
  return out
}

/** Paragraphs kept apart, each a run of words with its claims. */
const parasOf = (paragraphs: Span[][]): Seg[][] =>
  paragraphs.map((p) => segsOf([p])).filter((p) => p.length)

/** A comparison in full: options in the host's ranking order, every score with its reason. */
function memoOf(m: HostMission, memo: NonNullable<Outputs["memo"]>): Memo {
  const ranked = m.decision?.ranking.map((r) => r.option) ?? []
  const order = [
    ...ranked.filter((id) => m.options.some((o) => o.id === id)),
    ...m.options.map((o) => o.id).filter((id) => !ranked.includes(id)),
  ]
  const named = (id: string) => m.options.find((o) => o.id === id)?.name ?? id
  const total = (id: string) => m.decision?.ranking.find((r) => r.option === id)?.total ?? null
  const best = m.decision?.leader ? order.indexOf(m.decision.leader) : -1
  const second = order.find((id, i) => i !== best && memo.ruledOut.every((r) => r.option !== id))
  const cases = new Map(memo.options.map((o) => [o.id, o]))
  return {
    opts: order.map(named),
    rows: m.criteria.map((k) => ({
      name: k.name,
      weight: k.weight,
      cells: order.map((id): Cell => {
        const cell = memo.scores?.[id]?.[k.id]
        const score = cell?.score ?? null
        const why: Seg[] = !cell?.reason
          ? []
          : cell.claims.length > 1
            ? [[cell.reason, cell.claims[0], cell.claims.slice(1)]]
            : [[cell.reason, cell.claims[0] ?? ""]]
        return { score, why, thin: !cell || cell.flagged || !cell.claims.length }
      }),
    })),
    totals: order.map(total),
    best,
    close: m.decision?.close && second ? order.indexOf(second) : -1,
    ...(m.decision?.margin !== undefined ? { margin: m.decision.margin } : {}),
    out: memo.ruledOut
      .map((r) => ({
        option: order.indexOf(r.option),
        row: m.criteria.findIndex((k) => k.id === r.criterion),
        claim: r.claim,
      }))
      .filter((r) => r.option >= 0),
    verdict: parasOf(memo.verdict),
    flip: parasOf(memo.flip),
    cases: order
      .map((id) => cases.get(id))
      .filter((o): o is NonNullable<typeof o> => Boolean(o))
      .map((o) => ({
        name: o.name || named(o.id),
        case: parasOf(o.case),
        answer: parasOf(o.rebuttal),
      })),
    ...(memo.judge ? { judge: memo.judge.model } : {}),
  }
}

const plain = (paragraphs: Span[][]) =>
  paragraphs
    .map((p) => p.map((s) => s.text).join(""))
    .join(" ")
    .trim()

/** The first sentence of some words, for a card's line. */
const firstSentence = (words: string) => words.match(/^.*?[.!?](\s|$)/)?.[0].trim() ?? words

/** A named run, its name not flagged as unsourced: the name is the card's, not a claim. */
function namedRun(name: string, why: Span[][]): Seg[] {
  const segs = segsOf(why)
  if (!segs.length) return []
  return [[`${name}: ${segs[0][0]}`, segs[0][1], segs[0][2]], ...segs.slice(1)]
}

/** What a delivered mission came back with, in the shapes its page draws. */
export function contentOf(m: HostMission, now: number): Content {
  // While a follow-up is writing, the host may overwrite partial output. Keep the saved delivery
  // on screen until it completes, including its original quiz and claim IDs.
  const out =
    (m.type === "learn" && m.pending ? m.revisions?.at(-1)?.outputs : undefined) ?? m.outputs ?? {}
  const ledger = m.ledger ?? { sources: [], claims: [] }
  const src: Content["src"] = {}
  for (const s of ledger.sources)
    src[s.id] = {
      t: s.title || siteOf(s.url),
      site: siteOf(s.url),
      kind: s.kind,
      quote: "",
      url: s.url,
    }
  const cl: Content["cl"] = {}
  for (const c of ledger.claims)
    cl[c.id] = [c.text, c.source, c.snippet, c.confidence === "uncertain"]
  const used = ledger.sources.filter(
    (s) => !s.screening || s.screening === "include" || s.screening === "unsure",
  ).length
  const base: Content = {
    sum: "",
    src,
    cl,
    secs: [],
    stats: statsOf(m),
    nsrc: m.found || used,
    nclaims: m.claims || ledger.claims.length,
    revs: (m.revisions ?? []).map((r) => [revisionLine(r), dayWords(r.at, now)]),
  }

  if (m.type === "compare" && out.memo) {
    const memo = out.memo
    const names = m.options.map((o) => o.name)
    const leader = m.decision?.leader ? m.options.findIndex((o) => o.id === m.decision?.leader) : -1
    const second = m.decision?.ranking.find((r) => r.option !== m.decision?.leader)?.option
    return {
      ...base,
      sum: plain(memo.verdict),
      sumSegs: segsOf(memo.verdict),
      opts: names,
      crit: memo.scores
        ? m.criteria.map((k) => [
            k.name,
            m.options.map((o) => {
              const score = memo.scores?.[o.id]?.[k.id]?.score
              return typeof score === "number" ? Math.max(0, Math.min(5, Math.round(score / 2))) : 0
            }),
          ])
        : undefined,
      best: leader >= 0 ? leader : undefined,
      close: m.decision?.close && second ? m.options.findIndex((o) => o.id === second) : -1,
      ...(memo.scores ? { memo: memoOf(m, memo) } : {}),
      secs: [
        ...memo.options.map((o): [string, Seg[]] => [
          `The case for ${o.name}`,
          segsOf([...o.case, ...o.rebuttal]),
        ]),
        ...(memo.flip.length
          ? [["What would change the pick", segsOf(memo.flip)] as [string, Seg[]]]
          : []),
      ],
    }
  }

  if (m.type === "verify" && out.verdict) {
    const v = out.verdict
    const side = (ids: string[]): Seg[] =>
      [...new Set(ids)].filter((id) => cl[id]).map((id) => [cl[id][0], id])
    return {
      ...base,
      sum: v.why,
      verdict: VERDICT_NAMES[v.label],
      verification: {
        restatement: m.restatement,
        original: m.input,
        terms: m.terms,
        strictness: m.strictness,
        parts: v.parts.map((p) => ({
          ...p,
          text: m.parts.find((part) => part.id === p.part)?.text ?? p.part,
        })),
        independentSources: v.independentSources,
        uncheckedLeads: v.uncheckedLeads,
        checkedAt: v.checkedAt,
        change: parasOf(v.change),
        searches: m.searches,
        findings: ledger.claims.map((claim) => ({
          id: claim.id,
          part: claim.part,
          lane: claim.lane,
          stance: claim.stance,
          judgedParts: [
            ...new Set((v.tags ?? []).filter((t) => t.claim === claim.id).map((t) => t.part)),
          ],
        })),
      },
      pro: side(v.parts.flatMap((p) => p.for)),
      con: side(v.parts.flatMap((p) => p.against)),
      secs: v.change.length ? [["What would change this", segsOf(v.change)]] : [],
    }
  }

  if (m.type === "literature" && out.review) {
    const r = out.review
    const f = r.funnel ?? m.funnel
    const included = f?.included ?? (m.found > 0 ? m.found : undefined)
    const full = r.read?.full
    return {
      ...base,
      nsrc: included ?? base.nsrc,
      sum: `${r.themes.length} ${r.themes.length === 1 ? "theme" : "themes"}${included === undefined ? "" : ` across ${included} papers`}${full === undefined ? "" : `, ${full} read in full`}.`,
      funnel: f
        ? [
            f.found === undefined ? "" : `${f.found} found`,
            f.screened === undefined ? "" : `${f.screened} screened`,
            f.included === undefined ? "" : `${f.included} included`,
            full === undefined ? "" : `${full} read in full`,
          ]
            .filter(Boolean)
            .join(" · ")
        : "",
      review: {
        question: m.goal || m.input,
        themes: r.themes.map((t) => ({ ...t, paragraphs: parasOf(t.paragraphs) })),
        gaps: parasOf(r.gaps),
        funnel: f,
        method: r.method,
        read: r.read,
        dropped: r.dropped,
        disagreements: r.disagreements,
        references: r.references,
        papers: ledger.sources.map((s) => ({ id: s.id, ...(s.paper ?? { authors: [] }) })),
        fields: Object.fromEntries(
          ledger.claims.flatMap((c) => (c.field ? [[c.id, c.field]] : [])),
        ),
      },
      secs: [
        ...r.themes.map((t): [string, Seg[]] => [t.title, segsOf(t.paragraphs)]),
        ...(r.gaps.length ? [["Research gaps", segsOf(r.gaps)] as [string, Seg[]]] : []),
      ],
    }
  }

  if (m.type === "visit" && out.visit) {
    const v = out.visit
    const byClaim = new Map(ledger.claims.map((c) => [c.id, c]))
    const checkedFor = (id: string, c: StoredVisitCard) => {
      const claim = byClaim.get(id)
      return (
        !!claim && claim.visitChecked === true && (!claim.visitPlace || claim.visitPlace === c.id)
      )
    }
    const places = v.cards.filter((c) => c.category === "place")
    const dishes = v.cards.filter((c) => c.category === "dish")
    const venues = v.cards.filter((c) => c.category === "venue")
    const areas = v.cards.filter((c) => c.category === "area")
    const stays = v.cards.filter((c) => c.category === "stay")
    const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
    const parts: [string, string][] = []
    if (places.length) parts.push(["See", count(places.length, "place", "places")])
    if (dishes.length || venues.length)
      parts.push([
        "Eat",
        [
          dishes.length ? count(dishes.length, "dish", "dishes") : "",
          venues.length ? count(venues.length, "place to eat", "places to eat") : "",
        ]
          .filter(Boolean)
          .join(" · "),
      ])
    if (areas.length || stays.length)
      parts.push([
        "Stay",
        [
          areas.length ? count(areas.length, "area", "areas") : "",
          stays.length ? count(stays.length, "hotel", "hotels") : "",
        ]
          .filter(Boolean)
          .join(" · "),
      ])
    const secs: [string, Seg[]][] = [
      ...v.centre.map((s): [string, Seg[]] => [s.title, segsOf(s.paragraphs)]),
    ]
    const city = places.filter((p) => p.group !== "reach")
    const reach = places.filter((p) => p.group === "reach")
    if (city.length) secs.push(["Places to visit", city.flatMap((p) => namedRun(p.name, p.why))])
    if (reach.length) secs.push(["Within reach", reach.flatMap((p) => namedRun(p.name, p.why))])
    if (dishes.length) secs.push(["Dishes to try", dishes.flatMap((d) => namedRun(d.name, d.why))])
    if (venues.length)
      secs.push([
        "Places to eat",
        [
          ...venues.flatMap((w) => namedRun(w.name, w.why)),
          ...(v.hidden
            ? [
                [
                  ` ${count(v.hidden, "more place", "more places")} left out: nothing confirmed every diet you asked for.`,
                  "",
                ] as Seg,
              ]
            : []),
        ],
      ])
    if (areas.length) secs.push(["Where to stay", areas.flatMap((a) => namedRun(a.name, a.why))])
    if (stays.length) secs.push(["Hotels", stays.flatMap((h) => namedRun(h.name, h.why))])
    return {
      ...base,
      sum: plain(v.glance),
      sumSegs: segsOf(v.glance),
      visit: parts,
      visitGuide: {
        brief: m.visit,
        cover: v.cover,
        glance: parasOf(v.glance),
        centre: v.centre.map((s) => ({ title: s.title, paragraphs: parasOf(s.paragraphs) })),
        history: parasOf(v.history),
        cards: v.cards.map((c) => ({
          ...c,
          why: parasOf(c.why),
          history: parasOf(c.history),
          practical: parasOf(c.practical),
          facts: c.facts.filter((f) => checkedFor(f.claim, c)),
          diets: c.diets.filter((d) => checkedFor(d.claim, c)),
        })),
        hidden: v.hidden,
        checkedAt: v.checkedAt,
        located: v.located,
      },
      secs: secs.filter(([, s]) => s.length),
    }
  }

  // A Learn & understand mission: its guide, and the quiz and glossary where they were made.
  const guide = out.guide ?? []
  return {
    ...base,
    sum: guide[0] ? firstSentence(plain(guide[0].paragraphs.slice(0, 1))) : "",
    secs: guide.map((s): [string, Seg[]] => [s.title, segsOf(s.paragraphs)]),
    guide: guide.map((s) => [s.title, parasOf(s.paragraphs), s.question]),
    // Older hosts do not write a separate abstract. Take short, checked excerpts from the
    // opening sections; do not generate or attribute a new claim on the device.
    learnSummary: guide
      .flatMap((s) =>
        segsOf(s.paragraphs)
          .flatMap(([, id, more]) => [id, ...(more ?? [])])
          .filter((id) => id && cl[id] && !cl[id][3])
          .slice(0, 1),
      )
      .filter((id, i, all) => all.indexOf(id) === i)
      .slice(0, 2)
      .map((id): Seg => [cl[id]![0], id]),
    ...(out.quiz
      ? {
          quiz: out.quiz.map((q): [string, string[], number, string] => [
            q.question,
            q.choices,
            q.answer,
            q.cite,
          ]),
        }
      : {}),
    ...(out.glossary
      ? {
          gloss: out.glossary.map((t): [string, string, string] => [t.term, t.definition, t.cite]),
        }
      : {}),
  }
}

/** Reading stats, as the host counted them. A literature review runs no researcher, so has none. */
function statsOf(m: HostMission): [string, string][] {
  const d = m.diagnostics
  if (!d) return []
  return [
    ["Searches", String(d.searches)],
    ["Claims kept", `${d.claims} of ${d.cap}`],
    ["Checked on their page", String(d.supported)],
    ["Passages refused", String(d.refused)],
    ["Pages it couldn’t read again", String(d.unreadable)],
  ]
}

/** How a version came about, in a few words. */
export function revisionLine(r: HostRevision) {
  if (r.reason === "followup") {
    const n = r.questions.length
    return n ? `Added ${n} ${n === 1 ? "question" : "questions"}` : "Added questions"
  }
  if (r.reason === "rewrite") return r.model ? `Rewritten with ${r.model.model}` : "Rewritten"
  return "First version"
}

/** How many questions Missed something? can take now: 3 a round, and the outline holds 12. */
export const missedRoom = (m: HostMission) => Math.max(0, Math.min(3, 12 - m.outline.length))

/** A delivered mission as Markdown, every cited sentence carrying its claim numbers. */
export function markdownOf(m: HostMission, c: Content) {
  const cite = (s: Seg) => {
    const ids = [s[1], ...(s[2] ?? [])].filter(Boolean)
    return ids.length ? ` [${ids.map((id) => id.replace(/^c/, "")).join(", ")}]` : ""
  }
  const run = (segs: Seg[]) =>
    segs
      .map((s) => `${s[0].trimEnd()}${cite(s)}`)
      .join(" ")
      .trim()
  const lines = [`# ${m.title}`, ""]
  if (c.verdict) lines.push(`**${c.verdict}.** ${c.sum}`, "")
  else if (c.opts && c.best !== undefined) lines.push(`**${c.opts[c.best]}.** ${c.sum}`, "")
  else if (c.funnel) lines.push(c.funnel, "")
  else if (c.sumSegs?.length) lines.push(run(c.sumSegs), "")
  if (c.visitGuide) {
    const g = c.visitGuide
    const labels: Record<VisitFactKind, string> = {
      hours: "Hours",
      entry: "Entry",
      duration: "Time to spend",
      best_time: "Best time",
      rate: "A night",
      meals: "Serves",
      booking: "Booking",
    }
    const headings: Record<VisitCardKind, string> = {
      place: "Places to see",
      dish: "Dishes to try",
      venue: "Places to eat",
      area: "Areas to stay",
      stay: "Hotels and stays",
    }
    // Keep the original reading and cited practical facts in the export, including uncertainty.
    for (const section of g.centre)
      lines.push(`## ${section.title}`, "", ...section.paragraphs.flatMap((p) => [run(p), ""]))
    if (g.history.length) lines.push("## History", "", ...g.history.flatMap((p) => [run(p), ""]))
    for (const kind of Object.keys(headings) as VisitCardKind[]) {
      const cards = g.cards.filter((c) => c.category === kind)
      if (!cards.length) continue
      lines.push(`## ${headings[kind]}`, "")
      for (const card of cards) {
        lines.push(`### ${card.name}`, "")
        const sub = [card.kind, card.cuisine, card.area, card.travel, card.price, card.suits]
          .filter(Boolean)
          .join(" · ")
        if (sub) lines.push(sub, "")
        if (card.unconfirmed) lines.push("Unconfirmed.", "")
        for (const p of [...card.why, ...card.history, ...card.practical]) lines.push(run(p), "")
        for (const f of card.facts) lines.push(`- ${labels[f.kind]}: ${run([[f.value, f.claim]])}`)
        for (const d of card.diets)
          lines.push(
            `- ${DIET_NAMES[d.diet]}: ${run([[d.level ?? "level not recorded", d.claim]])}`,
          )
        lines.push("")
      }
    }
    if (g.hidden && g.brief?.diets.length)
      lines.push(
        `${g.hidden} venues omitted because evidence for every requested diet was missing.`,
        "",
      )
  } else {
    for (const [title, segs] of c.secs) lines.push(`## ${title}`, "", run(segs), "")
  }
  if (c.review) {
    const r = c.review
    if (r.disagreements.length) {
      lines.push("## Where findings differ", "")
      for (const d of r.disagreements) {
        if (d.about) lines.push(d.about, "")
        for (const id of [d.a, d.b]) {
          const claim = c.cl[id]
          lines.push(claim ? run([[claim[0], id]]) : "Recorded finding no longer available.")
        }
        lines.push("")
      }
    }
    if (r.method) {
      lines.push("## Search and eligibility", "")
      if (r.method.index) lines.push(`Index: ${r.method.index}`)
      if (r.method.field) lines.push(`Field: ${r.method.field}`)
      if (r.method.fromYear || r.method.toYear)
        lines.push(`Years: ${r.method.fromYear ?? "Any"} – ${r.method.toYear ?? "Now"}`)
      if (r.method.cap !== undefined) lines.push(`Paper limit: ${r.method.cap}`)
      if (r.method.preprints !== undefined)
        lines.push(`Preprints: ${r.method.preprints ? "Allowed" : "Excluded"}`)
      if (r.method.criteria?.length)
        lines.push("", "Inclusion criteria:", ...r.method.criteria.map((t) => `- ${t}`))
      if (r.method.queries?.length)
        lines.push("", "Queries:", ...r.method.queries.map((t) => `- ${t}`))
      lines.push("")
    }
    if (r.references.length)
      lines.push("## References", "", ...r.references.flatMap((ref) => [ref.text, ""]))
  }
  const ids = Object.keys(c.cl)
  if (ids.length) {
    lines.push("## Claims", "")
    for (const id of ids) {
      const [t, sid] = c.cl[id]
      const s = c.src[sid]
      lines.push(`${id.replace(/^c/, "")}. ${t}${s?.url ? ` (${s.url})` : ""}`)
    }
  }
  return lines.join("\n").trim() + "\n"
}

// --- the brief and the outline gate, as forms ---------------------------------------------------

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
]

/** A brief as its form edits it, whatever the kind; each kind posts only its own fields. */
export interface BriefDraft {
  title: string
  goal: string
  audience: string
  format: Format
  depth: Depth
  options: string[]
  criteria: { name: string; weight: number }[]
  restatement: string
  parts: string[]
  terms: string[]
  field: string
  fromYear: string
  toYear: string
  reviewCriteria: string[]
  visit: VisitBrief
}

const EMPTY_VISIT: VisitBrief = {
  place: { name: "", region: "", country: "" },
  covers: [...SECTIONS],
  diets: [],
  dietNote: "",
  month: 0,
  interests: "",
  stayKinds: ["hotel"],
  budget: "any",
  stayNote: "",
  plan: { centre: [], places: [], food: [], stay: [] },
  dayTrips: true,
}

export function briefDraftOf(m: HostMission): BriefDraft {
  return {
    title: m.title,
    goal: m.goal,
    audience: m.audience,
    format: ["guide", "quiz", "glossary"].includes(m.format) ? m.format : "guide",
    depth: m.depth,
    options: m.options.map((o) => o.name),
    criteria: m.criteria.map((k) => ({ name: k.name, weight: k.weight })),
    restatement: m.restatement,
    parts: m.parts.map((p) => p.text),
    terms: m.terms,
    field: m.review?.field ?? "",
    fromYear: m.review?.fromYear ? String(m.review.fromYear) : "",
    toYear: m.review?.toYear ? String(m.review.toYear) : "",
    reviewCriteria: m.review?.criteria ?? [],
    visit: m.visit ?? EMPTY_VISIT,
  }
}

const filled = (lines: string[]) => lines.map((l) => l.trim()).filter(Boolean)

/** The year a form's box holds, or null for none; NaN for one that isn't a year. */
/** A year the host takes, 1800 to next year; NaN for one it won't, null for none. */
const yearOf = (v: string) => {
  const t = v.trim()
  if (!t) return null
  const year = /^\d{4}$/.test(t) ? Number(t) : NaN
  return year >= 1800 && year <= new Date().getFullYear() + 1 ? year : NaN
}

/**
 * What's wrong with a brief before it goes, in the host's own limits, or "" when it can go. A claim
 * the host found it can't check (`uncheckable`) never can.
 */
export function briefProblem(type: HostType, d: BriefDraft, uncheckable = ""): string {
  if (type === "verify") {
    if (uncheckable) return uncheckable
    if (!d.restatement.trim()) return "Say the claim in one sentence"
    const parts = filled(d.parts)
    if (!parts.length || parts.length > 4) return "Check 1 to 4 parts"
    if (filled(d.terms).length > 8) return "Take 8 words at most literally"
    return ""
  }
  if (type === "visit") {
    const v = d.visit
    if (!v.place.name.trim()) return "Name the place to visit"
    if (!v.covers.length) return "Pick at least one thing to cover"
    if (v.covers.includes("stay") && !v.stayKinds.length)
      return "Pick hotels, holiday rentals or both"
    return ""
  }
  if (!d.goal.trim())
    return type === "compare"
      ? "Say what you’re deciding"
      : type === "literature"
        ? "Say the question"
        : "Say the goal"
  if (type === "compare") {
    const opts = filled(d.options)
    if (opts.length < 2 || opts.length > 5) return "Compare 2 to 5 options"
    const crit = d.criteria.filter((k) => k.name.trim())
    if (crit.length < 2 || crit.length > 6) return "Judge on 2 to 6 things"
    return ""
  }
  if (type === "literature") {
    const from = yearOf(d.fromYear)
    const to = yearOf(d.toYear)
    if (Number.isNaN(from) || Number.isNaN(to))
      return `A year is from 1800 to ${new Date().getFullYear() + 1}`
    if (from && to && from > to) return "The first year comes before the last"
    const crit = filled(d.reviewCriteria)
    if (!crit.length || crit.length > 6) return "Give 1 to 6 things a paper must meet"
    return ""
  }
  if (!d.audience.trim()) return "Say who it’s for"
  return ""
}

/** The body `…/brief` takes for the mission's kind. */
export function briefBody(type: HostType, d: BriefDraft): Record<string, unknown> {
  const title = d.title.trim() ? { title: d.title.trim() } : {}
  if (type === "compare")
    return {
      ...title,
      goal: d.goal.trim(),
      audience: d.audience.trim() || "Just me",
      depth: d.depth,
      options: filled(d.options),
      criteria: d.criteria
        .filter((k) => k.name.trim())
        .map((k) => ({
          name: k.name.trim(),
          weight: Math.max(1, Math.min(5, Math.round(k.weight))),
        })),
    }
  if (type === "verify")
    return { restatement: d.restatement.trim(), parts: filled(d.parts), terms: filled(d.terms) }
  if (type === "literature")
    return {
      ...title,
      goal: d.goal.trim(),
      field: d.field.trim(),
      from_year: yearOf(d.fromYear),
      to_year: yearOf(d.toYear),
      criteria: filled(d.reviewCriteria),
    }
  if (type === "visit") {
    const v = d.visit
    const food = v.covers.includes("food")
    const stay = v.covers.includes("stay")
    return {
      ...title,
      place: {
        name: v.place.name.trim(),
        region: v.place.region.trim(),
        country: v.place.country.trim(),
      },
      covers: v.covers,
      diets: food ? v.diets : [],
      diet_note: food ? v.dietNote.trim() : "",
      month: v.month || null,
      interests: v.interests.trim(),
      stay_kinds: stay ? v.stayKinds : [],
      budget: stay ? v.budget : "any",
      stay_note: stay ? v.stayNote.trim() : "",
    }
  }
  return {
    ...title,
    goal: d.goal.trim(),
    audience: d.audience.trim(),
    format: d.format,
    depth: d.depth,
  }
}

/** The outline gate as its form edits it. */
export interface ScopeDraft {
  outline: string[]
  sources: SourceKind[]
  strictness: Strictness
  queries: string[]
  cap: number
  preprints: boolean
  plan: Record<VisitSection, string[]>
  dayTrips: boolean
}

export function scopeDraftOf(m: HostMission): ScopeDraft {
  const visit = m.type === "visit"
  const sources = m.sources.filter((k) =>
    (visit ? VISIT_SOURCES : LEARN_SOURCES).includes(k as never),
  )
  return {
    outline: m.outline,
    sources: sources.length
      ? sources
      : visit
        ? ["official", "guides", "reviews"]
        : ["docs", "articles"],
    strictness: m.strictness ?? "any",
    queries: m.review?.queries.length ? m.review.queries : m.outline,
    cap: m.review?.cap ?? 25,
    preprints: m.review?.preprints ?? true,
    plan: m.visit?.plan ?? { centre: [], places: [], food: [], stay: [] },
    dayTrips: m.visit?.dayTrips ?? true,
  }
}

export function scopeProblem(m: HostMission, d: ScopeDraft): string {
  if (m.type === "literature") {
    const q = filled(d.queries)
    if (!q.length || q.length > 6) return "Search with 1 to 6 queries"
    if (d.cap < 5 || d.cap > 40) return "Review 5 to 40 papers"
    return ""
  }
  if (!d.sources.length) return "Pick at least one kind of source"
  if (m.type === "learn") {
    const o = filled(d.outline)
    if (!o.length) return "Keep at least one section"
    if (o.length > 6) return "The outline holds 6 sections"
  }
  if (m.type === "visit")
    for (const s of m.visit?.covers ?? []) {
      const points = filled(d.plan[s] ?? [])
      if (!points.length) return "Every part needs a point to read for"
      if (points.length > 8) return "A part holds 8 points"
    }
  return ""
}

/** The body `…/start` takes for the mission's kind. */
export function scopeBody(m: HostMission, d: ScopeDraft): Record<string, unknown> {
  if (m.type === "literature")
    return { queries: filled(d.queries), cap: d.cap, preprints: d.preprints }
  if (m.type === "compare") return { source_kinds: d.sources }
  if (m.type === "verify") return { source_kinds: d.sources, strictness: d.strictness }
  if (m.type === "visit") {
    const covers = m.visit?.covers ?? []
    return {
      plan: Object.fromEntries(covers.map((s) => [s, filled(d.plan[s] ?? [])])),
      day_trips: covers.includes("places") && d.dayTrips,
      source_kinds: d.sources,
    }
  }
  return { outline: filled(d.outline), source_kinds: d.sources }
}
