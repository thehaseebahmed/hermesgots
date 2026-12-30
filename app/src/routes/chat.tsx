import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { ArchiveIcon, ArchiveRestoreIcon, CheckIcon, RotateCcwIcon, Trash2Icon } from "lucide-react"
import { Navigate, useLocation, useNavigate, useParams } from "react-router"

import {
  CATCH_UP_MS,
  CHAT_IDLE_MS,
  HOST_QUEUE_MS,
  PR_PENDING_MS,
  RUNS_MS,
  SAFETY_MS,
  SEND_CAUGHT_UP_MS,
} from "@/lib/freshness"
import { attempt } from "@/lib/attempt"
import { equal } from "@/lib/equal"
import { listsAsChat } from "@/lib/lists-as-chat"
import { writeLastOpen } from "@/lib/last-open"
import { routineRunPath } from "@/lib/routine-run"
import { pausedQueue, type PendingQueue } from "@/lib/pending"
import { COLUMN, COMPOSER_SLOT, THREAD_GUTTER } from "@/lib/layout"
import { opensOnBlank, opensOnChatNext } from "@/chat-next/route"
import { noteFailure, quietly } from "@/lib/report"
import type { ThreadLine } from "@/lib/bar-line"
import { presenceLine } from "@/lib/presence"
import { useChatStore } from "@/lib/sync"
import { useNow } from "@/lib/threads"
import { useLarge } from "@/lib/media"
import { useOnline } from "@/lib/online"
import { repoLine } from "@/lib/repo-line"
import { Refusal } from "@/components/banner"
import { Bot } from "@/components/bot"
import { BotProfileDrawer } from "@/components/bot-profile-drawer"
import { useBreakReminderEligibility } from "@/components/break-reminder-context"
import { ApprovalCard } from "@/components/chat/approval-card"
import { ChatHeader } from "@/components/chat/chat-header"
import { useChatBar } from "@/components/chat/chat-bar"
import { ChatSettings } from "@/components/chat/chat-settings"
import { ChatMenu, pinAction } from "@/components/chat/chat-menu"
import { BarMenu, type BarMenuItem } from "@/components/chat/bar-menu"
import { deleteChatEnding } from "@/components/chat/delete-chat"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import { UsageSheet } from "@/components/chat/usage-sheet"
import { CODE_FACE, CodeFaceProvider } from "@/components/chat/code-face"
import { LimitNotice, useChatSurface, useChatUsage } from "@/components/chat/chat-actions"
import { FollowAfterApproval, FollowOnSend } from "@/components/chat/follow"
import { useFirstRows } from "@/components/chat/first-rows"
import { Composer } from "@/components/chat/composer"
import { MessageItem } from "@/components/chat/message-item"
import { Compacted, ModelChange } from "@/components/chat/model-change"
import { PreviewerProvider } from "@/components/chat/previewer"
import { prLabel } from "@/components/chat/pr-look"
import { Cheatsheet, useCheatsheet } from "@/components/chat/cheatsheet"
import { PrPill } from "@/components/chat/pr-pill"
import { LibraryPill } from "@/components/chat/library-pill"
import { OutputsDrawer } from "@/components/chat/outputs-drawer"
import { QuestionCard } from "@/components/chat/question-card"
import {
  BlockedCard,
  ArchivedCard,
  PlanReadyCard,
  QueuePausedCard,
  ResolvedCard,
  ThreadRefusal,
} from "@/components/chat/session-cards"
import { TodosPill, TodosSheet } from "@/components/chat/todos"
import { ModelMenu } from "@/components/chat/model-picker"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScrollerScrollable,
} from "@/components/ui/message-scroller"
import { Spinner } from "@/components/ui/spinner"
import {
  queueMessage,
  readPending,
  discardLostTurn,
  HOST_QUEUE_SETTLE_MS,
  refreshQueue,
  reattachRun,
  sendMessage,
  steerText,
  stopMessage,
} from "@/lib/chat"
import { windowKey } from "@/lib/history-window"
import {
  DEFAULT_SETTINGS,
  type Attachment,
  type Conversation,
  type Message,
  type ModelChoice,
  db,
  deleteConversation,
  getActiveProfile,
  getMessages,
  NEW_CHAT_TITLE,
  setActiveProfile,
  updateConversation,
  type Profile,
} from "@/lib/db"
import { compactionMarks } from "@/lib/compactions"
import { serverConfig } from "@/lib/connection"
import { supportsSteer, type DelegatedAgent, type HermesProject } from "@/lib/hermes"
import { readProjects, useProjects } from "@/lib/projects"
import { caughtUpWithin, loadEarlierHistory, reconcileHistory } from "@/lib/history"
import { useLive, watchChat } from "@/lib/live"
import { useRefusal } from "@/lib/use-refusal"
import { tell } from "@/lib/tell"
import { useLiveRun, useLiveSubagents } from "@/lib/waiting"
import { archivedSession, runFinished } from "@/lib/session-work"
import { usePoll } from "@/lib/poll"
import { useCodePane, useHomePane, useProjectsPane, useRememberOpened } from "@/lib/pane"
import { useAcknowledgeActivity } from "@/lib/read-state"
import { useDismissChatPushes } from "@/lib/push"
import { isBackgroundSafeRunActive } from "@/lib/break-reminders"
import { cn } from "@/lib/utils"
import { useNav } from "@/lib/nav"
import { modelChanges } from "@/lib/model-changes"
import { chosenOf, samePick, storedPick } from "@/lib/model-pick"
import { useDraws } from "@/lib/openui-draws"
import {
  planApprovalMessage,
  projectRepos,
  prChecksPending,
  closeSessionWork,
  CLOSE_WORDS,
  refreshLibrary,
  refreshPrs,
  refreshWorkspace,
  setSessionMode,
  type RepoRef,
} from "@/lib/workspace"
import { lastActivityAt } from "@/lib/session-work"
import { hold, type HoldSlot } from "@/lib/chat-hold"
import { EmptyChatState, MissingThread } from "@/components/chat/empty-states"
import type { DiagReadFailure } from "@/lib/read-failure"
import { describeReadFailure, formatReadFailure } from "@/lib/read-failure"
import { reportUnreadThread } from "@/lib/sentry"
import { ChatBody } from "@/chat-next/chat-body"
import { isUnsent } from "@/chat-next/unsent"
import { useSessionLeave } from "@/components/chat/session-leave"
import { chatFlow } from "@/lib/chat-flow"
import { hasStarted } from "@/lib/chat-list"
import { setArchived } from "@/lib/chat-marks"
import { CODE_PATH, landingOf } from "@/lib/list-screens"
import { useListScreensHidden } from "@/lib/use-list-screens-hidden"
import { useChatLead } from "@/lib/chat-lead"
import { useBotName } from "@/lib/use-bot"

export { SETUP_COPY } from "@/components/chat/empty-states"
import { dictationHint } from "@/lib/dictation-hint"
import { draftKey } from "@/lib/drafts"
import { AgentsContext, runningAgents, stopSubagents, useSessionAgents } from "@/lib/agents"
import { spawnInFlight } from "@/lib/spawn"
import { carriesCount } from "@/lib/thinking"
import { threadLineFor } from "@/lib/bar-line"
import { usePluginFeature, usePluginFeatureOn } from "@/lib/features"
import { AgentPopup } from "@/components/chat/agent-card"
import { StatusLine } from "@/components/chat/status-line"
import { SubagentCount } from "@/components/chat/subagent-count"
import { SubagentsSheet } from "@/components/chat/subagents"

const NO_ROWS: Message[] = []

/**
 * Nothing was sent in a chat of this screen's own store: no word in its clocks and no message in its
 * row.
 *
 * The clocks are `hasStarted`'s — the comparison the list's own rule is built on — and the messages
 * are asked here because a listing answers a different question: `isListed` also keeps a chat on a
 * draft, while a screen deciding what to do with a chat nothing was sent in must not take words that
 * were never sent for a start.
 */
const hasNoMessages = async (chat: Conversation) =>
  !hasStarted(chat) && (await db.messages.where("conversationId").equals(chat.id).count()) === 0
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))

function PendingChat() {
  return (
    <>
      <ChatHeader title="" />
      <div className="flex-1" />
    </>
  )
}

/** Steps one edge gets before the reader has to leave the top and come back. */
const REACH_TRIES = 2

/**
 * The thread's top is the request for its older rows: a compacted chat's live transcript starts at
 * the compaction's summary, and the rows it archived are only in the host's display read, so the
 * window grows there and nowhere else (ADR 0058). A chat whose whole thread fits its pane asks at
 * once, since its top is on screen; one taller than its pane asks when the reader reaches the top.
 */
function LoadOlderWindow({
  cursor,
  enabled,
  loading,
  onLoad,
}: {
  /** The window's edge, which moves as rows land: undefined once the chat's first row is in. */
  cursor?: string
  /** Nothing to ask while the chat's own window is still landing, or a step is already running. */
  enabled: boolean
  loading: boolean
  onLoad: () => void
}) {
  const { start, end } = useMessageScrollerScrollable()
  // The scroller reports its edges as what lies beyond them: `start` is true while anything sits
  // above the pane, `end` likewise below — so a thread that fits its pane is at its top already.
  const atTop = !start
  const fits = atTop && !end
  // Whether the thread has ever been away from its top: a chat's arrival, placed at its newest row,
  // is not the reader reaching for anything.
  const leftTop = useRef(false)
  // Steps asked for at one edge. A step that moved nothing isn't asked for again until the reader
  // leaves the top and returns; one that failed gets a second try, so a blip can't strand the
  // archive behind an edge that never moves.
  const tried = useRef<{ edge?: string; n: number }>({ n: 0 })
  useEffect(() => {
    if (!start) return
    leftTop.current = true
    tried.current = { n: 0 }
  }, [start])
  // The edges are reported as the scroller measures itself, and a chat too short to scroll never
  // reports them at all — so nothing is asked until the pane has been laid out once.
  const [measured, setMeasured] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMeasured(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  const reached = measured && (fits || (atTop && leftTop.current))
  useEffect(() => {
    if (!enabled || loading || !cursor || !reached) return
    if (tried.current.edge !== cursor) tried.current = { edge: cursor, n: 0 }
    if (tried.current.n >= REACH_TRIES) return
    tried.current.n += 1
    onLoad()
  }, [enabled, loading, cursor, reached, onLoad])
  return null
}

const loadChatNext = () => import("@/chat-next/app-view")
const loadBlankChat = () => import("@/chat-next/blank")
const ChatNextBlank = lazy(() => loadBlankChat().then((m) => ({ default: m.ChatNextBlank })))
const loadRoomChat = () => import("@/components/room/room-chat")
const RoomChat = lazy(() => loadRoomChat().then((m) => ({ default: m.RoomChat })))

interface ChatPageProps {
  slot: HoldSlot
  /**
   * The chat to draw where the address names none: a screen that draws a chat without spelling its id
   * in the path. The route's own `:id` is what every other screen of a chat draws.
   */
  id?: string
}

/**
 * The chat on screen, on chat-next when its bot can be called (ADR 0110) and on the current screen
 * otherwise — a chat whose bot has no address or no key. A new chat with a bot it can call opens on
 * chat-next's blank surface, which makes the record on its first send. The choice is one string, so
 * a write to the chat that changes nothing about it draws nothing again.
 */
/**
 * The rooms this session has drawn a screen for, by id. A room's row can go while its screen is open
 * — a disband on another device, or a merge landing first — and the address must stay the room's
 * until that screen leaves, or the verdict falls to a chat's "gone" page for a thing that was never
 * a chat. A session draws a handful of rooms, so the set is as small as the user's own reading.
 */
const roomsDrawn = new Set<string>()

export function ChatPage(props: ChatPageProps) {
  const params = useParams()
  const id = props.id ?? params.id
  // The push that named this chat leaves the tray now that its screen is open (ADR 0132).
  useDismissChatPushes(id)
  // Where the reader is: the conversation this screen draws is the one the app last had open, for
  // Home to open beside its tree at a two-pane width (ADR 0240). Written on the address rather than
  // on the record, so a conversation whose row is still out is remembered too — and stamped again as
  // the reader leaves it, since an hour spent inside one conversation must not read as an hour away
  // from it.
  useEffect(() => {
    if (!id) return
    writeLastOpen(id)
    return () => writeLastOpen(id)
  }, [id])
  const verdict = useLiveQuery(async () => {
    const chat = id ? await db.conversations.get(id) : undefined
    // A canvas's chat is no chat: its address opens the canvas it belongs to (ADR 0113).
    if (chat?.canvasId) return `canvas\n${chat.canvasId}`
    // A room is no bot's chat either: its own screen reads the Host's log, and its address is the
    // chat's because back, deep links and the sidebar's highlight already work there (ADR 0116).
    if (chat?.room) {
      void loadRoomChat()
      if (id) roomsDrawn.add(id)
      return `room\n${id}`
    }
    // The row is gone, and this session drew it as a room: the room keeps its address and its own
    // screen is what leaves for the list (ADR 0122), rather than a chat's goodbye being drawn for it.
    if (!chat && id && roomsDrawn.has(id)) {
      void loadRoomChat()
      return `room\n${id}`
    }
    // A record an older plugin published for a run is no chat: its address lands on the run's own
    // screen, before the chat screens' paths, neither of which can take a turn in a `cron` session
    // (ADR 0210).
    if (chat?.routine) return `run\n${chat.hermesSessionId}`
    const bot = chat
      ? await db.profiles.get(chat.profileId)
      : id
        ? undefined
        : await getActiveProfile()
    // A chat with no record yet, whose bot can be called: chat-next's blank surface, named by the
    // bot it would go to, since a pick of another bot draws another one.
    if (bot && opensOnBlank(id, bot)) {
      // The chunk loads while the verdict settles, not after the screen is chosen.
      void loadBlankChat()
      return `blank\n${bot.id}`
    }
    const next = opensOnChatNext(chat, bot)
    // The chunk loads while the verdict settles, not after the screen is chosen.
    if (next) void loadChatNext()
    return `${next ? "next" : "current"}\n${id}`
  }, [id])
  // While the verdict for a chat just switched to is still out, the screen that drew the last one
  // keeps drawing: the current screen holds the chat it left until the new one is ready.
  const [screenKind, subjectId] = verdict?.split("\n") ?? []
  // The screen this chat opens on, wrapped once: the one Previewer a screen mounts is the same
  // instance whichever screen drew the thread.
  const screen =
    screenKind === "canvas" && subjectId ? (
      <Navigate to={`/canvas/${subjectId}`} replace />
    ) : screenKind === "blank" && subjectId ? (
      // Keyed by the bot it draws: another bot's new chat is a fresh surface, with its own pick.
      <Suspense fallback={null}>
        <ChatNextBlank key={subjectId} botId={subjectId} slot={props.slot} />
      </Suspense>
    ) : screenKind === "room" && verdict === `room\n${id}` && id ? (
      <Suspense fallback={null}>
        <RoomChat key={id} id={id} slot={props.slot} />
      </Suspense>
    ) : screenKind === "run" && subjectId ? (
      <Navigate to={routineRunPath(subjectId)} replace />
    ) : screenKind === "next" && verdict === `next\n${id}` && id ? (
      <NextChat
        // Keyed by the chat it draws: a thread opened from Main is a fresh instance, which is what
        // lets it take the handover meant for its own id (ADR 0096).
        key={id}
        id={id}
        slot={props.slot}
      />
    ) : screenKind === "current" ? (
      <CurrentChatPage {...props} />
    ) : null
  if (screen) return <PreviewerProvider>{screen}</PreviewerProvider>
  return (
    <div
      data-slot="chat-pane"
      data-pane={props.slot}
      className="relative flex min-h-0 flex-1 flex-col"
      inert
    >
      <PendingChat />
    </div>
  )
}

/**
 * Ends a session at the tap, the way the Edit sheet ended it: this device stops the turn, and the host
 * closes the session's work behind it (ADR 0080) — the close reports a kept worktree or a refusal when
 * it ends, so nothing here waits on it.
 */
function closeSession(chat: Conversation, profile: Profile) {
  stopMessage(chat.id)
  void closeSessionWork(chat, profile).catch(quietly("Closing a session"))
}

/**
 * A code session's own actions, behind the `…` its bar trails after the context ring (ADR 0196, G7):
 * the mark it can wear and the states a reader sets on it, then the one way it is taken away.
 *
 * `Pin` is `pinItem`'s, read exactly as a chat's. `Resolve` flips this device's `resolvedAt` on the row
 * — and `Reopen` clears it — which is the write the Edit sheet made. `Archive` is the one mark a
 * session and a chat are put away with (ADR 0235): it asks first, in the words the close asks in,
 * closes the session's work on the host (ADR 0080) and puts the row away here and on the host's own
 * archive (ADR 0159). An archived session offers `Unarchive` in its place, which clears the mark —
 * and the `discardedAt` a device wrote before the archive had that name — and no `Resolve`, since a
 * put-away session has nothing left to resolve. Only `Delete` wears the danger tone; `Archive` asks
 * as Discard did, and its question travels with the item that opened it.
 */
function SessionMenu({
  chat,
  profile,
  onDeleted,
}: {
  chat: Conversation
  /** The bot the session works as: the host that closes its work. */
  profile: Profile
  /** Where to go once the session is gone — Code's list, as the sheet's delete went. */
  onDeleted: () => void
}) {
  const [deleting, setDeleting] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const archived = archivedSession(chat)
  const marks: BarMenuItem[] = []
  // The pin is a row no list would draw on an archived session, so it is read off the archive the
  // same way every list reads it — a legacy discard included.
  const pin = pinAction({ ...chat, archived })
  if (pin) marks.push(pin)
  if (!archived) {
    marks.push({
      id: "resolve",
      label: chat.resolvedAt ? "Reopen" : "Resolve",
      icon: chat.resolvedAt ? RotateCcwIcon : CheckIcon,
      onSelect: () => {
        void updateConversation(chat.id, {
          resolvedAt: chat.resolvedAt ? undefined : Date.now(),
        }).catch(quietly("Resolving a session"))
      },
    })
  }
  marks.push(
    archived
      ? {
          id: "unarchive",
          label: "Unarchive",
          icon: ArchiveRestoreIcon,
          onSelect: () => {
            void setArchived(chat.id, false).catch(quietly("Unarchiving a session"))
          },
        }
      : {
          id: "archive",
          label: "Archive",
          icon: ArchiveIcon,
          onSelect: () => setArchiving(true),
        },
  )
  const danger: BarMenuItem[] = [
    {
      id: "delete",
      label: "Delete",
      icon: Trash2Icon,
      onSelect: () => setDeleting(true),
    },
  ]
  return (
    <>
      <BarMenu label="Session options" marks={marks} danger={danger} />
      <ConfirmDestructive
        open={deleting}
        onOpenChange={setDeleting}
        title="Delete this session?"
        description={CLOSE_WORDS + " Hermes keeps its copy."}
        confirmLabel="Delete"
        onConfirm={async () => {
          // The row goes now, not when the host has finished: it is already closed, and the close
          // reports a kept worktree or a refusal when it ends (ADR 0080).
          closeSession(chat, profile)
          await deleteConversation(chat.id)
          onDeleted()
        }}
      />
      <ConfirmDestructive
        open={archiving}
        onOpenChange={setArchiving}
        title="Archive this session?"
        description={CLOSE_WORDS + " It moves to Closed."}
        confirmLabel="Archive"
        onConfirm={async () => {
          // The row moves at once, as the delete's does; the host's close runs on beside it, and the
          // archive is written here and on the host so the session leaves every Hermes surface too.
          closeSession(chat, profile)
          await setArchived(chat.id, true)
        }}
      />
    </>
  )
}

/** A chat drawn by chat-next, under the chat's own header: a bot's chat is a chat, Main among them. */
function NextChat({ id, slot }: { id: string; slot: HoldSlot }) {
  const chat = useLiveQuery(() => db.conversations.get(id), [id])
  const bot = useLiveQuery(
    async () => (chat ? db.profiles.get(chat.profileId) : undefined),
    [chat?.profileId],
  )
  const ready = Boolean(chat && bot && chat.id === id)
  const { state: address } = useLocation()
  const { root, up } = useNav()
  // A session is a place in a project: it sits under Code, unless it is drawn beside Code's list,
  // and a session nothing was sent in isn't kept.
  const session = chat?.projectId ? chat : undefined
  // A session stands beside the list that opened it: Code's, Home's tree, or the Projects list a
  // project of which handed it over — and only beside one, so a session on its own still leads back.
  const homePane = useHomePane()
  const projectsPane = useProjectsPane()
  const beside = Boolean(useCodePane() ?? homePane ?? projectsPane) && Boolean(session)
  useRememberOpened("code", session?.id)
  const {
    leave,
    underCode,
    dialog: leaveDialog,
  } = useSessionLeave({
    id,
    session,
    beside,
    unsent: isUnsent,
  })
  // Developer's **Hide Chat, Projects and Code**: a deleted session steps onto the tree where Code's
  // list is hidden (ADR 0240).
  const screensHidden = useListScreensHidden()
  const botChat = Boolean(chat?.main)
  // Main's title is the bot's own name, since the bar presses onto the bot rather than a chat.
  const botTitle = useBotName(botChat ? chat?.profileId : undefined)
  const lead = useChatLead({
    listed: Boolean(chat && listsAsChat(chat)),
    // A chat of a bot's, Main included, is one rung off its list, so the hook registers its leading
    // control's move as the platform's back; a session holds no list, so nothing is registered for it.
    underCode,
    leave,
  })
  // The repos a session not started yet will work in; the project screen hands its project over.
  const handed = (address as { project?: HermesProject } | null)?.project
  const projectId = session?.projectId
  const projects = useProjects(
    projectId && bot?.baseUrl && bot.apiKey !== undefined
      ? { baseUrl: bot.baseUrl, apiKey: bot.apiKey }
      : undefined,
  )
  const project = [projects?.find((p) => p.id === projectId), handed].find(
    (p) => p && p.id === projectId,
  )
  const sessionRepos: RepoRef[] = session?.worktree?.repos.length
    ? session.worktree.repos
    : project
      ? projectRepos(project)
      : []
  const unstarted = Boolean(session) && !(session!.updatedAt > session!.createdAt)
  const botBase = bot?.baseUrl
  const botKeyOf = bot?.apiKey
  useEffect(() => {
    if (!projectId || !unstarted || !botBase || botKeyOf === undefined) return
    readProjects({ baseUrl: botBase, apiKey: botKeyOf }).catch(quietly("Reading projects"))
  }, [projectId, unstarted, botBase, botKeyOf])
  // Opening one of a bot's own chats makes that bot the app's active one, its list and its screens
  // reading it from there.
  const ownedBy = chat && listsAsChat(chat) ? chat.profileId : undefined
  useEffect(() => {
    if (ownedBy) void setActiveProfile(ownedBy)
  }, [ownedBy])
  useLayoutEffect(() => {
    if (ready) hold(slot, id)
  }, [ready, slot, id])
  const [usageOpen, setUsageOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // From 1024px a bot's profile opens as a drawer over its own chat, which stays behind it: the
  // screen is the bot's, and leaving it to read its profile was a step out and back (ADR 0219).
  const [profileOpen, setProfileOpen] = useState(false)
  const large = useLarge()
  const { summaries, usage, providerUsage, limit } = useChatSurface(chat, bot, () =>
    setUsageOpen(true),
  )
  const [away, setAway] = useState(false)
  // What the thread's own row is saying, reported by the view below; the bar repeats it (ADR 0196).
  const [threadLine, setThreadLine] = useState<ThreadLine>()
  const online = useOnline()
  // Whether the line falls through to presence at all: a live reply's words and a session's
  // repositories answer before it, so neither the clock nor this bot's store is read for them.
  const threadText = session ? undefined : threadLine?.line.text
  const needsPresence = !session && !away && !threadText
  const now = useNow(needsPresence)
  const answer = useChatStore(needsPresence ? bot?.id : undefined)
  // A chat is edited from its bar, and so is a session; a chat not yet started is not.
  const editable = Boolean(chat) && !(session && unstarted)
  // A chat's and a session's bar trails its context ring and then its `…` (ADR 0196, G7): a chat's
  // Pin, Archive and Delete, a session's Pin, Resolve and Archive over Delete. Main keeps no menu at
  // all. Held, so a streamed token does not rebuild the menu.
  const menu = useMemo(
    () =>
      chat && bot && bot.baseUrl.trim() && editable && !chat.main ? (
        session ? (
          <SessionMenu
            chat={session}
            profile={bot}
            onDeleted={() => up(landingOf(CODE_PATH, screensHidden))}
          />
        ) : (
          <ChatMenu
            chat={chat}
            ending={deleteChatEnding(chat, () => root("/"))}
            onArchived={lead.stepBack}
          />
        )
      ) : undefined,
    [chat, bot, editable, session, up, root, lead.stepBack, screensHidden],
  )
  // The bar's one line (ADR 0196, G3, G4): away; else the words the thread's own row is showing;
  // else what the screen says when nothing is live — the bot's presence, or a session's repositories,
  // which are all its line says. Built only for the arm that answers, so a live reply never reads
  // presence.
  const rest =
    away || threadText
      ? undefined
      : session
        ? repoLine(sessionRepos.map((repo) => repo.name)) || undefined
        : bot
          ? presenceLine(bot, now, answer)
          : undefined
  // One answer for the title, the ring and menu, the line and the head, so the two screens cannot
  // drift (ADR 0196); `away` is this screen's own, and a session's rest is its repositories'.
  const bar = useChatBar({
    botChat,
    botId: chat && bot && bot.baseUrl.trim() ? bot.id : undefined,
    title: botTitle ?? (unstarted ? "" : (chat?.title ?? "")),
    editable,
    open: settingsOpen,
    usage,
    onOpenUsage: () => setUsageOpen(true),
    onEdit: () => setSettingsOpen(true),
    openProfile: large && bot ? () => setProfileOpen(true) : undefined,
    menu,
    away,
    online,
    thread: session ? undefined : threadLine,
    rest,
    seed: chat?.id ?? "",
    // The bar always draws the bot's face, at every width: it is the one control onto the bot's
    // profile, which a list beside the pane does not answer for (ADR 0228).
    head: bot ? (
      <Bot id={bot.botId} animate mood={away ? "sleepy" : undefined} className="size-10" />
    ) : undefined,
  })
  return (
    <div
      data-slot="chat-pane"
      data-pane={slot}
      data-chat-next
      data-code-session={chat?.projectId ? "" : undefined}
      className="relative flex min-h-0 flex-1 flex-col"
      inert={!ready}
    >
      {chat && bot && ready ? (
        <>
          <ChatHeader
            title={bar.title}
            onTitlePress={bar.onTitlePress}
            line={bar.line}
            head={bar.head}
            headLabel={bar.headLabel}
            onHeadPress={bar.onHeadPress}
            muted={Boolean(chat.muted || bot.muted)}
            actions={bar.actions}
            leading={lead.leading}
          />
          <ChatBody
            chat={chat}
            bot={bot}
            summaries={summaries}
            blank={unstarted ? { botId: bot.botId, repos: sessionRepos } : undefined}
            onAway={setAway}
            onLine={session ? undefined : setThreadLine}
            limit={limit}
          />
          {editable && !botChat && (
            <ChatSettings
              chat={chat}
              open={settingsOpen}
              onOpenChange={setSettingsOpen}
              code={session ? { repos: sessionRepos.map((repo) => repo.name) } : undefined}
            />
          )}
          {bot && (
            <BotProfileDrawer profile={bot} open={profileOpen} onOpenChange={setProfileOpen} />
          )}
          <UsageSheet
            open={usageOpen}
            onOpenChange={setUsageOpen}
            usage={usage}
            providerUsage={providerUsage}
          />
          {leaveDialog}
        </>
      ) : (
        <PendingChat />
      )}
    </div>
  )
}

/**
 * A chat's composer, drawn from its record: a project session's own cards take the composer's place
 * in the order the current screen draws them — closed, blocked, then a plan waiting to be approved —
 * and a chat this device holds nothing of draws none of it.
 */
function CurrentChatPage({ slot, id: named }: ChatPageProps) {
  const params = useParams()
  const { state: address } = useLocation()
  const id = named ?? params.id
  // The bar's line, read the way every bar reads one (ADR 0196): this device's network and the
  // chat-list pass's own answer for the bot, as presence words them.
  const online = useOnline()
  // The chat's own refusal: what the host said about a write made from this thread, drawn above the
  // composer for a send and where a card or a row asked for the rest. Keyed by the chat, since a
  // screen can turn from one chat to the next and nothing said about the first is about the second.
  const refusal = useRefusal(id)
  const navigate = useNavigate()
  const { root, up } = useNav()
  // Settings answer "no row" on a device that never wrote one, so an absent answer is `null` here
  // rather than the `undefined` a query that has not run hands back.
  const settings = useLiveQuery(async () => (await db.settings.get("settings")) ?? null, [])
  const found = useLiveQuery(
    async () => (id ? ((await db.conversations.get(id)) ?? null) : undefined),
    [id],
  )
  // The route is the chat on screen. The live query keeps its last result until the next one is in,
  // so a session swapped in place beside Code's list can still hand back the one before it: nothing
  // of that session may render or be acted on here — its plan card's Approve would send its plan.
  const conversation = found && found.id !== id ? undefined : found
  const gone = id !== undefined && conversation === null
  // A chat talks to its own bot; a new chat goes to the selected one. Same rule as the row above:
  // the query answers with the id it ran for, so a stale answer can't pass for this route's.
  const owners = useLiveQuery(async () => {
    const owner = id ? (await db.conversations.get(id))?.profileId : undefined
    return {
      id,
      profile: ((owner && (await db.profiles.get(owner))) || (await getActiveProfile())) ?? null,
    }
  }, [id])
  const profile = owners && owners.id === id ? owners.profile : undefined
  const threads = useLiveQuery(async () => ({ id, rows: id ? await getMessages(id) : [] }), [id])
  const messages = threads && threads.id === id ? threads.rows : undefined
  const [usageOpen, setUsageOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [todosOpen, setTodosOpen] = useState(false)
  const sheet = useCheatsheet()
  const [outputsOpen, setOutputsOpen] = useState(false)
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  // The window's edge as one value the reach watches: the oldest row this device holds, and which
  // numbering it was found in — each counts its own rows, so both are part of the edge.
  const cursor = conversation?.olderThan ? windowKey(conversation.olderThan) : undefined
  const loadOlder = useCallback(() => {
    if (!id) return
    setLoadingEarlier(true)
    loadEarlierHistory(id)
      .catch((error) => tell.error(error instanceof Error ? error.message : "Couldn't load more."))
      .finally(() => setLoadingEarlier(false))
  }, [id])
  /** The read that left the thread empty: what it was, and the facts the pane and the report keep. */
  const [readFailure, setReadFailure] = useState<DiagReadFailure>()
  const readyRef = useRef<{ id?: string }>(undefined)

  const resolved = { ...DEFAULT_SETTINGS, ...settings }
  const configured = Boolean(profile?.baseUrl.trim())
  const filesFeature = usePluginFeature(profile, "attachments")
  const streaming = messages?.find((m) => m.status === "streaming")
  const busy = Boolean(streaming)
  // Queued messages sit faded at the end of the thread until their turn, whichever clock stamped
  // the turns before them.
  const thread = useMemo(
    () =>
      messages && [
        ...messages.filter((m) => m.status !== "queued"),
        ...messages.filter((m) => m.status === "queued"),
      ],
    [messages],
  )
  // Where the host compacted this chat's context: the first message after each carries a divider above
  // it. One that fell inside a reply is drawn in the reply, where it happened, and one with nothing
  // drawn on a side of it — above the first message a device holds, or after its last — draws none.
  const compacted = useMemo(
    () => compactionMarks(thread ?? [], conversation?.compactions),
    [thread, conversation?.compactions],
  )
  // What the chat draws: its messages, with a compaction's divider above the message it sits over,
  // and nothing else — a Main is drawn like any other chat.
  const flow = useMemo(() => chatFlow({ thread, compacted }), [thread, compacted])
  const answered =
    settings !== undefined &&
    (id === undefined || conversation !== undefined) &&
    profile !== undefined &&
    messages !== undefined
  const keptReady = readyRef.current !== undefined && readyRef.current.id === id
  const ready = answered || keptReady
  useLayoutEffect(() => {
    if (answered) readyRef.current = { id }
  })
  const { drawn, cut } = useFirstRows(id ?? "", flow, answered)
  // Where this chat's model changed, as the host recorded it: the divider each turn below carries.
  const changes = useMemo(
    () => modelChanges(thread ?? [], conversation?.modelChanges),
    [thread, conversation?.modelChanges],
  )
  const draws = useDraws(thread ?? NO_ROWS, profile)
  // Only a run can be steered, and only on a Hermes that has the route.
  const [steerRoute, setSteerRoute] = useState<{ baseUrl: string; ok: boolean }>()
  const runId = streaming?.runId
  const baseUrl = profile?.baseUrl
  const apiKey = profile?.apiKey
  useEffect(() => {
    if (!runId || baseUrl === undefined) return
    let current = true
    void supportsSteer({ baseUrl, apiKey: apiKey ?? "" }).then(
      (ok) => current && setSteerRoute({ baseUrl, ok }),
    )
    return () => {
      current = false
    }
  }, [runId, baseUrl, apiKey])
  const steerable = Boolean(runId && steerRoute?.baseUrl === baseUrl && steerRoute?.ok)
  // The plugin starts what it holds once nothing runs: follow it in as soon as it does.
  const hostWaiting =
    !busy && Boolean(messages?.some((m) => m.hostQueued && m.status === "queued" && !m.queuePaused))
  useEffect(() => {
    if (!id || !hostWaiting) return
    const timer = window.setInterval(() => void refreshQueue(id), HOST_QUEUE_MS)
    return () => window.clearInterval(timer)
  }, [id, hostWaiting])
  // The queue Hermes itself holds for this chat, and the turn a restart can lose under it
  // (`plugin/pending.py`). Read as the chat opens and then at the idle pace while nothing runs — a
  // fence is written to the ledger with no event of its own, so nothing else here would say so. A
  // read that changed nothing leaves the state it was, so the screen doesn't redraw on every tick.
  const [pending, setPending] = useState<PendingQueue>()
  const [discarding, setDiscarding] = useState(false)
  // A card whose host stopped answering: still drawn — the queue may still be held — but its one
  // control can't be promised to work, so it says so rather than handing the composer back and
  // letting a message be admitted behind a fence nothing will drain.
  const [stale, setStale] = useState(false)
  // Set when this device acknowledged a lost turn: the turn it freed starts a beat later and writes
  // its first row then, so an empty thread while this holds is being filled, not missing. Cleared by
  // the ladder that follows the turn, or by the screen moving to another chat.
  const [freed, setFreed] = useState(false)
  // The timer that closes that window, kept so another chat opening (or the screen closing) ends it
  // for the chat it belongs to rather than bumping a read on whatever is on screen then.
  const freedTimer = useRef(0)
  const missed = useRef(0)
  usePoll(
    () => {
      if (!id) return setPending(undefined)
      void readPending(id)
        .then((next) => {
          missed.current = 0
          setStale(false)
          setPending((held) => (equal(held, next) ? held : next))
        })
        .catch((error) => {
          noteFailure("Reading the host's queue", error)
          if (++missed.current >= 2) setStale(true)
        })
    },
    CHAT_IDLE_MS,
    [id],
    // A running turn is not a fenced one: the FIFO that a fence holds still is the one a run drains.
    { active: Boolean(id) && !busy },
  )
  // This component outlives the chat it shows, so the last chat's queue, misses and freed turn are
  // dropped when another one opens: none of them is a fact about the chat on screen now.
  useEffect(() => {
    setPending(undefined)
    setStale(false)
    missed.current = 0
    setFreed(false)
    window.clearTimeout(freedTimer.current)
  }, [id])
  const paused = pausedQueue(pending)
  const heldQueue = Boolean(paused)
  // What this screen knows about a thread that is being filled rather than missing.
  const filling = heldQueue || Boolean(pending?.running) || busy || freed
  // `readHistory` is rebuilt only when the chat changes, so it reads this rather than a captured
  // value: the empty-thread verdict must be judged against what is true when the read answers.
  const fillingNow = useRef(false)
  useEffect(() => {
    fillingNow.current = filling
  }, [filling])
  // Bumped when the freed turn's window closes, so the thread is read once more and says what it
  // finds rather than spinning on a read that already answered.
  const [freedCheck, setFreedCheck] = useState(0)
  const discardLost = async () => {
    // The row the card drew as lost is the row acknowledged: one answer, not two readings of it.
    if (!id || !paused) return
    setDiscarding(true)
    try {
      const next = await discardLostTurn(id, paused.lost)
      setPending(next)
      setStale(false)
      // The turn this frees writes its first row within the ladder that follows it; the last rung is
      // when the window closes and the thread is read again, so a turn that never came draws the
      // pane rather than a spinner nobody is filling.
      setFreed(true)
      const chat = id
      window.clearTimeout(freedTimer.current)
      freedTimer.current = window.setTimeout(() => {
        if (latest.current.chat?.id !== chat) return
        setFreed(false)
        setFreedCheck((n) => n + 1)
      }, HOST_QUEUE_SETTLE_MS)
    } catch (error) {
      setFreed(false)
      // The card that asked holds the words: it is the surface still on screen when the host refuses.
      throw error
    } finally {
      setDiscarding(false)
    }
  }
  const awaitingApproval = messages?.find((m) => m.approval && !m.approval.resolved)
  const awaitingClarify = messages?.find((m) => m.clarify && !m.clarify.resolved)
  // Only the plugin sees each model call; Hermes's API sums a turn's calls, so nothing else is exact.
  const tracked = Boolean(profile?.apiKey && !profile.disabled)
  const todos = (tracked && conversation?.todos?.items) || []
  const todoProgress = tracked ? conversation?.todos?.progress : undefined
  // A session of a Hermes Project: works in its worktree, with a mode, a PR and a resolved state.
  const session = conversation?.projectId ? conversation : undefined
  // The files the session filed in its library, as the pill above the composer counts them.
  const outputs = session?.library?.count ?? 0
  // Every pull request the session has, the ones it already finished included, as the drawer lists.
  const prs = session?.prs ?? []
  const firstPrLabel = prs.length ? prLabel(prs[0], prs) : undefined
  // While a pull request's checks run, read them again every few seconds so the pill turns
  // green (or orange) as soon as they do. Forced, so the freshness gate doesn't skip a tick that
  // lands just inside its window.
  const checksRunning = prChecksPending(session?.prs)
  useEffect(() => {
    if (!id || !checksRunning) return
    const read = () => {
      if (document.visibilityState === "visible") void refreshPrs(id, { force: true })
    }
    read()
    const timer = window.setInterval(read, PR_PENDING_MS)
    return () => window.clearInterval(timer)
  }, [id, checksRunning])
  // The pick the chat's row holds, Default included.
  const keptModel = conversation?.modelChoice
  // As the menu reads a pick: the Default row's marker is no pick at all.
  const modelChoice = chosenOf(keptModel)
  const chooseModel = (choice: ModelChoice | undefined) => {
    if (!conversation) return
    const stored = storedPick(choice)
    // Re-picking the model the chat already holds would wake every query over its row for nothing.
    if (samePick(conversation.modelChoice, stored)) return
    // The pill's pick closes as it writes, so the words land on the chat the pill was opened from.
    void attempt("save that", () =>
      updateConversation(conversation.id, { modelChoice: stored }),
    ).then(refusal.refuse)
  }
  // The chat's model pill: the composer's, and the plan-ready card's while a plan waits on it. A
  // chat with no record has no pick to write, so it has no pill.
  const modelPill = (extra: { display?: "pill" | "block"; disabled?: boolean }) =>
    configured &&
    conversation && (
      <ModelMenu profile={profile} choice={modelChoice} onChoose={chooseModel} {...extra} />
    )
  // What this chat runs next: its own pick while the composer's picker is on, else the model
  // Hermes runs. The switch is read where that answer is given, so this screen hands over no pick.
  const { usage, provider, providerUsage, notice, noticeDismissed } = useChatUsage(
    conversation,
    profile,
  )
  const profileId = profile?.id

  // The plugin holds a session's mode and pending plan; an empty session never catches up below.
  const sessionId = session?.id
  useEffect(() => {
    if (sessionId) {
      void refreshWorkspace(sessionId)
      void refreshLibrary(sessionId)
    }
  }, [sessionId])

  // A chat synced from another device arrives empty; its transcript is on Hermes.
  const needsHistory =
    Boolean(conversation && conversation.updatedAt > conversation.createdAt) &&
    messages?.length === 0
  // A chat whose queue is held, or whose turn the host is running, and whose thread is empty is
  // being filled rather than unread: the turn writes its first row a beat later, so neither a read
  // that failed nor a spinner that never lands is the truth (ADR 0108).
  const pausedEmpty = filling && !flow.length
  const threadUnread = needsHistory && readFailure?.chat.id === id && !pausedEmpty
  const loadingHistory = needsHistory && !threadUnread && !pausedEmpty
  // A read describes the chat as it is when it fails, which is no reason for the read to run again.
  const latest = useRef({ chat: conversation, profile, stored: messages?.length ?? 0 })
  useEffect(() => {
    latest.current = { chat: conversation, profile, stored: messages?.length ?? 0 }
  })
  // The pane says the read failed and offers Try again; a toast on top of it says it twice.
  const readHistory = useCallback(() => {
    if (!id) return
    const at = Date.now()
    const failed = (error?: unknown) => {
      const { chat, profile, stored } = latest.current
      if (!chat || !profile) return
      const failure = describeReadFailure({
        at,
        error,
        chat,
        profile,
        stored,
        endpoint: "/api/sessions/{id}/messages",
      })
      setReadFailure(failure)
      reportUnreadThread(failure)
    }
    // A chat whose queue the host holds is empty by design (the lost turn never wrote its row),
    // which the card states, so neither outcome is recorded as a failed read (ADR 0108). Asked
    // through `readPending`, which the card's poll shares: one question, one request.
    const held = async () => {
      if (fillingNow.current) return true
      return Boolean(pausedQueue(await readPending(id).catch(() => undefined)))
    }
    reconcileHistory(id)
      .then(async (count) => {
        if (count || (await held())) return
        failed()
      })
      .catch(async (error) => {
        if (await held()) return
        failed(error)
      })
  }, [id])
  useEffect(() => {
    // The queue's answer belongs to the question: a fence lifted is what makes the read worth making
    // again, and a fence still in place is what leaves the thread empty without a word.
    if (needsHistory && !pausedEmpty) readHistory()
  }, [needsHistory, pausedEmpty, freedCheck, readHistory])
  const retryHistory = useCallback(() => {
    setReadFailure(undefined)
    readHistory()
  }, [readHistory])
  const readDetails = useCallback(
    () => (readFailure ? formatReadFailure(readFailure) : ""),
    [readFailure],
  )

  // Other devices add turns on Hermes. Catch up when the chat opens, when sync brings news of it,
  // when this tab comes back, and now and then while it's on screen.
  const updatedAt = conversation?.updatedAt
  const hasMessages = (messages?.length ?? 0) > 0
  // A session with a past is never drawn as one nobody started: it has a thread, unread. What Main
  // draws is its flow — messages, cards and the markers and dividers no message follows — so that
  // one list answers "is there anything here", not the messages or the cards on their own.
  const unstarted = !gone && configured && !flow.length && !needsHistory
  // The agents this chat's agent delegated to, for their cards in the thread. Only a call that set a
  // subagent to work turns the poll on: a list, steer or stop runs no agent to wait for (ADR 0053).
  const spawning = useMemo(() => spawnInFlight(messages), [messages])
  const agents = useSessionAgents(conversation ?? undefined, profile, spawning, busy)
  // A child is at work if this device's list says so or the host's own count does: the list folds
  // the answers to a stop made here, so it reads quiet while the host still holds the child.
  const hostChildren = useLiveSubagents()[conversation?.hermesSessionId ?? ""] ?? 0
  const subagentsRunning = useMemo(
    () => Math.max(runningAgents(agents).length, hostChildren),
    [agents, hostChildren],
  )
  const lastId = thread?.at(-1)?.id
  // The count is drawn once: on the last reply's own line, or at the thread's foot where it draws
  // none. This screen draws no catch-up line, so it has no second row to keep it off.
  const drawsInline =
    subagentsRunning > 0 && Boolean(thread?.at(-1) && carriesCount(thread.at(-1)!))
  // What the reply's own foot is saying, read by the same two rules the row reads it by — so the bar
  // above the thread repeats its words rather than wording a second line (ADR 0196). The count rides
  // the line here as it does there; the bar asks only for its words.
  const threadLine = useMemo(
    () => threadLineFor(thread, subagentsRunning, id ?? ""),
    [thread, subagentsRunning, id],
  )
  const [agentView, setAgentView] = useState<DelegatedAgent>()
  const [agentsOpen, setAgentsOpen] = useState(false)
  const showSubagents = useCallback(() => setAgentsOpen(true), [setAgentsOpen])
  const agentsSource = useMemo(
    () =>
      agents && baseUrl && apiKey
        ? {
            agents,
            server: { baseUrl, apiKey },
            sessionId: conversation?.hermesSessionId,
            onOpen: (agent: DelegatedAgent) => setAgentView(agent),
          }
        : null,
    [agents, baseUrl, apiKey, conversation?.hermesSessionId, setAgentView],
  )
  const hostStopsAll = usePluginFeatureOn(profile, "subagents_stop_all")
  /** The screen's Stop: the turn, and every subagent the session holds. */
  const stopEverything = useCallback((): boolean => {
    if (!id) return false
    stopMessage(id)
    const source = agentsSource
    const sessionId = source?.sessionId
    if (source && sessionId)
      void attempt("stop the subagents", () =>
        stopSubagents(source.server, sessionId, source.agents, { stopAll: hostStopsAll }),
      ).then(refusal.refuse)
    return true
  }, [id, agentsSource, hostStopsAll, refusal.refuse])
  // Only persistent /v1/runs work survives losing the app's connection; legacy streams do not.
  useBreakReminderEligibility(
    isBackgroundSafeRunActive({
      busy,
      runId,
      awaitingApproval: Boolean(awaitingApproval),
      awaitingClarify: Boolean(awaitingClarify),
      resolved: Boolean(conversation?.resolvedAt),
      archived: Boolean(conversation?.archived || conversation?.discardedAt),
      blocked: Boolean(conversation?.blocked),
    }),
  )
  // A server that streams its changes says when this chat's session moves; the timer is a net.
  const streamOpen = useLive(profile)
  useEffect(() => (id ? watchChat(id) : undefined), [id])
  // The host's shared answer says at once when a run started elsewhere, which the timer would find
  // only at its next round. Run-scoped on purpose: `reattachRun` only ever picks up a run of this
  // session (`adoptRun` bails on `knownLiveRun`), so a chat whose turn has ended and whose subagents
  // still work has nothing here to reattach — its work reads `working` from the state rule
  // (`session-work.ts`), a finished delivery draws nothing in the thread, and the composer stays the
  // user's. The wake turn it starts is a run: it is followed here once the host lists it.
  const runStatus = useLiveRun(
    tracked && baseUrl && apiKey ? { baseUrl, apiKey } : undefined,
    conversation?.hermesSessionId,
  )
  const hostRuns = Boolean(runStatus)
  // What the run still has to do is read from one answer, the rule the plugin holds its
  // run-finished push to as well: the run has ended and no subagent it left at work still runs.
  // Neither half alone says it — a delegation outlives the turn that dispatched it, and a run
  // started elsewhere lists before this device streams a word of it.
  const subagents = useLiveSubagents()
  const runLive = !runFinished({
    live: runStatus,
    local: { streaming: busy },
    subagents: conversation ? subagents[conversation.hermesSessionId] : undefined,
  })
  // Until the host has written the running turn to its transcript there is nothing to show yet.
  usePoll(() => id && void reattachRun(id).catch(quietly("Following a run")), RUNS_MS, [id], {
    active: Boolean(id && hasMessages && hostRuns && !busy),
    immediate: false,
  })
  usePoll(
    () => {
      if (!id) return
      reattachRun(id).catch(quietly("Reattaching a run"))
      reconcileHistory(id).catch(quietly("Catching up a chat"))
    },
    streamOpen ? SAFETY_MS : CATCH_UP_MS,
    [id, updatedAt, hostRuns, hostRuns && messages?.length],
    { active: Boolean(id && hasMessages) },
  )

  // A session not started yet names the repos it will work in; the project screen hands its project
  // over, and it's read again here regardless.
  const handed = (address as { project?: HermesProject } | null)?.project
  const projectId = session?.projectId
  const projects = useProjects(
    projectId && baseUrl && apiKey !== undefined ? { baseUrl, apiKey } : undefined,
  )
  const fetchedProject = projects?.find((p) => p.id === projectId)
  useEffect(() => {
    if (!projectId || hasMessages || !baseUrl || apiKey === undefined) return
    readProjects({ baseUrl, apiKey }).catch(quietly("Reading projects"))
  }, [projectId, hasMessages, baseUrl, apiKey])
  const project = [fetchedProject, handed].find((p) => p && p.id === projectId)
  const sessionRepos: RepoRef[] = session?.worktree?.repos.length
    ? session.worktree.repos
    : project
      ? projectRepos(project)
      : []

  // Opening one of a bot's own chats makes that bot the app's active one, its list and its screens
  // reading it from there.
  const ownedBy = conversation && listsAsChat(conversation) ? conversation.profileId : undefined
  useEffect(() => {
    if (ownedBy) void setActiveProfile(ownedBy)
  }, [ownedBy])

  // A session opens beside Code's list where there's room, and is then a top-level screen with
  // nothing to go back to.
  // A session stands beside the list that opened it: Code's, Home's tree, or the Projects list a
  // project of which handed it over — and only beside one, so a session on its own still leads back.
  const homePane = useHomePane()
  const projectsPane = useProjectsPane()
  const beside = Boolean(useCodePane() ?? homePane ?? projectsPane) && Boolean(session)
  useRememberOpened("code", session?.id)
  const {
    leave,
    underCode,
    dialog: leaveDialog,
  } = useSessionLeave({
    id,
    session,
    beside,
    unsent: hasNoMessages,
  })
  // Developer's **Hide Chat, Projects and Code**: a deleted session steps onto the tree where Code's
  // list is hidden (ADR 0240).
  const screensHidden = useListScreensHidden()
  const botChat = Boolean(conversation?.main)
  // Main's title is the bot's own name, since the bar presses onto the bot rather than a chat.
  const botTitle = useBotName(botChat ? conversation?.profileId : undefined)
  const lead = useChatLead({
    listed: Boolean(conversation && listsAsChat(conversation)),
    // The same guard as the leading control's: a bot's conversation, Main included, is answered by its
    // list. A session holds no list, so nothing is registered for it.
    underCode,
    leave,
  })
  const seenId = conversation?.id
  const seenAt = session ? lastActivityAt(session) : (conversation?.updatedAt ?? 0)
  useAcknowledgeActivity(seenId, seenAt)

  const send = async (text: string, attachments: Attachment[] = [], at?: number) => {
    if (!id) return
    // So a reply that builds on another device's latest turn shows after it, not before; a chat
    // that caught up a moment ago doesn't wait again.
    if (!caughtUpWithin(id, SEND_CAUGHT_UP_MS))
      await Promise.race([reconcileHistory(id).catch(() => undefined), wait(1500)])
    await sendMessage(id, text, { attachments, at })
  }

  // Nothing started has no title yet, and its bot is the big one in the middle. A chat gone from this
  // device draws no title: it is never drawn as a new one, and a header standing empty is the honest
  // answer.
  const headerTitle = gone ? "" : unstarted ? "" : (conversation?.title ?? NEW_CHAT_TITLE)
  // A bot's own chat is edited from its bar; a session and a chat this device cannot draw are not.
  const editable = Boolean(conversation) && !unstarted && !gone
  // A chat's `…` after the ring: its marks and endings, or a session's. Held, so a streamed token
  // does not rebuild the menu; Main keeps no menu at all, and a session whose bot this device cannot
  // name keeps none, as it did when they stood in its sheet.
  const menu = useMemo(
    () =>
      conversation && editable && !conversation.main ? (
        session ? (
          profile && (
            <SessionMenu
              chat={session}
              profile={profile}
              onDeleted={() => up(landingOf(CODE_PATH, screensHidden))}
            />
          )
        ) : (
          <ChatMenu
            chat={conversation}
            ending={deleteChatEnding(conversation, () => root("/"))}
            onArchived={lead.stepBack}
          />
        )
      ) : undefined,
    [conversation, editable, session, profile, up, root, lead.stepBack, screensHidden],
  )

  // The bar's one line (ADR 0196, G3, G4): the thread's own word while a reply is live, else what the
  // screen says when nothing is — the bot's presence, or a session's repositories, which are all its
  // line says. A host the chat-list pass could not reach is away: the pass's own answer for this bot
  // is the sentence the bar says, where this screen counts no read misses of its own.
  const threadText = session ? undefined : threadLine?.line.text
  const needsPresence = !session && !gone && !threadText
  const now = useNow(needsPresence)
  const answer = useChatStore(needsPresence ? profile?.id : undefined)
  const away = answer === "unreachable"
  const rest =
    gone || threadText
      ? undefined
      : session
        ? repoLine(sessionRepos.map((repo) => repo.name)) || undefined
        : profile
          ? presenceLine(profile, now, answer)
          : undefined
  const bar = useChatBar({
    botChat,
    botId: conversation && configured ? conversation.profileId : undefined,
    title: botTitle ?? headerTitle,
    editable,
    open: settingsOpen,
    usage,
    onOpenUsage: () => setUsageOpen(true),
    onEdit: () => setSettingsOpen(true),
    menu,
    away,
    online,
    thread: gone ? undefined : session ? undefined : threadLine,
    rest,
    seed: id ?? "",
    // The bar draws the bot's face at every width, as the thread's own head does beside a list
    // (ADR 0228): a chat whose bot this device has not read keeps the app's default face, which is
    // what `Bot` draws for an id it held none for.
    head: <Bot id={profile?.botId} animate className="size-10" />,
  })

  const frame = ready ? (
    <>
      <ChatHeader
        title={bar.title}
        onTitlePress={bar.onTitlePress}
        line={bar.line}
        head={bar.head}
        headLabel={bar.headLabel}
        onHeadPress={bar.onHeadPress}
        muted={Boolean(conversation?.muted || profile?.muted)}
        actions={bar.actions}
        leading={lead.leading}
      />

      {flow.length > 0 ? (
        <MessageScrollerProvider key={id ?? "new"} autoScroll defaultScrollPosition="end">
          <MessageScroller className="flex-1">
            <MessageScrollerViewport aria-label="Messages">
              <MessageScrollerContent
                // A cut chat's rows sit at the end, where they will be once the rows above land.
                className={cn("w-full gap-6 pt-32 pb-6", THREAD_GUTTER, cut && "justify-end")}
              >
                {!cut && loadingEarlier && (
                  <div className="flex shrink-0 justify-center py-2" aria-hidden>
                    <Spinner className="size-4 text-muted-foreground" />
                  </div>
                )}
                <AgentsContext.Provider value={agentsSource}>
                  {drawn.map((entry) => {
                    if (entry.kind === "compaction")
                      return (
                        <Compacted key={`compaction-${entry.at}`} compaction={entry.compaction} />
                      )
                    // This screen names no marks of its own: the canvas lane's run is the one thread
                    // that does, and it draws them through the app view.
                    if (entry.kind === "mark") return null
                    const message = entry.message
                    // A model change is a project session's mark; a chat draws none (ADR 0087).
                    const change = session ? changes.get(message.id) : undefined
                    return (
                      <MessageScrollerItem key={message.id} messageId={message.id}>
                        {change && <ModelChange model={change} />}
                        <MessageItem
                          message={message}
                          showStats
                          busy={busy}
                          subagents={message.id === lastId ? subagentsRunning : undefined}
                          onShowSubagents={showSubagents}
                          subagentsInline={message.id === lastId && drawsInline}
                          blocks={draws.get(message.id)}
                          // Only a row that draws a seam reads these: a new array on every
                          // conversation write would wake every row's memo.
                          compactions={
                            message.seams?.length ? conversation?.compactions : undefined
                          }
                          replaced={message.seams?.length ? compacted.replaced : undefined}
                        />
                      </MessageScrollerItem>
                    )
                  })}
                  {subagentsRunning > 0 && !drawsInline && (
                    <StatusLine>
                      <SubagentCount
                        count={subagentsRunning}
                        onOpen={showSubagents}
                        place="alone"
                      />
                    </StatusLine>
                  )}
                </AgentsContext.Provider>
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
            <FollowAfterApproval pending={Boolean(awaitingApproval || awaitingClarify)} />
            <FollowOnSend lastUserId={thread!.findLast((m) => m.role === "user")?.id} />
            <LoadOlderWindow
              cursor={cursor}
              enabled={answered && !cut}
              loading={loadingEarlier}
              onLoad={loadOlder}
            />
          </MessageScroller>
        </MessageScrollerProvider>
      ) : loadingHistory ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner className="size-6" />
        </div>
      ) : threadUnread ? (
        <MissingThread onRetry={retryHistory} details={readDetails} />
      ) : pausedEmpty ? (
        // Nothing has been written in this thread yet and nothing can be until the lost turn is
        // discarded: the card below says both, and a new session's face would say neither. The pane
        // still takes its room, so the card keeps the composer's own place at the foot.
        <div className="flex flex-1" />
      ) : (
        <EmptyChatState
          botId={profile?.botId}
          configured={configured && Boolean(id)}
          session={session && { repos: sessionRepos }}
          id={conversation?.id}
          line={!gone}
        />
      )}

      <div data-slot="composer-slot" data-toast-above className={COMPOSER_SLOT}>
        <Refusal hold={refusal} className={cn(COLUMN, "mb-2")} />
        {(todos.length > 0 || prs.length > 0 || outputs > 0) && (
          // One line, centred; wider than the screen it scrolls, from the first pill.
          <div className="-mx-3 no-scrollbar flex overflow-x-auto px-3 pb-2 sm:-mx-4 sm:px-4">
            <div className="mx-auto flex w-max max-w-none min-w-full shrink-0 justify-center gap-2">
              {todos.length > 0 && (
                <TodosPill
                  items={todos}
                  progress={todoProgress}
                  live={runLive}
                  onClick={() => setTodosOpen(true)}
                />
              )}
              {outputs === 0 && prs.length === 1 && firstPrLabel ? (
                // One pull request and nothing filed: the pill itself, opening it on GitHub.
                <PrPill pr={prs[0]} label={firstPrLabel} />
              ) : (
                // Anything else there opens the session's outputs drawer, counting both.
                (outputs > 0 || prs.length > 1) && (
                  <LibraryPill count={outputs + prs.length} onClick={() => setOutputsOpen(true)} />
                )
              )}
            </div>
          </div>
        )}
        {session && archivedSession(session) ? (
          <ArchivedCard />
        ) : session?.resolvedAt ? (
          <ResolvedCard
            onReopen={() => updateConversation(session.id, { resolvedAt: undefined })}
          />
        ) : awaitingApproval ? (
          <ApprovalCard message={awaitingApproval} />
        ) : awaitingClarify ? (
          <QuestionCard key={awaitingClarify.clarify!.clarifyId} message={awaitingClarify} />
        ) : session?.blocked && !busy ? (
          <BlockedCard reason={session.blocked} />
        ) : paused ? (
          // Hermes holds this chat's queue behind a turn a restart lost: nothing typed here would
          // run, so the card takes the composer's place and names what waits (ADR 0108).
          <QueuePausedCard
            rows={paused.rows}
            discarding={discarding}
            stale={stale}
            onDiscard={discardLost}
          />
        ) : session?.planPending && session.mode === "plan" && !busy ? (
          <PlanReadyCard
            autoAvailable={tracked}
            model={modelPill({ display: "block" })}
            onApprove={async (mode) => {
              await setSessionMode(session.id, mode)
              await send(planApprovalMessage(session.planFile))
            }}
            onKeepPlanning={() => setSessionMode(session.id, "plan")}
          />
        ) : (
          <Composer
            // Sessions are swapped in place beside Code's list; each keeps its own text.
            key={session?.id}
            busy={busy}
            notice={
              <LimitNotice
                usage={{ notice, provider, noticeDismissed }}
                profileId={profileId}
                onView={() => setUsageOpen(true)}
              />
            }
            // A chat with no record is not a chat the current screen can make: nothing can be sent
            // from here, and the blank surface is where a new chat is drawn.
            disabled={!configured || !id}
            draftKey={draftKey(id)}
            onSend={send}
            onQueue={(text, attachments) => {
              if (!id) return send(text, attachments)
              void queueMessage(id, text, attachments)
            }}
            steerByDefault={resolved.steerByDefault}
            sendOnEnter={resolved.sendOnEnter}
            canSteer={steerable}
            onSteer={(text, attachments) =>
              id ? steerText(id, text, attachments) : send(text, attachments)
            }
            filesFeature={filesFeature}
            imagesAvailable={profile?.imageInput !== false}
            subagentsRunning={subagentsRunning}
            onStop={stopEverything}
            runId={runId}

            onCommand={(command) => {
              switch (command) {
                case "settings":
                  return navigate("/settings")
                case "cheatsheet":
                  return void sheet.show()
                default: {
                  const unhandled: never = command
                  return unhandled
                }
              }
            }}
            connection={serverConfig(profile)}
            botName={profile?.name}
            mentionable={profile ? { bot: profile, here: id } : undefined}
            dictationWords={profile?.vocabulary}
            dictationHint={dictationHint({
              title: conversation?.title,
              project: project?.name,
              repos: sessionRepos,
            })}
            session={
              session && {
                mode: session.mode,
                autoAvailable: tracked,
                onMode: (mode) => {
                  // The sheet closes as the mode is picked, so the words land on the chat's notice.
                  void attempt("change the mode", () => setSessionMode(session.id, mode)).then(
                    refusal.refuse,
                  )
                },
              }
            }
            model={modelPill({ disabled: busy })}
          />
        )}
      </div>

      <TodosSheet
        open={todosOpen}
        onOpenChange={setTodosOpen}
        items={todos}
        progress={todoProgress}
        live={runLive}
      />
      <SubagentsSheet
        open={agentsOpen}
        onOpenChange={setAgentsOpen}
        source={agentsSource ?? undefined}
      />
      <AgentPopup
        agent={agentView}
        server={serverConfig(profile)}
        open={agentView !== undefined}
        onOpenChange={(next) => !next && setAgentView(undefined)}
      />
      <Cheatsheet open={sheet.open} onOpenChange={sheet.setOpen} switches={sheet.switches} />
      <UsageSheet
        open={usageOpen}
        onOpenChange={setUsageOpen}
        usage={usage}
        providerUsage={providerUsage}
      />
      {editable && !botChat && conversation && (
        <ChatSettings
          chat={conversation}
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          code={session && profile ? { repos: sessionRepos.map((repo) => repo.name) } : undefined}
        />
      )}
      {session && (
        <OutputsDrawer
          open={outputsOpen}
          onOpenChange={setOutputsOpen}
          session={session}
          config={serverConfig(profile)}
        />
      )}

      {leaveDialog}
    </>
  ) : null

  useLayoutEffect(() => {
    if (ready) hold(slot, id)
  })

  return (
    <CodeFaceProvider value={session ? CODE_FACE : undefined}>
      <div
        data-slot="chat-pane"
        data-pane={slot}
        className="relative flex min-h-0 flex-1 flex-col"
        inert={!ready}
      >
        {ready ? (
          <ThreadRefusal.Provider value={refusal}>{frame}</ThreadRefusal.Provider>
        ) : (
          <PendingChat />
        )}
      </div>
    </CodeFaceProvider>
  )
}
