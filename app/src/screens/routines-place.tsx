import {
  placeRoute,
  useLiveStart,
  usePlaceWriter,
  type PlaceStartOptions,
} from "@/components/place-writer"
/**
 * Routines, with a real bot: its host's cron jobs as a day plan. What keeps failing leads, then what
 * runs next, large, then the rest by when it runs, and what's paused. A routine's page shows what it
 * said last time, its runs, when it runs next and what it does. The box at the foot asks the bot for
 * a new routine in plain words, in a chat of its own, with the form one tap away.
 *
 * What the host can't do stays hidden: the run history and a run's transcript need the plugin's
 * `cron_runs`, editing its `routine_edit`. Skipping one run needs plugin work, so it isn't offered.
 * The plan is `lib/routine-plan.ts`'s, the routes `lib/routines-host.ts`'s.
 */
import {
  CalendarClockIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  Trash2Icon,
} from "lucide-react"
import { useLiveQuery } from "dexie-react-hooks"
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"

import type { Bot } from "@/components/bots"
import type { Part } from "@/components/lineup-gather"
import { ActivityRail, type ActivityWork } from "@/components/activity-rail"
import { AskBox, PageSheet, PageTitle, PillButton, SectionHead, PageTopBar } from "@/components/page-frame"
import { Presence } from "@/components/presence"
import { useDevice } from "@/components/responsive"
import { FailCard, NextHero, RoutineRow } from "@/components/routine-parts"
import { FormSheet, RoutinePage, type FormValues, type Landing } from "@/components/routine-pages"
import {
  AnswerBody,
  AnswerThreadLink,
  RunReadOnlyNote,
  RunThreadBody,
} from "@/components/run-thread"
import { OptionsMenu } from "@/components/options-menu"
import {
  SelectionScope,
  useListed,
  useSelection,
  useSelectionScope,
} from "@/components/selection"
import { SheetRow } from "@/components/sheets"
import { HeadCoin, ThreadBar } from "@/components/thread-bar"
import { EmptyState, FilterChips, GREEN_FILL, LeadParts, type Tone } from "@/components/work-marks"
import { readSkills, type Connection } from "@/chat-next/api"
import { ChatDriver } from "@/chat-next/driver"
import type { Row } from "@/chat-next/fold"
import { readOnlySnapshot } from "@/chat-next/read-only"
import { Skeleton } from "@/components/skeleton"
import { READ_TIMEOUT_MS, ROUTINES_MS, SAFETY_MS } from "@/lib/freshness"
import { db, type Profile } from "@/lib/db"
import { NO_PROFILES, ROUTINE_KINDS, useHostChanges } from "@/lib/host-stream"
import { onReconnect } from "@/lib/reach"
import { useOnline } from "@/lib/use-reach"
import { updateTarget, usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { words as said } from "@/lib/profile-words"
import {
  PRESET_DEFAULT,
  PRESET_FIELD,
  bodyOf,
  clockOf,
  dayLow,
  dayOf,
  deliverOf,
  durOf,
  failWords,
  formOf,
  formProblem,
  formWords,
  inWords,
  isPaused,
  kindOf,
  newForm,
  patchOf,
  planOf,
  routinesOf,
  standingOf,
  streakOf,
  stripOf,
  wordsOf,
  type HostRoutine,
  type HostRun,
  type Kind,
  type Planned,
} from "@/lib/routine-plan"
import { readInbox, startFromInbox, useInboxItem } from "@/lib/routine-inbox"
import { routineWhen } from "@/lib/routine-message"
import { jobsOwner, shareJobs } from "@/lib/routines-today"
import { AutomationsSection, useHostAutomations, type HostAutomations } from "./automations-home"
import { useRoutinesBar, type RoutineBatch } from "./routines-selection"
import {
  ROUTINE_FEATURES as F,
  controlRoutine,
  createRoutine,
  deleteRoutine,
  listRoutines,
  readJobs,
  readLastSaid,
  readRunTranscript,
  readRuns,
  updateRoutine,
} from "@/lib/routines-host"
import { eachSideBySide, pickKey } from "@/lib/selection"
import { tell } from "@/lib/tell"
import { useMinute } from "@/lib/use-minute"
import { cn } from "@/lib/utils"
import { useProfile } from "@/lib/shared-records"

export interface RoutinesPlaceOptions extends PlaceStartOptions {
  onScreen: boolean
  /** The routine whose page is open, by its id. */
  open?: string
  /** The run open as its own page, from `/bot/:bot/routines/run/:run`. */
  openRun?: string
  backTo?: string
  onOpenRun: (id: string) => void
  /** Opens a routine's page, or the home with none. */
  onOpen: (id: string | undefined) => void
  /** Opens one of the host's automations. */
  onOpenAutomation: (id: string) => void
  /** Opens one of the bot's chats, `replace` in the current page's place. */
  onThread: (chatId: string, replace?: boolean) => void
  /** Opens a new chat with its box already filled in. */
  onAsk: (words: string) => void
  onBack: () => void
  onSearch: () => void
  /** Opens the bot's profile from a run header's coin. */
  onProfile?: () => void
  /** The routines home sits in the page row, under the hub's own header on a phone. */
  homeRow?: boolean
  /** Lineup shows this bot's routines among every bot's, so each names its bot. */
  lineup?: { chip: "all" | Kind }
}

/** This bot's routines for Lineup's page, which draws every bot's together. */
export interface RoutinesBoard {
  /** The host can be asked for a routine. */
  able: boolean
  /** The list was read, or it can't be. */
  settled: boolean
  count: number
  fails: Part[]
  /** What runs next: large if no other bot's runs sooner, a row like the rest otherwise. */
  hero?: { at: number; name: string; big: ReactNode; row: Part }
  asking: Part[]
  running: Part[]
  today: Part[]
  later: Part[]
  paused: Part[]
  over: ReactNode
  /** The host's automations, where this bot shows them. */
  automations: HostAutomations
  /** What the bot's routines answer to Lineup's selection. */
  batch: RoutineBatch
  /** Asks for a routine; `failed` puts the words back where the host never took them. */
  ask: (words: string, failed: () => void) => void
  form: () => void
}

/** How often the host is asked again while a routine runs or one is being set up. */
const BUSY_MS = 5_000
/** How long a routine you started stays shown as running before its host says so. */
const STARTED_MS = 2 * 60_000

// oxlint-disable-next-line react/only-export-components
export const ROUTINE_CHIPS: { key: "all" | Kind; name: string }[] = [
  { key: "all", name: "All" },
  { key: "daily", name: "Daily" },
  { key: "weekly", name: "Weekly" },
  { key: "often", name: "Often" },
  { key: "other", name: "Other" },
]

type Sheet = "" | "edit" | "new" | "delete" | "menu"

/** A routine asked for in plain words: the chat it's being set up in. */
interface Asking {
  id: string
  words: string
  driver: ChatDriver
  /** The jobs the host had when you asked, so the one it made can be told apart. */
  had: Set<string>
  /** The host took the ask, so its chat's turn is the bot's to end. */
  sent?: boolean
  /** The bot's turn ended without a new routine: it answered in the chat instead. */
  answered?: boolean
}

// oxlint-disable-next-line react/only-export-components
export function useRoutinesPlace(bot: Bot, options: RoutinesPlaceOptions) {
  const { onScreen, open, openRun, onOpenRun, onOpen, onThread, onAsk, onBack, onSearch, onProfile, backTo, homeRow, lineup } = options
  /** Lineup's rows are every bot's, so each says whose it is. */
  const tag = lineup ? `${bot.name} · ` : ""
  const coin = lineup && bot
  const device = useDevice()
  const phone = device === "phone"
  const profile = useProfile(bot.id)
  const baseUrl = profile?.baseUrl
  const apiKey = profile?.apiKey
  const host = useMemo<HostConnection | undefined>(
    () => (baseUrl !== undefined && apiKey !== undefined ? { baseUrl, apiKey } : undefined),
    [baseUrl, apiKey],
  )
  const connection = useMemo<Connection | undefined>(
    () => host && { server: host.baseUrl, key: host.apiKey },
    [host],
  )
  const info = usePluginInfo(onScreen ? host : undefined)
  const has = (feature: string) => Boolean(info?.features.includes(feature))
  const now = useMinute()
  const automations = useHostAutomations(bot.id, onScreen && !open && !openRun)

  const [asking, setAsking] = useState<Asking[]>([])
  const [started, setStarted] = useState<Record<string, number>>({})
  const [activity, setActivity] = useState<{ run: string; work: ActivityWork }>()
  const read = useRoutines(
    host,
    profile,
    jobsOwner({ id: bot.id, baseUrl: baseUrl ?? "" }),
    onScreen,
    has(F.runs),
    asking.some((a) => !a.answered) || hasStarted(started, now),
  )
  const routines = read.routines
  const runs = read.runs

  // A routine you ran stays running until its host says it ran, or for a while.
  const isStarted = (r: HostRoutine) => {
    const at = started[r.id]
    if (!at || now - at > STARTED_MS) return false
    const last = runs[r.id]?.at(-1)
    const done = r.lastRunAt !== undefined && r.lastRunAt >= at - 5_000
    return !done && !(last && last.at >= at - 5_000 && last.status !== "running")
  }
  const standing = (r: HostRoutine) => (isStarted(r) ? "running" : standingOf(r, runs[r.id]))

  const [ownChip, setChip] = useState<"all" | Kind>("all")
  const chip = lineup?.chip ?? ownChip
  const menuFrom = useRef<HTMLElement | null>(null)
  const [sheet, setSheet] = useState<Sheet>("")

  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)

  const current = open ? routines?.find((r) => r.id === open) : undefined
  // A page whose routine is gone, deleted here or elsewhere, goes back to the home.
  const gone = Boolean(open && routines && !current)
  const leave = useEffectEvent(() => onOpen(undefined))
  useEffect(() => {
    if (gone && onScreen) leave()
  }, [gone, onScreen])
  const sheetFor = current ? sheet : sheet === "new" ? sheet : ""

  // Lineup's selection is its page's, over every bot's routines; one bot's Routines holds its own.
  const outer = useSelectionScope()
  const own = useSelection(undefined, onScreen && !open && !openRun && !lineup)
  const sel = outer ?? own
  const keyOf = (r: HostRoutine) => pickKey(bot.id, r.id)
  useListed(sel, bot.id, routines?.map(keyOf))
  // A pause or a resume the reader pressed, drawn at once until the host's list says the same.
  const [held, setHeld] = useState<Record<string, "pause" | "resume">>({})
  const landed = Object.keys(held).filter((id) => {
    const r = routines?.find((one) => one.id === id)
    return !r || isPaused(r) === (held[id] === "pause")
  })
  if (landed.length)
    setHeld((was) => Object.fromEntries(Object.entries(was).filter(([id]) => !landed.includes(id))))
  const drawnAs = (r: HostRoutine): HostRoutine =>
    held[r.id] === "pause"
      ? { ...r, enabled: false, state: "paused" }
      : held[r.id] === "resume"
        ? { ...r, enabled: true, state: "scheduled" }
        : r
  const batch: RoutineBatch = {
    paused: (id) => {
      const r = routines?.find((one) => one.id === id)
      return r && isPaused(drawnAs(r))
    },
    control: async (ids, action) => {
      if (!host) return ids
      setHeld((was) => ({ ...was, ...Object.fromEntries(ids.map((id) => [id, action])) }))
      const refused = await eachSideBySide(ids, (id) => controlRoutine(host, id, action))
      setHeld((was) =>
        Object.fromEntries(Object.entries(was).filter(([id]) => !refused.includes(id))),
      )
      read.reread()
      return refused
    },
    remove: async (ids) => {
      if (!host) return ids
      const refused = await eachSideBySide(ids, (id) => deleteRoutine(host, id))
      read.reread()
      return refused
    },
  }
  const picking = useRoutinesBar(own, new Map([[bot.id, batch]]))
  const visible = (routines ?? [])
    .filter((r) => !sel.gone.has(keyOf(r)))
    .map(drawnAs)
    .filter((r) => chip === "all" || kindOf(r.schedule) === chip)
  const plan = planOf(
    visible.map((r) => (isStarted(r) ? { ...r, state: "running" } : r)),
    runs,
    now,
  )

  // What a routine said last: its newest good run's session, read off the host.
  const lastGood = (r: HostRoutine) => runs[r.id]?.findLast((x) => x.status === "ok")
  const saidOf = useSaid(connection, [
    plan.hero && lastGood(plan.hero.routine)?.session,
    current && lastGood(current)?.session,
  ])

  const skills = useSkills(connection, sheetFor === "new" || sheetFor === "edit")

  /** A write to the host, and a read of what changed. */
  const write = async <T,>(go: () => Promise<T>): Promise<T | undefined> => {
    if (busy) return undefined
    setBusy(true)
    try {
      const value = await go()
      read.reread()
      return value
    } catch (error) {
      tell(said(error, `Couldn’t reach ${bot.host}`), "failure")
      return undefined
    } finally {
      setBusy(false)
    }
  }

  const runNow = (r: HostRoutine) => {
    if (!host) return
    if (standing(r) === "running") return tell("It’s running now")
    void write(() => controlRoutine(host, r.id, "run")).then((ok) => {
      if (ok !== undefined) setStarted((all) => ({ ...all, [r.id]: Date.now() }))
    })
  }
  const pause = (r: HostRoutine) => {
    if (!host) return
    setSheet("")
    void write(() => controlRoutine(host, r.id, "pause"))
  }
  const resume = async (r: HostRoutine) => {
    if (!host) return
    setSheet("")
    const back = await write(() => controlRoutine(host, r.id, "resume"))
    if (back?.nextRunAt)
      tell(
        `Resumed. Next run ${dayLow(back.nextRunAt, now)} at ${clockOf(back.nextRunAt)}`,
        "success",
      )
  }
  const askFix = (r: HostRoutine) =>
    onAsk(
      `My routine “${r.name}” keeps failing${r.lastError ? " with this error" : ""}. Can you find out why and fix it?\n\n${
        r.lastError ? `> ${r.lastError.split("\n").join("\n> ")}\n\n` : ""
      }`,
    )

  /** Asks the bot for a routine in plain words, in a new chat of its own, and follows it. */
  const ask = async (words: string, failed = () => setText(words)) => {
    if (!profile || !connection) return false
    const driver = new ChatDriver(bot.id, connection, null)
    const id = `${Date.now()}`
    const had = new Set((routines ?? []).map((r) => r.id))
    setAsking((all) => [...all, { id, words, driver, had }])
    setChip("all")
    await driver.open()
    if (!(await driver.send(`Set up a routine: ${words}`))) {
      driver.close()
      setAsking((all) => all.filter((a) => a.id !== id))
      failed()
      tell(`Couldn’t reach ${bot.host}`, "failure")
      return false
    }
    setAsking((all) => all.map((a) => (a.id === id ? { ...a, sent: true } : a)))
    return true
  }
  // Each ask's turn, as it ends: a new routine on the host takes its row's place.
  const asked = useAskings(asking)
  const checking = useRef(new Set<string>())
  const [recheck, setRecheck] = useState(0)
  const settle = useEffectEvent(async (a: Asking) => {
    if (!host || checking.current.has(a.id)) return
    checking.current.add(a.id)
    let jobs: HostRoutine[]
    try {
      jobs = await listRoutines(host)
    } catch {
      // The row stays Setting up, and the host is asked again shortly.
      window.setTimeout(() => setRecheck((n) => n + 1), BUSY_MS)
      return
    } finally {
      checking.current.delete(a.id)
    }
    read.reread()
    const made = jobs.find((r) => !a.had.has(r.id))
    if (made) {
      a.driver.close()
      setAsking((all) => all.filter((x) => x.id !== a.id))
    } else setAsking((all) => all.map((x) => (x.id === a.id ? { ...x, answered: true } : x)))
  })
  useEffect(() => {
    for (const a of asking)
      if (a.sent && !a.answered && asked[a.id] === "done") void Promise.resolve().then(() => settle(a))
  }, [asking, asked, recheck])
  // The chats follow nothing once the bot's hub goes.
  const askingRef = useRef(asking)
  useEffect(() => {
    askingRef.current = asking
  }, [asking])
  useEffect(() => () => askingRef.current.forEach((a) => a.driver.close()), [])

  const runsOf = (r: HostRoutine) => runs[r.id] ?? []
  const finished = (r: HostRoutine) =>
    runsOf(r).filter((x) => x.status === "ok" || x.status === "failed")
  const landingOf = (r: HostRoutine): Landing => {
    const to = deliverOf(r.deliver)
    return to === "keep" ? { to: "other", name: targetName(r.deliver) } : { to }
  }
  const words = (r: HostRoutine) => wordsOf(r)
  // `undefined` while it's still being read; empty when the run said nothing or couldn't be read.
  const preview = (session?: string) => {
    const words = session ? saidOf[session] : ""
    return words === undefined ? undefined : plainOf(words)
  }

  const empty = routines !== undefined && routines.length === 0 && asking.length === 0
  const noPlugin = Boolean(info) && !has(F.runs)
  const lead: { t: string; tone?: Tone }[] = empty
    ? [{ t: "No routines yet" }]
    : !visible.length && asking.length === 0
      ? [{ t: "Nothing here with this filter" }]
      : [
          ...(plan.fails.length
            ? [
                {
                  t: `${plan.fails.length} ${plan.fails.length === 1 ? "needs" : "need"} you`,
                  tone: "danger" as const,
                },
                { t: ". " },
              ]
            : [{ t: "All running fine. ", tone: "green" as const }]),
          ...(plan.hero
            ? [{ t: `Next up: ${plan.hero.routine.name}.` }]
            : []),
        ]

  const title = (
    <PageTitle
      title="Routines"
      sub={
        read.failed && !routines ? (
          `Couldn’t reach ${bot.host}`
        ) : routines ? (
          <LeadParts parts={lead} />
        ) : undefined
      }
    />
  )

  const failCard = (r: HostRoutine) => {
              const n = streakOf(r, runsOf(r))
              const strip = stripOf(runsOf(r), 12)
              const bad = strip.filter((x) => x === "fail").length
              const good = strip.filter((x) => x === "ok").length
              return (
                <FailCard
                  key={r.id}
                  name={r.name}
                  sched={tag + words(r)}
                  why={failWords(n, r.lastStatus === "delivery_failed")}
                  error={r.lastError}
                  strip={strip}
                  stripLabel={`Last ${good + bad} runs: ${good} succeeded, ${bad} failed`}
                  onOpen={() => onOpen(r.id)}
                  acts={[
                    { t: `Ask ${bot.name} to fix it`, dark: true, go: () => askFix(r) },
                    { t: "Run again", label: `Run ${r.name} again`, go: () => runNow(r) },
                    { t: "Pause", label: `Pause ${r.name}`, go: () => pause(r) },
                  ]}
                />
              )
  }
  const heroCard = ({ routine: r, next }: Planned) => {
          const done = finished(r)
          const last = done.at(-1)
          const good = lastGood(r)
          const at = good?.at ?? (r.lastStatus === "ok" ? r.lastRunAt : undefined)
          const words = preview(good?.session)
          return (
            <NextHero
              name={r.name}
              day={dayOf(next!, now)}
              clock={clockOf(next!)}
              soon={inWords(next!, now)}
              sched={tag + wordsOf(r)}
              saidWhen={
                at
                  ? `What it said ${dayLow(at, now)} at ${clockOf(at)}`
                  : last || r.lastRunAt
                    ? "It hasn’t worked yet"
                    : "It hasn’t run yet"
              }
              said={
                at
                  ? words === undefined
                    ? "…"
                    : words || "Couldn’t read what it said."
                  : `Its first run is ${dayLow(next!, now)} at ${clockOf(next!)}.`
              }
              runs={done.map((run) => (run.status === "ok" ? "ok" : "fail"))}
              onPick={
                done.length
                  ? (i) => {
                      const run = pickRun(done, i)
                      if (run) onOpenRun(run.id)
                    }
                  : undefined
              }
              onOpen={() => onOpen(r.id)}
              acts={[
                {
                  t: "Run now",
                  dark: true,
                  label: `Run ${r.name} now`,
                  go: () => runNow(r),
                },
              ]}
            />
          )
  }
  const askingRow = (a: Asking) => (
          <RoutineRow
            key={a.id}
            spin={!a.answered}
            day={a.answered ? "In a chat" : "Setting up"}
            coin={coin}
            name={a.words}
            fresh
            sub={
              a.answered
                ? `${bot.name} answered. Open the chat to finish.`
                : `${bot.name} is setting it up in a chat`
            }
            onOpen={() => {
              const chat = a.driver.chat_
              if (chat) onThread(chat)
            }}
          />
  )
  const runningRow = (r: HostRoutine) => (
          <RoutineRow
            key={r.id}
            spin
            day="Running"
            coin={coin}
            name={r.name}
            sub={words(r)}
            onOpen={() => onOpen(r.id)}
            pickKey={keyOf(r)}
          />
  )
  const planRow = ({ routine: r, next }: Planned) => (
            <RoutineRow
              key={r.id}
              clock={next !== undefined ? clockOf(next) : undefined}
              day={next !== undefined ? dayOf(next, now) : "Not planned"}
              coin={coin}
            name={r.name}
              sub={words(r)}
              strip={!phone && finished(r).length ? stripOf(runsOf(r), 8) : undefined}
              onOpen={() => onOpen(r.id)}
              pickKey={keyOf(r)}
            />
  )
  const pausedRow = (r: HostRoutine) => (
          <RoutineRow
            key={r.id}
            day="Paused"
            coin={coin}
            name={r.name}
            sub={words(r)}
            faded
            onOpen={() => onOpen(r.id)}
            acts={[{ t: "Resume", label: `Resume ${r.name}`, go: () => void resume(r) }]}
            pickKey={keyOf(r)}
          />
  )

  const home = (
    <div
      className={cn(
        "flex flex-col gap-6",
        phone ? "pb-6" : "mx-auto w-full max-w-[1120px] px-7 pt-7 pb-8",
      )}
    >
      {phone && !homeRow ? (
        <PageTopBar onBack={onBack} backTo={backTo} onSearch={onSearch}>
          {title}
        </PageTopBar>
      ) : (
        title
      )}
      {read.failed && !routines && (
        <div>
          <PillButton size={44} onClick={read.reread}>
            Try again
          </PillButton>
        </div>
      )}
      {!routines && !read.failed && !asking.length && <Skeleton label="Reading routines…" />}
      {!empty && routines && routines.length > 1 && (
        <FilterChips label="How often" items={ROUTINE_CHIPS} value={chip} onChange={setChip} />
      )}
      {empty && (
        <EmptyState icon={<CalendarClockIcon />} className="pt-16">
          Nothing runs on its own yet. Ask {bot.name} for a routine below, like a morning brief.
        </EmptyState>
      )}
      {plan.fails.length > 0 && (
        <section aria-label="Needs you" className="flex flex-col gap-3">
          <SectionHead
            name="Needs you"
            dot="bg-destructive"
            tone="danger"
            count={plan.fails.length}
          />
          <div className={cn("grid gap-3", device === "desktop" ? "grid-cols-2" : "grid-cols-1")}>
            {plan.fails.map(failCard)}
          </div>
        </section>
      )}
      {plan.hero && heroCard(plan.hero)}
      <RoutineList name="Setting up" dot="bg-info" tone="info" rows={asking}>
        {askingRow}
      </RoutineList>
      <RoutineList name="Running now" dot={GREEN_FILL} tone="green" rows={plan.running}>
        {runningRow}
      </RoutineList>
      {(
        [
          ["Later today", plan.today],
          ["Coming up", plan.later],
        ] as const
      ).map(([name, rows]) => (
        <RoutineList key={name} name={name} dot="bg-foreground/70" rows={rows}>
          {planRow}
        </RoutineList>
      ))}
      <RoutineList name="Paused" dot="bg-muted-foreground/50" rows={plan.paused}>
        {pausedRow}
      </RoutineList>
      {automations.host && automations.list && (
        <AutomationsSection
          host={automations.host}
          list={automations.list}
          onOpen={options.onOpenAutomation}
        />
      )}
      {noPlugin && routines && routines.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Update {updateTarget(info)} on {bot.host} to see each routine’s runs.
        </p>
      )}
    </div>
  )

  const page = current && (
    <div className={cn(phone ? "-mx-4" : "mx-auto w-full max-w-[1120px]")}>
      {(() => {
        const r = current
        const done = finished(r)
        const last = done.at(-1)
        const good = lastGood(r)
        const st = standing(r)
        const lastAt = last?.at ?? r.lastRunAt
        const lastOk = last ? last.status === "ok" : r.lastRunAt ? r.lastStatus === "ok" : null
        const goodWords = good?.session ? saidOf[good.session] : undefined
        const body: ReactNode =
          lastAt === undefined ? (
            r.nextRunAt ? (
              `Its first run is ${dayLow(r.nextRunAt, now)} at ${clockOf(r.nextRunAt)}. What it says will show here.`
            ) : (
              "What it says will show here."
            )
          ) : lastOk ? (
            goodWords ? (
              <p className="line-clamp-6 whitespace-pre-wrap">{plainOf(goodWords)}</p>
            ) : good?.session && goodWords === undefined ? (
              <span className="text-muted-foreground">Reading what it said…</span>
            ) : (
              "Couldn’t read what it said."
            )
          ) : (
            <p className="line-clamp-6 whitespace-pre-wrap">
              {last?.delivery
                ? "This run finished, but its answer couldn’t be delivered."
                : `This run stopped with an error before ${bot.name} could finish.`}
              {goodWords ? ` The last good run said: “${plainOf(goodWords)}”` : ""}
            </p>
          )
        return (
          <RoutinePage
            name={r.name}
            backLabel={backTo}
            sub={words(r)}
            face={<HeadCoin bot={bot} size={phone ? 32 : 36} onProfile={onProfile} />}
            bot={bot.name}
            standing={st}
            why={failWords(streakOf(r, runsOf(r)), r.lastStatus === "delivery_failed")}
            error={r.lastError}
            last={{
              line:
                lastAt === undefined
                  ? "It hasn’t run yet"
                  : `Last time · ${dayOf(lastAt, now)} at ${clockOf(lastAt)} · ${lastOk ? "Succeeded" : "Failed"}`,
              ok: lastAt === undefined ? null : Boolean(lastOk),
              body,
              onOpen: last?.session
                ? () => {
                    onOpenRun(last.id)
                  }
                : undefined,
            }}
            runs={done.map((run) => ({
              day: dayOf(run.at, now),
              clock: clockOf(run.at),
              ok: run.status === "ok",
              dur: durOf(run.dur),
            }))}
            next={
              r.nextRunAt !== undefined && st !== "paused"
                ? {
                    clock: clockOf(r.nextRunAt),
                    day: dayOf(r.nextRunAt, now),
                    soon: inWords(r.nextRunAt, now),
                  }
                : undefined
            }
            prompt={r.prompt}
            when={words(r)}
            landing={landingOf(r)}
            skills={r.skills}
            onBack={() => onOpen(undefined)}
            onRunNow={() => runNow(r)}
            onMenu={(button) => {
              menuFrom.current = button
              setSheet((s) => (s === "menu" ? "" : "menu"))
            }}
            onEdit={has(F.edit) ? () => setSheet("edit") : undefined}
            onOpenRun={(i) => {
              const run = pickRun(done, i)
              if (run) onOpenRun(run.id)
            }}
            onAskFix={() => askFix(r)}
            onResume={() => void resume(r)}
          />
        )
      })()}
    </div>
  )

  const runOwner = openRun
    ? (() => {
        for (const routine of routines ?? []) {
          const hit = (runs[routine.id] ?? []).find(
            (run) => run.id === openRun || run.session === openRun,
          )
          if (hit) return { routine, run: hit }
        }
        return undefined
      })()
    : undefined
  const runFor = runOwner?.run
  const runRoutine = runOwner?.routine
  const runTranscript = useRunTranscript(connection, runFor?.session)
  const runSnap = useMemo(
    () => (runTranscript.rows ? readOnlySnapshot(runTranscript.rows) : undefined),
    [runTranscript.rows],
  )
  const runLoading = Boolean(
    runFor?.session && !runTranscript.failed && runTranscript.rows === undefined,
  )
  const answer = useAnswer(profile, onScreen ? openRun : undefined, onThread)
  const answered = answer.item && !answer.showsRun ? answer.item : undefined
  const runHead = answered ? (
      <ThreadBar
        bot={bot}
        phone={phone}
        title={answered.name}
        line={routineWhen(answered.at, now)}
        backTo={backTo ?? "Routines"}
        onBack={onBack}
        onProfile={onProfile}
      />
    ) : runFor && runRoutine ? (
      <ThreadBar
        bot={bot}
        phone={phone}
        title={runRoutine.name}
        line={`${dayOf(runFor.at, now)} at ${clockOf(runFor.at)} · ${
          runFor.status === "ok" ? "Succeeded" : "Failed"
        }`}
        backTo={backTo ?? runRoutine.name}
        onBack={() => onOpen(undefined)}
        onProfile={onProfile}
      />
    ) : undefined

  const runPage = answered ? (
      <AnswerBody
        key={answered.id}
        bot={bot}
        name={answered.name}
        jobId={answered.jobId}
        text={answered.text}
        at={answered.at}
        host={host}
        sending={answer.sending}
        onShowRun={answer.showRun}
      />
    ) : openRun && answer.item === undefined ? null : runFor && runRoutine ? (
      <RunThreadBody
        key={runFor.id}
        bot={bot}
        snap={runSnap}
        host={host}
        prompt={runRoutine.prompt}
        loading={runLoading}
        reading={
          runFor.session && runTranscript.failed
            ? `Couldn’t read this run from ${bot.host}`
            : undefined
        }
        failed={runFor.status === "failed"}
        error={runFor.error}
        onOpenActivity={(work) => openRun && setActivity({ run: openRun, work })}
      />
    ) : openRun && routines ? (
      <div className={cn(phone ? "-mx-4 p-4" : "mx-auto w-full max-w-[1120px] px-7 py-5")}>
        <p className="text-sm text-muted-foreground">This run is no longer on {bot.host}.</p>
      </div>
    ) : undefined

  const runActivity = openRun && activity?.run === openRun ? activity.work : undefined
  const runAside =
    runActivity && !phone ? (
      <ActivityRail work={runActivity} onClose={() => setActivity(undefined)} inline />
    ) : undefined

  const body =
    runPage ??
    (openRun ? null : current ? page : open && !routines ? null : (
      <SelectionScope value={own}>{home}</SelectionScope>
    ))

  const closeSheet = () => setSheet("")
  const over = (
    <>
      <Presence>
      {(sheetFor === "new" || (sheetFor === "edit" && current)) && (
        <FormSheet
          key={sheetFor}
          editing={sheetFor === "edit"}
          bot={bot.name}
          made={lineup && sheetFor === "new" ? bot.name : undefined}
          initial={sheetFor === "edit" && current ? formOf(current) : newForm()}
          skills={skills}
          keepName={current && landingOf(current).to === "other" ? targetName(current.deliver) : undefined}
          field={PRESET_FIELD}
          start={PRESET_DEFAULT}
          words={(f: FormValues) => formWords(f)}
          saving={busy}
          onClose={closeSheet}
          onSave={(f: FormValues) => {
            if (!host) return
            const editing = sheetFor === "edit" && current
            if (formProblem(f, !editing)) return
            if (editing) {
              const patch = patchOf(current, f)
              if (!Object.keys(patch).length) return closeSheet()
              void write(() => updateRoutine(host, current.id, patch)).then(
                (ok) => ok !== undefined && closeSheet(),
              )
            } else
              void write(() => createRoutine(host, bodyOf(f))).then(
                (made) => {
                  if (made === undefined) return
                  setChip("all")
                  closeSheet()
                },
              )
          }}
        />
      )}
      </Presence>
      <Presence>
      {current && sheetFor === "delete" && (
        <PageSheet key="delete" title={`Delete “${current.name}”?`} onClose={closeSheet}>
          <p className="text-muted-foreground">
            It stops running, and its run history goes with it.
          </p>
          <div className="flex gap-2">
            <PillButton
              size={44}
              danger
              className="flex-1"
              disabled={busy}
              onClick={() =>
                host &&
                void write(() => deleteRoutine(host, current.id)).then(
                  (ok) => {
                    if (ok === undefined) return
                    closeSheet()
                    onOpen(undefined)
                  },
                )
              }
            >
              Delete
            </PillButton>
            <PillButton size={44} className="flex-1" onClick={closeSheet}>
              Keep it
            </PillButton>
          </div>
        </PageSheet>
      )}
      </Presence>
      <Presence>
      {current && sheetFor === "menu" && (
        <OptionsMenu
          key="menu"
          label="Routine options"
          title={current.name}
          anchor={menuFrom}
          onClose={closeSheet}
        >
          {has(F.edit) && (
            <SheetRow icon={PencilIcon} title="Edit" onClick={() => setSheet("edit")} />
          )}
          {standing(current) === "paused" ? (
            <SheetRow icon={PlayIcon} title="Resume" onClick={() => void resume(current)} />
          ) : (
            <SheetRow icon={PauseIcon} title="Pause" onClick={() => pause(current)} />
          )}
          <SheetRow icon={Trash2Icon} title="Delete" danger onClick={() => setSheet("delete")} />
        </OptionsMenu>
      )}
      </Presence>
      <Presence>
        {runActivity && phone && (
          <ActivityRail work={runActivity} onClose={() => setActivity(undefined)} />
        )}
      </Presence>
    </>
  )

  const startPage = useLiveStart(options)
  const writer = usePlaceWriter({ enabled: Boolean(onScreen && !current && !openRun && host && !lineup), scope: bot.id, title: "Routines", bot, route: placeRoute(options) })
  const dock = picking.bar ? (
    picking.bar
  ) : answer.item && answer.chat ? (
      <AnswerThreadLink onOpen={() => onThread(answer.chat!)} />
    ) : answer.item ? (
      <AskBox
        className={phone ? "px-4 pt-0 pb-0" : "p-0"}
        label={`Reply to ${bot.name}`}
        value={answer.text}
        onChange={answer.setText}
        onSend={() => void answer.start()}
      />
    ) : openRun && answer.item === null && runFor && runRoutine ? (
      <RunReadOnlyNote botName={bot.name} />
    ) : !current && !openRun && host ? (
      <AskBox
        className={phone ? "px-4 pt-0 pb-0" : "p-0"}
        label={phone ? "What, and when?" : "Every weekday at 8, sum up my unread mail"}
        launcher={writer.launcher}
        value={text}
        onChange={setText}
        after={
          <PillButton size={38} onClick={() => setSheet("new")}>
            {phone ? "Form" : "Set it up yourself"}
          </PillButton>
        }
        onSend={() => {
          const words = text.trim()
          if (!words) return
          setText("")
          // Asked from its own page, the routine is set up on the list, where its row shows.
          void ask(words).then((sent) => {
            if (sent && startPage.current.starting) startPage.current.onStarted?.()
          })
        }}
      />
    ) : undefined

  const board = (): RoutinesBoard => {
    const part = (r: HostRoutine, at: number, node: ReactNode): Part => ({ key: r.id, at, node })
    const planned = (one: Planned) =>
      part(one.routine, one.next ?? Number.MAX_SAFE_INTEGER, planRow(one))
    return {
      able: Boolean(host),
      settled: Boolean(routines) || read.failed,
      count: routines?.length ?? 0,
      fails: plan.fails.map((r) => part(r, r.lastRunAt ?? 0, failCard(r))),
      hero: plan.hero && {
        at: plan.hero.next ?? Number.MAX_SAFE_INTEGER,
        name: plan.hero.routine.name,
        big: heroCard(plan.hero),
        row: planned(plan.hero),
      },
      asking: asking.map((a) => ({ key: a.id, at: Number(a.id), node: askingRow(a) })),
      running: plan.running.map((r) => part(r, r.lastRunAt ?? 0, runningRow(r))),
      today: plan.today.map(planned),
      later: plan.later.map(planned),
      paused: plan.paused.map((r) => part(r, 0, pausedRow(r))),
      over,
      automations,
      batch,
      ask: (words, failed) => void ask(words, failed),
      form: () => setSheet("new"),
    }
  }

  const presented = writer.present(dock, <>{over}{picking.over}</>, body)
  return {
    board,
    head: runHead,
    ...presented,
    aside: runAside,
    wide: "scroll" as const,
  }
}

/**
 * The answer behind the run on screen, where the inbox holds one: read by opening it, and the box
 * under it, whose first message starts a thread that already holds the answer.
 */
function useAnswer(
  profile: Profile | undefined,
  run: string | undefined,
  onThread: (chatId: string, replace?: boolean) => void,
) {
  const item = useInboxItem(profile, run)
  const [held, setHeld] = useState({ run, text: "", sending: "", showsRun: false })
  const mine = held.run === run ? held : { run, text: "", sending: "", showsRun: false }
  const set = (more: Partial<typeof held>) => setHeld({ ...mine, ...more })
  // A thread started from it and deleted since leaves the box to start another.
  const chat = useLiveQuery(
    async () => (item?.chatId ? (await db.conversations.get(item.chatId))?.id : undefined),
    [item?.chatId],
  )
  const unread = item && item.readAt === undefined ? item.id : undefined
  const read = useEffectEvent((id: string) => profile && void readInbox(profile, [id]))
  useEffect(() => {
    if (unread) read(unread)
  }, [unread])
  // The run on screen now, so a thread made for an answer the reader left opens over nothing.
  const here = useRef(run)
  useEffect(() => {
    here.current = run
    return () => {
      here.current = undefined
    }
  }, [run])

  const start = async () => {
    const words = mine.text.trim()
    if (!profile || !item || !words || mine.sending) return
    setHeld({ run, text: "", sending: words, showsRun: false })
    const made = await startFromInbox(profile, item, words)
    if (here.current !== run) return
    if (made) return onThread(made, true)
    setHeld({ run, text: words, sending: "", showsRun: false })
    tell(`Couldn’t reach ${profile.name}. Try again.`, "failure")
  }
  return {
    item,
    chat,
    text: mine.text,
    setText: (text: string) => set({ text }),
    sending: mine.sending || undefined,
    showsRun: mine.showsRun,
    showRun: () => set({ showsRun: true }),
    start,
  }
}

/** A target the form can't name, as the reader knows it: a chat's id says nothing to them. */
const targetName = (deliver: string) =>
  /^gots:[^,]+$/.test(deliver) ? "One of its chats" : deliver

/** A run picked from the list or the strip: the list counts the finished runs, oldest first. */
function pickRun(done: HostRun[], i: number) {
  return done[Math.max(0, Math.min(i, done.length - 1))]
}

/** Words written in markdown, as plain text for a line or two. */
function plainOf(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/[*_`~]+/g, "")
    .trim()
}

const hasStarted = (started: Record<string, number>, now: number) =>
  Object.values(started).some((at) => now - at < STARTED_MS)

/**
 * The bot's routines and their runs, read while Routines shows: on cron and runs frames while the
 * host stream is open and otherwise every minute, and every few seconds while one runs or is being
 * set up. The last answer stands while the host is away.
 */
function useRoutines(
  host: HostConnection | undefined,
  profile: Profile | undefined,
  owner: string,
  onScreen: boolean,
  withRuns: boolean,
  hurried: boolean,
) {
  const key = host ? `${host.baseUrl}\n${host.apiKey}` : ""
  const [held, setHeld] = useState<{
    key: string
    routines?: HostRoutine[]
    runs: Record<string, HostRun[]>
    failed?: boolean
  }>()
  const [round, setRound] = useState(0)
  const streaming = useHostChanges(
    onScreen && profile ? [profile] : NO_PROFILES,
    ROUTINE_KINDS,
    () => setRound((n) => n + 1),
  )
  const mine = held?.key === key ? held : undefined
  const running = (mine?.routines ?? []).some((r) => r.state === "running")
  const fast = hurried || running
  // A device with no network polls nothing: the read it makes as it opens is answered from the copy,
  // and the next one is worth making only when the network is back.
  const online = useOnline()
  const [back, setBack] = useState(0)
  useEffect(() => onReconnect(() => setBack((n) => n + 1)), [])
  useEffect(() => {
    if (!host || !onScreen) return
    let gone = false
    let timer: number | undefined
    const read = async () => {
      if (document.visibilityState === "visible") {
        const signal = AbortSignal.timeout(READ_TIMEOUT_MS)
        const [jobs, runs] = await Promise.allSettled([
          readJobs(host, signal),
          withRuns ? readRuns(host, signal) : Promise.resolve({}),
        ])
        if (gone) return
        // Threads and the profile read the same jobs: they take this answer instead of asking.
        if (jobs.status === "fulfilled") shareJobs(owner, jobs.value)
        const routines =
          jobs.status === "fulfilled"
            ? { status: "fulfilled" as const, value: routinesOf({ jobs: jobs.value }) }
            : jobs
        setHeld((was) => {
          const kept = was?.key === key ? was : undefined
          return {
            key,
            routines: routines.status === "fulfilled" ? routines.value : kept?.routines,
            runs: runs.status === "fulfilled" ? runs.value : (kept?.runs ?? {}),
            failed: routines.status === "rejected",
          }
        })
      }
      if (!gone && online)
        timer = window.setTimeout(
          () => void read(),
          streaming ? SAFETY_MS : fast ? BUSY_MS : ROUTINES_MS,
        )
    }
    void read()
    return () => {
      gone = true
      window.clearTimeout(timer)
    }
  }, [host, key, owner, onScreen, withRuns, fast, round, online, back, streaming])
  return {
    routines: mine?.routines,
    runs: mine?.runs ?? NO_RUNS,
    failed: Boolean(mine?.failed),
    reread: () => setRound((n) => n + 1),
  }
}

const NO_RUNS: Record<string, HostRun[]> = {}

/** What each run's session said last, read once a session. */
function useSaid(connection: Connection | undefined, sessions: (string | undefined)[]) {
  const [said, setSaid] = useState<Record<string, string>>({})
  const asked = useRef(new Set<string>())
  const wanted = sessions.filter((s): s is string => Boolean(s)).join("\n")
  useEffect(() => {
    if (!connection) return
    for (const session of wanted.split("\n")) {
      if (!session || asked.current.has(session)) continue
      asked.current.add(session)
      readLastSaid(connection, session, AbortSignal.timeout(READ_TIMEOUT_MS)).then(
        (words) => setSaid((all) => ({ ...all, [session]: words })),
        () => setSaid((all) => ({ ...all, [session]: "" })),
      )
    }
  }, [connection, wanted])
  return said
}

/** One run's transcript rows, read while its page is open. */
function useRunTranscript(connection: Connection | undefined, session: string | undefined) {
  const [held, setHeld] = useState<{ session: string; rows?: Row[]; failed?: boolean }>()
  useEffect(() => {
    if (!connection || !session) return
    const controller = new AbortController()
    readRunTranscript(
      connection,
      session,
      AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS * 2)]),
    ).then(
      (rows) => !controller.signal.aborted && setHeld({ session, rows }),
      () => !controller.signal.aborted && setHeld({ session, failed: true }),
    )
    return () => controller.abort()
  }, [connection, session])
  const mine = held?.session === session ? held : undefined
  return { rows: mine?.rows, failed: Boolean(mine?.failed) }
}

/** The bot's skills, for the form, read when it opens. */
function useSkills(connection: Connection | undefined, wanted: boolean) {
  const [skills, setSkills] = useState<string[]>([])
  useEffect(() => {
    if (!connection || !wanted) return
    const controller = new AbortController()
    readSkills(connection, controller.signal).then(
      (list) => !controller.signal.aborted && setSkills(list.map((s) => s.name).sort()),
      () => undefined,
    )
    return () => controller.abort()
  }, [connection, wanted])
  return skills
}

/** Whether each ask's chat is still working: `done` once its turn has ended. */
function useAskings(asking: Asking[]): Record<string, "working" | "done"> {
  const subscribe = useMemo(
    () => (listener: () => void) => {
      const offs = asking.map((a) => a.driver.subscribe(listener))
      return () => offs.forEach((off) => off())
    },
    [asking],
  )
  const snapshot = useMemo(() => {
    let last = ""
    let value: Record<string, "working" | "done"> = {}
    return () => {
      const next = asking
        .map((a) => `${a.id}:${a.driver.get().busy || !a.driver.chat_ ? "working" : "done"}`)
        .join(",")
      if (next !== last) {
        last = next
        value = Object.fromEntries(next ? next.split(",").map((p) => p.split(":")) : [])
      }
      return value
    }
  }, [asking])
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

// oxlint-disable-next-line react/only-export-components
export function RoutineList<T>({
  name,
  dot,
  tone,
  rows,
  children,
}: {
  name: string
  dot: string
  tone?: Tone
  rows: readonly T[]
  children: (row: T) => ReactNode
}) {
  if (!rows.length) return null
  return (
    <section aria-label={name} className="flex flex-col gap-1">
      <SectionHead name={name} dot={dot} tone={tone} count={rows.length} />
      <div className="flex flex-col divide-y divide-border">{rows.map(children)}</div>
    </section>
  )
}
