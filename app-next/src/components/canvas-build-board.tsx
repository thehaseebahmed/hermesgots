/**
 * Canvas build and edit, as a storyboard: the first build and a change, frame by frame, as the
 * redesign agreed them (`docs/specs/canvas-build.md`). A mock: nothing here reads a host. The live
 * Canvas place (`screens/canvas-place.tsx`, `components/canvas-history.tsx`) draws these moments.
 *
 * The page stays whole. On a phone an edit button floats over it and opens the box; while a build
 * works the same button carries its progress and opens its run. From a tablet up the History pane
 * sits beside the page with the box at its foot. Every build has a run behind it, drawn as a code
 * session's chat and read only: a version in History opens the run that made it.
 */
import {
  CrosshairIcon,
  FrameIcon,
  LayoutGridIcon,
  OctagonXIcon,
  PlusIcon,
  PencilIcon,
  RotateCcwIcon,
  SquareIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react"
import { useState, type ReactNode } from "react"

import type { Step } from "@/chat-next/rows"
import { cn } from "@/lib/utils"
import { BOTS } from "./bots"
import { SEED, updatedLine, type Drawn } from "./canvas-data"
import { EmptySlot } from "./canvas-pages"
import { CanvasCard, CanvasHead, DrawnPage, PageBars } from "./canvas-parts"
import { BotText, MyBubble } from "./chat-parts"
import { WorkAside } from "./code-parts"
import { ComposerBox, PromptForm } from "./composer"
import { FloatButton } from "./float-button"
import { Toast } from "./hub"
import { PageFrame, PageSheet, PageTitle, PhoneTop, PillButton, SendButton } from "./page-frame"
import { useDevice } from "./responsive"
import { StartBox, StartSend } from "./start-box"
import { WorkRow } from "./work-row"
import { GREEN_FILL, StepRing, WorkSpinner } from "./work-marks"

export type CanvasBuildStart =
  | "ask"
  | "first-run"
  | "first-wait"
  | "first-live"
  | "first-failed"
  | "away"
  | "page"
  | "compose"
  | "typing"
  | "changing"
  | "change-run"
  | "change-wait"
  | "change-live"
  | "change-failed"
  | "history"
  | "version-run"
  | "desktop-first"
  | "desktop-page"
  | "desktop-changing"
  | "desktop-run"

/** Where a build is: planning, its plan waiting on you, writing, or checking. */
type Phase = "plan" | "wait" | "build" | "check"

const PHASES: { phase: Exclude<Phase, "wait">; t: string }[] = [
  { phase: "plan", t: "Planning" },
  { phase: "build", t: "Building" },
  { phase: "check", t: "Checking on phone and tablet" },
]
const at = (p: Phase) => (p === "wait" ? 0 : PHASES.findIndex((x) => x.phase === p))

const HABITS_ASK = "A habit tracker for my mornings: stretch, water, read 10 pages"
const HABITS_PLAN =
  "One page with today’s three habits to tick, your streak at the top and a week of dots under it. I’ll keep the ticks in the canvas’s own data."
const HABITS: Drawn = {
  kpis: [
    ["Streak", "6 days"],
    ["This week", "5 of 7"],
    ["Best", "12 days"],
  ],
  bars: [3, 3, 2, 3, 3, 1, 3],
  rows: [
    ["Stretch", "Done"],
    ["Water", "Done"],
    ["Read 10 pages", "Not yet"],
  ],
  history: [],
  tools: [],
}

const ENERGY = SEED.find((c) => c.id === "energy")!
const CHANGE_ASK = "Add this month’s total under the bars"
const CHANGE_PLAN =
  "I’ll add a line under the bars with this month’s kWh and its cost, read from the same meter data. Nothing else moves."
const V3_ASK = "List the biggest users under the bars"
const V3_LINE = "The three biggest users under the week · Yesterday"
const V3_SUMMARY =
  "Added the three appliances that used the most this week under the bars, each with its kWh. The rest of the page is as it was."

/** A run's steps as its work row lists them, up to the phase it has reached. */
function runSteps(phase: Phase, thought: string, failed?: boolean): Step[] {
  const plan: Step[] = [
    { kind: "read", t: "Read the canvas’s memory" },
    { kind: "thought", t: thought },
    { kind: "other", t: "Filed the plan" },
  ]
  const build: Step[] = [
    { kind: "edit", t: "Wrote page.html", added: 184, removed: 0 },
    { kind: "edit", t: "Wrote the checks", added: 36, removed: 0 },
  ]
  const check: Step[] = failed
    ? [
        {
          kind: "command",
          t: "Ran the checks",
          failed: true,
          error: "The model stopped answering mid-page: the provider says the request timed out.",
        },
      ]
    : [{ kind: "command", t: "Checked on phone and tablet, light and dark", output: ["4 passed"] }]
  const done = [plan, build, check].slice(0, at(phase) + 1).flat()
  if (phase === "wait" || failed) return done
  return done.map((s, i) => (i === done.length - 1 ? { ...s, running: true } : s))
}

/** The three phases as bars, the one working now pulsing. */
function PhaseBars({ phase, className }: { phase: Phase; className?: string }) {
  const now = at(phase)
  return (
    <ol aria-label="Phases" className={cn("flex gap-1.5", className)}>
      {PHASES.map((p, i) => (
        <li
          key={p.phase}
          aria-current={i === now ? "step" : undefined}
          className={cn(
            "h-1 flex-1 rounded-full",
            i < now
              ? GREEN_FILL
              : i === now
                ? phase === "wait"
                  ? "bg-info"
                  : "animate-pulse bg-foreground/60 motion-reduce:animate-none"
                : "bg-foreground/10",
          )}
        >
          <span className="sr-only">{p.t}</span>
        </li>
      ))}
    </ol>
  )
}

/** A plan that waits on you: the bot's words, then Approve and Stop. */
function PlanBlock({ plan }: { plan: string }) {
  return (
    <div className="flex flex-col gap-3 rounded-[22px] p-4 ring-2 ring-info">
      <p className="text-sm font-semibold text-info-ink">The plan waits for your OK</p>
      <p className="text-[15px]">{plan}</p>
      <div className="flex gap-2">
        <PillButton size={44} dark className="flex-1">
          Approve
        </PillButton>
        <PillButton size={44} className="flex-1">
          Stop
        </PillButton>
      </div>
    </div>
  )
}

/**
 * A build's run, read only, drawn as a code session's chat: what was asked, the work row with its
 * steps, then the plan waiting, the summary it ended on, or why it failed.
 */
function RunView({
  asks,
  phase,
  failed,
  summary,
  plan,
  thought = "Three habits, a streak and a week of dots. Ticks go in the data.",
}: {
  asks: string[]
  /** The bot's thought while it plans. */
  thought?: string
  phase: Phase
  failed?: boolean
  summary?: string
  plan?: string
}) {
  const bot = BOTS[0]
  const steps = runSteps(phase, thought, failed)
  const working = !failed && !summary && phase !== "wait"
  return (
    <div role="log" className="flex flex-col gap-4 pb-2">
      {asks.map((a) => (
        <MyBubble key={a} text={a} botName={bot.name} />
      ))}
      <WorkRow
        title={working ? PHASES[at(phase)]!.t : failed ? "Worked for 2 min" : "Worked for 3 min"}
        sub={`${steps.length} steps`}
        steps={steps}
        done={!working}
        defaultOpen
      />
      {phase === "wait" && plan && <PlanBlock plan={plan} />}
      {failed && (
        <div className="flex flex-col items-start gap-2">
          <p className="flex items-center gap-2 text-sm text-destructive-ink">
            <TriangleAlertIcon aria-hidden className="size-4 shrink-0" />
            It stopped before a version. Nothing changed.
          </p>
          <PillButton size={44}>Try again</PillButton>
        </div>
      )}
      {summary && <BotText text={summary} />}
    </div>
  )
}

/** A canvas's header: back, its mark, its title over when it was updated, then History and its menu. */
function BuildHeader({
  title,
  line,
  hue,
  mark,
  historyOpen,
}: {
  title: string
  line?: string
  hue: number
  mark?: string
  historyOpen?: boolean
}) {
  return (
    <CanvasHead
      title={title}
      line={line}
      hue={hue}
      mark={mark}
      historyOpen={historyOpen}
      onMore={() => undefined}
    />
  )
}

/** The box: say what to change, or point at a part of the page first. */
function ChangeField({
  label,
  start = "",
  pointAt,
  noPoint,
}: {
  label: string
  start?: string
  pointAt?: string
  noPoint?: boolean
}) {
  const [text, setText] = useState(start)
  return (
    <ComposerBox
      files={
        pointAt ? (
          <span className="inline-flex h-9 max-w-full items-center gap-1.5 self-start rounded-full bg-info/15 pr-1 pl-3 text-xs font-medium text-info-ink">
            <CrosshairIcon aria-hidden className="size-3.5 shrink-0" />
            <span className="truncate">{pointAt}</span>
            <button
              type="button"
              aria-label="Stop pointing"
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-info/20"
            >
              <XIcon aria-hidden className="size-3.5" />
            </button>
          </span>
        ) : undefined
      }
    >
      <PromptForm
        multiline
        value={text}
        onChange={setText}
        onSend={() => setText("")}
        label={label}
        before={
          <>
            <button
              type="button"
              aria-label="Add images or files"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
            >
              <PlusIcon aria-hidden className="size-5" />
            </button>
            {!noPoint && (
              <button
                type="button"
                aria-label="Point at a part of the page"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
              >
                <CrosshairIcon aria-hidden className="size-5" />
              </button>
            )}
          </>
        }
        after={(typed) => <SendButton typed={typed} />}
      />
    </ComposerBox>
  )
}

/** How the edit button stands: at rest, a build working, its plan waiting, or a change that failed. */
type Fab = "rest" | "working" | "wait" | "failed"

/**
 * The edit button over a phone's page: a pencil at rest. While a build works it carries the
 * build's progress as a ring and opens its run; a plan that waits and a change that failed mark it.
 */
function EditFab({ state }: { state: Fab }) {
  const label =
    state === "rest"
      ? "Change it"
      : state === "working"
        ? "See the change at work"
        : state === "wait"
          ? "The plan waits for your OK"
          : "Why the change didn’t go through"
  return (
    <FloatButton
      aria-label={label}
      className={cn(
        "absolute right-4 bottom-4 z-10",
        state === "wait" && "ring-2 ring-info",
        state === "failed" && "ring-2 ring-destructive",
      )}
    >
      {state === "rest" ? (
        <PencilIcon aria-hidden />
      ) : state === "working" ? (
        <StepRing done={1.5} total={3} size={36} bare />
      ) : state === "wait" ? (
        <span aria-hidden className="size-3 rounded-full bg-info" />
      ) : (
        <OctagonXIcon aria-hidden className="text-destructive-ink" />
      )}
    </FloatButton>
  )
}

/** One build in History: the version it made, how it ended without one, or where it is now. */
interface Built {
  id: string
  asks: string[]
  end:
    | { version: number; line: string; when: string; live?: boolean }
    | { failed: string; when: string }
    | { working: Phase; for?: string }
}

const ENERGY_BUILT: Built[] = [
  {
    id: "b5",
    asks: ["Start the week on Monday"],
    end: { version: 4, line: "Weeks start on Monday", when: "10 min ago", live: true },
  },
  {
    id: "b4",
    asks: [V3_ASK],
    end: { version: 3, line: "The three biggest users under the week", when: "Yesterday" },
  },
  {
    id: "b3",
    asks: ["Make the bars stack by appliance"],
    end: { failed: "The check found the bars empty on a phone in dark mode", when: "Yesterday" },
  },
  {
    id: "b2",
    asks: ["Show the cost too", "Use my tariff, 27 cents a kWh"],
    end: { version: 2, line: "Cost beside each day, at 27 c/kWh", when: "Tue" },
  },
  {
    id: "b1",
    asks: ["Track the house’s energy from the meter, by day"],
    end: { version: 1, line: "A day-by-day page from the meter’s readings", when: "Mon" },
  },
]

/**
 * History: every build, newest first, one row each — the version it made, how it ended without
 * one, or the phase it is in. A row opens the run behind it.
 */
function HistoryList({ built }: { built: Built[] }) {
  return (
    <ul aria-label="Builds" className="flex flex-col gap-0.5">
      {built.map((b) => {
        const e = b.end
        return (
          <li key={b.id}>
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-accent"
            >
              <span
                className={cn(
                  "inline-flex h-7 min-w-9 shrink-0 items-center justify-center rounded-full px-2 text-xs font-semibold tabular-nums",
                  "version" in e
                    ? e.live
                      ? cn(GREEN_FILL, "text-background")
                      : "bg-muted"
                    : "failed" in e
                      ? "bg-destructive/10 text-destructive-ink"
                      : "bg-muted",
                )}
              >
                {"version" in e ? (
                  `v${e.version}`
                ) : "failed" in e ? (
                  <OctagonXIcon aria-label="Not changed" className="size-4" />
                ) : (
                  <WorkSpinner className="size-4" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px]">
                  {"version" in e ? e.line : b.asks.at(-1)}
                </span>
                <span
                  className={cn(
                    "block truncate text-xs",
                    "failed" in e ? "text-destructive-ink" : "text-muted-foreground",
                  )}
                >
                  {"version" in e
                    ? [e.when, e.live ? "Live" : undefined].filter(Boolean).join(" · ")
                    : "failed" in e
                      ? `Not changed · ${e.failed}`
                      : [PHASES[at(e.working)]!.t, e.for].filter(Boolean).join(" · ")}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Ends a build still at work: nothing is published and the page stays as it was. */
function StopPill() {
  return (
    <button
      type="button"
      aria-label="Stop the build"
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-muted hover:bg-accent"
    >
      <SquareIcon aria-hidden className="size-4 fill-current" />
    </button>
  )
}

/** The head of a run in the History pane: its version and line, Go back where it isn't live, Stop while it works. */
function RunHead({
  title,
  sub,
  goBack,
  stops,
  closes = true,
}: {
  title: string
  sub: string
  goBack?: number
  stops?: boolean
  closes?: boolean
}) {
  return (
    <header className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-2">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{sub}</span>
      </span>
      {goBack !== undefined && (
        <PillButton size={44} label={`Go back to v${goBack}`}>
          <RotateCcwIcon aria-hidden className="size-3.5" />
          Go back
        </PillButton>
      )}
      {stops && <StopPill />}
      {closes && (
        <button
          type="button"
          aria-label="Back to History"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-muted hover:bg-accent"
        >
          <XIcon aria-hidden className="size-5" />
        </button>
      )}
    </header>
  )
}

/** The History pane beside the page from a tablet up: its list or a run, and the box at its foot. */
function HistoryPane({ children, box }: { children: ReactNode; box?: ReactNode }) {
  const device = useDevice()
  return (
    <WorkAside device={device} label="History" className="flex-[0_0_400px]">
      <div className="flex h-full flex-col">
        {children}
        {box && <div className="shrink-0 border-t border-border p-3">{box}</div>}
      </div>
    </WorkAside>
  )
}

/** A faint outline of a page, under a first build while it has none to show. */
function GhostPage({ phase }: { phase: Phase }) {
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4 p-8">
      <PhaseBars phase={phase} />
      <p className="flex items-center gap-2 text-sm font-medium">
        <WorkSpinner className="size-4" />
        {PHASES[at(phase)]!.t} the first version
      </p>
      <div aria-hidden className="m-skeleton flex flex-col gap-3 opacity-60">
        <span className="m-skeleton-block h-6 w-1/3 rounded-full" />
        <div className="grid grid-cols-3 gap-3">
          <span className="m-skeleton-block h-20 rounded-2xl" />
          <span className="m-skeleton-block h-20 rounded-2xl" />
          <span className="m-skeleton-block h-20 rounded-2xl" />
        </div>
        <span className="m-skeleton-block h-40 rounded-2xl" />
      </div>
    </div>
  )
}

/**
 * Canvas's home with nothing made yet: the same title a full home draws, with one line in place of
 * its grid.
 */
function EmptyHome() {
  const device = useDevice()
  const phone = device === "phone"
  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-[1120px] flex-col gap-6",
        phone ? "px-4 pb-10" : "px-7 pt-7 pb-10",
      )}
    >
      {phone && <PhoneTop search="Search canvases" />}
      <PageTitle title="Canvas" sub="Nothing made yet" />
      <section aria-label="Canvases" className="flex flex-col gap-3">
        <EmptySlot tall>No canvases yet. Ask for a page below.</EmptySlot>
      </section>
    </div>
  )
}

/** The canvas's home with the habit tracker building: its card says where it is. */
function AwayHome() {
  const building = {
    id: "habits",
    bot: "hermes",
    title: "Morning habits",
    hue: 150,
    mark: "leaf",
    version: 0,
    age: "",
    widget: null,
    build: { phase: "checking" as const },
  }
  const shown = [building, ...SEED.filter((c) => !c.archived).slice(0, 3)]
  return (
    <div className="flex flex-col gap-3 p-4">
      <h1 className="text-[28px] font-semibold tracking-tight">Canvas</h1>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {shown.map((c) => (
          <CanvasCard
            key={c.id}
            canvas={c}
            art={
              "drawn" in c ? (
                <PageBars bars={c.drawn.bars} hue={c.hue} className="h-12 w-full" />
              ) : (
                <span className="m-skeleton-block h-12 w-full rounded-xl" />
              )
            }
            onOpen={() => undefined}
          />
        ))}
      </div>
    </div>
  )
}

/** A canvas: its header over its page, the phone's edit button or box, and History beside it. */
function CanvasLayout({
  header,
  body,
  foot,
  fab,
  pane,
}: {
  header: ReactNode
  body: ReactNode
  foot?: ReactNode
  fab?: ReactNode
  pane?: ReactNode
}) {
  return (
    <div className="flex size-full min-h-0">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {header}
        <div className="relative min-h-0 flex-1">
          <div className="absolute inset-0 overflow-y-auto">{body}</div>
          {fab}
        </div>
        {foot && <div className="mx-auto w-full max-w-[720px] shrink-0 px-3 pt-2 pb-3">{foot}</div>}
      </div>
      {pane}
    </div>
  )
}

/** A toast's words: the app's toast carries no action. */
function Said({ words }: { words: string }) {
  return <Toast>{words}</Toast>
}

export function CanvasBuildBoard({ start = "page" }: { start?: CanvasBuildStart }) {
  const device = useDevice()
  const wide = device !== "phone"
  const bot = BOTS[0]
  const frame = (children: ReactNode, foot?: ReactNode, over?: ReactNode) => (
    <PageFrame place="canvas" bot={bot} foot={foot} over={over}>
      {children}
    </PageFrame>
  )

  if (start === "ask")
    return frame(
      <EmptyHome />,
      <StartBox
        choices={[
          { id: "page", label: "Page", icon: FrameIcon },
          { id: "widget", label: "Widget", icon: LayoutGridIcon },
        ]}
        value="page"
        text={HABITS_ASK}
        placeholder="Make something…"
        after={(typed) => <StartSend typed={typed} />}
      />,
    )

  if (start === "away") return frame(<AwayHome />)

  // The first build: the canvas opens at once. A phone shows the build's run where the page will
  // be; a wider screen shows a faint page with the run open in History beside it.
  if (start.startsWith("first-") || start === "desktop-first") {
    if (start === "first-live")
      return frame(
        <CanvasLayout
          header={
            <BuildHeader title="Morning habits" line="Updated just now" hue={150} mark="leaf" />
          }
          body={<DrawnPage title="Morning habits" hue={150} drawn={HABITS} />}
          fab={wide ? undefined : <EditFab state="rest" />}
        />,
      )
    const phase: Phase =
      start === "first-wait" ? "wait" : start === "desktop-first" ? "build" : "plan"
    const failed = start === "first-failed"
    const box = (
      <ChangeField
        label={phase === "wait" ? "Change the plan…" : failed ? "Ask again…" : "Add to the ask…"}
        noPoint
      />
    )
    const run = (
      <RunView
        asks={[HABITS_ASK]}
        phase={failed ? "check" : phase}
        failed={failed}
        plan={HABITS_PLAN}
      />
    )
    return frame(
      <CanvasLayout
        header={<BuildHeader title="New canvas" hue={150} historyOpen={wide} />}
        body={
          wide ? (
            <GhostPage phase={phase} />
          ) : (
            <div className="flex flex-col gap-4 p-4">
              <div className="flex items-center gap-3">
                <PhaseBars phase={failed ? "check" : phase} className="flex-1" />
                {!failed && phase !== "wait" && <StopPill />}
              </div>
              {run}
            </div>
          )
        }
        foot={wide ? undefined : box}
        pane={
          wide ? (
            <HistoryPane box={box}>
              <RunHead
                title="Version 1"
                sub="Building"
                stops={!failed && phase !== "wait"}
                closes={false}
              />
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">{run}</div>
            </HistoryPane>
          ) : undefined
        }
      />,
    )
  }

  // A canvas with a page: the page stays whole and live while a change works.
  const working = ["changing", "change-run", "desktop-changing"].includes(start)
  const waiting = start === "change-wait"
  const fab: Fab =
    start === "change-failed" ? "failed" : waiting ? "wait" : working ? "working" : "rest"
  const built: Built[] =
    start === "desktop-changing"
      ? [{ id: "b6", asks: [CHANGE_ASK], end: { working: "build", for: "4 min" } }, ...ENERGY_BUILT]
      : ENERGY_BUILT
  const pointed = start === "typing"
  const composing = start === "compose" || pointed
  const changeBox = (
    <ChangeField
      label={working ? "Add to this change…" : "Change it…"}
      start={pointed ? "Add this month’s total under these" : ""}
      pointAt={pointed ? "The week’s bars" : undefined}
    />
  )
  const v3Run = (
    <RunView
      asks={[V3_ASK]}
      phase="check"
      summary={V3_SUMMARY}
      thought="Sum the week by appliance and keep the top three. The bars stay as they are."
    />
  )

  const page = (
    <CanvasLayout
      header={
        <BuildHeader
          title={ENERGY.title}
          line={start === "change-live" ? "Updated just now" : updatedLine(ENERGY)}
          hue={ENERGY.hue}
          mark={ENERGY.mark}
          historyOpen={wide && start.startsWith("desktop-")}
        />
      }
      body={
        <div
          className={cn(pointed && "[&_[data-part=bars]]:ring-2 [&_[data-part=bars]]:ring-info")}
        >
          <DrawnPage
            title={ENERGY.title}
            hue={ENERGY.hue}
            drawn={
              start === "change-live"
                ? {
                    ...ENERGY.drawn,
                    rows: [["This month", "214 kWh · €57.80"], ...ENERGY.drawn.rows],
                  }
                : ENERGY.drawn
            }
          />
        </div>
      }
      foot={!wide && composing ? changeBox : undefined}
      fab={!wide && !composing ? <EditFab state={fab} /> : undefined}
      pane={
        wide && start === "desktop-run" ? (
          <HistoryPane>
            <RunHead title="Version 3" sub={V3_LINE} goBack={3} />
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">{v3Run}</div>
          </HistoryPane>
        ) : wide && start.startsWith("desktop-") ? (
          <HistoryPane box={changeBox}>
            <header className="px-4 pt-3 pb-2 text-base font-semibold">History</header>
            <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-4">
              <HistoryList built={built} />
            </div>
          </HistoryPane>
        ) : undefined
      }
    />
  )

  const over =
    start === "change-run" ? (
      <PageSheet title="Building" sub={CHANGE_ASK} action={<StopPill />}>
        <RunView
          asks={[CHANGE_ASK]}
          phase="build"
          thought="A total line under the bars, from the same readings."
        />
      </PageSheet>
    ) : waiting ? (
      <PageSheet title="The plan waits" sub={CHANGE_ASK}>
        <RunView
          asks={[CHANGE_ASK]}
          phase="wait"
          plan={CHANGE_PLAN}
          thought="A total line under the bars, from the same readings."
        />
      </PageSheet>
    ) : start === "history" ? (
      <PageSheet title="History" sub={`${ENERGY.title} · v4 live`}>
        <HistoryList built={ENERGY_BUILT} />
      </PageSheet>
    ) : start === "version-run" ? (
      <PageSheet
        title="Version 3"
        sub={V3_LINE}
        foot={
          <PillButton size={44}>
            <RotateCcwIcon aria-hidden className="size-3.5" />
            Go back to v3
          </PillButton>
        }
      >
        {v3Run}
      </PageSheet>
    ) : start === "change-failed" ? (
      <Said words="Not changed: the meter data wasn’t there" />
    ) : undefined
  return frame(page, undefined, over)
}
