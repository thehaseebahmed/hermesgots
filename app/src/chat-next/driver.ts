/**
 * One bot's chat, talking to its host: reads the newest page of the transcript, joins a run that is
 * still going, sends a message as a run and follows its events, stops it, and asks a failed one
 * again. The protocol and the thread's state live in `api.ts` and `state.ts`; this is the lean
 * loop around them the app draws from. Nothing here is React: a screen subscribes.
 */
import { createChat, mainChat, touchChat } from "@/lib/chats"
import { sameSummaryRows, summaryRowsOf } from "@/lib/compaction-seam"
import { equal } from "@/lib/equal"
import { hostLabel } from "@/lib/host-url"
import { ensureWorkspace, keepWorkspace } from "@/lib/session-host"
import { modeOf, PLAN_HINT, startReposOf } from "@/lib/session-work"
import { markChat, syncChats } from "@/lib/chat-sync"
import { clarifyUnwire } from "@/lib/clarify"
import {
  db,
  updateProfile,
  type Attachment,
  type Conversation,
  type ModelChoice,
  type Unsent,
} from "@/lib/db"
import { heldChat } from "@/lib/shared-records"
import { NO_RUNS, type LiveRuns } from "@/lib/live-runs"
import { hasFeature, pluginInfo, PluginRefused, updateTarget } from "@/lib/plugin-info"
import { chosenOf, pickFields, storedPick, withRecent } from "@/lib/model-pick"
import { awayHolds, awaySince, deviceHasNoNetwork, onReconnect } from "@/lib/reach"
import { retryText } from "@/lib/retry-message"
import { promptOf } from "@/lib/run-prompt"
import { getSettings } from "@/lib/device-settings"
import { CHAT_IDLE_MS, READ_TIMEOUT_MS } from "@/lib/freshness"
import { composerModelPickerShown } from "@/lib/developer-settings"
import { thinkingBody, thinkingOf, type Thinking } from "@/lib/thinking-level"
import { TODO_TOOLS } from "@/lib/tool-preview"
import { randomId } from "@/lib/utils"
import { onWake } from "@/lib/wake"
import { spoken } from "@/lib/words"

import {
  followRun,
  HostAway,
  ARCHIVE_PAGE,
  HostOutdated,
  HostRefused,
  actOnQueued,
  discardPending,
  postRun,
  queueMessage,
  readAgents,
  readPending,
  readLiveRun,
  readLiveWork,
  readNewest,
  readPage,
  readPrompt,
  readQueue,
  readRunState,
  readSessionCompactions,
  readSessionFailure,
  readTodos,
  readTranscript,
  respond,
  RunGone,
  RunStalled,
  steerQueued,
  stopRun,
  type Connection,
  type RunEvent,
  type SessionCompaction,
} from "./api"
import { DELEGATE, type Agent } from "./agents"
import { sentFileOf, uncoveredKey, type Turn } from "./fold"
import type { PendingQueue } from "./pending"
import { originOf, PAGE } from "./pages"
import type { AnswerMark } from "./rows"
import { saveFile, type Staged } from "./attach"
import { attachmentsText } from "@/lib/attachment-text"
import { isPhoto } from "@/lib/attachment-caps"
import { mentionText, type Mention } from "@/lib/mention-marker"
import {
  ENDINGS,
  initial,
  reduce,
  threadTurns,
  type ThreadEvent,
  type ThreadState,
  type Waiting,
} from "./state"
import { sendOf, startSend } from "./sends"
import { keepMainless, landMainless, readMainless, SessionCopy } from "./session-store"
import { todosOf, type SessionTodos } from "./todos"

/** What a screen draws from: the thread, and what this page knows beside it. */
export interface ChatSnapshot {
  thread: ThreadState
  turns: Turn[]
  /**
   * A run is being followed or started, or the host names one it cannot stream: the composer stops
   * rather than sends.
   */
  busy: boolean
  /** The bot works: a run is followed, or the host counts a run, a sub-agent or an owed wake. */
  working: boolean
  /** Older rows are being read in above. */
  older: boolean
  /**
   * The rows a compaction archived are offered: the host holds them in its display order. `undefined`
   * when the chat has no seam or compaction record to say so, or the archive is loaded or spent.
   */
  earlier?: "idle" | "reading" | "failed"
  /** Turns you stopped, by their place in the thread (`origin` plus their index in `turns`). */
  stopped: ReadonlySet<number>
  /** The place of the first of `turns`, which moves as older turns are read in above it. */
  origin: number
  /** The host could not be reached on the last try. */
  away: boolean
  /**
   * The bot's Chat has no Main on this device yet: the chat list was asked and its host did not
   * answer with one (ADR 0361). The Chat opens no other chat and shows what to do about it.
   */
  noMain: boolean
  /** This device has a copy of this chat's thread, even when it holds no rows of it yet. */
  hasCopy: boolean
  /**
   * The host has answered this page's first read, or it can't: what is drawn from here on is news,
   * not the device's copy being brought up to date, so it may move.
   */
  read?: boolean
  todos?: Pick<SessionTodos, "items" | "progress">
  /** The model this chat picked; none means the bot's own. */
  pick?: ModelChoice
  /** The thinking level this chat picked; none means the bot's own. */
  thinking?: Thinking
  /** What you answered the bot's prompts with on this page, under the turn that asked. */
  answers: AnswerNote[]
  /**
   * The queue Hermes itself keeps for the session: the inputs in line and the turn a restart lost
   * (`plugin/pending.py`, ADR 0108). Undefined until the host answers that this plugin has the route.
   */
  pending?: PendingQueue
  /** Two reads in a row did not answer: the card stays, saying why it can't act. */
  pendingStale?: boolean
}

/** The quiet line a prompt's answer leaves in the log: "You allowed it once". */
export type AnswerNote = AnswerMark

/** Whether every field of two objects but the ones named is the same value. */
function sameBut<T extends object>(a: T, b: T, ...but: (keyof T)[]) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof T>
  return [...keys].every((key) => but.includes(key) || Object.is(a[key], b[key]))
}

/**
 * Whether the live turn's thinking or the text at its foot is all that moved between two snapshots.
 * Anything else, a field added later included, counts as news for the whole page.
 */
function onlyWordsMoved(was: ChatSnapshot, now: ChatSnapshot) {
  if (!sameBut(was, now, "thread", "turns") || !sameBut(was.thread, now.thread, "live"))
    return false
  if (was.turns.length !== now.turns.length) return false
  const before = was.thread.live?.turn.parts
  const after = now.thread.live?.turn.parts
  if (!before || !after || before.length !== after.length) return false
  return after.every(
    (part, at) =>
      part === before[at] ||
      (at === after.length - 1 && part.kind === "text" && before[at].kind === "text"),
  )
}

/** A send the host never took, in words a reader can act on. */
const NOT_TAKEN = "This host didn't take the message."
/** A run whose stream broke off with no words of its own. */
const LOST = "The host didn't answer."
/** When the to-do list is read again after a todo call: Hermes writes the transcript row late. */
const TODO_READS = [1500, 5000]
/** How soon the helpers are read after a `delegate_task` call starts or ends. */
const AGENTS_SOON = 800
/** How often the helpers are read again while one of them is still at work. */
const AGENTS_AGAIN = 4000
/**
 * How many times one follow call reopens a stream the host still lists as working before the
 * shared poll takes over. A host that closes a stream it says is running should not spin the page.
 */
const REJOIN_LIMIT = 3
/**
 * When the rows are read again after a turn ended with its reply on screen but the host's transcript
 * not holding it yet: the host writes the reply's row a beat after the run's end on some paths.
 */
const BEHIND_READS = [1000, 2000, 4000, 8000]
/** How often a followed run's status is asked for a prompt the stream never carried. */
const STATUS_CHECK_MS = 2_000
/** A followed run this quiet, with no prompt on screen, may be waiting on one it never heard. */
const QUIET_RUN_MS = 1_500
/** How often a prompt on screen is checked against the run's status, which a wait answered or expired drops. */
const PROMPT_VERIFY_MS = 5_000
/** How long the next question of a call is chased on the host after one is answered. */
const NEXT_QUESTION_MS = 5_000
/** How often the status is read while chasing that next question: fast enough not to read as done. */
const NEXT_QUESTION_POLL_MS = 350
/** How many times the rows are read for the call's questions while a prompt waits. */
const WAITING_ROWS_TRIES = 3
/**
 * A run's start and its transcript rows share the host's clock, with a second of room for a row
 * whose timestamp a host rounds down below the start.
 */
const RUN_START_SLACK_MS = 1_000

/** Whether the host holds archived rows above the live transcript: a seam or a compaction record. */
const compacted = (turns: Turn[], compactions?: SessionCompaction[]) =>
  (compactions?.length ?? 0) > 0 ||
  turns.some((turn) => turn.parts.some((part) => part.kind === "compaction"))

export class ChatDriver {
  private snap: ChatSnapshot
  /** What the page around the log draws from: `snap`, but for words still arriving (`page`). */
  private around: ChatSnapshot
  /** The Earlier messages control's own state, kept outside the thread as the page's doing. */
  private earlier: "idle" | "reading" | "failed" = "idle"
  /** The compactions this open has asked the host's archive for by itself, each once. */
  private reconciled?: string
  /** The compactions the host's archive has answered for, whether or not its answer names them. */
  private answered?: string
  /** What `uncovered` last said and what it read: a streamed word asks again with the same rows. */
  private uncoveredAt?: Pick<ThreadState, "rows" | "archived" | "summaries"> & { key: string }
  /** The host answered the archive read with no rows: the control stays gone. */
  private archiveSpent = false
  /** The plugin's compaction record, read from the session's context. */
  private compactions?: SessionCompaction[]
  /** Which compaction read is newest, so an older answer cannot overwrite it. */
  private compactionsRead = 0
  private listeners = new Set<() => void>()
  private alive = new AbortController()
  private following?: string
  private starting = false
  /** The shared runs/live answer for this bot, as the last poll gave it. */
  private live: LiveRuns = NO_RUNS
  /** Runs this page has joined, so a poll that still names one does not join it twice. */
  private joined = new Set<string>()
  /**
   * Runs the host names but keeps no stream for. Hermes drops a live run's event stream minutes
   * after nobody watches it and keeps its status, so its events route answers `run_not_found` while
   * the run works. Asking again for one costs a 404 and a transcript read, so it is asked once.
   */
  private noStream = new Set<string>()
  private session?: string
  private chatId?: string
  private todoTimers: number[] = []
  private agentsTimer?: number
  /** The idle-pace re-read of the host's own pending queue while this chat is open. */
  private pendingTimer?: number
  /** Reads of the pending queue that went unanswered in a row. */
  private pendingMisses = 0
  /** When the followed run last said anything, so a quiet one has its status read. */
  private lastEvent = 0
  /** One status read at a time while the followed run is quiet. */
  private quietReading = false
  /** The quiet-run status timer, live for one follow call. */
  private statusTimer?: number
  /** When the prompt on screen was last confirmed against the run's status. */
  private promptVerifiedAt = 0
  /** Which next-question chase is newest, so an older one cannot land a prompt. */
  private chasing = 0
  /** One shot at the prompt's stamped deadline, which may fall between the status ticks. */
  private deadlineTimer?: number
  /** Stop was pressed while the send was still on its way: settled once the run's id is known. */
  private stopWanted?: (stopped: boolean) => void
  /** This page's copy of its session's thread on the device. */
  private copy?: SessionCopy
  private stopReconnect?: () => void

  private readonly profileId: string
  private readonly connection: Connection
  /** The model this chat's turns are sent with, where one is picked; else the bot's own. */
  private pick?: ModelChoice
  /** Whether the chooser was used before this chat's row exists, the own-model marker included. */
  private picked = false

  /**
   * The chat this driver opens: a thread by its id, `null` for a thread not yet started (its first
   * message makes it), or undefined for the bot's Chat, which is its Main.
   */
  private readonly opens?: string | null

  /** What a new chat starts with, such as the project a coding session works in and its mode. */
  private readonly starts?: Partial<Conversation>

  constructor(
    profileId: string,
    connection: Connection,
    opens?: string | null,
    starts?: Partial<Conversation>,
  ) {
    this.starts = starts
    this.profileId = profileId
    this.connection = connection
    this.opens = opens
    // A start box's pick rides its thread into the chat this driver is about to make.
    if (opens === null && starts?.modelChoice !== undefined) {
      this.pick = chosenOf(starts.modelChoice as ModelChoice | undefined)
      this.picked = true
    }
    if (opens === null && starts?.thinking !== undefined)
      this.thinking = thinkingOf(starts.thinking)
    this.snap = this.snapshotOf(initial, {
      ...(this.picked ? { pick: this.pick } : {}),
      ...(this.thinking ? { thinking: this.thinking } : {}),
    })
    this.around = this.snap
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  get = () => this.snap

  /**
   * The chat as the page around its log draws it. It stands still while a reply only gains words,
   * which come many times a second and change nothing but the log: a hub that drew from `get` ran
   * every one of its places again for each. Its last words can be behind, so what needs them reads
   * `get`.
   */
  page = () => this.around

  /** Takes a new snapshot, keeps it on the device and tells who draws it. */
  private show(next: ChatSnapshot, { words = false } = {}) {
    if (!words || !onlyWordsMoved(this.snap, next)) this.around = next
    this.snap = next
    this.keep(words)
    for (const listener of this.listeners) listener()
  }

  /** The chat open here, once there is one: a new thread's first message makes it. */
  get chat_(): string | undefined {
    return this.chatId
  }

  /** The host's session for the chat open here, once it has one. */
  get session_(): string | undefined {
    return this.session
  }

  private snapshotOf(thread: ThreadState, patch: Partial<ChatSnapshot>): ChatSnapshot {
    const base = this.snap ?? {
      older: false,
      stopped: new Set<number>(),
      origin: 0,
      away: false,
      noMain: false,
      hasCopy: false,
      answers: [],
    }
    const next = { ...base, ...patch, thread }
    const same = thread === base.thread && base.turns
    const turns = same ? base.turns : threadTurns(thread)
    // A turn keeps its place when older ones land above it, so its row ids and stop mark hold.
    const origin = same
      ? next.origin
      : originOf({ turns: base.turns ?? [], origin: next.origin }, turns)
    const busy =
      thread.running || Boolean(this.following) || this.starting || Boolean(this.unstreamed())
    // A seam in the turned rows or the plugin's compaction record is the word that the host holds
    // archived rows above the live transcript. The reader asks for them once.
    // A read behind rows this device already draws is not the reader's to wait for: no spinner.
    const earlier =
      compacted(turns, this.compactions) &&
      this.archiveOwed(thread) &&
      !this.archiveSpent &&
      !(thread.archived?.length && this.earlier === "reading")
        ? this.earlier
        : undefined
    return {
      ...next,
      turns,
      origin,
      busy,
      working: busy || this.hostWorking(),
      earlier,
    }
  }

  /** The compactions the rows show and the held archive is from before (`uncoveredKey`). */
  private uncovered(thread: ThreadState): string {
    const { rows, archived, summaries } = thread
    const last = this.uncoveredAt
    if (last?.rows === rows && last.archived === archived && last.summaries === summaries)
      return last.key
    const key = uncoveredKey(thread)
    this.uncoveredAt = { rows, archived, summaries, key }
    return key
  }

  /**
   * Whether the host's archive is still to be read: none is held, or the one held is from before a
   * compaction the rows show — this device's own rows standing in for it, or an older read.
   */
  private archiveOwed(thread: ThreadState): boolean {
    if (!thread.archived) return true
    const key = this.uncovered(thread)
    return key !== "" && key !== this.answered
  }

  /**
   * Reads the host's archive behind what this device drew before a compaction, so its order and any
   * rows this device never saw land without the reader asking. Once the chat is whole, and once for
   * each compaction: a read that failed leaves the rows standing and the retry at the log's top.
   */
  private reconcile() {
    const { thread, earlier } = this.snap
    if (earlier !== "idle" || !thread.archived || thread.partial || !this.canAsk()) return
    const key = this.uncovered(thread)
    if (key === this.reconciled) return
    this.reconciled = key
    void this.loadEarlier()
  }

  /** Whether the host counts this session at work: a run, a sub-agent, a wake it still owes or a job. */
  private hostWorking() {
    const session = this.session
    if (!session) return false
    // A poll that still names the run this page just finished says nothing is at work.
    const run = this.live.runs[session]
    const stale = Boolean(run && this.joined.has(run))
    return (
      (!stale && this.live.running.has(session)) ||
      (this.live.subagents[session] ?? 0) > 0 ||
      (this.live.waking[session] ?? 0) > 0 ||
      (this.live.jobs[session]?.length ?? 0) > 0
    )
  }

  /**
   * Takes the shared runs/live answer for this bot. The sidebar and lists read the same poll, so the
   * chat shows the same working state and joins a run started elsewhere, queued or woken.
   */
  see(live: LiveRuns) {
    const before = this.hostWorking()
    const session = this.session
    const endedBefore = session ? this.live.ended[session] : undefined
    const first = this.live === NO_RUNS
    const lost = this.unstreamed()
    this.live = live
    const after = this.hostWorking()
    const going = this.unstreamed()
    if (before !== after || lost !== going) this.set({})
    if (session && !live.running.has(session) && !live.runs[session]) this.noteRest()
    // Work this page never followed — a wake after a helper, a turn sent from elsewhere, a Main turn
    // the host ran with no run to join — ends with the poll alone saying so: its reply is read then,
    // rather than when the chat is next opened.
    // The first answer after opening has no stamp of its own to compare with, so a run end later than
    // the open's read is the news: the host may have written the reply after that read.
    const ended = session ? live.ended[session] : undefined
    const moved = ended !== undefined && (first ? ended > this.readAt : ended !== endedBefore)
    if (going) this.readAlong(going)
    if (lost && lost !== going) {
      void this.finishUnstreamed()
      return
    }
    if (!going && !after && (before || moved || (!this.opening && this.unfinished())))
      void this.catchUp()
    this.joinLive()
  }

  /** The row of the last turn that stood finished here while the host named no run at work. */
  private restedOn?: number

  /** Takes the host's word that no run goes: the last turn here, where it is finished, is over. */
  private noteRest() {
    const last = this.snap.turns.at(-1)
    if (!this.snap.busy) this.restedOn = last?.done ? last.row : undefined
  }

  /**
   * Moves the chat's own clock when a reply lands, as a send does: the Code list and the thread rows
   * read `updatedAt`, so the row's time follows the turn's end at once instead of waiting for the
   * list sync (ADR 0371).
   */
  private noteReply() {
    const last = this.snap.turns.at(-1)
    if (!this.chatId || !last?.done) return
    touchChat(this.chatId).catch(() => undefined)
  }

  /**
   * Whether the last turn here was over before the run now going began: a turn started on another
   * device, or a wake after a helper, whose row Hermes has yet to write. Its work would otherwise be
   * taken for the finished turn's and stay hidden behind it. A copy can read as finished while its own
   * run still goes, so something has to say otherwise: the host at rest over it, or a run that `ended`
   * after it began. A routine's note is written by no run of this chat's.
   */
  private overBefore(ended: number | undefined, start?: number): boolean {
    const last = this.snap.turns.at(-1)
    if (!last?.done) return false
    const written = this.snap.thread.rows.at(-1)?.timestamp
    if (start !== undefined && typeof written === "number")
      return start > written * 1000 + RUN_START_SLACK_MS
    return Boolean(
      last.routine ||
      (last.row !== undefined && last.row === this.restedOn) ||
      (last.at !== undefined && ended !== undefined && ended >= last.at),
    )
  }

  /** When the open's read of the rows was asked for, in ms: a run end after it is news to this page. */
  private readAt = 0

  /** One read of the newest rows at a time, for work that ended without this page following it. */
  private catching = false

  /** The read of an unstreamed run's rows on its way: the read of its end waits for it. */
  private along?: Promise<void>
  /** An unstreamed run's end is being read, which the next run is joined after. */
  private finishing = false

  /** The run the host works for this session but keeps no stream of, by the last poll's word. */
  private unstreamed(): string | undefined {
    const run = this.session ? this.live.runs[this.session] : undefined
    return run && this.noStream.has(run) ? run : undefined
  }

  /**
   * Reads what a run the host cannot stream has written since, and the prompt it waits on: with no
   * events, each poll that still names the run is the only word this page gets of either.
   */
  private readAlong(run: string) {
    const session = this.session
    if (!session || this.along || this.catching) return
    if (this.snap.thread.status === "loading" || !this.canAsk()) return
    this.along = this.readUnstreamed(run, session).finally(() => (this.along = undefined))
  }

  private async readUnstreamed(run: string, session: string) {
    const { signal } = this.alive
    const { thread } = this.snap
    const asks = this.live.waiting[session] || this.live.approval.has(session)
    try {
      const [read, prompt] = await Promise.all([
        readNewest(this.connection, session, signal, thread.rows),
        asks ? readPrompt(this.connection, run, signal) : undefined,
      ])
      if (signal.aborted || this.unstreamed() !== run || this.following) return
      const { rows } = this.snap.thread
      // A read that brought nothing new draws nothing again.
      if (!read.joined || !equal(rows.slice(-read.rows.length), read.rows)) {
        this.apply({ type: "transcript", rows: read.rows, more: read.more, joined: read.joined })
        const todos = todosOf(this.snap.thread.rows)
        if (todos) this.set({ todos })
      }
      if (prompt?.state === "prompt") this.applyWaiting(prompt.waiting)
      else if (prompt?.state === "none" && this.snap.thread.waiting?.run === run)
        this.apply({ type: "prompt-gone", run })
    } catch {
      // The next poll reads it.
    }
  }

  /**
   * An unstreamed run is over: its last rows are read before the next run is joined, since a joined
   * run's stream is the thread's last turn. What was queued behind it is read off the queue, so the
   * words that started the next run are drawn.
   */
  private async finishUnstreamed() {
    this.finishing = true
    await this.along
    await this.catchUp()
    if (this.alive.signal.aborted) return
    if (this.snap.thread.queue?.items.length) await this.pickUpQueue()
    this.finishing = false
    this.joinLive()
  }

  /** Reads the rows the host wrote since the ones held, now, as the host stream's `session` frame asks. */
  catchUpNow() {
    void this.catchUp()
  }

  /** Reads the rows the host wrote since the ones held, when nothing this page follows will. */
  private async catchUp() {
    const session = this.session
    const thread = this.snap.thread
    if (!session || this.catching || this.following || this.starting) return
    if (thread.status === "loading" || thread.running || !this.canAsk()) return
    const { signal } = this.alive
    this.catching = true
    try {
      const read = await readNewest(this.connection, session, signal, this.snap.thread.rows)
      if (signal.aborted || this.following || this.starting || this.snap.thread.running) return
      this.apply({ type: "transcript", rows: read.rows, more: read.more, joined: read.joined })
      this.set({ todos: todosOf(this.snap.thread.rows) ?? undefined })
      this.noteReply()
    } catch {
      // The next end the poll reports, or the next open, reads it.
    } finally {
      this.catching = false
    }
    if (!signal.aborted) {
      void this.readBeside()
      void this.readFailure()
      void this.readCompactions()
    }
  }

  /**
   * Reads the rows again while the turn that just ended stands over a transcript without its reply
   * (`ThreadState.live` kept done), until a read holds it or the reads run out; the reply stays drawn
   * either way. The page is free meanwhile: a send ends this, since its turn is the live one then.
   */
  private async readBehind() {
    const session = this.session
    if (!session) return
    const { signal } = this.alive
    for (const ms of BEHIND_READS) {
      if (!this.snap.thread.live?.turn.done) return
      await new Promise((done) => setTimeout(done, ms))
      if (signal.aborted || this.following || this.starting) return
      if (!this.snap.thread.live?.turn.done) return
      try {
        const read = await readNewest(this.connection, session, signal, this.snap.thread.rows)
        if (signal.aborted || this.following || this.starting) return
        this.apply({ type: "transcript", rows: read.rows, more: read.more, joined: read.joined })
      } catch {
        if (signal.aborted) return
      }
    }
  }

  /** Joins the run the shared answer names for this session, unless this page is already on it. */
  private joinLive() {
    const session = this.session
    if (!session || this.finishing || this.snap.thread.status === "loading") return
    const run = this.live.runs[session]
    if (!run || this.following || this.joined.has(run) || this.noStream.has(run)) return
    this.joined.add(run)
    void this.attachRun(run, this.live.ended[session])
  }

  /**
   * Attaches a joined run, deciding whether it is new by its own start time where the host reports
   * one, and reading the prompt it waits on: a host sends a prompt only to whoever follows at the
   * time, so one raised before this page joined is read off the run itself.
   */
  private async attachRun(run: string, ended?: number) {
    const { signal } = this.alive
    const guess = this.overBefore(ended)
    let held: Awaited<ReturnType<typeof readRunState>> | undefined
    if (guess) {
      held = await readRunState(this.connection, run, signal).catch(() => undefined)
      if (signal.aborted) return
    }
    const start = typeof held?.created_at === "number" ? held.created_at * 1000 : undefined
    this.apply({ type: "attach", run, fresh: guess && this.overBefore(ended, start) })
    void this.follow(run)
    if (!held) {
      await this.readWaiting(run)
      return
    }
    const waiting = promptOf(held, run)
    if (!signal.aborted && waiting && this.following === run) this.applyWaiting(waiting)
  }

  /**
   * Reads the prompt an already-joined run waits on, since a stream only replays events to whoever
   * followed when they were sent. A landed "none" settles a wait this page still draws, whatever
   * ended it — an answer elsewhere, a window that ran out.
   */
  private async readWaiting(run: string) {
    const { signal } = this.alive
    const read = await readPrompt(this.connection, run, signal)
    if (signal.aborted || this.following !== run) return
    if (read.state === "prompt") this.applyWaiting(read.waiting)
    else if (read.state === "none" && this.snap.thread.waiting?.run === run)
      this.apply({ type: "prompt-gone", run })
  }

  /** Draws a prompt the host still waits on, and reads this turn's rows for the call's question set. */
  private applyWaiting(waiting: Waiting) {
    this.apply({ type: "waiting", waiting })
    this.promptVerifiedAt = Date.now()
    this.armDeadline()
    if (waiting.kind === "question") void this.readWaitingRows(waiting.promptId)
  }

  /** Asks the run's status just after the prompt's deadline, when the host stamped one. */
  private armDeadline() {
    if (this.deadlineTimer !== undefined) window.clearTimeout(this.deadlineTimer)
    this.deadlineTimer = undefined
    const endsAt = this.snap.thread.waiting?.endsAt
    if (endsAt === undefined || this.following === undefined) return
    this.deadlineTimer = window.setTimeout(
      () => void this.readQuietPrompt(),
      Math.max(0, endsAt + 250 - Date.now()),
    )
  }

  /**
   * Reads the newest rows while a question waits, so the call's own row — which carries every
   * question of the set — lands in the thread: the card's "1 of N" and the call holding its place
   * between prompts both come from it. Tried a few times, since the host writes the row a beat
   * after the prompt.
   */
  private async readWaitingRows(promptId: string) {
    const session = this.session
    if (!session) return
    for (let tries = 0; tries < WAITING_ROWS_TRIES; tries++) {
      if (this.alive.signal.aborted) return
      const waiting = this.snap.thread.waiting
      if (!waiting || waiting.promptId !== promptId || this.snap.thread.questionSet) return
      try {
        const read = await readNewest(
          this.connection,
          session,
          this.alive.signal,
          this.snap.thread.rows,
        )
        if (this.alive.signal.aborted) return
        const now = this.snap.thread.waiting
        if (!now || now.promptId !== promptId) return
        this.apply({
          type: "transcript",
          rows: read.rows,
          more: read.more,
          joined: read.joined,
          unsure: true,
        })
        if (this.snap.thread.questionSet) return
      } catch {
        if (this.alive.signal.aborted) return
      }
      await new Promise((done) => setTimeout(done, 400 * (tries + 1)))
    }
  }

  /**
   * Chases the next question of a call on the run's status after an answer. Hermes raises the next
   * prompt as the previous answer lands, and on hosts that do not stream it the card would
   * otherwise wait out the quiet-run interval or never come back at all. Stops on the first
   * different prompt, or when the run ends or another chase starts.
   */
  private async chaseNextQuestion(run: string, answered: string) {
    const mine = ++this.chasing
    const until = Date.now() + NEXT_QUESTION_MS
    while (this.chasing === mine && Date.now() < until) {
      await new Promise((done) => setTimeout(done, NEXT_QUESTION_POLL_MS))
      if (this.alive.signal.aborted || this.chasing !== mine || this.following !== run) return
      if (this.snap.thread.waiting) return
      const read = await readPrompt(this.connection, run, this.alive.signal)
      if (this.alive.signal.aborted || this.chasing !== mine || this.following !== run) return
      if (this.snap.thread.waiting) return
      if (read.state === "prompt" && read.waiting.promptId !== answered) {
        this.applyWaiting(read.waiting)
        return
      }
    }
  }

  /** The held card's place lapsed with no next question: the composer takes its place back. */
  lapseBetween() {
    this.apply({ type: "between-lapsed" })
  }

  /** Follows a run this page started, once: a poll that named it first already joined it. */
  private followOnce(run: string) {
    if (run === this.following || this.joined.has(run) || this.noStream.has(run)) return
    this.joined.add(run)
    void this.follow(run)
  }

  /**
   * Reads the prompt a followed run waits on, or confirms the one on screen still waits. A host
   * sends a prompt's request only to the subscribers it has at the time, so a call's next question,
   * raised as the previous one is answered, lives only on the run's status until the chat is opened
   * again. With no prompt on screen it reads only once the run is quiet past `QUIET_RUN_MS`; with
   * one, it verifies it at the prompt's stamped deadline and every `PROMPT_VERIFY_MS` after, and a
   * landed "none" settles the wait, so an expired or elsewhere-answered prompt dismisses itself.
   */
  private async readQuietPrompt() {
    const run = this.following
    if (!run || this.quietReading) return
    const waiting = this.snap.thread.waiting
    const now = Date.now()
    if (waiting) {
      if (waiting.run !== run) return
      const due = waiting.endsAt !== undefined && now + 250 >= waiting.endsAt
      const overdue = now - this.promptVerifiedAt >= PROMPT_VERIFY_MS
      if (!due && !overdue) return
    } else if (now - this.lastEvent < QUIET_RUN_MS) return
    this.quietReading = true
    try {
      const read = await readPrompt(this.connection, run, this.alive.signal)
      if (this.alive.signal.aborted || this.following !== run) return
      const held = this.snap.thread.waiting
      if (read.state === "prompt") {
        if (held?.promptId === read.waiting.promptId) {
          this.promptVerifiedAt = Date.now()
          return
        }
        this.applyWaiting(read.waiting)
      } else if (read.state === "none" && held?.run === run) {
        this.apply({ type: "prompt-gone", run })
      }
    } finally {
      this.quietReading = false
    }
  }

  private startQuietCheck() {
    this.stopQuietCheck()
    this.statusTimer = window.setInterval(() => void this.readQuietPrompt(), STATUS_CHECK_MS)
  }

  private stopQuietCheck() {
    if (this.statusTimer !== undefined) window.clearInterval(this.statusTimer)
    this.statusTimer = undefined
    if (this.deadlineTimer !== undefined) window.clearTimeout(this.deadlineTimer)
    this.deadlineTimer = undefined
  }

  private pendingDeltas: ThreadEvent[] = []
  private flushHandle?: { kind: "raf" | "timeout"; id: number }

  private cancelFlush() {
    if (!this.flushHandle) return
    if (this.flushHandle.kind === "raf" && typeof cancelAnimationFrame === "function")
      cancelAnimationFrame(this.flushHandle.id)
    else clearTimeout(this.flushHandle.id)
    this.flushHandle = undefined
  }

  private drainPending(thread: ThreadState): ThreadState {
    if (!this.pendingDeltas.length) return thread
    const batch = this.pendingDeltas
    this.pendingDeltas = []
    this.cancelFlush()
    let next = thread
    for (const event of batch) next = reduce(next, event)
    return next
  }

  private flushPending() {
    this.flushHandle = undefined
    if (!this.pendingDeltas.length) return
    const next = this.drainPending(this.snap.thread)
    if (next === this.snap.thread) return
    this.show(this.snapshotOf(next, {}), { words: true })
  }

  private scheduleDelta(event: ThreadEvent) {
    this.pendingDeltas.push(event)
    if (this.flushHandle) return
    const visible = typeof document === "undefined" || document.visibilityState === "visible"
    if (visible && typeof requestAnimationFrame === "function") {
      this.flushHandle = {
        kind: "raf",
        id: requestAnimationFrame(() => this.flushPending()),
      }
    } else {
      this.flushHandle = {
        kind: "timeout",
        id: setTimeout(() => this.flushPending(), 50) as unknown as number,
      }
    }
  }

  private set(patch: Partial<ChatSnapshot>) {
    const base = this.drainPending(this.snap.thread)
    this.show(this.snapshotOf(base, patch))
  }

  private apply = (event: ThreadEvent) => {
    const base = this.drainPending(this.snap.thread)
    this.show(this.snapshotOf(reduce(base, event), {}))
    if (event.type === "transcript" || event.type === "older" || event.type === "summaries")
      this.reconcile()
  }

  /** Whether this device can ask the bot's host now: no network, or a host held away, is not asked. */
  private canAsk() {
    const host = { baseUrl: this.connection.server }
    return !deviceHasNoNetwork() && !awayHolds(awaySince(host), Date.now())
  }

  /** Whether a user's own ask may be sent: a hold from an earlier timeout never refuses it. */
  private canAskNow() {
    return !deviceHasNoNetwork()
  }

  /** Keeps what this page says now in the device's copy of its session. */
  private keep(throttle = false) {
    this.copy?.keep(this.snap.thread, throttle)
  }

  /** Unsent rows this page sent or removed, which a copy read meanwhile may still hold. */
  private settledRows = new Set<string>()

  /**
   * Draws the session's kept copy before any host read, so a visited chat opens without one. A
   * message being sent stays drawn over it: it is newer than the copy.
   */
  private adopt(held: ThreadState, hasCopy: boolean) {
    const now = this.snap.thread
    const sending = this.starting || now.running
    // This page's own thread already holds what the copy does, and the turn at work besides.
    if (sending && this.snap.hasCopy) return
    const kept = held.unsent?.filter((row) => !this.settledRows.has(row.id)) ?? []
    const ids = new Set(kept.map((row) => row.id))
    const unsent = [...kept, ...(now.unsent ?? []).filter((row) => !ids.has(row.id))]
    const state: ThreadState = {
      ...held,
      ...(sending ? { live: now.live ?? held.live, running: now.running } : {}),
      unsent: unsent.length ? unsent : undefined,
    }
    this.show(this.snapshotOf(state, { todos: todosOf(state.rows) ?? undefined, hasCopy }))
  }

  /**
   * The chat this opens, as `opens` names it. A thread or Main not here yet (a first load, or an
   * address opened before the list has merged) waits once on the host's list — which mints the
   * bot's Main for a bot that has none.
   */
  private async chatToOpen() {
    if (this.opens === null) return undefined
    if (this.opens) {
      // The list it was tapped in holds its record already; the table is busy with the tap's own write.
      const known = heldChat(this.opens) ?? (await db.conversations.get(this.opens))
      if (known) return known
      await syncChats([this.profileId])
      return db.conversations.get(this.opens)
    }
    const main = await mainChat(this.profileId)
    if (main) return main
    await syncChats([this.profileId])
    return mainChat(this.profileId)
  }

  /** Opens still asking the host for the chat and its run. */
  private opening = 0

  /** Opens the chat: its rows, and the run still going in it, if one is. */
  async open() {
    // An open already under way is doing this same work: a retry press and the host's answer can
    // both ask at once, and one read answers for both. An open whose page was closed is not: it
    // gives way, so a mount that closed its driver and opened it again (a strict double render)
    // still opens the chat.
    if (this.opening && !this.alive.signal.aborted) return
    this.opening += 1
    try {
      await this.readChat()
    } finally {
      this.opening -= 1
    }
  }

  private async readChat() {
    this.stopPending()
    this.alive = new AbortController()
    this.reconciled = undefined
    this.answered = undefined
    if (this.earlier === "failed") this.earlier = "idle"
    const { signal } = this.alive
    if (!this.stopReconnect)
      this.stopReconnect = onReconnect(() => {
        if (!this.alive.signal.aborted) void this.open()
      })
    const found = await this.chatToOpen()
    if (signal.aborted) return
    const chat = found && (await this.landed(found))
    if (signal.aborted) return
    if (!chat) {
      if (this.opens === undefined) {
        const unsent = await readMainless(this.profileId)
        if (signal.aborted) return
        if (unsent.length) this.adopt({ ...this.snap.thread, unsent }, false)
      }
      // The list was asked just now: a hold on it means the host did not answer it.
      if (!this.canAsk() && this.opens !== null) this.set({ away: true, hasCopy: false })
      this.set({ read: true, noMain: this.opens === undefined })
      return this.apply({ type: "transcript", rows: [], more: false })
    }
    this.set({ noMain: false })
    this.chatId = chat.id
    const wasSession = this.session
    this.session = chat.hermesSessionId
    if (wasSession !== undefined && wasSession !== this.session)
      this.set({ pending: undefined, pendingStale: false })
    this.pendingMisses = 0
    this.pick = chosenOf(chat.modelChoice as ModelChoice | undefined)
    this.picked = chat.modelChoice !== undefined
    this.set({ pick: this.pick })
    this.thinking = thinkingOf(chat.thinking)
    this.set({ thinking: this.thinking })
    // Draw this device's kept copy first: a visited chat opens on its last page before the host
    // answers, and stays on it when no host can be asked.
    this.copy = new SessionCopy(this.session)
    let held: Awaited<ReturnType<SessionCopy["load"]>> | undefined
    try {
      held = await this.copy.load()
    } catch {
      held = undefined
    }
    if (signal.aborted) return
    if (held?.hasCopy) this.adopt(held.state, true)
    if (!this.canAskNow()) {
      this.set({ away: true, read: true })
      this.apply({ type: "read-failed" })
      return
    }
    // A send this device started from a page that closed may still be on its way: its run is the one
    // to follow, since the host has no sign of it yet. Either way it is asked beside the rows.
    const sent = sendOf(this.session)
    const live = sent
      ? sent.then((run) => ({ run, ended: undefined }))
      : readLiveWork(this.connection, this.session, signal)
    this.readAt = Date.now()
    try {
      // The copy already drawn is what the read joins: one page says whether the chat moved, and the
      // rows above it stay on screen rather than going and being read in again. A chat that moved on
      // by more than a page opens on that page, its older rows following, rather than wait for them.
      const drawn = held?.hasCopy ? this.snap.thread.rows : undefined
      const read = await readNewest(this.connection, this.session, signal, drawn, {
        opening: true,
      })
      if (signal.aborted) return
      // What this device sent and the host has not written yet stays until its run is known below.
      this.apply({
        type: "transcript",
        rows: read.rows,
        more: read.more,
        joined: read.joined,
        unsure: true,
      })
      this.copy?.confirm()
      this.set({ todos: todosOf(this.snap.thread.rows) ?? undefined })
      this.set({ away: false, hasCopy: true, read: true })
    } catch (error) {
      if (signal.aborted) return
      this.set({ read: true })
      if (error instanceof HostAway) {
        this.set({ away: true })
        this.apply({ type: "read-failed" })
      } else this.apply({ type: "failed", error: spoken(error, "Couldn't read this chat.") })
      return
    }
    void this.readBeside()
    void this.readFailure()
    void this.readCompactions()
    void this.readPendingQueue()
    this.startPending()
    const { run, ended } = (await live) ?? {}
    if (
      run &&
      !signal.aborted &&
      !this.following &&
      !this.joined.has(run) &&
      !this.noStream.has(run)
    ) {
      this.joined.add(run)
      await this.attachRun(run, ended)
    }
    if (signal.aborted) return
    this.joinLive()
    if (run !== null) return
    this.noteRest()
    // Nothing runs, so a turn still unfinished on this page is the rows' to say again.
    if (this.unfinished()) void this.catchUp()
  }

  /** Whether the thread draws a turn of this device's that never ended and that nothing follows. */
  private unfinished() {
    const { live, running } = this.snap.thread
    return Boolean(live && !live.turn.done && !running && !this.following && !this.starting)
  }

  /** Lets go of the host: a page that leaves follows nothing. */
  close() {
    this.copy?.end()
    this.stopReconnect?.()
    this.stopReconnect = undefined
    this.alive.abort()
    this.cancelFlush()
    this.pendingDeltas = []
    this.stopQuietCheck()
    this.chasing++
    if (this.earlier === "reading") this.earlier = "idle"
    for (const timer of this.todoTimers) window.clearTimeout(timer)
    this.todoTimers = []
    window.clearTimeout(this.agentsTimer)
    this.agentsTimer = undefined
    this.stopPending()
    this.stopWanted?.(false)
    this.stopWanted = undefined
  }

  /** Closes, and settles once the kept copy's last write has landed, for a caller that deletes it. */
  async closed() {
    this.close()
    await this.copy?.settled()
  }

  /**
   * Reads the pages of rows above the ones held, one after another, until one comes back short or
   * a page adds nothing new: a stale offset leaves the rows as they were, so the walk stops there
   * rather than asking for the same page again.
   */
  async readOlder() {
    const session = this.session
    if (!session || !this.snap.thread.partial || this.snap.older) return
    const { signal } = this.alive
    this.set({ older: true })
    try {
      while (!signal.aborted && this.snap.thread.partial) {
        const held = this.snap.thread.rows.length
        const rows = await readPage(this.connection, session, held, signal)
        if (signal.aborted) return
        this.apply({ type: "older", rows, last: rows.length < PAGE })
        const todos = todosOf(this.snap.thread.rows)
        if (todos) this.set({ todos })
        if (this.snap.thread.rows.length === held) break
      }
    } catch {
      if (!signal.aborted) this.apply({ type: "read-failed" })
    } finally {
      if (!signal.aborted) this.set({ older: false })
    }
  }

  /**
   * Reads the rows a compaction archived from the host's display order (`include_compacted=true`)
   * and folds them with the live rows. An archive with no rows marks the control spent. A failed
   * read leaves it for the reader to press again.
   */
  async loadEarlier() {
    const session = this.session
    if (!session || this.earlier === "reading" || this.archiveSpent) return
    if (!compacted(this.snap.turns, this.compactions) || !this.archiveOwed(this.snap.thread)) return
    this.earlier = "reading"
    this.set({})
    const { signal } = this.alive
    const key = this.uncovered(this.snap.thread)
    try {
      const rows = await readTranscript(this.connection, session, signal, true, ARCHIVE_PAGE)
      if (signal.aborted) return
      if (!rows.length) {
        this.archiveSpent = true
        this.earlier = "idle"
        this.set({})
        return
      }
      this.earlier = "idle"
      this.answered = key
      this.apply({ type: "earlier", rows })
      // A compaction that landed while this was read is owed a read of its own.
      this.reconcile()
    } catch {
      if (signal.aborted) return
      this.earlier = "failed"
      this.set({})
    }
  }

  /**
   * Sends a message as a turn. One that doesn't reach the host stays in the thread as not sent, so
   * nothing has to be typed twice; `resend` is that row, sent again. Says whether the host took it.
   */
  async send(
    text: string,
    {
      resend,
      retry = false,
      files = [],
      held = [],
      mentions = [],
    }: {
      resend?: Unsent
      retry?: boolean
      files?: Staged[]
      /** Files already on the host, sent along by their path: the one the Previewer asks about. */
      held?: Attachment[]
      mentions?: Mention[]
    } = {},
  ): Promise<boolean> {
    const words = text.trim()
    if ((!words && !files.length && !held.length) || this.snap.busy) return false
    const id = resend?.id ?? randomId()
    const at = resend?.at ?? Date.now()
    this.starting = true
    const drawn = {
      type: "sent" as const,
      send: id,
      user: retry ? "" : words,
      ...(retry ? { retry: true } : {}),
      ...(files.length || held.length
        ? {
            files: [
              ...held.map(({ name, type, size, image, path }) => ({
                name,
                type,
                size,
                image,
                ...(path ? { path } : {}),
              })),
              ...files.map(({ file }) => ({
                name: file.name,
                type: file.type,
                size: file.size,
                image: isPhoto(file.type),
              })),
            ],
          }
        : {}),
      at,
    }
    if (!resend) this.apply(drawn)
    else this.set({})
    let run: string
    let settle: ((run?: string) => void) | undefined
    try {
      const session = await this.ensureSession()
      settle = startSend(session)
      const instructions = await this.workspace(session)
      const saved = [
        ...held,
        ...(await Promise.all(files.map((one) => saveFile(this.connection, session, one)))),
      ]
      // The files this device just saved now have a path, so their chips open before the
      // transcript's row lands.
      if (files.length) this.apply({ type: "saved", send: id, files: saved.map(sentFileOf) })
      const said = retry ? retryText(words) : mentionText(words, mentions)
      // Read before the body is built: the level this device holds rides this turn.
      await this.readRunOptions()
      const body = this.body(session, attachmentsText(said, saved), instructions)
      try {
        run = await postRun(this.connection, body, id)
      } catch (error) {
        if (!(error instanceof HostAway) || this.alive.signal.aborted) throw error
        // The host may have started the turn before its answer was lost. Asking again with the
        // same key replays the run it already has and starts no second one.
        run = await postRun(this.connection, body, id)
      }
      settle(run)
    } catch (error) {
      settle?.()
      const row: Unsent = {
        id,
        text: words,
        at,
        ...(error instanceof HostOutdated ? { todo: error.message } : {}),
        attachments: [
          ...held,
          ...files.map(({ id: file, file: blob }) => ({
            id: file,
            name: blob.name,
            type: blob.type,
            size: blob.size,
            image: isPhoto(blob.type),
            blob,
          })),
        ],
      }
      // With no Main there is no copy to hold it, whether or not the page is still open.
      if (this.opens === undefined && !this.session)
        await keepMainless(this.profileId, (rows) => [
          ...rows.filter((one) => one.id !== id),
          row,
        ]).catch(() => undefined)
      this.starting = false
      // Nothing reached the host, so a stop pressed meanwhile has nothing left to stop.
      this.stopWanted?.(true)
      this.stopWanted = undefined
      if (this.alive.signal.aborted) return false
      this.set({ away: error instanceof HostAway })
      this.apply({
        type: "unsent",
        row,
        error:
          error instanceof HostAway
            ? NOT_TAKEN
            : error instanceof HostRefused
              ? error.message || NOT_TAKEN
              : spoken(error, NOT_TAKEN),
      })
      return false
    }
    this.starting = false
    if (resend) {
      this.settledRows.add(resend.id)
      this.apply({ ...drawn, replaces: resend.id })
    }
    this.set({ away: false })
    if (this.chatId) touchChat(this.chatId).catch(() => undefined)
    if (this.alive.signal.aborted) return true
    this.followOnce(run)
    const wanted = this.stopWanted
    this.stopWanted = undefined
    if (wanted) wanted(await this.stopRun(run))
    return true
  }

  /**
   * A turn's `POST /v1/runs` body: the words, the model this chat is on where one is picked and the
   * Developer switch is on, and the line every turn carries so the agent keeps the to-do list a
   * thread shows (a project session's own line after it).
   */
  private body(session: string, input: string, instructions = PLAN_HINT): Record<string, unknown> {
    return {
      session_id: session,
      input: [{ role: "user", content: input }],
      instructions,
      ...(this.modelPicker ? pickFields(this.pick) : {}),
      // The level this chat picked, for this turn alone: the host reads it off the body and
      // writes nothing about it (ADR 0351).
      ...thinkingBody(this.thinking),
    }
  }

  /** The level this chat is on: nothing until the reader picks one, then held in its record. */
  private thinking: Thinking | undefined

  /** Whether this device's Developer switch lets the chat's pick name a model on the run. */
  private modelPicker = false

  /**
   * Reads the model switch this device holds, so the next run names the chat's picked model where
   * the switch lets it.
   */
  private async readRunOptions() {
    const settings = await getSettings().catch(() => undefined)
    this.modelPicker = composerModelPickerShown(settings)
  }

  /**
   * Puts this chat on a thinking level. A chat not made yet takes the pick when its first message
   * makes it; a chat already made records it and syncs it to the reader's other devices.
   */
  async setThinking(level: Thinking) {
    const named = thinkingOf(level)
    this.thinking = named
    this.set({ thinking: named })
    if (named && this.chatId) await markChat(this.chatId, { thinking: named })
  }

  /**
   * Puts this chat on a model, or back on the bot's own with none. A chat not made yet takes the pick
   * when its first message makes it. The bot keeps its three most recent picks.
   */
  async choose(pick: ModelChoice | undefined) {
    this.pick = pick
    this.picked = true
    this.set({ pick })
    if (this.chatId)
      await db.conversations.update(this.chatId, {
        modelChoice: storedPick(pick),
        changedAt: Date.now(),
      })
    if (pick) {
      const profile = await db.profiles.get(this.profileId)
      if (profile)
        await updateProfile(this.profileId, {
          recentModels: withRecent(profile.recentModels, pick),
        })
    }
  }

  /**
   * A message sent while the bot works. The plugin holds it until the reply is over and then sends it
   * (`queued`); with `steer` it goes into the reply now, and the bot carries on with it (`steered`).
   * A steer the host won't take stays queued. `refused` is a bot that can't hold it: the words are
   * the reader's again.
   */
  async queue(
    text: string,
    { steer = false, mentions = [] }: { steer?: boolean; mentions?: Mention[] } = {},
  ): Promise<"queued" | "steered" | "refused"> {
    const words = text.trim()
    const session = this.session
    if (!words || !session) return "refused"
    const send = randomId()
    if (steer) this.apply({ type: "steer-drawn", send, text: words })
    let item
    try {
      const said = mentionText(words, mentions)
      const instructions = await this.workspace(session)
      // A queued message's body is built now, so the level it carries is the one picked now.
      await this.readRunOptions()
      item = await queueMessage(
        this.connection,
        session,
        words,
        this.body(session, said, instructions),
      )
    } catch {
      if (steer) this.apply({ type: "unsteered", send })
      return "refused"
    }
    if (steer) {
      try {
        await steerQueued(this.connection, session, item.id)
        return "steered"
      } catch {
        this.apply({ type: "unsteered", send })
      }
    }
    this.apply({ type: "queue-item", item })
    return "queued"
  }

  /** A queued message, handed to the reply now: "Send now". */
  async steerNow(id: string): Promise<boolean> {
    const session = this.session
    const item = this.snap.thread.queue?.items.find((one) => one.id === id)
    if (!session || !item) return false
    try {
      await steerQueued(this.connection, session, id)
    } catch {
      return false
    }
    this.dropQueued(id)
    this.apply({ type: "steer-drawn", send: id, text: item.text })
    return true
  }

  /** Takes a queued message back before it goes. */
  async removeQueued(id: string): Promise<boolean> {
    const session = this.session
    if (!session) return false
    try {
      await actOnQueued(this.connection, session, id, "remove")
    } catch {
      return false
    }
    this.dropQueued(id)
    return true
  }

  private dropQueued(id: string) {
    const queue = this.snap.thread.queue
    if (!queue) return
    this.apply({
      type: "queue",
      items: queue.items.filter((one) => one.id !== id),
      paused: queue.paused,
    })
  }

  /**
   * After a reply ends, the plugin starts what was queued behind it as a run of its own: this reads
   * the queue until it names that run, and follows it.
   */
  private async pickUpQueue() {
    const session = this.session
    if (!session) return
    const { signal } = this.alive
    for (let tries = 0; tries < 8 && !signal.aborted && !this.following; tries++) {
      const read = await readQueue(this.connection, session, signal)
      if (signal.aborted || this.following) return
      if (!read) return
      this.apply({ type: "queue", ...read })
      const started =
        read.started.at(-1)?.run ?? (await readLiveRun(this.connection, session, signal))
      if (started && !signal.aborted && !this.following) {
        if (!this.joined.has(started)) this.apply({ type: "attach", run: started })
        this.followOnce(started)
        return
      }
      if (!read.items.length || read.paused) return
      await new Promise((done) => setTimeout(done, 1000))
    }
  }

  /** Asks a failed turn again, with the same request, said to be a retry. */
  retry(request: string) {
    return this.send(request, { retry: true })
  }

  /**
   * Answers what the run waits on: an approval's choice, or a question's answer as Hermes takes it
   * (`clarifyWire`). `note` is the line the log keeps of it. False when the host didn't take it.
   */
  async answer(waiting: Waiting, value: string, note: Omit<AnswerNote, "turn">): Promise<boolean> {
    try {
      await respond(this.connection, waiting, value)
    } catch (error) {
      if (error instanceof RunGone) this.apply({ type: "gone", run: waiting.run })
      return false
    }
    const answer =
      waiting.kind === "question"
        ? {
            question: waiting.question,
            choicesOffered: waiting.choices.length ? waiting.choices : null,
            value: clarifyUnwire(value, waiting.multiSelect),
          }
        : undefined
    this.apply({ type: "answered", promptId: waiting.promptId, ...(answer ? { answer } : {}) })
    // A question's call may ask its next one as this answer lands; chase it instead of waiting
    // out the quiet-run interval.
    if (waiting.kind === "question") void this.chaseNextQuestion(waiting.run, waiting.promptId)
    const index = Math.max(0, this.snap.turns.length - 1)
    // Its place in the thread, which holds as older turns are read in above.
    const turn = this.snap.origin + index
    this.set({
      answers: [
        ...this.snap.answers,
        { ...note, turn, ...(waiting.kind === "question" ? { clarify: true } : {}) },
      ],
    })
    return true
  }

  /** Takes a message that didn't go out of the thread. */
  remove(id: string) {
    this.settledRows.add(id)
    this.apply({ type: "cancelled", id })
    if (this.opens === undefined && !this.session)
      void keepMainless(this.profileId, (rows) => rows.filter((row) => row.id !== id)).catch(
        () => undefined,
      )
  }

  /** Stops the run at work. The turn keeps what it wrote, and the next message starts fresh. */
  async stop(): Promise<boolean> {
    const run = this.following ?? this.unstreamed() ?? this.snap.thread.run
    // The send is still on its way: the run it starts is stopped as soon as the host names it.
    if (!run && this.starting) {
      this.stopWanted?.(true)
      return new Promise((resolve) => (this.stopWanted = resolve))
    }
    if (!run) return false
    return this.stopRun(run)
  }

  private async stopRun(run: string): Promise<boolean> {
    const place = this.snap.origin + this.snap.turns.length - 1
    // The turn is drawn stopped only once the host has let go of the run.
    const mark = () => {
      if (this.snap.turns.length) this.set({ stopped: new Set([...this.snap.stopped, place]) })
    }
    try {
      await stopRun(this.connection, run)
      mark()
      return true
    } catch (error) {
      // A run the host already let go of is stopped all the same.
      if (!(error instanceof RunGone)) return false
      mark()
      return true
    }
  }

  /**
   * A coding session's turn runs in its worktree, which the plugin is told before every turn; its
   * answer is the line the turn carries after the plan hint, and a 409 is the plugin refusing the
   * turn in its words. A chat outside a project carries the plan hint alone.
   */
  private async workspace(session: string): Promise<string> {
    const chat = this.chatId ? await db.conversations.get(this.chatId) : undefined
    if (typeof chat?.projectId !== "string") return PLAN_HINT
    let instructions: string
    try {
      const workspace = await ensureWorkspace(
        { baseUrl: this.connection.server, apiKey: this.connection.key },
        session,
        {
          projectId: chat.projectId,
          mode: modeOf(chat.mode),
          repos: startReposOf(chat),
        },
      )
      await keepWorkspace(chat.id, workspace)
      instructions = workspace.instructions
    } catch (error) {
      if (error instanceof PluginRefused && error.status === 409) {
        await db.conversations.update(chat.id, { blocked: error.message })
        throw new HostRefused(error.message)
      }
      // A worktree made on an earlier turn stands: the plugin's own hook points the tools back at it.
      const held = chat.worktree as { instructions?: unknown } | undefined
      // A plugin with no workspaces at all: the turn goes as any other chat's.
      if (!held && error instanceof PluginRefused && error.status === 404) return PLAN_HINT
      if (!held) throw error
      instructions = typeof held.instructions === "string" ? held.instructions : ""
    }
    return [PLAN_HINT, instructions].filter(Boolean).join("\n")
  }

  /**
   * The bot's Main for a first message sent before this device held one: the list is asked, which
   * mints it. The app makes no chat in its place (ADR 0361), so with none the message is refused.
   */
  private async mainToSend(): Promise<Conversation> {
    const held = await mainChat(this.profileId)
    if (held) return held
    const listed = await syncChats([this.profileId], READ_TIMEOUT_MS)
    const main = await mainChat(this.profileId)
    if (main) return main
    if (!this.canAskNow() || !listed) throw new HostAway()
    const info = listed
      ? await pluginInfo({ baseUrl: this.connection.server, apiKey: this.connection.key })
      : undefined
    // A Gots CLI host that answers a list with no Main is from before it made one.
    if (info?.runtime)
      throw new HostOutdated(
        `Update ${updateTarget(info)} on ${hostLabel(this.connection.server)} to use this chat.`,
      )
    throw new HostRefused(NOT_TAKEN)
  }

  /** The Main taking what this page held before it came, once for the send and the open alike. */
  private landing?: Promise<void>

  /** The Main as its record says once that has landed in it. */
  private async landed(chat: Conversation): Promise<Conversation> {
    if (this.opens !== undefined) return chat
    this.landing ??= this.land(chat)
    await this.landing
    return (await db.conversations.get(chat.id)) ?? chat
  }

  /** Puts the model and thinking level picked here, and the messages that waited, in the Main. */
  private async land(chat: Conversation) {
    const picks = {
      ...(this.picked ? { modelChoice: storedPick(this.pick) } : {}),
      ...(this.thinking ? { thinking: this.thinking } : {}),
    }
    this.chatId = chat.id
    if (Object.keys(picks).length) await markChat(chat.id, picks)
    await landMainless(this.profileId, chat.hermesSessionId)
  }

  private async ensureSession(): Promise<string> {
    if (this.session) return this.session
    if (this.opens === undefined) {
      const main = await this.landed(await this.mainToSend())
      this.session = main.hermesSessionId
      // The page opened on no Main, so what this one already holds is read now, beside the send.
      if (this.snap.noMain && !this.alive.signal.aborted) void this.open()
      return this.session
    }
    // The first send makes the chat: it takes the chooser's pick, the own-model marker included.
    const pick = this.picked ? storedPick(this.pick) : undefined
    const chat = await createChat(this.profileId, pick, {
      ...this.starts,
      ...(this.thinking ? { thinking: this.thinking } : {}),
    })
    this.chatId = chat.id
    const wasSession = this.session
    this.session = chat.hermesSessionId
    if (wasSession !== undefined && wasSession !== this.session)
      this.set({ pending: undefined, pendingStale: false })
    this.pendingMisses = 0
    this.copy = new SessionCopy(this.session)
    await this.copy.load()
    this.copy.confirm()
    this.keep()
    return this.session
  }

  private async follow(run: string) {
    const session = this.session
    if (!session) return
    const { signal } = this.alive
    let followed = run
    /** The newest event number received in this follow, so a reopened stream resumes after it. */
    let lastSeq: number | undefined
    this.following = followed
    this.lastEvent = Date.now()
    this.startQuietCheck()
    this.set({})
    let reconnects = 0
    /** The stream was let go of and the host could not say whether the run still goes. */
    let unsure = false
    /** The stream said it has no such run: the host's status, not this page, says where it stands. */
    let gone = false
    for (;;) {
      let ended = false
      let letGo = false
      // A phone or laptop that slept can come back holding a connection that died without closing:
      // let the stream go as the app wakes, and read the run again from the host's own account.
      const woken = new AbortController()
      const stopWaking = onWake(() => woken.abort())
      try {
        await followRun(
          this.connection,
          followed,
          (event) => {
            this.lastEvent = Date.now()
            if (typeof event.seq === "number") lastSeq = event.seq
            if (ENDINGS.includes(event.event)) ended = true
            if (event.event === "message.delta" || event.event === "reasoning.available") {
              this.scheduleDelta({ type: "run", event, at: Date.now() })
            } else {
              this.apply({ type: "run", event, at: Date.now() })
            }
            if (event.event === "tool.completed" && writesTodos(event)) this.readTodosSoon()
            // A helper set to work, or done with: its card says so without waiting for the turn's end.
            if (
              (event.event === "tool.started" || event.event === "tool.completed") &&
              event.tool === DELEGATE
            )
              this.readAgentsSoon(AGENTS_SOON)
            // A prompt the stream just raised: read the turn's rows so the card names the call's
            // own set, and stamp the moment it was last checked against the status.
            if (event.event === "clarify.request" || event.event === "approval.request") {
              const raised = this.snap.thread.waiting
              if (raised) {
                this.promptVerifiedAt = Date.now()
                this.armDeadline()
                if (raised.kind === "question") void this.readWaitingRows(raised.promptId)
              }
            }
          },
          AbortSignal.any([signal, woken.signal]),
          undefined,
          lastSeq,
        )
        // A stream that closes with no ending event says nothing about the run: the host's run list
        // does, and a phone that slept or a tunnel that dropped holds a dead connection like this.
        letGo = !ended
      } catch (error) {
        if (signal.aborted) return
        // A run the host keeps no stream for is not a run that ended: Hermes drops a live run's
        // transport minutes after nobody watches it and keeps its status. Ask the host whether it
        // still works (below) instead of closing the turn on this 404.
        if (error instanceof RunGone) {
          letGo = true
          gone = true
        } else if (
          error instanceof RunStalled ||
          error instanceof TypeError ||
          woken.signal.aborted
        )
          letGo = true
        else this.apply({ type: "failed", error: spoken(error, LOST) })
      } finally {
        stopWaking()
      }
      if (signal.aborted) return
      if (letGo) {
        const still = await readLiveRun(this.connection, session, signal)
        if (signal.aborted) return
        if (still === undefined) {
          // The host could not say: the shared poll joins the run again when it can.
          unsure = true
          this.joined.delete(followed)
        } else if (still !== null) {
          // The host still works this run but cannot stream it: its own word stands, so let go of
          // the run here rather than treat the shared answer naming it as stale work.
          if (gone && still === followed) {
            this.noStream.add(followed)
            this.joined.delete(followed)
            break
          }
          // The host still works a run: keep following it. The same run resumes after the last event
          // this page saw when the host numbers them, so the work already drawn stays as it is and
          // a long run does not replay its whole history again; a host that numbers nothing, or a
          // run that took over, is attached again so its replay starts on the right turn.
          const same = still === followed
          if (!same) {
            followed = still
            this.following = followed
            this.joined.add(followed)
            lastSeq = undefined
          }
          if (!same || lastSeq === undefined) this.apply({ type: "attach", run: followed })
          this.lastEvent = Date.now()
          void this.readWaiting(followed)
          if (reconnects++ < REJOIN_LIMIT) continue
          // A host whose streams keep ending at once hands the run back to the shared poll.
          this.joined.delete(followed)
        }
      }
      break
    }
    this.stopQuietCheck()
    this.chasing++
    if (signal.aborted) return
    this.apply({ type: "ended" })
    // Whatever the stream said, the host's transcript is what the turn was. The chat stays busy until
    // it lands, so a message sent meanwhile isn't wiped by the read of the turn before it.
    try {
      const rows = await readTranscript(this.connection, session, signal)
      if (!signal.aborted) {
        this.apply({ type: "transcript", rows, final: true, more: false, unsure })
        this.set({ todos: todosOf(rows) ?? undefined })
        this.noteReply()
      }
    } catch {
      if (!signal.aborted) this.apply({ type: "read-failed" })
    } finally {
      if (this.following === followed) this.following = undefined
      if (!signal.aborted) this.set({})
    }
    if (signal.aborted) return
    void this.readBehind()
    void this.readBeside()
    if (this.snap.thread.queue?.items.length) void this.pickUpQueue()
    void this.readFailure()
    void this.readCompactions()
  }

  /** The host's own words for a run that failed, which the transcript's notice doesn't carry. */
  private async readFailure() {
    const session = this.session
    if (!session) return
    const { signal } = this.alive
    const failure = await readSessionFailure(this.connection, session, signal)
    if (failure && !signal.aborted) this.apply({ type: "host-failure", ...failure })
  }

  /** The plugin's compaction record: its list offers the archive and its row ids mark summaries. */
  private async readCompactions() {
    const session = this.session
    if (!session) return
    const { signal } = this.alive
    const read = ++this.compactionsRead
    const compactions = await readSessionCompactions(this.connection, session, signal)
    if (signal.aborted || compactions === undefined || read !== this.compactionsRead) return
    if (equal(this.compactions, compactions)) return
    this.compactions = compactions
    const summaries = summaryRowsOf(compactions)
    if (sameSummaryRows(this.snap.thread.summaries, summaries)) this.set({})
    else this.apply({ type: "summaries", summaries })
  }

  /**
   * Asks for the to-do list again a little after a todo call, since Hermes writes the transcript row
   * the reader reads only after the tool round; a burst of calls asks once, after the last.
   */
  private readTodosSoon() {
    for (const timer of this.todoTimers) window.clearTimeout(timer)
    this.todoTimers = TODO_READS.map((ms) => window.setTimeout(() => void this.readList(), ms))
  }

  private async readList() {
    const session = this.session
    if (!session) return
    const { signal } = this.alive
    const todos = await readTodos(this.connection, session, signal)
    if (!signal.aborted && todos !== undefined) this.set({ todos })
  }

  /** Reads the helpers after `ms`; a read already waiting stands for this one. */
  private readAgentsSoon(ms: number) {
    if (this.agentsTimer !== undefined || this.alive.signal.aborted) return
    this.agentsTimer = window.setTimeout(() => {
      this.agentsTimer = undefined
      void this.readHelpers()
    }, ms)
  }

  private async readHelpers() {
    const session = this.session
    if (!session) return
    const { signal } = this.alive
    const agents = await readAgents(this.connection, session, signal)
    if (!signal.aborted && agents) this.landAgents(agents)
  }

  /** Draws the helpers, and reads them again while one is still at work, so its card moves on. */
  private landAgents(agents: Agent[]) {
    this.apply({ type: "agents", agents })
    if (agents.some((agent) => agent.status === "running")) this.readAgentsSoon(AGENTS_AGAIN)
  }

  /** The helpers the chat set to work and its queued messages; its to-do list comes from its rows. */
  private async readBeside() {
    const session = this.session
    if (!session) return
    const { signal } = this.alive
    const [agents, queue] = await Promise.all([
      readAgents(this.connection, session, signal),
      readQueue(this.connection, session, signal),
    ])
    if (signal.aborted) return
    if (agents) this.landAgents(agents)
    if (queue) this.apply({ type: "queue", ...queue })
  }

  /**
   * Reads the queue Hermes itself keeps for this chat (`plugin/pending.py`, ADR 0108) when the plugin
   * advertises `pending`: a turn a restart lost and the messages fenced behind it. A read the host
   * didn't answer twice in a row marks the card stale, so its control is not promised to work.
   */
  private async readPendingQueue() {
    const session = this.session
    if (!session) return
    const { signal } = this.alive
    const host = { baseUrl: this.connection.server, apiKey: this.connection.key }
    if (!(await hasFeature(host, "pending"))) return
    const next = await readPending(this.connection, session, signal)
    if (signal.aborted) return
    if (next === undefined) {
      this.pendingMisses += 1
      if (this.pendingMisses >= 2 && !this.snap.pendingStale) this.set({ pendingStale: true })
      return
    }
    this.pendingMisses = 0
    const stale = Boolean(this.snap.pendingStale)
    if (!equal(this.snap.pending, next) || stale) this.set({ pending: next, pendingStale: false })
  }

  /** Re-reads the pending queue at the chat's idle pace while this chat is open and in view. */
  private startPending() {
    this.stopPending()
    const tick = () => {
      this.pendingTimer = window.setTimeout(() => {
        const visible = typeof document === "undefined" || document.visibilityState === "visible"
        if (!this.alive.signal.aborted && visible && !this.snap.busy) void this.readPendingQueue()
        tick()
      }, CHAT_IDLE_MS)
    }
    tick()
  }

  private stopPending() {
    if (this.pendingTimer !== undefined) window.clearTimeout(this.pendingTimer)
    this.pendingTimer = undefined
  }

  /**
   * Acknowledges the lost turn the host named, so the messages behind it run, and takes what the
   * host answers now. Throws with the host's own words on a refusal, which the card draws.
   */
  async discardLost(admissionId: string): Promise<boolean> {
    const session = this.session
    if (!session) return false
    const next = await discardPending(this.connection, session, admissionId)
    this.pendingMisses = 0
    this.set({ pending: next, pendingStale: false })
    return true
  }
}

/**
 * Whether a finished call wrote the to-do list: the tool by its own name, or the bridge a deferred
 * tool runs through, whose result starts with the list (`plugin/todos.py` reads it so too). The
 * preview is cut at 500 characters, so the list's trailing revision can be gone.
 */
function writesTodos(event: RunEvent) {
  const tool = event.tool ?? ""
  const preview = event.preview ?? ""
  return TODO_TOOLS.has(tool) || (tool === "tool_call" && preview.includes('"todos"'))
}
