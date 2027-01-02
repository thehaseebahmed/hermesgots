/**
 * Chat with a real bot: the log Detail 2 draws (your bubbles, the work line, the bot's words, a card
 * for each helper), the status line with its rotating word while it works, and the composer that
 * sends, and stops while it works. The hub draws the log in its middle and the composer in its dock,
 * so this hands back both.
 */
import { useNavigate } from "react-router"
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  type RefObject,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { useDismissChatPushes } from "@/lib/push"
import { countDay } from "@/lib/leaderboard-invitation"
import { tell } from "@/lib/tell"

import type { Bot } from "@/components/bots"
import { ActivityRail, type ActivityWork } from "@/components/activity-rail"
import { BotCoin } from "@/components/bot-coin"
import { VoiceProvider } from "@/components/block-actions"
import { LiveChatLog, TodoPill, type ThreadLaunch } from "@/components/chat-log"
import { ChatSkeleton } from "@/components/chat-skeleton"
import { DraftComposer, EdgeNote, SendChoice } from "@/components/composer"
import { ComposerSteps } from "@/components/composer-steps"
import { QueuePausedCard } from "@/components/docked-cards"
import { ModelChooser, ModelPill } from "@/components/model-picker"
import { NextQuestionCard, PromptDock, type PromptAnswer } from "@/components/prompt-dock"
import { NoMainCard } from "@/components/no-main-card"
import { useDevice } from "@/components/responsive"
import { PickMenu } from "@/components/pick-menu"
import { usePickKeys } from "@/components/use-pick-keys"
import { Presence } from "@/components/presence"
import { BottomSheet, PlusSheet } from "@/components/sheets"
import { SubAgentSheet } from "./sub-agent-sheet"
import { EffortPicker, ThinkingCard } from "@/components/thinking-meter"
import { useChatUsage } from "@/lib/use-chat-usage"
import { useNow } from "@/components/use-now"
import { chatNotice } from "@/lib/provider-usage"
import { ChatUsageCard, UsageNote, UsageRing } from "@/components/usage-chat"
import { useThinking } from "@/lib/use-thinking"
import { speak } from "@/chat-next/api"
import { useFinding } from "@/screens/use-finding"
import { useVoiceTake } from "@/screens/use-voice-take"
import { storedPick } from "@/lib/model-pick"
import type { ThreadStartCarry } from "@/lib/thread-start-carry"
import { stopSpeaking, type Speaker } from "@/lib/host-speak"
import { stage, type Staged } from "@/chat-next/attach"
import { ChatDriver, type ChatSnapshot } from "@/chat-next/driver"
import { pausedQueue } from "@/chat-next/pending"
import { pickMarks, pickToken, withPick } from "@/chat-next/pick-token"
import { settledWork, type Doing } from "@/chat-next/rows"
import type { Conversation, ModelChoice } from "@/lib/db"
import { CATCH_UP_MS, SAFETY_MS } from "@/lib/freshness"
import { NO_PROFILES, useHostChanges } from "@/lib/host-stream"
import { takeHostTitle } from "@/lib/thread-lines"
import { countRefusal, MAX_ATTACHMENTS } from "@/lib/attachment-caps"
import type { Attachment } from "@/lib/chat-records"
import {
  NO_RUNS,
  expectWorking,
  expectWorkingUntilSeen,
  onRunsAnswer,
  refreshRuns,
  settleWorking,
  useHostRuns,
} from "@/lib/live-runs"
import { endedWith, useNoticeNews } from "@/lib/notice-news"
import { recordRead } from "@/lib/read-sync"
import { fileNameOf } from "@/lib/media-kind"
import { mediaImages } from "@/lib/media-parts"
import { routineRunPath } from "@/lib/legacy-paths"
import { hostSpeaks, usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { useContinuousTalk } from "@/components/continuous-talk-provider"
import type { ModeControl } from "@/lib/session-work"
import { randomId } from "@/lib/utils"
import type { Turn } from "@/chat-next/fold"
import { useCallPanel } from "@/components/call-panel"
import { usePreviewer, type HostFile } from "@/screens/use-previewer"
import type { Mention } from "@/lib/mention-marker"
import { useLeaderboardInvitation } from "@/screens/use-leaderboard-invitation"
import { usePicks } from "@/screens/use-picks"
import { XIcon, FileIcon } from "lucide-react"
import { afterPageMoves, morphCoin, useHoldPage } from "@/lib/motion"
import { useOnline, useReach } from "@/lib/use-reach"
import { Draft, useDraftWith } from "@/lib/draft"
import { keepPress } from "@/lib/send-lift"
import { useComposerModelPickerShown } from "@/lib/use-developer-settings"
import { useModelMenu } from "@/lib/use-model-menu"
import { useChat, useProfile } from "@/lib/shared-records"
import { play } from "@/lib/sounds"

/** How long the dock holds a call's card place for its next question before giving it back. */
const BETWEEN_MS = 5_000

const CHAT_KINDS = ["session", "title"] as const

const HostSttPracticeTip = lazy(() =>
  import("@/components/host-stt-practice-tip").then((m) => ({ default: m.HostSttPracticeTip })),
)

export interface ChatPlace {
  /** The bot as the header draws it: busy while it works. */
  bot: Bot
  log: ReactNode
  dock: ReactNode
  /** A sheet over the whole screen: the + button's, or a held message's. */
  sheet: ReactNode
  /** The activity's panel when it is open on a bigger screen, else nothing. */
  aside?: ReactNode
  /** The live activity's sheet, shown wherever the status pill can open it. */
  activitySheet?: ReactNode
  /** The sheets with a page's own parts: a coding session's mode switches in the + menu. */
  sheetWith: (extra: { mode?: ModeControl }) => ReactNode
  /** What a simple chat is doing now, in the bot's own words: the pill under its face. */
  workingLine?: string
  /** Opens the live activity, from that pill; nothing while the bot has no step to show. */
  openActivity?: () => void
  /**
   * What the chat holds, for a page that draws more of it, such as a session's work. The reply being
   * written can be some words behind (`ChatDriver.page`).
   */
  snap?: ChatSnapshot
  /** Whether the thread holds words or a send yet; a blank new thread draws no thread header. */
  said: boolean
  /**
   * A new thread that starts a coding session, with the project's name where it is known: from
   * Code's start box, or a page that opened it in a project.
   */
  session?: { name?: string }
  /** Sends a message as the box would, such as a plan's go-ahead. */
  say: (words: string) => Promise<void>
  /** Puts a host file in the box as an attachment for the next message; false when it can't fit. */
  quote: (file: HostFile) => boolean
  /**
   * The dock with a page's own parts: above the box, before the chat's notes, and in the box's
   * place while nothing waits on an answer (a plan to start). `steps: false` leaves out the to-do
   * pill, for a page that shows the steps itself.
   */
  dockWith: (extra: {
    slot?: ReactNode
    tools?: ReactNode
    steps?: boolean
    mode?: ModeControl
  }) => ReactNode
}

export interface ChatPlaceOptions {
  /** The Threads launcher's carry: the blank new thread keeps its draft there for Back. */
  threadCarry?: RefObject<ThreadStartCarry | undefined>
  /** A thread by its id, `null` for a new one, or undefined for the bot's Chat (its Main). */
  opens?: string | null
  /** What a new thread's box starts with: the message Make it a thread quotes. */
  start?: string
  /** Files a new thread's box starts with staged: a share's. */
  startFiles?: File[]
  /** The words Search found in this chat: it opens at them, with a way to the others. */
  find?: string
  /** A new thread's first message, sent as soon as it opens: the Threads box's. */
  sendNow?: string
  /** The threads and bots that first message names with @. */
  sendMentions?: Mention[]
  /** A new thread opens with the mic on, or its + menu open: the Threads row's mic or +. */
  opensWith?: "talk" | "plus"
  /** A guide opened this blank thread after the user opted into Host STT practice. */
  hostSttPractice?: boolean
  onExitHostSttPractice?: () => void
  /** The + menu `opensWith` asked for has opened: the address's state stops asking, so history won't. */
  onOpenedWith?: () => void
  /** Whether this chat is the page shown: the hook stays mounted while another page shows. */
  onScreen?: boolean
  /** Make it a thread: a reply's thread symbol, with the message's words. */
  onThread?: (quote: string) => void
  /** A new thread's first message made its chat. */
  onStarted?: (chatId: string) => void
  /** What a new thread's chat starts with, such as the project a coding session works in. */
  starts?: Partial<Conversation>
  /** The name the new thread's header shows before its project list is read. */
  sessionName?: string
  /** Opens a side thread started from Main: a page pushed over it, whose Back returns here. */
  onOpenThread?: (id: string) => void
  onRoutine?: (target: { runId?: string; jobId?: string }) => void
  /** Opens the tab of your Chrome a stuck bot asked you to take over. */
  onBrowserTab?: (tab: number) => void
  /** Opens the bot's phone full screen. */
  onPhone?: () => void
  /** Opens Settings › Community, from the leaderboard invitation. */
  onLeaderboard?: () => void
  /**
   * Opens a sub-agent somewhere other than the chat's own sheet, such as a coding session's work
   * panel. Answers true when it did.
   */
  onAgent?: (agent: { session: string; title: string; sub: string; working: boolean }) => boolean
}

/** A bot's chat, for the hub to draw. Keyed by the bot and the chat, so a switch starts afresh. */
export function useChatPlace(bot: Bot, options: ChatPlaceOptions = {}): ChatPlace {
  const {
    opens,
    start,
    startFiles,
    find,
    sendNow,
    sendMentions,
    sessionName,
    opensWith,
    hostSttPractice,
    onExitHostSttPractice,
    onOpenedWith,
    onScreen = true,
    onThread,
    onStarted,
    onOpenThread,
    onAgent: handOffAgent,
  } = options
  // Kept by its words, so a page that builds the object afresh each time keeps its driver.
  const freshStarts = opens === null && options.starts ? JSON.stringify(options.starts) : ""
  const [newStarts, setNewStarts] = useState(freshStarts)
  if (opens === null && newStarts !== freshStarts) setNewStarts(freshStarts)
  const profile = useProfile(bot.id)
  const server = profile?.baseUrl
  const key = profile?.apiKey
  const launchTalk = useContinuousTalk(
    bot,
    opens === undefined && profile
      ? { baseUrl: profile.baseUrl, apiKey: profile.apiKey }
      : undefined,
  )
  // A new thread's driver keeps its thread once the first message makes the chat and the address
  // names it: a fresh driver there would start from an empty transcript and drop the question while
  // the reply streams. Any other move to or from a thread is a new driver.
  const [handover, setHandover] = useState<string>()
  const handed = handover !== undefined && handover === `${bot.id}:${opens}`
  if (handover !== undefined && opens !== null && !handed) setHandover(undefined)
  const driverFor = handed ? null : opens
  // A handed-over thread keeps the project it was started in, though the address no longer says it.
  const startsKey = driverFor === null ? newStarts : ""
  const driver = useMemo(
    () =>
      server !== undefined && key !== undefined
        ? new ChatDriver(
            bot.id,
            { server, key },
            driverFor,
            startsKey ? (JSON.parse(startsKey) as Partial<Conversation>) : undefined,
          )
        : undefined,
    [bot.id, server, key, driverFor, startsKey],
  )
  useEffect(() => {
    if (!driver) return
    void driver.open()
    return () => driver.close()
  }, [driver])
  /**
   * Runs a send of this chat and counts its session working in the lists: from the press while the
   * host takes the run, then until the host's next live-runs answer covers it. So a list where the
   * reader watches the new session or chat shows it Working at once, after going back to it too.
   */
  const markSend = useCallback(
    (send: () => Promise<boolean>) => {
      const start = driver?.session_
      const press = start ? expectWorking(bot.id, start) : undefined
      return send()
        .then((sent) => {
          const session = driver?.session_ ?? start
          if (sent && session) expectWorkingUntilSeen(bot.id, session)
          if (sent) countDay()
          return sent
        })
        .finally(() => press?.())
    },
    [bot.id, driver],
  )
  const watched = useMemo(() => (profile ? [profile] : []), [profile])
  // The host's own answer: a session this chat expects at work must never read back as host work.
  const live = useHostRuns(watched).get(bot.id) ?? NO_RUNS
  useEffect(() => {
    driver?.see(live)
  }, [driver, live])
  // Every answer, one that says the same as the last too: a run this chat lost hold of as the phone
  // slept is still the run the host named before, and nothing else would have it joined again.
  useEffect(() => {
    if (!driver) return
    return onRunsAnswer(bot.id, (answer) => driver.see(answer))
  }, [bot.id, driver])
  // The ends a list reads: the host's own, and a notice that landed while the app was shut.
  const news = useNoticeNews()
  const ends = useMemo(() => endedWith(live.ended, news), [live, news])
  // The page's own reading, which a word of a reply leaves alone: the log follows the words itself.
  const snap = useSyncExternalStore(driver?.subscribe ?? noSubscribe, driver?.page ?? noSnapshot)
  const paused = pausedQueue(snap?.pending)
  const discardLost = async () => {
    if (!driver || !paused) return
    if (!(await driver.discardLost(paused.lost))) throw new Error("Couldn’t discard the lost turn.")
    // The turn a discard frees starts a beat later: asked for, the shared poll joins it at once.
    if (profile) refreshRuns(profile)
  }
  // A chat opened from a list holds the page change until it draws its rows (the device's copy, or
  // the host's first page), so it slides in whole instead of as a blank that fills in after it lands.
  useHoldPage(onScreen && driverFor !== null && (!snap || snap.thread.status === "loading"))
  /** Whether the thread has words or a send yet; a blank new thread draws its start, not a header. */
  const said = Boolean(
    snap && (snap.turns.length || snap.thread.unsent?.length || snap.thread.queue?.items?.length),
  )
  const navigate = useNavigate()
  /**
   * A routine line's tap: its run where the ledger names one, else the routine's own page. The
   * bot hint lets the run address open this bot's run screen without asking every bot first.
   */
  const openRoutine = (target: { runId?: string; jobId?: string }) => {
    if (options.onRoutine) return options.onRoutine(target)
    if (target.runId) {
      navigate(routineRunPath(target.runId), { state: { botId: bot.id } })
      return
    }
    if (target.jobId)
      navigate(`/bot/${encodeURIComponent(bot.id)}/routines/${encodeURIComponent(target.jobId)}`)
  }
  const online = useOnline()
  const modelPicker = useComposerModelPickerShown() === true
  const thinking = useThinking(server, key, {
    level: snap?.thinking,
    onPick: (one) => void driver?.setThinking(one),
  })
  // The words being typed live outside this hook's state: the hub draws every place, so a key held
  // here re-ran all of them (`lib/draft.ts`). What draws from the words subscribes to just that.
  const [draft, setDraft] = useState(() => new Draft(start ?? ""))
  // A new thread's first message made its chat: the address names it from then on.
  const started = opens === null ? snap && driver?.chat_ : undefined
  // The chat on screen answers the notices about it, so they leave this tray and every other one.
  // Mounted behind another page, it answers none (ADR 0132).
  useDismissChatPushes(onScreen && snap ? driver?.chat_ : undefined)
  // This driver keeps the thread it made, from the moment it made it.
  if (started && handover !== `${bot.id}:${started}`) setHandover(`${bot.id}:${started}`)
  const tellStarted = useEffectEvent((id: string) => onStarted?.(id))
  useEffect(() => {
    if (started) tellStarted(started)
  }, [started])
  /** The prompt you chose to answer in your own words: the composer comes back for it. */
  const [ownFor, setOwnFor] = useState<string>()
  /** The sub-agent whose work is open, read only. */
  const [agent, setAgent] = useState<{
    session: string
    title: string
    sub: string
    working: boolean
  }>()
  /** While the bot works: Right now rather than Next. */
  const [steer, setSteer] = useState(false)
  const [plus, setPlus] = useState(false)
  const finding = useFinding(find, `${bot.id}:${opens}`)
  const [modelOpen, setModelOpen] = useState(false)
  const [usageOpen, setUsageOpen] = useState(false)
  const [thinkingOpen, setThinkingOpen] = useState(false)
  const [dismissed, setDismissed] = useState("")
  const plusAnchor = useRef<HTMLButtonElement>(null)
  const usageAnchor = useRef<HTMLButtonElement>(null)
  const thinkingAnchor = useRef<HTMLButtonElement>(null)
  const now = useNow()
  /** Files picked for the next message. */
  const [staged, setStaged] = useState<Staged[]>(() => stagedFrom(startFiles))
  /** Files quoted from an open Previewer, already on the host, for the next message. */
  const [quoted, setQuoted] = useState<Attachment[]>([])
  // What a share brought that the box can't take is said once, never dropped without a word.
  const toldShare = useRef<File[]>(undefined)
  useEffect(() => {
    if (!startFiles?.length || toldShare.current === startFiles) return
    toldShare.current = startFiles
    for (const refusal of stage([], startFiles).refusals) tell(refusal, "warning")
  }, [startFiles])
  /** The threads and bots picked from the @ menu: the message names those still in its words. */
  const [mentions, setMentions] = useState<Mention[]>(() => sendMentions ?? [])
  const carry = options.threadCarry
  // Keep the draft current even when typing doesn't redraw the hub. On Back the launcher reads
  // the latest committed words and attachments. A different bot never receives this draft.
  useLayoutEffect(() => {
    if (!carry || opens !== null || carry.current?.botId !== bot.id) return
    const save = () => {
      if (carry.current?.botId !== bot.id) return
      carry.current = {
        ...carry.current,
        text: draft.get(),
        files: staged.map((one) => one.file),
        mentions,
      }
    }
    save()
    return draft.subscribe(save)
  }, [carry, opens, bot.id, draft, staged, mentions])
  // The Threads box's message starts its thread here, once per thread, with its files and mentions.
  const sentNow = useRef<ChatDriver>(undefined)
  useEffect(() => {
    if (
      !driver ||
      opens !== null ||
      hostSttPractice ||
      sendNow === undefined ||
      sentNow.current === driver
    )
      return
    const files = stagedFrom(startFiles)
    if (!sendNow.trim() && !files.length) return
    sentNow.current = driver
    const named = (sendMentions ?? []).filter((one) => sendNow.includes(`@${one.name}`))
    void Promise.resolve().then(() => {
      setStaged([])
      setMentions([])
    })
    void markSend(() => driver.send(sendNow, { files, mentions: named }))
  }, [driver, opens, hostSttPractice, sendNow, startFiles, sendMentions, markSend])
  // A reading belongs to the bot it was for: leaving it drops it, and the side drivers close.
  useEffect(
    () => () => {
      stopSpeaking()
      for (const side of sideDrivers.current) side.close()
      sideDrivers.current = []
    },
    [bot.id],
  )
  const tokenKey = useDraftWith(draft, (words, at) => {
    const found = at === null ? null : pickToken(words, at)
    return found ? `${found.sign}${found.start}:${found.end}:${found.query}` : null
  })
  const token = useMemo(
    () => (tokenKey ? pickToken(draft.get(), draft.at() ?? undefined) : null),
    [tokenKey, draft],
  )
  const { picks, skillNames } = usePicks(
    bot.id,
    server !== undefined && key !== undefined ? { server, key } : undefined,
    token,
    driver?.session_,
  )
  const device = useDevice()
  const phone = device === "phone"
  const marksFor = (words: string) =>
    pickMarks(
      words,
      skillNames,
      mentions.map((one) => one.name),
    )
  /** The work open in the rail, and whether the rail follows what the bot does next. */
  const [activity, setActivity] = useState<{ work: ActivityWork; live?: boolean }>()
  /** What the bot is doing now, for the coin's pill. */
  const [doing, setDoing] = useState<Doing>()
  // What was typed, picked or held belongs to the bot and the chat it was for: switching bots, or
  // moving between Chat and a thread or from one thread to another, starts clean. A new thread
  // taking its address is the same chat, so it keeps them.
  const [forBot, setForBot] = useState(`${bot.id}:${driverFor}`)
  if (forBot !== `${bot.id}:${driverFor}`) {
    setForBot(`${bot.id}:${driverFor}`)
    setDraft(new Draft(start ?? ""))
    setOwnFor(undefined)
    setSteer(false)
    setPlus(false)
    setModelOpen(false)
    setUsageOpen(false)
    setThinkingOpen(false)
    setDismissed("")
    setStaged(stagedFrom(startFiles))
    setQuoted([])
    setMentions(sendMentions ?? [])
    setActivity(undefined)
    setDoing(undefined)
  }

  const away = !online || bot.presence === "offline" || Boolean(snap?.away)
  const busy = Boolean(snap?.busy)
  // Whether words wait to go while the bot works, which is when the box offers Next or Right now.
  const typedWhileBusy = useDraftWith(draft, (words) => busy && words.trim().length > 0)
  const working = Boolean(snap?.working)
  // A send counts its session working in the lists at once, before the host's poll names the run.
  // The driver holds the mark while it works, and its answer when the turn ends releases it.
  const sentSession = driver?.session_
  useEffect(() => {
    if (!sentSession || !working) return
    return expectWorking(bot.id, sentSession)
  }, [bot.id, sentSession, working])
  // The open chat's turn ended or was refused: its send's stamp no longer holds the lists working.
  // Only a working turn that stops clears it; opening a chat whose run is in flight does not.
  const wasWorking = useRef<{ session?: string; working: boolean }>({ working: false })
  useEffect(() => {
    const before = wasWorking.current
    wasWorking.current = { session: sentSession, working: Boolean(working) }
    if (!sentSession || working || !before.working || before.session !== sentSession) return
    settleWorking(bot.id, sentSession)
  }, [bot.id, sentSession, working])

  // A file in a bubble opens in the Previewer beside the chat, with the chat's other files a tap away.
  const host = useMemo<HostConnection | undefined>(
    () =>
      server !== undefined && key !== undefined ? { baseUrl: server, apiKey: key } : undefined,
    [server, key],
  )
  const reach = useReach(host)
  // A bot's Chat with no Main on this device opens on its own once its host answers: the list is
  // asked again, and the plugin mints the Main (ADR 0361).
  useEffect(() => {
    if (!driver || !snap?.noMain || !snap.away || reach !== "online") return
    void driver.open()
  }, [driver, snap?.noMain, snap?.away, reach])
  const info = usePluginInfo(host)
  const usageOffered = info?.features.includes("usage") === true
  const fallbacksOffered = info?.features.includes("fallbacks") === true
  const modelMenu = useModelMenu(host, modelPicker || usageOffered)
  // A command in the bot's work opens whole beside the chat, as a file does; one of the two at a time.
  const calls = useCallPanel({ onOpen: () => preview.close() })
  /** Puts a host file in the box for the next message, without uploading it again. */
  const quote = (file: HostFile) => {
    if (staged.length + quoted.length >= MAX_ATTACHMENTS) {
      tell(countRefusal(1).message, "warning")
      return false
    }
    const type = file.type ?? ""
    setQuoted((held) => [
      ...held,
      {
        id: randomId(),
        name: file.name,
        type,
        size: file.size ?? 0,
        image: type.startsWith("image/"),
        path: file.path,
      },
    ])
    return true
  }
  const preview = usePreviewer({
    host,
    hostName: bot.host,
    others: "Same chat",
    onQuote: quote,
    closeOnQuote: phone,
  })
  /** Opens a file of this chat, a bubble's or a reply's MEDIA one, over the chat's other files. */
  const openFile = (path: string | undefined) => {
    // Read as it is pressed, from the words now: a reply still being written can name the file.
    const files = chatFiles(driver?.get().turns ?? [], bot.name)
    const at = files.findIndex((one) => one.path === path)
    if (at < 0) return
    calls.close()
    preview.open(files, at)
  }
  const shown: Bot = working ? { ...bot, presence: "busy" } : bot
  // A coding session is a project's thread: its work stays in the stream. Everything else is a
  // simple chat, and its steps fold into a pill under its last reply.
  const chatRow = useChat(opens)
  // An open chat is read: its newest run end moves its read point while the reader can see it, so
  // the dot a list draws clears here and travels to the host. The moment is the host's own end, so
  // a phone clock that runs behind the host cannot leave the dot standing.
  const openChat = chatRow?.id ?? driver?.chat_
  const openSession = chatRow?.hermesSessionId ?? driver?.session_
  // An open chat catches up on the host stream's session frame and takes the host's title on its
  // title frame; its timer is the fallback and drops to the safety net while the host streams.
  const streaming = useHostChanges(
    onScreen && profile && driver ? [profile] : NO_PROFILES,
    CHAT_KINDS,
    (botId, frame) => {
      if (!driver || !profile || botId !== profile.id || !frame.sessionId) return
      if (frame.sessionId !== openSession) return
      if (frame.kind === "session") driver.catchUpNow()
      else if (frame.kind === "title" && openChat)
        void takeHostTitle(
          openChat,
          { server: profile.baseUrl, key: profile.apiKey },
          frame.sessionId,
        ).catch(() => undefined)
    },
  )
  useEffect(() => {
    if (!driver || !onScreen) return
    const timer = window.setInterval(
      () => {
        if (document.visibilityState === "visible") driver.catchUpNow()
      },
      streaming ? SAFETY_MS : CATCH_UP_MS,
    )
    return () => window.clearInterval(timer)
  }, [driver, onScreen, streaming])
  // A prompt that ran out in front of the reader was seen here too.
  const openEnd = openSession
    ? Math.max(ends[openSession] ?? 0, live.ranOut[openSession]?.at ?? 0) || undefined
    : undefined
  useEffect(() => {
    if (!onScreen || !openChat || openEnd === undefined) return
    const mark = () => {
      if (document.visibilityState === "visible") void recordRead(openChat, openEnd)
    }
    mark()
    document.addEventListener("visibilitychange", mark)
    return () => document.removeEventListener("visibilitychange", mark)
  }, [onScreen, openChat, openEnd])
  const calm = !chatRow || typeof chatRow.projectId !== "string"
  // The live rail follows the bot's work and stays until the reader closes it: while the bot writes,
  // once it stops, and where a turn has no work to show yet, it keeps the steps it had.
  const reportWork = useCallback((now: Doing) => {
    setDoing(now)
    setActivity((was) =>
      was?.live ? { work: now.work ?? settledWork(was.work), live: true } : was,
    )
  }, [])
  /**
   * Side threads Main started with `/thread`. Each runs on its own driver, off screen, so the
   * conversation stays where the reader is; its card is what a tap opens.
   */
  const [launches, setLaunches] = useState<ThreadLaunch[]>([])
  const sideDrivers = useRef<ChatDriver[]>([])

  const waiting = snap?.thread.waiting
  const own = Boolean(waiting && ownFor === waiting.promptId)
  // The next question of the call is on its way: the card holds the dock's place for a moment
  // instead of the composer, and lets go if the host asks nothing more.
  const between = snap?.thread.between
  useEffect(() => {
    if (!between || !driver) return
    const timer = window.setTimeout(() => driver.lapseBetween(), BETWEEN_MS)
    return () => window.clearTimeout(timer)
  }, [between?.promptId, driver])

  // A turn that ends, or stops to ask, in front of the reader. One they stopped themselves, or that
  // was over before this chat opened, is no news.
  const atWork = Boolean(snap?.busy)
  const asks = waiting?.promptId
  const askKind = waiting?.kind
  const broke = Boolean(snap?.thread.error)
  const heard = useRef({ chat: openChat, atWork, asks })
  const stopped = useRef(false)
  useEffect(() => {
    const was = heard.current
    heard.current = { chat: openChat, atWork, asks }
    if (!onScreen || was.chat !== openChat || !was.atWork) return
    if (asks && asks !== was.asks) play(askKind === "approval" ? "warning" : "notify")
    else if (!atWork && !asks) {
      if (!stopped.current) play(broke ? "failure" : "receive")
      stopped.current = false
    }
  }, [onScreen, openChat, atWork, asks, askKind, broke])

  const answer = async (given: PromptAnswer) => {
    if (!driver || !waiting) return
    const taken = await driver.answer(waiting, given.value, {
      text: given.text,
      ...(given.deny ? { deny: true } : {}),
    })
    if (!taken) tell(`${bot.name} didn’t take that answer. Try again.`, "failure")
  }

  const addFiles = (picked: File[]) => {
    setPlus(false)
    const { staged: next, refusals } = stage(staged, picked, quoted.length)
    setStaged(next)
    for (const refusal of refusals) tell(refusal, "warning")
    if (next.length > staged.length) play("add")
  }

  /**
   * `/thread <prompt>` in Main: the prompt starts a chat of its own, off screen, and a card under
   * the message says how it is going. Nothing navigates; Main keeps the conversation.
   */
  const launchThread = (prompt: string) => {
    if (server === undefined || key === undefined) {
      tell(`${bot.name}’s host isn’t linked.`, "warning")
      return
    }
    const side = new ChatDriver(bot.id, { server, key }, null)
    sideDrivers.current.push(side)
    const cardKey = `${Date.now()}-${sideDrivers.current.length}`
    const title = prompt.length > 40 ? `${prompt.slice(0, 39)}…` : prompt
    setLaunches((was) => [...was, { key: cardKey, title, working: true }])
    const update = (patch: Partial<ThreadLaunch>) =>
      setLaunches((was) => was.map((one) => (one.key === cardKey ? { ...one, ...patch } : one)))
    side.subscribe(() => {
      const at = side.get()
      update({
        id: side.chat_,
        working: Boolean(at?.busy),
        failed: Boolean(at?.thread.error),
      })
    })
    void side
      .open()
      .then(() => side.send(prompt, { files: [], mentions: [] }))
      .then((sent) => {
        if (!sent) update({ working: false, failed: true })
      })
      .catch(() => update({ working: false, failed: true }))
  }

  const chooseModel = (pick: ModelChoice | undefined) => {
    setModelOpen(false)
    if (!driver) return
    void driver
      .choose(pick)
      .then(() => {
        if (carry?.current?.botId === bot.id)
          carry.current = { ...carry.current, modelChoice: storedPick(pick) }
      })
      .catch(() => tell("Couldn’t change this chat’s model.", "failure"))
  }

  const send = (words: string) => {
    if (!driver || (!words.trim() && !staged.length && !quoted.length)) return
    // `/thread` is a way to start a side thread from Main, not words to send.
    if (opens === undefined && /^\/thread\b/i.test(words.trim())) {
      const prompt = words.trim().replace(/^\/thread\s*/i, "")
      draft.set("")
      if (!prompt) {
        tell("Say what the side thread is about after /thread.", "warning")
        return false
      }
      launchThread(prompt)
      return
    }
    keepPress(driver, words)
    if (own && waiting) {
      draft.set("")
      void driver
        .answer(waiting, words.trim(), {
          text: "You answered in your own words",
          said: words.trim(),
        })
        .then((taken) => {
          if (taken) setOwnFor(undefined)
          else tell(`${bot.name} didn’t take that answer. Try again.`, "failure")
        })
      return
    }
    draft.set("")
    const named = mentions.filter((one) => words.includes(`@${one.name}`))
    setMentions([])
    if (!busy) {
      const files = staged
      const held = quoted
      setStaged([])
      setQuoted([])
      const go = () => {
        void markSend(() => driver.send(words, { files, held, mentions: named }))
      }
      // The first send of a blank new thread flies its coin into the header it creates.
      if (opens === null && !said) morphCoin(go)
      else go()
      return
    }
    if (staged.length || quoted.length) {
      draft.set(words)
      tell(`Files go with your next message, once ${bot.name} finishes.`, "warning")
      return false
    }
    const now = steer
    setSteer(false)
    void driver.queue(words, { steer: now, mentions: named }).then((how) => {
      if (how === "refused") {
        draft.set((typed) => typed || words)
        tell(`${bot.name} couldn’t hold that message. Send it once it finishes.`, "failure")
      }
    })
  }
  /**
   * A card's answer to a question whose wait ran out: the call that asked it has gone, so the
   * question and the answer go to the bot as a message of its own — held in the queue while it
   * works, like any other words. Says whether the chat took it; a refusal keeps the card's form.
   */
  const sendAnswer = async (text: string): Promise<boolean> => {
    if (!driver || !text.trim()) return false
    if (!busy) return markSend(() => driver.send(text, {}))
    const how = await driver.queue(text, {})
    if (how !== "refused") return true
    tell(`${bot.name} couldn’t hold that message. Send it once it finishes.`, "failure")
    return false
  }
  // A sent first message clears the Threads launcher's carried draft; a refusal keeps it.
  const sendFromComposer = (words: string) => {
    if (!driver || (!words.trim() && !staged.length && !quoted.length)) return false
    const accepted = send(words)
    if (accepted !== false) {
      if (carry?.current?.botId === bot.id)
        carry.current = { botId: bot.id, text: "", files: [], mentions: [] }
    }
    return accepted
  }
  const stop = async () => {
    if (!driver) return
    stopped.current = true
    await driver.stop()
  }

  const files =
    staged.length || quoted.length ? (
      <ul aria-label="Files in your message" className="flex flex-wrap gap-1.5">
        {staged.map(({ id, file }) => (
          <li
            key={id}
            className="inline-flex h-9 max-w-[220px] items-center gap-1.5 rounded-full bg-background pr-1 pl-3 text-xs font-medium shadow-sm"
          >
            <FileIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="truncate">{file.name}</span>
            <button
              type="button"
              aria-label={`Take ${file.name} out`}
              data-sound="delete"
              onClick={() => setStaged(staged.filter((one) => one.id !== id))}
              className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-full before:absolute before:-inset-2 before:content-[''] hover:bg-accent"
            >
              <XIcon className="size-3.5" aria-hidden />
            </button>
          </li>
        ))}
        {quoted.map((one) => (
          <li
            key={one.id}
            className="inline-flex h-9 max-w-[220px] items-center gap-1.5 rounded-full bg-background pr-1 pl-3 text-xs font-medium shadow-sm"
          >
            <FileIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="truncate">{one.name}</span>
            <button
              type="button"
              aria-label={`Take ${one.name} out`}
              data-sound="delete"
              onClick={() => setQuoted(quoted.filter((held) => held.id !== one.id))}
              className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-full before:absolute before:-inset-2 before:content-[''] hover:bg-accent"
            >
              <XIcon className="size-3.5" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    ) : null

  /** The words field, whose caret a take lands at and returns to once it lands. */
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const pick = (item: NonNullable<typeof picks>["items"][number]) => {
    if (!token) return
    const next = withPick(draft.get(), token, item.name)
    draft.place(next.words, next.caret, fieldRef.current)
    const mention = item.mention
    if (mention) setMentions([...mentions.filter((one) => one.id !== mention.id), mention])
  }
  const pickKeys = usePickKeys({
    items: picks?.items ?? [],
    open: Boolean(picks && token),
    onPick: pick,
    draft,
    skills: skillNames,
  })
  const menu =
    picks && token ? (
      <PickMenu
        label={picks.label}
        items={picks.items}
        note={picks.note}
        active={pickKeys.active}
        field={fieldRef}
        onPick={pick}
      />
    ) : null

  const connection = useMemo(
    () => (server !== undefined && key !== undefined ? { server, key } : undefined),
    [server, key],
  )
  const speaks = hostSpeaks(info)
  const speaker = useMemo<Speaker | undefined>(
    () =>
      server !== undefined && key !== undefined && speaks
        ? { speak: (text) => speak({ server, key }, text) }
        : undefined,
    [server, key, speaks],
  )

  const practising = Boolean(hostSttPractice && opens === null && onScreen)
  const [lastPractice, setLastPractice] = useState(false)
  const [heardPractice, setHeardPractice] = useState(false)
  if (lastPractice !== practising) {
    setLastPractice(practising)
    setHeardPractice(false)
  }
  const voiceTake = useVoiceTake({
    botId: bot.id,
    botName: bot.name,
    connection,
    fieldRef,
    onScreen,
    scope: `${bot.id}:${driverFor}${practising ? ":host-stt-practice" : ""}`,
    draft,
    onSend: sendFromComposer,
    practice: practising ? { route: "host" } : undefined,
    onPracticeResult: () => setHeardPractice(true),
    stopGuideAnchor: practising ? "host-stt-stop" : undefined,
    retryGuideAnchor: practising ? "host-stt-retry" : undefined,
  })
  const exitPractice = () => {
    voiceTake.cancel()
    onExitHostSttPractice?.()
  }
  const practiceTip = practising ? (
    <Suspense fallback={null}>
      <HostSttPracticeTip phase={voiceTake.phase} heard={heardPractice} onExit={exitPractice} />
    </Suspense>
  ) : null
  // The Threads box's mic carries on here, once per new thread: it starts once the host can be
  // asked whether it hears.
  const openedWith = useRef<ChatDriver>(undefined)
  const talkNow = useEffectEvent(() => voiceTake.onTalk())
  const openedPlus = useEffectEvent(() => onOpenedWith?.())
  useEffect(() => {
    if (!driver || opens !== null || hostSttPractice || !opensWith || openedWith.current === driver)
      return
    // The Threads row's + carries on as the new thread's own + menu, once the page has landed.
    if (opensWith === "plus") {
      return afterPageMoves(() => {
        openedWith.current = driver
        setPlus(true)
        openedPlus()
      })
    }
    if (!connection) return
    openedWith.current = driver
    void Promise.resolve().then(() => talkNow())
  }, [driver, opens, hostSttPractice, opensWith, connection])
  // Another page drops the reading too: it never stays on behind a page.
  useEffect(() => {
    if (!onScreen) stopSpeaking()
  }, [onScreen])

  const note = !online ? (
    <EdgeNote>You’re offline</EdgeNote>
  ) : away ? (
    <EdgeNote>{bot.name} is offline</EdgeNote>
  ) : typedWhileBusy && !own ? (
    <SendChoice botName={bot.name} now={steer} onChange={setSteer} />
  ) : null
  const currentModel = snap?.pick?.model ?? modelMenu.menu?.model ?? profile?.hostModel?.model
  const currentProvider =
    snap?.pick?.provider ??
    modelMenu.menu?.provider ??
    modelMenu.menu?.providers.find((one) => one.models.includes(currentModel ?? ""))?.slug ??
    profile?.hostModel?.provider
  const currentProviderName =
    modelMenu.menu?.providers.find((one) => one.slug === currentProvider)?.name ?? currentProvider
  const modelOffered =
    modelMenu.menu !== undefined &&
    modelMenu.menu !== null &&
    (modelMenu.menu.providers.length > 0 || Boolean(modelMenu.menu.model) || Boolean(snap?.pick))
  const chatUsage = useChatUsage({
    host,
    botId: bot.id,
    provider: currentProvider,
    model: currentModel,
    session: openSession,
    offered: usageOffered,
    contextOffered: info?.features.includes("context") === true,
    fallbacksOffered,
    onScreen,
    working,
  })
  const usageNotice = chatUsage.run ? chatNotice(chatUsage.run, now) : undefined
  const usageEdge =
    usageNotice && usageNotice.key !== dismissed ? (
      <UsageNote
        notice={usageNotice}
        onOpen={() => {
          setPlus(false)
          setModelOpen(false)
          setThinkingOpen(false)
          setUsageOpen(true)
        }}
        onDismiss={() => setDismissed(usageNotice.key)}
      />
    ) : null
  const todos =
    !phone && !own && !note && !usageEdge && snap?.todos?.items.length ? (
      <TodoPill todos={snap.todos} />
    ) : null
  const invitation = useLeaderboardInvitation(bot, {
    // After a reply in the bot's own Chat, and never over work, a question or another note.
    quiet:
      onScreen &&
      opens === undefined &&
      said &&
      !away &&
      !busy &&
      !working &&
      !waiting &&
      !paused &&
      !between &&
      !voiceTake.voice &&
      !voiceTake.note &&
      !usageEdge,
    onBoard: options.onLeaderboard,
  })
  const micSay = voiceTake.note ? <EdgeNote>{voiceTake.note}</EdgeNote> : null
  const modelPill =
    modelPicker && modelOffered ? (
      <ModelPill
        model={currentModel}
        provider={currentProvider}
        providerName={currentProviderName}
        open={modelOpen}
        onClick={() => {
          setPlus(false)
          setUsageOpen(false)
          setThinkingOpen(false)
          setModelOpen((open) => !open)
        }}
      />
    ) : null
  const usageRing = (
    <UsageRing
      ref={usageAnchor}
      run={chatUsage.run}
      // Held back until the account answers, so the ring never fills with one and then the other.
      context={chatUsage.reading ? undefined : chatUsage.context}
      open={usageOpen}
      onOpen={() => {
        setPlus(false)
        setModelOpen(false)
        setThinkingOpen(false)
        setUsageOpen((open) => !open)
      }}
    />
  )
  const thinkingChip = thinking.offered ? (
    <EffortPicker
      level={thinking.level}
      own={thinking.own}
      onPick={thinking.pick}
      open={thinkingOpen}
      onOpen={() => {
        setPlus(false)
        setModelOpen(false)
        setUsageOpen(false)
        setThinkingOpen(true)
      }}
      onClose={() => setThinkingOpen(false)}
      card={false}
      buttonRef={thinkingAnchor}
    />
  ) : null
  const edgeWith = (steps = true) =>
    micSay || note || (steps && usageEdge) || (steps && todos) ? (
      <>
        {micSay}
        {note}
        {steps && usageEdge}
        {steps && todos}
      </>
    ) : null

  const toolRow = (tools?: ReactNode) => {
    const rest = modelPill ? (
      <>
        {modelPill}
        {tools}
      </>
    ) : modelPicker ? (
      tools
    ) : (
      (tools ?? thinkingChip)
    )
    return (
      <>
        {usageRing}
        {rest}
      </>
    )
  }

  const dockWith = (parts: Parameters<typeof boxWith>[0]) =>
    finding.bar ? (
      <div className="flex flex-col gap-2">
        {finding.bar}
        {boxWith(parts)}
      </div>
    ) : (
      boxWith(parts)
    )

  const boxWith = ({
    slot,
    tools,
    steps,
    mode,
  }: {
    slot?: ReactNode
    tools?: ReactNode
    steps?: boolean
    mode?: ModeControl
  }) =>
    slot && !waiting ? (
      slot
    ) : paused ? (
      <QueuePausedCard
        rows={paused.rows}
        stale={Boolean(snap?.pendingStale)}
        onDiscard={discardLost}
      />
    ) : waiting && !own ? (
      <PromptDock
        botName={bot.name}
        waiting={waiting}
        questionSet={snap?.thread.questionSet}
        onAnswer={(given) => void answer(given)}
        onOwnWords={() => setOwnFor(waiting.promptId)}
      />
    ) : between ? (
      <NextQuestionCard botName={bot.name} />
    ) : (
      <DraftComposer
        botName={bot.name}
        draft={draft}
        fieldRef={fieldRef}
        onSend={() => sendFromComposer(draft.get())}
        onPasteFiles={addFiles}
        onStop={() => void stop()}
        busy={busy && !own}
        steer={steer}
        onPlus={() => {
          setModelOpen(false)
          setUsageOpen(false)
          setThinkingOpen(false)
          setPlus((open) => !open)
        }}
        plusAnchor={plusAnchor}
        plusOpen={plus}
        onTalk={voiceTake.onTalk}
        onContinuousTalk={voiceTake.voice ? undefined : launchTalk}
        onTalkPress={voiceTake.onTalkPress}
        micOff={voiceTake.micOff}
        micGuideAnchor={practising ? "host-stt-mic" : undefined}
        draftGuideAnchor={practising ? "host-stt-draft" : undefined}
        fieldGuideAnchor={practising ? "host-stt-text" : undefined}
        voice={voiceTake.voice}
        voiceField={voiceTake.field}
        placeholder={own ? `Answer ${bot.name} in your own words` : undefined}
        autoFocus={opens === null && onScreen && !practising}
        files={files}
        header={
          steps !== false && phone && !own && snap?.todos?.items.length ? (
            <ComposerSteps key={openSession} todos={snap.todos} live={working} />
          ) : undefined
        }
        edge={
          <>
            {edgeWith(steps)}
            {practiceTip}
            {invitation.card}
          </>
        }
        tools={toolRow(tools)}
        mode={mode?.value}
        menu={menu}
        onFieldKey={pickKeys.onKey}
        marksFor={marksFor}
        ready={staged.length > 0 || quoted.length > 0}
      />
    )

  return {
    bot: shown,
    /** The activity's panel, beside the chat on a bigger screen, the way a code session's work sits. */
    aside:
      !phone && activity ? (
        <ActivityRail work={activity.work} onClose={() => setActivity(undefined)} inline />
      ) : undefined,
    activitySheet:
      activity && phone ? (
        <ActivityRail work={activity.work} onClose={() => setActivity(undefined)} />
      ) : undefined,
    log:
      !driver || !snap
        ? null
        : snap.thread.status === "loading"
          ? opens === null
            ? null
            : calls.wrap(<ChatSkeleton label="Reading this chat…" />)
          : calls.wrap(
              <VoiceProvider host={speaker}>
                <LiveChatLog
                  key={bot.id}
                  bot={shown}
                  driver={driver}
                  seams={opens !== undefined}
                  onOlder={() => void driver.readOlder()}
                  onEarlier={() => void driver.loadEarlier()}
                  onRetry={(request) => void driver.retry(request)}
                  onResend={(row) =>
                    void markSend(() =>
                      driver.send(row.row.text, {
                        resend: row.row,
                        files: row.row.attachments.flatMap((one) =>
                          one.blob
                            ? [
                                {
                                  id: one.id,
                                  file: new File([one.blob], one.name, { type: one.type }),
                                },
                              ]
                            : [],
                        ),
                        // A file already on the host, as one the Previewer asks about, goes by its path.
                        held: row.row.attachments.filter((one) => !one.blob && one.path),
                      }),
                    )
                  }
                  onRemove={(id) => driver.remove(id)}
                  onAnswer={sendAnswer}
                  onSteerQueued={(id) =>
                    void driver.steerNow(id).then((took) => {
                      if (!took) tell("Couldn’t send that now. It stays next.")
                    })
                  }
                  onThread={onThread}
                  onAgent={(next) => {
                    if (handOffAgent?.(next)) return
                    setAgent((was) =>
                      was &&
                      was.session === next.session &&
                      was.title === next.title &&
                      was.sub === next.sub &&
                      was.working === next.working
                        ? was
                        : next,
                    )
                  }}
                  openAgent={agent?.session}
                  onOpenFile={(file) => openFile(file.path)}
                  onOpenMedia={openFile}
                  onOpenRoutine={openRoutine}
                  onOpenBrowserTab={options.onBrowserTab}
                  onOpenPhone={options.onPhone}
                  session={openSession}
                  host={host}
                  calm={calm}
                  onOpenActivity={(work) => setActivity({ work })}
                  cards={opens === undefined ? launches : undefined}
                  onOpenThread={onOpenThread}
                  onWorking={reportWork}
                  finding={finding.log}
                  onRemoveQueued={(id) =>
                    void driver.removeQueued(id).then((took) => {
                      if (!took) tell("Couldn’t remove that message. Try again.", "failure")
                    })
                  }
                />
              </VoiceProvider>,
            ),
    snap,
    said,
    /** What the bot is doing now, for the pill under its face. */
    workingLine: working && calm ? (doing?.line ?? "Working…") : undefined,
    /** Opens the live activity from that pill. */
    openActivity: doing?.work && (() => setActivity({ work: doing.work!, live: true })),
    session:
      opens === null && newStarts.includes('"projectId"') ? { name: sessionName } : undefined,
    say: async (words) => {
      if (driver) await markSend(() => driver.send(words, { files: [], mentions: [] }))
    },
    quote,
    dock:
      snap?.noMain && snap.away && driver ? (
        <NoMainCard onRetry={() => driver.open()} />
      ) : (
        dockWith({})
      ),
    dockWith,
    sheet: sheetWith({}),
    sheetWith,
  }

  function sheetWith({ mode }: { mode?: ModeControl }) {
    return (
      <>
        {preview.node}
        {calls.node}
        {invitation.climb}
        <Presence>
          {modelOpen && (
            <BottomSheet
              label="Model"
              onClose={() => setModelOpen(false)}
              className="max-h-[min(640px,85dvh)]"
            >
              <ModelChooser
                botName={bot.name}
                face={<BotCoin face={bot.face} label={bot.name} size={32} still />}
                menu={modelMenu.menu}
                catalog={modelMenu.catalog}
                recent={profile?.recentModels ?? []}
                chosen={snap?.pick}
                scores={false}
                thinking={
                  thinking.offered ? { level: thinking.level, onPick: thinking.pick } : undefined
                }
                onPick={(pick) => chooseModel(pick)}
                onRefresh={modelMenu.refresh}
                refreshing={modelMenu.refreshing}
                onClose={() => setModelOpen(false)}
              />
            </BottomSheet>
          )}
        </Presence>
        <Presence>
          {usageOpen && (
            <ChatUsageCard
              run={chatUsage.run}
              context={chatUsage.context}
              now={now}
              anchor={usageAnchor}
              onClose={() => setUsageOpen(false)}
            />
          )}
        </Presence>
        <Presence>
          {thinkingOpen && thinking.offered && (
            <ThinkingCard
              level={thinking.level}
              own={thinking.own}
              anchor={thinkingAnchor}
              onPick={thinking.pick}
              onClose={() => setThinkingOpen(false)}
            />
          )}
        </Presence>
        {agent && connection ? (
          <SubAgentSheet
            bot={bot}
            connection={connection}
            session={agent.session}
            title={agent.title}
            sub={agent.sub}
            working={agent.working}
            onClose={() => setAgent(undefined)}
          />
        ) : plus ? (
          <PlusSheet
            botName={bot.name}
            anchor={plusAnchor}
            onClose={() => setPlus(false)}
            onFiles={addFiles}
            onKey={(sign) => {
              setPlus(false)
              draft.set((text) =>
                text && !/\s$/.test(text) ? `${text} ${sign}` : `${text}${sign}`,
              )
            }}
            mode={mode}
          />
        ) : null}
      </>
    )
  }
}

/**
 * The files in this chat that the host keeps, oldest first: the Previewer's Same chat. That is
 * every file you sent and every file a reply named with a `MEDIA:` tag, once each by path.
 */
function chatFiles(turns: Turn[], botName: string): HostFile[] {
  const files: HostFile[] = []
  const seen = new Set<string>()
  const add = (file: HostFile) => {
    if (!file.path || seen.has(file.path)) return
    seen.add(file.path)
    files.push(file)
  }
  for (const turn of turns) {
    for (const file of turn.files ?? [])
      if (file.path && !file.host)
        add({
          path: file.path,
          name: file.name,
          type: file.type,
          size: file.size,
          from: "You",
          ...(turn.at ? { at: turn.at } : {}),
        })
    for (const part of turn.parts) {
      if (part.kind !== "text") continue
      for (const parsed of mediaImages(part.text)) {
        if (parsed.kind !== "media") continue
        for (const path of parsed.paths)
          add({
            path,
            name: fileNameOf(path),
            from: botName,
            ...(turn.at ? { at: turn.at } : {}),
          })
      }
    }
  }
  return files
}

const noSubscribe = () => () => {}
const noSnapshot = (): ChatSnapshot | undefined => undefined

/** A share's files, staged as the box holds them; what the box can't take is told apart. */
function stagedFrom(files: File[] | undefined) {
  return files?.length ? stage([], files).staged : []
}
