import { useLiveQuery } from "dexie-react-hooks"
import {
  memo,
  type ComponentType,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { useLocation, useNavigate, useSearchParams } from "react-router"

import { Refusal } from "@/components/banner"
import { PointChips } from "@/components/chat/canvas-points"
import type { ThreadLine } from "@/lib/bar-line"
import type { ChatMark } from "@/lib/chat-flow"
import type { TakenForm } from "@/lib/clarify-form"
import { isPhoto } from "@/lib/attachment-caps"
import { drawnCell } from "@/lib/media-kind"
import { Markdown } from "@/components/chat/markdown"
import { UserBubble } from "@/components/chat/user-bubble"
import { SentAttachments } from "@/components/chat/message-item"
import { ThreadRefusal } from "@/components/chat/session-cards"
import { ReminderRow } from "@/components/chat/reminder-row"
import { stopSubagents } from "@/lib/agents"
import { attempt } from "@/lib/attempt"
import type { Attempted } from "@/lib/refusal"
import { readPace, sendTimeoutMs } from "@/lib/away"
import { clearCharm } from "@/lib/charm"
import type { SummaryRows } from "@/lib/compaction-seam"
import { connectionKey } from "@/lib/connection"
import { refreshContext } from "@/lib/context"
import { unknownLastTurn } from "@/lib/model-changes"
import { quietly } from "@/lib/report"
import { usePluginFeature, usePluginFeatureOn } from "@/lib/features"
import { CHAT_IDLE_MS, CHAT_POLL_MS, READ_TIMEOUT_MS, SAFETY_MS } from "@/lib/freshness"
import { onlineNow } from "@/lib/online"
import { LOADING_ACTIVITY } from "@/lib/format"
import { useRefusal } from "@/lib/use-refusal"
import { tell } from "@/lib/tell"
import { onSessionMoved, useLive, watchChat } from "@/lib/live"
import {
  knownLiveRun,
  readLiveRunOf,
  useHostBusy,
  useLiveRunId,
  useLiveSubagents,
} from "@/lib/waiting"
import {
  db,
  getSettings,
  type Attachment,
  type ClarifyQuestion,
  type MessageStats,
  type SessionDb,
  type Unsent,
} from "@/lib/db"
import { randomId } from "@/lib/utils"
import { laneState } from "@/lib/lane"

import { equal } from "@/lib/equal"
import { progressRemindersShown } from "@/lib/progress-reminder"
import { cardsByPart, cardsOf, DELEGATE, delegated, type Agent, type Card } from "./agents"
import {
  followRun,
  postRun,
  readQueue,
  actOnQueued,
  readAgents,
  readLiveRun,
  readNewest,
  readPage,
  readRun,
  readSessionFailure,
  readTranscript,
  respond,
  holdAnswers,
  readHeldAnswers,
  startRun,
  stopRun,
  HostAway,
  HostRefused,
  RunGone,
  RunStalled,
  type Connection,
  type HeldAnswer,
  type HeldAnswers,
  type Queued,
} from "./api"
import { clarifyRead, clarifyUnwire, clarifyWire, questionAt } from "@/lib/clarify"
import { NOT_TAKEN, WAITING_ON_ANSWER } from "@/lib/format"
import { PROMPT_RETRY_MS } from "@/lib/freshness"
import { onWake } from "@/lib/wake"
import {
  MessageState,
  MessageStateActions,
  MessageStateRemove,
} from "@/components/chat/message-state"
import { heldParts, messageParts, messagesOf } from "./messages"
import type { CanvasPoint } from "@/lib/point-marker"
import type { ReasoningRun } from "@/lib/thinking"
import {
  askedByUser,
  drawsRequest,
  foldTurns,
  requestOf,
  sentFileOf,
  type Row,
  type SentFile,
  type ToolCall,
  type Turn,
} from "./fold"
import { isLast, nextOffset, originOf, shift } from "./pages"
import {
  foldedOf,
  heldOnPrompt,
  threadTurns,
  turnsOf,
  wantsCommandWords,
  type ThreadEvent,
  type Waiting,
} from "./state"
import { startSend, sendOf } from "./sends"
import { readRows, storeFor } from "./store"
import type { PreparedTurn, SteerAnswer } from "./turn"

/** The questions a finished `clarify` call got answered, each as "<question> → <answer>". */
function answered(call: ToolCall): string[] {
  if (call.name !== "clarify") return []
  return clarifyRead(call.result).asked.flatMap((question) =>
    question.answers.length ? [`${question.question} → ${question.answers.join(", ")}`] : [],
  )
}

const failure = (error: unknown): ThreadEvent => ({
  type: "failed",
  error: error instanceof Error ? error.message : String(error),
})

const NO_CARDS: Card[] = []
const NO_ROWS: Row[] = []

/**
 * The turns just drawn, each the very object already held where it says the same. A turn the fold
 * handed back unchanged is the held one by reference, so a streamed word compares only the turn
 * being written rather than the whole transcript.
 */
function shared(held: Turn[], read: Turn[]): Turn[] {
  // Turns added above the held ones (an older page) move every held turn down.
  const moved = shift(held, read) ?? 0
  return read.map((turn, at) => {
    const was = held[at - moved]
    return was === turn || (was && equal(was, turn)) ? was : turn
  })
}

/**
 * Whether a plugin that keeps no compaction record left the summary row in the transcript, which is
 * where the archived rows begin.
 */
const seamIn = (turns: Turn[]) =>
  turns.some((turn) => turn.parts.some((part) => part.kind === "compaction"))
const sameCards = (a: Card[], b: Card[]) =>
  a.length === b.length &&
  a.every(
    (one, at) =>
      one.goal === b[at].goal && one.status === b[at].status && one.agent === b[at].agent,
  )

const STATUS_WORDS = {
  starting: "Starting…",
  running: "Working…",
  done: "Done",
  stopped: "Stopped",
}

/** One subagent a turn set to work: what it was asked, how it is doing, and a way into its thread. */
function AgentCard({ card, onOpen }: { card: Card; onOpen: (card: Card) => void }) {
  return (
    <div
      data-agent
      data-status={card.status}
      className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm"
    >
      <div className="min-w-0">
        <p data-agent-goal className="truncate">
          {card.goal}
        </p>
        <p className="text-xs text-muted-foreground">{STATUS_WORDS[card.status]}</p>
      </div>
      {card.agent ? (
        <button
          type="button"
          data-open-agent
          className="rounded-md border px-2 py-1"
          onClick={() => onOpen(card)}
        >
          View
        </button>
      ) : null}
    </div>
  )
}

const TurnView = memo(
  function TurnView({
    turn,
    cards,
    goals = {},
    onOpen = () => {},
  }: {
    turn: Turn
    cards: Card[]
    /** What each child was asked, by its id, for the line a wake turn opens with. */
    goals?: Record<string, string>
    onOpen?: (card: Card) => void
  }) {
    const byPart = cardsByPart(turn, cards)
    return (
      <section data-turn className="space-y-3">
        {turn.wake ? (
          <p data-wake className="text-sm text-muted-foreground">
            {turn.done ? "Resumed after " : "Resuming… "}
            {turn.delivered.length
              ? turn.delivered.map((id) => goals[id] ?? "a subagent").join(", ")
              : "a subagent"}
            {turn.done ? " finished" : " just finished"}
          </p>
        ) : drawsRequest(turn) ? (
          <div className="ml-auto w-fit max-w-[85%] space-y-1">
            <PointChips points={turn.points} />
            {turn.files?.length ? (
              <ul
                data-files
                className="flex flex-wrap justify-end gap-1 text-xs text-muted-foreground"
              >
                {turn.files.map((file, at) => (
                  <li key={at} data-file className="rounded-md border px-2 py-1">
                    {file.name}
                  </li>
                ))}
              </ul>
            ) : null}
            {turn.user ? (
              <div data-user className="flex justify-end">
                <UserBubble>{turn.user}</UserBubble>
              </div>
            ) : null}
          </div>
        ) : null}
        {turn.parts.map((part, at) => {
          if (part.kind === "compaction")
            return (
              <div
                key={at}
                data-compaction
                role="separator"
                className="flex items-center gap-3 text-xs text-muted-foreground"
              >
                <span className="h-px flex-1 bg-border" />
                Context compacted
                <span className="h-px flex-1 bg-border" />
              </div>
            )
          if (part.kind === "text")
            return (
              <div key={at} data-text>
                {part.thought ? (
                  <p data-thought className="text-sm text-muted-foreground italic">
                    {part.thought}
                  </p>
                ) : null}
                {part.text ? <Markdown>{part.text}</Markdown> : null}
              </div>
            )
          if (part.kind === "steer")
            return (
              <div key={at} data-steer className="ml-auto w-fit max-w-[85%] text-right">
                <UserBubble>{part.text}</UserBubble>
              </div>
            )
          if (part.kind === "reminder") return <ReminderRow key={at} reminder={part} />
          // A question the agent asked, and a subagent it set to work, are drawn as what they are.
          const plain = part.calls.filter(
            (call) => call.name !== "clarify" && call.name !== DELEGATE,
          ).length
          return (
            <div key={at} className="space-y-3">
              {plain ? (
                <p data-tools className="text-sm text-muted-foreground">
                  {plain === 1 ? "1 tool call" : `${plain} tool calls`}
                </p>
              ) : null}
              {part.calls.flatMap(answered).map((line, index) => (
                <p key={index} data-answered className="rounded-md border px-3 py-2 text-sm">
                  {line}
                </p>
              ))}
              {byPart[at].map((card, index) => (
                <AgentCard key={index} card={card} onOpen={onOpen} />
              ))}
            </div>
          )
        })}
      </section>
    )
  },
  (a, b) =>
    a.turn === b.turn &&
    a.goals === b.goals &&
    a.onOpen === b.onOpen &&
    sameCards(a.cards, b.cards),
)

/** A child's own thread, read only: what it was asked and what it did. */
function ChildThread({ goal, rows, onClose }: { goal: string; rows: Row[]; onClose: () => void }) {
  const turns = useMemo(() => foldTurns(rows), [rows])
  return (
    <aside data-agent-thread className="space-y-3 rounded-md border p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-sm font-medium">{goal}</p>
        <button
          type="button"
          data-close-agent
          className="rounded-md border px-2 py-1 text-sm"
          onClick={onClose}
        >
          Close
        </button>
      </div>
      {turns.map((turn, at) => (
        <TurnView key={at} turn={turn} cards={[]} />
      ))}
    </aside>
  )
}

/** The agent's question: a choice answers it at once, unless several may be picked. */
function QuestionCard({
  waiting,
  onAnswer,
}: {
  waiting: Extract<Waiting, { kind: "question" }>
  onAnswer: (answer: string) => void
}) {
  const [picked, setPicked] = useState<string[]>([])
  const [typed, setTyped] = useState("")
  const tapToAnswer = waiting.choices.length > 0 && !waiting.multiSelect
  return (
    <section data-question className="space-y-3 rounded-md border p-3">
      <p data-question-text>{waiting.question}</p>
      {waiting.choices.length ? (
        <div className="flex flex-wrap gap-2">
          {waiting.choices.map((choice) => (
            <button
              key={choice}
              type="button"
              data-choice
              className="rounded-md border px-3 py-1"
              aria-pressed={picked.includes(choice)}
              onClick={() =>
                tapToAnswer
                  ? onAnswer(choice)
                  : setPicked((now) =>
                      now.includes(choice) ? now.filter((was) => was !== choice) : [...now, choice],
                    )
              }
            >
              {choice}
            </button>
          ))}
        </div>
      ) : (
        <input
          data-answer
          className="w-full rounded-md border px-3 py-1"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      )}
      {tapToAnswer ? null : (
        <button
          type="button"
          data-submit
          className="rounded-md bg-primary px-3 py-1 text-primary-foreground"
          onClick={() => onAnswer(waiting.choices.length ? clarifyWire(picked) : typed)}
        >
          Answer
        </button>
      )}
    </section>
  )
}

/** A command the agent cannot run until the user says it may. */
function ApprovalCard({
  waiting,
  onChoose,
}: {
  waiting: Extract<Waiting, { kind: "approval" }>
  onChoose: (choice: string) => void
}) {
  return (
    <section data-approval className="space-y-3 rounded-md border p-3">
      <code data-command className="block text-sm break-all">
        {waiting.command}
      </code>
      <div className="flex flex-wrap gap-2">
        {waiting.choices.map((choice) => (
          <button
            key={choice}
            type="button"
            data-approve={choice}
            className="rounded-md border px-3 py-1"
            onClick={() => onChoose(choice)}
          >
            {choice}
          </button>
        ))}
      </div>
    </section>
  )
}

/** Everything a thread's view draws; the page decides all of it and the view only lays it out. */
export interface ThreadViewProps {
  server: Connection
  session: string
  /** The chat this thread is, which is what a row's media is asked for by; none on the dev route. */
  chatId?: string
  turns: Turn[]
  /** The last turn is still being written, by this device or one the page follows. */
  streaming: boolean
  cards: Card[][]
  /** What each child was asked, by its id. */
  goals: Record<string, string>
  agents: Agent[]
  /**
   * Told the line this thread's own live row is showing, and the seed its rotating word is drawn
   * from, whenever they change — and nothing when the view goes. A screen whose bar sits over the
   * thread repeats the words there (ADR 0196); a view that draws no bar may ignore it.
   */
  onLine?: (line: ThreadLine | undefined) => void
  failure?: string
  /**
   * The host has not answered this page's first read, and it has not been found away. What the
   * device holds is drawn either way: a view shows a loader for it only over a thread it holds
   * nothing of, so a thread it does hold opens ready (ADR 0084).
   */
  firstReadOut: boolean
  /**
   * What this view draws where a thread with no turns draws its empty state: a build's run says it has
   * said nothing yet in place of the greeting a chat with nothing said wears. Absent, the thread draws
   * its own empty state, as every thread that names none has always drawn it.
   */
  noTurns?: ReactNode
  /**
   * What a screen marks in this thread — a build's visits, in the canvas lane — placed above the
   * message that followed each, in the order they happened. A view that draws turns rather than rows
   * leaves them out, so only the app's thread draws a mark.
   */
  marks?: readonly ChatMark[]
  /** The mark the reader asked to start at (its `at`): the thread opens scrolled to it, not its end. */
  focusMark?: number
  /**
   * Older pages of the transcript are being read (`reading`) or the last read failed (`failed`, and
   * `retry` reads on from there); absent once the chat is whole, so nothing is drawn for it then.
   */
  older?: { state: "reading" | "failed"; retry: () => void }
  /** The place the first turn holds in the thread, which older turns read later put below zero. */
  origin: number
  /** Offered where a compaction archived rows the reader hasn't asked for. */
  earlier?: { state: "idle" | "reading" | "failed"; load: () => void }
  queue?: { items: Queued[]; paused: boolean; act: (id: string, action: "remove" | "send") => void }
  /**
   * Messages a send could not get to the host, drawn at the end of the thread in the app's own
   * not-sent shape: sent again by the user's tap, or taken back (ADR 0071).
   */
  unsent?: { items: Unsent[]; retry: (id: string) => void; cancel: (id: string) => void }
  /** The child whose transcript a card opened. */
  child?: { goal: string; rows: Row[]; close: () => void }
  onOpenCard: (card: Card) => void
  /** The prompt the run is held up on, drawn where the composer goes. */
  waiting: ReactNode
  /**
   * The thread's last turn is still the host's to work, whether or not this page streams it, or its
   * run holds a prompt: a call in it that has no result yet is still running, and a question in it
   * is the one the run waits on rather than one that went unanswered.
   */
  inFlight: boolean
  composer: ReactNode
  /** What the turns this device watched cost, by the id of the row that opened each. */
  stats?: Record<string, MessageStats>
  /** The thinking this device watched for a turn, by the row that opened it (ADR 0038). */
  thinking?: Record<string, ReasoningRun[]>
  /** Sends a turn as the composer does, for what the view offers to send itself. */
  send: (text: string, attachments: Attachment[], how?: SendHow) => Promise<void>
}

/**
 * A send the caller knows more about than its text: the app's own retry of a failed turn (ADR 0112).
 */
export interface SendHow {
  retry?: boolean
}

interface SendOptions extends SendHow {
  resend?: Unsent
  at?: number
}

function HeldRow({
  chatId,
  marker,
  text,
  attachments,
  points = [],
  children,
}: {
  chatId?: string
  marker: "unsent" | "queued"
  text: string
  attachments: Attachment[]
  /** The elements the message points at, read off the marker lines under its words. */
  points?: CanvasPoint[]
  children: ReactNode
}) {
  const media = attachments.filter((file) => drawnCell(file.type, file.name) !== "file")
  const others = attachments.filter((file) => drawnCell(file.type, file.name) === "file")
  return (
    <div
      {...(marker === "unsent" ? { "data-unsent": true } : { "data-queued": true })}
      className="ml-auto w-fit max-w-[85%] space-y-1 text-right"
    >
      <PointChips points={points} />
      {media.length && chatId ? (
        <SentAttachments conversationId={chatId} attachments={media} dim />
      ) : null}
      {others.length || (media.length && !chatId) ? (
        <p data-held-files className="text-xs text-muted-foreground">
          {(chatId ? others : attachments).map((file) => file.name).join(", ")}
        </p>
      ) : null}
      {text ? (
        <div
          data-held-text
          className="rounded-2xl bg-muted px-4 py-2 text-left whitespace-pre-wrap opacity-60"
        >
          <Markdown tone="fill">{text}</Markdown>
        </div>
      ) : null}
      <div className="flex justify-end gap-3 text-xs text-muted-foreground">{children}</div>
    </div>
  )
}

/** chat-next's own markup: the dev route's, and the one its tests read. */
function PlainView({
  chatId,
  turns,
  cards,
  goals,
  failure,
  firstReadOut,
  older,
  origin,
  earlier,
  queue,
  unsent,
  child,
  onOpenCard,
  waiting,
  composer,
}: ThreadViewProps) {
  const heldNothing = !turns.length && !cards.length
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 p-4">
      {failure !== undefined && !unsent?.items.length ? <p role="alert">{failure}</p> : null}
      {firstReadOut && heldNothing ? (
        <p data-loading-fresh role="status" className="text-sm text-muted-foreground">
          {LOADING_ACTIVITY}
        </p>
      ) : null}
      {older ? (
        <p
          data-older={older.state}
          role="status"
          className="text-center text-sm text-muted-foreground"
        >
          {older.state === "reading" ? (
            "Loading earlier messages…"
          ) : (
            <button data-older-retry type="button" className="underline" onClick={older.retry}>
              Couldn't load earlier messages. Try again
            </button>
          )}
        </p>
      ) : null}
      {earlier ? (
        <button
          data-earlier
          type="button"
          disabled={earlier.state === "reading"}
          className="mx-auto block rounded-md border px-3 py-1 text-sm"
          onClick={earlier.load}
        >
          {earlier.state === "failed"
            ? "Couldn't load earlier messages. Try again"
            : "Earlier messages"}
        </button>
      ) : null}
      {turns.map((turn, at) => (
        <TurnView
          key={origin + at}
          turn={turn}
          cards={cards[at] ?? NO_CARDS}
          goals={goals}
          onOpen={onOpenCard}
        />
      ))}
      {unsent?.items.map((row) => {
        const held = heldParts(row)
        return (
          <HeldRow
            key={row.id}
            chatId={chatId}
            marker="unsent"
            text={held.text}
            attachments={row.attachments}
            points={held.points}
          >
            <MessageState kind="notSent" reason={failure}>
              <MessageStateActions
                send={{ label: "Retry" }}
                onSend={() => unsent.retry(row.id)}
                onRemove={() => unsent.cancel(row.id)}
              />
            </MessageState>
          </HeldRow>
        )
      })}
      {queue?.items.map((item) => {
        const held = messageParts(item.text)
        return (
          <HeldRow
            key={item.id}
            chatId={chatId}
            marker="queued"
            text={held.text}
            attachments={item.files.map((file, at): Attachment => ({
              id: `queued-${item.id}-${at}`,
              ...file,
              image: isPhoto(file.type),
            }))}
            points={held.points}
          >
            {/* A row the plugin has not answered yet has no item to act on: the marks wait for it. */}
            <MessageState kind="queued" reason={item.error} className="pt-1">
              {!item.pending && (
                <div className="flex w-full items-center justify-between gap-3">
                  <MessageStateRemove onClick={() => queue.act(item.id, "remove")} />
                  <MessageStateActions
                    send={queue.paused || item.error ? { label: "Send now" } : undefined}
                    onSend={() => queue.act(item.id, "send")}
                  />
                </div>
              )}
            </MessageState>
          </HeldRow>
        )
      })}
      {child ? <ChildThread goal={child.goal} rows={child.rows} onClose={child.close} /> : null}
      {waiting}
      {composer}
    </main>
  )
}

const AGENTS_COOLDOWN_MS = 60_000
/** How long the chat keeps its fast pace after the plugin took a message off the queue. */
const HANDOFF_MS = 10_000
/** A turn that has written nothing for this long is not waited on any more. */
const STALL_MS = 5 * 60_000
/** How many reads a held run's rows are worth: a wait writes nothing more, and one lands them. */
const WAIT_READ_TRIES = 4
/** A run this quiet while holding no prompt on the page may be waiting on one it never heard. */
const QUIET_RUN_MS = 1_500

/** What a prompt drawn by the app is handed: the wait, and how to answer it. */
/** How soon a read of the plugin's answers is made again while its count has yet to move, and how often. */
const GIVEN_RETRY_MS = 300
const GIVEN_TRIES = 6

/** How long the answered question holds the card's place while the host asks its call's next one. */
const BETWEEN_MS = 5_000

/**
 * The card's key: a question one call put among several keeps one card across its prompts, so the
 * next question slides in rather than the card being drawn again; anything else is its own prompt.
 */
function promptKey(waiting: Waiting, questions?: ClarifyQuestion[]): string {
  if (waiting.kind !== "question" || !questions || questions.length < 2) return waiting.promptId
  if (questionAt(questions, waiting.question) < 0) return waiting.promptId
  return `call:${questions.map((one) => one.question).join("\u0000")}`
}

export interface PromptProps {
  waiting: Waiting
  /** The questions of the call the wait came out of, where the thread has read them. */
  questions?: ClarifyQuestion[]
  /** Rejects when the host did not take the answer, so the card can say so. */
  answer: (value: string) => Promise<void>
  /** The tool the reply was running when it asked, where the host names none. */
  asker?: string
  /** `waiting` is answered and the call's next question is still to be asked: nothing is sent. */
  held?: boolean
  /**
   * The form this call's card already took, where it was drawn again after the host took its time —
   * or the chat was left and opened again, the form read back from the device.
   */
  taken?: TakenForm
  /** Where the card records the form it took — and that it took none, when a send was refused. */
  onTaken?: (taken: TakenForm | undefined) => void
  /**
   * Gives the plugin the call's answers, which it hands the host one prompt at a time whether or not
   * any app is open (`plugin/clarify_answers.py`); absent where this screen can't reach the host.
   */
  handOver?: (answers: HeldAnswer[]) => Promise<void>
  /** The plugin's account of the answers it was handed for this run. */
  readHanded?: (signal: AbortSignal) => Promise<HeldAnswers | undefined>
}

/** What a composer drawn by the app is handed to drive the thread with. */
export interface ComposerControls {
  /** Whether a turn is under way — one this device streams, or one the host lists for the session. */
  busy: boolean
  /** Rejects when nothing reached the host, so the composer can hand the message back. */
  send: (text: string, attachments: Attachment[]) => Promise<void>
  /** Hands a message sent mid-reply to the plugin's queue, to start once the reply is over. */
  queue: (text: string, attachments: Attachment[]) => Promise<void>
  /** Gives the running reply a message it reads after its current calls. */
  steer: (text: string, attachments: Attachment[]) => Promise<void>
  /** Whether this screen can steer a running reply at all — the other half, with `busy`, of the
   * field's offer. */
  canSteer: boolean
  /** How many of the session's subagents are still at work, which keep it Stop rather than Send. */
  subagents: number
  /** Ends the running reply and every subagent the session holds; false when the host took none of it. */
  stop: () => boolean | Promise<boolean>
  /** The run that Stop is for, so its acknowledgement ends when another run takes the button. */
  runId?: string
}

/** A message the new chat's surface hands the thread that opens: its words and the files it carried. */
/** How long a queued message's echo waits for the plugin's item to be drawn in its place. */
const ECHO_HOLD_MS = 5000

export interface Handover {
  /** Its own id, so a thread that mounts twice takes it once. */
  id: string
  text: string
  attachments: Attachment[]
  /**
   * The host was running a turn of this chat when the message was handed over (a share sent into a
   * busy chat): it waits in the queue, drawn at once, as a message sent mid-reply from the composer
   * does — a turn posted instead waits in Hermes's own line and shows nowhere until it starts.
   */
  queue?: boolean
}

interface ThreadOptions {
  /**
   * The chat this thread is, where the caller knows it: a row's media is asked for by it. A dev
   * route drawn by a session alone has none, and its held rows name their files instead.
   */
  chatId?: string
  /** Builds a turn as the app sends one; without it, the message is posted as plain text. */
  /** `at` is when the reader sent it, which a thread's first turn is stamped with. */
  prepareTurn?: (text: string, attachments: Attachment[], at?: number) => Promise<PreparedTurn>
  /** Queues a message on the plugin, as the app builds one; without it, nothing can be queued. It
   * answers the item the plugin took, as the queue route draws it. */
  queueTurn?: (text: string, attachments: Attachment[], on?: string) => Promise<Queued | undefined>
  /**
   * Whether every send of this thread is queued on the plugin rather than posted as a run: a
   * canvas whose requests are builds (ADR 0170) sends that way, because the queue is what hands a
   * request to the canvas's open build — or opens one — with the app closed too.
   */
  queueSends?: boolean
  /**
   * Steers the running reply through the plugin's queue; without it, nothing can be steered. Answers
   * whether the reply took it, which settles the part the thread drew at the press.
   */
  steerTurn?: (text: string, attachments: Attachment[]) => Promise<SteerAnswer>
  /**
   * Called once the thread has read the host (`opened`), each time a turn has ended (`turn`), and
   * when the page comes back to the foreground and has caught up (`returned`): where the app reads
   * again what the plugin holds for the chat beside its transcript.
   */
  onSettled?: (reason: "opened" | "turn" | "returned", thread: { turns: number }) => void
  /** Told whether the host can be reached, which is the chat header's word while it cannot. */
  onAway?: (away: boolean) => void
  /**
   * The line this thread's own live row is showing, and the seed its rotating word is drawn from —
   * said when it changes, and nothing when the thread goes. A screen with a bar over the thread
   * repeats the words there (ADR 0196), so a chat says one word in two places rather than two.
   */
  onLine?: (line: ThreadLine | undefined) => void
  /** The app's own composer; without it, a bare text box. */
  Composer?: ComponentType<{ controls: ComposerControls }>
  /** What draws the prompt a run is held up on; without it, chat-next's own bare cards. */
  Prompt?: ComponentType<PromptProps>
  /** What draws the thread; without it, chat-next's own plain markup. */
  View?: ComponentType<ThreadViewProps>
  pollMs?: number
  idleMs?: number
  stallMs?: number
  /** The device's database; a test gives each device its own (ADR 0110). */
  database?: SessionDb
  /** The host says a compaction took rows out of this chat: the only word on the archive (ADR 0058). */
  compacted?: boolean
  /** The record's summary rows: where the thread's dividers belong (`namesCompaction`). */
  summaries?: SummaryRows
}

/** The dev route: a session opened by `?server=&key=&session=`. */

/** `hostIdleAt` waiting for the thread's rows to say which tip the host's "no run" is about. */
const AT_NEXT_TIP = "next"

export function ChatNextPage(options: ThreadOptions) {
  const [params] = useSearchParams()
  return (
    <ChatNextThread
      {...options}
      server={params.get("server")}
      apiKey={params.get("key")}
      session={params.get("session")}
    />
  )
}

/**
 * A session read from the host and drawn. It works with the Hermes that shares a run's events
 * between every follower, which the plugin's manifest requires. `server` is the bot's base URL,
 * `/v1` or not.
 */
export function ChatNextThread({
  chatId,
  pollMs = CHAT_POLL_MS,
  idleMs = CHAT_IDLE_MS,
  stallMs = STALL_MS,
  database = db,
  compacted = false,
  server,
  apiKey: key,
  session,
  prepareTurn,
  queueTurn,
  queueSends = false,
  steerTurn,
  onSettled,
  onAway,
  onLine,
  Composer,
  Prompt,
  View = PlainView,
  summaries,
}: ThreadOptions & { server: string | null; apiKey: string | null; session: string | null }) {
  // The thread is drawn from the device's copy; the store is the only thing that writes it, and
  // says what the page is doing.
  const store = useMemo(() => storeFor(database, session ?? ""), [database, session])
  const doing = useSyncExternalStore(store.subscribe, store.doing)
  // What the host said about a write made from this screen, drawn above the composer: the Stop is
  // there, and a screen that turned to another session carries none of the last one's words.
  const refusal = useRefusal(session ?? undefined)
  const dispatch = useCallback((event: ThreadEvent) => void store.apply(event), [store])
  // The question just answered holds the card's place until the call's next one is asked; a host
  // that never asks it hands the place back to the composer after `BETWEEN_MS`.
  const asking = doing.waiting ?? doing.between
  useEffect(() => {
    if (!doing.between) return
    const lapse = setTimeout(() => dispatch({ type: "between-lapsed" }), BETWEEN_MS)
    return () => clearTimeout(lapse)
  }, [doing.between, dispatch])
  // The form a call's card took, held by the thread rather than the card or the page: a host asks
  // the call's next question when it is ready, and a chat left and opened again reads the form back
  // from the device — so the answers the reader gave ahead still go in, rather than one per visit
  // (`ThreadState.clarifyForm`, ADR 0174).
  // The card's own key, and the name the form is filed under: one call, one identity, so a form the
  // card took is never looked for under another name than the one it was stored with.
  const call = asking ? promptKey(asking, doing.questionSet) : undefined
  const heldForm = doing.clarifyForm
  // The call's form is the one filed under this key and asked by this run: a form an older run took,
  // still on the device while the reads catch up, never answers a later run's call.
  const takenForm =
    asking && heldForm && heldForm.key === call && heldForm.run === asking.run
      ? heldForm.taken
      : undefined
  // The reader's answers are the plugin's to give: the card has nothing more to ask of them, so the
  // composer takes its place, and the card comes back only where the plugin lets the answers go.
  const answersHeld = Boolean(takenForm?.handed)
  const rows = useLiveQuery(
    () => readRows(database, session ?? "", "live"),
    [database, session],
    NO_ROWS,
  )
  const held = useLiveQuery(() => database.sessionStates.get(session ?? ""), [database, session])
  const archived = useLiveQuery(
    () => (held?.archived ? readRows(database, session ?? "", "archive") : undefined),
    [database, session, held?.archived],
  )
  const [showReminders, setShowReminders] = useState(false)
  useEffect(() => {
    let here = true
    void getSettings().then((settings) => {
      if (!here) return
      const on = progressRemindersShown(settings)
      setShowReminders(on)
      void store.apply({ type: "reminders", on })
    })
    return () => {
      here = false
    }
  }, [store])
  // The store folds too; `apply` queues behind the load, so this outlives the state `loaded()` rebuilds.
  useEffect(() => {
    void store.apply({ type: "summaries", summaries }).catch(() => undefined)
  }, [store, summaries])
  const folded = useMemo(
    () => foldedOf(rows, { archived, partial: held?.partial, showReminders, summaries }),
    [rows, archived, held?.partial, showReminders, summaries],
  )
  const drawn = useRef<{ turns: Turn[]; origin: number }>({ turns: [], origin: 0 })
  const { turns, origin } = useMemo(() => {
    const next = shared(
      drawn.current.turns,
      turnsOf(
        folded,
        held?.live,
        doing.waiting,
        held?.answers,
        held?.failures,
        held?.steering,
        held?.started,
      ),
    )
    return (drawn.current = { turns: next, origin: originOf(drawn.current, next) })
  }, [
    folded,
    held?.live,
    doing.waiting,
    held?.answers,
    held?.failures,
    held?.steering,
    held?.started,
  ])
  const offersEarlier = compacted || seamIn(turns)
  const [draft, setDraft] = useState("")
  const [earlier, setEarlier] = useState<"idle" | "reading" | "failed" | "spent">("idle")
  // The older pages of the transcript, read one after another once the newest is drawn. A token is
  // handed to each run, and a run whose token is no longer the latest is stale and lands nothing.
  const [older, setOlder] = useState<"idle" | "reading" | "failed">("idle")
  const olderRun = useRef(0)
  const olderOn = useRef(false)
  const olderFailed = useRef(false)
  // Reads in a row that got no answer: what the header says, and how fast the page asks again.
  const [misses, setMisses] = useState(0)
  const away = misses > 0
  // Read from a ref so a read that is already out is not rebuilt by every miss.
  const awayNow = useRef(away)
  awayNow.current = away
  const ready = Boolean(server && key && session)
  // A read begun before a send or a joined run is stale and does not land. Reads of the transcript
  // run one at a time, and a request that comes while one is out waits for it and is answered by
  // one more read after it, so a read that takes longer than the poll interval still lands.
  const reads = useRef(0)
  const failureSaid = useRef<string>(undefined)
  const reading = useRef<Promise<void> | null>(null)
  const queued = useRef<{ final: boolean; whole: boolean } | null>(null)
  const alive = useRef(new AbortController())
  // A host without the plugin has no list of children; once it has said so it is not asked again
  // for a while.
  const noAgentsUntil = useRef(0)
  const noQueueUntil = useRef(0)
  // Settles once the page's first read of the transcript has landed (or failed): a run joined before
  // that would be replayed over a thread with no turn to put it in.
  const firstRows = useRef<{ promise: Promise<void>; resolve: () => void }>(null)
  /**
   * Any answer from the host takes the away words back: the transcript read, a run's events, the
   * plugin's account of what is live.
   */
  const landed = useCallback(() => {
    setMisses(0)
    failureSaid.current = undefined
  }, [])
  useEffect(() => {
    onAway?.(away)
  }, [away, onAway])
  // A page that goes takes its word with it: the route draws one header for whichever chat follows.
  useEffect(() => () => onAway?.(false), [onAway])

  /** Drops the older read in flight, if any: what it lands would go above rows it was not read for. */
  const stopOlder = useCallback(() => {
    olderRun.current++
    olderOn.current = false
    olderFailed.current = false
  }, [])

  /**
   * Reads the pages above the rows held, one at a time, until one comes back short: each lands above
   * what is drawn without moving it. A page that fails leaves the thread as it is and `retry` reads on
   * from there; nothing is retried by itself, so a host that cannot answer is not asked again at every
   * poll. `fresh` begins again after the rows held were replaced.
   */
  const readOlder = useCallback(
    async (fresh = false) => {
      if (!server || !key || !session || olderOn.current) return
      if (!fresh && olderFailed.current) return
      // One answer for "this run is over": the mount's cleanup aborts this signal. A poll that was
      // still out when the device closed would otherwise start a run of its own — it bumps the
      // counter itself, so the counter cannot say no — and write its pages for a screen nobody
      // shows. The signal is read again where each page is applied, for the same reason.
      const signal = alive.current.signal
      if (signal.aborted) return
      const mine = ++olderRun.current
      olderOn.current = true
      setOlder("reading")
      try {
        while (mine === olderRun.current && store.get().partial && !signal.aborted) {
          const page = await readPage(
            { server, key },
            session,
            nextOffset(store.get().rows),
            signal,
          )
          if (mine !== olderRun.current || signal.aborted) return
          const held = store.get().rows.length
          await store
            .apply(
              { type: "older", rows: page, last: isLast(page) },
              () => mine === olderRun.current && !signal.aborted,
            )
            .catch(() => undefined)
          // Rows written meanwhile can leave a page of rows already held: the offset is stale, and
          // asking again at once would ask for the same page, so it waits for the reader's retry.
          if (store.get().rows.length === held && store.get().partial)
            throw new Error("The older page held nothing new.")
        }
        if (mine === olderRun.current) setOlder("idle")
      } catch {
        if (mine === olderRun.current && !signal.aborted) {
          olderFailed.current = true
          setOlder("failed")
        }
      } finally {
        if (mine === olderRun.current) olderOn.current = false
      }
    },
    [server, key, session, store],
  )

  /**
   * Whether the timer's own reads ask for the children and the queue. Both are asked on every read
   * until the page says otherwise below, once it knows what the thread holds.
   */
  const wants = useRef({ agents: true, queue: true })
  // Whether this host keeps what its last failed run ended with (failures.py, ADR 0157). Asked until
  // the host answers "no": a plugin from before the route is what the answer saves a request on, and
  // the open's own read must not wait for it. Held in a ref, like `wants`: the answer landing must
  // not rebuild the read that asks, which would restart the page's timer and read the rows again.
  const keepsFailures = useRef(true)
  keepsFailures.current =
    usePluginFeature({ baseUrl: server ?? "", apiKey: key ?? "" }, "failed_turn_reason") !== "no"
  const catchUp = useCallback(
    async function read(final = false, whole = true): Promise<void> {
      if (!server || !key || !session) return
      if (reading.current) {
        queued.current = {
          final: final || Boolean(queued.current?.final),
          whole: whole || Boolean(queued.current?.whole),
        }
        return reading.current
      }
      const mine = reads.current
      reading.current = (async () => {
        try {
          // What the device holds decides how much is read, so it is in memory before a read begins.
          await store.loaded().catch(() => undefined)
          // A read on the page's own timer asks for the children and the queue only where something
          // says they may have moved (`wants`); every other read — the open, a return, the host's
          // word that the session moved, a turn's end — asks for both.
          const asking =
            (whole || wants.current.agents) &&
            !awayNow.current &&
            Date.now() >= noAgentsUntil.current
          const askingQueue =
            (whole || wants.current.queue) && !awayNow.current && Date.now() >= noQueueUntil.current
          // The children and the queue are asked beside the transcript and land when they answer, so
          // the thread is drawn as soon as its rows are, whichever read is the slowest.
          const listing = asking
            ? readAgents({ server, key }, session, alive.current.signal)
            : undefined
          const holding = askingQueue
            ? readQueue({ server, key }, session, alive.current.signal)
            : undefined
          // Why the last turn failed, where the host keeps it: a device that never watched the run
          // — this one opened later, or another — reads the reason rather than the notice the
          // transcript holds. Asked on the open and again after a turn, which is where one lands.
          const failing =
            whole && keepsFailures.current
              ? readSessionFailure({ server, key }, session, alive.current.signal)
              : undefined
          // A turn's end reads the whole transcript: rows older than the ones that join what is held
          // can only have changed then, and a read of the newest rows is the cheap one in between.
          const read = final
            ? await readTranscript({ server, key }, session, alive.current.signal).then((rows) => ({
                rows,
                more: false as boolean | undefined,
                joined: false,
              }))
            : await readNewest({ server, key }, session, alive.current.signal, store.get().rows)
          if (mine === reads.current) {
            landed()
            // Rows that replace the ones held make a page in flight for them stale.
            if (read.more !== undefined) stopOlder()
            // A write the device refuses leaves its copy behind, as it does for every event: the next
            // read writes it again.
            await store
              .apply({
                type: "transcript",
                rows: read.rows,
                final,
                more: read.more,
                joined: read.joined,
              })
              .catch(() => undefined)
            if (store.get().partial) void readOlder(read.more !== undefined)
            else setOlder("idle")
          }
          firstRows.current?.resolve()
          const [listed, queued, failed] = await Promise.all([listing, holding, failing])
          if (asking && !listed) noAgentsUntil.current = Date.now() + AGENTS_COOLDOWN_MS
          if (askingQueue && !queued) noQueueUntil.current = Date.now() + AGENTS_COOLDOWN_MS
          // What the last failed turn ended with is the host's record of a turn, not this read's
          // newest page: a read a later one superseded still says it, and the state decides whether
          // the turn it would explain is that one.
          if (failed) dispatch({ type: "host-failure", text: failed.text, at: failed.at })
          if (mine === reads.current) {
            if (listed) dispatch({ type: "agents", agents: listed })
            if (queued) dispatch({ type: "queue", ...queued })
          }
        } catch (error) {
          if (alive.current.signal.aborted || mine !== reads.current) return
          if (error instanceof HostAway) setMisses((missed) => missed + 1)
          else {
            // A failure the host answered is the host answering: only a read that got no answer at
            // all leaves the words up.
            setMisses(0)
            const said = error instanceof Error ? error.message : String(error)
            if (failureSaid.current !== said) tell.error(said)
            failureSaid.current = said
            dispatch({ type: "read-failed" })
          }
        } finally {
          firstRows.current?.resolve()
          reading.current = null
        }
      })()
      await reading.current
      const next = queued.current
      queued.current = null
      if (next) await read(next.final, next.whole)
    },
    [server, key, session, dispatch, store, stopOlder, readOlder, landed],
  )

  /** How many of the thread's turns the user asked, as the app counts a chat's turns. */
  const asked = useCallback(
    () => ({
      // While older pages are unread the turns drawn are only the newest: "at least this many".
      turns: store.get().partial ? Infinity : threadTurns(store.get()).filter(askedByUser).length,
    }),
    [store],
  )
  // Held in a ref, so a caller's new function each render never re-runs the reads that call it.
  const settled = useRef(onSettled)
  useEffect(() => {
    settled.current = onSettled
  })
  useEffect(() => {
    if (!ready) return
    alive.current = new AbortController()
    let resolve = () => {}
    firstRows.current = { promise: new Promise<void>((done) => (resolve = done)), resolve }
    void catchUp().then(() => settled.current?.("opened", asked()))
    // A device that was away missed what the others wrote; it asks again as it comes back — the
    // transcript first, then what the plugin holds beside it, which nothing else would read again
    // until a turn ended.
    const back = () => {
      if (document.visibilityState === "visible" && onlineNow())
        void catchUp().then(() => settled.current?.("returned", asked()))
    }
    document.addEventListener("visibilitychange", back)
    window.addEventListener("online", back)
    return () => {
      document.removeEventListener("visibilitychange", back)
      window.removeEventListener("online", back)
      alive.current.abort()
      stopOlder()
      setOlder("idle")
    }
  }, [catchUp, ready, asked, stopOlder])

  // A turn the host has not finished and this device is not streaming is followed, by its events
  // where the plugin names the run and by the transcript where it cannot.
  const last = turns.at(-1)
  // Where the thread's work has got to, by the calls each turn holds. A turn Hermes never marked
  // finished (a reply it wrote with no reason, one stopped or failed short) is followed only until
  // the host says no run is working it; the thread then draws it at rest until it moves on.
  // Counted from the thread's end and read off its last turn, so turns an older page adds above
  // leave it as it was.
  const tip = `${origin + turns.length}:${(last?.parts ?? [])
    .map((part) => (part.kind === "tools" ? part.calls.length : "t"))
    .join()}`
  const tipNow = useRef(tip)
  useEffect(() => {
    tipNow.current = tip
  })
  const [hostIdleAt, setHostIdleAt] = useState<string>()
  // The host's "no run" is answered beside the thread's first read, and the rows that read wrote
  // reach the page a beat later through the device's query: it is taken as the tip of the first
  // render that holds what the store does, and frozen there, so a turn that starts later still works.
  useEffect(() => {
    if (hostIdleAt === AT_NEXT_TIP && rows.length === store.get().rows.length) setHostIdleAt(tip)
  }, [hostIdleAt, tip, rows, store])
  // The last turn is not finished, and the host has not said it stopped working it.
  const turnWorking = Boolean(
    last && !last.done && !last.failed && hostIdleAt !== tip && hostIdleAt !== AT_NEXT_TIP,
  )
  const following = doing.status !== "loading" && !doing.running && turnWorking
  // A call with no result is running while the turn is, or while its run still holds a prompt.
  const inFlight = turnWorking || doing.waiting !== undefined
  // A turn that lands from the host — another device's, or a wake — settles the chat too.
  // What was settled when the page opened is the open's to read, not a turn's.
  const settledTurns = last?.done ? origin + turns.length : 0
  const seenSettled = useRef<number>(undefined)
  useEffect(() => {
    if (!ready || doing.status === "loading") return
    const seen = seenSettled.current
    seenSettled.current = settledTurns
    if (seen !== undefined && settledTurns && settledTurns !== seen)
      settled.current?.("turn", asked())
  }, [ready, doing.status, settledTurns, asked])
  // A child at work, or one that finished whose result the transcript does not hold yet, keeps the
  // chat read at the fast pace too: the card is to follow it and the wake turn is on its way.
  const listed = held?.agents
  const agents = listed ?? []
  const goals = useMemo(
    () => Object.fromEntries((listed ?? []).map((agent) => [agent.id, agent.goal])),
    [listed],
  )
  const delivered = useMemo(() => turns.flatMap((turn) => turn.delivered), [turns])
  const working = agents.some((agent) => agent.status === "running")
  const owed = agents.some((agent) => agent.status !== "running" && !delivered.includes(agent.id))
  // A delegation just dispatched has no child on the list yet; where the host lists children at
  // all, the list is read again until the child shows, whatever else the page is doing.
  const cards = useMemo(() => cardsOf(turns, listed ?? []), [turns, listed])
  const starting =
    listed !== undefined && cards.some((list) => list.some((card) => card.status === "starting"))
  // A message the plugin holds starts once the run before it ends, so the chat is read at the
  // fast pace until it has: the turn it opens is the next one to follow. The read that finds the
  // queue emptied can land before the transcript has that turn, so the pace holds until it does.
  const inQueue = held?.queue?.items.length ?? 0
  const [handedOff, setHandedOff] = useState(false)
  const before = useRef({ inQueue, turns: turns.length })
  useEffect(() => {
    const was = before.current
    before.current = { inQueue, turns: turns.length }
    if (inQueue < was.inQueue) setHandedOff(true)
    else if (turns.length > was.turns) setHandedOff(false)
  }, [inQueue, turns.length])
  useEffect(() => {
    if (!handedOff) return
    const timer = setTimeout(() => setHandedOff(false), HANDOFF_MS)
    return () => clearTimeout(timer)
  }, [handedOff])
  const hostBusy = useHostBusy(session ?? undefined)
  // A run this page is following is in flight whatever the plugin's poll says: a run waiting on a
  // prompt it has not been told about reports nothing running, and the page then slows to its idle
  // pace — a chat that only catches up when it is opened again.
  const [live, setLive] = useState(false)
  /**
   * The messages this page has sent into the plugin's queue and not yet had an item for, drawn at the
   * end of the thread where they will wait. They live here rather than in the thread's state because
   * they are this press's alone: a reload makes no post, so there is nothing to draw again (ADR 0173).
   */
  const [echoed, setEchoed] = useState<(Queued & { item?: string })[]>([])
  // An echo the plugin answered stands until the item it answered with is in the queue the thread
  // draws: the thread's state reaches the device a beat after the answer, and the row must not blink
  // out in between. One whose item never shows (started at once, or taken by another device) goes
  // after `ECHO_HOLD_MS`.
  const heldItems = held?.queue?.items
  useEffect(() => {
    if (!echoed.some((row) => row.item)) return
    const landed = new Set(heldItems?.map((item) => item.id))
    if (echoed.some((row) => row.item && landed.has(row.item)))
      setEchoed((rows) => rows.filter((row) => !row.item || !landed.has(row.item)))
    const timer = setTimeout(
      () => setEchoed((rows) => rows.filter((row) => !row.item)),
      ECHO_HOLD_MS,
    )
    return () => clearTimeout(timer)
  }, [echoed, heldItems])

  const busy =
    live || following || working || owed || starting || inQueue > 0 || handedOff || hostBusy
  // The children are worth asking for while one works, is owed its result or has yet to show, or the
  // queue while it holds a message or has just handed one over. A server that streams its changes
  // says when either moves (`onSessionMoved`), so only a chat on one that doesn't keeps asking on
  // every tick, as it always has.
  const streamed = useLive(server && key ? { baseUrl: server, apiKey: key } : undefined)
  // The chat on screen, so the shared poll's ended-run write leaves its clock to the thread's own
  // flush: this is the screen every callable chat opens on, and without the mark the poll would
  // write a clock past the reader's own.
  useEffect(() => (chatId ? watchChat(chatId) : undefined), [chatId])
  useEffect(() => {
    wants.current = {
      agents: !streamed || listed === undefined || working || owed || starting || hostBusy,
      queue: !streamed || held?.queue === undefined || inQueue > 0 || handedOff,
    }
  })
  // What the poll reads, held so a state object the reducer hands back new does not restart the
  // timer before it ever fires.
  const now = useRef({ busy, waiting: doing.waiting })
  now.current = { busy, waiting: doing.waiting }
  // When the run's stream last said anything, so a status read for a prompt it never carried costs
  // nothing while the stream is busy.
  const lastEvent = useRef(0)
  const progress = useRef({ shape: "", at: 0 })
  const shape = tip + agents.map((agent) => `${agent.id}${agent.status}`).join()
  useEffect(() => {
    progress.current = { shape, at: Date.now() }
  }, [shape])
  // One run's events at a time, whoever started it, and which run that is, for Stop.
  const streaming = useRef(false)
  const followingRun = useRef<string>(undefined)
  // The run last followed, so one the host still lists after its stream ended is not joined again.
  const lastRun = useRef<string>(undefined)
  // Runs the host proved gone: its listing names them until the plugin's sweep forgets them.
  const goneRuns = useRef(new Set<string>())
  // A run the host named while another was being followed, joined when that one's follow ends.
  const pendingRun = useRef<string>(undefined)
  // Held in a ref so the effects above `join` can ask for a join, and a new `join` never asks the
  // host again: opening the page is one read.
  const joining = useRef<(run: string) => Promise<void>>(undefined)
  // Asks the host which run it has on the session and joins it: the plugin starts runs (a wake turn)
  // that no catch-up of rows would ever name.
  const joinLive = useCallback(async () => {
    if (!server || !key || !session) return
    const { signal } = alive.current
    // A send this device made from a page the reader left is still on its way: its answer, not a host
    // that has yet to hear of the turn, says whether it went. A send that failed has said so itself.
    const sending = sendOf(session)
    if (sending) {
      const run = await sending
      if (signal.aborted) return
      store.takeResumed()
      if (run) void joining.current?.(run)
      return
    }
    // The host answered, whatever it said: a run to join, or that it has none.
    const answer = await readLiveRunOf({ baseUrl: server, apiKey: key }, session)
    if (answer !== undefined) landed()
    // No run on the session: a last turn the host never marked finished is drawn at rest now, rather
    // than followed until the paced read says so, which on a quiet page can be minutes.
    if (answer && !signal.aborted) void joining.current?.(answer)
    if (answer !== null) {
      // The host has a run for this session: whatever this device sent, it reached the host.
      store.takeResumed()
      return
    }
    await firstRows.current?.promise
    if (signal.aborted || streaming.current) return
    // The host has no run for this session, and its rows do not hold the turn this device sent — the
    // reader sent it and left, or the send never reached the host at all. The message didn't go, so it
    // reads as one that didn't: the words stay in the thread, marked not sent, with Retry and Cancel
    // (ADR 0071), and go with nothing. The turn is the one the device opened on, since a read of the
    // host's rows has taken the drawn one with it.
    const sent = store.takeResumed()
    // Whether the host's rows have moved since the chat opened. They have not, so nothing was written
    // for anything this device sent, whatever this page knows of a run — the words cannot say it, since
    // the same message may already be in the chat from an earlier turn.
    const opened = store.openedRows()
    const rows = store.get().rows
    const moved = rows.length !== opened.count || rows.at(-1)?.id !== opened.last
    if (sent?.sendId !== undefined && !moved)
      dispatch({
        type: "unsent",
        row: {
          id: sent.sendId,
          text: sent.user,
          at: sent.at ?? Date.now(),
          attachments: (sent.files ?? []).map((file, index) => ({
            id: `${sent.sendId}-${index}`,
            ...file,
          })),
        },
        error: NOT_TAKEN,
      })
    setHostIdleAt(AT_NEXT_TIP)
  }, [server, key, session, landed, dispatch, store])
  const follow = useCallback(
    async (run: string) => {
      if (!server || !key || !session) return
      streaming.current = true
      followingRun.current = run
      lastRun.current = run
      setLive(true)
      // A phone that slept can come back holding a connection that died without closing: the stream
      // is let go of as the app wakes, and read again from the host's own account of the run.
      const woken = new AbortController()
      const stopWaking = onWake(() => woken.abort())
      let letGo = false
      try {
        await followRun(
          { server, key },
          run,
          (event) => {
            lastEvent.current = Date.now()
            landed()
            // A call the host previewed as a count of commands is read from the transcript once it
            // ends, which is when its row is written; the stream never carries the command itself.
            const wording = event.event === "tool.completed" && wantsCommandWords(store.get())
            dispatch({ type: "run", event, at: Date.now() })
            if (wording) void catchUp()
          },
          AbortSignal.any([alive.current.signal, woken.signal]),
        )
      } catch (error) {
        if (alive.current.signal.aborted) return
        // A stream let go of — silent past the host's keepalive, held across a sleep, or a run the
        // host keeps no stream for — says nothing about the run: the transcript and the host's run
        // list do. Hermes drops a live run's transport minutes after nobody watches it and keeps its
        // status, so `run_not_found` here is a stream that is gone, not a run that ended.
        letGo =
          error instanceof RunStalled || woken.signal.aborted || error instanceof RunGone
        // A stream that died mid-read is not a page that failed, nor is a run the host has dropped.
        if (error instanceof RunGone) {
          // Once per run, and the only trace: the reader is told nothing.
          if (!goneRuns.current.has(run)) console.debug("[chat-next] the host dropped run", run)
          goneRuns.current.add(run)
        } else if (!letGo && !(error instanceof TypeError)) dispatch(failure(error))
      } finally {
        stopWaking()
        streaming.current = false
        if (followingRun.current === run) followingRun.current = undefined
        setLive(false)
        if (!letGo) dispatch({ type: "ended" })
      }
      // A stream let go of says nothing about the run, which may well be going still: the host is asked
      // afresh, and a run still going is joined again on the turn as it stands — its transcript holds
      // nothing yet of a round whose call is still running, so a read here would take the words of it
      // off the screen and the replay would type them out again (ADR 0233).
      if (letGo) {
        if (alive.current.signal.aborted) return
        if (lastRun.current === run) lastRun.current = undefined
        const going = await readLiveRunOf({ baseUrl: server, apiKey: key }, session, {
          join: false,
        }).catch(() => undefined)
        if (alive.current.signal.aborted) return
        if (going) return void joining.current?.(going)
        // Only the host's plain "nothing runs" ends the turn; a read that couldn't say leaves it be.
        if (going === undefined) return void joinLive()
        dispatch({ type: "ended" })
        await catchUp(true)
        return void joinLive()
      }
      // Whatever the stream said, the host's transcript is what the turn was.
      await catchUp(true)
      // A turn that finished settles the chat as it lands; one stopped or failed short never does.
      if (!threadTurns(store.get()).at(-1)?.done) settled.current?.("turn", asked())
      // A run that took over while this one was followed (a wake turn as the last one ends) is the
      // next to follow; nothing else would look for it until the host's status flipped.
      const next =
        pendingRun.current ?? knownLiveRun({ baseUrl: server, apiKey: key }, session)?.runId
      pendingRun.current = undefined
      if (next && next !== run && !alive.current.signal.aborted) void joining.current?.(next)
    },
    [server, key, session, catchUp, dispatch, store, asked, landed, joinLive],
  )
  const waitsAsking = useRef(new Map<string, Promise<Waiting | undefined>>())
  /** Asks a run what it waits on: a host never re-sends a prompt to a subscriber that came later. */
  const readWait = useCallback(
    (run: string, again = false): Promise<Waiting | undefined> => {
      if (!server || !key) return Promise.resolve(undefined)
      const asking = again ? undefined : waitsAsking.current.get(run)
      if (asking) return asking
      // Its own timeout, not the mount's signal: a remount must not cancel the only read that raises
      // the form.
      const once = (left: number): Promise<Waiting | undefined> =>
        readRun({ server, key }, run).then(
          (prompt) =>
            prompt ??
            (left > 1
              ? new Promise<undefined>((done) => setTimeout(done, PROMPT_RETRY_MS)).then(() =>
                  once(left - 1),
                )
              : undefined),
        )
      const started = once(3)
      waitsAsking.current.set(run, started)
      return started
        .then((prompt) => {
          if (prompt) dispatch({ type: "waiting", waiting: prompt })
          return prompt
        })
        .finally(() => {
          if (waitsAsking.current.get(run) === started) waitsAsking.current.delete(run)
        })
    },
    [server, key, dispatch],
  )

  // A prompt names one question; the call's row holds the rest, in a page the page already reads.
  const askedWord = doing.waiting?.kind === "question" ? doing.waiting.question : undefined
  const unread =
    askedWord && doing.waiting && questionAt(doing.questionSet ?? [], askedWord) < 0
      ? doing.waiting.promptId
      : undefined
  const readFor = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!unread || !server || !key || !session) return
    if (readFor.current === unread) return
    readFor.current = unread
    void catchUp()
  }, [unread, server, key, session, catchUp])

  /** A held run's rows: the prompt read for, the newest row then, and how many reads it has had. */
  const readInWait = useRef<{ prompt?: string; tip?: number; at: number; tries: number }>({
    at: 0,
    tries: 0,
  })

  // A server that streams its changes says when this session moved, so the timer below only has to
  // be a safety net while the stream is open.
  const streamOpen = useLive(server && key ? { baseUrl: server, apiKey: key } : undefined)
  useEffect(() => {
    if (!ready || !server || !key) return
    const mine = connectionKey({ baseUrl: server, apiKey: key })
    return onSessionMoved((heard, moved) => {
      if (heard !== mine || (moved && moved !== session) || streaming.current) return
      if (document.visibilityState !== "visible") return
      void catchUp().then(() => {
        if (!streaming.current) void joinLive()
      })
    })
  }, [ready, server, key, session, catchUp, joinLive])

  // An open chat is read now and then even when it looks finished, since another device may have
  // started a turn; a page nobody is looking at asks nothing. A turn still being written is joined
  // where the host can say which run it is, so its words are drawn as they come.
  useEffect(() => {
    if (!ready) return
    const timer = setInterval(
      async () => {
        // On screen and online, as `usePoll`'s timers read: an offline device cannot reach the host,
        // and the `online` listener above reads as it comes back.
        if (document.visibilityState !== "visible" || !onlineNow()) return
        const pending = pendingRun.current
        if (pending && !streaming.current) {
          pendingRun.current = undefined
          return void joining.current?.(pending)
        }
        // A followed run's stream is the read — but an away page has to reach its transcript read,
        // which is what takes the words back.
        if (streaming.current && !away) {
          const waiting = now.current.waiting
          if (starting && server && key && session)
            void readAgents({ server, key }, session, alive.current.signal).then(
              (listed) => listed && dispatch({ type: "agents", agents: listed }),
            )
          // A quiet run holding no prompt on this page may be waiting on one it never heard: a host
          // sends a prompt's request only to the subscribers it has at the time, so one raised while
          // the stream was being rejoined reaches nobody, and the page would sit on Waiting until the
          // chat was opened again. Ask the run's status; the reading set keeps a settled prompt off.
          if (now.current.busy && !waiting && followingRun.current && server && key)
            if (Date.now() - lastEvent.current > QUIET_RUN_MS)
              void readRun({ server, key }, followingRun.current).then(
                (prompt) => prompt && dispatch({ type: "waiting", waiting: prompt }),
              )
          // The rows are read when the wait is learned, and tried again — quietly, and only while no
          // read has landed — a few times over, since a wait can stand for hours and a link that
          // failed as the page opened is worth another try.
          const prompt = waiting?.promptId
          const tip = store.get().rows.at(-1)?.id
          const read = readInWait.current
          if (
            prompt &&
            heldOnPrompt(store.get()) &&
            read.tries < WAIT_READ_TRIES &&
            (read.prompt !== prompt || read.tip === tip) &&
            Date.now() - read.at > idleMs
          ) {
            readInWait.current = {
              prompt,
              tip,
              at: Date.now(),
              tries: (read.prompt === prompt ? read.tries : 0) + 1,
            }
            void catchUp()
          }
          return
        }
        // Subagents the host still runs, wake turns it owes, and a run held on the user's answer are
        // not a stall however quiet the thread is: the next turn, or the read that ends the wait, is
        // still owed one.
        if (
          busy &&
          !hostBusy &&
          !doing.waiting &&
          !away &&
          Date.now() - progress.current.at > stallMs
        )
          return
        const known =
          server && key && session
            ? knownLiveRun({ baseUrl: server, apiKey: key }, session)
            : undefined
        if (known && known.runId !== lastRun.current) return void joining.current?.(known.runId)
        if (following && server && key && session) {
          // Asked afresh: "no run" here is what stops the page following the turn.
          const run = await readLiveRunOf({ baseUrl: server, apiKey: key }, session, {
            join: false,
          })
          if (alive.current.signal.aborted) return
          // The answer is shared with every screen, this one's own join among them (`hostRunId`),
          // which may have taken the run while this read was coming back.
          if (streaming.current) return
          if (run && !goneRuns.current.has(run)) {
            streaming.current = true
            reads.current++
            dispatch({ type: "attach", run })
            readWait(run)
            return void follow(run)
          }
          streaming.current = false
          if (run === null) {
            const joined = lastRun.current ?? store.get().run
            if (joined) dispatch({ type: "gone", run: joined })
            setHostIdleAt(tipNow.current)
          }
        }
        void catchUp(false, false)
      },
      readPace({ busy, misses, streamOpen }, { pollMs, idleMs, safetyMs: SAFETY_MS }),
    )
    return () => clearInterval(timer)
  }, [
    ready,
    following,
    busy,
    away,
    misses,
    starting,
    catchUp,
    follow,
    dispatch,
    readWait,
    server,
    key,
    session,
    pollMs,
    idleMs,
    stallMs,
    streamOpen,
    hostBusy,
  ])

  // A run the host says is working is joined at once, whatever the transcript's last turn looks like:
  // the host writes a turn's rows only after its first tool round, so the transcript alone would
  // leave the page unaware of it for that while. The shared poll the app's lists read says it for
  // free, and one read beside the first catch-up covers a page with no bot of its own (the dev route).
  const join = useCallback(
    async (run: string) => {
      const signal = alive.current.signal
      if (lastRun.current === run || goneRuns.current.has(run)) return
      if (streaming.current) {
        pendingRun.current = run
        return
      }
      // What the run waits on is asked for beside the first read of the thread: the prompt is the
      // form in the composer, which the thread's own rows are not needed for.
      readWait(run)
      await firstRows.current?.promise
      if (signal.aborted || lastRun.current === run) return
      if (streaming.current) {
        pendingRun.current = run
        return
      }
      reads.current++
      dispatch({ type: "attach", run })
      void follow(run)
    },
    [follow, dispatch, readWait],
  )
  // Keyed by the run, not its status: one run handing over to the next leaves the status as it was.
  const hostRunId = useLiveRunId(
    server && key ? { baseUrl: server, apiKey: key } : undefined,
    session ?? undefined,
  )
  // The run this chat is on, as Stop and the composer's acknowledgement both name it: the one this
  // page follows, else the one the host lists — the press reaches it either way (ADR 0085).
  const currentRun = followingRun.current ?? hostRunId
  // A steer stands in the thread until its row lands or its run ends (`ThreadState.steering`); a run
  // that ended out of this page's sight is the host's to say, and only its plain "nothing runs" — never
  // a poll that has yet to answer — lets the steers go.
  const steersHeld = Boolean(held?.steering?.length)
  useEffect(() => {
    if (!steersHeld || hostRunId || doing.running || !server || !key || !session) return
    let here = true
    void readLiveRunOf({ baseUrl: server, apiKey: key }, session, { join: false })
      .then((run) => {
        if (here && run === null && !followingRun.current && !streaming.current)
          dispatch({ type: "steers-lapsed" })
      })
      .catch(quietly("Reading a session's run"))
    return () => {
      here = false
    }
  }, [steersHeld, hostRunId, doing.running, server, key, session, dispatch])
  useEffect(() => {
    if (!ready || !hostRunId || !server || !key || !session) return
    join(hostRunId)
  }, [ready, hostRunId, server, key, session, join])
  useEffect(() => {
    joining.current = join
  })
  useEffect(() => {
    if (!ready || !server || !key || !session) return
    void joinLive()
  }, [ready, server, key, session, joinLive])

  // A card opened shows its child's own transcript, read again as the child's state moves.
  const [opened, setOpened] = useState<{ id: string; goal: string }>()
  // The rows are kept with the child they belong to, so a card opened after another never shows the
  // first one's thread while its own is being read.
  const [openedRows, setOpenedRows] = useState<{ id: string; rows: Row[] }>()
  const openedStatus = agents.find((agent) => agent.id === opened?.id)?.status
  useEffect(() => {
    if (!opened || !server || !key) return
    let current = true
    readTranscript({ server, key }, opened.id).then(
      (rows) => current && setOpenedRows({ id: opened.id, rows }),
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [opened, openedStatus, server, key])
  const open = useCallback(
    (card: Card) => card.agent && setOpened({ id: card.agent.id, goal: card.goal }),
    [],
  )

  /**
   * Puts the form up after the host refused a send — the joined run, or the one the plugin names —
   * and says whether the run really was holding a prompt.
   */
  async function askWait(): Promise<boolean> {
    const named =
      lastRun.current ??
      (server && key && session ? await readLiveRun({ server, key }, session) : undefined)
    if (!named) return false
    const prompt = await readWait(named, true)
    if (named !== lastRun.current) void join(named)
    return prompt !== undefined
  }

  /**
   * Sends a message as a turn. A send that does not reach the host keeps the message in the thread,
   * in the app's not-sent shape, with the files it was sent with — `resend` is the row it is, sent
   * again — so the words never go back to the field and nothing has to be typed twice (ADR 0071).
   */
  async function sendTurn(
    text: string,
    attachments: Attachment[] = [],
    { resend, at: sentAt, retry = false }: SendOptions = {},
  ) {
    const words = text.trim()
    if ((!words && !attachments.length) || !server || !key || !session) return
    // The thread as it stood before this turn: a turn can only be divided from the one above it, so
    // what that turn ran is the question the host's record answers (see `askForModel`).
    const opening = turns
    // A canvas whose requests are builds queues every send: the queue is what hands a request to
    // the canvas's open build, or opens one, and the row is drawn from the queue's own read — as a
    // send made while a reply runs already is (ADR 0170). Nothing is posted to the canvas's own
    // session, where a run would write a version the way it did before builds.
    if (queueSends && !resend) {
      reads.current++
      await queueMessage(words, attachments)
      return
    }
    // The request as the thread keeps it: the words, the files, the retry and the points — so a
    // message that names elements of a canvas's page draws those chips at once, not once it lands.
    const asked = requestOf(words)
    const at = resend?.at ?? sentAt ?? Date.now()
    // The message's own id is the run's idempotency key too, so a send that timed out but reached
    // the host is answered by the run it started rather than run a second time.
    const id = resend?.id ?? randomId()
    reads.current++
    streaming.current = true
    const drawn = {
      type: "sent" as const,
      send: id,
      user: asked.user,
      ...(retry ? { retry: true } : {}),
      ...(asked.points?.length ? { points: asked.points } : {}),
      at,
      files: attachments.length ? attachments.map(sentFileOf) : (asked.files ?? []),
    }
    // A fresh send is drawn in the flow the moment it goes, as the thread has always drawn it; a
    // message sent again from its row keeps the row until the host takes it, so a retry that fails
    // again leaves it exactly where it was (ADR 0071).
    if (!resend) dispatch(drawn)
    // The send outlives the page: a reader who leaves while it is on its way still sends it, and what
    // the host answers lands in the chat's store, the one a page that opens it again reads (ADR 0233).
    const here = alive.current.signal
    const thread = (event: ThreadEvent) => void storeFor(database, session).apply(event)
    const settle = startSend(session)
    let prepared: PreparedTurn | undefined
    let saved: SentFile[] = []
    let run: string
    let model: string | undefined
    try {
      prepared = prepareTurn ? await prepareTurn(words, attachments, at) : undefined
      model = prepared?.model
      saved = prepared?.sent.map(sentFileOf) ?? []
      if (!resend && saved.length) thread({ type: "saved", send: id, files: saved })
      // Where the turn above this one is one nothing on this device names, the host's record for it is
      // asked for as the turn opens, so a switch shows while it runs (ADR 0010).
      void askForModel(opening).catch(quietly("Reading a chat's context"))
      const posting = { timeoutMs: sendTimeoutMs(away, READ_TIMEOUT_MS) }
      run = prepared
        ? await postRun({ server, key }, prepared.body, id, posting)
        : await startRun({ server, key }, session, words, id, posting)
    } catch (error) {
      streaming.current = false
      prepared?.settled(false)
      settle()
      // A run held on a prompt takes no new turn, and the form is what answers it: asking also puts
      // the form up, for a page that had not read the wait when the send went out.
      if (error instanceof HostRefused && !here.aborted && (await askWait())) {
        thread({
          type: "unsent",
          row: { id, text: words, at, attachments },
          error: WAITING_ON_ANSWER,
        })
        return
      }
      // Why it didn't go is said where the reader is: the thread's own notice, which stands until the
      // next send clears it, rather than a line at the foot of a scroller that a long chat has already
      // scrolled past (ADR 0071). The row keeps the message and the "Not sent" mark, and the words go
      // with it: the host's own where it gave them, and what is known where a send got no answer at
      // all (the reads still land, so this is not "away"). The files go as the host saved them where
      // it already had them, so sending it again uploads nothing twice.
      const said =
        error instanceof HostAway
          ? NOT_TAKEN
          : error instanceof Error
            ? error.message
            : String(error)
      thread({
        type: "unsent",
        row: { id, text: words, at, attachments: prepared?.sent ?? attachments },
        error: said,
      })
      return
    }
    settle(run)
    // The host has taken it: only now does the row leave, and the turn the thread follows draws the
    // message in its place.
    if (resend)
      thread({
        ...drawn,
        ...(saved.length ? { files: saved } : {}),
        replaces: resend.id,
      })
    prepared?.settled(true)
    // The model this device sent the turn with, once its turn is the one the thread draws: a send that
    // was made again keeps its row until the host takes it, so its turn is only drawn here (ADR 0010).
    if (model) thread({ type: "model", send: id, model })
    // A page the reader left follows nothing: the one that opens the chat again joins the run.
    if (!here.aborted) void follow(run)
  }

  /**
   * Asks the host for the chat's model record as a turn opens, where the thread's last turn is one
   * this device can't name — `unknownLastTurn`, the rule the current screen sends by, and only a bot
   * with a key has a session on the host to read. A divider names the turn above the one that opens,
   * so the thread's last turn is the only one the rule reads (ADR 0010).
   */
  async function askForModel(thread: Turn[]) {
    const last = thread.at(-1)
    if (!chatId || !key || !last) return
    const chat = await db.conversations.get(chatId)
    if (!chat) return
    const messages = messagesOf(chatId, [last], {
      streaming: doing.running || following,
      inFlight,
      stats: held?.stats,
      thinking: held?.thinking,
    })
    if (unknownLastTurn(messages, chat.modelChanges)) await refreshContext(chatId)
  }

  async function send() {
    const text = draft
    setDraft("")
    await sendTurn(text)
  }

  // A message the new chat's surface handed over: the thread that opens sends it as its first turn,
  // so the row drawn is this thread's own (ADR 0111). Taken once, and the address forgets it — all of
  // it but the lane the press came from, which is what keeps Home's tree beside the thread (ADR 0236).
  const navigate = useNavigate()
  const location = useLocation()
  const handed = (location.state as { handover?: Handover } | null)?.handover
  const takenBy = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!handed || takenBy.current === handed.id) return
    takenBy.current = handed.id
    const { text, attachments } = handed
    // A queue that refuses it still leaves a send, which Hermes holds behind the running turn.
    if (handed.queue && queueTurn)
      void queueMessage(text, attachments).catch(() => sendTurn(text, attachments))
    else void sendTurn(text, attachments)
    navigate(".", { replace: true, state: { quiet: true, ...laneState(location.state) } })
  })

  function retryUnsent(id: string) {
    const row = store.get().unsent?.find((one) => one.id === id)
    if (row) void sendTurn(row.text, row.attachments, { resend: row })
  }

  const latestHeld = useRef(retryUnsent)
  useEffect(() => {
    latestHeld.current = retryUnsent
  })
  const heldActions = useMemo(
    () => ({
      retry: (id: string) => latestHeld.current(id),
      cancel: (id: string) => void dispatch({ type: "cancelled", id }),
    }),
    [dispatch],
  )
  const unsentView = useMemo(
    () =>
      held?.unsent?.length
        ? { items: held.unsent, retry: heldActions.retry, cancel: heldActions.cancel }
        : undefined,
    [held?.unsent, heldActions],
  )

  async function queueMessage(text: string, attachments: Attachment[]) {
    if (!queueTurn) throw new Error("This bot can't hold a message until the reply is over.")
    // The row stands at the press, as a send's and a steer's do (ADR 0071, ADR 0163): the plugin is
    // one round trip away at best and answers late while the host is busy in a tool call, and the
    // composer has already cleared. Until it answers, the row is this device's own and carries no
    // action, since there is no item of the plugin's behind it.
    const send = randomId()
    setEchoed((rows) => [
      ...rows,
      { id: send, text, files: attachments.map(sentFileOf), pending: true },
    ])
    try {
      // The session the item is filed under is the one this thread is drawn from: the canvas chat's
      // own, or the build's where one is running, which is where the queue has to hold it.
      const item = await queueTurn(text, attachments, session ?? undefined)
      if (item) {
        // A read of the queue already on its way was asked before the plugin held the item, and
        // would take the row back out as it lands.
        reads.current++
        dispatch({ type: "queue-item", item })
        // The row is the plugin's own from here: the echo stands until that item is drawn.
        setEchoed((rows) => rows.map((row) => (row.id === send ? { ...row, item: item.id } : row)))
      } else setEchoed((rows) => rows.filter((row) => row.id !== send))
      void catchUp()
    } catch (error) {
      // A refusal hands the words back to the field, where the composer draws its own notice.
      setEchoed((rows) => rows.filter((row) => row.id !== send))
      throw error
    }
  }

  async function steerMessage(text: string, attachments: Attachment[]) {
    if (!steerTurn) throw new Error("This reply can't be steered.")
    // The message stands in the reply the moment it goes, with the files it carries: the queue post,
    // the steer and the save of those files are all round trips, and the reader's own words are not
    // something to wait for. The host's answer then settles that part — with the files as it saved
    // them, each naming a path the agent can open — or takes it back out, since the queue draws a
    // steer it never took. Whether there is a reply to draw on at all is `withSteer`'s own rule.
    const send = randomId()
    dispatch({
      type: "steer-drawn",
      send,
      text,
      ...(attachments.length ? { files: attachments.map(sentFileOf) } : {}),
    })
    let answer: SteerAnswer
    try {
      answer = await steerTurn(text, attachments)
    } catch (error) {
      dispatch({ type: "unsteered", send })
      throw error
    }
    if (answer.took) dispatch({ type: "steer-settled", send, files: answer.files })
    else dispatch({ type: "unsteered", send })
    void catchUp()
  }

  function onQueued(id: string, action: "remove" | "send") {
    if (!server || !key || !session) return
    actOnQueued({ server, key }, session, id, action).then(
      () => void catchUp(),
      (error) => dispatch(failure(error)),
    )
  }

  // The plugin holds a call's answers and gives each to the host as its prompt opens, so the answers
  // given ahead go in whether or not this page is open (`plugin/clarify_answers.py`).
  const pluginHoldsAnswers = usePluginFeatureOn(
    { baseUrl: server ?? "", apiKey: key ?? "" },
    "clarify_answers",
  )
  // The answers the plugin gave go onto their call as they go in: the run's stream completes a
  // clarify with no result, so without them the thread's card would read "No answer" until the
  // transcript's row lands. Read whenever the prompt the page draws moves — the plugin answers each
  // as it opens — and again a moment later where the plugin's count has yet to catch up.
  const handedRun =
    pluginHoldsAnswers && server && key && doing.clarifyForm?.taken.handed
      ? doing.clarifyForm.run
      : undefined
  const promptNow = doing.waiting?.promptId ?? doing.between?.promptId
  // One read of the plugin's account, whichever asks for it: what it says was given goes onto the
  // call, and the reducer takes only the answers it has not written yet.
  const givenSeen = useRef<{ run: string; count: number }>(undefined)
  const readGiven = useCallback(
    async (run: string, signal: AbortSignal) => {
      if (!server || !key) return undefined
      const account = await readHeldAnswers({ server, key }, run, signal)
      if (account?.given.length && !signal.aborted) {
        const seen = givenSeen.current?.run === run ? givenSeen.current.count : 0
        givenSeen.current = { run, count: Math.max(seen, account.given.length) }
        if (account.hold)
          dispatch({ type: "handed-given", hold: account.hold, given: account.given })
      }
      return account
    },
    [server, key, dispatch],
  )
  useEffect(() => {
    if (!handedRun) return
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    // The burst ends on the first read that shows an answer more than the last one did.
    const seen = givenSeen.current?.run === handedRun ? givenSeen.current.count : 0
    const read = async (tries: number) => {
      const account = await readGiven(handedRun, abort.signal)
      if (abort.signal.aborted || (account?.given.length ?? 0) > seen) return
      if (account?.state !== "sending" || tries <= 0) return
      timer = setTimeout(() => void read(tries - 1), GIVEN_RETRY_MS)
    }
    void read(GIVEN_TRIES)
    return () => {
      abort.abort()
      clearTimeout(timer)
    }
  }, [handedRun, promptNow, readGiven])
  const hostStopsAll = usePluginFeatureOn(
    { baseUrl: server ?? "", apiKey: key ?? "" },
    "subagents_stop_all",
  )
  // How many of the session's children are at work: the host's own count from the shared poll, and
  // the rows this page has read — a child is at work if either says so, since either read can be the
  // one that is behind (the press that missed one is the double press ADR 0085 closes).
  const listedSubagents = agents.filter((agent) => agent.status === "running").length
  const hostSubagents = useLiveSubagents()[session ?? ""] ?? 0
  const subagents = Math.max(listedSubagents, hostSubagents)
  /**
   * The session's Stop: the run it is drawn for, and every subagent it holds, whichever turn began
   * them. Answers whether the host took any of it, which is what the composer's acknowledgement
   * stands on (ADR 0085).
   */
  async function stop(): Promise<boolean> {
    if (!server || !key) return false
    const run = currentRun
    // Each half's answer is kept, and the screen is told once when both have settled: a stop that
    // landed clears the words a refusal left standing, while a half the host refused keeps them.
    const answers: Attempted[] = []
    const stops: Promise<boolean>[] = []
    if (run)
      stops.push(
        (async () => {
          const answer = await attempt("stop the run", () => stopRun({ server, key }, run))
          // A run the host no longer holds has already stopped, so there is nothing to refuse: the
          // failure is read for the error it carries rather than a flag kept beside the call.
          if (!answer.ok && answer.caught instanceof RunGone) {
            answers.push({ ok: true })
            return false
          }
          // A refused stop leaves the run where it was, so it is not a turn that failed: the run is
          // read again now, and the button says Stop for it rather than waiting for a poll.
          if (!answer.ok) void joinLive()
          answers.push(answer)
          return answer.ok
        })(),
      )
    // Passed on whether or not this device read a child: `stopSubagents` decides what is worth a
    // request (lib/agents.ts).
    if (session)
      stops.push(
        (async () => {
          let took = false
          const answer = await attempt("stop the subagents", async () => {
            const stopped = await stopSubagents(
              { baseUrl: server, apiKey: key },
              session,
              agents.map(delegated),
              { stopAll: hostStopsAll },
            )
            took = stopped.rows.some((row) => row.stopped)
          })
          answers.push(answer)
          return answer.ok && took
        })(),
      )
    const took = (await Promise.all(stops)).some(Boolean)
    // One answer for the stop the reader pressed: the refusal where either half was refused, and the
    // landing — which clears — where both were not.
    refusal.refuse(answers.find((answer) => !answer.ok) ?? { ok: true })
    return took
  }

  // An answer that fails is said so; one that lands takes the card away at once, and the host's
  // `*.settled` event follows. A question's answer is written onto its call here, since the
  // served turn's `tool.completed` carries no result: the thread reads the answer straight away
  // rather than "No answer" until the transcript's row lands.
  async function answer(waiting: Waiting, value: string, { rethrow = false } = {}) {
    if (!server || !key) return
    try {
      await respond({ server, key }, waiting, value)
      dispatch({
        type: "answered",
        promptId: waiting.promptId,
        ...(waiting.kind === "question"
          ? {
              answer: {
                question: waiting.question,
                choicesOffered: waiting.choices.length ? waiting.choices : null,
                value: clarifyUnwire(value, waiting.multiSelect),
              },
            }
          : {}),
      })
      // The device that answered is skipped by the account's own clear fan-out
      // (`plugin/push.py`), so this page settles the charm itself: the record this session raised
      // goes now the run is moving again. Asked after the card, and never awaited — a radio must
      // not hold an answer on screen.
      clearCharm(session)
    } catch (error) {
      if (error instanceof RunGone) void catchUp(true)
      // The app's own cards say a refusal where the reader is, and take their form back on it.
      else if (rethrow) throw error
      else dispatch(failure(error))
    }
  }

  function retry() {
    olderFailed.current = false
    void readOlder()
  }

  /** Asks for the rows a compaction took out of the transcript; the next read folds them in. */
  async function loadEarlier() {
    if (!server || !key || !session) return
    setEarlier("reading")
    try {
      const rows = await readTranscript({ server, key }, session, alive.current.signal, true)
      // Nothing above the window is the host's answer too: the offer has no more to give, and
      // recording an empty read as the archive would hide it behind a flag saying one loaded.
      if (!rows.length) return setEarlier("spent")
      dispatch({ type: "earlier", rows })
      setEarlier("idle")
      await catchUp()
    } catch {
      if (!alive.current.signal.aborted) setEarlier("failed")
    }
  }

  if (!server || !key || !session)
    return <p className="p-4 text-sm">Open with ?server=&key=&session=</p>

  const asker = turns
    .at(-1)
    ?.parts.findLast((part) => part.kind === "tools")
    ?.calls.at(-1)?.name
  const waitingCard =
    asking && Prompt ? (
      <Prompt
        key={call}
        waiting={asking}
        questions={doing.questionSet}
        asker={asker}
        held={!doing.waiting}
        taken={takenForm}
        onTaken={(taken) => {
          if (call) dispatch({ type: "clarify-form", key: call, taken })
        }}
        answer={async (value) => {
          if (!doing.waiting) return
          await answer(doing.waiting, value, { rethrow: true })
        }}
        {...(pluginHoldsAnswers
          ? {
              handOver: async (answers: HeldAnswer[]) => {
                const hold = await holdAnswers({ server, key }, asking.run, answers)
                if (call) dispatch({ type: "clarify-hold", run: asking.run, key: call, hold })
              },
              readHanded: (signal: AbortSignal) => readGiven(asking.run, signal),
            }
          : {})}
      />
    ) : doing.waiting?.kind === "question" ? (
      <QuestionCard
        key={doing.waiting.promptId}
        waiting={doing.waiting}
        onAnswer={(value) => void answer(doing.waiting as Waiting, value)}
      />
    ) : doing.waiting?.kind === "approval" ? (
      <ApprovalCard
        key={doing.waiting.promptId}
        waiting={doing.waiting}
        onChoose={(choice) => void answer(doing.waiting as Waiting, choice)}
      />
    ) : null
  const composer = (
    <div className="flex flex-col gap-2">
      {/* The Stop stands in the composer, so what the host said about a refused one is read here. */}
      <Refusal hold={refusal} />
      {Composer ? (
        <Composer
          controls={{
            // A run the host works that this page has not joined yet is a turn running all the same.
            // The plugin naming a run makes a send wait; the thread's rows queue on nothing.
            busy: doing.running || Boolean(hostRunId && !last?.done && !last?.failed),
            send: sendTurn,
            queue: queueMessage,
            steer: steerMessage,
            // What this screen can do, never what is running: `busy` above is the liveness half.
            canSteer: Boolean(steerTurn),
            subagents,
            stop,
            runId: currentRun,
          }}
        />
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
        >
          <textarea
            data-composer
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            className="min-h-10 flex-1 rounded-md border bg-background px-3 py-2"
          />
          <button
            data-send
            type="submit"
            className="rounded-md bg-primary px-4 text-primary-foreground"
          >
            Send
          </button>
        </form>
      )}
    </div>
  )

  return (
    <ThreadRefusal.Provider value={refusal}>
      <View
        server={{ server, key }}
        session={session}
        {...(chatId ? { chatId } : {})}
        turns={turns}
        streaming={doing.running || following}
        cards={cards}
        goals={goals}
        agents={agents}
        onLine={onLine}
        // A refusal's reason is the chat's own error: said above the thread until the next send clears
        // it, never repeated under the row it kept (that row says "Not sent" alone, ADR 0071).
        failure={doing.error}
        firstReadOut={doing.status === "loading" && !away}
        older={older === "idle" ? undefined : { state: older, retry }}
        origin={origin}
        earlier={
          !held?.archived && offersEarlier && earlier !== "spent"
            ? { state: earlier, load: () => void loadEarlier() }
            : undefined
        }
        queue={
          held?.queue?.items.length || echoed.length
            ? {
                items: [
                  ...(held?.queue?.items ?? []),
                  ...echoed.filter(
                    (row) => !row.item || !held?.queue?.items.some((one) => one.id === row.item),
                  ),
                ],
                paused: held?.queue?.paused ?? false,
                act: onQueued,
              }
            : undefined
        }
        unsent={unsentView}
        child={
          opened && openedRows?.id === opened.id
            ? { goal: opened.goal, rows: openedRows.rows, close: () => setOpened(undefined) }
            : undefined
        }
        onOpenCard={open}
        waiting={answersHeld ? undefined : waitingCard}
        inFlight={inFlight}
        composer={
          answersHeld ? (
            <>
              {/* The card keeps its place in the tree, out of sight: it is what hears the plugin let
                  the answers go, and comes back on the asked page saying why. */}
              <div hidden>{waitingCard}</div>
              {composer}
            </>
          ) : (
            composer
          )
        }
        stats={held?.stats}
        thinking={held?.thinking}
        send={sendTurn}
      />
    </ThreadRefusal.Provider>
  )
}
