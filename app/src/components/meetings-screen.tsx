/**
 * Meetings, as the board draws it. The home opens on one big Record card, then what is still being
 * written up, then every open to-do from every meeting in one list, then the meetings by week, each
 * card showing its topic strip and what came out of it. A meeting's page leads with its summary and
 * how it went, with each decision, to-do and open question pinned to the second it was said, and asks
 * about it in a box at its foot. Recording takes the whole screen.
 */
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
  SquareIcon,
  SquareTerminalIcon,
  Trash2Icon,
  UploadIcon,
  type LucideIcon,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import { BotMenu } from "./bot-menu"
import { BOTS, THREE, botById } from "./bots"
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
} from "./meeting-pages"
import {
  AskBox,
  FootSlot,
  PageSheet,
  PageFrame,
  PageTitle,
  PhoneTop,
  PillButton,
  SectionHead,
} from "./page-frame"
import { useDevice } from "./responsive"
import { RECENT } from "./lineup-seed"
import {
  HowItWent,
  MeetingCard,
  MomentSection,
  NotesSkeleton,
  Tally,
  TodoRow,
  WorkCard,
  type Step,
} from "./meeting-parts"
import { COMPOSER_SINGLE_ROW } from "./composer"
import { Skeleton } from "./skeleton"
import { StartBox, StartButton, useStartChoice } from "./start-box"
import {
  AUDIO,
  KIND_ORDER,
  MEETINGS_SEED,
  OTHERS_MEETINGS,
  PROJ,
  SRC,
  WORK_SEED,
  lenWords,
  stamp,
  stepOf,
  topicAt,
  topicTint,
  writtenUp,
  type Meeting,
  type Moment,
  type Project,
  type Work,
} from "./meetings-data"
import { Toast } from "./hub"
import { OptionsMenu } from "./options-menu"
import { BarButton, SelectionBar, SelectionScope, useSelection } from "./selection"
import { AskOnce, SheetRow } from "./sheets"
import { FilterChips, LeadParts } from "./work-marks"

export type MeetingsStart =
  | "home"
  | "meeting"
  | "reading"
  | "topic"
  | "ask"
  | "transcript"
  | "recording"
  | "ending"
  | "working"
  | "failed"
  | "upload"
  | "empty"
  | "loading"
  | "super"
  | "super-who"
  | "select"

const PAGE: Partial<Record<MeetingsStart, string>> = {
  meeting: "m1",
  reading: "m1",
  topic: "m1",
  ask: "m1",
  transcript: "m1",
  working: "w1",
  failed: "w2",
}

type Sheet =
  | ""
  | "topic"
  | "ask"
  | "transcript"
  | "upload"
  | "project"
  | "meeting"
  | "end"
  | "delete"
  | "discard"
  | "menu"
  | "project"
  | "bots"

const SHEET: Partial<Record<MeetingsStart, Sheet>> = {
  topic: "topic",
  ask: "ask",
  transcript: "transcript",
  upload: "upload",
  ending: "end",
  "super-who": "end",
}

type Chip = "all" | "gots" | "home" | "none"

const CHIPS: { key: Chip; name: string }[] = [
  { key: "all", name: "All" },
  { key: "gots", name: "Gots app" },
  { key: "home", name: "Home server" },
  { key: "none", name: "No project" },
]

const GROUPS: [Meeting["grp"], string][] = [
  ["week", "This week"],
  ["last", "Last week"],
  ["earlier", "Earlier"],
]

type Said = { q: string } | { thinking: true } | { a: string }

type AskKey = "follow" | "decide" | "open"

const ASKS: { key: AskKey; t: string; icon: LucideIcon }[] = [
  { key: "follow", t: "Write the follow-up", icon: MailIcon },
  { key: "decide", t: "What did we decide?", icon: DiamondIcon },
  { key: "open", t: "What’s still open?", icon: FlagIcon },
]

/** An answer from one meeting's notes, with the seconds it rests on. */
function answer(x: Meeting, key: string): { t: string; at: number[] } {
  const items = (k: Moment["k"]) => x.mom.filter((m) => m.k === k)
  if (key === "decide") {
    const d = items("decision")
    if (!d.length) return { t: "Nothing was clearly decided in this meeting.", at: [] }
    return {
      t:
        d.length === 1
          ? `One thing was decided: ${d[0].t}`
          : `${d.length} things were decided:\n${d.map((m) => `• ${m.t}`).join("\n")}`,
      at: d.map((m) => m.at),
    }
  }
  if (key === "open") {
    const o = items("open")
    if (!o.length) return { t: "Nothing was left open.", at: [] }
    return {
      t: `Still open: ${o.map((m) => (/[.?!]$/.test(m.t) ? m.t : `${m.t}.`)).join(" ")} Nobody settled it before the meeting ended.`,
      at: o.map((m) => m.at),
    }
  }
  if (key === "follow") {
    const d = items("decision")
    const td = items("todo")
    const agreed = d.length ? d.map((m) => `• ${m.t}`).join("\n") : "• Nothing final yet"
    const next = td.length
      ? `\n\nNext:\n${td.map((m) => `• ${m.t.replace(/\.$/, "")}${m.owner ? ` (${m.owner})` : ""}`).join("\n")}`
      : ""
    return {
      t: `Here’s a follow-up you could send:\n\nThanks for today. Here’s what we agreed:\n${agreed}${next}`,
      at: [...d, ...td].map((m) => m.at),
    }
  }
  const q = key.toLowerCase()
  const tp =
    x.topics.find((z) =>
      z.t
        .toLowerCase()
        .split(/\W+/)
        .some((w) => w.length > 3 && q.includes(w)),
    ) ?? x.topics[0]
  return { t: `It came up in “${tp.t}”: ${tp.summary}`, at: [tp.lines[tp.lines.length - 1][0]] }
}

const inChip = (chip: Chip, proj: Project) =>
  chip === "all" || chip === proj || (chip === "none" && !proj)

/** A meeting's steps on its card: three for a recording, two for a transcript. */
function stepsOf(w: Work): Step[] {
  if (w.stage === "device") return []
  const { audio, at } = stepOf(w)
  const names = audio ? ["Upload", "Transcribe", "Write"] : ["Transcript", "Write"]
  return names.map((t, i) => {
    const now = i === at
    const done = i < at
    const fill = done
      ? 1
      : !now
        ? 0
        : w.stage === "transcribe"
          ? (w.part ?? 0) / (w.parts ?? 1)
          : w.stage === "upload"
            ? 0.55
            : 0.35
    return { t, fill, now, done }
  })
}

export function MeetingsScreen({ start = "home" }: { start?: MeetingsStart }) {
  const device = useDevice()
  const phone = device === "phone"
  const wide = !phone
  const superAgent = start === "super" || start === "super-who"
  const loading = start === "loading"
  const [meetings, setMeetings] = useState<Meeting[]>(() =>
    start === "empty" || loading ? [] : [...(superAgent ? OTHERS_MEETINGS : []), ...MEETINGS_SEED],
  )
  const [work, setWork] = useState<Work[]>(() => (start === "empty" || loading ? [] : WORK_SEED))
  const [open, setOpen] = useState<string | null>(PAGE[start] ?? null)
  const [sheet, setSheet] = useState<Sheet>(SHEET[start] ?? "")
  const menuFrom = useRef<HTMLElement | null>(null)
  const openMenu = (button: HTMLElement) => {
    menuFrom.current = button
    setSheet((s) => (s === "menu" ? "" : "menu"))
  }
  const [topic, setTopic] = useState(1)
  const [focus, setFocus] = useState(760)
  const [rec, setRec] = useState<{ sec: number; paused: boolean } | null>(
    start === "recording" || start === "ending" || start === "super-who"
      ? { sec: 754, paused: start !== "recording" }
      : null,
  )
  const [recProj, setRecProj] = useState<Project>("")
  const [recWho, setRecWho] = useState("hermes")
  const [done, setDone] = useState<string[]>([])
  const [talk, setTalk] = useState((): Record<string, Said[]> => {
    const asked: Said[] = [{ q: "What did we decide?" }, { a: "decide" }]
    return start === "ask" ? { m1: asked } : {}
  })
  const [askText, setAskText] = useState("")
  const [startText, setStartText] = useState("")
  const [askPick, setAskPick] = useState(MEETINGS_SEED[0]?.id ?? "")
  const startChoices = [
    { id: "record", label: "Record", icon: MicIcon, tone: "red" as const, target: true },
    { id: "upload", label: "Upload", icon: UploadIcon, target: true },
    { id: "ask", label: "Ask", icon: MessageCircleIcon, target: true },
  ]
  const [startChoice, setStartChoice] = useStartChoice("hermes", "meetings", startChoices)
  const [chip, setChip] = useState<Chip>("all")
  const [discard, setDiscard] = useState<string | null>(null)
  const [toast, setToast] = useState("")
  const count = useRef(0)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(""), 2600)
    return () => clearTimeout(t)
  }, [toast])

  const live = !!rec && !rec.paused && !sheet
  useEffect(() => {
    if (!live) return
    const t = setInterval(() => setRec((r) => (r ? { ...r, sec: r.sec + 1 } : r)), 1000)
    return () => clearInterval(t)
  }, [live])

  // Only what you add or try again moves on its own here; the seeded ones hold still for the board.
  // Each one walks the host's steps on its own timer, so one meeting's step never resets another's.
  const workNow = useRef(work)
  useEffect(() => {
    workNow.current = work
  }, [work])
  const put = (next: Work[]) => {
    workNow.current = next
    setWork(next)
  }
  const advance = (id: string) => {
    const w = workNow.current.find((x) => x.id === id)
    if (!w || w.failed || w.stage === "device") return
    const ms = w.stage === "upload" ? 1400 : w.stage === "transcribe" ? 900 : 1600
    const t = setTimeout(() => {
      const cur = workNow.current.find((x) => x.id === id)
      if (!cur || cur.failed) return
      if (cur.stage === "write") {
        const made = writtenUp(cur)
        put(workNow.current.filter((x) => x.id !== id))
        setMeetings((all) => [made, ...all])
        setOpen((o) => (o === id ? made.id : o))
        setToast(`Notes ready: ${cur.t}`)
        return
      }
      const next: Work =
        cur.stage === "upload"
          ? { ...cur, stage: cur.src === "text" ? "write" : "transcribe", part: 1 }
          : (cur.part ?? 0) < (cur.parts ?? 1)
            ? { ...cur, part: (cur.part ?? 0) + 1 }
            : { ...cur, stage: "write" }
      put(workNow.current.map((x) => (x.id === id ? next : x)))
      advance(id)
    }, ms)
    timers.current.push(t)
  }

  const say = setToast
  const botName = (id: string) => botById(id).name
  const who = (x: { who: string }) => (superAgent ? `${botName(x.who)} · ` : "")
  const metaOf = (x: { who: string; len: number; proj: Project }, when: string) =>
    `${who(x)}${when} · ${lenWords(x.len)}${x.proj ? ` · ${PROJ[x.proj]}` : ""}`
  const recBot = botById(recWho)
  // Lineup takes the recording first and asks who writes it up after, so no bot can stop it.
  const canHear = superAgent || (AUDIO[recWho] ?? true)

  const addWork = (w: Omit<Work, "id" | "stage" | "part" | "at"> & { at?: string }) => {
    count.current += 1
    const id = `x${count.current}`
    put([{ id, stage: "upload", part: 0, at: "Just now", ...w }, ...workNow.current])
    advance(id)
    setChip("all")
    return id
  }
  const tryAgain = (w: Work) => {
    put(workNow.current.map((x) => (x.id === w.id ? { ...x, failed: false } : x)))
    advance(w.id)
    say(`Trying again. The ${(w.part ?? 1) - 1} parts already transcribed are kept.`)
  }
  const startSession = (x: Meeting, m: Moment) =>
    say(`Opens a new Code session in ${PROJ[x.proj]}, with “${m.t}” as a draft for you to send`)
  const goStamp = (id: string, at: number) => {
    const x = meetings.find((m) => m.id === id)
    if (!x) return
    setOpen(id)
    setTopic(topicAt(x, at))
    setFocus(at)
    setSheet("topic")
  }
  const startRec = () => {
    if (!canHear) {
      say(`${recBot.name} can’t transcribe audio. Upload a transcript instead.`)
      return
    }
    setRec({ sec: 0, paused: false })
    setSheet("")
  }
  const endRec = (who = recWho) => {
    const sec = rec?.sec ?? 0
    setRec(null)
    setSheet("")
    setOpen(null)
    addWork({
      t: "Meeting on Tuesday at 09:10",
      who,
      src: "rec",
      proj: recProj,
      len: Math.max(sec, 60),
      parts: Math.max(1, Math.ceil(sec / 300)),
    })
    setRecWho(who)
    say(`Sent to ${botById(who).name}. You’ll get a push when the notes are ready.`)
  }

  // home
  const empty = !meetings.length
  const allTodos = meetings.flatMap((x) =>
    x.mom
      .map((m, i) => ({ x, m, key: `${x.id}:${i}` }))
      .filter(({ m, key }) => m.k === "todo" && !done.includes(key)),
  )
  const todos = allTodos.filter(({ x }) => inChip(chip, x.proj))
  const workShown = work.filter((w) => inChip(chip, w.proj))
  const nWork = work.filter((w) => w.stage !== "device" && !w.failed).length
  const nFail = work.filter((w) => w.failed).length
  const nTodo = allTodos.length
  const lead: { t: string; tone?: "info" | "green" | "danger" }[] = []
  if (empty && !work.length) {
    if (!loading) lead.push({ t: "Nothing recorded yet" })
  } else {
    if (nTodo)
      lead.push(
        { t: `${nTodo} ${nTodo === 1 ? "to-do" : "to-dos"}`, tone: "info" },
        { t: " from your meetings. " },
      )
    if (nFail) lead.push({ t: `${nFail} stopped`, tone: "danger" }, { t: nWork ? ", " : ". " })
    if (nWork) lead.push({ t: `${nWork} being written up.`, tone: "green" })
    if (!lead.length) lead.push({ t: "All written up", tone: "green" })
  }
  const visible = meetings.filter((x) => inChip(chip, x.proj))
  const groups = GROUPS.map(([g, name]) => ({
    name,
    cards: visible.filter((x) => x.grp === g).sort((a, b) => Number(!!b.fresh) - Number(!!a.fresh)),
  })).filter((g) => g.cards.length)
  const sel = useSelection(
    undefined,
    true,
    start === "select" ? (groups[0]?.cards.slice(0, 2).map((x) => x.id) ?? []) : [],
  )
  const tallyOf = (x: Meeting) =>
    x.mom.filter((m, i) => !(m.k === "todo" && done.includes(`${x.id}:${i}`)))

  const home = (
    <div className={cn("flex flex-col gap-6", phone ? "px-4 pb-6" : "px-7 pt-7 pb-8")}>
      {phone && <PhoneTop search="Search meetings" />}
      <PageTitle
        title="Meetings"
        sub={<LeadParts parts={lead} />}
      />
      {workShown.length > 0 && (
        <section aria-label="In progress" className="flex flex-col gap-3">
          <SectionHead
            name="In progress"
            dot="bg-primary dark:bg-success"
            tone="green"
            count={workShown.length}
          />
          <div className={cn("grid gap-3", device === "desktop" ? "grid-cols-2" : "grid-cols-1")}>
            {workShown.map((w) => {
              const local = w.stage === "device"
              const state = local
                ? "On this device, not sent yet"
                : w.failed
                  ? "Stopped while transcribing"
                  : w.stage === "upload"
                    ? w.src === "text"
                      ? "Sending the transcript"
                      : "Uploading"
                    : w.stage === "transcribe"
                      ? `Transcribing · ${w.part} of ${w.parts}`
                      : `${botName(w.who)} is writing it up`
              return (
                <WorkCard
                  key={w.id}
                  title={w.t}
                  sub={metaOf(w, w.at)}
                  state={state}
                  steps={stepsOf(w)}
                  failed={w.failed}
                  local={local}
                  spin={!w.failed && !local}
                  act={local ? "Send" : w.failed ? "Try again" : undefined}
                  onAct={() => {
                    if (w.failed) tryAgain(w)
                    else if (local) {
                      put(workNow.current.filter((x) => x.id !== w.id))
                      addWork({
                        t: "Meeting on Tuesday at 08:12",
                        who: w.who,
                        src: "rec",
                        proj: w.proj,
                        len: w.len,
                        parts: 3,
                        at: "Today at 08:12",
                      })
                      say(`Sent to ${botName(w.who)}. You’ll get a push when the notes are ready.`)
                    }
                  }}
                  onOpen={() => {
                    if (local) {
                      setDiscard(w.id)
                      setSheet("discard")
                    } else setOpen(w.id)
                  }}
                />
              )
            })}
          </div>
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
            {todos.map(({ x, m, key }) => (
              <TodoRow
                key={key}
                todo={m}
                from={(superAgent ? `${botName(x.who)} · ` : "") + x.t}
                canStart={!!x.proj}
                onTick={() => {
                  setDone((all) => [...all, key])
                  say("Ticked off on this device only. Keeping it needs plugin work.")
                }}
                onOpen={() => goStamp(x.id, m.at)}
                onStart={() => startSession(x, m)}
              />
            ))}
          </div>
        </section>
      )}
      {!empty && <FilterChips label="Project" items={CHIPS} value={chip} onChange={setChip} />}
      {groups.map((g) => (
        <section key={g.name} aria-label={g.name} className="flex flex-col gap-3">
          <SectionHead name={g.name} dot="bg-foreground/70" count={g.cards.length} />
          <div className={cn("grid gap-3", device === "desktop" ? "grid-cols-2" : "grid-cols-1")}>
            {g.cards.map((x) => (
              <MeetingCard
                key={x.id}
                meta={metaOf(x, x.day)}
                title={x.t}
                summary={x.summary}
                topics={x.topics}
                moments={tallyOf(x)}
                fresh={x.fresh}
                onOpen={() => setOpen(x.id)}
                pickKey={x.id}
              />
            ))}
          </div>
        </section>
      ))}
      {loading && <Skeleton label="Reading meetings…" />}
      {!groups.length && !loading && (
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 pt-10 text-center">
          <h2 className="text-xl font-semibold">
            {empty ? "No meetings yet" : "No meetings in this project"}
          </h2>
          <p className="text-pretty text-muted-foreground">
            {empty
              ? "Record or upload one above to get a summary, with each decision, to-do and open question at the time it was said"
              : "Pick another project above, or record one"}
          </p>
        </div>
      )}
    </div>
  )

  // one meeting, or one on its way
  const w = open ? work.find((z) => z.id === open) : undefined
  const x = open && !w ? (meetings.find((z) => z.id === open) ?? meetings[0]) : undefined
  const said = x ? (talk[x.id] ?? []) : []

  const ask = (text: string, key?: string) => {
    const t = text.trim()
    if (!x) return
    if (!t) {
      say("Ask something about this meeting")
      return
    }
    const id = x.id
    setTalk((all) => ({ ...all, [id]: [...(all[id] ?? []), { q: t }, { thinking: true }] }))
    setAskText("")
    setSheet("ask")
    timers.current.push(
      setTimeout(
        () =>
          setTalk((all) => ({
            ...all,
            [id]: [...(all[id] ?? []).filter((z) => !("thinking" in z)), { a: key ?? t }],
          })),
        1600,
      ),
    )
  }

  const deleteIt = () => {
    if (w) put(workNow.current.filter((z) => z.id !== w.id))
    else if (x) setMeetings((all) => all.filter((z) => z.id !== x.id))
    const t = (w ?? x)?.t
    setSheet("")
    setOpen(null)
    say(`Deleted “${t}”`)
  }

  const page = w ? (
    <WorkPage
      coin={botById(w.who)}
      title={w.t}
      work={{
        stage: w.stage === "device" ? "upload" : w.stage,
        part: w.part ?? 1,
        parts: w.parts ?? 1,
        failed: !!w.failed,
        audio: w.src !== "text",
      }}
      error={w.error}
      meta={metaOf(w, w.at)}
      onBack={() => setOpen(null)}
      onMenu={openMenu}
      onTryAgain={() => tryAgain(w)}
    />
  ) : x ? (
    <div className="flex flex-col">
      <PageHead
        coin={botById(x.who)}
        title={x.t}
        meta={metaOf(x, x.day)}
        onBack={() => {
          setOpen(null)
          setSheet("")
        }}
        onCopy={() => say("Notes copied as Markdown")}
        onMenu={openMenu}
      />
      {start === "reading" ? (
        <NotesSkeleton label="Reading the notes…" phone={phone} />
      ) : (
        <div
          className={cn(
            "grid gap-5",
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
                {botName(x.who)} wrote this up · {SRC[x.src]}
              </span>
              <p className={cn("leading-relaxed", phone ? "text-lg" : "text-[21px]")}>
                {x.summary}
              </p>
              <Tally moments={tallyOf(x)} />
            </section>
            <section aria-label="How it went" className="flex flex-col gap-3">
              <span className="flex items-baseline gap-2">
                <h2 className="font-semibold">How it went</h2>
                <span className="text-[13px] text-muted-foreground">
                  {lenWords(x.len)}, {x.topics.length} {x.topics.length === 1 ? "topic" : "topics"}
                </span>
              </span>
              <HowItWent
                len={x.len}
                topics={x.topics}
                moments={x.mom}
                wide={wide}
                onTopic={(i) => {
                  setTopic(i)
                  setFocus(x.topics[i].s)
                  setSheet("topic")
                }}
                onMoment={(m) => goStamp(x.id, m.at)}
              />
            </section>
            {KIND_ORDER.map((k) => (
              <MomentSection
                key={k}
                kind={k}
                items={x.mom
                  .map((m, i) => ({ m, i }))
                  .filter(
                    ({ m, i }) => m.k === k && !(k === "todo" && done.includes(`${x.id}:${i}`)),
                  )
                  .map(({ m }) => ({
                    m,
                    onOpen: () => goStamp(x.id, m.at),
                    extra:
                      k === "todo" && x.proj ? (
                        <PillButton
                          label={`Start a Code session: ${m.t}`}
                          onClick={() => startSession(x, m)}
                        >
                          <SquareTerminalIcon aria-hidden className="size-4" />
                          Start
                        </PillButton>
                      ) : undefined,
                  }))}
              />
            ))}
          </div>
          <div className="flex min-w-0 flex-col gap-5">
            <section aria-label="Topics" className="flex flex-col gap-1">
              <h2 className="pb-1 font-semibold">Topics</h2>
              {x.topics.map((tp, i) => (
                <button
                  key={tp.t}
                  type="button"
                  onClick={() => {
                    setTopic(i)
                    setFocus(tp.s)
                    setSheet("topic")
                  }}
                  className="flex gap-3 rounded-2xl p-2 text-left hover:bg-accent"
                >
                  <span aria-hidden className={cn("w-1.5 shrink-0 rounded-full", topicTint(i))} />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-mono text-xs text-muted-foreground">
                      {stamp(tp.s)} – {stamp(tp.e)}
                    </span>
                    <span className="font-medium">{tp.t}</span>
                    <span className="text-sm text-muted-foreground">{tp.summary}</span>
                  </span>
                </button>
              ))}
            </section>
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

  const askTarget = meetings.find((m) => m.id === askPick) ?? meetings[0]
  const foot = x ? (
    <div className={cn("flex flex-col gap-2 pt-2", phone ? "px-3 pb-6" : "px-7 pb-[18px]")}>
      {!said.length && (
        <span className="mx-auto flex max-w-[720px] flex-wrap justify-center gap-2">
          {ASKS.map((a) => (
            <AskChip key={a.key} icon={a.icon} onClick={() => ask(a.t, a.key)}>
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
        onSend={() => ask(askText)}
        after={
          said.length > 0 && sheet !== "ask" ? (
            <PillButton size={38} onClick={() => setSheet("ask")}>
              {Math.ceil(said.length / 2)} {said.length > 2 ? "answers" : "answer"}
            </PillButton>
          ) : undefined
        }
      />
    </div>
  ) : sel.selecting ? (
    <FootSlot>
      <SelectionBar count={sel.picked.length} onDone={sel.clear}>
        <BarButton
          icon={Trash2Icon}
          label="Delete"
          danger
          onClick={() => {
            setMeetings((all) => all.filter((z) => !sel.picked.includes(z.id)))
            sel.clear()
          }}
        />
      </SelectionBar>
    </FootSlot>
  ) : (
    <FootSlot>
      <StartBox
        className="px-0"
        choices={startChoices.map((c) => (c.id === "record" ? { ...c, off: !canHear } : c))}
        targetAlways
        value={startChoice}
        onChoice={(id) => {
          if (rec) return
          setStartChoice(id)
          if (id === "record" && !canHear)
            say(`${recBot.name} can’t transcribe audio. Upload a transcript instead.`)
        }}
        note={
          startChoice === "record" && !canHear
            ? `${recBot.name} can’t transcribe audio. Upload a transcript instead.`
            : undefined
        }
        text={startText}
        onText={setStartText}
        onSend={
          startChoice === "ask"
            ? () => {
                if (!startText.trim() || !askTarget) return
                setStartText("")
                setOpen(askTarget.id)
                setSheet("ask")
              }
            : undefined
        }
        placeholder={
          startChoice === "record"
            ? superAgent
              ? "Record a meeting"
              : `${recBot.name} writes it up`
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
              name={askTarget?.t ?? "No meeting"}
              label={`Meeting: ${askTarget?.t ?? "No meeting"}`}
              onClick={() => setSheet("meeting")}
            />
          ) : (
            <StartBox.Target
              icon={FolderIcon}
              name={PROJ[recProj]}
              label={`Project: ${PROJ[recProj]}`}
              onClick={() => setSheet("project")}
            />
          )
        }
        after={(typed) => {
          if (rec) return null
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
            <StartButton type="submit" disabled={!typed}>
              Ask
            </StartButton>
          )
        }}
      >
        {rec ? (
          <div className={COMPOSER_SINGLE_ROW}>
            <span
              aria-hidden
              className={cn(
                "size-2 shrink-0 rounded-full",
                rec.paused ? "bg-muted-foreground" : "bg-destructive motion-safe:animate-pulse",
              )}
            />
            <span
              className="min-w-0 flex-1 text-base leading-6 font-medium tabular-nums"
              aria-live="off"
            >
              {rec.paused ? "Paused" : "Recording"} {stamp(rec.sec)}
            </span>
            <button
              type="button"
              aria-label="Stop recording"
              onClick={() => setSheet("end")}
              className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-foreground px-4 text-sm font-semibold text-background"
            >
              <SquareIcon aria-hidden className="size-3.5 fill-current" />
              Stop
            </button>
          </div>
        ) : undefined}
      </StartBox>
    </FootSlot>
  )

  const tp = x ? x.topics[Math.min(topic, x.topics.length - 1)] : undefined
  const over = (
    <>
      {sheet === "topic" && x && tp && (
        <PageSheet
          title={tp.t}
          sub={`${stamp(tp.s)} – ${stamp(tp.e)} · ${x.t}`}
          onClose={() => setSheet("")}
        >
          <TopicBody topic={tp} moments={x.mom} focus={focus} onFocus={setFocus} />
        </PageSheet>
      )}
      {sheet === "transcript" && x && (
        <PageSheet title="Transcript" sub={x.t} onClose={() => setSheet("")}>
          <TranscriptBody
            topics={x.topics}
            onLine={(i, at) => {
              setTopic(i)
              setFocus(at)
              setSheet("topic")
            }}
          />
        </PageSheet>
      )}
      {sheet === "ask" && x && (
        <PageSheet title="Ask about this meeting" sub={x.t} onClose={() => setSheet("")}>
          {said.map((z, i) =>
            "q" in z ? (
              <Asked key={i}>{z.q}</Asked>
            ) : "thinking" in z ? (
              <Thinking key={i} />
            ) : (
              <Answer
                key={i}
                text={answer(x, z.a).t}
                at={answer(x, z.a).at}
                onStamp={(at) => goStamp(x.id, at)}
              />
            ),
          )}
          <p className="text-sm text-muted-foreground">
            Answers come only from this meeting’s transcript, with the times they rest on
          </p>
          {said.length > 0 && !said.some((z) => "thinking" in z) && (
            <span className="flex flex-wrap gap-2">
              {ASKS.map((a) => (
                <AskChip key={a.key} onClick={() => ask(a.t, a.key)}>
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
            onSend={() => ask(askText)}
          />
        </PageSheet>
      )}
      {sheet === "upload" && (
        <PageSheet
          title={`Upload to ${recBot.name}`}
          sub={`Project: ${PROJ[recProj]}`}
          onClose={() => setSheet("")}
        >
          <ChoiceRow
            icon={AudioLinesIcon}
            title="A recording"
            sub={
              canHear
                ? `${recBot.name} transcribes it, then writes it up`
                : `${recBot.name} can’t transcribe audio, so this is off for it`
            }
            kinds="Audio, or an MP4 or WebM video"
            onClick={() => {
              if (!canHear) {
                say(`${recBot.name} can’t transcribe audio`)
                return
              }
              setSheet("")
              addWork({
                t: "Design crit",
                who: recWho,
                src: "upload",
                proj: recProj,
                len: 1320,
                parts: 5,
              })
              say(`Uploading “design-crit.m4a” to ${recBot.name}`)
            }}
          />
          <ChoiceRow
            icon={FileTextIcon}
            title="A transcript"
            sub="Skips transcribing, so it’s written up sooner"
            kinds=".txt, .vtt, .srt or .md, up to 2 MB"
            onClick={() => {
              setSheet("")
              addWork({
                t: "Standup notes",
                who: recWho,
                src: "text",
                proj: recProj,
                len: 900,
                parts: 1,
              })
              say(`Sent “standup-notes.vtt” to ${recBot.name}`)
            }}
          />
          <p className="text-[13px] text-muted-foreground">
            You can close Gots once it’s sent. A push tells you when the notes are ready.
          </p>
        </PageSheet>
      )}
      {(sheet === "project" || sheet === "bots") && (
        <PageSheet
          title={sheet === "bots" ? "Who writes it up?" : "Which project?"}
          onClose={() => setSheet("")}
        >
          <PickList
            label={sheet === "bots" ? "Bot" : "Project"}
            options={(sheet === "bots"
              ? THREE.map((b) => ({
                  k: b.id,
                  t: b.name,
                  sub:
                    AUDIO[b.id] === false
                      ? "Transcripts only: its host can’t transcribe audio"
                      : b.host,
                  on: recWho === b.id,
                  go: () => setRecWho(b.id),
                }))
              : (["", "gots", "home"] as Project[]).map((p) => ({
                  k: p || "none",
                  t: PROJ[p],
                  sub: p === "gots" ? "To-dos can start Code sessions here" : "",
                  on: recProj === p,
                  go: () => setRecProj(p),
                }))
            ).map((o) => ({
              ...o,
              go: () => {
                o.go()
                setSheet("")
              },
            }))}
          />
        </PageSheet>
      )}
      {sheet === "meeting" && (
        <PageSheet title="Which meeting?" onClose={() => setSheet("")}>
          {meetings.length ? (
            <PickList
              label="Meeting"
              options={meetings.map((m) => ({
                k: m.id,
                t: m.t,
                on: askTarget?.id === m.id,
                go: () => {
                  setAskPick(m.id)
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
      {sheet === "menu" && (w ?? x) && (
        <OptionsMenu
          label="Meeting options"
          title={(w ?? x)?.t}
          anchor={menuFrom}
          onClose={() => setSheet("")}
        >
          {x && (
            <SheetRow
              icon={CopyIcon}
              title="Copy notes"
              onClick={() => {
                setSheet("")
                say("Notes copied as Markdown")
              }}
            />
          )}
          <SheetRow icon={Trash2Icon} title="Delete" danger onClick={() => setSheet("delete")} />
        </OptionsMenu>
      )}
      {sheet === "delete" && (
        <AskOnce
          title="Delete this meeting?"
          body="Its transcript and everything written from it go too."
          yes="Delete"
          no="Keep it"
          onYes={deleteIt}
          onNo={() => setSheet("")}
        />
      )}
      {sheet === "end" && superAgent && (
        // Picking who is what ends it, so Lineup has no second question; closing keeps recording.
        <PageSheet
          title="Who writes it up?"
          sub={`Paused at ${stamp(rec?.sec ?? 0)}`}
          onClose={() => setSheet("")}
        >
          <BotMenu
            bare
            label="Recent"
            only={RECENT}
            offOf={(b) => (AUDIO[b.id] === false ? "Can’t transcribe audio" : undefined)}
            onPick={(b) => endRec(b.id)}
          />
        </PageSheet>
      )}
      {sheet === "end" && !superAgent && (
        <AskOnce
          title="Stop recording?"
          body="Ending it writes the meeting up."
          yes="End meeting"
          no="Keep recording"
          danger={false}
          onYes={() => endRec()}
          onNo={() => setSheet("")}
        />
      )}
      {sheet === "discard" && (
        <AskOnce
          title="Discard this recording?"
          body="It’s only on this device, so it’s gone for good."
          yes="Discard"
          no="Keep it"
          onYes={() => {
            put(workNow.current.filter((z) => z.id !== discard))
            setSheet("")
            say("Discarded the unfinished recording")
          }}
          onNo={() => setSheet("")}
        />
      )}
      {toast && <Toast>{toast}</Toast>}
    </>
  )

  return (
    <PageFrame
      place="meetings"
      placeLines={{
        meetings: allTodos.length
          ? {
              line: `${allTodos.length} ${allTodos.length === 1 ? "to-do" : "to-dos"}`,
              tone: "info",
              dot: true,
            }
          : { line: "" },
      }}
      bot={BOTS[0]}
      superAgent={superAgent}
      foot={foot}
      over={over}
    >
      {page ?? <SelectionScope value={sel}>{home}</SelectionScope>}
    </PageFrame>
  )
}
