import { useLiveQuery } from "dexie-react-hooks"

import { hostTargets } from "@/lib/connection"
import { db, listEnabledProfiles, type ModelChoice, type Profile } from "@/lib/db"
import { HOST_WORK_MS, LIST_MS, SAFETY_MS } from "@/lib/freshness"
import {
  createResearch,
  getResearch,
  hasPluginFeature,
  listResearch,
  researchAction,
} from "@/lib/hermes"
import { useAllLive, useAnyChange, useChanges, useLive } from "@/lib/live"
import { takeDownShares } from "@/lib/mission-shares"
import { usePoll } from "@/lib/poll"
import { useReadPoint } from "@/lib/read-point"
import { newsOf } from "@/lib/sidebar-news"
import { createStore } from "@/lib/store"
import {
  isWorking,
  toMission,
  typeOf,
  type Depth,
  type Mission,
  type MissionType,
  type OutputFormat,
  type SourceKind,
  type Strictness,
  type VisitBrief,
  type VisitSection,
} from "@/lib/research-model"

// The missions every bot's plugin holds, read and written through the Host.
export * from "@/lib/research-model"

interface State {
  /** Each bot's missions, by profile id, as last listed. */
  lists: Record<string, Mission[]>
  /** Missions read in full. */
  details: Record<string, Mission>
  /** Bots whose plugin has no Research, or whose host can't run it, and why. */
  unsupported: Record<string, string>
  loaded: boolean
}

const store = createStore<State>({ lists: {}, details: {}, unsupported: {}, loaded: false })

function put(mission: Mission) {
  const state = store.get()
  const own = state.lists[mission.profileId] ?? []
  const listed = own.some((m) => m.id === mission.id)
    ? own.map((m) =>
        m.id === mission.id
          ? { ...mission, ledger: undefined, outputs: undefined, revisions: undefined }
          : m,
      )
    : [mission, ...own]
  store.set({
    ...state,
    lists: { ...state.lists, [mission.profileId]: listed },
    details: mission.ledger ? { ...state.details, [mission.id]: mission } : state.details,
  })
}

let listing: Promise<void> | undefined

/** Lists every bot's missions (or joins the read on its way). */
export function refreshMissions() {
  listing ??= (async () => {
    const lists: Record<string, Mission[]> = {}
    const unsupported: Record<string, string> = {}
    const previous = store.get()
    await Promise.all(
      (await hostTargets(await listEnabledProfiles())).map(async (profile) => {
        try {
          if (!(await hasPluginFeature(profile, "research"))) {
            unsupported[profile.id] = "Its Gots plugin needs an update for Research."
            return
          }
          const found = await listResearch(profile)
          if (found.unavailable) unsupported[profile.id] = found.unavailable
          lists[profile.id] = found.missions.map((raw) => toMission(raw, profile.id))
        } catch {
          // An unreachable bot keeps what it showed.
          if (previous.lists[profile.id]) lists[profile.id] = previous.lists[profile.id]
        }
      }),
    )
    store.set({ ...store.get(), lists, unsupported, loaded: true })
  })().finally(() => (listing = undefined))
  return listing
}

/** Every bot's missions, newest first, kept fresh while the screen is open. */
export function useMissions() {
  const state = store.use()
  const profiles = useLiveQuery(listEnabledProfiles, [])
  const missions = Object.values(state.lists)
    .flat()
    .sort((a, b) => b.createdAt - a.createdAt)
  const working = missions.some(isWorking)
  const live = useAllLive(profiles)
  const changes = useAnyChange("research")
  usePoll(
    () => void refreshMissions(),
    working && !live ? HOST_WORK_MS : live ? SAFETY_MS : LIST_MS,
    [changes],
  )
  return { missions, loaded: state.loaded, unsupported: state.unsupported }
}

const profileOf = (id: string) =>
  Object.values(store.get().lists)
    .flat()
    .find((m) => m.id === id)?.profileId ?? store.get().details[id]?.profileId

/**
 * Whether any mission is unread — the news the sidebar's Research row wears. One badge per main
 * feature, so a reader who has not opened Research still sees that something arrived there.
 *
 * The clock is the Host's `updated_at` on the mission: a stage moving, a delivery landing or a
 * question being asked all write it, and nothing in the list moves without it, so it is the one clock
 * a read mark can measure. The list read is the Research screen's own (`refreshMissions`, single
 * flight), so the row costs a reader who is on another screen one read as it mounts, the Host's own
 * word when it streams, and a slow timer as the net.
 */
export function useResearchUnread(active = true): boolean {
  const readPoint = useReadPoint()
  const state = store.use()
  const profiles = useLiveQuery(listEnabledProfiles, [])
  const live = useAllLive(profiles)
  const changes = useAnyChange("research")
  usePoll(() => void refreshMissions(), active ? (live ? SAFETY_MS : LIST_MS) : false, [changes], {
    active,
  })
  if (!active) return false
  const enabled = new Set((profiles ?? []).map((bot) => bot.id))
  return Object.entries(state.lists).some(
    ([profileId, missions]) =>
      enabled.has(profileId) &&
      newsOf(
        missions.map((mission) => ({ id: mission.id, at: mission.updatedAt })),
        readPoint,
      ),
  )
}

async function configOf(profileId: string): Promise<Profile> {
  const profile = await db.profiles.get(profileId)
  if (!profile) throw new Error("The bot running this mission is gone.")
  return profile
}

/** Reads one mission in full. */
export async function refreshMission(id: string, signal?: AbortSignal) {
  if (!profileOf(id)) await refreshMissions()
  const profileId = profileOf(id)
  if (!profileId) return
  const raw = await getResearch(await configOf(profileId), id, signal)
  if (raw) put(toMission(raw, profileId))
}

/** One mission in full (or as listed, until it's read), kept fresh while it's on screen. */
export function useMission(id: string) {
  const state = store.use()
  const mission =
    state.details[id] ??
    Object.values(state.lists)
      .flat()
      .find((m) => m.id === id)
  const profile = useLiveQuery(
    () => (mission ? db.profiles.get(mission.profileId) : undefined),
    [mission?.profileId],
  )
  const live = useLive(profile)
  const changes = useChanges("research", profile)
  const working = mission ? isWorking(mission) : false
  usePoll(
    (signal) => void refreshMission(id, signal).catch(() => undefined),
    working && !live ? HOST_WORK_MS : live ? SAFETY_MS : LIST_MS,
    [id, changes],
  )
  return { mission, loaded: state.loaded || Boolean(mission) }
}

async function act(
  mission: Mission,
  action: Parameters<typeof researchAction>[2],
  body?: Record<string, unknown>,
) {
  const raw = await researchAction(await configOf(mission.profileId), mission.id, action, body)
  if (raw) put(toMission(raw, mission.profileId))
}

/** Starts a mission on the bot; the plugin reads the question back as a brief. */
export async function createMission(profile: Profile, input: string, type: MissionType) {
  const { feature } = typeOf(type)
  if (feature && !(await hasPluginFeature(profile, feature.id)))
    throw new Error(`Its Gots plugin needs an update for ${feature.name}.`)
  const raw = await createResearch(profile, input, type)
  const mission = toMission(raw, profile.id)
  put({ ...mission, ledger: mission.ledger ?? { sources: [], claims: [] } })
  return mission
}

export const confirmBrief = (
  mission: Mission,
  brief: Pick<Mission, "goal" | "format" | "audience" | "depth">,
) => act(mission, "brief", brief)

/** A comparison's brief: the decision, who decides, and what is compared and judged on. */
export const confirmComparison = (
  mission: Mission,
  brief: {
    goal: string
    audience: string
    depth: Depth
    options: string[]
    criteria: { name: string; weight: number }[]
  },
) => act(mission, "brief", brief)

/** A verification's brief: the claim restated and the parts it is checked in, as edited. */
export const confirmVerification = (
  mission: Mission,
  brief: { restatement: string; parts: string[]; terms: string[] },
) => act(mission, "brief", brief)

export const editBrief = (mission: Mission) => act(mission, "edit")

/** The Scope Gate: nothing is researched until the outline and the kinds of source are approved. */
export const approveScope = (mission: Mission, outline: string[], sources: SourceKind[]) =>
  act(mission, "start", { outline, source_kinds: sources })

/** A comparison's Scope Gate: the kinds of source, and the model that judges (the bot's own if none). */
export const approveComparison = (mission: Mission, sources: SourceKind[], judge?: ModelChoice) =>
  act(mission, "start", { source_kinds: sources, ...(judge ? { judge } : {}) })

/** A verification's Scope Gate: the kinds of source, and how strict the reading is about them. */
export const approveVerification = (
  mission: Mission,
  sources: SourceKind[],
  strictness: Strictness,
) => act(mission, "start", { source_kinds: sources, strictness })

/** A review's brief: the question, its field and years, and what a paper must meet to be included. */
export const confirmReview = (
  mission: Mission,
  brief: { goal: string; field: string; fromYear?: number; toYear?: number; criteria: string[] },
) =>
  act(mission, "brief", {
    goal: brief.goal,
    field: brief.field,
    from_year: brief.fromYear ?? null,
    to_year: brief.toYear ?? null,
    criteria: brief.criteria,
  })

/** A review's Scope Gate: the queries to run, how many papers to read, and whether preprints count. */
export const approveReview = (
  mission: Mission,
  scope: { queries: string[]; cap: number; preprints: boolean },
) => act(mission, "start", scope)

/** A visit's brief: the place, what it covers, the diets to meet, and when and what for. */
export const confirmVisit = (
  mission: Mission,
  brief: Pick<
    VisitBrief,
    "place" | "covers" | "diets" | "dietNote" | "month" | "interests" | "stay"
  >,
) =>
  act(mission, "brief", {
    place: brief.place,
    covers: brief.covers,
    diets: brief.diets,
    diet_note: brief.dietNote,
    month: brief.month ?? null,
    interests: brief.interests,
    stay_kinds: brief.stay.kinds,
    budget: brief.stay.budget,
    stay_note: brief.stay.note,
  })

/** A visit's Scope Gate: the points each section reads for, day trips, and the kinds of source. */
export const approveVisit = (
  mission: Mission,
  scope: { plan: VisitBrief["plan"]; dayTrips: boolean; sources: SourceKind[] },
) =>
  act(mission, "start", {
    plan: scope.plan,
    day_trips: scope.dayTrips,
    source_kinds: scope.sources,
  })

/** Another format from the same ledger: no new reading, only writing. */
export const makeFormat = (mission: Mission, format: OutputFormat) =>
  act(mission, "formats", { format })

/** Questions it missed: read for in the same ledger, then everything it made is written again. */
export const followUp = (mission: Mission, questions: string[]) =>
  act(mission, "followup", { questions })

/** Writes the delivered mission again from the same ledger, with another model or the bot's own. */
export const rewriteMission = (mission: Mission, choice?: ModelChoice) =>
  act(mission, "rewrite", choice ? { ...choice } : {})

export const retryMission = (mission: Mission) => act(mission, "retry")

/**
 * The reader opened a part of a visit guide whose map points were never looked up: the plugin looks
 * them up now, as the geocoder's policy asks, and the guide's next write brings them. A plugin too
 * old for it is asked nothing; its guide draws without a map.
 */
export async function locatePart(mission: Mission, part: VisitSection) {
  const profile = await configOf(mission.profileId)
  if (await hasPluginFeature(profile, "research_visit_points"))
    await act(mission, "points", { part })
}

export async function deleteMission(mission: Mission) {
  await researchAction(await configOf(mission.profileId), mission.id, "remove")
  // A link is a snapshot the host's delete can't reach, so deleting the mission takes its links
  // down too, without holding the dialog on it: one that can't be reached still lapses on its own.
  void takeDownShares(mission.id).catch(() => undefined)
  const state = store.get()
  const details = { ...state.details }
  delete details[mission.id]
  store.set({
    ...state,
    details,
    lists: {
      ...state.lists,
      [mission.profileId]: (state.lists[mission.profileId] ?? []).filter(
        (m) => m.id !== mission.id,
      ),
    },
  })
}
