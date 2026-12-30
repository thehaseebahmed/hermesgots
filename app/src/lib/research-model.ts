import {
  BadgeCheckIcon,
  CompassIcon,
  GraduationCapIcon,
  LibraryBigIcon,
  LightbulbIcon,
  MapPinnedIcon,
  ScaleIcon,
  TargetIcon,
  type LucideIcon,
} from "lucide-react"

import type { ModelChoice } from "@/lib/db"
import { formatDate, MONTHS } from "@/lib/format"

// A research mission as data: its types, the readers that make one out of a Host's answer, and the
// words and links its screens say about it. Nothing here reads the device or calls a host, so a
// screen that only draws a delivered mission (the share page) can import it alone.

export type MissionType =
  "learn" | "compare" | "verify" | "literature" | "visit" | "prepare" | "investigate" | "brainstorm"

/** What a mission of a type is written as, which every screen reads rather than asking the type. */
type MissionWriting = {
  /** The plugin feature a mission of the type needs beyond `research`, and what to call it. */
  feature?: { id: string; name: string }
  /** Whether a delivered mission offers other formats, follow-up questions and a rewrite. */
  reworks: boolean
  /** How many pieces its first format is written in. */
  pieces: (mission: Mission) => number
  /** What drafting has done, as the stage strip says it. */
  drafted: (mission: Mission) => string
  /** The claims a typical reading gathers, which the reading third of the strip fills towards. */
  claims: (mission: Mission) => number
  /** What reading has found so far, as the stage strip says it. */
  read: (mission: Mission) => string
}

/** A section per outline point for a guide, else one piece. */
const WRITTEN: MissionWriting = {
  reworks: false,
  pieces: (mission) => (mission.format === "guide" ? Math.max(1, mission.outline.length) : 1),
  drafted: (mission) =>
    mission.format === "guide"
      ? `${mission.written} of ${WRITTEN.pieces(mission)} sections`
      : `${mission.claimCount} claims`,
  claims: (mission) => mission.outline.length * 4,
  read: (mission) => `${mission.found} sources · ${mission.claimCount} claims`,
}

/** A case per option, a rebuttal per option, then the judge. */
const COMPARED: MissionWriting = {
  feature: { id: "research_compare", name: "Compare & decide" },
  reworks: false,
  pieces: (mission) => 2 * mission.options.length + 1,
  drafted: (mission) => `${mission.written} of ${COMPARED.pieces(mission)} steps`,
  claims: (mission) => mission.options.length * mission.criteria.length * 1.5,
  read: WRITTEN.read,
}

/** Two lanes read, one looking for support and one against, then one judge. */
const VERIFIED: MissionWriting = {
  feature: { id: "research_verify", name: "Verify a claim" },
  reworks: false,
  pieces: () => 1,
  drafted: () => "Weighing the evidence",
  claims: (mission) => Math.max(1, mission.verify?.parts.length ?? 1) * 6,
  read: (mission) => {
    const claims = mission.ledger?.claims ?? []
    const of = (lane: Lane) => claims.filter((c) => c.lane === lane).length
    return `${of("for")} for · ${of("against")} against`
  },
}

/** The plugin searches an index, screens, reads what is open and extracts; then one synthesis. */
const REVIEWED: MissionWriting = {
  feature: { id: "research_literature", name: "Literature review" },
  reworks: false,
  pieces: () => 1,
  drafted: () => "Finding the themes",
  claims: (mission) => (mission.review?.cap ?? DEFAULT_CAP) * 4,
  read: (mission) => {
    const funnel = mission.funnel
    if (!funnel) return "Searching the index"
    const read = papersOf(mission.ledger).filter((paper) => paper.level).length
    return `${funnel.screened} of ${funnel.found} screened · ${funnel.included} included · ${read} read`
  },
}

/** The parts of the place the brief asked for; before it is confirmed, all of them. */
const coveredCount = (mission: Mission) => mission.visit?.covers.length ?? VISIT_SECTIONS.length

/** What a visit's named things are called: a restaurant is not a place to see. */
const VISIT_TARGETS: Record<VisitSection, [one: string, many: string]> = {
  centre: ["place", "places"],
  places: ["place", "places"],
  food: ["place to eat", "places to eat"],
  stay: ["place to stay", "places to stay"],
}

/** A section per covered part of the place, after the opening paragraph at a glance. */
const VISITED: MissionWriting = {
  feature: { id: "research_visit", name: "Visit a place" },
  reworks: false,
  pieces: (mission) => coveredCount(mission) + 1,
  drafted: (mission) => `${mission.written} of ${VISITED.pieces(mission)} sections`,
  claims: (mission) => coveredCount(mission) * 8,
  read: (mission) => {
    const named = (mission.ledger?.claims ?? []).filter((c) => c.place)
    const sections = new Set(named.map((c) => c.section).filter((s): s is VisitSection => !!s))
    const only = sections.size === 1 ? [...sections][0] : undefined
    const [one, many] = only ? VISIT_TARGETS[only] : ["place", "places"]
    const count = new Set(named.map((c) => c.place)).size
    return `${mission.found} sources · ${count} ${count === 1 ? one : many}`
  },
}

export const MISSION_TYPES: ({
  id: MissionType
  name: string
  icon: LucideIcon
  example: string
  ready?: boolean
} & Partial<MissionWriting>)[] = [
  {
    id: "learn",
    name: "Learn & understand",
    icon: GraduationCapIcon,
    example: "Explain how transformers work, starting from the basics",
    ready: true,
    ...WRITTEN,
    reworks: true,
  },
  {
    id: "compare",
    name: "Compare & decide",
    icon: ScaleIcon,
    example: "Postgres or Cosmos DB?",
    ready: true,
    ...COMPARED,
  },
  {
    id: "verify",
    name: "Verify a claim",
    icon: BadgeCheckIcon,
    example: "Does evidence support X?",
    ready: true,
    ...VERIFIED,
  },
  {
    id: "literature",
    name: "Literature review",
    icon: LibraryBigIcon,
    example: "What does research say about X?",
    ready: true,
    ...REVIEWED,
  },
  {
    id: "visit",
    name: "Visit a place",
    icon: MapPinnedIcon,
    example: "Hurghada in March, I eat halal. What should I see?",
    ready: true,
    ...VISITED,
  },
  {
    id: "prepare",
    name: "Prepare for something",
    icon: TargetIcon,
    example: "Interview prep, senior engineer",
  },
  {
    id: "investigate",
    name: "Investigate & create",
    icon: CompassIcon,
    example: "Market report on local-first apps",
  },
  { id: "brainstorm", name: "Brainstorm", icon: LightbulbIcon, example: "10 novel feature ideas" },
]

/** A type's entry, with what a type that names none of its writing is written as. */
export const typeOf = (type: MissionType) => {
  const entry = MISSION_TYPES.find((t) => t.id === type) ?? MISSION_TYPES[0]
  return { ...WRITTEN, ...entry }
}

/**
 * A comparison delivers one `memo` and a verification one `verdict`, which aren't among the formats
 * a Learn mission can make.
 */
export type OutputFormat = "guide" | "quiz" | "glossary" | "memo" | "verdict" | "review" | "visit"
export const FORMATS: {
  id: Exclude<OutputFormat, "memo" | "verdict" | "review" | "visit">
  name: string
}[] = [
  { id: "guide", name: "Guide" },
  { id: "quiz", name: "Quiz" },
  { id: "glossary", name: "Glossary" },
]

export type Depth = "overview" | "deep"

export type SourceKind =
  "papers" | "docs" | "articles" | "videos" | "forums" | "official" | "guides" | "reviews"
export const SOURCE_KINDS: { id: SourceKind; name: string }[] = [
  { id: "papers", name: "Papers" },
  { id: "docs", name: "Official docs" },
  { id: "articles", name: "Articles and blogs" },
  { id: "videos", name: "Videos and talks" },
  { id: "forums", name: "Forums" },
]
export const VISIT_SOURCE_KINDS: { id: SourceKind; name: string }[] = [
  { id: "official", name: "Official sites" },
  { id: "guides", name: "Travel guides" },
  { id: "reviews", name: "Reviews" },
  { id: "forums", name: "Forums" },
]

/** Brief → Scope Gate → research (reading, drafting, reviewing) → delivered. */
export type MissionStage = "brief" | "scope" | "reading" | "drafting" | "reviewing" | "delivered"

export interface Source {
  id: string
  title: string
  url: string
  kind: SourceKind
  /** A literature review's paper: the index's metadata, its screening and how much was read. */
  paper?: Paper
}

/** Where a paper stands in a review's screening; `unscreened` is one the cap left unread. */
export type Screening = "found" | "include" | "unsure" | "exclude" | "unscreened"

/** How much of a paper the host read: its open text, the index's abstract, or neither. */
export type EvidenceLevel = "full" | "abstract" | "metadata"

export interface Paper {
  doi: string
  year?: number
  venue: string
  authors: string[]
  preprint: boolean
  screening: Screening
  /** Why it was screened as it was, and the criterion an excluded one failed. */
  reason: string
  fails: string
  /** Absent until the paper has been read. */
  level?: EvidenceLevel
  /** Fields the quote check threw out. */
  dropped: number
}

/** The fields a review extracts from every paper, each a claim with its quote. */
export type ReviewField = "question" | "design" | "sample" | "finding" | "limitation"

/** A ledger entry: what was claimed, where, and the passage that says so. */
export interface Claim {
  id: string
  text: string
  source: string
  snippet: string
  confidence: "supported" | "uncertain"
  /** A comparison's option and criterion the claim was read for. */
  option?: string
  criterion?: string
  /** A verification's: which way the researcher read it, the part it bears on, and its lane. */
  stance?: "supports" | "refutes" | "context"
  part?: string
  lane?: Lane
  /** A review's: the field of its paper the claim is, and the theme it was grouped under. */
  field?: ReviewField
  theme?: string
  /** A visit's: the place or venue it is about, the section it was read for, and the diets it confirms. */
  place?: string
  section?: VisitSection
  diet?: Diet[]
}

/** A verification's two researchers: one looks for support, the other against. */
export type Lane = "for" | "against"

/** A run of text, with the claims behind it, or flagged when no claim backs it. */
export interface Span {
  text: string
  cites?: string[]
  flagged?: boolean
}

export interface Section {
  title: string
  paragraphs: Span[][]
  /** The follow-up question the section answers, in a mission written before follow-ups rewrote it. */
  question?: string
}

/** Questions the user said a delivered mission missed, read for in one round. */
export interface FollowUp {
  questions: string[]
  /** The outline point the round's questions start at. */
  from: number
}

/** Questions one round can add, and how long the outline can grow (`research.py`). */
export const MAX_FOLLOWUPS = 3
export const MAX_OUTLINE = 12

export interface QuizQuestion {
  question: string
  choices: string[]
  answer: number
  cite: string
}

export interface GlossaryTerm {
  term: string
  definition: string
  cite: string
}

export interface Ledger {
  sources: Source[]
  claims: Claim[]
}

export interface Option {
  id: string
  name: string
}

/** What a comparison is judged on; `weight` is 1 (nice to have) to `MAX_WEIGHT` (decisive). */
export interface Criterion {
  id: string
  name: string
  weight: number
}

/** One assertion a claim to verify makes, checked on its own. */
export interface Part {
  id: string
  text: string
}

/**
 * A claim as the plugin read it back: in one neutral sentence, its parts, and the words it takes
 * literally; `uncheckable` is why it can't be settled by evidence, when it can't.
 */
export interface VerifyBrief {
  restatement: string
  parts: Part[]
  terms: string[]
  uncheckable?: string
  /** How strict the reading is about its sources, once the Scope Gate passed. */
  strictness?: Strictness
}

/** Any source, or primary and reputable sources only. */
export type Strictness = "any" | "reputable"

/** A part's stance, as the plugin's `verdict()` worked it out; a thin one leans one `direction`. */
export type PartStance =
  "supported" | "refuted" | "disputed" | "thin" | "not_supported" | "cant_tell"

export type VerdictLabel =
  "supported" | "partly_supported" | "disputed" | "not_supported" | "refuted" | "cant_tell" | "thin"

export interface PartVerdict {
  part: string
  stance: PartStance
  direction: "supports" | "refutes" | null
  /** Independent sources on each side, and the claims that counted for it. */
  supporting: number
  refuting: number
  for: string[]
  against: string[]
}

/** A verification's verdict, worked out by the plugin's code at delivery and stored as it was. */
export interface Verdict {
  label: VerdictLabel
  why: string
  /** Independent sources the verdict rests on, and claims whose page couldn't be read. */
  sources: number
  leads: number
  parts: PartVerdict[]
}

export interface VerdictOutput {
  tags: { claim: string; part: string; stance: string }[]
  verdict: Verdict
  /** What evidence would change the answer. */
  change: Span[][]
  checkedAt: number
}

/** A review as confirmed: the field, the years, what a paper must meet, and the Scope Gate's search. */
export interface ReviewBrief {
  field: string
  fromYear?: number
  toYear?: number
  criteria: string[]
  queries: string[]
  cap: number
  preprints: boolean
}

/** The funnel, counted by the plugin: `found = screened + unscreened`, `screened = included + excluded`. */
export interface Funnel {
  index: string
  searchedAt: number
  found: number
  duplicates: number
  screened: number
  included: number
  unsure: number
  excluded: Record<string, number>
  unscreened: number
}

export interface Theme {
  id: string
  title: string
  paragraphs: Span[][]
  claims: string[]
  /** The papers behind the theme, and how many of them were read in full. */
  papers: number
  full: number
}

export interface ReviewOutput {
  themes: Theme[]
  /** Two findings of different papers, under one theme, that point opposite ways. */
  disagreements: { a: string; b: string; theme: string; about: string }[]
  gaps: Span[][]
  method?: ReviewBrief & { index: string }
  funnel?: Funnel
  /** Included papers by how much of each was read, and the fields the quote check dropped. */
  read: Record<EvidenceLevel, number>
  dropped: number
  /** The reference list, written by the plugin from the index's metadata. */
  references: { source: string; text: string }[]
}

/** The parts of a place a visit can cover; history rides on each place to visit. */
export type VisitSection = "centre" | "places" | "food" | "stay"
/** Each section's heading, and the one word its part of the guide is picked by. */
export const VISIT_SECTIONS: { id: VisitSection; name: string; chip: string }[] = [
  { id: "centre", name: "City centre", chip: "Centre" },
  { id: "places", name: "Places to visit", chip: "See" },
  { id: "food", name: "Food", chip: "Eat" },
  { id: "stay", name: "Where to stay", chip: "Stay" },
]

/** The kinds of named thing a visit's claims are about, as the reading stats count them. */
export type ThingKind = "place" | "venue" | "dish" | "area" | "hotel"
export const THING_KINDS: { id: ThingKind; name: string }[] = [
  { id: "place", name: "Places to visit" },
  { id: "venue", name: "Places to eat" },
  { id: "dish", name: "Dishes" },
  { id: "area", name: "Areas" },
  { id: "hotel", name: "Hotels" },
]

/**
 * What a mission's reading did, as the plugin counts it, so a thin result can be traced: the
 * searches, the claims against the ledger's cap and how many stand as supported, the passages
 * refused, the claims kept on pages that couldn't be read again, and for a visit the claims per section,
 * the named things and the venues the diet rule hides.
 */
export interface Diagnostics {
  searches: number
  claims: number
  cap: number
  supported: number
  refused: number
  unreadable: number
  sections?: Partial<Record<VisitSection, number>>
  things?: Partial<Record<ThingKind, number>>
  hidden?: number
}

/** Where a place to visit is: in the town, or within reach of it. */
export type VisitGroup = "city" | "reach"
export const VISIT_GROUPS: { id: VisitGroup; name: string }[] = [
  { id: "city", name: "In the city" },
  { id: "reach", name: "Within reach" },
]
const GROUP_IDS = VISIT_GROUPS.map((g) => g.id)

/** The kinds of stay a visit looks for: hotels as named places, rentals as the areas to search. */
export type StayKind = "hotel" | "rental"
export const STAY_KINDS: { id: StayKind; name: string }[] = [
  { id: "hotel", name: "Hotels" },
  { id: "rental", name: "Holiday rentals" },
]

export type StayBudget = "any" | "budget" | "mid" | "luxury"
export const STAY_BUDGETS: { id: StayBudget; label: string }[] = [
  { id: "any", label: "Any" },
  { id: "budget", label: "$" },
  { id: "mid", label: "$$" },
  { id: "luxury", label: "$$$" },
]

export type Diet = "vegan" | "vegetarian" | "pescatarian" | "halal" | "kosher" | "gluten_free"
export const DIETS: { id: Diet; name: string }[] = [
  { id: "vegan", name: "Vegan" },
  { id: "vegetarian", name: "Vegetarian" },
  { id: "pescatarian", name: "Pescatarian" },
  { id: "halal", name: "Halal" },
  { id: "kosher", name: "Kosher" },
  { id: "gluten_free", name: "Gluten-free" },
]
/** The needs a wrong label costs most on, whose reported evidence is shown in the warning tone. */
export const STRICT_DIETS: Diet[] = ["halal", "kosher"]

/** A visit as confirmed: the place resolved, what it covers, the diets, and the Scope Gate's plan. */
export interface VisitBrief {
  place: { name: string; region: string; country: string }
  covers: VisitSection[]
  diets: Diet[]
  /** Anything about eating the chips don't name: an allergy, a dish to avoid. */
  dietNote: string
  /** 1 to 12, or absent for any time of year. */
  month?: number
  interests: string
  stay: { kinds: StayKind[]; budget: StayBudget; note: string }
  /** The points each covered section reads for, proposed at the Scope Gate and edited there. */
  plan: Record<VisitSection, string[]>
  /** Whether places within about three hours' travel are included. */
  dayTrips: boolean
}

/** How strong the evidence is that a venue meets a diet, decided by the plugin's code. */
export type DietLevel = "certified" | "stated" | "reported"
export const DIET_LEVEL_NAMES: Record<DietLevel, string> = {
  certified: "Certified",
  stated: "Stated by the venue",
  reported: "Reported",
}

/**
 * A picture of a place, a dish or an area, as the plugin found it on Wikimedia Commons: its address,
 * who took it and under what licence, since every picture the guide draws is credited.
 */
export interface VisitImage {
  url: string
  alt: string
  credit: string
  license: string
  /** The page the picture was found on, where the credit links. */
  page: string
}

/**
 * One key fact a card shows at a glance, such as the hours or a night's rate, each held to the claim
 * that states it as a diet is: a fact no claim states is not drawn.
 */
export const VISIT_FACT_KINDS = [
  "rate",
  "hours",
  "duration",
  "entry",
  "meals",
  "best_time",
  "booking",
] as const
/** In the order a row picks the one fact it has room for: a night's rate first, booking last. */
export type VisitFactKind = (typeof VISIT_FACT_KINDS)[number]
export const VISIT_FACT_NAMES: Record<VisitFactKind, string> = {
  hours: "Hours",
  entry: "Entry",
  duration: "Time to spend",
  best_time: "Best time",
  rate: "A night",
  meals: "Serves",
  booking: "Booking",
}
/** The one fact a card's row leads with, the first of its facts in the registry's order. */
export const leadFact = (facts: VisitFact[] = []) =>
  VISIT_FACT_KINDS.map((kind) => facts.find((fact) => fact.kind === kind)).find(Boolean)

/** The most words a card is scanned by; the plugin asks for as many. */
export const MAX_TAGS = 3

export interface VisitFact {
  kind: VisitFactKind
  value: string
  claim: string
}

/** Where a named thing is on a map, as the plugin looked it up; absent where it found none. */
export interface VisitPoint {
  lat: number
  lng: number
}

/**
 * What every named card carries besides its prose: a few words to scan it by (a hotel's amenities, a
 * place's draw), the facts a source states, the point it stands on, and the area card it is in.
 */
export interface VisitStructure {
  /** Absent on a guide written before cards carried them, as a frozen share's are. */
  tags?: string[]
  facts?: VisitFact[]
  point?: VisitPoint
  /** The id of the area to stay in that it is in, where it is in one. */
  areaId?: string
}

export interface VisitPlace extends VisitStructure {
  id: string
  name: string
  /** What it is: a mosque, a museum, a beach. */
  kind: string
  area: string
  group: VisitGroup
  /** How far a place within reach is, where a source says. */
  travel: string
  why: Span[][]
  history: Span[][]
  /** Hours and entry, only where a source states them. */
  practical: Span[][]
  image?: VisitImage
  /** Known only from a page that couldn't be fetched again. */
  unconfirmed: boolean
  checkedAt: number
}

export interface VisitVenue extends VisitStructure {
  id: string
  name: string
  area: string
  cuisine: string
  price: string
  why: Span[][]
  /** One per diet the visit asked for: every one is met, or the venue isn't listed. */
  diets: { diet: Diet; level: DietLevel; claim: string }[]
  image?: VisitImage
  unconfirmed: boolean
  checkedAt: number
}

/**
 * An area to stay in: why it suits this visit, who it suits, and how far it is from what the guide
 * covers. A holiday rental is never a listing, which changes by the day and which the rental sites
 * don't let a bot read: the area is the finding, and the reader searches it themselves.
 */
/** An area is scanned by its words alone: the plugin states no facts, point or area for one. */
export interface VisitArea extends Pick<VisitStructure, "tags"> {
  id: string
  name: string
  /** Who it suits, in a few words: "Families, divers". */
  suits: string
  why: Span[][]
  image?: VisitImage
  /** Known only from a page that couldn't be fetched again. */
  unconfirmed: boolean
  checkedAt: number
}

/** A hotel, named where a source names it, with its price band and what was said about it. */
export interface VisitStay extends VisitStructure {
  id: string
  name: string
  /** What it is: a resort, a boutique hotel, a guesthouse. */
  kind: string
  area: string
  price: string
  why: Span[][]
  /** What a source says about booking: rates, the season, what's included. */
  practical: Span[][]
  image?: VisitImage
  unconfirmed: boolean
  checkedAt: number
}

export interface VisitOutput {
  cover?: VisitImage
  glance: Span[][]
  centre: Section[]
  history: Span[][]
  places: VisitPlace[]
  dishes: { name: string; line: Span[][]; image?: VisitImage }[]
  venues: VisitVenue[]
  /** Venues found that nothing confirmed meet every diet, which are left out. */
  hidden: number
  areas: VisitArea[]
  stays: VisitStay[]
  checkedAt: number
  /** The parts whose map points the plugin has looked up, each once, when a reader opened it. */
  located: VisitSection[]
}

export const MAX_PLAN_POINTS = 8

/** The plan as it stands before the Scope Gate proposes one: nothing to read for. */
export const NO_PLAN: VisitBrief["plan"] = { centre: [], places: [], food: [], stay: [] }

/** The stay nobody asked for, posted as such rather than left off the brief. */
export const NO_STAY: VisitBrief["stay"] = { kinds: [], budget: "any", note: "" }

export const MAX_QUERIES = 6
export const MAX_REVIEW_CRITERIA = 6
export const MIN_CAP = 5
export const DEFAULT_CAP = 25
export const MAX_CAP = 40

export const MAX_PARTS = 4
export const MAX_TERMS = 8

export const MIN_OPTIONS = 2
export const MAX_OPTIONS = 5
export const MIN_CRITERIA = 2
export const MAX_CRITERIA = 6
export const MAX_WEIGHT = 5
export const MAX_SCORE = 10

/** The judge's score of one option on one criterion; `flagged` when no claim backs it. */
export interface Cell {
  score: number | null
  reason: string
  claims: string[]
  flagged: boolean
}

export interface MemoOption extends Option {
  /** The option's advocate's case, then its answer to the others'. */
  case: Span[][]
  rebuttal: Span[][]
}

export interface Memo {
  options: MemoOption[]
  /** By option id, then criterion id; absent until the judge has scored. */
  scores?: Record<string, Record<string, Cell>>
  /** An option a claim shows can't work on a criterion at all. */
  ruledOut: { option: string; criterion: string; claim: string }[]
  verdict: Span[][]
  flip: Span[][]
  /** The model that judged; absent for the profile's own. */
  judgedBy?: ModelChoice
}

/** The ranking, worked out by the plugin's code from the scores and weights, never by a model. */
export interface Decision {
  ranking: { option: string; total: number; ruledOut: boolean; thin: string[] }[]
  leader?: string
  margin?: number
  close: boolean
}

export interface Outputs {
  memo?: Memo
  guide?: Section[]
  quiz?: QuizQuestion[]
  glossary?: GlossaryTerm[]
  verdict?: VerdictOutput
  review?: ReviewOutput
  visit?: VisitOutput
}

/** One version of what a mission delivered, kept by the plugin, and why it was written. */
export interface Revision {
  number: number
  reason: "first" | "followup" | "rewrite"
  /** A follow-up's questions. */
  questions?: string[]
  /** The model a rewrite used; absent for the profile's own. */
  model?: ModelChoice
  claims: number
  at: number
  outline: string[]
  outputs: Outputs
}

export interface Mission {
  id: string
  /** The bot whose plugin runs it. */
  profileId: string
  type: MissionType
  /** What the user typed. */
  input: string
  title: string
  goal: string
  format: OutputFormat
  audience: string
  depth: Depth
  outline: string[]
  sources: SourceKind[]
  stage: MissionStage
  /** A model call the plugin is making: reading the question back, or proposing the outline. */
  busy?: "brief" | "outline"
  /** Why the current step failed; `retryMission` runs it again. */
  error?: string
  createdAt: number
  /**
   * When the Host last wrote anything into the mission — the clock its row's unread dot measures
   * against a read mark, as a chat's record does. `createdAt` when the Host names none.
   */
  updatedAt: number
  /** Sources the researcher took claims from, and the claims, so far. */
  found: number
  claimCount: number
  /** Sections (or 1 for a quiz or glossary) of the first format written so far. */
  written: number
  /** Formats made from the ledger, in order, and the one being made. */
  formats: OutputFormat[]
  making?: OutputFormat
  /** Follow-up rounds so far; absent when the bot's plugin can't take follow-ups. */
  followups?: FollowUp[]
  /** Questions the model thinks the delivered mission leaves open. */
  suggestions: string[]
  /** Every version delivered so far; absent when the bot's plugin keeps none. */
  revisions?: Revision[]
  /** A rewrite under way: a follow-up's (read for first) or another model's. */
  pending?: { reason: "followup" | "rewrite"; questions?: string[] }
  /** The model the main agent ran the research on; absent when the plugin doesn't say. */
  researcher?: ModelChoice
  /** The model the mission writes with, when not the profile's own. */
  writer?: ModelChoice
  /** A comparison's options and criteria, and the model that judges it when not the bot's own. */
  options: Option[]
  criteria: Criterion[]
  judge?: ModelChoice
  decision?: Decision
  /** A verification's read-back; absent for every other type. */
  verify?: VerifyBrief
  /** A verification's verdict as stored at delivery, and each lane's web searches. */
  verdict?: Verdict
  searches?: Record<Lane, string[]>
  /** A literature review's confirmed brief and scope, and its funnel once it has searched. */
  review?: ReviewBrief
  funnel?: Funnel
  /** A visit's confirmed brief and, once past the Scope Gate, its plan. */
  visit?: VisitBrief
  /** Only once the mission itself has been read, not from the list. */
  ledger?: Ledger
  diagnostics?: Diagnostics
  outputs?: Outputs
}

const pick = <T extends string>(value: unknown, options: readonly T[], fallback: T) =>
  options.includes(value as T) ? (value as T) : fallback
const text = (value: unknown) => (typeof value === "string" ? value : "")
const list = (value: unknown) => (Array.isArray(value) ? value : [])
const spans = (value: unknown) => list(value) as Span[][]
const STAGES = ["brief", "scope", "reading", "drafting", "reviewing", "delivered"] as const

/** Whether a mission is past its Scope Gate, so a researcher has read (or is reading) for it. */
export const pastScope = (mission: Mission) =>
  STAGES.indexOf(mission.stage) > STAGES.indexOf("scope")

/**
 * Whether a mission has stats worth opening: a researcher has read for it. The plugin sends none for
 * a type it reads itself, so the type needs no test of its own here.
 */
export function hasReadingStats(
  mission: Mission,
): mission is Mission & { diagnostics: Diagnostics } {
  return Boolean(mission.diagnostics) && pastScope(mission)
}
const FORMAT_IDS = ["guide", "quiz", "glossary", "memo", "verdict", "review", "visit"] as const
const KIND_IDS: string[] = [...SOURCE_KINDS, ...VISIT_SOURCE_KINDS].map((kind) => kind.id)

function toOutputs(raw: unknown): Outputs | undefined {
  const outputs = raw as Record<string, Record<string, unknown>> | undefined
  return (
    outputs && {
      memo: outputs.memo && toMemo(outputs.memo),
      guide: outputs.guide && (list(outputs.guide.sections) as Section[]),
      quiz: outputs.quiz && (list(outputs.quiz.questions) as QuizQuestion[]),
      glossary: outputs.glossary && (list(outputs.glossary.terms) as GlossaryTerm[]),
      verdict: outputs.verdict && toVerdictOutput(outputs.verdict),
      review: outputs.review && toReviewOutput(outputs.review),
      visit: outputs.visit && toVisitOutput(outputs.visit),
    }
  )
}

const ids = (value: unknown) => list(value).filter((id): id is string => typeof id === "string")

/** The values in `value` that are one of `options`, in the order they arrived. */
const picks = <T extends string>(value: unknown, options: readonly T[]) =>
  ids(value).filter((one): one is T => options.includes(one as T))

/** A paragraph's spans as a Markdown line carries them, its citations spliced in. */
const proseOf = (paragraphs: Span[][], cite: (ids?: string[]) => string) =>
  paragraphs.map((paragraph) =>
    paragraph.map((s) => `${s.text}${s.flagged ? " (no source)" : cite(s.cites)}`).join(""),
  )

export const VERDICT_NAMES: Record<VerdictLabel, string> = {
  supported: "Supported",
  partly_supported: "Partly supported",
  disputed: "Disputed",
  not_supported: "Not supported",
  refuted: "Refuted",
  cant_tell: "Can't tell",
  thin: "Thin evidence",
}

const LABELS = Object.keys(VERDICT_NAMES) as VerdictLabel[]
const PART_STANCES = LABELS.filter((label): label is PartStance => label !== "partly_supported")

function toVerdict(raw: unknown): Verdict | undefined {
  const verdict = raw as Record<string, unknown> | null | undefined
  if (!verdict || !LABELS.includes(verdict.label as VerdictLabel)) return undefined
  return {
    label: verdict.label as VerdictLabel,
    why: text(verdict.why),
    sources: Number(verdict.sources) || 0,
    leads: Number(verdict.leads) || 0,
    parts: list(verdict.parts).map((row: Record<string, unknown>) => ({
      part: text(row.part),
      stance: pick(row.stance, PART_STANCES, "cant_tell"),
      direction: row.direction === "supports" || row.direction === "refutes" ? row.direction : null,
      supporting: Number(row.supporting) || 0,
      refuting: Number(row.refuting) || 0,
      for: ids(row.for),
      against: ids(row.against),
    })),
  }
}

function toVerdictOutput(raw: Record<string, unknown>): VerdictOutput | undefined {
  const verdict = toVerdict(raw.verdict)
  return (
    verdict && {
      tags: list(raw.tags) as VerdictOutput["tags"],
      verdict,
      change: spans(raw.change),
      checkedAt: Number(raw.checked_at) || 0,
    }
  )
}

/** A count the plugin sent, or 0 for anything that isn't one: never a word, never below zero. */
const nonNegative = (value: unknown) => (typeof value === "number" && value >= 0 ? value : 0)

function counts<K extends string>(raw: unknown, keys: readonly K[]) {
  if (!raw || typeof raw !== "object") return undefined
  const out: Partial<Record<K, number>> = {}
  for (const key of keys)
    if (key in raw) out[key] = nonNegative((raw as Record<string, unknown>)[key])
  return out
}

export function toDiagnostics(raw: unknown): Diagnostics | undefined {
  const d = raw as Record<string, unknown> | null | undefined
  if (!d || typeof d !== "object") return undefined
  return {
    searches: nonNegative(d.searches),
    claims: nonNegative(d.claims),
    cap: nonNegative(d.cap),
    supported: nonNegative(d.supported),
    refused: nonNegative(d.refused),
    unreadable: nonNegative(d.unreadable),
    sections: counts(
      d.sections,
      VISIT_SECTIONS.map((s) => s.id),
    ),
    things: counts(
      d.things,
      THING_KINDS.map((k) => k.id),
    ),
    hidden: d.hidden === undefined ? undefined : nonNegative(d.hidden),
  }
}

function toSearches(raw: unknown): Mission["searches"] {
  const searches = raw as Record<string, unknown> | null | undefined
  return searches && typeof searches === "object"
    ? { for: ids(searches.for), against: ids(searches.against) }
    : undefined
}

const year = (value: unknown) => (typeof value === "number" && value > 0 ? value : undefined)

function toReview(raw: unknown): ReviewBrief | undefined {
  const review = raw as Record<string, unknown> | null | undefined
  if (!review || typeof review !== "object") return undefined
  return {
    field: text(review.field),
    fromYear: year(review.from_year),
    toYear: year(review.to_year),
    criteria: ids(review.criteria),
    queries: ids(review.queries),
    cap: Number(review.cap) || DEFAULT_CAP,
    preprints: review.preprints !== false,
  }
}

const SECTION_IDS = VISIT_SECTIONS.map((s) => s.id)
const DIET_IDS = DIETS.map((d) => d.id)
const STAY_KIND_IDS = STAY_KINDS.map((k) => k.id)
const BUDGET_IDS = STAY_BUDGETS.map((b) => b.id)

function toVisit(raw: unknown): VisitBrief | undefined {
  const visit = raw as Record<string, unknown> | null | undefined
  if (!visit || typeof visit !== "object") return undefined
  const place = (visit.place ?? {}) as Record<string, unknown>
  const plan = (visit.plan ?? {}) as Record<string, unknown>
  const month = Number(visit.month)
  return {
    place: { name: text(place.name), region: text(place.region), country: text(place.country) },
    covers: picks(visit.covers, SECTION_IDS),
    diets: picks(visit.diets, DIET_IDS),
    dietNote: text(visit.diet_note),
    month: month >= 1 && month <= 12 ? month : undefined,
    interests: text(visit.interests),
    stay: {
      kinds: picks(visit.stay_kinds, STAY_KIND_IDS),
      budget: pick(visit.budget, BUDGET_IDS, "any"),
      note: text(visit.stay_note),
    },
    plan: {
      centre: ids(plan.centre),
      places: ids(plan.places),
      food: ids(plan.food),
      stay: ids(plan.stay),
    },
    dayTrips: visit.day_trips !== false,
  }
}

const LEVEL_IDS = Object.keys(DIET_LEVEL_NAMES) as DietLevel[]

/** A picture, or nothing where the plugin found none or sent no address. */
function toVisitImage(raw: unknown): VisitImage | undefined {
  const image = raw as Record<string, unknown> | null | undefined
  if (!image || typeof image !== "object" || !/^https?:\/\//.test(text(image.url))) return undefined
  return {
    url: text(image.url),
    alt: text(image.alt),
    credit: text(image.credit),
    license: text(image.license),
    page: /^https?:\/\//.test(text(image.page)) ? text(image.page) : "",
  }
}

/** A card's tags, facts, point and area, each left out where the plugin sent nothing usable. */
function toStructure(raw: Record<string, unknown>): VisitStructure {
  const point = raw.point as Record<string, unknown> | null | undefined
  const lat = Number(point?.lat)
  const lng = Number(point?.lng)
  return {
    tags: list(raw.tags)
      .filter((tag): tag is string => typeof tag === "string" && !!tag.trim())
      .slice(0, MAX_TAGS),
    facts: list(raw.facts)
      .map((f: Record<string, unknown>) => ({
        kind: f.kind as VisitFactKind,
        value: text(f.value),
        claim: text(f.claim),
      }))
      .filter((f) => VISIT_FACT_KINDS.includes(f.kind) && f.value && f.claim),
    point:
      point &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180 &&
      (lat || lng)
        ? { lat, lng }
        : undefined,
    areaId: text(raw.area_id) || undefined,
  }
}

function toVisitOutput(raw: Record<string, unknown>): VisitOutput {
  const at = (value: unknown) => Number(value) || 0
  return {
    cover: toVisitImage(raw.cover),
    glance: spans(raw.glance),
    centre: list(raw.centre) as Section[],
    history: spans(raw.history),
    places: list(raw.places).map((p: Record<string, unknown>) => ({
      id: text(p.id),
      name: text(p.name),
      kind: text(p.kind),
      area: text(p.area),
      group: pick(p.group, GROUP_IDS, "city"),
      travel: text(p.travel),
      why: spans(p.why),
      history: spans(p.history),
      practical: spans(p.practical),
      image: toVisitImage(p.image),
      ...toStructure(p),
      unconfirmed: Boolean(p.unconfirmed),
      checkedAt: at(p.checked_at),
    })),
    dishes: list(raw.dishes).map((d: Record<string, unknown>) => ({
      name: text(d.name),
      line: spans(d.line),
      image: toVisitImage(d.image),
    })),
    venues: list(raw.venues).map((v: Record<string, unknown>) => ({
      id: text(v.id),
      name: text(v.name),
      area: text(v.area),
      cuisine: text(v.cuisine),
      price: text(v.price),
      why: spans(v.why),
      diets: list(v.diets)
        .map((d: Record<string, unknown>) => ({
          diet: d.diet as Diet,
          level: pick(d.level, LEVEL_IDS, "reported"),
          claim: text(d.claim),
        }))
        .filter((d) => DIET_IDS.includes(d.diet)),
      image: toVisitImage(v.image),
      ...toStructure(v),
      unconfirmed: Boolean(v.unconfirmed),
      checkedAt: at(v.checked_at),
    })),
    hidden: Number(raw.hidden) || 0,
    areas: list(raw.areas).map((a: Record<string, unknown>) => ({
      id: text(a.id),
      name: text(a.name),
      suits: text(a.suits),
      why: spans(a.why),
      image: toVisitImage(a.image),
      tags: toStructure(a).tags,
      unconfirmed: Boolean(a.unconfirmed),
      checkedAt: at(a.checked_at),
    })),
    stays: list(raw.stays).map((h: Record<string, unknown>) => ({
      id: text(h.id),
      name: text(h.name),
      kind: text(h.kind),
      area: text(h.area),
      price: text(h.price),
      why: spans(h.why),
      practical: spans(h.practical),
      image: toVisitImage(h.image),
      ...toStructure(h),
      unconfirmed: Boolean(h.unconfirmed),
      checkedAt: at(h.checked_at),
    })),
    checkedAt: at(raw.checked_at),
    located: list(raw.located).filter((id): id is VisitSection =>
      VISIT_SECTIONS.some((section) => section.id === id),
    ),
  }
}

function toFunnel(raw: unknown): Funnel | undefined {
  const funnel = raw as Record<string, unknown> | null | undefined
  if (!funnel || typeof funnel !== "object" || !funnel.searched_at) return undefined
  const excluded: Record<string, number> = {}
  for (const [reason, count] of Object.entries((funnel.excluded as object | null) ?? {}))
    if (typeof count === "number") excluded[reason] = count
  const count = (value: unknown) => Number(value) || 0
  return {
    index: text(funnel.index),
    searchedAt: count(funnel.searched_at),
    found: count(funnel.found),
    duplicates: count(funnel.duplicates),
    screened: count(funnel.screened),
    included: count(funnel.included),
    unsure: count(funnel.unsure),
    excluded,
    unscreened: count(funnel.unscreened),
  }
}

const SCREENINGS = ["found", "include", "unsure", "exclude", "unscreened"] as const
const LEVELS = ["full", "abstract", "metadata"] as const

function toSource(raw: Record<string, unknown>): Source {
  const source = raw as unknown as Source
  if (!SCREENINGS.includes(raw.screening as Screening)) return source
  return {
    id: text(raw.id),
    title: text(raw.title),
    url: text(raw.url),
    kind: "papers",
    paper: {
      doi: text(raw.doi),
      year: year(raw.year),
      venue: text(raw.venue),
      authors: ids(raw.authors),
      preprint: Boolean(raw.preprint),
      screening: raw.screening as Screening,
      reason: text(raw.screen_reason),
      fails: text(raw.screen_fails),
      level: LEVELS.find((level) => level === raw.evidence_level),
      dropped: Number(raw.dropped) || 0,
    },
  }
}

function toReviewOutput(raw: Record<string, unknown>): ReviewOutput {
  const read = (raw.read ?? {}) as Record<string, unknown>
  const method = toReview(raw.method)
  return {
    themes: list(raw.themes).map((theme: Record<string, unknown>) => ({
      id: text(theme.id),
      title: text(theme.title),
      paragraphs: spans(theme.paragraphs),
      claims: ids(theme.claims),
      papers: Number(theme.papers) || 0,
      full: Number(theme.full) || 0,
    })),
    disagreements: list(raw.disagreements).map((pair: Record<string, unknown>) => ({
      a: text(pair.a),
      b: text(pair.b),
      theme: text(pair.theme),
      about: text(pair.about),
    })),
    gaps: spans(raw.gaps),
    method: method && { ...method, index: text((raw.method as Record<string, unknown>).index) },
    funnel: toFunnel(raw.funnel),
    read: {
      full: Number(read.full) || 0,
      abstract: Number(read.abstract) || 0,
      metadata: Number(read.metadata) || 0,
    },
    dropped: Number(raw.dropped) || 0,
    references: list(raw.references).map((ref: Record<string, unknown>) => ({
      source: text(ref.source),
      text: text(ref.text),
    })),
  }
}

function toMemo(raw: Record<string, unknown>): Memo {
  const rows = (value: unknown) =>
    Array.isArray(value) ? (value as Record<string, unknown>[]) : []
  const scores = raw.scores as Memo["scores"] | undefined
  return {
    options: rows(raw.options).map((o) => ({
      id: text(o.id),
      name: text(o.name),
      case: spans(o.case),
      rebuttal: spans(o.rebuttal),
    })),
    scores: scores && Object.keys(scores).length ? scores : undefined,
    ruledOut: rows(raw.ruled_out).map((r) => ({
      option: text(r.option),
      criterion: text(r.criterion),
      claim: text(r.claim),
    })),
    verdict: spans(raw.verdict),
    flip: spans(raw.flip),
    judgedBy: toChoice(raw.judged_by),
  }
}

function toDecision(raw: unknown): Decision | undefined {
  const decision = raw as Record<string, unknown> | undefined
  if (!decision) return undefined
  return {
    ranking: list(decision.ranking).map((row: Record<string, unknown>) => ({
      option: text(row.option),
      total: Number(row.total) || 0,
      ruledOut: Boolean(row.ruled_out),
      thin: list(row.thin).filter((id): id is string => typeof id === "string"),
    })),
    leader: text(decision.leader) || undefined,
    margin: typeof decision.margin === "number" ? decision.margin : undefined,
    close: Boolean(decision.close),
  }
}

const toOptions = (raw: unknown): Option[] =>
  list(raw).map((o: Record<string, unknown>) => ({ id: text(o.id), name: text(o.name) }))

const toCriteria = (raw: unknown): Criterion[] =>
  list(raw).map((k: Record<string, unknown>) => ({
    id: text(k.id),
    name: text(k.name),
    weight: Number(k.weight) || 1,
  }))

function toVerify(raw: Record<string, unknown>): VerifyBrief {
  return {
    restatement: text(raw.restatement),
    parts: list(raw.parts).map((p: Record<string, unknown>) => ({
      id: text(p.id),
      text: text(p.text),
    })),
    terms: ids(raw.terms),
    uncheckable: text(raw.uncheckable) || undefined,
    strictness:
      raw.strictness === "any" || raw.strictness === "reputable" ? raw.strictness : undefined,
  }
}

function toChoice(raw: unknown): ModelChoice | undefined {
  const choice = raw as Record<string, unknown> | null | undefined
  return choice && typeof choice.model === "string"
    ? { provider: text(choice.provider), model: choice.model }
    : undefined
}

const REASONS = ["first", "followup", "rewrite"] as const

function toRevision(raw: Record<string, unknown>): Revision {
  return {
    number: Number(raw.number) || 1,
    reason: pick(raw.reason, REASONS, "first"),
    questions: Array.isArray(raw.questions)
      ? raw.questions.filter((q): q is string => typeof q === "string")
      : undefined,
    model: toChoice(raw.model),
    claims: Number(raw.claims) || 0,
    at: Number(raw.at) || 0,
    outline: list(raw.outline).filter((p): p is string => typeof p === "string"),
    outputs: toOutputs(raw.outputs) ?? {},
  }
}

export function toMission(raw: Record<string, unknown>, profileId: string): Mission {
  const ledger = raw.ledger as Record<string, unknown> | undefined
  const pending = raw.pending as Record<string, unknown> | null | undefined
  return {
    id: text(raw.id),
    profileId,
    type: MISSION_TYPES.find((t) => t.id === raw.type)?.id ?? "learn",
    input: text(raw.input),
    title: text(raw.title),
    goal: text(raw.goal),
    format: pick(raw.format, FORMAT_IDS, "guide"),
    audience: text(raw.audience),
    depth: raw.depth === "deep" ? "deep" : "overview",
    outline: list(raw.outline).filter((p): p is string => typeof p === "string"),
    sources: list(raw.source_kinds).filter((k): k is SourceKind => KIND_IDS.includes(k)),
    stage: pick(raw.stage, STAGES, "brief"),
    busy: raw.busy === "brief" || raw.busy === "outline" ? raw.busy : undefined,
    error: text(raw.error) || undefined,
    createdAt: Number(raw.created_at) || Date.now(),
    updatedAt: Number(raw.updated_at) || Number(raw.created_at) || Date.now(),
    found: Number(raw.found) || 0,
    claimCount: Number(raw.claims) || 0,
    written: Number(raw.written) || 0,
    formats: list(raw.formats).filter((f): f is OutputFormat => FORMAT_IDS.includes(f)),
    making: FORMAT_IDS.find((f) => f === raw.making),
    followups: Array.isArray(raw.followups)
      ? (raw.followups as Record<string, unknown>[]).map((round) => ({
          questions: list(round.questions).filter((q): q is string => typeof q === "string"),
          from: Number(round.from) || 0,
        }))
      : undefined,
    suggestions: list(raw.suggestions).filter((q): q is string => typeof q === "string"),
    revisions: Array.isArray(raw.revisions)
      ? (raw.revisions as Record<string, unknown>[]).map(toRevision)
      : undefined,
    pending:
      pending && (pending.reason === "followup" || pending.reason === "rewrite")
        ? {
            reason: pending.reason,
            questions: list(pending.questions).filter((q): q is string => typeof q === "string"),
          }
        : undefined,
    researcher: toChoice(raw.researcher),
    writer: toChoice(raw.writer),
    options: toOptions(raw.options),
    criteria: toCriteria(raw.criteria),
    judge: toChoice(raw.judge),
    decision: toDecision(raw.decision),
    verify: raw.type === "verify" ? toVerify(raw) : undefined,
    verdict: toVerdict(raw.verdict),
    searches: toSearches(raw.searches),
    review: raw.type === "literature" ? toReview(raw.review) : undefined,
    visit: raw.type === "visit" ? toVisit(raw.visit) : undefined,
    funnel: toFunnel(raw.funnel),
    ledger: ledger && {
      sources: (list(ledger.sources) as Record<string, unknown>[]).map(toSource),
      claims: list(ledger.claims) as Claim[],
    },
    diagnostics: toDiagnostics(raw.diagnostics),
    outputs: toOutputs(raw.outputs),
  }
}

/** Whether the plugin is still doing the mission's current step, so the screen keeps reading it. */
export const isWorking = (m: Mission) =>
  !m.error &&
  (Boolean(m.busy) || ["reading", "drafting", "reviewing"].includes(m.stage) || Boolean(m.making))

/** Waits on the user: the brief, the Scope Gate, or a step that failed. */
export const needsYou = (m: Mission) =>
  Boolean(m.error) || ((m.stage === "brief" || m.stage === "scope") && !m.busy)

/** How a revision came about, in a few words. */
export function revisionReason(revision: Revision) {
  if (revision.reason === "followup")
    return `Answers ${revision.questions?.map((q) => `“${q}”`).join(", ") || "questions it missed"}`
  if (revision.reason === "rewrite")
    return `Rewritten with ${revision.model ? revision.model.model : "the default model"}`
  return "First version"
}

export const claimNumber = (id: string) => Number(id.replace(/^c/, "")) || 0
export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return url
  }
}

export const RESEARCH_STAGES: { id: MissionStage; name: string }[] = [
  { id: "reading", name: "Reading sources" },
  { id: "drafting", name: "Drafting" },
  { id: "reviewing", name: "Reviewing" },
]

/** How many pieces the first format is written in. */
export const pieces = (mission: Mission) => typeOf(mission.type).pieces(mission)

/** A made format as Markdown, its claims numbered and listed with their sources at the end. */
function memoMarkdown(mission: Mission, cite: (ids?: string[]) => string) {
  const memo = mission.outputs?.memo
  const out: string[] = []
  if (!memo) return out
  const prose = (paragraphs: Span[][]) => proseOf(paragraphs, cite)
  const name = (id: string) => memo.options.find((o) => o.id === id)?.name ?? id
  const decision = mission.decision
  if (decision?.leader) {
    out.push(
      `**${name(decision.leader)} leads.**${decision.close ? " It is a close call." : ""}`,
      "",
    )
    out.push(...prose(memo.verdict).flatMap((p) => [p, ""]))
    out.push(
      "| Option | Total | " +
        mission.criteria.map((k) => `${k.name} (×${k.weight})`).join(" | ") +
        " |",
      "|---|---|" + mission.criteria.map(() => "---|").join(""),
    )
    for (const row of decision.ranking)
      out.push(
        `| ${name(row.option)}${row.ruledOut ? " (ruled out)" : ""} | ${row.total} | ` +
          mission.criteria.map((k) => memo.scores?.[row.option]?.[k.id]?.score ?? "–").join(" | ") +
          " |",
      )
    out.push("")
    if (memo.flip.length)
      out.push("## What would change this", "", ...prose(memo.flip).flatMap((p) => [p, ""]))
  }
  for (const option of memo.options)
    out.push(
      `## The case for ${option.name}`,
      "",
      ...prose(option.case).flatMap((p) => [p, ""]),
      ...(option.rebuttal.length
        ? [`### Answering the others`, "", ...prose(option.rebuttal).flatMap((p) => [p, ""])]
        : []),
    )
  return out
}

/** A part's stance as a word, a thin one saying which way it leans. */
export function stanceWord(part: PartVerdict) {
  if (part.stance === "thin")
    return part.direction === "refutes" ? "Thin, leans against" : "Thin, leans for"
  return VERDICT_NAMES[part.stance]
}

export const checkedOn = (at: number) => formatDate(at)

export const LANES: { id: Lane; name: string }[] = [
  { id: "for", name: "For" },
  { id: "against", name: "Against" },
]

/** "1 hotel", "2 hotels", or nothing for none. */
export const counted = (n: number, one: string, many: string) =>
  n ? `${n} ${n === 1 ? one : many}` : ""
const plural = (count: number, one: string) => counted(count, one, `${one}s`) || `0 ${one}s`
export const sourcesLine = (verdict: Verdict) => plural(verdict.sources, "independent source")
export const leadsLine = (verdict: Verdict) => plural(verdict.leads, "unverifiable lead")

/** The verdict a verification shows: the one stored with its output, else the mission's own. */
export const verdictOf = (mission: Mission) => mission.outputs?.verdict?.verdict ?? mission.verdict

/** A part's words, by its id. */
export const partText = (mission: Mission, id: string) =>
  mission.verify?.parts.find((p) => p.id === id)?.text ?? id

/** The verdict as it was stored, the parts, what each lane found and searched, and its flip. */
function verdictMarkdown(mission: Mission, cite: (ids?: string[]) => string) {
  const output = mission.outputs?.verdict
  const verdict = verdictOf(mission)
  if (!verdict) return []
  const ledger = mission.ledger ?? { sources: [], claims: [] }
  const sources = new Map(ledger.sources.map((s) => [s.id, s]))
  const prose = (paragraphs: Span[][]) => proseOf(paragraphs, cite)
  const out = [`**${VERDICT_NAMES[verdict.label]}.** ${verdict.why}`, ""]
  out.push(
    [sourcesLine(verdict), verdict.leads ? leadsLine(verdict) : ""].filter(Boolean).join(" · "),
    "",
    "## Parts",
    "",
    "| Part | Stance | For | Against |",
    "|---|---|---|---|",
    ...verdict.parts.map(
      (p) =>
        `| ${partText(mission, p.part)} | ${stanceWord(p)} | ${p.supporting} | ${p.refuting} |`,
    ),
    "",
  )
  for (const lane of LANES) {
    out.push(`## ${lane.name}`, "")
    for (const claim of ledger.claims.filter((c) => c.lane === lane.id)) {
      const source = sources.get(claim.source)
      out.push(
        `- [${claimNumber(claim.id)}] ${claim.text}${source ? ` [${source.title}](${source.url})` : ""}`,
      )
    }
    const searched = mission.searches?.[lane.id] ?? []
    out.push("", `Searched: ${searched.length ? searched.join("; ") : "none"}`, "")
  }
  if (output?.change.length)
    out.push("## What would change this", "", ...prose(output.change).flatMap((p) => [p, ""]))
  if (output?.checkedAt) out.push(`Checked ${checkedOn(output.checkedAt)}`, "")
  return out
}

/** A mission's sources as its reader counts them: a review's are the papers it included. */
export const sourcesOf = (ledger?: Ledger) =>
  (ledger?.sources ?? []).filter(
    (source) => !source.paper || ["include", "unsure"].includes(source.paper.screening),
  )

export interface PaperRow extends Paper {
  source: Source
  /** The paper's fields the quote check kept, by field. */
  fields: Record<ReviewField, Claim[]>
}

/** A review's included papers, each with what was extracted from it, in the order they were read. */
export function papersOf(ledger?: Ledger): PaperRow[] {
  return sourcesOf(ledger)
    .filter((source) => source.paper)
    .map((source) => {
      const fields: PaperRow["fields"] = {
        question: [],
        design: [],
        sample: [],
        finding: [],
        limitation: [],
      }
      for (const claim of ledger?.claims ?? [])
        if (claim.source === source.id && claim.field) fields[claim.field]?.push(claim)
      return { ...source.paper!, source, fields }
    })
}

export const LEVEL_NAMES: Record<EvidenceLevel, string> = {
  full: "Full text",
  abstract: "Abstract only",
  metadata: "Metadata only",
}

export const SCREENING_NAMES: Record<Screening, string> = {
  found: "Found",
  include: "Included",
  unsure: "Included, unsure",
  exclude: "Screened out",
  unscreened: "Not screened",
}

/** Where a paper stands, in a few words: screened out and why, or how much of it was read. */
export function paperState(paper: Paper) {
  if (paper.screening === "exclude")
    return paper.fails ? `Screened out · ${paper.fails}` : "Screened out"
  if (paper.screening === "include" || paper.screening === "unsure")
    return paper.level ? LEVEL_NAMES[paper.level] : SCREENING_NAMES[paper.screening]
  return SCREENING_NAMES[paper.screening]
}

/** "Okafor et al., 2021": a paper as a table names it, from the index's metadata. */
export function paperCitation(paper: Paper) {
  const last = (name: string) => name.trim().split(/\s+/).at(-1) ?? name
  const [first, second, ...rest] = paper.authors
  const who = !first
    ? ""
    : rest.length
      ? `${last(first)} et al.`
      : second
        ? `${last(first)} & ${last(second)}`
        : last(first)
  return [who, paper.year].filter(Boolean).join(", ")
}

/** The years a review searched, in words. */
export const yearsLine = (review: Pick<ReviewBrief, "fromYear" | "toYear">) =>
  review.fromYear && review.toYear
    ? `${review.fromYear} to ${review.toYear}`
    : review.fromYear
      ? `Since ${review.fromYear}`
      : review.toYear
        ? `Up to ${review.toYear}`
        : "Any year"

/** The funnel in one line per count, as the review's method states it. */
export function funnelLines(funnel: Funnel) {
  const excluded = Object.entries(funnel.excluded)
  return [
    `${funnel.found} found in ${funnel.index}` +
      (funnel.duplicates ? ` (${funnel.duplicates} repeats folded)` : ""),
    `${funnel.screened} screened` +
      (funnel.unscreened ? `, ${funnel.unscreened} not reached before the cap` : ""),
    `${funnel.included} included` + (funnel.unsure ? ` (${funnel.unsure} unsure)` : ""),
    ...excluded.map(([reason, count]) => `${count} excluded: ${reason}`),
  ]
}

/** How much of the included papers was read, as the review's card states it. */
export function readLine(read: Record<EvidenceLevel, number>) {
  const total = read.full + read.abstract + read.metadata
  return (
    `${read.full} of ${total} read in full · ${read.abstract} at abstract only` +
    (read.metadata ? ` · ${read.metadata} at metadata only` : "")
  )
}

export const droppedLine = (dropped: number) =>
  `${plural(dropped, "extracted field")} dropped by the quote check`

/** The narrative review: its method and funnel, the papers table, themes, disagreements, gaps and references. */
function reviewMarkdown(mission: Mission, cite: (ids?: string[]) => string) {
  const review = mission.outputs?.review
  if (!review) return []
  const prose = (paragraphs: Span[][]) => proseOf(paragraphs, cite)
  const cell = (claims: Claim[]) =>
    claims.map((c) => `${c.text.replace(/\|/g, "/")}${cite([c.id])}`).join(" ") || "–"
  const out = ["A narrative review, not a systematic one.", ""]
  const method = review.method ?? mission.review
  out.push("## Scope and method", "", `Question: ${mission.goal}`)
  if (method) {
    out.push(
      `Index: ${review.method?.index ?? review.funnel?.index ?? ""}` +
        (review.funnel ? `, searched ${checkedOn(review.funnel.searchedAt)}` : ""),
      `Years: ${yearsLine(method)} · Preprints ${method.preprints ? "included" : "left out"} · Up to ${method.cap} papers`,
      "",
      "Queries:",
      ...method.queries.map((q) => `- ${q}`),
      "",
      "Inclusion criteria:",
      ...method.criteria.map((c) => `- ${c}`),
    )
  }
  if (review.funnel) out.push("", ...funnelLines(review.funnel).map((line) => `- ${line}`))
  out.push(
    "",
    readLine(review.read) + (review.dropped ? ` · ${droppedLine(review.dropped)}` : ""),
    "",
  )
  out.push(
    "## Papers",
    "",
    "| Paper | Design | Sample or data | Key findings | Stated limitations | Read |",
    "|---|---|---|---|---|---|",
    ...papersOf(mission.ledger).map(
      (paper) =>
        `| ${paperCitation(paper) || paper.source.title}${paper.preprint ? " (preprint)" : ""} | ` +
        [paper.fields.design, paper.fields.sample, paper.fields.finding, paper.fields.limitation]
          .map(cell)
          .join(" | ") +
        ` | ${paper.level ? LEVEL_NAMES[paper.level] : "–"} |`,
    ),
    "",
  )
  for (const theme of review.themes)
    out.push(
      `## ${theme.title}`,
      "",
      `${plural(theme.papers, "paper")}, ${theme.full} read in full`,
      "",
      ...prose(theme.paragraphs).flatMap((p) => [p, ""]),
    )
  if (review.disagreements.length) {
    out.push("## Where papers disagree", "")
    for (const pair of review.disagreements) out.push(`- ${pair.about}${cite([pair.a, pair.b])}`)
    out.push("")
  }
  if (review.gaps.length)
    out.push("## Gaps and limits of this review", "", ...prose(review.gaps).flatMap((p) => [p, ""]))
  out.push(
    `This review searched one index${review.funnel ? ` (${review.funnel.index})` : ""} and read in full only what is openly available.`,
    "",
  )
  if (review.references.length)
    out.push("## References", "", ...review.references.map((ref) => `- ${ref.text}`), "")
  return out
}

/** A card's facts in one line: "Mosque · El Dahar · About 2 hours by road". */
export const factsLine = (parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ")

/** Any named card of a visit guide: a place to see, a venue, an area or a hotel, with what it is. */
export type VisitThing =
  | { kind: "place"; item: VisitPlace }
  | { kind: "venue"; item: VisitVenue }
  | { kind: "area"; item: VisitArea }
  | { kind: "stay"; item: VisitStay }

/** The line under a card's name, on screen and in the export: what it is, where, its price or reach. */
export function thingFacts(thing: VisitThing) {
  switch (thing.kind) {
    case "place":
      return factsLine([thing.item.kind, thing.item.area, thing.item.travel])
    case "venue":
      return factsLine([thing.item.cuisine, thing.item.area, thing.item.price])
    case "area":
      return thing.item.suits ? `Good for ${thing.item.suits.toLowerCase()}` : ""
    case "stay":
      return factsLine([thing.item.kind, thing.item.area, thing.item.price])
  }
}

/** A place as the brief names it: its name, then its region and country where they add anything. */
export const placeLine = (place: VisitBrief["place"]) =>
  [place.name, place.region, place.country].filter(Boolean).join(", ")

/** A search for a venue on the map, built from its name and where it is: no coordinates are invented. */
export const mapsUrl = (name: string, area: string, place?: VisitBrief["place"]) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    [name, area, place?.name, place?.country].filter(Boolean).join(", "),
  )}`

export const dietName = (diet: Diet) => DIETS.find((d) => d.id === diet)?.name ?? diet

const CONJUNCTION = new Intl.ListFormat("en-GB", { type: "conjunction" })

/** Diets as a sentence names them: "halal", "vegan and gluten-free". */
export const dietsWords = (diets: Diet[]) =>
  CONJUNCTION.format(diets.map((d) => dietName(d).toLowerCase()))

/**
 * A search for homes in an area on Airbnb, built from the area's name and the place: the guide
 * names areas for rentals, never listings, so the reader runs the search with their own dates.
 */
export const rentalsUrl = (area: string, place?: VisitBrief["place"]) =>
  `https://www.airbnb.com/s/${encodeURIComponent(
    [area, place?.name, place?.country].filter(Boolean).join(", "),
  )}/homes`

/**
 * The count of venues left out because nothing confirmed they meet the diets, and nothing at all
 * when no diet was asked for: nothing can be hidden for want of evidence about a diet nobody named.
 */
export const hiddenLine = (hidden: number, diets: Diet[]) =>
  hidden < 1 || !diets.length
    ? ""
    : `${hidden} more ${hidden === 1 ? "place" : "places"} came up, but nothing confirmed ${
        hidden === 1 ? "it's" : "they're"
      } ${dietsWords(diets)}.`

export function visitFacts(visit: VisitBrief) {
  return [
    visit.month ? MONTHS[visit.month - 1] : undefined,
    visit.diets.length ? visit.diets.map(dietName).join(", ") : undefined,
    VISIT_SECTIONS.filter((s) => visit.covers.includes(s.id))
      .map((s) => s.name)
      .join(", "),
  ]
}

/** Whether the guide drew a Food section: dishes, places to eat, or a count of those left out. */
export const hasFood = (visit: VisitOutput) =>
  visit.dishes.length > 0 || visit.venues.length > 0 || visit.hidden > 0

function visitMarkdown(mission: Mission, cite: (ids?: string[]) => string) {
  const visit = mission.outputs?.visit
  const brief = mission.visit
  if (!visit) return []
  const prose = (paragraphs: Span[][]) => proseOf(paragraphs, cite)
  const out: string[] = []
  if (brief) out.push(placeLine(brief.place), "")
  out.push(`Checked on ${checkedOn(visit.checkedAt)}.`, "")
  out.push(...prose(visit.glance).flatMap((p) => [p, ""]))
  if (visit.centre.length) {
    out.push("## City centre", "")
    for (const section of visit.centre)
      out.push(`### ${section.title}`, "", ...prose(section.paragraphs).flatMap((p) => [p, ""]))
  }
  if (visit.places.length) {
    out.push("## Places to visit", "", ...prose(visit.history).flatMap((p) => [p, ""]))
    for (const group of VISIT_GROUPS) {
      const places = visit.places.filter((p) => p.group === group.id)
      if (!places.length) continue
      out.push(`### ${group.name}`, "")
      for (const place of places) {
        const facts = thingFacts({ kind: "place", item: place })
        out.push(
          `**${place.name}**${facts ? ` (${facts})` : ""}${place.unconfirmed ? " · Unconfirmed" : ""}`,
          "",
        )
        out.push(
          ...prose([...place.why, ...place.history, ...place.practical]).flatMap((p) => [p, ""]),
        )
      }
    }
  }
  if (hasFood(visit)) {
    out.push("## Food", "")
    if (visit.dishes.length) {
      out.push("### Dishes to try", "")
      for (const dish of visit.dishes) out.push(`- **${dish.name}**: ${prose(dish.line).join(" ")}`)
      out.push("")
    }
    if (visit.venues.length) {
      out.push("### Places to eat", "")
      for (const venue of visit.venues) {
        const facts = thingFacts({ kind: "venue", item: venue })
        const diets = venue.diets
          .map(
            (d) =>
              `${dietName(d.diet)}: ${DIET_LEVEL_NAMES[d.level].toLowerCase()}${cite([d.claim])}`,
          )
          .join("; ")
        out.push(
          `**${venue.name}**${facts ? ` (${facts})` : ""}${venue.unconfirmed ? " · Unconfirmed" : ""}`,
          "",
        )
        out.push(...prose(venue.why).flatMap((p) => [p, ""]))
        if (diets) out.push(diets, "")
      }
    }
    if (brief && visit.hidden) out.push(hiddenLine(visit.hidden, brief.diets), "")
  }
  if (visit.areas.length || visit.stays.length) {
    out.push("## Where to stay", "")
    if (visit.areas.length) {
      out.push("### Areas", "")
      for (const area of visit.areas) {
        const facts = thingFacts({ kind: "area", item: area })
        out.push(`**${area.name}**${facts ? ` (${facts})` : ""}`, "")
        out.push(...prose(area.why).flatMap((p) => [p, ""]))
        if (brief?.stay.kinds.includes("rental"))
          out.push(`[Search homes in ${area.name}](${rentalsUrl(area.name, brief.place)})`, "")
      }
    }
    if (visit.stays.length) {
      out.push("### Hotels", "")
      for (const stay of visit.stays) {
        const facts = thingFacts({ kind: "stay", item: stay })
        out.push(
          `**${stay.name}**${facts ? ` (${facts})` : ""}${stay.unconfirmed ? " · Unconfirmed" : ""}`,
          "",
        )
        out.push(...prose([...stay.why, ...stay.practical]).flatMap((p) => [p, ""]))
      }
    }
  }
  return out
}

export function toMarkdown(mission: Mission, format: OutputFormat) {
  const ledger = mission.ledger ?? { sources: [], claims: [] }
  const used = new Set<string>()
  const cite = (ids: string[] = []) => {
    ids.forEach((id) => used.add(id))
    return ids.map((id) => `[${claimNumber(id)}]`).join("")
  }
  const out = [`# ${mission.title}`, ""]
  const outputs = mission.outputs ?? {}
  if (format === "memo") {
    out.push(...memoMarkdown(mission, cite))
  } else if (format === "verdict") {
    out.push(...verdictMarkdown(mission, cite))
  } else if (format === "review") {
    out.push(...reviewMarkdown(mission, cite))
  } else if (format === "visit") {
    out.push(...visitMarkdown(mission, cite))
  } else if (format === "guide") {
    for (const section of outputs.guide ?? []) {
      out.push(`## ${section.title}`, "")
      for (const paragraph of section.paragraphs) out.push(...proseOf([paragraph], cite), "")
    }
  } else if (format === "quiz") {
    ;(outputs.quiz ?? []).forEach((q, index) => {
      out.push(`${index + 1}. ${q.question}`)
      q.choices.forEach((choice, c) => out.push(`   ${String.fromCharCode(65 + c)}. ${choice}`))
      out.push(`   Answer: ${String.fromCharCode(65 + q.answer)} ${cite([q.cite])}`, "")
    })
  } else {
    for (const term of outputs.glossary ?? [])
      out.push(`**${term.term}**: ${term.definition} ${cite([term.cite])}`, "")
  }
  const sources = new Map(ledger.sources.map((s) => [s.id, s]))
  const claims = ledger.claims.filter((c) => used.has(c.id))
  if (claims.length) {
    out.push(format === "review" ? "## Quotes" : "## Sources", "")
    for (const claim of claims) {
      const source = sources.get(claim.source)
      out.push(
        `[${claimNumber(claim.id)}] ${claim.text} ${source ? `[${source.title}](${source.url})` : ""}`,
      )
    }
  }
  return out.join("\n").trim() + "\n"
}
