import {
  placeRoute,
  useLiveStart,
  usePlaceWriter,
  type PlaceStartOptions,
} from "@/components/place-writer"
/**
 * Research, with a real bot: its host's missions (`plugin/research.py`). The home opens on the ask
 * box, then what needs you (a brief or an outline you can pass right on its card, or a mission that
 * stopped), then what is being read, then the finished missions by week. A mission's page waits at
 * its two gates with a form for its kind, follows the reading with the newest claims, and once
 * delivered leads with the answer, every sentence carrying the claim it came from.
 *
 * What the host can't do stays hidden: a kind it doesn't run (`research_compare` and the rest) says
 * so when you start one, Missed something? needs `research_followup`, rewriting
 * `research_rewrite`, and another model for it the host's `research.writers.model`. Visit points are only requested by the map action. Share links live on this device only.
 * The shapes are `lib/research-plan.ts`'s, the routes `lib/research-host.ts`'s, sharing
 * `lib/research-share.ts`'s.
 */
import { TelescopeIcon } from "lucide-react"
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react"

import { BotCoin } from "@/components/bot-coin"
import type { Bot } from "@/components/bots"
import type { Part } from "@/components/lineup-gather"
import { ModelChooser } from "@/components/model-picker"
import { PageTitle, PageTopBar, PillButton, SectionHead } from "@/components/page-frame"
import { Presence } from "@/components/presence"
import { useDevice } from "@/components/responsive"
import { BriefForm, ScopeForm } from "@/components/research-forms"
import {
  KINDS,
  KIND_ORDER,
  STAGES,
  WORKING,
  isNeed,
  meterOf,
  previewOf,
  sourceKind,
  stageAt,
  stageFill,
  type FeedItem,
  type ShareLink,
} from "@/components/research-data"
import {
  MissionPage,
  Sheets,
  type MissedState,
  type ShareChange,
  type Sheet,
} from "@/components/research-pages"
import { LibraryCard, NeedCard, WorkCard, type ResearchAct } from "@/components/research-parts"
import { StartBox, StartSend, useStartChoice } from "@/components/start-box"
import {
  SelectionScope,
  useDeleteBar,
  useListed,
  useSelection,
  useSelectionScope,
  type Remover,
} from "@/components/selection"
import { BottomSheet } from "@/components/sheets"
import { EmptyState, FilterChips, LeadParts, type Tone } from "@/components/work-marks"
import { Skeleton } from "@/components/skeleton"
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import type { Profile } from "@/lib/db"
import { readEach, useHostList, type ListCache } from "@/screens/host-list"
import { dayWords } from "@/lib/meeting-plan"
import { openLink } from "@/lib/open-link"
import { usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { useSignedIn } from "@/lib/use-signed-in"
import { words as said } from "@/lib/profile-words"
import {
  RESEARCH_FEATURES as F,
  act as step,
  askMore,
  listMissions,
  makeFormat,
  readMission,
  removeMission,
  rewrite,
  startMission,
} from "@/lib/research-host"
import {
  KIND_FEATURE,
  SECTIONS,
  briefBody,
  briefDraftOf,
  briefProblem,
  cardOf,
  contentOf,
  formatName,
  formatOf,
  isWorking,
  markdownOf,
  missedRoom,
  scopeBody,
  scopeDraftOf,
  scopeProblem,
  siteOf,
  typeOf,
  type BriefDraft,
  type Choice,
  type HostMission,
  type Kind,
  type Mission,
  type ScopeDraft,
  type Source,
  type VisitPart,
} from "@/lib/research-plan"
import {
  deleteShare,
  expiresLine,
  shareMission,
  pruneShares,
  takeDownShares,
  useMissionShares,
  type ShareDays,
} from "@/lib/research-share"
import { eachSideBySide, pickKey } from "@/lib/selection"
import { tell } from "@/lib/tell"
import { useMinute } from "@/lib/use-minute"
import { useModelMenu } from "@/lib/use-model-menu"
import { cn } from "@/lib/utils"
import { useProfile } from "@/lib/shared-records"
import { play } from "@/lib/sounds"

export interface ResearchPlaceOptions extends PlaceStartOptions {
  onScreen: boolean
  /** The mission whose page is open, by its id. */
  open?: string
  /** Opens a mission's page, or the home with none. */
  onOpen: (id: string | undefined) => void
  /** Words to put in the box, from another place (Shelf's "Research more"). You still start it. */
  fill?: { words: string; at: number }
  /** The page a mission's Back control names. */
  backTo?: string
  onBack: () => void
  onSearch: () => void
  /** Opens the bot's profile from a mission header's coin. */
  onProfile?: () => void
  /** The home sits in the page row, under the hub's own header on a phone. */
  homeRow?: boolean
  /** Lineup shows this bot's missions among every bot's, so each card names its bot. */
  lineup?: boolean
}

/** This bot's missions for Lineup's page, which draws every bot's together. */
export interface ResearchBoard {
  able: boolean
  settled: boolean
  count: number
  needs: Part[]
  working: Part[]
  done: (Part & { kind: Kind; group?: Mission["group"] })[]
  /** Starts a mission here; `taken` runs once the host has it. */
  begin: (question: string, kind: Kind, taken: () => void) => void
  /** Deletes missions of this bot's, for Lineup's selection. */
  remove: Remover
}

// oxlint-disable-next-line react/only-export-components
export const RESEARCH_CHIPS: { key: "all" | Kind; name: string }[] = [
  { key: "all", name: "All" },
  ...KIND_ORDER.map((k) => ({ key: k, name: KINDS[k].short })),
]

/** The kinds, as the start box offers them. */
// oxlint-disable-next-line react/only-export-components
export const KIND_CHOICES = KIND_ORDER.map((k) => ({
  id: k,
  label: KINDS[k].short,
  icon: KINDS[k].icon,
  tone: { soft: KINDS[k].soft, text: KINDS[k].text },
}))

/** The kind last picked for this bot's box, or for Lineup's own. */
export function useKindChoice(scope: string): [Kind, (kind: string) => void] {
  const [id, pick] = useStartChoice(scope, "research", KIND_CHOICES)
  return [KIND_ORDER.includes(id as Kind) ? (id as Kind) : "learn", pick]
}

const SECTION_NAMES: Record<(typeof SECTIONS)[number], string> = {
  centre: "The centre",
  places: "Places to visit",
  food: "Food",
  stay: "Where to stay",
}

/** What a brief card shows of the brief, for each kind. */
function factsOf(m: HostMission): [string, string][] {
  if (m.type === "compare")
    return [
      ["Deciding", m.goal],
      ["Options", m.options.map((o) => o.name).join(" · ")],
    ]
  if (m.type === "verify")
    return [
      ["Claim", m.restatement],
      ["Parts", String(m.parts.length)],
    ]
  if (m.type === "literature")
    return [
      ["Question", m.goal],
      ...(m.review?.field ? [["Field", m.review.field] as [string, string]] : []),
    ]
  if (m.type === "visit")
    return [
      ["Place", m.visit?.place.name ?? ""],
      ["Covers", (m.visit?.covers ?? []).map((s) => SECTION_NAMES[s]).join(" · ")],
    ]
  return [
    ["Goal", m.goal],
    ["Written as", `${formatName(m.format)} · ${m.depth === "deep" ? "Deep" : "Overview"}`],
    ["For", m.audience],
  ]
}

/** What an outline card lists of the plan, for each kind. */
function planOf(m: HostMission): string[] {
  if (m.type === "compare") return m.options.map((o) => o.name)
  if (m.type === "verify") return m.parts.map((p) => p.text)
  if (m.type === "literature") return m.review?.queries ?? []
  if (m.type === "visit") return (m.visit?.covers ?? []).map((s) => SECTION_NAMES[s])
  return m.outline
}

/** The newest claims a reading has found, each with where it came from, for its page. */
function feedFrom(m: HostMission): FeedItem[] {
  const ledger = m.ledger
  if (!ledger) return []
  const byId = new Map(ledger.sources.map((s) => [s.id, s]))
  return ledger.claims
    .slice(-4)
    .reverse()
    .map((c) => {
      const s = byId.get(c.source)
      return [c.text, s ? s.title || siteOf(s.url) : "", s?.kind ?? "articles"]
    })
}

export function useResearchPlace(bot: Bot, options: ResearchPlaceOptions) {
  const { onScreen, open, onOpen, fill, backTo, onBack, onSearch, onProfile, homeRow, lineup } = options
  const startPage = useLiveStart(options)
  const tag = lineup ? `${bot.name} · ` : ""
  const device = useDevice()
  const phone = device === "phone"
  const profile = useProfile(bot.id)
  const baseUrl = profile?.baseUrl
  const apiKey = profile?.apiKey
  const host = useMemo<HostConnection | undefined>(
    () => (baseUrl !== undefined && apiKey !== undefined ? { baseUrl, apiKey } : undefined),
    [baseUrl, apiKey],
  )
  const info = usePluginInfo(onScreen ? host : undefined)
  const has = (feature: string) => Boolean(info?.features.includes(feature))
  const offered = has(F.research)
  const ready = info?.research?.ready !== false
  const now = useMinute()
  // The host looks up points asynchronously without advancing the mission's stage or updated_at.
  // Read only the open mission more often while the user-requested lookup is pending.
  const [locating, setLocating] = useState<{
    id: string
    parts: Partial<Record<VisitPart, number>>
  }>()
  const pendingMap = locating?.id === open && Object.keys(locating?.parts ?? {}).length > 0
  const read = useMissions(profile, host, onScreen && offered, open, pendingMap ? open : undefined)
  const listed = read.missions

  const [sheet, setSheet] = useState<Sheet>("")
  const menuFrom = useRef<HTMLElement | null>(null)
  const [chooser, setChooser] = useState(false)
  const [claimId, setClaimId] = useState("")
  const [tab, setTab] = useState("")
  const [picked, setPicked] = useState<Record<string, number>>({})
  const [kind, setKind] = useKindChoice(bot.id)
  const [ask, setAsk] = useState("")
  // Words handed over from another place go in the box once, as they arrive.
  const [filled, setFilled] = useState(fill?.at)
  if (fill && fill.at !== filled) {
    setFilled(fill.at)
    setAsk(fill.words)
  }
  const [chip, setChip] = useState<"all" | Kind>("all")
  const [brief, setBrief] = useState<{ id: string; d: BriefDraft }>()
  const [scope, setScope] = useState<{ id: string; d: ScopeDraft }>()
  const [missed, setMissed] = useState<MissedState>({ picks: {}, text: "" })
  const [sharing, setSharing] = useState<{ days: ShareDays; incl: boolean; unlink: string }>({
    days: 7,
    incl: false,
    unlink: "",
  })
  const [linking, setLinking] = useState(false)
  // What one mission's page holds goes when another opens, or none does.
  const [shownFor, setShownFor] = useState(open)
  if (shownFor !== open) {
    setShownFor(open)
    setSheet("")
    setChooser(false)
    setClaimId("")
    setTab("")
    setPicked({})
    setLocating(undefined)
    setBrief(undefined)
    setScope(undefined)
    setMissed({ picks: {}, text: "" })
    setSharing({ days: 7, incl: false, unlink: "" })
  }

  // The library is worked out only while Research shows, and once per change rather than per render.
  const live = onScreen || Boolean(open)
  const details = read.details
  const all = useMemo(
    () => (live ? (listed ?? []).map((m) => details[m.id] ?? m) : []),
    [live, listed, details],
  )
  const current = open ? all.find((m) => m.id === open) : undefined
  const signedIn = useSignedIn(onScreen && current?.stage === "delivered")
  const located = current?.outputs?.visit?.located
  // Clear a completed pending part as the host's newly stored output arrives.
  if (locating && located?.some((part) => locating.parts[part] !== undefined)) {
    const parts = Object.fromEntries(
      Object.entries(locating.parts).filter(([part]) => !located.includes(part as VisitPart)),
    )
    setLocating(Object.keys(parts).length ? { id: locating.id, parts } : undefined)
  }
  useEffect(() => {
    if (!locating) return
    // A disabled/unavailable geocoder need not send a completion marker.
    const expiry = Math.min(...Object.values(locating.parts))
    const timer = window.setTimeout(
      () =>
        setLocating((old) => {
          if (!old || old.id !== locating.id) return old
          const parts = Object.fromEntries(
            Object.entries(old.parts).filter(([, until]) => until > Date.now()),
          )
          return Object.keys(parts).length ? { id: old.id, parts } : undefined
        }),
      Math.max(0, expiry - Date.now()) + 10,
    )
    return () => window.clearTimeout(timer)
  }, [locating])
  // A page whose mission is gone, deleted here or elsewhere, goes back to the home.
  const gone = Boolean(open && listed && !current)
  const leave = useEffectEvent(() => onOpen(undefined))
  useEffect(() => {
    if (gone && onScreen) leave()
  }, [gone, onScreen])

  const shares = useMissionShares(current?.stage === "delivered" ? current.id : undefined)
  useEffect(() => {
    if (onScreen) void pruneShares()
  }, [onScreen])
  const models = useModelMenu(host, onScreen && chooser)

  // --- acting on a mission ------------------------------------------------------------------
  // Writes go to the host one after another, so one pressed while another is on its way still goes.
  // Each says whether the host took it.
  const writes = useRef<Promise<unknown>>(Promise.resolve())
  const [writing, setWriting] = useState(0)
  // A form's own button waits while a write is on its way, so one press sends one request.
  const busy = writing > 0
  const write = (go: () => Promise<HostMission | undefined | void>, done?: string) => {
    setWriting((n) => n + 1)
    const run = writes.current.then(async () => {
      try {
        const value = await go()
        if (value) read.put(value)
        if (done) tell(done, "success")
        read.reread()
        return true
      } catch (error) {
        tell.error(said(error, `Couldn’t reach ${bot.host}`))
        return false
      } finally {
        setWriting((n) => n - 1)
      }
    })
    writes.current = run
    return run
  }

  const begin = (words: string, kind: Kind, taken: () => void) => {
    const q = words.trim()
    if (!host) return
    if (!q) return
    if (!ready)
      return tell(`${bot.name} can’t research yet: ${info?.research?.reason ?? ""}`, "warning")
    if (!has(KIND_FEATURE[kind]))
      return tell(
        `${bot.name}’s host doesn’t run ${KINDS[kind].short} research yet. Update its Gots plugin.`,
        "warning",
      )
    let made: HostMission | undefined
    void write(async () => {
      made = await startMission(host, q, typeOf(kind))
      taken()
      setChip("all")
      return made
    }).then((ok) => {
      // Started from its own page, the mission opens and the coin flies into its header.
      if (ok && made && startPage.current.starting) startPage.current.onMade?.(made.id)
    })
  }
  const confirmBrief = (m: HostMission, d: BriefDraft) => {
    if (!host) return
    void write(() => step(host, m.id, "brief", briefBody(m.type, d))).then(
      (ok) => ok && setBrief(undefined),
    )
  }
  const startReading = (m: HostMission, d: ScopeDraft) => {
    if (!host) return
    void write(
      () => step(host, m.id, "start", scopeBody(m, d)),
      "Reading started. A push tells you when it’s ready.",
    ).then((ok) => ok && setScope(undefined))
  }
  // Going back to the brief drops the outline edited here: the host writes a new one after it.
  const backToBrief = (m: HostMission) =>
    host && void write(() => step(host, m.id, "edit")).then((ok) => ok && setScope(undefined))
  const tryAgain = (m: HostMission) => host && void write(() => step(host, m.id, "retry"))
  const locatePart = (m: HostMission, part: VisitPart) => {
    if (
      !host ||
      !has("research_visit_points") ||
      m.type !== "visit" ||
      m.stage !== "delivered" ||
      m.outputs?.visit?.located.includes(part) ||
      (locating?.id === m.id && locating.parts[part])
    )
      return
    setLocating((old) => ({
      id: m.id,
      parts: { ...(old?.id === m.id ? old.parts : {}), [part]: Date.now() + 180_000 },
    }))
    void write(() => step(host, m.id, "points", { part })).then((ok) => {
      if (!ok)
        setLocating((old) => {
          if (old?.id !== m.id) return old
          const parts = { ...old.parts }
          delete parts[part]
          return Object.keys(parts).length ? { id: m.id, parts } : undefined
        })
    })
  }
  const make = (m: HostMission, name: string) =>
    host && void write(() => makeFormat(host, m.id, formatOf(name)))
  const more = (m: HostMission, questions: string[]) => {
    if (!host) return
    setSheet("")
    void write(() => askMore(host, m.id, questions)).then((ok) => {
      if (!ok) return
      setMissed({ picks: {}, text: "" })
    })
  }
  const writeAgain = (m: HostMission, pick: Choice | undefined) => {
    if (!host) return
    setChooser(false)
    void write(() => rewrite(host, m.id, pick, anyProvider))
  }
  // The page stays until the host has deleted it; dropping it then takes the page home. Its links
  // come down after, best effort, so a slow share site holds nothing up.
  const deleteIt = (m: HostMission) => {
    if (!host) return
    setSheet("")
    void write(async () => {
      await removeMission(host, m.id)
      read.drop(m.id)
      void takeDownShares(m.id)
    })
  }
  const copy = (text: string) =>
    void navigator.clipboard.writeText(text).then(
      () => play("copy"),
      () => tell.error("Couldn’t copy it"),
    )
  const openSource = (s: Source) => (s.url ? openLink(s.url) : tell("This source has no page"))

  const changeShare = (m: HostMission, c: ShareChange) => {
    if (c.set === "days") setSharing({ ...sharing, days: c.days })
    else if (c.set === "incl") setSharing({ ...sharing, incl: !sharing.incl })
    else if (c.set === "unlink") {
      setSharing({ ...sharing, unlink: c.id })
      setSheet("unlink")
    } else if (c.set === "unlinked") {
      const row = (shares ?? []).find((r) => r.id === sharing.unlink)
      setSheet("share")
      if (row)
        void deleteShare(row).catch((error: unknown) =>
          tell.error(said(error, "Couldn’t delete the link")),
        )
    } else if (host && !linking) {
      setLinking(true)
      shareMission(
        host,
        bot.id,
        m.id,
        {
          preferences: m.type === "visit" && sharing.incl,
          searches: m.type === "verify" && sharing.incl,
        },
        sharing.days,
      )
        .then((row) => copy(row.link))
        .catch((error: unknown) => tell.error(said(error, "Couldn’t make the link")))
        .finally(() => setLinking(false))
    }
  }

  // --- the home -----------------------------------------------------------------------------
  const cards = useMemo(
    () => all.map((m) => ({ h: m, m: cardOf(m, bot.id, now) })),
    [all, bot.id, now],
  )
  const contents = useMemo(
    () =>
      new Map(
        cards.filter(({ m }) => m.stage === "done").map(({ h }) => [h.id, contentOf(h, now)]),
      ),
    [cards, now],
  )
  const needs = cards.filter(({ m }) => isNeed(m.stage))
  const working = cards.filter(({ m }) => WORKING.includes(m.stage))
  // Lineup's selection is its page's, over every bot's missions; one bot's Research holds its own.
  const outer = useSelectionScope()
  const ownPick = useSelection(undefined, onScreen && !open && !lineup)
  const sel = outer ?? ownPick
  const keyOf = (id: string) => pickKey(bot.id, id)
  useListed(sel, bot.id, live ? listed?.map((m) => keyOf(m.id)) : undefined)
  const done = cards.filter(({ m }) => m.stage === "done" && !sel.gone.has(keyOf(m.id)))
  const shown = done.filter(({ m }) => chip === "all" || m.kind === chip)
  const groups = (
    [
      ["week", "This week"],
      ["earlier", "Earlier"],
    ] as const
  )
    .map(([g, name]) => ({ name, cards: shown.filter(({ m }) => m.group === g) }))
    .filter((g) => g.cards.length)

  const lead: { t: string; tone?: Tone }[] = !all.length
    ? [{ t: "Nothing researched yet." }]
    : [
        ...(needs.length
          ? [
              {
                t: `${needs.length} ${needs.length === 1 ? "needs you" : "need you"}`,
                tone: "info" as const,
              },
              { t: working.length ? ", " : ". " },
            ]
          : []),
        ...(working.length
          ? [{ t: `${working.length} being researched.`, tone: "green" as const }]
          : []),
        ...(!needs.length && !working.length
          ? [{ t: "Nothing waiting on you.", tone: "green" as const }]
          : []),
      ]

  const needActs = (h: HostMission, m: Mission): ResearchAct[] => {
    const openIt = () => onOpen(h.id)
    if (m.stage === "brief") {
      const d = briefDraftOf(h)
      const ok = !briefProblem(h.type, d, h.uncheckable)
      return ok
        ? [
            {
              t: "Confirm brief",
              dark: true,
              label: `Confirm the brief for ${m.title}`,
              go: () => confirmBrief(h, d),
            },
            { t: "Edit", label: `Edit the brief for ${m.title}`, go: openIt },
          ]
        : [{ t: "Finish the brief", dark: true, go: openIt }]
    }
    if (m.stage === "scope") {
      const d = scopeDraftOf(h)
      return !scopeProblem(h, d)
        ? [
            { t: "Start reading", dark: true, go: () => startReading(h, d) },
            { t: "Edit", label: `Edit the outline for ${m.title}`, go: openIt },
          ]
        : [{ t: "Finish the outline", dark: true, go: openIt }]
    }
    return [
      { t: "Try again", dark: true, label: `Try ${m.title} again`, go: () => tryAgain(h) },
      { t: "Open", label: `Open ${m.title}`, go: openIt },
    ]
  }

  const missing =
    info === null ? (
      <p className="text-[15px] text-muted-foreground">Couldn’t reach {bot.host}</p>
    ) : info && !offered ? (
      <EmptyState icon={<TelescopeIcon aria-hidden className="size-8" />}>
        {bot.name}’s host doesn’t have Research yet. Update its Gots plugin to have it read the web
        and write up what it finds, with a source on every sentence.
      </EmptyState>
    ) : undefined

  const cols = device === "desktop" ? "grid-cols-2" : "grid-cols-1"
  const homeTitle = (
    <PageTitle
      title="Research"
      sub={
        offered && listed ? (
          <LeadParts parts={lead} />
        ) : offered && read.failed ? (
          `Couldn’t reach ${bot.host}`
        ) : undefined
      }
    />
  )
  type Card = (typeof cards)[number]
  const needCard = ({ h, m }: Card) => (
                  <NeedCard
                    key={m.id}
                    need={m.stage as "brief" | "scope" | "failed"}
                    kind={m.kind}
                    title={m.title}
                    sub={tag + m.at}
                    facts={m.stage === "brief" ? factsOf(h).filter(([, v]) => v) : undefined}
                    outline={m.stage === "scope" ? planOf(h) : undefined}
                    looks={
                      m.stage === "scope" && h.type !== "literature"
                        ? h.sources.map((k) => sourceKind(k)[0])
                        : undefined
                    }
                    error={m.stage === "failed" ? m.error : undefined}
                    acts={needActs(h, m)}
                    onOpen={() => onOpen(m.id)}
                  />
  )
  const workCard = ({ m }: Card) => {
                  const at = stageAt(m)
                  return (
                    <WorkCard
                      key={m.id}
                      kind={m.kind}
                      title={m.title}
                      sub={tag + m.at}
                      meter={meterOf(m)}
                      steps={STAGES.map((t, i) => ({
                        t,
                        fill: stageFill(m),
                        now: i === at,
                        done: i < at,
                      }))}
                      onOpen={() => onOpen(m.id)}
                    />
                  )
  }
  const libraryCard = ({ h, m }: Card) => {
                    const c = contents.get(h.id) ?? contentOf(h, now)
                    return (
                      <LibraryCard
                        key={m.id}
                        kind={m.kind}
                        title={m.title}
                        sum={c.sum}
                        line={previewOf(m, c, h.formats.includes("quiz"))}
                        meta={`${tag}${m.at} · ${c.nsrc} sources`}
                        verdict={m.kind === "verify" ? c.verdict : undefined}
                        onOpen={() => onOpen(m.id)}
                        pickKey={keyOf(m.id)}
                      />
                    )
  }

  const home = (
    <div
      className={cn(
        "flex flex-col gap-6",
        phone ? "pb-6" : "mx-auto w-full max-w-[1120px] px-7 pt-7 pb-8",
      )}
    >
      {phone && !homeRow ? (
        <PageTopBar onBack={onBack} backTo={backTo} onSearch={onSearch}>
          {homeTitle}
        </PageTopBar>
      ) : (
        homeTitle
      )}
      {missing ?? (
        <>
          {!listed && !read.failed && <Skeleton label="Reading research…" />}
          {needs.length > 0 && (
            <section aria-label="Needs you" className="flex flex-col gap-2.5">
              <SectionHead name="Needs you" count={needs.length} dot="bg-info" tone="info" />
              <div className={cn("grid items-start gap-3", cols)}>
                {needs.map(needCard)}
              </div>
            </section>
          )}
          {working.length > 0 && (
            <section aria-label="Being researched" className="flex flex-col gap-2.5">
              <SectionHead
                name="Being researched"
                count={working.length}
                dot="bg-primary dark:bg-success"
                tone="green"
              />
              <div className={cn("grid gap-2.5", cols)}>
                {working.map(workCard)}
              </div>
            </section>
          )}
          <section aria-label="Finished research" className="flex flex-col gap-3.5">
            {done.length > 0 && (
              <FilterChips label="Kind" items={RESEARCH_CHIPS} value={chip} onChange={setChip} />
            )}
            {groups.map((g) => (
              <div key={g.name} className="flex flex-col gap-2.5">
                <h2 className="text-[13px] font-semibold text-muted-foreground">{g.name}</h2>
                <div
                  className={cn(
                    "grid gap-3",
                    device === "desktop"
                      ? "grid-cols-3"
                      : device === "tablet"
                        ? "grid-cols-2"
                        : "grid-cols-1",
                  )}
                >
                  {g.cards.map(libraryCard)}
                </div>
              </div>
            ))}
            {listed &&
              !groups.length &&
              (done.length > 0 || (!needs.length && !working.length)) && (
                <EmptyState icon={<TelescopeIcon aria-hidden />}>
                  {done.length ? "Nothing of this kind yet" : "No finished research yet"}
                </EmptyState>
              )}
          </section>
        </>
      )}
    </div>
  )

  // --- one mission --------------------------------------------------------------------------
  const x = current
  const xm = x ? cardOf(x, bot.id, now) : undefined
  const xc = x ? (contents.get(x.id) ?? contentOf(x, now)) : undefined
  const learn = x?.type === "learn"
  const canMiss =
    Boolean(x && learn && x.stage === "delivered" && x.followups !== undefined) && has(F.followup)
  const canRewrite = Boolean(x && learn && x.stage === "delivered") && has(F.rewrite)
  const inHand = x?.pending
    ? x.error
      ? "The new version stopped. Your previous delivery is still available."
      : x.pending === "followup"
        ? "Reading for your questions. This version stays until the new one is ready."
        : "Writing it again. This version stays until the new one is ready."
    : ""
  const briefDraft = x && brief?.id === x.id ? brief.d : x ? briefDraftOf(x) : undefined
  const scopeDraft = x && scope?.id === x.id ? scope.d : x ? scopeDraftOf(x) : undefined
  const form: ReactNode =
    x && xm?.stage === "brief" && briefDraft ? (
      <BriefForm
        m={x}
        bot={bot.name}
        draft={briefDraft}
        busy={busy}
        onDraft={(change) => setBrief({ id: x.id, d: { ...briefDraft, ...change } })}
        onConfirm={() => confirmBrief(x, briefDraft)}
      />
    ) : x && xm?.stage === "scope" && scopeDraft ? (
      <ScopeForm
        m={x}
        bot={bot.name}
        draft={scopeDraft}
        busy={busy}
        onDraft={(change) => setScope({ id: x.id, d: { ...scopeDraft, ...change } })}
        onStart={() => startReading(x, scopeDraft)}
        onBrief={() => backToBrief(x)}
      />
    ) : undefined

  const page = x && xm && xc && (
    <MissionPage
      m={xm}
      c={xc}
      coin={bot}
      signedIn={signedIn}
      // MissionPage supplies its own reading gutter; cancel the enclosing phone Hub's padding.
      className={phone ? "-mx-4" : undefined}
      view={{
        tab,
        revs: [],
        made: learn ? x.formats.map(formatName) : [KINDS[xm.kind].outs[0]],
        making: x.making ? formatName(x.making) : "",
        picked,
        feed: x.stage === "reading" ? feedFrom(x) : undefined,
        missed: canMiss,
        form,
        busy: inHand,
        learnWorkspace: learn,
        compareWorkspace: x.type === "compare",
        verifyWorkspace: x.type === "verify",
        locatingParts: locating?.id === x.id ? (Object.keys(locating.parts) as VisitPart[]) : [],
        keepDelivery: Boolean(learn && x.pending && x.revisions?.at(-1)?.outputs),
        makingRequest: busy,
        revision: x.revisions?.at(-1)?.number ?? 1,
      }}
      act={{
        backTo,
        onMenu: (button) => {
          menuFrom.current = button
          setSheet((s) => (s === "menu" ? "" : "menu"))
        },
        onTab: setTab,
        onPick: (k, i) => setPicked({ ...picked, [k]: i }),
        onMake: (name) => make(x, name),
        onSource: openSource,
        onBack: () => {
          setSheet("")
          setTab("")
          onOpen(undefined)
        },
        onSheet: (s) => (s === "models" ? setChooser(true) : setSheet(s)),
        onClaim: (id) => {
          setClaimId(id)
          setSheet("claim")
        },
        onRetry: () => tryAgain(x),
        onProfile,
        onLocate:
          x.type === "visit" && has("research_visit_points")
            ? (part) => locatePart(x, part)
            : undefined,
      }}
    />
  )

  // A mission asked for by its address while the host can't list missions says so, with a way back.
  const unreadable = read.failed || info === null || (info !== undefined && !offered)
  const lost = (
    <EmptyState
      className="pt-16"
      icon={<TelescopeIcon aria-hidden />}
      action={
        <PillButton size={44} onClick={() => onOpen(undefined)}>
          Back to {backTo ?? "Research"}
        </PillButton>
      }
    >
      {info && !offered
        ? `${bot.name}’s host doesn’t have Research yet`
        : `Couldn’t reach ${bot.host}, so this research can’t open`}
    </EmptyState>
  )
  // A finished mission is drawn from its own read; until that lands there's nothing to show yet.
  const unheld = x?.stage === "delivered" && !read.details[x.id]
  const unread = (
    <EmptyState
      className="pt-16"
      icon={<TelescopeIcon aria-hidden />}
      action={
        <div className="flex gap-2">
          <PillButton size={44} onClick={read.reread}>
            Try again
          </PillButton>
          <PillButton size={44} onClick={() => onOpen(undefined)}>
            Back to {backTo ?? "Research"}
          </PillButton>
        </div>
      }
    >
      {`Couldn’t read this research from ${bot.host}`}
    </EmptyState>
  )
  const remove: Remover = async (ids) => {
    if (!host) return ids
    return eachSideBySide(ids, async (id) => {
      await removeMission(host, id)
      read.drop(id)
      void takeDownShares(id)
    })
  }
  const picking = useDeleteBar(ownPick, new Map([[bot.id, remove]]), {
    one: "mission",
    body: "Their write-ups and sources go too, and any links to them stop working.",
  })
  const waiting = open && !x && !gone
  const body = !host
    ? null
    : x
      ? unheld
        ? read.unread.includes(x.id)
          ? unread
          : null
        : page
      : waiting
        ? unreadable
          ? lost
          : null
        : <SelectionScope value={ownPick}>{home}</SelectionScope>

  // --- sheets -------------------------------------------------------------------------------
  const own = models.menu?.model
  const anyModel = info?.research?.models === true
  const anyProvider = anyModel && info?.research?.providers === true
  const over = (
    <>
      {x && xm && xc && (
        <Sheets
          m={xm}
          c={xc}
          sheet={sheet}
          claimId={claimId}
          coin={bot}
          share={{
            days: sharing.days,
            incl: sharing.incl,
            include:
              x.type === "verify"
                ? "the searches"
                : x.type === "visit"
                  ? "your diets, budget and notes"
                  : "",
            links: (shares ?? []).map((r): ShareLink => ({
              id: r.id,
              days: r.days,
              made: dayWords(r.createdAt, now).toLowerCase(),
              left: expiresLine(r.expiresAt),
            })),
            making: linking,
            change: (c) => changeShare(x, c),
            copy: (l) => {
              const row = (shares ?? []).find((r) => r.id === l.id)
              if (row) copy(row.link)
            },
          }}
          missed={{
            ...missed,
            on: canMiss && !x.pending,
            sugg: x.suggestions,
            room: missedRoom(x),
            change: (change) => setMissed((was) => ({ ...was, ...change })),
          }}
          rewrite={canRewrite && !x.pending}
          signedIn={signedIn}
          act={{
            menu: menuFrom,
            onSheet: (s) => {
              if (s === "models") {
                setSheet("")
                setChooser(true)
              } else setSheet(s)
            },
            onCopy: () => {
              setSheet("")
              copy(markdownOf(x, xc))
            },
            onSource: openSource,
            onMore: (questions) => more(x, questions),
            onDelete: () => deleteIt(x),
          }}
        />
      )}
      <Presence>
        {chooser && x && (
          <BottomSheet
            label="Rewrite with another model"
            onClose={() => setChooser(false)}
            className="max-h-[min(640px,85dvh)]"
          >
            <ModelChooser
              botName={bot.name}
              face={<BotCoin face={bot.face} label={bot.name} size={32} still />}
              title="Rewrite with another model"
              none={{
                title: `${bot.name}’s own model`,
                line: anyModel
                  ? "Same sources and claims, written again"
                  : `Its Gots plugin rewrites with ${bot.name}’s own model only`,
              }}
              menu={
                !models.menu
                  ? models.menu
                  : !anyModel
                    ? { model: own, provider: models.menu.provider, providers: [] }
                    : anyProvider
                      ? models.menu
                      : {
                          ...models.menu,
                          providers: models.menu.providers.filter(
                            (one) => one.slug === models.menu?.provider,
                          ),
                        }
              }
              catalog={models.catalog}
              recent={models.own ? [models.own] : []}
              onPick={(pick) => writeAgain(x, pick)}
              onRefresh={models.refresh}
              refreshing={models.refreshing}
              onClose={() => setChooser(false)}
            />
          </BottomSheet>
        )}
      </Presence>
    </>
  )

  const hasStart = Boolean(host && offered && !missing)
  const writer = usePlaceWriter({ enabled: Boolean(onScreen && host && !x && !waiting && hasStart && ready && !picking.bar && !lineup), scope: bot.id, title: "Research", bot, route: placeRoute(options) })
  const startBox =
    hasStart ? (
      <StartBox
        choices={KIND_CHOICES}
        value={kind}
        onChoice={setKind}
        choicesOff={!ready}
        note={ready ? undefined : `${bot.name} can’t research yet: ${info?.research?.reason ?? ""}`}
        text={ask}
        onText={setAsk}
        onSend={() => begin(ask, kind, () => setAsk(""))}
        placeholder={KINDS[kind].ex}
        label={`Start research: ${KINDS[kind].short}`}
        after={(typed) => <StartSend label="Start research" typed={typed} />}
        launcher={writer.launcher}
      />
    ) : undefined

  const board = (): ResearchBoard => {
    const part = (card: Card, node: ReactNode): Part => ({
      key: card.h.id,
      at: card.h.createdAt,
      node,
    })
    return {
      able: Boolean(host) && (offered || info === null),
      settled: info === null || (info !== undefined && !offered) || Boolean(listed) || read.failed,
      count: all.length,
      needs: needs.map((c) => part(c, needCard(c))),
      working: working.map((c) => part(c, workCard(c))),
      done: done.map((c) => ({ ...part(c, libraryCard(c)), kind: c.m.kind, group: c.m.group })),
      begin,
      remove,
    }
  }

  const presented = writer.present(host && !x && !waiting ? (picking.bar ?? startBox) : undefined, <>{over}{picking.over}</>, body)
  return {
    board,
    ...presented,
    wide: "scroll" as const,
    /** Missions that wait on the person, for the sidebar's line. */
    needs: needs.length,
    /** Missions being read or written. */
    working: working.length,
  }
}

/** What each host last said, so coming back to Research draws at once. */
const heldByHost: ListCache<HostMission, HostMission> = new Map()

/**
 * The bot's missions, read while Research shows: on change frames while the host stream is open and
 * otherwise once a minute, and every few seconds while one is being worked on. A delivered mission,
 * or the one open, is read on its own (with its ledger and what it came back with) once, and again
 * when the host says it changed.
 */
function useMissions(
  profile: Profile | undefined,
  host: HostConnection | undefined,
  onScreen: boolean,
  open: string | undefined,
  locatingId?: string,
) {
  const {
    held: mine,
    set,
    reread,
  } = useHostList(host, heldByHost, {
    onScreen,
    open,
    profile,
    kinds: ["research"],
    readOne: readMission,
    busy: (held) =>
      Boolean(locatingId) || (held?.items ?? []).some((m) => isWorking(m) || Boolean(m.pending)),
    step: async (host, held, stop) => {
      const signal = () => AbortSignal.any([stop, AbortSignal.timeout(READ_TIMEOUT_MS)])
      const list = await listMissions(host, signal())
      const details = held?.details ?? {}
      // The open mission is read every round while it reads, since a claim landing moves no stamp.
      const stale = list.missions.filter(
        (m) =>
          (m.id === open && (m.stage === "reading" || m.id === locatingId)) ||
          ((m.stage === "delivered" || m.id === open) && details[m.id]?.updatedAt !== m.updatedAt),
      )
      const fresh: Record<string, HostMission> = {}
      await readEach(stale, async (m) => {
        try {
          fresh[m.id] = await readMission(host, m.id, signal())
        } catch {
          // Its page says it couldn't be read.
        }
      })
      const unread = stale.filter((m) => !fresh[m.id]).map((m) => m.id)
      return (was) => ({
        ...was,
        items: list.missions,
        unavailable: list.unavailable,
        details: { ...was.details, ...fresh },
        failed: false,
        unread,
      })
    },
  })
  return {
    missions: mine?.items,
    details: mine?.details ?? {},
    unavailable: mine?.unavailable ?? "",
    failed: Boolean(mine?.failed),
    unread: mine?.unread ?? [],
    reread,
    /** A mission as the host just answered with it: the list keeps its old stamp, so it's read again. */
    put: (m: HostMission) =>
      set((was) => ({
        ...was,
        items: was.items?.some((z) => z.id === m.id)
          ? was.items.map((z) => (z.id === m.id ? { ...m, updatedAt: z.updatedAt } : z))
          : [m, ...(was.items ?? [])],
        // Kept beside what was read, but stamped as old, so the next round reads it whole again.
        details: {
          ...was.details,
          [m.id]: { ...was.details[m.id], ...m, updatedAt: was.details[m.id]?.updatedAt ?? -1 },
        },
      })),
    drop: (id: string) =>
      set((was) => {
        const { [id]: _gone, ...details } = was.details
        return { ...was, items: was.items?.filter((m) => m.id !== id), details }
      }),
  }
}
