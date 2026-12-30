import { PlaceWriterSlots } from "@/components/place-writer"
/**
 * Meetings in Lineup: every bot's meetings together, each naming its bot. Recording needs no bot, so
 * nothing stops one from starting; who writes it up is asked once it is over, as it is for a file you
 * upload. A project picked first narrows who can, since its bots are the ones that know it.
 */
import { useLiveQuery } from "dexie-react-hooks"
import {
  AudioLinesIcon,
  CalendarDaysIcon,
  FileTextIcon,
  FolderIcon,
  MessageCircleIcon,
  MicIcon,
  UploadIcon,
} from "lucide-react"
import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from "react"

import { Skeleton } from "@/components/skeleton"
import { BotMenu } from "@/components/bot-menu"
import { hostKeyOf, type Bot } from "@/components/bots"
import {
  Gather,
  LineupWide,
  boardOf,
  drawn,
  together,
  type Gathered,
  type Part,
} from "@/components/lineup-gather"
import { allAway, LineupSub, useFaceChoice, type LineupPlaceProps } from "@/components/lineup-parts"
import { WorkCard } from "@/components/meeting-parts"
import { ChoiceRow, PickList } from "@/components/meeting-pages"
import { lenWords, stamp } from "@/components/meetings-data"
import { PageSheet, PageTitle, SectionHead } from "@/components/page-frame"
import { Presence } from "@/components/presence"
import { useDevice } from "@/components/responsive"
import { SelectionScope, useDeleteBar, useSelection, type Selection } from "@/components/selection"
import { AskOnce } from "@/components/sheets"
import { StartBox, StartButton, useStartChoice, type PlaceLauncher } from "@/components/start-box"
import { EmptyState, FilterChips, type Tone } from "@/components/work-marks"
import { db, type MeetingRecording } from "@/lib/db"
import { dayWords } from "@/lib/meeting-plan"
import {
  forgetRecording,
  isRecording,
  savedRecordingFile,
  useMeetingRecorder,
} from "@/lib/meeting-recorder"
import { words as said } from "@/lib/profile-words"
import { tell } from "@/lib/tell"
import { useMinute } from "@/lib/use-minute"
import { cn } from "@/lib/utils"
import {
  MEETING_GROUPS,
  NO_BOT,
  RECORDING_TYPES,
  RecordingRow,
  TRANSCRIPT_TYPES,
  useMeetingsPlace,
  type MeetingsBoard,
} from "./meetings-place"

const CHOICES = [
  { id: "record", label: "Record", icon: MicIcon, tone: "red" as const, target: true },
  { id: "upload", label: "Upload", icon: UploadIcon, target: true },
  { id: "ask", label: "Ask", icon: MessageCircleIcon, target: true },
]

/** What is waiting for someone to write it up. */
type Giving =
  | { what: "recording" }
  | { what: "audio"; file: File; saved?: string }
  | { what: "transcript"; file: File }

function MeetingsOf({
  bot,
  with: openIn,
  children,
}: {
  bot: Bot
  with: LineupPlaceProps["openIn"]
  children: (board: MeetingsBoard) => ReactNode
}) {
  const none = () => undefined
  const place = useMeetingsPlace(bot, {
    onScreen: true,
    homeRow: true,
    lineup: true,
    onOpen: (id) => id && openIn(bot.id, `meetings/${encodeURIComponent(id)}`),
    onStart: (projectId, words) => openIn(bot.id, "threads/new", { quote: words, projectId }),
    onBack: none,
    onSearch: none,
  })
  return children(place.board())
}

export function LineupMeetings(props: LineupPlaceProps) {
  const sel = useSelection()
  return (
    <SelectionScope value={sel}>
      <Gather bots={props.bots} one={MeetingsOf} with={props.openIn}>
        {(boards) => <Page {...props} boards={boards} sel={sel} />}
      </Gather>
    </SelectionScope>
  )
}

function Page({
  bots,
  top,
  slots,
  boards,
  sel,
}: LineupPlaceProps & { boards: Gathered<MeetingsBoard>[]; sel: Selection }) {
  const device = useDevice()
  const picking = useDeleteBar(
    sel,
    new Map(boards.map(({ bot, board }) => [bot.id, board.remove])),
    {
      one: "meeting",
      body: "Their transcripts and everything written from them go too.",
    },
  )
  const now = useMinute()
  const faces = useFaceChoice(bots)
  const [choice, setChoice] = useStartChoice("lineup", "meetings", CHOICES)
  const [text, setText] = useState("")
  const [chip, setChip] = useState("all")
  const [sheet, setSheet] = useState<"" | "upload" | "project" | "meeting">("")
  const [giving, setGiving] = useState<Giving>()
  const [discard, setDiscard] = useState<string>()
  const [projectKey, setProjectKey] = useState("")
  const [askKey, setAskKey] = useState("")

  // Two bots on one host share its projects, so a project is one choice whoever listed it.
  const projects = new Map<string, { name: string; by: Map<string, string> }>()
  for (const { bot, board } of boards)
    for (const p of board.projects) {
      const key = `${hostKeyOf(bot)}/${p.id}`
      const kept = projects.get(key) ?? { name: p.name, by: new Map() }
      kept.by.set(bot.id, p.id)
      projects.set(key, kept)
    }
  const project = projects.get(projectKey)

  // --- who writes it up -----------------------------------------------------------------------
  const writer = useRef<Bot>(undefined)
  const give = (bot: Bot, file: File, saved?: string) =>
    boardOf(boards, bot)?.upload(file, file.name, project?.by.get(bot.id) ?? "", saved)
  const recorder = useMeetingRecorder(true, (recorded) => {
    const to = writer.current
    writer.current = undefined
    // It ended by itself, at its longest or with the microphone gone: ask now.
    if (to) give(to, recorded.file, recorded.id)
    else setGiving({ what: "audio", file: recorded.file, saved: recorded.id })
  })
  const recError = recorder.error
  useEffect(() => {
    if (recError) tell.error(recError)
  }, [recError])
  const offOf = (bot: Bot) => {
    const board = boardOf(boards, bot)
    if (!board || board.off) return board?.off
    if (giving?.what !== "transcript" && board.audioOff) return board.audioOff
    if (project && !project.by.has(bot.id)) return `Not on ${project.name}`
    return undefined
  }
  const pick = (bot: Bot) => {
    const what = giving
    setGiving(undefined)
    if (!what) return
    faces.onPick(bot)
    if (what.what === "recording") {
      writer.current = bot
      recorder.end()
    } else if (what.what === "audio") give(bot, what.file, what.saved)
    else boardOf(boards, bot)?.transcript(what.file, project?.by.get(bot.id) ?? "")
  }

  // A recording nobody was picked for stays on this device until someone is.
  const kept = useLiveQuery(
    () => db.meetingRecordings.where("profileId").equals(NO_BOT).toArray(),
    [],
  )
  const sending = new Set(boards.flatMap(({ board }) => board.sending))
  const loose = (kept ?? []).filter(
    (r) =>
      !isRecording(r.id) &&
      !sending.has(r.id) &&
      !(giving?.what === "audio" && giving.saved === r.id),
  )
  const looseCard = (r: MeetingRecording): Part => ({
    key: r.id,
    at: r.startedAt,
    node: (
      <WorkCard
        title="Unfinished recording"
        sub={`${dayWords(r.startedAt, now)} · ${lenWords(Math.max(60, r.ms / 1000))}`}
        state="On this device, not sent yet"
        steps={[]}
        local
        act="Send"
        onAct={() =>
          void savedRecordingFile(r).then(
            (file) => setGiving({ what: "audio", file, saved: r.id }),
            (error: unknown) => tell.error(said(error, "Couldn’t read the recording")),
          )
        }
        onOpen={() => setDiscard(r.id)}
      />
    ),
  })

  // --- the page ---------------------------------------------------------------------------------
  const work = [...loose.map(looseCard), ...together(boards, (b) => b.work)].toSorted(
    (a, b) => b.at - a.at,
  )
  const cards = together(boards, (b) => b.cards)
  const names = [...new Set(boards.flatMap(({ board }) => board.cards.map((c) => c.project)))]
  const chips = [
    { key: "all", name: "All" },
    ...names.toSorted().map((name) => ({ key: name, name })),
  ]
  const chosen = names.includes(chip) ? chip : "all"
  const inChip = (p: { project: string }) => chosen === "all" || p.project === chosen
  const todos = together(boards, (b) => b.todos.filter(inChip))
  const groups = MEETING_GROUPS.map(([group, name]) => ({
    name,
    cards: together(boards, (b) => b.cards.filter((c) => c.group === group && inChip(c))),
  })).filter((g) => g.cards.length)
  const settled = boards.every(({ board }) => board.settled)
  const todoCount = together(boards, (b) => b.todos).length
  const failed = boards.reduce((n, { board }) => n + board.failed, 0)
  const going = boards.reduce((n, { board }) => n + board.going, 0)
  const lead: { t: string; tone?: Tone }[] =
    !cards.length && !work.length
      ? settled
        ? [{ t: "Nothing recorded yet" }]
        : []
      : [
          todoCount && {
            t: `${todoCount} ${todoCount === 1 ? "to-do" : "to-dos"}`,
            tone: "info" as const,
          },
          failed && { t: `${failed} stopped`, tone: "danger" as const },
          going && { t: `${going} being written up`, tone: "green" as const },
          loose.length && { t: `${loose.length} not sent` },
        ]
          .filter((part) => Boolean(part))
          .flatMap((part, i) => (part ? [...(i ? [{ t: ", " }] : []), part] : []))
  if (!lead.length && settled) lead.push({ t: "All written up", tone: "green" })
  const grid = cn("grid gap-3", device === "desktop" ? "grid-cols-2" : "grid-cols-1")

  // --- the box ------------------------------------------------------------------------------------
  const asks = boards
    .flatMap(({ bot, board }) => board.asks.map((m) => ({ ...m, bot, key: `${bot.id}/${m.id}` })))
    .toSorted((a, b) => b.at - a.at)
  const asked = asks.find((m) => m.key === askKey) ?? asks[0]
  const ask = () => {
    const words = text.trim()
    if (!words || !asked || asked.busy) return
    setText("")
    boardOf(boards, asked.bot)?.ask(asked.id, words, () => setText(words))
  }
  const recording = recorder.state !== "idle"
  const box = (launcher: PlaceLauncher | undefined) => (
    <StartBox
      launcher={launcher}
      choices={CHOICES}
      targetAlways
      value={choice}
      onChoice={(id) => !recording && setChoice(id)}
      text={text}
      onText={setText}
      onSend={choice === "ask" ? ask : undefined}
      note={
        choice !== "ask"
          ? undefined
          : !asked
            ? "Choose a meeting to ask about"
            : asked.busy
              ? `${asked.bot.name} is still answering`
              : undefined
      }
      placeholder={
        choice === "record"
          ? "Record a meeting"
          : choice === "upload"
            ? "A recording or a transcript"
            : "Ask about this meeting"
      }
      label={
        choice === "record"
          ? "Record a meeting"
          : choice === "upload"
            ? "Upload a meeting"
            : "Ask about this meeting"
      }
      target={
        choice === "ask" ? (
          <StartBox.Target
            icon={CalendarDaysIcon}
            name={asked?.title ?? "No meeting"}
            label={`Meeting: ${asked?.title ?? "No meeting"}`}
            onClick={() => setSheet("meeting")}
          />
        ) : (
          <StartBox.Target
            icon={FolderIcon}
            name={project?.name ?? "No project"}
            label={`Project: ${project?.name ?? "No project"}`}
            onClick={() => setSheet("project")}
          />
        )
      }
      after={(typed) =>
        recording ? null : choice === "record" ? (
          <StartButton
            tone="destructive"
            round
            label="Start recording"
            onClick={() => void recorder.start({ profileId: NO_BOT })}
          >
            <span aria-hidden className="size-2.5 rounded-full bg-background" />
          </StartButton>
        ) : choice === "upload" ? (
          <StartButton tone="foreground" onClick={() => setSheet("upload")}>
            Choose
          </StartButton>
        ) : (
          <StartButton type="submit" disabled={!typed || !asked || asked.busy}>
            Ask
          </StartButton>
        )
      }
    >
      {recording ? (
        <RecordingRow
          paused={recorder.state === "paused"}
          elapsed={recorder.elapsed}
          onStop={() => {
            recorder.pause()
            setGiving({ what: "recording" })
          }}
        />
      ) : undefined}
    </StartBox>
  )

  const audioInput = useRef<HTMLInputElement>(null)
  const transcriptInput = useRef<HTMLInputElement>(null)
  const chooser = (
    ref: RefObject<HTMLInputElement | null>,
    accept: string,
    what: "audio" | "transcript",
  ) => (
    <input
      ref={ref}
      type="file"
      accept={accept}
      hidden
      onChange={(event) => {
        const file = event.target.files?.[0]
        event.target.value = ""
        if (file) setGiving({ what, file })
      }}
    />
  )
  const close = () => setSheet("")

  return (
    <LineupWide
      top={top(<PageTitle title="Meetings" sub={<LineupSub bots={bots} parts={lead} />} />)}
    >
      {work.length > 0 && (
        <section aria-label="In progress" className="flex flex-col gap-3">
          <SectionHead
            name="In progress"
            dot="bg-primary dark:bg-success"
            tone="green"
            count={work.length}
          />
          <div className={grid}>{work.map(drawn)}</div>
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
            {todos.map(drawn)}
          </div>
        </section>
      )}
      {chips.length > 2 && (
        <FilterChips label="Project" items={chips} value={chosen} onChange={setChip} />
      )}
      {groups.map((g) => (
        <section key={g.name} aria-label={g.name} className="flex flex-col gap-3">
          <SectionHead name={g.name} dot="bg-foreground/70" count={g.cards.length} />
          <div className={grid}>{g.cards.map(drawn)}</div>
        </section>
      ))}
      {!settled && !allAway(bots) && !cards.length && !work.length && (
        <Skeleton label="Reading meetings…" />
      )}
      {settled && !allAway(bots) && !cards.length && !work.length && (
        <EmptyState icon={<AudioLinesIcon aria-hidden />}>
          Record or upload a meeting to get a summary, with each decision, to-do and open question
          at the time it was said
        </EmptyState>
      )}
      <PlaceWriterSlots slots={slots} enabled={!picking.bar && !recording} hold={recording} scope="lineup-meetings" title="Meetings" bot={faces.bot} focus={choice === "ask"} dock={(launcher) => <>{picking.bar ?? box(launcher)}</>} over={<>
        {picking.over}
        {chooser(audioInput, RECORDING_TYPES, "audio")}
        {chooser(transcriptInput, TRANSCRIPT_TYPES, "transcript")}
        <Presence>
          {giving && (
            <PageSheet
              key="who"
              title="Who writes it up?"
              sub={
                giving.what === "recording"
                  ? `Paused at ${stamp(Math.floor(recorder.elapsed / 1000))}`
                  : undefined
              }
              onClose={() => {
                // Closed without a pick, the meeting goes on.
                if (giving.what === "recording") recorder.resume()
                setGiving(undefined)
              }}
            >
              <BotMenu
                bare
                label="Who writes it up?"
                bots={faces.bots}
                recent={faces.bots.slice(0, 3)}
                offOf={offOf}
                onPick={pick}
              />
            </PageSheet>
          )}
          {sheet === "upload" && (
            <PageSheet
              key="upload"
              title="Upload a meeting"
              sub={`Project: ${project?.name ?? "No project"}`}
              onClose={close}
            >
              <ChoiceRow
                icon={AudioLinesIcon}
                title="A recording"
                sub="Transcribed first, then written up"
                kinds="Audio, or an MP4 or WebM video"
                onClick={() => {
                  close()
                  audioInput.current?.click()
                }}
              />
              <ChoiceRow
                icon={FileTextIcon}
                title="A transcript"
                sub="Skips transcribing, so it’s written up sooner"
                kinds=".txt, .vtt, .srt or .md, up to 2 MB"
                onClick={() => {
                  close()
                  transcriptInput.current?.click()
                }}
              />
            </PageSheet>
          )}
          {sheet === "project" && (
            <PageSheet key="project" title="Which project?" onClose={close}>
              <PickList
                label="Project"
                options={[
                  { key: "", name: "No project" },
                  ...[...projects].map(([key, p]) => ({ key, name: p.name })),
                ].map(({ key, name }) => ({
                  k: key || "none",
                  t: name,
                  sub: key ? "To-dos can start Code sessions here" : "",
                  on: (project ? projectKey : "") === key,
                  go: () => {
                    setProjectKey(key)
                    close()
                  },
                }))}
              />
            </PageSheet>
          )}
          {sheet === "meeting" && (
            <PageSheet key="meeting" title="Which meeting?" onClose={close}>
              {asks.length ? (
                <PickList
                  label="Meeting"
                  options={asks.map((m) => ({
                    k: m.key,
                    t: m.title,
                    sub: [m.bot.name, ...(m.at ? [dayWords(m.at, now)] : [])].join(" · "),
                    on: asked?.key === m.key,
                    go: () => {
                      setAskKey(m.key)
                      close()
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
        {discard && (
          <AskOnce
            title="Discard this recording?"
            body="It’s only on this device, so it’s gone for good."
            yes="Discard"
            no="Keep it"
            onYes={() => {
              void forgetRecording(discard)
              setDiscard(undefined)
            }}
            onNo={() => setDiscard(undefined)}
          />
        )}
        {boards.map(({ bot, board }) => (
          <Fragment key={bot.id}>{board.over}</Fragment>
        ))}
      </>} />

    </LineupWide>
  )
}
