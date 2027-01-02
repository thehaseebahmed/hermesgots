import {
  placeRoute,
  useLiveStart,
  usePlaceWriter,
  type PlaceStartOptions,
} from "@/components/place-writer"
/**
 * Meetings, with a real bot: its host's meetings (`plugin/meetings.py`). The home opens on the
 * Record card, then what is still being written up (an unfinished recording on this device among
 * them), then every open to-do from every meeting, then the meetings by week, each card with its
 * topic strip and tally. A meeting's page leads with its summary and how it went, with each
 * decision, to-do and open question pinned where it was said, and asks about it from the foot.
 *
 * What the host can't do stays hidden: Ask needs `meetings_ask`, ticking a to-do off
 * `meeting_todo_done`, playing the recording back `meeting_audio`. Naming who spoke needs plugin
 * work, so the transcript never guesses. The shapes are `lib/meeting-plan.ts`'s, the routes
 * `lib/meetings-host.ts`'s, the recorder `lib/meeting-recorder.ts`'s.
 */
import { useLiveQuery } from "dexie-react-hooks"
import {
  AudioLinesIcon,
  CalendarDaysIcon,
  CopyIcon,
  DiamondIcon,
  FileTextIcon,
  FlagIcon,
  FolderIcon,
  MailIcon,
  MessageCircleIcon,
  MicIcon,
  PauseIcon,
  PlayIcon,
  SquareIcon,
  SquareTerminalIcon,
  Trash2Icon,
  UploadIcon,
  type LucideIcon,
} from "lucide-react"
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react"

import type { Bot } from "@/components/bots"
import { drawn, type Part } from "@/components/lineup-gather"
import {
  HowItWent,
  MeetingCard,
  MomentSection,
  NotesSkeleton,
  Tally,
  TodoRow,
  WorkCard,
  type Step,
} from "@/components/meeting-parts"
import {
  Answer,
  AskChip,
  Asked,
  ChoiceRow,
  PageHead,
  PickList,
  Thinking,
  TopicBody,
  TranscriptBody,
  WorkPage,
} from "@/components/meeting-pages"
import { KIND_ORDER, lenWords, stamp, topicTint } from "@/components/meetings-data"
import {
  AskBox,
  PageSheet,
  PageTitle,
  PageTopBar,
  PillButton,
  SectionHead,
  SendButton,
} from "@/components/page-frame"
import { Presence } from "@/components/presence"
import { useDevice } from "@/components/responsive"
import { OptionsMenu } from "@/components/options-menu"
import {
  SelectionScope,
  useDeleteBar,
  useListed,
  useSelection,
  useSelectionScope,
  type Remover,
} from "@/components/selection"
import { AskOnce, SheetRow } from "@/components/sheets"
import { COMPOSER_SINGLE_ROW } from "@/components/composer"
import { StartBox, StartButton, useStartChoice } from "@/components/start-box"
import { EmptyState, FilterChips, LeadParts, type Tone } from "@/components/work-marks"
import { Skeleton } from "@/components/skeleton"
import { db, type MeetingRecording, type Profile } from "@/lib/db"
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import {
  dayWords,
  groupOf,
  isAsking,
  isReady,
  momentsOf,
  notesMarkdown,
  stepAt,
  stepNames,
  stepFill,
  topicsOf,
  workLine,
  workOf,
  type HostMeeting,
  type PlanMoment,
  type PlanTopic,
} from "@/lib/meeting-plan"
import {
  forgetRecording,
  isRecording,
  savedRecordingFile,
  useMeetingRecorder,
} from "@/lib/meeting-recorder"
import { parseTranscript } from "@/lib/meeting-text"
import {
  MEETING_FEATURES as F,
  addTranscript,
  askMeeting,
  listMeetings,
  markDone,
  readAudio,
  readMeeting,
  removeMeeting,
  retryMeeting,
  sendRecording,
} from "@/lib/meetings-host"
import { usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { words as said } from "@/lib/profile-words"
import { readEach, useHostList, type ListCache } from "@/screens/host-list"
import { useProjectList } from "@/screens/host-reads"
import { eachSideBySide, pickKey } from "@/lib/selection"
import { tell } from "@/lib/tell"
import { useMinute } from "@/lib/use-minute"
import { cn } from "@/lib/utils"
import { useProfile } from "@/lib/shared-records"
import { play } from "@/lib/sounds"

export interface MeetingsPlaceOptions extends PlaceStartOptions {
  onScreen: boolean
  /** The meeting whose page is open, by its id. */
  open?: string
  /** Opens a meeting's page, or the home with none. */
  onOpen: (id: string | undefined) => void
  /** The page a meeting's Back control names. */
  backTo?: string
  /** Opens a new chat in a project with its box filled in, for Start on a to-do. */
  onStart: (projectId: string, words: string) => void
  onBack: () => void
  onSearch: () => void
  /** Opens the bot's profile from a meeting page's coin. */
  onProfile?: () => void
  /** The home sits in the page row, under the hub's own header on a phone. */
  homeRow?: boolean
  /** Lineup shows this bot's meetings among every bot's, so each card names its bot. */
  lineup?: boolean
}

/** This bot's meetings for Lineup's page, which draws every bot's together. */
export interface MeetingsBoard {
  /** Why this bot can't write a meeting up; `audio` where only a recording is beyond it. */
  off?: string
  audioOff?: string
  settled: boolean
  /** The projects a meeting can be filed under here. */
  projects: { id: string; name: string }[]
  work: Part[]
  /** The recordings kept on this device that it is sending now. */
  sending: string[]
  todos: (Part & { project: string })[]
  cards: (Part & { project: string; group: string })[]
  failed: number
  /** Being sent or written up. */
  going: number
  /** The meetings that can be asked about, newest first. */
  asks: { id: string; title: string; at: number; busy: boolean }[]
  ask: (id: string, words: string, failed: () => void) => void
  /** Deletes meetings of this bot's, for Lineup's selection. */
  remove: Remover
  upload: (file: Blob, name: string, projectId: string, saved?: string) => void
  transcript: (file: File, projectId: string) => void
  over: ReactNode
}

type Sheet =
  | ""
  | "topic"
  | "ask"
  | "transcript"
  | "upload"
  | "project"
  | "meeting"
  | "menu"
  | "delete"
  | "end"
  | "discard"

const ASKS: { t: string; icon: LucideIcon }[] = [
  { t: "Write the follow-up", icon: MailIcon },
  { t: "What did we decide?", icon: DiamondIcon },
  { t: "What’s still open?", icon: FlagIcon },
]

// oxlint-disable-next-line react/only-export-components
export const MEETING_GROUPS: [ReturnType<typeof groupOf>, string][] = [
  ["week", "This week"],
  ["last", "Last week"],
  ["earlier", "Earlier"],
]

/** The profile of a recording made before anyone was picked to write it up. */
export const NO_BOT = ""

/** The host's limit on a transcript file. */
const TRANSCRIPT_BYTES = 2 * 1024 * 1024
// oxlint-disable-next-line react/only-export-components
export const RECORDING_TYPES = "audio/*,video/mp4,video/webm,.m4a,.mp3,.wav,.ogg,.opus,.webm,.aac"
// oxlint-disable-next-line react/only-export-components
export const TRANSCRIPT_TYPES = ".txt,.vtt,.srt,.md,text/plain,text/vtt"

/** A file's name without its extension, as a meeting's title. */
const titleOf = (name: string) => name.replace(/\.[^.]+$/, "").trim() || "Meeting"

/** A recording this page is sending: its card shows how much has gone. */
interface Sending {
  key: string
  title: string
  projectId: string
  share: number
  /** The meeting the host made for it, once it has. */
  id?: string
  /** The copy kept on this device, which goes once the host has the file. */
  saved?: string
}

// oxlint-disable-next-line react/only-export-components
export function useMeetingsPlace(bot: Bot, options: MeetingsPlaceOptions) {
  const { onScreen, open, onOpen, onStart, backTo, onBack, onSearch, onProfile, homeRow, lineup } = options
  // A meeting recorded on the start page records in its full box; once it, or an upload, is being
  // sent it shows on the list, and a transcript or a question opens its meeting, the coin flying
  // into its header.
  const startPage = useLiveStart(options)
  const leaveStart = () => {
    if (startPage.current.starting) startPage.current.onStarted?.()
  }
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
  const offered = has(F.meetings)
  const now = useMinute()

  const [sending, setSending] = useState<Sending[]>([])
  const read = useMeetings(profile, host, onScreen && offered, open, sending.length > 0)
  const listed = read.meetings
  const projectList = useProjectList(
    host,
    onScreen && has("projects"),
    `meetings:${bot.id}`,
    profile,
  )
  const projects = useMemo(
    () => Object.fromEntries((projectList.projects ?? []).map((p) => [p.id, p.name])),
    [projectList.projects],
  )
  const projectName = (id: string) => (id ? (projects[id] ?? "A project") : "No project")

  const [sheet, setSheet] = useState<Sheet>("")
  const menuFrom = useRef<HTMLElement | null>(null)
  const openMenu = (button: HTMLElement) => {
    menuFrom.current = button
    setSheet((s) => (s === "menu" ? "" : "menu"))
  }
  const [topic, setTopic] = useState(0)
  const [focus, setFocus] = useState(0)
  const [askText, setAskText] = useState("")
  const [startText, setStartText] = useState("")
  const [askMeet, setAskMeet] = useState("")
  const [recProj, setRecProj] = useState("")
  const startChoices = [
    { id: "record", label: "Record", icon: MicIcon, tone: "red" as const, target: true },
    { id: "upload", label: "Upload", icon: UploadIcon, target: true },
    { id: "ask", label: "Ask", icon: MessageCircleIcon, target: true },
  ]
  const [startChoice, setStartChoice] = useStartChoice(bot.id, "meetings", startChoices)
  const [chip, setChip] = useState("all")
  const [discard, setDiscard] = useState<string>()
  // To-dos ticked here that the host hasn't confirmed yet, as `meeting:item`.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const isDone = (m: HostMeeting, item = -1) =>
    m.doneItems.includes(item) || ticked.has(`${m.id}:${item}`)

  // --- what the host has --------------------------------------------------------------------
  const mine = new Set(sending.map((s) => s.id).filter(Boolean))
  const shown = (listed ?? []).filter((m) => !mine.has(m.id))
  const full = (m: HostMeeting) => read.details[m.id] ?? m
  // Lineup's selection is its page's, over every bot's meetings; one bot's Meetings holds its own.
  const outer = useSelectionScope()
  const own = useSelection(undefined, onScreen && !open && !lineup)
  const sel = outer ?? own
  const keyOf = (m: HostMeeting) => pickKey(bot.id, m.id)
  useListed(sel, bot.id, listed?.map(keyOf))
  const done = shown
    .filter(isReady)
    .filter((m) => !sel.gone.has(keyOf(m)))
    .map(full)
  const askTarget = done.find((m) => m.id === askMeet) ?? done[0]
  const going = shown.filter((m) => !isReady(m))
  const current = open ? (listed ?? []).map(full).find((m) => m.id === open) : undefined
  // A page whose meeting is gone, deleted here or elsewhere, goes back to the home.
  const gone = Boolean(open && listed && !current && !mine.has(open))
  const leave = useEffectEvent(() => onOpen(undefined))
  useEffect(() => {
    if (gone && onScreen) leave()
  }, [gone, onScreen])

  // --- recording ----------------------------------------------------------------------------
  // Only the recordings' rows, not their sound, and only while Meetings shows.
  const kept = useLiveQuery(
    () =>
      onScreen
        ? db.meetingRecordings
            .where("profileId")
            // One recorded in Lineup has no bot yet. Lineup's page offers it itself; here this bot may.
            .anyOf(lineup ? [bot.id] : [bot.id, NO_BOT])
            .toArray()
        : [],
    [bot.id, onScreen, lineup],
  )
  const savedSending = new Set(sending.map((s) => s.saved).filter(Boolean))
  const unfinished = (kept ?? []).filter((r) => !isRecording(r.id) && !savedSending.has(r.id))

  const upload = async (
    file: Blob,
    name: string,
    projectId: string,
    saved?: MeetingRecording["id"],
  ) => {
    if (!host) return
    leaveStart()
    const key = saved ?? `${Date.now()}`
    const title = titleOf(name)
    setSending((all) => [...all, { key, title, projectId, share: 0, saved }])
    const patch = (change: Partial<Sending>) =>
      setSending((all) => all.map((s) => (s.key === key ? { ...s, ...change } : s)))
    try {
      const made = await sendRecording(
        host,
        { title, projectId, file, name },
        { made: (m) => patch({ id: m.id }), sent: (share) => patch({ share }) },
      )
      if (saved) void forgetRecording(saved)
      read.put(made)
      tell(`Sent to ${bot.name}. You’ll get a push when the notes are ready.`, "complete")
    } catch (error) {
      tell.error(
        `Couldn’t send “${title}”: ${said(error, `couldn’t reach ${bot.host}`)}${
          saved ? ". It’s kept on this device." : ""
        }`,
      )
    } finally {
      setSending((all) => all.filter((s) => s.key !== key))
      read.reread()
    }
  }

  const recorder = useMeetingRecorder(onScreen, (recorded) => {
    const projectId = recProj
    void upload(recorded.file, recorded.file.name, projectId, recorded.id)
  })
  const recError = recorder.error
  useEffect(() => {
    if (recError) tell.error(recError)
  }, [recError])
  const canHear = !read.unavailable
  const startRec = () => {
    if (!canHear)
      return tell(`${bot.name} can’t transcribe audio. Upload a transcript instead.`, "warning")
    void recorder.start({ profileId: bot.id, projectId: recProj || undefined })
  }

  const recordInput = useRef<HTMLInputElement>(null)
  const transcriptInput = useRef<HTMLInputElement>(null)
  const pickRecording = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (file) void upload(file, file.name, recProj)
  }
  const pickTranscript = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (file) await sendTranscript(file, recProj)
  }
  const sendTranscript = async (file: File, projectId: string) => {
    if (!host) return
    if (file.size > TRANSCRIPT_BYTES) return tell.error("A transcript can be up to 2 MB", "warning")
    const { lines } = parseTranscript(await file.text())
    if (!lines.length) return tell.error(`“${file.name}” has no lines to write up`, "warning")
    try {
      const made = await addTranscript(host, {
        title: titleOf(file.name),
        projectId: projectId || undefined,
        lines,
      })
      read.put(made)
      if (startPage.current.starting) startPage.current.onMade?.(made.id)
    } catch (error) {
      tell.error(said(error, `Couldn’t reach ${bot.host}`))
    }
  }

  // --- acting on a meeting ------------------------------------------------------------------
  // Writes go to the host one after another, so one pressed while another is on its way still goes.
  // Each says whether the host took it.
  const writes = useRef<Promise<unknown>>(Promise.resolve())
  const write = (go: () => Promise<HostMeeting | undefined | void>, done?: string) => {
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
      }
    })
    writes.current = run
    return run
  }
  const tryAgain = (m: HostMeeting) =>
    host &&
    void write(() => retryMeeting(host, m.id))
  // The page stays until the host has deleted it; dropping it then takes the page home.
  const deleteIt = (m: HostMeeting) => {
    if (!host) return
    setSheet("")
    void write(async () => {
      await removeMeeting(host, m.id)
      read.drop(m.id)
    })
  }
  // A ticked to-do shows done at once and comes back if the host doesn't take the mark.
  const tick = (m: HostMeeting, item: number) => {
    if (!host) return
    const key = `${m.id}:${item}`
    setTicked((all) => new Set(all).add(key))
    void write(() => markDone(host, m.id, item, true)).then(() =>
      setTicked((all) => {
        const left = new Set(all)
        left.delete(key)
        return left
      }),
    )
  }
  const ask = (m: HostMeeting, text: string) => {
    const t = text.trim()
    if (!host) return
    if (!t || isAsking(m)) return
    setAskText("")
    setSheet("ask")
    void write(() => askMeeting(host, m.id, t)).then((ok) => {
      if (!ok) setAskText((now) => now || t)
    })
  }
  const startAsk = (
    m: HostMeeting | undefined,
    text: string,
    failed = () => setStartText((now) => now || text.trim()),
  ) => {
    const t = text.trim()
    if (!host || !t || !m || isAsking(m)) return
    setStartText("")
    if (startPage.current.starting && startPage.current.onMade) startPage.current.onMade(m.id)
    else if (open !== m.id) onOpen(m.id)
    setSheet("ask")
    void write(() => askMeeting(host, m.id, t)).then((ok) => {
      if (!ok) failed()
    })
  }
  const copy = (m: HostMeeting) =>
    void navigator.clipboard
      .writeText(notesMarkdown(m))
      .then(() => play("copy"))
      .catch(() => tell.error("Couldn’t copy the notes"))
  const startFrom = (m: HostMeeting, mo: PlanMoment) =>
    onStart(m.projectId, `${mo.t}\n\nFrom the meeting “${m.title}”.`)

  // --- playing it back ----------------------------------------------------------------------
  const audio = useMeetingAudio(host, current && has(F.audio) && current.audio ? current.id : "")
  // While it plays, the line in focus follows the recording.
  const focused = audio.playing ? audio.second : focus
  const stopAudio = audio.stop
  useEffect(() => {
    if (sheet !== "topic") stopAudio()
  }, [sheet, stopAudio])

  // --- the home -----------------------------------------------------------------------------
  const todosOf = (m: HostMeeting) =>
    momentsOf(m).filter((mo) => mo.k === "todo" && !isDone(m, mo.item))
  const projectIds = [...new Set(done.map((m) => m.projectId))]
  const chips = [
    { key: "all", name: "All" },
    ...projectIds.filter(Boolean).map((id) => ({ key: id, name: projectName(id) })),
    ...(projectIds.includes("") ? [{ key: "none", name: "No project" }] : []),
  ]
  // A project whose last meeting went is no longer a chip, so its filter goes back to All.
  const chipOn = chips.some((c) => c.key === chip) ? chip : "all"
  const inChip = (projectId: string) =>
    chipOn === "all" || chipOn === projectId || (chipOn === "none" && !projectId)
  const allTodos = done.flatMap((m) => todosOf(m).map((mo) => ({ m, mo })))
  const todos = allTodos.filter(({ m }) => inChip(m.projectId))
  const failed = going.filter((m) => m.error)
  const working = going.length - failed.length + sending.length
  const lead: { t: string; tone?: Tone }[] = []
  if (!done.length && !going.length && !sending.length && !unfinished.length)
    lead.push({ t: "Nothing recorded yet" })
  else {
    if (allTodos.length)
      lead.push(
        {
          t: `${allTodos.length} ${allTodos.length === 1 ? "to-do" : "to-dos"}`,
          tone: "info",
        },
        { t: " from your meetings. " },
      )
    if (failed.length)
      lead.push({ t: `${failed.length} stopped`, tone: "danger" }, { t: working ? ", " : ". " })
    if (working) lead.push({ t: `${working} being written up.`, tone: "green" })
    if (unfinished.length)
      lead.push({
        t: `${working ? " " : ""}${unfinished.length} ${unfinished.length === 1 ? "recording" : "recordings"} not sent.`,
      })
    if (!lead.length) lead.push({ t: "All written up", tone: "green" })
  }
  const visible = done.filter((m) => inChip(m.projectId))
  const groups = MEETING_GROUPS.map(([g, name]) => ({
    name,
    cards: visible.filter((m) => groupOf(m.createdAt, now) === g),
  })).filter((g) => g.cards.length)

  const metaOf = (m: HostMeeting) =>
    tag + [
      dayWords(m.createdAt, now),
      ...(m.duration ? [lenWords(m.duration)] : []),
      ...(m.projectId ? [projectName(m.projectId)] : []),
    ].join(" · ")

  const stepsOf = (m: HostMeeting, uploaded?: number): Step[] => {
    const w = workOf(m)
    const at = stepAt(w)
    return stepNames(w.audio).map((t, i) => ({
      t,
      now: i === at,
      done: i < at,
      fill: i < at ? 1 : i === at ? stepFill(w, uploaded) : 0,
    }))
  }

  const grid = cn("grid gap-3", device === "desktop" ? "grid-cols-2" : "grid-cols-1")
  const workParts: Part[] = [
    ...sending.map((s) => ({ key: `s${s.key}`, at: now, node: sendingCard(s) })),
    ...going.map((m) => ({ key: m.id, at: m.createdAt, node: goingCard(m) })),
    ...unfinished.map((r) => ({ key: `u${r.id}`, at: r.startedAt, node: unfinishedCard(r) })),
  ]
  function sendingCard(s: Sending) {
    return (
      <WorkCard
        key={`s${s.key}`}
        title={s.title}
        sub={`${tag}Just now${s.projectId ? ` · ${projectName(s.projectId)}` : ""}`}
        state={`Uploading · ${Math.round(s.share * 100)}%`}
        steps={stepNames(true).map((t, i) => ({ t, fill: i ? 0 : s.share, now: !i }))}
        spin
      />
    )
  }

  function goingCard(m: HostMeeting) {
      const w = workOf(m)
      // An upload nothing is finishing (the page that sent it closed mid-send) can only go.
      const stalled = m.stage === "uploading" && !m.error
      return (
        <WorkCard
          key={m.id}
          title={m.title}
          sub={metaOf(m)}
          state={stalled ? "The upload didn’t finish" : workLine(w, bot.name)}
          steps={stepsOf(m)}
          failed={w.failed || stalled}
          spin={!w.failed && !stalled}
          act={stalled ? "Delete" : w.failed ? "Try again" : undefined}
          onAct={() => {
            if (stalled) {
              setDiscard(m.id)
              setSheet("delete")
            } else tryAgain(m)
          }}
          onOpen={() => onOpen(m.id)}
        />
      )
  }

  function unfinishedCard(r: MeetingRecording) {
    return (
      <WorkCard
        key={`u${r.id}`}
        title="Unfinished recording"
        sub={tag + [
          dayWords(r.startedAt, now),
          lenWords(Math.max(60, r.ms / 1000)),
          ...(r.projectId ? [projectName(r.projectId)] : []),
        ].join(" · ")}
        state="On this device, not sent yet"
        steps={[]}
        local
        act="Send"
        onAct={() => {
          void savedRecordingFile(r).then(
            (file) => upload(file, file.name, r.projectId ?? "", r.id),
            (error) => tell.error(said(error, "Couldn’t read the recording")),
          )
        }}
        onOpen={() => {
          setDiscard(r.id)
          setSheet("discard")
        }}
      />
    )
  }

  const missing =
    info === null ? (
      <p className="text-[15px] text-muted-foreground">Couldn’t reach {bot.host}</p>
    ) : info && !offered ? (
      <EmptyState icon={<AudioLinesIcon aria-hidden className="size-8" />}>
        {bot.name}’s host doesn’t have Meetings yet. Update its Gots plugin to record meetings and
        get them written up.
      </EmptyState>
    ) : undefined

  const homeTitle = (
    <PageTitle
      title="Meetings"
      sub={
        offered && listed ? (
          <LeadParts parts={lead} />
        ) : offered && read.failed ? (
          `Couldn’t reach ${bot.host}`
        ) : undefined
      }
    />
  )
  const todoRow = ({ m, mo }: (typeof todos)[number]) => (
                  <TodoRow
                    key={`${m.id}:${mo.item}`}
                    todo={mo}
                    from={tag + m.title}
                    canStart={!!m.projectId}
                    onTick={has(F.done) ? () => tick(m, mo.item ?? 0) : undefined}
                    onOpen={() => goStamp(m, mo.at)}
                    onStart={() => startFrom(m, mo)}
                  />
  )
  const meetingCard = (m: HostMeeting) => (
                  <MeetingCard
                    key={m.id}
                    meta={metaOf(m)}
                    title={m.title}
                    summary={m.notes?.summary ?? ""}
                    topics={m.transcript ? topicsOf(m) : []}
                    moments={tallyOf(m)}
                    onOpen={() => onOpen(m.id)}
                    pickKey={keyOf(m)}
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
          {homeTitle}
        </PageTopBar>
      ) : (
        homeTitle
      )}
      {missing ?? (
        <>
          {!listed && !read.failed && !workParts.length && (
            <Skeleton label="Reading meetings…" />
          )}
          {workParts.length > 0 && (
            <section aria-label="In progress" className="flex flex-col gap-3">
              <SectionHead
                name="In progress"
                dot="bg-primary dark:bg-success"
                tone="green"
                count={workParts.length}
              />
              <div className={grid}>{workParts.map(drawn)}</div>
            </section>
          )}
          {todos.length > 0 && (
            <section aria-label="To do from your meetings" className="flex flex-col gap-1">
              <SectionHead
                name="To do from your meetings"
                dot="bg-info"
                tone="info"
                count={todos.length}
              />
              <div className="flex flex-col divide-y divide-border rounded-3xl bg-card px-2 ring-1 ring-border">
                {todos.map(todoRow)}
              </div>
            </section>
          )}
          {chips.length > 2 && (
            <FilterChips label="Project" items={chips} value={chipOn} onChange={setChip} />
          )}
          {groups.map((g) => (
            <section key={g.name} aria-label={g.name} className="flex flex-col gap-3">
              <SectionHead name={g.name} dot="bg-foreground/70" count={g.cards.length} />
              <div className={grid}>
                {g.cards.map(meetingCard)}
              </div>
            </section>
          ))}
          {listed && !done.length && !workParts.length && (
            <EmptyState icon={<AudioLinesIcon aria-hidden />}>
              Record or upload a meeting to get a summary, with each decision, to-do and open
              question at the time it was said
            </EmptyState>
          )}
        </>
      )}
    </div>
  )

  function tallyOf(m: HostMeeting) {
    return momentsOf(m).filter((mo) => !(mo.k === "todo" && isDone(m, mo.item)))
  }

  function goStamp(m: HostMeeting, at: number) {
    if (open !== m.id) onOpen(m.id)
    if (at < 0) return
    const topics = topicsOf(m)
    setTopic(
      Math.max(
        0,
        topics.findIndex((tp) => at >= tp.s && at < tp.e),
      ),
    )
    setFocus(at)
    setSheet("topic")
  }

  // --- one meeting --------------------------------------------------------------------------
  const x = current
  const detail = open ? read.details[open] : undefined
  const notes = x?.notes ?? null
  const detailPending = Boolean(x && isReady(x) && !detail && !read.unread.includes(x.id))
  const detailFailed = Boolean(x && isReady(x) && !detail && read.unread.includes(x.id))
  const topics: PlanTopic[] = x && x.transcript ? topicsOf(x) : []
  const moments = x ? momentsOf(x) : []
  const page =
    x && !isReady(x) ? (
      <WorkPage
        coin={bot}
        title={x.title}
        meta={metaOf(x)}
        work={workOf(x)}
        error={x.error}
        backLabel={backTo}
        onBack={() => onOpen(undefined)}
        onProfile={onProfile}
        onMenu={openMenu}
        onTryAgain={() => tryAgain(x)}
      />
    ) : x ? (
      <div className="flex flex-col">
        <PageHead
          coin={bot}
          title={x.title}
          meta={metaOf(x)}
          backLabel={backTo}
          onBack={() => {
            setSheet("")
            onOpen(undefined)
          }}
          onCopy={notes ? () => copy(x) : undefined}
          onProfile={onProfile}
          onMenu={openMenu}
        />
        {detailFailed ? (
          <EmptyState
            className="pt-12"
            icon={<FileTextIcon aria-hidden />}
            action={
              <div className="flex gap-2">
                <PillButton size={44} onClick={read.reread}>
                  Try again
                </PillButton>
                <PillButton size={44} onClick={() => onOpen(undefined)}>
                  Back to {backTo ?? "Meetings"}
                </PillButton>
              </div>
            }
          >
            {`Couldn’t read this meeting from ${bot.host}`}
          </EmptyState>
        ) : detailPending ? (
          <NotesSkeleton label="Reading the notes…" phone={phone} />
        ) : !notes ? (
          <EmptyState className="pt-12" icon={<FileTextIcon aria-hidden />}>
            <span className="block text-lg font-semibold text-foreground">No notes yet</span>
            No notes were written for this meeting.
          </EmptyState>
        ) : (
          <div
            className={cn(
              "m-loaded grid gap-5",
              phone ? "grid-cols-1 p-4" : "px-7 py-6",
              device === "tablet"
                ? "grid-cols-[1fr_300px]"
                : device === "desktop"
                  ? "grid-cols-[1fr_340px]"
                  : "",
            )}
          >
            <div className="flex min-w-0 flex-col gap-6">
              <section
                aria-label="Summary"
                className="flex flex-col gap-3 rounded-3xl bg-card p-5 ring-1 ring-border"
              >
                <span className="text-sm text-muted-foreground">
                  {bot.name} wrote this up · {x.kind === "transcript" ? "Transcript" : "Recording"}
                </span>
                <p className={cn("leading-relaxed", phone ? "text-lg" : "text-[21px]")}>
                  {notes.summary || "No summary was written."}
                </p>
                <Tally moments={tallyOf(x)} />
              </section>
              {topics.length > 0 && (
                <section aria-label="How it went" className="flex flex-col gap-3">
                  <span className="flex items-baseline gap-2">
                    <h2 className="font-semibold">How it went</h2>
                    <span className="text-[13px] text-muted-foreground">
                      {lenWords(Math.max(60, x.duration))}, {topics.length}{" "}
                      {topics.length === 1 ? "topic" : "topics"}
                    </span>
                  </span>
                  <HowItWent
                    len={topics.at(-1)?.e ?? x.duration}
                    topics={topics}
                    moments={moments}
                    wide={!phone}
                    onTopic={(i) => {
                      setTopic(i)
                      setFocus(topics[i].s)
                      setSheet("topic")
                    }}
                    onMoment={(mo) => goStamp(x, mo.at)}
                  />
                </section>
              )}
              {KIND_ORDER.map((k) => (
                <MomentSection
                  key={k}
                  kind={k}
                  items={moments
                    .filter((mo) => mo.k === k && !(k === "todo" && isDone(x, mo.item)))
                    .map((mo) => ({
                      m: mo,
                      onOpen: () => goStamp(x, mo.at),
                      extra:
                        k === "todo" ? (
                          <span className="flex shrink-0 gap-1.5">
                            {has(F.done) && (
                              <PillButton
                                label={`Mark done: ${mo.t}`}
                                onClick={() => tick(x, mo.item ?? 0)}
                              >
                                Done
                              </PillButton>
                            )}
                            {x.projectId && (
                              <PillButton
                                label={`Start a Code session: ${mo.t}`}
                                onClick={() => startFrom(x, mo)}
                              >
                                <SquareTerminalIcon aria-hidden className="size-4" />
                                Start
                              </PillButton>
                            )}
                          </span>
                        ) : undefined,
                    }))}
                />
              ))}
            </div>
            <div className="flex min-w-0 flex-col gap-5">
              {notes.topics.length > 0 && (
                <section aria-label="Topics" className="flex flex-col gap-1">
                  <h2 className="pb-1 font-semibold">Topics</h2>
                  {topics.map((tp, i) => (
                    <button
                      key={`${tp.t}${tp.s}`}
                      type="button"
                      onClick={() => {
                        setTopic(i)
                        setFocus(tp.s)
                        setSheet("topic")
                      }}
                      className="flex gap-3 rounded-2xl p-2 text-left hover:bg-accent"
                    >
                      <span
                        aria-hidden
                        className={cn("w-1.5 shrink-0 rounded-full", topicTint(i))}
                      />
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-mono text-xs text-muted-foreground">
                          {stamp(tp.s)} – {stamp(Math.max(tp.s, tp.e - 1))}
                        </span>
                        <span className="font-medium">{tp.t}</span>
                        {tp.summary && (
                          <span className="text-sm text-muted-foreground">{tp.summary}</span>
                        )}
                      </span>
                    </button>
                  ))}
                </section>
              )}
              <section
                aria-label="Transcript"
                className="flex flex-col gap-2 rounded-3xl bg-muted p-4"
              >
                <h2 className="font-semibold">Transcript</h2>
                <p className="text-sm text-foreground/70">
                  Every line with its time. It doesn’t say who spoke.
                </p>
                <PillButton
                  size={38}
                  className="self-start bg-background"
                  onClick={() => setSheet("transcript")}
                >
                  Read the transcript
                </PillButton>
              </section>
            </div>
          </div>
        )}
      </div>
    ) : null

  const chat = x?.chat ?? []
  const writer = usePlaceWriter({ enabled: Boolean(onScreen && !open && host && offered && !missing && !lineup && recorder.state === "idle"), scope: bot.id, title: "Meetings", bot, focus: startChoice === "ask", route: placeRoute(options) })
  const startBox =
    host && offered && !missing ? (
      <StartBox
        launcher={writer.launcher}
        choices={startChoices.map((c) => (c.id === "record" ? { ...c, off: !canHear } : c))}
        targetAlways
        value={startChoice}
        onChoice={(id) => {
          if (recorder.state !== "idle") return
          setStartChoice(id)
          if (id === "record" && !canHear)
            tell(`${bot.name} can’t transcribe audio. Upload a transcript instead.`, "warning")
        }}
        text={startText}
        onText={setStartText}
        onSend={startChoice === "ask" ? () => startAsk(askTarget, startText) : undefined}
        note={
          startChoice !== "ask"
            ? undefined
            : !askTarget
              ? "Choose a meeting to ask about"
              : isAsking(askTarget)
                ? `${bot.name} is still answering`
                : undefined
        }
        placeholder={
          startChoice === "record"
            ? `${bot.name} writes it up`
            : startChoice === "upload"
              ? "A recording or a transcript"
              : "Ask about this meeting"
        }
        label={
          startChoice === "record"
            ? "Record a meeting"
            : startChoice === "upload"
              ? "Upload a meeting"
              : "Ask about this meeting"
        }
        target={
          startChoice === "ask" ? (
            <StartBox.Target
              icon={CalendarDaysIcon}
              name={askTarget?.title ?? "No meeting"}
              label={`Meeting: ${askTarget?.title ?? "No meeting"}`}
              onClick={() => setSheet("meeting")}
            />
          ) : (
            <StartBox.Target
              icon={FolderIcon}
              name={projectName(recProj)}
              label={`Project: ${projectName(recProj)}`}
              onClick={() => setSheet("project")}
            />
          )
        }
        after={(typed) => {
          if (recorder.state !== "idle") return null
          if (startChoice === "record")
            return (
              <StartButton
                tone="destructive"
                round
                label="Start recording"
                off={!canHear}
                onClick={startRec}
              >
                <span aria-hidden className="size-2.5 rounded-full bg-background" />
              </StartButton>
            )
          if (startChoice === "upload")
            return (
              <StartButton tone="foreground" onClick={() => setSheet("upload")}>
                Choose
              </StartButton>
            )
          return (
            <StartButton
              type="submit"
              disabled={!typed || !askTarget || isAsking(askTarget)}
            >
              Ask
            </StartButton>
          )
        }}
      >
        {recorder.state !== "idle" ? (
          <RecordingRow
            paused={recorder.state === "paused"}
            elapsed={recorder.elapsed}
            onStop={() => setSheet("end")}
          />
        ) : startChoice === "record" && !canHear && !writer.launcher ? (
          <div className={COMPOSER_SINGLE_ROW}>
            <p role="alert" className="min-w-0 flex-1 text-sm leading-snug text-destructive-ink">
              {bot.name} can’t transcribe audio. Upload a transcript instead.
            </p>
            <StartButton tone="destructive" round label="Start recording" off onClick={startRec}>
              <span aria-hidden className="size-2.5 rounded-full bg-background" />
            </StartButton>
          </div>
        ) : undefined}
      </StartBox>
    ) : undefined

  const remove: Remover = async (ids) => {
    if (!host) return ids
    return eachSideBySide(ids, async (id) => {
      await removeMeeting(host, id)
      read.drop(id)
    })
  }
  const picking = useDeleteBar(own, new Map([[bot.id, remove]]), {
    one: "meeting",
    body: "Their transcripts and everything written from them go too.",
  })
  const dock = picking.bar ? (
    picking.bar
  ) : !open && startBox ? (
      startBox
    ) : x && isReady(x) && x.notes && has(F.ask) ? (
      <div className={cn("flex flex-col gap-2", phone ? "px-4" : "")}>
        {!chat.length && (
          <span className="mx-auto flex max-w-[720px] flex-wrap justify-center gap-2">
            {ASKS.map((a) => (
              <AskChip key={a.t} icon={a.icon} onClick={() => ask(x, a.t)}>
                {a.t}
              </AskChip>
            ))}
          </span>
        )}
        <AskBox
          className="p-0"
          label="Ask about this meeting"
          value={askText}
          onChange={setAskText}
          onSend={() => ask(x, askText)}
          send={isAsking(x) ? <SendButton typed={false} /> : undefined}
          after={
            chat.length > 0 && sheet !== "ask" ? (
              <PillButton size={38} onClick={() => setSheet("ask")}>
                {answers(chat)} {answers(chat) === 1 ? "answer" : "answers"}
              </PillButton>
            ) : undefined
          }
        />
      </div>
    ) : undefined

  // A meeting asked for by its address while the host can't list them says so, with a way back.
  const unreadable = read.failed || info === null || (info !== undefined && !offered)
  const lost = (
    <EmptyState
      className="pt-16"
      icon={<AudioLinesIcon aria-hidden />}
      action={
        <PillButton size={44} onClick={() => onOpen(undefined)}>
          Back to {backTo ?? "Meetings"}
        </PillButton>
      }
    >
      {info && !offered
        ? `${bot.name}’s host doesn’t have Meetings yet`
        : `Couldn’t reach ${bot.host}, so this meeting can’t open`}
    </EmptyState>
  )
  const waiting = open && !x && !gone
  const body = !host ? null : x ? (
    page
  ) : waiting ? (
    unreadable ? (
      lost
    ) : null
  ) : (
    <SelectionScope value={own}>{home}</SelectionScope>
  )

  // --- sheets -------------------------------------------------------------------------------
  const tp = topics[Math.min(topic, topics.length - 1)]
  const closeSheet = () => setSheet("")
  const target = discard ? (listed ?? []).find((m) => m.id === discard) : x
  const over = (
    <>
      <input
        ref={recordInput}
        type="file"
        accept={RECORDING_TYPES}
        hidden
        onChange={pickRecording}
      />
      <input
        ref={transcriptInput}
        type="file"
        accept={TRANSCRIPT_TYPES}
        hidden
        onChange={(event) => void pickTranscript(event)}
      />
      <Presence>
        {sheet === "topic" && x && tp && (
          <PageSheet
            key="topic"
            title={tp.t}
            sub={`${stamp(tp.s)} – ${stamp(Math.max(tp.s, tp.e - 1))} · ${x.title}`}
            onClose={closeSheet}
          >
            <TopicBody
              topic={tp}
              moments={moments}
              focus={focused}
              onFocus={(at) => {
                setFocus(at)
                if (audio.on) void audio.playFrom(at)
              }}
              onLine={audio.on ? (at) => void audio.playFrom(at) : undefined}
              player={
                audio.on ? (
                  <PillButton
                    size={38}
                    className="self-start"
                    onClick={() => (audio.playing ? audio.stop() : void audio.playFrom(tp.s))}
                  >
                    {audio.playing ? (
                      <PauseIcon aria-hidden className="size-4 fill-current" />
                    ) : (
                      <PlayIcon aria-hidden className="size-4 fill-current" />
                    )}
                    {audio.playing ? "Pause" : audio.loading ? "Loading…" : "Play this part"}
                  </PillButton>
                ) : undefined
              }
            />
          </PageSheet>
        )}
      </Presence>
      <Presence>
        {sheet === "transcript" && x && (
          <PageSheet key="transcript" title="Transcript" sub={x.title} onClose={closeSheet}>
            <TranscriptBody
              topics={topics}
              onLine={(i, at) => {
                setTopic(i)
                setFocus(at)
                setSheet("topic")
              }}
            />
          </PageSheet>
        )}
      </Presence>
      <Presence>
        {sheet === "ask" && x && (
          <PageSheet key="ask" title="Ask about this meeting" sub={x.title} onClose={closeSheet}>
            {chat.map((line) =>
              line.from === "user" ? (
                <Asked key={line.id}>{line.text}</Asked>
              ) : (
                <Answer
                  key={line.id}
                  text={line.text}
                  at={line.cites}
                  onStamp={(at) => goStamp(x, at)}
                />
              ),
            )}
            {isAsking(x) && <Thinking />}
            <p className="text-sm text-muted-foreground">
              Answers come only from this meeting’s transcript, with the times they rest on
            </p>
            {chat.length > 0 && !isAsking(x) && (
              <span className="flex flex-wrap gap-2">
                {ASKS.map((a) => (
                  <AskChip key={a.t} onClick={() => ask(x, a.t)}>
                    {a.t}
                  </AskChip>
                ))}
              </span>
            )}
            <AskBox
              className="p-0"
              label="Ask something else"
              value={askText}
              onChange={setAskText}
              onSend={() => ask(x, askText)}
              send={isAsking(x) ? <SendButton typed={false} /> : undefined}
            />
          </PageSheet>
        )}
      </Presence>
      <Presence>
        {sheet === "upload" && (
          <PageSheet
            key="upload"
            title={`Upload to ${bot.name}`}
            sub={`Project: ${projectName(recProj)}`}
            onClose={closeSheet}
          >
            <ChoiceRow
              icon={AudioLinesIcon}
              title="A recording"
              sub={
                canHear
                  ? `${bot.name} transcribes it, then writes it up`
                  : `${bot.name} can’t transcribe audio, so this is off`
              }
              kinds="Audio, or an MP4 or WebM video"
              off={!canHear}
              onClick={() => {
                if (!canHear)
                  return tell(read.unavailable || `${bot.name} can’t transcribe audio`, "warning")
                setSheet("")
                recordInput.current?.click()
              }}
            />
            <ChoiceRow
              icon={FileTextIcon}
              title="A transcript"
              sub="Skips transcribing, so it’s written up sooner"
              kinds=".txt, .vtt, .srt or .md, up to 2 MB"
              onClick={() => {
                setSheet("")
                transcriptInput.current?.click()
              }}
            />
            <p className="text-[13px] text-muted-foreground">
              You can close Gots once it’s sent. A push tells you when the notes are ready.
            </p>
          </PageSheet>
        )}
      </Presence>
      <Presence>
        {sheet === "project" && (
          <PageSheet key="project" title="Which project?" onClose={closeSheet}>
            <PickList
              label="Project"
              options={["", ...Object.keys(projects)].map((id) => ({
                k: id || "none",
                t: projectName(id),
                sub: id ? "To-dos can start Code sessions here" : "",
                on: recProj === id,
                go: () => {
                  setRecProj(id)
                  setSheet("")
                },
              }))}
            />
          </PageSheet>
        )}
      </Presence>
      <Presence>
        {sheet === "meeting" && (
          <PageSheet key="meeting" title="Which meeting?" onClose={closeSheet}>
            {done.length ? (
              <PickList
                label="Meeting"
                options={done.map((m) => ({
                  k: m.id,
                  t: m.title,
                  sub: m.createdAt ? dayWords(m.createdAt, now) : "",
                  on: askTarget?.id === m.id,
                  go: () => {
                    setAskMeet(m.id)
                    setSheet("")
                  },
                }))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                Meetings show here once they’re written up.
              </p>
            )}
          </PageSheet>
        )}
      </Presence>
      <Presence>
        {sheet === "menu" && x && (
          <OptionsMenu
            key="menu"
            label="Meeting options"
            title={x.title}
            anchor={menuFrom}
            onClose={closeSheet}
          >
            {x.notes && (
              <SheetRow
                icon={CopyIcon}
                title="Copy notes"
                sound="none"
                onClick={() => {
                  setSheet("")
                  copy(x)
                }}
              />
            )}
            <SheetRow
              icon={Trash2Icon}
              title="Delete"
              danger
              onClick={() => {
                setDiscard(undefined)
                setSheet("delete")
              }}
            />
          </OptionsMenu>
        )}
      </Presence>
      {sheet === "delete" && target && (
        <AskOnce
          title="Delete this meeting?"
          body="Its transcript and everything written from it go too."
          yes="Delete"
          no="Keep it"
          onYes={() => {
            setDiscard(undefined)
            deleteIt(target)
          }}
          onNo={() => {
            setDiscard(undefined)
            closeSheet()
          }}
        />
      )}
      {sheet === "end" && (
        <AskOnce
          title="Stop recording?"
          body="Ending it writes the meeting up."
          yes="End meeting"
          no="Keep recording"
          danger={false}
          onYes={() => {
            setSheet("")
            recorder.end()
          }}
          onNo={closeSheet}
        />
      )}
      {sheet === "discard" && discard && (
        <AskOnce
          title="Discard this recording?"
          body="It’s only on this device, so it’s gone for good."
          yes="Discard"
          no="Keep it"
          onYes={() => {
            void forgetRecording(discard)
            setDiscard(undefined)
            setSheet("")
          }}
          onNo={() => {
            setDiscard(undefined)
            closeSheet()
          }}
        />
      )}
      {audio.element}
    </>
  )

  const board = (): MeetingsBoard => ({
    off:
      bot.presence === "offline" || info === null
        ? `${bot.name} is offline`
        : info && !offered
          ? "Its host doesn’t have Meetings yet"
          : undefined,
    audioOff: canHear ? undefined : "Can’t transcribe audio",
    settled: info === null || (info !== undefined && !offered) || Boolean(listed) || read.failed,
    projects: projectList.projects?.map(({ id, name }) => ({ id, name })) ?? [],
    work: workParts,
    sending: sending.flatMap((s) => s.saved ?? []),
    todos: allTodos.map((one) => ({
      key: `${one.m.id}:${one.mo.item}`,
      at: one.m.createdAt,
      node: todoRow(one),
      project: projectName(one.m.projectId),
    })),
    cards: done.map((m) => ({
      key: m.id,
      at: m.createdAt,
      node: meetingCard(m),
      project: projectName(m.projectId),
      group: groupOf(m.createdAt, now),
    })),
    failed: failed.length,
    going: working,
    asks: done.map((m) => ({ id: m.id, title: m.title, at: m.createdAt, busy: isAsking(m) })),
    ask: (id, words, failed) =>
      startAsk(
        done.find((m) => m.id === id),
        words,
        failed,
      ),
    upload: (file, name, projectId, saved) => void upload(file, name, projectId, saved),
    transcript: (file, projectId) => void sendTranscript(file, projectId),
    remove,
    over,
  })

  const presented = writer.present(dock, <>{over}{picking.over}</>, body)
  return {
    board,
    ...presented,
    wide: "scroll" as const,
  }
}

/** The box while it records: how long it has run, and the way to stop. */
export function RecordingRow({
  paused,
  elapsed,
  onStop,
}: {
  paused: boolean
  elapsed: number
  onStop: () => void
}) {
  return (
          <div className={COMPOSER_SINGLE_ROW}>
            <span
              aria-hidden
              className={cn(
                "size-2 shrink-0 rounded-full",
                paused
                  ? "bg-muted-foreground"
                  : "bg-destructive motion-safe:animate-pulse",
              )}
            />
            <span
              className="min-w-0 flex-1 text-base leading-6 font-medium tabular-nums"
              aria-live="off"
            >
              {paused ? "Paused" : "Recording"}{" "}
              {stamp(Math.floor(elapsed / 1000))}
            </span>
            <button
              type="button"
              aria-label="Stop recording"
              onClick={onStop}
              className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-foreground px-4 text-sm font-semibold text-background"
            >
              <SquareIcon aria-hidden className="size-3.5 fill-current" />
              Stop
            </button>
          </div>
  )
}

/** How many answers a meeting's questions have had. */
const answers = (chat: { from: string }[]) => chat.filter((line) => line.from === "bot").length

/** What each host last said, so coming back to Meetings draws at once. */
const heldByHost: ListCache<HostMeeting, HostMeeting> = new Map()

/**
 * The bot's meetings, read while Meetings shows: on change frames while the host stream is open and
 * otherwise once a minute, and every few seconds while one is on its way, a question waits for its
 * answer, or this page is sending. A written-up meeting is read on its own once, and again when the
 * host says it changed, since the list carries no notes.
 */
function useMeetings(
  profile: Profile | undefined,
  host: HostConnection | undefined,
  onScreen: boolean,
  open: string | undefined,
  hurried: boolean,
) {
  const {
    held: mine,
    set,
    reread,
  } = useHostList(host, heldByHost, {
    onScreen,
    open,
    profile,
    kinds: ["meetings"],
    readOne: readMeeting,
    busy: (held) => {
      const openDetail = open ? held?.details[open] : undefined
      return (
        hurried ||
        (held?.items ?? []).some((m) => !isReady(m) && !m.error) ||
        Boolean(openDetail && isAsking(openDetail))
      )
    },
    step: async (host, held) => {
      const list = await listMeetings(host, AbortSignal.timeout(READ_TIMEOUT_MS))
      const details = held?.details ?? {}
      const stale = list.meetings.filter(
        (m) =>
          (isReady(m) || m.id === open) &&
          (details[m.id]?.updatedAt !== m.updatedAt ||
            (m.id === open && details[m.id] && isAsking(details[m.id]))),
      )
      const fresh: Record<string, HostMeeting> = {}
      await readEach(stale, async (m) => {
        try {
          fresh[m.id] = await readMeeting(host, m.id, AbortSignal.timeout(READ_TIMEOUT_MS))
        } catch {
          // The page says it couldn't be read.
        }
      })
      const unread = stale.filter((m) => !fresh[m.id]).map((m) => m.id)
      return (was) => ({
        ...was,
        items: list.meetings,
        unavailable: list.unavailable,
        details: { ...was.details, ...fresh },
        failed: false,
        unread,
      })
    },
  })
  return {
    meetings: mine?.items,
    details: mine?.details ?? {},
    unavailable: mine?.unavailable ?? "",
    failed: Boolean(mine?.failed),
    unread: mine?.unread ?? [],
    reread,
    /** A meeting as the host just answered with it. */
    put: (m: HostMeeting) =>
      set((was) => ({
        ...was,
        items: was.items?.some((z) => z.id === m.id)
          ? was.items.map((z) =>
              z.id === m.id ? { ...z, ...stripped(m), updatedAt: z.updatedAt } : z,
            )
          : [m, ...(was.items ?? [])],
        details:
          m.notes !== undefined || m.chat !== undefined
            ? { ...was.details, [m.id]: { ...was.details[m.id], ...m } }
            : was.details,
      })),
    drop: (id: string) =>
      set((was) => {
        const { [id]: _gone, ...details } = was.details
        return { ...was, items: was.items?.filter((m) => m.id !== id), details }
      }),
  }
}

/** A meeting as the list carries it, without what only a meeting read on its own has. */
function stripped(m: HostMeeting): HostMeeting {
  const { transcript: _t, notes: _n, chat: _c, ...rest } = m
  return rest
}

/**
 * The kept recording of the meeting `id`, read once with the key into a local address and played
 * from a second. `on` is false where the host kept none or can't serve it.
 */
function useMeetingAudio(host: HostConnection | undefined, id: string) {
  const ref = useRef<HTMLAudioElement>(null)
  const [url, setUrl] = useState<{ id: string; url: string }>()
  const [loading, setLoading] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [second, setSecond] = useState(0)
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url.url)
    },
    [url],
  )
  const stop = useMemo(
    () => () => {
      ref.current?.pause()
    },
    [],
  )
  useEffect(() => {
    stop()
  }, [id, stop])
  const playFrom = async (at: number) => {
    const el = ref.current
    if (!host || !id || !el) return
    let src = url?.id === id ? url.url : undefined
    if (!src) {
      setLoading(true)
      try {
        src = URL.createObjectURL(await readAudio(host, id))
        setUrl({ id, url: src })
      } catch (error) {
        tell.error(said(error, "Couldn’t load the recording"))
        return
      } finally {
        setLoading(false)
      }
    }
    if (el.src !== src) el.src = src
    el.currentTime = Math.max(0, at)
    await el.play().catch(() => tell.error("Couldn’t play the recording"))
  }
  return {
    on: Boolean(host && id),
    loading,
    playing,
    second,
    playFrom,
    stop,
    element: (
      <audio
        ref={ref}
        hidden
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(event) => setSecond(Math.floor(event.currentTarget.currentTime))}
      />
    ),
  }
}
