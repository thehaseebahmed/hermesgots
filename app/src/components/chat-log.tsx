/**
 * The log of a real chat: Detail 2's rows (your bubbles, the work line, the bot's words, a card for
 * each sub-agent), the status line with its rotating word while the bot works, the empty chat's
 * start and the to-do pill on the composer's edge.
 */
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
} from "react"
import { ChevronRightIcon, LayersIcon, ListChecksIcon } from "lucide-react"

import type { Bot } from "@/components/bots"
import {
  AnswerLine,
  BotText,
  CompactionLine,
  DayLine,
  Failed,
  MyBubble,
  RoutineMessage,
  ScrollToEnd,
  StatusLine,
  ThreadCard,
  WaitLine,
  WorkRow,
} from "@/components/chat-parts"
import { ActivityReveal, type ActivityWork } from "@/components/activity-rail"
import { AskedCard } from "@/components/asked-card"
import { StuckCard } from "@/components/browse-parts"
import { BrowseLive } from "@/components/browse-live"
import { PhoneLive } from "@/components/phone-live"
import { receiptOf } from "@/lib/clarify-receipt"
import { lightWords } from "@/components/lit-words"
import { StartEmpty } from "@/components/start-empty"
import { ChatSkeleton } from "@/components/chat-skeleton"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { cardsOf } from "@/chat-next/agents"
import type { ChatDriver, ChatSnapshot } from "@/chat-next/driver"
import type { SentFile } from "@/chat-next/fold"
import { loaderLook } from "@/chat-next/loader"
import {
  chatRows,
  doingNow,
  heldIn,
  withWork,
  type ChatRow,
  type Doing,
  type HeldRow,
} from "@/chat-next/rows"
import { progressOf, type SessionTodos } from "@/chat-next/todos"
import { equal } from "@/lib/equal"
import type { HostConnection } from "@/lib/plugin-info"
import type { PickNames } from "@/lib/remark-picks"
import { matches } from "@/lib/search"
import { useSkillNames } from "@/lib/skill-list"
import { cn } from "@/lib/utils"
import { useLogWindow } from "./log-window"
import { useRoutineRuns } from "./use-routine-runs"
import { useSendLift } from "./use-send-lift"

/** The canvas's rotating words: while the bot works, then while it writes. */
const MOOD = ["Untangling", "Weighing", "Squinting", "Plotting", "Mapping"]
const WRITE = ["Stitching", "Drafting", "Kneading", "Composing"]

/** The share of the visible chat below its end that shows Scroll to end. */
const SCROLL_TO_END_SHARE = 0.25

/** How many rows down from the top of the view are looked for when the archive lands. */
const ANCHORS = 8

/** How long after a tap its row changing height is put down to it: a little past a row's own move. */
const PRESS_MS = 400

/** What a tap opens or folds in a row: a button that says so, or anything inside open work. */
const EXPANDS = "[aria-expanded], .work-fold"

/** Whether more than a quarter of the visible chat sits below the log's end. */
const offEnd = (scroller: HTMLElement) =>
  scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight >
  scroller.clientHeight * SCROLL_TO_END_SHARE

/** Whether the scroller stands at its end, give or take a few px. */
const atEnd = (scroller: HTMLElement) =>
  scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 8

/** The log with the reply's words as they arrive: the one part of the page that draws for each. */
export function LiveChatLog({
  driver,
  ...log
}: { driver: ChatDriver } & Omit<ComponentProps<typeof ChatLog>, "snap" | "chat">) {
  const snap = useSyncExternalStore(driver.subscribe, driver.get)
  return <ChatLog {...log} chat={driver} snap={snap} />
}

/** A `/` that begins a word and is followed by one: a skill a message may name. */
const SLASH_WORD = /(^|\s)\/[^\s/@]/

/** Words looked for in the log: the messages that hold them are lit, and one is stood on. */
export interface Finding {
  words: readonly string[]
  /** Which of them, counted back from the newest, so older ones read in above don't move it. */
  back: number
  /** How many there are, and whether older messages are still being read. */
  onFound: (found: { of: number; looking: boolean }) => void
}

const NO_PLACES: string[] = []

export function ChatLog({
  bot,
  chat,
  snap,
  onOlder,
  onEarlier,
  onRetry,
  onResend,
  onRemove,
  onSteerQueued,
  onRemoveQueued,
  onThread,
  onAgent,
  openAgent,
  onOpenFile,
  onOpenMedia,
  onOpenRoutine,
  onOpenBrowserTab,
  onOpenPhone,
  onAnswer,
  session,
  host,
  cards,
  onOpenThread,
  calm,
  seams = true,
  onOpenActivity,
  onWorking,
  finding,
}: {
  bot: Bot
  /** What tells one chat from the next where the log stays up between them. */
  chat?: object
  snap: ChatSnapshot
  onOlder: () => void
  /** Reads the rows a compaction archived: on its own at the top of the log, or a retry's press. */
  onEarlier: () => void
  onRetry: (request: string) => void
  onResend: (row: Extract<ChatRow, { k: "unsent" }>) => void
  onRemove: (id: string) => void
  /** "Send now" on a queued message: into the reply as it goes. */
  onSteerQueued: (id: string) => void
  onRemoveQueued: (id: string) => void
  /** A reply's thread symbol: the message's words, for a thread that quotes them. */
  onThread?: (quote: string) => void
  /** A sub-agent's card tapped: its session, what it was asked and where it stands. */
  onAgent?: (agent: { session: string; title: string; sub: string; working: boolean }) => void
  /** The sub-agent whose work is open: its card's news goes to `onAgent` as the card changes. */
  openAgent?: string
  /** Opens a file a message carried, one the host saved, in the Previewer. */
  onOpenFile?: (file: SentFile) => void
  /** Opens one of a reply's MEDIA files in the Previewer. */
  onOpenMedia?: (path: string) => void
  /** Opens a routine's run, else the routine's own page. */
  onOpenRoutine?: (target: { runId?: string; jobId?: string }) => void
  /** Opens the tab of your Chrome a stuck bot asked you to take over, or one it is at work in. */
  onOpenBrowserTab?: (tab: number) => void
  /** Opens the bot's phone full screen. */
  onOpenPhone?: () => void
  /**
   * Sends a question whose wait ran out, and the reader's answer, as one text of its own; the call
   * that asked it has gone, so the answer travels as a message. Absent where nothing can be sent.
   */
  onAnswer?: (text: string) => Promise<boolean>
  /** The chat's session on the host, which names the tab of your Chrome its work is drawn from. */
  session?: string
  /** The bot's host, which signs the files a reply names. */
  host?: HostConnection
  /** Side threads started from Main chat, each a card under the message that started it. */
  cards?: ThreadLaunch[]
  /** Opens a side thread the card names. */
  onOpenThread?: (id: string) => void
  /** A simple chat: its steps stay out of the stream, in a pill under its last reply. */
  calm?: boolean
  /** Whether a compaction draws its divider: a bot's Main, one long chat by design, draws none. */
  seams?: boolean
  /** Opens one stretch of work in the activity rail. */
  onOpenActivity?: (work: ActivityWork) => void
  /** What the bot is doing now, for the pill and the live activity. */
  onWorking?: (doing: Doing) => void
  /** The words Search opened this chat at. */
  finding?: Finding
}) {
  const { thread, turns, busy, working, stopped, origin } = snap
  const openMediaRef = useRef(onOpenMedia)
  const openFileRef = useRef(onOpenFile)
  const openRoutineRef = useRef(onOpenRoutine)
  useEffect(() => {
    openMediaRef.current = onOpenMedia
    openFileRef.current = onOpenFile
    openRoutineRef.current = onOpenRoutine
  }, [onOpenMedia, onOpenFile, onOpenRoutine])
  const stableOpenMedia = useCallback((path: string) => openMediaRef.current?.(path), [])
  const botOpenMedia = onOpenMedia ? stableOpenMedia : undefined
  const threadRef = useRef(onThread)
  useEffect(() => {
    threadRef.current = onThread
  }, [onThread])
  const openReplyThread = useCallback((quote: string) => threadRef.current?.(quote), [])
  const botThread = onThread ? openReplyThread : undefined
  const routineJobs = useMemo(
    () =>
      Array.from(
        new Set(
          turns.flatMap((turn) => (turn.routine && turn.routineJobId ? [turn.routineJobId] : [])),
        ),
      ).sort(),
    [turns],
  )
  const needRoutineAll = useMemo(
    () => turns.some((turn) => turn.routine && !turn.routineName),
    [turns],
  )
  const routineRuns = useRoutineRuns(host, routineJobs, needRoutineAll)
  const rows = useMemo(
    () =>
      chatRows({
        turns,
        cards: thread.agents ? cardsOf(turns, thread.agents) : undefined,
        unsent: thread.unsent,
        running: working,
        stopped,
        answers: snap.answers,
        queued: thread.queue?.items,
        origin,
        thinking: thread.thinking,
        routine: routineRuns,
      }),
    [
      turns,
      thread.agents,
      thread.unsent,
      working,
      stopped,
      snap.answers,
      thread.queue,
      origin,
      thread.thinking,
      routineRuns,
    ],
  )
  /** A simple chat's rows, each reply carrying the stretch of work that made it; a code
   * session's rows as they are, its work block in place. */
  // A message naming a `/word` asks for the bot's skills, read once and shared with the composer, so
  // its bubble lights the skill the way the composer did.
  const wantsSkills = rows.some(
    (row) => (row.k === "me" || row.k === "unsent" || row.k === "queued") && SLASH_WORD.test(row.t),
  )
  const skills = useSkillNames(
    bot.id,
    host ? { server: host.baseUrl, key: host.apiKey } : undefined,
    wantsSkills,
  )
  const picksOf = (names?: string[]): PickNames | undefined =>
    skills.length || names?.length ? { skills, mentions: names ?? [] } : undefined
  const all = useMemo<{ row: ChatRow; work?: ActivityWork }[]>(
    () => (calm ? withWork(rows) : rows.map((row) => ({ row }))),
    [calm, rows],
  )
  /** The reply whose pill stands under it without a tap; older replies raise theirs on one. */
  const lastReply = all.findLast(({ row }) => row.k === "bot")?.row.id
  const waiting = thread.waiting
  const writes = writing(turns)
  const look = loaderLook({ working, busy, turns, agents: thread.agents })
  const log = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  // Search opened this chat at some words: the row it stands on keeps its run drawn, however far
  // from the screen it is, so the log can draw it before lighting it and bring it to the middle.
  const words = finding?.words
  const places = useMemo(
    () =>
      words?.length
        ? rows.flatMap((row) =>
            (row.k === "me" || row.k === "bot") && matches(row.t, words) ? [row.id] : [],
          )
        : NO_PLACES,
    [rows, words],
  )
  const place = finding && places[places.length - 1 - finding.back]
  const {
    runs,
    drawn,
    windowed,
    offsetOf,
    box: runBox,
  } = useLogWindow({
    chat,
    list: all,
    keep: place,
  })
  const hasRows = rows.length > 0

  // Follows new content while you're at the bottom; scrolled up, it leaves you where you are. The
  // log's own height is what it follows — words, a step, a folded command all grow it — rather than
  // one row's text, so nothing arriving at the end slips by. The scroller's padding is part of its
  // scrollHeight, so following its own end clears the floating box; watching the scroller too picks
  // up a footer that changed in the same frame as the log, after React commits its new padding. An
  // empty chat draws no log, so both the listener and the watcher go on once the first row is there.
  const pinned = useRef(true)
  /** Whether the Scroll to end control floats over the log. */
  const [showScrollToEnd, setShowScrollToEnd] = useState(false)
  /** Last observed scrollTop, so growth or a queued follow() scroll never reads as scrolling up. */
  const lastTop = useRef(0)
  /** How far the log's end sits below the scroller's top, kept for rows read in above. */
  const fromBottom = useRef<number>(undefined)
  /**
   * The log's own end in the scroller's frame, never the scroller's whole height: that carries the
   * composer's padding, so it grows when the composer does and a row read in above would restore
   * the reader by the composer's growth too. Measured off the log's box, typing leaves it alone.
   */
  const logEnd = () => {
    const box = log.current
    const scroller = end.current?.closest("main")
    if (!box || !scroller) return undefined
    return box.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top
  }
  /**
   * The messages at the top of the reader's view and where each stood, for rows that change around
   * them: `place` in the log's own column, which survives the rows moving. The order holds the
   * ones that start in the upper half of the view first.
   */
  const anchors = useRef<(HeldRow & { place: number })[]>([])
  /** Where a row stands under the scroller's top; a row that draws nothing, nowhere. */
  const topOf = (row: Element | null | undefined) => {
    const box = row?.firstElementChild
    const scroller = end.current?.closest("main")
    if (!box || !scroller) return undefined
    return box.getBoundingClientRect().top - scroller.getBoundingClientRect().top
  }
  const drawnRows = () => [...(log.current?.querySelectorAll("[data-row]") ?? [])]
  /**
   * Where row `at` of the list stands in the log's column: its drawn box when the page has layout,
   * else the window's heights, which stand in for the rows not drawn.
   */
  const placeAt = (at: number): number | undefined => {
    const column = log.current
    const one = all[at]
    if (!column || !one) return undefined
    const box = drawnRows().find((row) => row.getAttribute("data-row") === one.row.id)
    const drawn = box?.firstElementChild?.getBoundingClientRect()
    if (drawn && drawn.height > 0) return drawn.top - column.getBoundingClientRect().top
    return offsetOf(at)
  }
  /** Which drawn row the top of the view cuts through. They stand in order, so halving finds it. */
  const rowAtEdge = (boxes: Element[]) => {
    let from = 0
    let to = boxes.length - 1
    while (from < to) {
      const at = (from + to + 1) >> 1
      if ((topOf(boxes[at]) ?? Infinity) <= 0) from = at
      else to = at - 1
    }
    return from
  }
  /** Whether a row starts in the upper half of the view, so it is the one being read. */
  const startsInView = (scroller: HTMLElement, top: number) =>
    top >= 0 && top < scroller.clientHeight / 2
  /**
   * What is kept still while the rest changes height: a row, or the part of it at the top of the
   * view where one row fills it. Each has where it stood in the log's column.
   */
  const hold = useRef<{
    row: Element
    place: number
    part?: { box: Element; place: number }
    /** Where the scroller stood, for a chat grown too short to stand there. */
    top: number
  }>(undefined)
  /** The row last tapped to open or fold something, with its height and the log's at the tap. */
  const pressed = useRef<{ row: Element; until: number; tall: number; log: number }>(undefined)
  const tallOf = (box: Element | null | undefined) => box?.getBoundingClientRect().height ?? 0
  const pressNow = () => {
    const press = pressed.current
    return press && press.until > Date.now() && press.row.isConnected ? press : undefined
  }
  const columnTop = (box: Element | null | undefined) => {
    if (!box?.isConnected || !log.current) return undefined
    return box.getBoundingClientRect().top - log.current.getBoundingClientRect().top
  }
  /** The innermost part of `row` that the top of the view cuts through or that starts under it. */
  const partAtEdge = (scroller: HTMLElement, row: Element) => {
    const edge = scroller.getBoundingClientRect().top
    let part: Element | undefined
    let within = row.firstElementChild
    while (within) {
      const next = [...within.children].find((one) => {
        const box = one.getBoundingClientRect()
        return box.height > 0 && box.bottom > edge
      })
      if (!next) break
      part = next
      if (next.getBoundingClientRect().top >= edge) break
      within = next
    }
    return part
  }
  const markHold = (scroller: HTMLElement, boxes = drawnRows(), from = rowAtEdge(boxes)) => {
    let row = pressNow()?.row
    let part: Element | undefined
    if (!row) {
      // A few, since a row can draw nothing.
      row = boxes
        .slice(from, from + ANCHORS)
        .find((one) => startsInView(scroller, topOf(one) ?? -1))
      if (!row && boxes[from]) {
        row = boxes[from]
        part = partAtEdge(scroller, row)
      }
    }
    const place = columnTop(row?.firstElementChild)
    const partPlace = columnTop(part)
    hold.current =
      row && place !== undefined
        ? {
            row,
            place,
            part: part && partPlace !== undefined ? { box: part, place: partPlace } : undefined,
            top: scroller.scrollTop,
          }
        : undefined
  }
  /** Scrolls for the reader, noted so that it never reads as their own scroll to the end. */
  const shift = (scroller: HTMLElement, to: number) => {
    scroller.scrollTop = to
    lastTop.current = scroller.scrollTop
  }
  /** What stands above the held row changed height: the page moves by as much, so it stays put. */
  const keepHold = (scroller: HTMLElement) => {
    const held = hold.current
    if (!held) return
    const part = columnTop(held.part?.box)
    const now = part ?? columnTop(held.row.firstElementChild)
    if (now === undefined) return
    const was = part !== undefined && held.part ? held.part.place : held.place
    // A chat grown shorter pulls the reader up to its new end, which is no scroll of theirs.
    const top = scroller.scrollTop
    const pulled = top < held.top && scroller.scrollHeight - top - scroller.clientHeight < 1
    const to = (pulled ? held.top : top) + now - was
    if (Math.abs(to - top) >= 0.5) shift(scroller, to)
  }
  const markPlace = useEffectEvent((scroller: HTMLElement, boxes: Element[], from: number) => {
    // A few, since the first can be one the archive leaves out.
    const held = drawn.slice(from, from + ANCHORS).flatMap(({ at: rowAt, entry: { row } }, at) => {
      if (row.k !== "me" && row.k !== "bot") return []
      const top = topOf(boxes[from + at])
      const place = placeAt(rowAt)
      return top !== undefined && place !== undefined
        ? [{ row, below: all.length - 1 - rowAt, top, place }]
        : []
    })
    // A turn put in right under a message whose end is all that shows would push down what is being
    // read: one that starts in the upper half of the view is held before it.
    const starts = ({ top }: { top: number }) => startsInView(scroller, top)
    anchors.current = [...held.filter(starts), ...held.filter((one) => !starts(one))].map(
      ({ row, below, place }) => ({ row, below, place }),
    )
  })
  /** Notes where a reader scrolled away stands, for whatever changes around them next. */
  const remember = useEffectEvent((scroller: HTMLElement) => {
    const boxes = drawnRows()
    const from = rowAtEdge(boxes)
    fromBottom.current = logEnd() ?? fromBottom.current
    markPlace(scroller, boxes, from)
    markHold(scroller, boxes, from)
  })
  // Settled a beat after the host's first read: the render that brings the device's copy up to date
  // is still "opening", so a work row it finds over folds in place rather than on screen.
  const read = Boolean(snap.read)
  const [settled, setSettled] = useState(read)
  if (!read && settled) setSettled(false)
  useEffect(() => {
    if (!read) return
    const timer = window.setTimeout(() => setSettled(true), 0)
    return () => window.clearTimeout(timer)
  }, [read])
  const follow = (scroller: HTMLElement) => {
    const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
    if (Math.abs(scroller.scrollTop - max) < 0.5) {
      lastTop.current = scroller.scrollTop
      return
    }
    scroller.scrollTop = max
    lastTop.current = scroller.scrollTop
  }
  /**
   * Whether the row the reader just opened has pushed the end off screen by its own growth. Words
   * that arrived meanwhile don't count: those are followed.
   */
  const outgrown = (scroller: HTMLElement) => {
    const press = pressNow()
    if (!press || atEnd(scroller)) return false
    const grown = tallOf(press.row.firstElementChild) - press.tall
    const before = scroller.scrollHeight - (tallOf(log.current) - press.log)
    return grown > 0 && grown > scroller.clientHeight - before
  }
  /** The log or its scroller changed height: follows the end, or keeps the reader's row in place. */
  const settle = useEffectEvent((scroller: HTMLElement) => {
    if (pinned.current && !outgrown(scroller)) return follow(scroller)
    pinned.current = false
    keepHold(scroller)
    // The reader folded a row back to the end, so they are at it again.
    const press = pressNow()
    if (press && tallOf(press.row.firstElementChild) < press.tall && atEnd(scroller)) {
      pinned.current = true
      setShowScrollToEnd(false)
      return follow(scroller)
    }
    remember(scroller)
    setShowScrollToEnd(offEnd(scroller))
  })
  // Rows' ids repeat in the next chat, so nothing held or tapped in this one carries over.
  useLayoutEffect(() => {
    hold.current = undefined
    pressed.current = undefined
  }, [chat])
  useLayoutEffect(() => {
    const scroller = end.current?.closest<HTMLElement>("main")
    if (!hasRows || !scroller) return
    const onScroll = () => {
      const following = pinned.current
      const top = scroller.scrollTop
      // A chat that got shorter can leave its end on screen too; only the reader's own scroll down
      // to it asks to follow it.
      const at = atEnd(scroller) && (pinned.current || top > lastTop.current + 0.5)
      if (at) {
        lastTop.current = top
        pinned.current = true
        setShowScrollToEnd(false)
      } else if (pinned.current && Math.abs(top - lastTop.current) < 0.5) {
        // A programmatic follow() queues an asynchronous scroll event; if new content arrived
        // before it fired (or the viewport shrank while pinned), scrollTop itself did not move.
        settle(scroller)
      } else {
        lastTop.current = top
        pinned.current = false
        setShowScrollToEnd(offEnd(scroller))
      }
      if (!pinned.current) {
        // A row above can have changed height since the last scroll, and this comes before the
        // watcher below reports it.
        if (!following) keepHold(scroller)
        remember(scroller)
      }
    }
    scroller.addEventListener("scroll", onScroll, { passive: true })
    return () => scroller.removeEventListener("scroll", onScroll)
  }, [hasRows])
  useLayoutEffect(() => {
    const box = log.current
    const scroller = end.current?.closest<HTMLElement>("main")
    if (!hasRows || !box || !scroller) return
    if (pinned.current) follow(scroller)
    if (typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => settle(scroller))
    watch.observe(box)
    watch.observe(scroller)
    return () => watch.disconnect()
  }, [hasRows])

  const sent = useMemo(
    () =>
      rows.flatMap((row) =>
        row.k === "me" || row.k === "unsent" || row.k === "queued"
          ? [{ id: row.id, words: row.t }]
          : [],
      ),
    [rows],
  )
  // Ahead of the effects that follow the end, so the lift sees how far the log jumps to its row.
  useSendLift({ chat, log, sent, toEnd: () => jumpToEnd() })

  // Sending a message brings the log to it, even from part-way up: your own message at the end is
  // worth leaving the older rows you were reading for.
  const lastId = rows.at(-1)?.id
  const lastSeen = useRef<string>(undefined)
  useLayoutEffect(() => {
    const before = lastSeen.current
    lastSeen.current = lastId
    if (before === undefined || before === lastId || !rows.some((row) => row.id === before)) return
    const last = rows.at(-1)
    if (last?.k !== "me" && last?.k !== "unsent" && last?.k !== "queued") return
    const scroller = end.current?.closest<HTMLElement>("main")
    if (!scroller) return
    pinned.current = true
    setShowScrollToEnd(false)
    follow(scroller)
  }, [lastId, rows])

  // Keep the end pinned synchronously when rows or the status line commit, before paint and before
  // any pending scroll event can observe a taller log at the old scrollTop.
  useLayoutEffect(() => {
    const scroller = end.current?.closest<HTMLElement>("main")
    if (!hasRows || !scroller || !pinned.current) return
    settle(scroller)
  }, [hasRows, rows, drawn, working, waiting])

  /** Returns a chat scrolled away to its newest message, and follows it again. */
  const jumpToEnd = () => {
    const scroller = end.current?.closest<HTMLElement>("main")
    if (!scroller) return
    pinned.current = true
    setShowScrollToEnd(false)
    follow(scroller)
  }

  // The host's archive takes the place of rows already drawn, so it can add or drop some in the
  // middle of the log, above the reader or below: the row being read stays where it was.
  const keepPlace = useEffectEvent(() => {
    const scroller = end.current?.closest("main")
    if (pinned.current || !scroller) return
    const allRows = all.map(({ row }) => row)
    for (const held of anchors.current) {
      const row = heldIn(held, allRows)
      const at = row ? all.findIndex((one) => one.row === row) : -1
      const now = at >= 0 ? placeAt(at) : undefined
      if (now === undefined) continue
      shift(scroller, scroller.scrollTop + now - held.place)
      markHold(scroller)
      fromBottom.current = logEnd() ?? fromBottom.current
      return
    }
  })
  const { archived } = thread
  useLayoutEffect(() => keepPlace(), [archived])

  // Older rows read in above keep what you were looking at where it was: the page doesn't jump to
  // them, so reaching the top reads more without the log seeming to load afresh. A windowed log
  // holds the reader's row by its id, through the stand-ins the page lands above, since its rows'
  // heights are estimates until each run is drawn once.
  const firstSeen = useRef<string>(undefined)
  const firstRow = all.find(({ row }) => row.k !== "day")?.row.id
  const holdRead = useEffectEvent((before: string | undefined) => {
    if (pinned.current) return
    const scroller = end.current?.closest("main")
    // Only rows read in above the one that was first: another chat's rows start where they start.
    const readAbove =
      before !== undefined && before !== firstRow && rows.some((r) => r.id === before)
    if (scroller && readAbove) {
      const held = anchors.current[0]
      const at = held ? all.findIndex((one) => one.row.id === held.row.id) : -1
      const now = windowed && at >= 0 ? placeAt(at) : undefined
      if (held && now !== undefined) shift(scroller, scroller.scrollTop + now - held.place)
      else if (fromBottom.current !== undefined) {
        const end = logEnd()
        if (end !== undefined) shift(scroller, scroller.scrollTop + end - fromBottom.current)
      }
      markHold(scroller)
      const end = logEnd()
      if (end !== undefined) fromBottom.current = end
    } else {
      const now = logEnd()
      if (now !== undefined) fromBottom.current = now
    }
  })
  useLayoutEffect(() => {
    const before = firstSeen.current
    firstSeen.current = firstRow
    holdRead(before)
  }, [firstRow, rows])

  // Asks for older rows again when the top of the log comes into view: the walk below reads what it
  // can by itself, so this is the retry after one that failed, once the top leaves view and returns.
  const partial = Boolean(thread.partial)
  const older = useEffectEvent(onOlder)
  useEffect(() => {
    const mark = top.current
    if (!hasRows || !mark || !partial || typeof IntersectionObserver === "undefined") return
    const watcher = new IntersectionObserver((seen) => {
      if (seen.some((one) => one.isIntersecting)) older()
    })
    watcher.observe(mark)
    return () => watcher.disconnect()
  }, [hasRows, partial])
  // A compacted chat's archived rows come in once the reader reaches the top of what is held, as the
  // older pages do, rather than behind a button; only a read that failed asks for a press.
  const earlier = useEffectEvent(onEarlier)
  const archive = snap.earlier === "idle" && !partial && !snap.older
  useEffect(() => {
    const mark = top.current
    if (!hasRows || !mark || !archive || typeof IntersectionObserver === "undefined") return
    const watcher = new IntersectionObserver((seen) => {
      if (seen.some((one) => one.isIntersecting)) earlier()
    })
    watcher.observe(mark)
    return () => watcher.disconnect()
  }, [hasRows, archive])
  // Reads the older pages in on its own until the chat is whole, so a reader never has to reach the
  // top for each page. The walk owns its chain while it runs; a failed or fruitless read stops it
  // here, and the top's watcher is what tries again once the reader goes back there.
  const held = thread.rows.length
  const asked = useRef<number>(undefined)
  useEffect(() => {
    if (!hasRows || !partial) return
    if (snap.older) {
      asked.current = held
      return
    }
    if (asked.current === held) return
    asked.current = held
    older()
  }, [hasRows, partial, snap.older, held])

  // Search opened this chat at some words: the messages that hold them are lit and one is brought to
  // the middle, once its row is drawn. Nothing newer holding them, the archive is read for them too.
  const looking = partial || snap.older || snap.earlier === "reading"
  const tellFound = useEffectEvent(finding?.onFound ?? (() => undefined))
  const finds = Boolean(words?.length)
  useEffect(() => {
    if (finds) tellFound({ of: places.length, looking })
  }, [finds, places.length, looking])
  const archiveAsked = useRef<readonly string[]>(undefined)
  useEffect(() => {
    if (!words?.length || places.length || !archive || archiveAsked.current === words) return
    archiveAsked.current = words
    earlier()
  }, [words, places.length, archive])
  const stood = useRef<{ words: readonly string[]; back: number }>(undefined)
  useEffect(() => {
    const box = log.current
    if (!box || !words?.length || !finding) return
    const now = drawnRows().find((row) => row.getAttribute("data-row") === place)
    const { back } = finding
    if (now?.firstElementChild && (stood.current?.words !== words || stood.current.back !== back)) {
      stood.current = { words, back }
      pinned.current = false
      now.firstElementChild.scrollIntoView?.({ block: "center" })
      const scroller = box.closest("main")
      if (scroller) markHold(scroller)
      fromBottom.current = logEnd() ?? fromBottom.current
    }
    return lightWords(box, words, now)
  }, [words, finding, place, rows, drawn])

  // What the bot is doing now, in its own words. A simple chat wears it on the pill under its coin,
  // so a reader can see it without the stream filling up. The rows are new objects for every word of
  // a reply, so it is told only when it says something new, and again for each chat this log draws.
  const doing = doingNow(rows, {
    working,
    turn: `t${origin + turns.length - 1}`,
    last: turns.at(-1),
  })
  const tellWorking = useEffectEvent(onWorking ?? (() => undefined))
  const told = useRef<{ chat?: object; now: Doing }>(undefined)
  useEffect(() => {
    const now = { line: doing.line, work: doing.work }
    if (told.current?.chat === chat && equal(told.current?.now, now)) return
    told.current = { chat, now }
    tellWorking(now)
  }, [chat, doing.line, doing.work])

  // The open sub-agent's sheet follows its card, so its status, and whether it still reads, stay true.
  const live = openAgent
    ? rows.find((row) => row.k === "helper" && row.agent === openAgent)
    : undefined
  const card = live?.k === "helper" ? live : undefined
  const tell = useEffectEvent(onAgent ?? (() => undefined))
  useEffect(() => {
    if (card?.agent)
      tell({ session: card.agent, title: card.t, sub: card.sub, working: Boolean(card.working) })
  }, [card?.agent, card?.t, card?.sub, card?.working])

  if (!rows.length && !cards?.length) {
    // A bot with no Main yet on an away host shows its empty start; the dock says its host couldn't
    // make the chat.
    if (snap.noMain && snap.away) return <StartEmpty bot={bot} />
    if (snap.away && !snap.hasCopy)
      return <ChatSkeleton label="This chat isn’t on your device yet." />
    return <StartEmpty bot={bot} failed={thread.error} />
  }

  const draw = ({ row, work }: (typeof all)[number]) => {
    switch (row.k) {
      case "day":
        return <DayLine label={row.t} />
      case "compaction":
        return seams ? <CompactionLine /> : null
      case "me":
        return (
          <MyBubble
            text={row.t}
            at={row.at}
            picks={picksOf(row.names)}
            botName={bot.name}
            files={row.files?.map((file) => file.name)}
            opens={row.files?.map((file) => Boolean(file.path))}
            onOpenFile={
              onOpenFile && row.files?.some((file) => file.path)
                ? (at) => {
                    const file = row.files?.[at]
                    if (file?.path) openFileRef.current?.(file)
                  }
                : undefined
            }
          />
        )
      case "unsent":
        return (
          <MyBubble
            text={row.t}
            state="failed"
            todo={row.row.todo}
            picks={picksOf()}
            botName={bot.name}
            files={row.row.attachments.map((file) => file.name)}
            onAgain={() => onResend(row)}
            waiting={busy}
            onRemove={() => onRemove(row.id)}
          />
        )
      case "bot": {
        const made = work
        const reply = row.routine ? (
          <RoutineMessage
            text={row.t}
            caret={row.caret}
            stopped={row.stopped}
            at={row.at}
            thread={row.quote}
            onThread={botThread}
            host={host}
            onOpenMedia={botOpenMedia}
            routine={{
              ...row.routine,
              onOpen:
                row.routine.runId || row.routine.jobId
                  ? () =>
                      openRoutineRef.current?.({
                        runId: row.routine!.runId,
                        jobId: row.routine!.jobId,
                      })
                  : undefined,
            }}
          />
        ) : (
          <BotText
            text={row.t}
            caret={row.caret}
            stopped={row.stopped}
            at={row.at}
            thread={row.quote}
            onThread={botThread}
            host={host}
            onOpenMedia={botOpenMedia}
          />
        )
        if (!calm || row.caret) return reply
        return (
          <ActivityReveal work={made} onOpen={onOpenActivity} latest={row.id === lastReply}>
            {reply}
          </ActivityReveal>
        )
      }
      case "work":
        return (
          <WorkRow
            title={row.title}
            sub={row.sub}
            added={row.added}
            removed={row.removed}
            steps={row.steps}
            done={row.done}
            stopped={row.stopped}
            still={!settled}
          />
        )
      case "helper":
        return (
          <ThreadCard
            title={row.t}
            sub={row.sub}
            onOpen={
              row.agent && onAgent
                ? () =>
                    onAgent({
                      session: row.agent!,
                      title: row.t,
                      sub: row.sub,
                      working: Boolean(row.working),
                    })
                : undefined
            }
          />
        )
      case "asked": {
        const model = receiptOf(row.call)
        return model ? <AskedCard key={row.id} bot={bot} model={model} onAnswer={onAnswer} /> : null
      }
      case "browsing":
        return (
          <BrowseLive
            name={bot.name}
            host={host}
            chat={session}
            live={row.live}
            onOpen={onOpenBrowserTab}
          />
        )
      case "phoning":
        return <PhoneLive name={bot.name} host={host} live={row.live} onOpen={onOpenPhone} />
      case "stuck":
        return (
          <StuckCard
            bot={bot}
            message={row.message}
            onOpen={row.open && onOpenBrowserTab ? () => onOpenBrowserTab(row.tab) : undefined}
          />
        )
      case "queued": {
        const id = row.id.slice(2)
        return (
          <MyBubble
            text={row.t}
            state="queued"
            picks={picksOf()}
            botName={bot.name}
            onAgain={row.pending || !busy ? undefined : () => onSteerQueued(id)}
            onRemove={row.pending ? undefined : () => onRemoveQueued(id)}
          />
        )
      }
      case "answer":
        return <AnswerLine text={row.t} deny={row.deny} />
      case "failed":
        return (
          <Failed
            id={row.id}
            text={row.t}
            failureClass={row.failureClass}
            retryable={row.retryable}
            resetsAt={row.resetsAt}
            attempts={row.attempts}
            at={row.at}
            onRetry={busy || !row.request ? undefined : () => onRetry(row.request)}
          />
        )
    }
  }

  return (
    <div
      ref={log}
      role="log"
      aria-live="polite"
      onClickCapture={(press) => {
        const target = press.target as Element
        const row = target.closest(EXPANDS)?.closest("[data-row]")
        const scroller = target.closest("main")
        if (!row || !scroller) return
        pressed.current = {
          row,
          until: Date.now() + PRESS_MS,
          tall: tallOf(row.firstElementChild),
          log: tallOf(log.current),
        }
        markHold(scroller)
      }}
      // The log keeps the reader's row in place itself; the browser doing it too moves it twice.
      className="relative mx-auto flex max-w-[672px] flex-col gap-4 [overflow-anchor:none]"
    >
      <div ref={top} aria-hidden className="h-px" />
      {snap.earlier === "failed" && (
        <div className="flex shrink-0 justify-center">
          <Button data-earlier variant="ghost" size="sm" onClick={onEarlier}>
            Couldn’t load earlier messages. Try again
          </Button>
        </div>
      )}
      {(snap.older || snap.earlier === "reading") && (
        <div
          data-loading-older
          className="pointer-events-none absolute inset-x-0 -top-4 z-10 flex justify-center"
        >
          <span className="rounded-full bg-background/90 p-2 shadow-sm">
            <Spinner
              aria-label="Loading earlier messages"
              className="size-4 text-muted-foreground"
            />
          </span>
        </div>
      )}
      {runs.map((run) =>
        run.drawn ? (
          <div key={run.key} ref={runBox(run.key)} className="flex flex-col gap-4">
            {run.entries.map((one) => (
              <div key={one.row.id} data-row={one.row.id} className="contents">
                {draw(one)}
              </div>
            ))}
          </div>
        ) : (
          <div
            key={run.key}
            ref={runBox(run.key)}
            aria-hidden
            data-rows-away={run.entries.length}
            className="rows-away"
            style={{ height: run.tall, backgroundSize: `100% ${run.tall / run.entries.length}px` }}
          />
        ),
      )}
      {cards?.map((card) => (
        <LaunchCard key={card.key} card={card} onOpen={onOpenThread} />
      ))}
      {waiting ? (
        <WaitLine
          text={
            waiting.kind === "approval"
              ? `${bot.name} needs your OK below`
              : `${bot.name} has a question for you below`
          }
        />
      ) : (
        working && (
          <div data-slot="status-gap" className="mt-4">
            <WorkingStatus look={look} writes={writes} />
          </div>
        )
      )}
      {showScrollToEnd && <ScrollToEnd onClick={jumpToEnd} />}
      <div ref={end} aria-hidden />
    </div>
  )
}

/** A side thread Main chat started with `/thread`: its name, and where it stands. */
export interface ThreadLaunch {
  /** Its own key while the chat it makes has no id yet. */
  key: string
  title: string
  /** The chat's id, once the first message made it. */
  id?: string
  working: boolean
  failed?: boolean
}

/** The compact card a `/thread` leaves in Main: the thread's name, and a tap opens it. */
export function LaunchCard({
  card,
  onOpen,
}: {
  card: ThreadLaunch
  onOpen?: (id: string) => void
}) {
  const line = !card.id
    ? "Starting…"
    : card.failed
      ? "Couldn’t start it · Open to try again"
      : card.working
        ? "Running in a side thread · Tap to open"
        : "Ready in side thread · Tap to open"
  return (
    <button
      type="button"
      aria-disabled={!card.id || undefined}
      onClick={() => card.id && onOpen?.(card.id)}
      className="flex w-full items-center gap-3 rounded-2xl bg-muted/70 px-4 py-3 text-left ring-1 ring-border transition-colors hover:bg-accent aria-disabled:opacity-70 aria-disabled:hover:bg-muted/70"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-(--hub-soft) text-(--hub-fg)">
        <LayersIcon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{card.title}</span>
        <span className="block truncate text-xs text-muted-foreground">{line}</span>
      </span>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
}

/**
 * A simple chat's rows with each reply paired to the stretch of work just above it, and those
 * stretches left out: the reply's own tap is where the steps are read from.
 */
/** The bot is writing words, rather than working: its last part is text. */
function writing(turns: ChatSnapshot["turns"]) {
  const last = turns.at(-1)?.parts.at(-1)
  return last?.kind === "text" && last.text.length > 0
}

/** One of the canvas's words, moving on every few seconds while the bot works. */
function useRotatingWord(busy: boolean, writes: boolean) {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!busy) return
    const timer = setInterval(() => setTick((n) => n + 1), 3200)
    return () => clearInterval(timer)
  }, [busy])
  const words = writes ? WRITE : MOOD
  return words[tick % words.length]
}

/** Isolated leaf so the rotating word timer does not re-render the chat log. */
function WorkingStatus({
  look,
  writes,
}: {
  look: Parameters<typeof StatusLine>[0]["look"]
  writes: boolean
}) {
  const word = useRotatingWord(true, writes)
  return <StatusLine look={look} word={word} />
}

/** The agent's to-do list: how far along it is, and the list a tap away. */
export function TodoPill({ todos }: { todos: Pick<SessionTodos, "items" | "progress"> }) {
  const [open, setOpen] = useState(false)
  const { done, total } = progressOf(todos)
  return (
    <div className="flex flex-col gap-2">
      {open && (
        <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-2xl bg-muted/60 p-3 text-sm">
          {todos.items.map((item) => (
            <li
              key={item.id}
              style={{ paddingInlineStart: `${item.depth * 1}rem` }}
              className={cn(
                item.status === "completed" && "text-muted-foreground line-through",
                item.status === "cancelled" && "text-muted-foreground",
                item.status === "in_progress" && "font-medium",
              )}
            >
              {item.content}
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="inline-flex h-11 items-center gap-1.5 self-start rounded-full bg-muted px-3 text-xs font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
      >
        <ListChecksIcon aria-hidden className="size-3.5" /> {done} of {total} to-dos done
      </button>
    </div>
  )
}
