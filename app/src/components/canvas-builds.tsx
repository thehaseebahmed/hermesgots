import { createContext, lazy, Suspense, useContext, useMemo, useState, type ReactNode } from "react"

import { Markdown } from "@/components/chat/markdown"
import { Button } from "@/components/ui/button"
import { SystemLine } from "@/components/chat/system-line"
import { UserBubble } from "@/components/chat/user-bubble"
import { WorkLabel, WorkMark, WorkRow } from "@/components/chat/work-row"
import { Message as MessageRow, MessageContent } from "@/components/ui/message"
import { Popup, PopupContent, PopupDescription, PopupHeader, PopupTitle } from "@/components/popup"
import type { ThreadViewProps } from "@/chat-next/page"
import {
  atWork,
  endedBadly,
  flagWords,
  laneSteps,
  phaseWord,
  pulsing,
  versionWords,
  rowWords,
  stepsWords,
  visitInProgress,
  visitWords,
} from "@/lib/build-steps"
import type { ChatMark } from "@/lib/chat-flow"
import type {
  CanvasBuildRow,
  CanvasBuildStep,
  CanvasLaneRow,
  CanvasRestoreRow,
  CanvasUpdateRow,
} from "@/lib/canvases"
import { COLUMN, COMPOSER_SLOT, REPLY_EDGE, REPLY_TEXT, THREAD_GUTTER } from "@/lib/layout"
import { cn } from "@/lib/utils"

const AppChatNextThread = lazy(() =>
  import("@/chat-next/app-view").then((module) => ({ default: module.AppChatNextThread })),
)
const AppThreadView = lazy(() =>
  import("@/chat-next/app-view").then((module) => ({ default: module.AppThreadView })),
)

const NOTHING_YET = "This build hasn't said anything yet."

/** What the lane draws, kept in a context so the view is one component. */
interface Lane {
  rows: CanvasLaneRow[]
  /** Opens a build's run, scrolled to the visit that began at `at` where one is named. */
  open: (build: CanvasBuildRow, at?: number) => void
}

const LaneOf = createContext<Lane | null>(null)

/** The marks a build's run stands in its thread: the visits its record holds, one array per build. */
const MarksOf = createContext<{ marks: readonly ChatMark[]; focus?: number }>({ marks: [] })

/** The marks of no build at all: one array, so a sheet with no build keeps one context value. */
const NO_MARKS: readonly ChatMark[] = []

/** One visit to a phase. Pressing it opens the build's whole run at the mark that visit stands. */
function StepLine({
  visit,
  inProgress,
  activity,
  onOpen,
}: {
  visit: CanvasBuildStep
  inProgress: boolean
  activity?: string
  onOpen: () => void
}) {
  return (
    <WorkRow
      data-build-step={visit.phase}
      working={inProgress}
      onClick={onOpen}
      className={cn(REPLY_EDGE, "text-[13px]")}
      after={<WorkMark />}
    >
      <WorkLabel>{inProgress ? (activity ?? phaseWord(visit.phase)) : visitWords(visit)}</WorkLabel>
    </WorkRow>
  )
}

/**
 * A build's own row: for a build the record names no visits of, what it is doing and then that it
 * published, opening its run; for a finished build that has visits, its row — what it published,
 * what its checks found and how many steps it took — which unfolds those steps.
 */
function BuildLine({
  row,
  stepCount,
  unfolded,
  onPress,
}: {
  /** The build the row is; absent for a published build's steps row, which says only the count. */
  row?: CanvasBuildRow
  stepCount?: number
  unfolded?: boolean
  onPress: () => void
}) {
  const flag = row && !atWork(row) && row.flag ? flagWords(row.flag) : undefined
  return (
    <WorkRow
      {...(row ? { "data-build-details": "" } : { "data-build-steps-toggle": "" })}
      working={row ? pulsing(row) : false}
      onClick={onPress}
      {...(unfolded !== undefined ? { "aria-expanded": unfolded } : {})}
      className={cn(REPLY_EDGE, "text-[13px]")}
      after={<WorkMark />}
    >
      {row ? <WorkLabel data-build-state={row.phase}>{rowWords(row)}</WorkLabel> : null}
      {flag ? <span data-build-flag={row?.flag}>{flag}</span> : null}
      {stepCount !== undefined ? (
        row ? (
          <span data-build-count>{stepsWords(stepCount)}</span>
        ) : (
          <WorkLabel data-build-count>{stepsWords(stepCount)}</WorkLabel>
        )
      ) : null}
    </WorkRow>
  )
}

function BuildReply({ row }: { row: CanvasBuildRow }) {
  return row.summary ? (
    <div data-build-summary className={REPLY_EDGE}>
      <Markdown className={REPLY_TEXT}>{row.summary}</Markdown>
    </div>
  ) : (
    <p data-build-summary className={cn(REPLY_EDGE, REPLY_TEXT, "text-muted-foreground")}>
      {row.phase === "failed" ? "The build failed." : "The build was stopped."}
    </p>
  )
}

/**
 * A published build's card: that it published and what its checks found, over Details. The card's
 * press is Details — it opens the build's run — and it names no version, since the host's versions
 * are its own record and the app shows none (ADR 0232).
 */
function BuildCard({ row, onDetails }: { row: CanvasBuildRow; onDetails: () => void }) {
  const flag = row.flag ? flagWords(row.flag) : undefined
  return (
    <div
      data-build-card=""
      className={cn(REPLY_EDGE, "flex flex-col gap-1.5 rounded-[28px] border bg-muted/40 p-1.5")}
    >
      <button
        type="button"
        data-build-details
        onClick={onDetails}
        className="flex min-h-14 w-full items-center gap-3 rounded-[22px] border bg-background px-4 py-2.5 text-left transition-colors hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span data-build-state={row.phase} className="truncate font-medium">
            {rowWords(row)}
          </span>
          {flag ? (
            <span className="truncate text-xs text-muted-foreground">
              <span data-build-flag={row.flag}>{flag}</span>
            </span>
          ) : null}
        </span>
      </button>
      <Button
        data-build-card-details
        variant="outline"
        className="h-11 rounded-full bg-transparent"
        onClick={onDetails}
      >
        Details
      </Button>
    </div>
  )
}

function VersionLine({ row }: { row: CanvasRestoreRow | CanvasUpdateRow }) {
  return (
    <SystemLine className={cn(REPLY_EDGE, "py-1")}>
      {row.kind === "restore" ? (
        <span data-canvas-restore>{versionWords(row)}</span>
      ) : (
        <span data-canvas-update-line>{versionWords(row)}</span>
      )}
    </SystemLine>
  )
}

function BuildBlock({
  row,
  onOpen,
  retry,
}: {
  row: CanvasBuildRow
  onOpen: (at?: number) => void
  retry?: () => Promise<void>
}) {
  const [unfolded, setUnfolded] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [retryFailed, setRetryFailed] = useState<string | null>(null)
  const working = atWork(row)
  const steps = laneSteps(row)
  const inProgress = visitInProgress(row)
  // Built only where it is drawn: the lane re-renders on every poll, and a folded build draws none.
  const stepLines =
    steps && (working || unfolded) ? (
      <div data-build-steps className="flex flex-col">
        {steps.map((visit) => (
          <StepLine
            key={`${visit.phase}-${visit.startedAt}`}
            visit={visit}
            inProgress={working && visit === inProgress}
            {...(row.activity ? { activity: row.activity } : {})}
            onOpen={() => onOpen(visit.startedAt)}
          />
        ))}
      </div>
    ) : null
  return (
    <div data-canvas-build={row.id} className="flex flex-col gap-3">
      {row.requests.map((request, at) => (
        <MessageRow key={at} align="end" className={COLUMN}>
          <MessageContent className="items-end gap-1">
            <UserBubble data-build-request>{request}</UserBubble>
          </MessageContent>
        </MessageRow>
      ))}
      {working ? null : <BuildReply row={row} />}
      {working ? (
        (stepLines ?? <BuildLine row={row} onPress={() => onOpen()} />)
      ) : row.phase === "published" && row.version ? (
        <>
          {/* Folded once the build ends, so a long run of fixes never takes the lane over. */}
          {steps !== undefined ? (
            <BuildLine
              stepCount={steps.length}
              unfolded={unfolded}
              onPress={() => setUnfolded((was) => !was)}
            />
          ) : null}
          {stepLines}
          <BuildCard row={row} onDetails={() => onOpen()} />
        </>
      ) : steps === undefined ? (
        <BuildLine row={row} onPress={() => onOpen()} />
      ) : (
        <>
          <BuildLine
            row={row}
            stepCount={steps.length}
            unfolded={unfolded}
            onPress={() => setUnfolded((was) => !was)}
          />
          {stepLines}
        </>
      )}
      {retry ? (
        <div className={REPLY_EDGE}>
          <Button
            data-build-retry
            variant="outline"
            size="lg"
            className="h-11"
            disabled={retrying}
            onClick={() => {
              setRetrying(true)
              setRetryFailed(null)
              void retry()
                .catch((failure: unknown) =>
                  setRetryFailed(
                    failure instanceof Error && failure.message
                      ? failure.message
                      : "The build couldn't be asked for again.",
                  ),
                )
                .finally(() => setRetrying(false))
            }}
          >
            Try again
          </Button>
          {retryFailed ? (
            <p data-build-retry-failed className="mt-2 text-sm text-muted-foreground">
              {retryFailed}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function CanvasBuildsView({ waiting, composer, streaming, queue, send }: ThreadViewProps) {
  const lane = useContext(LaneOf)
  if (!lane) return null
  // The newest build, not the newest row: a restore after a failed build leaves that build's Try again.
  const newest = lane.rows.findLast((row): row is CanvasBuildRow => row.kind === "build")
  const retryable = newest && endedBadly(newest) && !streaming && !waiting && !queue?.items.length
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div data-canvas-builds className={cn("flex-1 overflow-y-auto", THREAD_GUTTER, "py-4")}>
        <div className="flex flex-col gap-3">
          {lane.rows.length === 0 ? (
            <p className={cn(COLUMN, "text-sm text-muted-foreground")}>
              No builds yet. Ask for a change and it lands here when it is done.
            </p>
          ) : null}
          {lane.rows.map((row) =>
            row.kind === "restore" || row.kind === "update" ? (
              <VersionLine key={row.id} row={row} />
            ) : (
              <BuildBlock
                key={row.id}
                row={row}
                onOpen={(at) => lane.open(row, at)}
                {...(retryable && row === newest
                  ? {
                      // One send a request, as they were asked: the canvas's queue hands the first
                      // to a build of its own and the rest to that build.
                      retry: async () => {
                        for (const request of row.requests) await send(request, [])
                      },
                    }
                  : {})}
              />
            ),
          )}
        </div>
      </div>
      <div data-slot="composer-slot" data-toast-above className={COMPOSER_SLOT}>
        {waiting ? <div className={COLUMN}>{waiting}</div> : composer}
      </div>
    </div>
  )
}

/** Nothing in a build's transcript is the reader's to answer: it is read, not continued. */
function NoComposer() {
  return null
}

/**
 * A build's run, as its sheet draws it: the thread as every thread is drawn, with the run's own
 * words standing where a chat with nothing said would wear its greeting — a build that has just been
 * asked for a page has said nothing yet.
 */
function SheetThread(props: ThreadViewProps) {
  const { marks, focus } = useContext(MarksOf)
  return (
    <Suspense fallback={null}>
      <AppThreadView
        {...props}
        marks={marks}
        {...(focus !== undefined ? { focusMark: focus } : {})}
        noTurns={
          <p data-build-silent className={cn(COLUMN, "px-4 py-6 text-sm text-muted-foreground")}>
            {NOTHING_YET}
          </p>
        }
      />
    </Suspense>
  )
}

/** A build's marks: one for every visit its record holds, saying what the visit was. */
function marksOf(build: CanvasBuildRow): ChatMark[] {
  return (build.steps ?? []).map((visit) => ({
    at: visit.startedAt,
    words: visitWords(visit),
    ...(visit.flag ? { flag: visit.flag } : {}),
  }))
}

/**
 * The canvas lane's builds, and the pop-up one build's run opens in.
 *
 * `children` is the chat container (`ChatBody`) the lane still is: it owns the composer, the queue
 * and the waiting plan's card, and this hands it the view that draws the builds in the thread's
 * place. `rows` is every build the canvas has had, oldest first, the one working now at the foot.
 */
export function CanvasBuildsLane({
  rows,
  bot,
  chatId,
  children,
}: {
  rows: CanvasLaneRow[]
  /** The bot the canvas's builds run on, whose host the transcript is read from. */
  bot: { baseUrl: string; apiKey?: string }
  /** The canvas's chat, which chat-next files the transcript's media against. */
  chatId: string
  children: ReactNode
}) {
  const [opened, setOpened] = useState<{ id: string; at?: number } | null>(null)
  const openId = opened?.id ?? null
  // The build the sheet is about, read from the rows rather than kept beside them: a build publishes
  // while its run is open, and a row held from the press would keep saying it is still building.
  const sight = openId
    ? (rows.find((row): row is CanvasBuildRow => row.kind === "build" && row.id === openId) ?? null)
    : null
  // One array per build, not per render: the thread folds its flow on the marks' identity, so a fresh
  // array on every poll would re-fold the whole run each time the canvas answered.
  // Keyed on what the marks are cut from, since every poll hands over a fresh row for the same build.
  const marksKey = sight ? `${sight.id}\n${JSON.stringify(sight.steps ?? [])}` : ""
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `marksKey` is `sight`'s marks, as a value
  const marks = useMemo(() => (sight ? marksOf(sight) : NO_MARKS), [marksKey])
  const focus = opened?.at
  const sheetMarks = useMemo(
    () => ({ marks, ...(focus !== undefined ? { focus } : {}) }),
    [marks, focus],
  )
  const lane = useMemo<Lane>(
    () => ({
      rows,
      open: (build, at) => setOpened(at === undefined ? { id: build.id } : { id: build.id, at }),
    }),
    [rows],
  )
  return (
    <LaneOf.Provider value={lane}>
      {children}
      {/* The build's run opens in the pop-up a subagent's row opens: a bottom sheet on a phone, the
          side drawer from 1024px. The sheet is given a height so the thread inside it is bounded, and
          the thread keeps its own scroller — the pop-up's box never scrolls a second time under it. */}
      <Popup open={sight !== null} onOpenChange={(next) => (next ? undefined : setOpened(null))}>
        <PopupContent size="xl" fixedHeight="h-[85svh]" dataSlot="build-transcript">
          <PopupHeader className="gap-1 pb-3">
            <PopupTitle>{sight && atWork(sight) ? phaseWord(sight.phase) : "Build"}</PopupTitle>
            <PopupDescription>
              {sight?.requests[0] ?? "What this build was asked for."}
            </PopupDescription>
          </PopupHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {sight ? (
              <Suspense fallback={null}>
                <MarksOf.Provider value={sheetMarks}>
                  <AppChatNextThread
                    chatId={chatId}
                    server={bot.baseUrl}
                    apiKey={bot.apiKey ?? null}
                    session={sight.session}
                    View={SheetThread}
                    Composer={NoComposer}
                  />
                </MarksOf.Provider>
              </Suspense>
            ) : null}
          </div>
        </PopupContent>
      </Popup>
    </LaneOf.Provider>
  )
}
