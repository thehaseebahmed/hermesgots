/**
 * Research, as the board draws it. The home opens on one big ask box with the kinds of research as
 * chips, then what needs you (a brief or an outline you can approve right on its card, or a mission
 * that stopped), then what is being read, then the library, each card previewing its answer. A
 * mission's page leads with the answer in its kind's own shape, then the sections, every sentence
 * carrying the claim it came from; beside it sit the sources, Missed something? and the versions.
 */
import { SearchIcon, Trash2Icon } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import {
  briefDraftOf,
  missionOf,
  scopeDraftOf,
  type BriefDraft,
  type HostMission,
  type HostType,
  type ScopeDraft,
} from "@/lib/research-plan"
import { cn } from "@/lib/utils"
import { BarButton, SelectionBar, SelectionScope, useSelection } from "./selection"
import { BOTS, botById } from "./bots"
import { HeadAction, FootSlot, PageFrame, PageTitle, PhoneTop, SectionHead } from "./page-frame"
import { useDevice } from "./responsive"
import { FaceStartBox } from "./face-start-box"
import { RECENT } from "./lineup-seed"
import { Toast } from "./hub"
import { HubScope } from "./hub-scope"
import { BriefForm, ScopeForm } from "./research-forms"
import { LibraryCard, NeedCard, WorkCard, type ResearchAct } from "./research-parts"
import { Skeleton } from "./skeleton"
import { StartBox, StartSend, useStartChoice } from "./start-box"
import {
  MissionPage,
  Sheets,
  type MissedState,
  type ShareChange,
  type Sharing,
  type Sheet,
} from "./research-pages"
import {
  KINDS,
  KIND_ORDER,
  LINKS,
  MISSED,
  MISSED_DEFAULT,
  MISSED_ROOM,
  MISSIONS,
  MODELS,
  OTHERS_MISSIONS,
  SOURCE_KINDS,
  STAGES,
  WORKING,
  contentOf,
  isNeed,
  meterOf,
  previewOf,
  sourceKind,
  stageAt,
  stageFill,
  type Kind,
  type Mission,
  type ShareLink,
} from "./research-data"
import { LearnProposal, type LearnProposalStart } from "./research-learn-proposal"
import { CompareProposal, type CompareProposalStart } from "./research-compare-proposal"
import { ReviewPreview, type ReviewStart } from "./research-review-preview"
import { VerifyPreview, type VerifyStart } from "./research-verify-preview"
import { VisitPreview, type VisitStart } from "./research-visit-preview"
import { FilterChips, LeadParts } from "./work-marks"

const HOST_TYPES: Record<Kind, HostType> = {
  learn: "learn",
  compare: "compare",
  verify: "verify",
  visit: "visit",
  review: "literature",
}

/**
 * A board mission as its host would send it, so the board shows the app's own brief and outline
 * forms (`research-forms.tsx`) rather than copies of them.
 */
const hostOf = (m: Mission): HostMission =>
  missionOf({
    id: m.id,
    type: HOST_TYPES[m.kind],
    stage: m.stage === "scope" ? "scope" : "brief",
    input: m.q ?? m.title,
    title: m.title,
    goal: m.goal ?? "",
    audience: m.aud ?? "",
    format: (m.format ?? "").toLowerCase(),
    depth: m.depth,
    outline: m.outline ?? [],
    source_kinds: Object.entries(m.look ?? {})
      .filter(([, on]) => on)
      .map(([k]) => k),
    options: (m.options ?? []).map((name, i) => ({ id: `o${i}`, name })),
    criteria: (m.criteria ?? []).map((name, i) => ({ id: `k${i}`, name, weight: 1 })),
    restatement: m.kind === "verify" ? (m.q ?? m.title) : "",
    parts: m.kind === "verify" ? (m.outline ?? []).map((text, i) => ({ id: `p${i}`, text })) : [],
    ...(m.kind === "review"
      ? { review: { criteria: m.criteria ?? [], queries: m.outline ?? [] } }
      : {}),
    ...(m.kind === "visit"
      ? { visit: { place: { name: m.title }, covers: ["centre", "places", "food", "stay"] } }
      : {}),
  })!

export type ResearchStart =
  | LearnProposalStart
  | CompareProposalStart
  | ReviewStart
  | VerifyStart
  | VisitStart
  | "home"
  | "brief"
  | "scope"
  | "reading"
  | "guide"
  | "quiz"
  | "compare"
  | "claim"
  | "share"
  | "missed"
  | "failed"
  | "empty"
  | "loading"
  | "super"
  | "super-fan"
  | "shared"
  | "select"

/** The mission each moment opens on. */
const OPEN: Partial<Record<ResearchStart, string>> = {
  brief: "n1",
  scope: "n2",
  reading: "k1",
  guide: "r1",
  quiz: "r1",
  compare: "r2",
  shared: "r2",
  verify: "r3",
  visit: "r4",
  review: "r5",
  claim: "r1",
  share: "r3",
  missed: "r1",
  failed: "f1",
}

const CHIPS: { key: "all" | Kind; name: string }[] = [
  { key: "all", name: "All" },
  ...KIND_ORDER.map((k) => ({ key: k, name: KINDS[k].short })),
]

/** One step of a mission through the host's stages, and how long until the next. */
function step(m: Mission): { next: Mission; wait?: number; say?: string } {
  if (m.stage === "drafting")
    return { next: { ...m, stage: "brief" }, say: `Brief to review: ${m.title}` }
  if (m.stage === "outlining")
    return { next: { ...m, stage: "scope" }, say: `Outline to review: ${m.title}` }
  if (m.stage === "reading" && (m.src ?? 0) < (m.srcMax ?? 0))
    return { next: { ...m, src: (m.src ?? 0) + 3, claims: (m.claims ?? 0) + 8 }, wait: 700 }
  if (m.stage === "reading")
    return {
      next: { ...m, stage: "writing", part: 1, parts: m.kind === "learn" ? 4 : 5 },
      wait: 800,
    }
  if (m.stage === "writing" && (m.part ?? 0) < (m.parts ?? 0))
    return { next: { ...m, part: (m.part ?? 0) + 1 }, wait: 700 }
  if (m.stage === "writing") return { next: { ...m, stage: "reviewing" }, wait: 1100 }
  if (m.stage === "reviewing")
    return {
      next: { ...m, stage: "done", at: "Today", group: "week", fresh: true },
      say: `Mission ready: ${m.title}`,
    }
  return { next: m }
}

export function ResearchScreen({ start = "home" }: { start?: ResearchStart }) {
  const [back, setBack] = useState(false)
  if (
    !back &&
    (start === "learn-proposal" ||
      start === "learn-practice" ||
      start === "learn-evidence" ||
      start === "learn-long-title")
  )
    return <LearnProposal start={start} onBack={() => setBack(true)} />
  if (
    !back &&
    (start === "compare-proposal" ||
      start === "compare-scorecard" ||
      start === "compare-what-if" ||
      start === "compare-sources")
  )
    return <CompareProposal start={start} onBack={() => setBack(true)} />
  if (!back && (start === "review" || start === "review-papers" || start === "review-method"))
    return <ReviewPreview start={start} onBack={() => setBack(true)} />
  if (
    !back &&
    (start === "verify" ||
      start === "verify-evidence" ||
      start === "verify-sources" ||
      start === "verify-unchecked")
  )
    return <VerifyPreview start={start} onBack={() => setBack(true)} />
  if (
    !back &&
    (start === "visit" || start === "visit-see" || start === "visit-eat" || start === "visit-stay")
  )
    return <VisitPreview start={start} onBack={() => setBack(true)} />
  return <ResearchBoard start={back ? "home" : start} />
}

function ResearchBoard({ start }: { start: ResearchStart }) {
  const device = useDevice()
  const phone = device === "phone"
  const wide = !phone
  const superAgent = start === "super" || start === "super-fan"
  const [missions, setMissions] = useState<Mission[]>(() =>
    start === "empty" || start === "loading"
      ? []
      : superAgent
        ? [...MISSIONS.slice(0, 5), ...OTHERS_MISSIONS, ...MISSIONS.slice(5)]
        : MISSIONS,
  )
  const [open, setOpen] = useState<string | null>(OPEN[start] ?? null)
  const menuFrom = useRef<HTMLElement | null>(null)
  const [sheet, setSheet] = useState<Sheet>(
    start === "claim" || start === "share" || start === "missed" ? start : "",
  )
  const [claimId, setClaimId] = useState("c4")
  const [tab, setTab] = useState(start === "quiz" ? "Quiz" : "")
  const [quizMade, setQuizMade] = useState<Record<string, boolean>>({ r1: start === "quiz" })
  const [making, setMaking] = useState("")
  const [picked, setPicked] = useState<Record<string, number>>({})
  const [brief, setBrief] = useState<{ id: string; d: BriefDraft }>()
  const [scope, setScope] = useState<{ id: string; d: ScopeDraft }>()
  const kindChoices = KIND_ORDER.map((k) => ({
    id: k,
    label: KINDS[k].short,
    icon: KINDS[k].icon,
    tone: { soft: KINDS[k].soft, text: KINDS[k].text },
  }))
  const [kindId, setKind] = useStartChoice("hermes", "research", kindChoices)
  const kind: Kind = KIND_ORDER.includes(kindId as Kind) ? (kindId as Kind) : "learn"
  const [ask, setAsk] = useState("")
  const [chip, setChip] = useState<"all" | Kind>("all")
  const [sharing, setSharing] = useState<Sharing>({
    days: 7,
    incl: false,
    links: LINKS,
    unlink: "",
  })
  const [missed, setMissed] = useState<MissedState>({ picks: { 0: true }, text: "" })
  const [revs, setRevs] = useState<Record<string, [string, string][]>>({})
  const [toast, setToast] = useState("")
  const say = setToast

  // The walk through the stages runs on timers, which read the missions as they are when they fire.
  const live = useRef(missions)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const count = useRef(0)
  useEffect(() => {
    live.current = missions
  }, [missions])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const later = (fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms))
  }

  const byId = (id: string) => missions.find((m) => m.id === id)
  const patch = (id: string, more: Partial<Mission>) =>
    setMissions((all) => all.map((m) => (m.id === id ? { ...m, ...more } : m)))
  const advance = (id: string) => {
    const m = live.current.find((x) => x.id === id)
    if (!m || m.stage === "failed") return
    const s = step(m)
    setMissions((all) => all.map((x) => (x.id === id ? s.next : x)))
    if (s.say) say(s.say)
    if (s.wait) later(() => advance(id), s.wait)
  }
  const botName = (m: Mission) => botById(m.who).name
  const tag = (m: Mission) => (superAgent ? `${botName(m)} · ` : "")
  const content = (m: Mission) => contentOf(m, botName(m))
  const go = (id: string) => {
    setOpen(id)
    setSheet("")
    setTab("")
  }

  const begin = (words = ask, who = "hermes") => {
    const q = words.trim()
    if (!q) {
      say("Type what you want to find out")
      return
    }
    count.current += 1
    const K = KINDS[kind]
    const title = q.length > 44 ? `${q.slice(0, 42).replace(/\s+\S*$/, "")}…` : q
    const m: Mission = {
      id: `x${count.current}`,
      kind,
      who,
      stage: "drafting",
      at: "Just now",
      title,
      q,
      goal: `Answer “${q.replace(/\?$/, "")}” clearly, with sources you can check.`,
      format: K.outs[0],
      aud: "Just me",
      depth: "overview",
      outline:
        kind === "compare"
          ? ["The options", "What matters most", "How they compare", "The pick"]
          : kind === "visit"
            ? ["The centre", "Places", "Food", "Where to stay"]
            : ["The basics", "How it works", "Where it falls short", "What to read next"],
      look:
        kind === "visit"
          ? { official: true, guides: true, reviews: true }
          : { docs: true, articles: true },
      fresh: true,
    }
    setMissions((all) => [m, ...all])
    setAsk("")
    setChip("all")
    say("Hermes is drafting a brief")
    later(() => advance(m.id), 1600)
  }
  const approveBrief = (id: string) => {
    patch(id, { stage: "outlining" })
    say("Brief confirmed. Hermes is drafting the outline.")
    later(() => advance(id), 1500)
  }
  const approveScope = (m: Mission) => {
    if (!Object.values(m.look ?? {}).some(Boolean)) {
      say("Pick at least one kind of source")
      return
    }
    patch(m.id, { stage: "reading", src: 0, claims: 0, srcMax: m.depth === "deep" ? 18 : 9 })
    say("Reading started. A push tells you when it’s ready.")
    later(() => advance(m.id), 800)
  }
  const retry = (m: Mission) => {
    patch(m.id, { stage: "reading", srcMax: 12 })
    say(`Trying again with the ${m.src ?? 0} sources already read`)
    later(() => advance(m.id), 800)
  }

  // the home
  const needs = missions.flatMap((m) => (isNeed(m.stage) ? [{ ...m, stage: m.stage }] : []))
  const working = missions.filter((m) => WORKING.includes(m.stage))
  const done = missions.filter((m) => m.stage === "done")
  const shown = done.filter((m) => chip === "all" || m.kind === chip)
  const groups = (
    [
      ["week", "This week"],
      ["earlier", "Earlier"],
    ] as const
  )
    .map(([g, name]) => ({
      name,
      cards: shown
        .filter((m) => m.group === g)
        .sort((a, b) => Number(Boolean(b.fresh)) - Number(Boolean(a.fresh))),
    }))
    .filter((g) => g.cards.length)
  const sel = useSelection(
    undefined,
    true,
    start === "select" ? (groups[0]?.cards.slice(0, 2).map((m) => m.id) ?? []) : [],
  )

  const loading = start === "loading"
  const lead: { t: string; tone?: "info" | "green" }[] = !missions.length
    ? loading
      ? []
      : [{ t: "Nothing researched yet." }]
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

  const needActs = (m: Mission): ResearchAct[] =>
    m.stage === "brief"
      ? [
          {
            t: "Confirm brief",
            dark: true,
            label: `Confirm the brief for ${m.title}`,
            go: () => approveBrief(m.id),
          },
          { t: "Edit", label: `Edit the brief for ${m.title}`, go: () => go(m.id) },
        ]
      : m.stage === "scope"
        ? [
            { t: "Start reading", dark: true, go: () => approveScope(m) },
            { t: "Edit", label: `Edit the outline for ${m.title}`, go: () => go(m.id) },
          ]
        : [
            { t: "Try again", dark: true, label: `Try ${m.title} again`, go: () => retry(m) },
            { t: "Open", label: `Open ${m.title}`, go: () => go(m.id) },
          ]

  const cols = device === "desktop" ? "grid-cols-2" : "grid-cols-1"
  const home = (
    <div
      className={cn(
        "mx-auto flex max-w-[1120px] flex-col",
        phone ? "px-4 pb-10" : "px-7 pt-7 pb-10",
      )}
    >
      {phone && <PhoneTop search="Search research" />}
      <div className="flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <PageTitle
            title="Research"
            sub={<LeadParts parts={lead} />}
          />
        </div>
        {wide && (
          <HeadAction
            icon={SearchIcon}
            label="Search research"
            onClick={() => say("Searches titles and questions")}
          >
            Search
          </HeadAction>
        )}
      </div>
      {needs.length > 0 && (
        <section aria-label="Needs you" className="mt-7 flex flex-col gap-2.5">
          <SectionHead name="Needs you" count={needs.length} dot="bg-info" tone="info" />
          <div className={cn("grid items-start gap-3", cols)}>
            {needs.map((m) => (
              <NeedCard
                key={m.id}
                need={m.stage}
                kind={m.kind}
                title={m.title}
                sub={tag(m) + m.at}
                fresh={m.fresh}
                facts={
                  m.stage === "brief"
                    ? [
                        ["Goal", m.goal ?? ""],
                        [
                          "Written as",
                          `${m.format ?? KINDS[m.kind].outs[0]} · ${m.depth === "deep" ? "Deep" : "Overview"}`,
                        ],
                        ["For", m.aud ?? ""],
                      ]
                    : undefined
                }
                outline={m.stage === "scope" ? m.outline : undefined}
                looks={
                  m.stage === "scope"
                    ? Object.entries(m.look ?? {})
                        .filter(([, on]) => on)
                        .map(([k]) => sourceKind(k as keyof typeof SOURCE_KINDS)[0])
                    : undefined
                }
                error={m.stage === "failed" ? m.error : undefined}
                acts={needActs(m)}
                onOpen={() => go(m.id)}
              />
            ))}
          </div>
        </section>
      )}
      {working.length > 0 && (
        <section aria-label="Being researched" className="mt-7 flex flex-col gap-2.5">
          <SectionHead
            name="Being researched"
            count={working.length}
            dot="bg-primary dark:bg-success"
            tone="green"
          />
          <div className={cn("grid gap-2.5", cols)}>
            {working.map((m) => {
              const at = stageAt(m)
              return (
                <WorkCard
                  key={m.id}
                  kind={m.kind}
                  title={m.title}
                  sub={tag(m) + m.at}
                  meter={meterOf(m)}
                  fresh={m.fresh}
                  steps={STAGES.map((t, i) => ({
                    t,
                    fill: stageFill(m),
                    now: i === at,
                    done: i < at,
                  }))}
                  onOpen={() => go(m.id)}
                />
              )
            })}
          </div>
        </section>
      )}
      <section aria-label="Finished research" className="mt-[30px] flex flex-col gap-3.5">
        {missions.length > 0 && (
          <FilterChips label="Kind" items={CHIPS} value={chip} onChange={setChip} />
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
              {g.cards.map((m) => {
                const c = content(m)
                return (
                  <LibraryCard
                    key={m.id}
                    kind={m.kind}
                    title={m.title}
                    sum={c.sum}
                    line={previewOf(m, c, Boolean(quizMade[m.id]))}
                    meta={`${tag(m)}${m.at} · ${c.nsrc} sources`}
                    verdict={m.kind === "verify" ? c.verdict : undefined}
                    fresh={m.fresh}
                    onOpen={() => go(m.id)}
                    pickKey={m.id}
                  />
                )
              })}
            </div>
          </div>
        ))}
        {loading && <Skeleton label="Reading research…" />}
        {!groups.length && !loading && (
          <div className="flex flex-col items-center gap-2 rounded-3xl bg-muted/50 px-5 py-10 text-center">
            <h2 className="text-xl font-semibold">
              {done.length ? "Nothing of this kind yet" : "No finished research yet"}
            </h2>
            <p className="max-w-[460px] text-[15px] leading-normal text-pretty text-foreground/75">
              {done.length
                ? "Pick another kind above."
                : "Ask something above. Hermes writes it up with a source on every sentence."}
            </p>
          </div>
        )}
      </section>
    </div>
  )

  // Every change to sharing goes through here: the link's length, the searches, a new link, a delete.
  const changeShare = (m: Mission, c: ShareChange) => {
    const mine = sharing.links[m.id] ?? []
    if (c.set === "days") setSharing({ ...sharing, days: c.days })
    else if (c.set === "incl") setSharing({ ...sharing, incl: !sharing.incl })
    else if (c.set === "unlink") {
      setSharing({ ...sharing, unlink: c.id })
      setSheet("unlink")
    } else if (c.set === "unlinked") {
      const left = mine.filter((l) => l.id !== sharing.unlink)
      setSharing({ ...sharing, links: { ...sharing.links, [m.id]: left } })
      setSheet("share")
      say("Link deleted")
    } else {
      count.current += 1
      const d = sharing.days
      const l: ShareLink = {
        id: `l${count.current + 1}`,
        days: d,
        made: "today",
        left: `Expires in ${d} ${d === 1 ? "day" : "days"}`,
      }
      setSharing({ ...sharing, links: { ...sharing.links, [m.id]: [l, ...mine] } })
      say("Link copied")
    }
  }

  const m = open ? byId(open) : undefined
  const hm = m && (m.stage === "brief" || m.stage === "scope") ? hostOf(m) : undefined
  const briefDraft = hm && (brief?.id === hm.id ? brief.d : briefDraftOf(hm))
  const scopeDraft = hm && (scope?.id === hm.id ? scope.d : scopeDraftOf(hm))
  const form =
    m && hm && briefDraft && m.stage === "brief" ? (
      <BriefForm
        m={hm}
        bot={botName(m)}
        draft={briefDraft}
        busy={false}
        onDraft={(change) => setBrief({ id: m.id, d: { ...briefDraft, ...change } })}
        onConfirm={() => {
          patch(m.id, {
            title: briefDraft.title || m.title,
            goal: briefDraft.goal,
            aud: briefDraft.audience,
            depth: briefDraft.depth,
            options: briefDraft.options,
            criteria: briefDraft.criteria.map((k) => k.name),
          })
          approveBrief(m.id)
        }}
      />
    ) : m && hm && scopeDraft && m.stage === "scope" ? (
      <ScopeForm
        m={hm}
        bot={botName(m)}
        draft={scopeDraft}
        busy={false}
        onDraft={(change) => setScope({ id: m.id, d: { ...scopeDraft, ...change } })}
        onStart={() => {
          const look = Object.fromEntries(scopeDraft.sources.map((k) => [k, true]))
          patch(m.id, { outline: scopeDraft.outline, look })
          approveScope({ ...m, look })
        }}
        onBrief={() => patch(m.id, { stage: "brief" })}
      />
    ) : undefined
  const page = m && (
    <MissionPage
      m={m}
      c={content(m)}
      shared={start === "shared" ? { left: "Expires in 3 days" } : undefined}
      view={{
        tab,
        revs: revs[m.id] ?? [],
        made: [KINDS[m.kind].outs[0], "Glossary", ...(quizMade[m.id] ? ["Quiz"] : [])],
        making: making === m.id ? "Quiz" : "",
        picked,
        missed: m.kind === "learn",
        form,
      }}
      act={{
        onMenu: (button) => {
          menuFrom.current = button
          setSheet((s) => (s === "menu" ? "" : "menu"))
        },
        onTab: setTab,
        onPick: (k, i) => setPicked({ ...picked, [k]: i }),
        onMake: () => {
          setMaking(m.id)
          later(() => {
            setQuizMade((q) => ({ ...q, [m.id]: true }))
            setMaking("")
          }, 1400)
        },
        onSource: (s) => say(`Opens ${s.site} in your browser`),
        onBack: () => {
          setOpen(null)
          setSheet("")
        },
        onSheet: setSheet,
        onClaim: (id) => {
          setClaimId(id)
          setSheet("claim")
        },
        onRetry: () => retry(m),
      }}
    />
  )

  const over = m && (
    <Sheets
      m={m}
      c={content(m)}
      sheet={sheet}
      claimId={claimId}
      share={{
        days: sharing.days,
        incl: sharing.incl,
        include:
          m.kind === "verify"
            ? "the searches"
            : m.kind === "visit"
              ? "your diets, budget and notes"
              : "",
        links: sharing.links[m.id] ?? [],
        change: (c) => changeShare(m, c),
        copy: () => say("Link copied"),
      }}
      missed={{
        ...missed,
        on: m.kind === "learn",
        sugg: MISSED[m.id] ?? MISSED_DEFAULT,
        room: MISSED_ROOM,
        change: (more) => setMissed((x) => ({ ...x, ...more })),
      }}
      models={MODELS}
      rewrite={m.kind === "learn"}
      act={{
        menu: menuFrom,
        onSheet: setSheet,
        onCopy: () => {
          setSheet("")
          say("Copied as Markdown")
        },
        onSource: (s) => say(`Opens ${s.site} in your browser`),
        onMore: (asked) => {
          const n = asked.length
          const c = content(m)
          setRevs({
            ...revs,
            [m.id]: [
              ...(revs[m.id] ?? []),
              [`Added ${n} ${n === 1 ? "question" : "questions"}`, "Today"],
            ],
          })
          setSheet("")
          setMissed({ picks: {}, text: "" })
          patch(m.id, { stage: "reading", src: c.nsrc, claims: c.nclaims, srcMax: c.nsrc + 6 })
          say(`Researching ${n} more. The current version stays until the new one is ready.`)
          later(() => advance(m.id), 800)
        },
        onModel: (_id, name) => {
          setRevs({ ...revs, [m.id]: [...(revs[m.id] ?? []), [`Rewritten with ${name}`, "Today"]] })
          setSheet("")
          patch(m.id, { stage: "writing", part: 1, parts: 4 })
          say(`Rewriting with ${name} from the same sources`)
          later(() => advance(m.id), 800)
        },
        onDelete: () => {
          setMissions(missions.filter((x) => x.id !== m.id))
          setOpen(null)
          setSheet("")
          say(`Deleted “${m.title}”`)
        },
      }}
    />
  )

  const reading = working.some((x) => x.stage === "reading")
  // A shared link's page: the same page with no app around it.
  if (start === "shared" && page)
    return (
      <HubScope bot={BOTS[0]} className="relative size-full bg-background text-foreground">
        <div className="size-full overflow-y-auto">{page}</div>
        {over}
        {toast && <Toast>{toast}</Toast>}
      </HubScope>
    )
  return (
    <PageFrame
      place="research"
      placeLines={{
        research: needs.length
          ? {
              line: `${needs.length} ${needs.length === 1 ? "needs you" : "need you"}`,
              tone: "info",
              dot: true,
              ring: reading,
            }
          : { line: reading ? "Reading" : "", ring: reading },
      }}
      bot={BOTS[0]}
      superAgent={superAgent}
      foot={
        !page && sel.selecting ? (
          <FootSlot>
            <SelectionBar count={sel.picked.length} onDone={sel.clear}>
              <BarButton
                icon={Trash2Icon}
                label="Delete"
                danger
                onClick={() => {
                  setMissions((all) => all.filter((x) => !sel.picked.includes(x.id)))
                  sel.clear()
                }}
              />
            </SelectionBar>
          </FootSlot>
        ) : !page ? (
          <FootSlot>
            {superAgent ? (
              <FaceStartBox
                className="px-0"
                choices={kindChoices}
                value={kind}
                onChoice={setKind}
                bots={RECENT}
                picked={RECENT[0]}
                wordsOnly
                placeholder={() => KINDS[kind].ex}
                onSent={(words, bot) => begin(words, bot.id)}
                start={
                  start === "super-fan"
                    ? { typed: "Which heat pump suits a 1930s house?", fan: "send" }
                    : {}
                }
              />
            ) : (
              <StartBox
              className="px-0"
              choices={kindChoices}
              value={kind}
              onChoice={setKind}
              text={ask}
              onText={setAsk}
              onSend={() => begin()}
              placeholder={KINDS[kind].ex}
              label={`Start research: ${KINDS[kind].short}`}
              after={(typed) => <StartSend label="Start research" typed={typed} />}
            />
            )}
          </FootSlot>
        ) : undefined
      }
      over={
        <>
          {over}
          {toast && <Toast>{toast}</Toast>}
        </>
      }
    >
      {page ?? <SelectionScope value={sel}>{home}</SelectionScope>}
    </PageFrame>
  )
}
