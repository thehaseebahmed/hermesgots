/**
 * A bot's hub, with real bots: the header's face, Roster on a hold, the sidebar, rail or drawer, and
 * the bot's chat in the middle. The app opens on the bot this device was in last. History is the
 * way back: a link inside a page and a sidebar control alike push over the page on screen (ADR 0325,
 * `lib/hub-navigation.ts`). Switching bots replaces the current address.
 *
 * Built so far are Chat, which talks to the bot (`chat-place.tsx`), Threads, Settings, the bot's
 * profile (`profile-place.tsx`), where a tap on the face goes while a hold opens Roster, and
 * Projects (`projects-place.tsx`). The whole shell is
 * there: Places, More, and search all open their page,
 * and a page not built yet says so (`unbuilt-page.tsx`). Manage stays out until its milestone.
 */
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"
import { useLocation, useNavigate, useParams } from "react-router"
import { useHubNavigation } from "@/lib/hub-navigation"

import { needYou, type Bot } from "@/components/bots"
import type { ProfileTab } from "@/components/profile-parts"
import { Hub, HubScreen } from "@/components/hub"
import { InSlot, type Slots } from "@/components/lineup-gather"
import { FaceButton } from "@/components/face-button"
import type { ThreadStartCarry } from "@/lib/thread-start-carry"
import { FaceBar, StartBack, ThreadBar } from "@/components/thread-bar"
import { Mark, Redirect } from "@/components/mark"
import { NO_LINES, type PlaceLine } from "@/components/menu-data"
import {
  ALL_THREADS,
  HUB_PLACES,
  isHubPlace,
  type HubPlaceId,
  type PlaceId,
} from "@/components/places"
import { Presence } from "@/components/presence"
import { PhoneMenuDrawer } from "@/components/phone-drawer"
import { useDevice } from "@/components/responsive"
import { PhoneTop } from "@/components/page-frame"
import { Roster, RosterHint } from "@/components/roster"
import { BotCard, SearchGhost, SidebarFoot } from "@/components/sidebar"
import type { UsageEntry } from "@/components/usage-parts"
import { SidebarThreads } from "@/components/sidebar-threads"
import { isClosed, todayCounts, type Thread } from "@/components/threads-data"
import { ResolvedCard } from "@/components/threads-screen"
import type { Mention } from "@/lib/mention-marker"
import type { SessionMode } from "@/lib/session-work"
import { quoteText } from "@/lib/words"
import { isFailing, isPaused, routinesOf } from "@/lib/routine-plan"
import { useBubbleMirror, useBubbleTakeaways } from "@/lib/bubble"
import { useUpdatesMirror } from "@/lib/use-updates-mirror"
import { useBotsActivity } from "@/lib/bot-activity"
import type { ModelChoice, Profile } from "@/lib/db"
import type { Thinking } from "@/lib/thinking-level"
import { openingBot, useHubBots, useRecentBots, visitBot } from "@/lib/hub-bots"
import { morphBox, morphCoin, morphFace, changePage, swapBot, swapTabs, type PagePattern } from "@/lib/motion"
import { leaveOverlays } from "@/lib/overlay-back"
import { openSearch } from "@/lib/search-open"
import { PROFILE_TAB_ORDER } from "@/lib/profile-tabs"
import { tell } from "@/lib/tell"
import { LiveActivityPill, PillAway } from "@/components/activity-rail"
import { isSettingsSection, type SettingsSectionId } from "@/lib/settings-sections"
import { markRead, reopenThread } from "@/lib/thread-marks"
import { askAgain } from "@/lib/ask-again"
import { useSideInbox } from "@/lib/use-side-inbox"
import { useChatPlace } from "./chat-place"
import { NewBotSheet } from "./new-bot-sheet"
import { useProfilePlace } from "./profile-place"
import { useProjectsPlace } from "./projects-place"
import { useCodePlace } from "./code-place"
import { useWorkflowsShown } from "@/lib/use-developer-settings"
import { useRoutinesPlace } from "./routines-place"
import { useMeetingsPlace } from "./meetings-place"
import { standsAlone } from "@/lib/canvas-shortcut"
import { useCanvasPlace } from "./canvas-place"
import { useResearchPlace } from "./research-place"
import { useRoomsPlace } from "./rooms-place"
import { useShelfPlace } from "./shelf-place"
import { useCodeSession } from "./code-session"
import { marketAddedPath, marketAt, marketTabPath } from "@/lib/market-features"
import { browserTabAt, subpageAt, subpageSegment, subpageTitle } from "@/lib/profile-subpages"
import { SettingsPage } from "./settings-place"
import { UsagePlace } from "./usage-place"
import { useThreadsPlace } from "./threads-place"
import { LINEUP_ID, lineupPath, useLineup } from "@/lib/layout-choice"
import { lineupLines } from "@/lib/lineup-lines"
import { useLineupWork } from "@/lib/use-lineup-work"
import { usePlaceOrder, useWidePlacesMore } from "@/lib/use-place-order"
import {
  canvasOfPlace,
  canvasPlaceId,
  isCanvasPlace,
  MAX_PLACE_CANVASES,
  withCanvasPlace,
} from "@/lib/place-order"
import { canvasLines, shownPlaces, usePlaceCanvases } from "@/lib/place-canvases"
import { rosterOrder } from "@/components/roster-groups"
import { UnbuiltPage } from "./unbuilt-page"

/** Its listings, marks and pages are read only when it is opened. */
const AutomationPlace = lazy(() =>
  import("./automations-place").then((m) => ({ default: m.AutomationPlace })),
)
const MarketPlace = lazy(() => import("./market-place").then((m) => ({ default: m.MarketPlace })))

/**
 * Every page of a bot's hub: places, Settings and the bot's profile.
 */
type Page = HubPlaceId | "settings" | "profile" | "usage"
const PAGES: Page[] = [
  ...HUB_PLACES.map((p) => p.id),
  "settings",
  "profile",
  "usage",
]
/** The profile's tabs past its first, each at an address of its own (`profile/upcoming`). */
const PROFILE_TABS: ProfileTab[] = ["upcoming", "devices"]
const isProfileTab = (sub: string | undefined): sub is ProfileTab =>
  PROFILE_TABS.some((t) => t === sub)

/** The places drawn by `Place` from their first visit, rather than by the hub on every draw. */
const HOSTED = ["profile", "projects", "code", "meetings", "research", "canvas", "shelf"] as const
/** Places whose main screen's box opens a start page at `<place>/new`, as Threads and Code do. */
const START_PLACES: ReadonlySet<Page> = new Set(["research", "meetings", "shelf", "canvas", "routines"])
const isHosted = (page: Page): page is (typeof HOSTED)[number] =>
  (HOSTED as readonly Page[]).includes(page)

const botPath = (id: string, page: Page = "chat") => `/bot/${encodeURIComponent(id)}/${page}`
const threadPath = (id: string, thread: string) =>
  `${botPath(id, "threads")}/${encodeURIComponent(thread)}`

/** What a new thread opens with, carried in the address's state: a quote, or a message to send. */
interface NewThread {
  compactCarry?: boolean
  quote?: string
  send?: string
  /** The project a coding session started from Code works in. */
  projectId?: string
  /** The project folder paths the coding session starts in; every repository where absent. */
  startRepos?: string[]
  /** The coding session's mode picked in the + menu. */
  mode?: SessionMode
  /** The project's name for the new thread's header. */
  projectName?: string
  /** The model the new thread runs on, picked in its start box. */
  modelChoice?: ModelChoice
  /** The thinking level the started chat runs its turns at, picked in its start box. */
  thinking?: Thinking
  /** Files the first message carries, staged from the Threads box. */
  files?: File[]
  /** The threads and bots its words name with @. */
  mentions?: Mention[]
  /** The Threads box's mic: the new thread opens with the mic on. */
  /** The Threads row's mic or + was pressed: the new thread's box talks, or opens its + menu. */
  with?: "talk" | "plus"
  /** Guide explicitly opted into a new unsent Host STT practice thread. */
  practice?: "host-stt"
}

/** `/`, and any address that isn't a bot's: the bot this device was in last. */
export function OpenLastBot() {
  const { bots, loaded } = useHubBots()
  const recent = useRecentBots()
  const lineup = useLineup(bots.length)
  if (loaded && lineup) return <Redirect to={lineupPath()} replace />
  const bot = loaded ? openingBot(bots, recent) : undefined
  return bot ? <Redirect to={botPath(bot.id)} replace /> : <Mark />
}

export function BotHubScreen() {
  return (
    <HubScreen>
      <BotHub />
    </HubScreen>
  )
}

function BotHub() {
  const { botId, "*": rest } = useParams()
  const { search } = useLocation()
  const { bots, loaded, profiles } = useHubBots()
  const recent = useRecentBots()
  const bot = bots.find((b) => b.id === botId)
  const found = Boolean(bot)
  const lineup = useLineup(bots.length)
  const workflows = useWorkflowsShown()

  // The header's face already shows a switch, so a switch says nothing. Only a move nobody asked
  // for, off a bot removed on another device, gets a note.
  const shownId = useRef<string>(undefined)
  const onShown = useEffectEvent((id: string) => {
    const was = shownId.current
    const name = bots.find((b) => b.id === id)?.name
    if (was && was !== id && name && !bots.some((b) => b.id === was)) {
      tell(`That bot was removed. You're with ${name}.`)
    }
    shownId.current = id
    visitBot(id)
  })
  // Ids, not the live-query bot: a host's answer rebuilds the object without changing the bot.
  useEffect(() => {
    if (botId && found) onShown(botId)
  }, [botId, found])

  if (!loaded) return <Mark />
  if (!bot) {
    // A bot that's gone, or an old link: the one opened before it.
    const next = openingBot(
      bots,
      recent.filter((id) => id !== botId),
    )
    return next ? <Redirect to={botPath(next.id)} replace /> : <Mark />
  }
  const route = rest ?? ""
  const [head, sub, more, extra, last, beyond] = route.split("/")
  const page = PAGES.find((p) => p === head)
  const runId = page === "routines" && sub === "run" && more && !extra ? more : undefined
  // `routines/automation/<id>`, and one of its runs under `/run/<run>`.
  const automation =
    page === "routines" &&
    sub === "automation" &&
    more &&
    !beyond &&
    (extra === undefined || (extra === "run" && last))
      ? { id: more, runId: last }
      : undefined
  // Workflows is a Labs feature flag: with it off the builder has no page, even from an old link.
  if (automation && workflows === false) return <Redirect to={botPath(bot.id, "routines")} replace />
  // The router hands this splat back already decoded, so a host's own URL arrives with its slashes
  // restored: everything past `settings/hosts/` is the key, not a segment to split on.
  const hostKey =
    page === "settings" && sub === "hosts" && more
      ? route.slice("settings/hosts/".length)
      : undefined
  // An address with no page, or one this build doesn't have: the bot's chat. Only Threads opens a
  // thread under it (`threads/<chat>`, or `threads/new` for one not started), Projects a project's
  // board (`projects/<id>`), Routines a routine's page (`routines/<id>`) or a run's screen
  // (`routines/run/<run>`) or an automation (`routines/automation/<id>`, `…/run/<run>`), Meetings a meeting's page (`meetings/<id>`), Research a mission's (`research/<id>`), Canvas a canvas's (`canvas/<id>`), Shelf an item's (`shelf/<id>`), the Marketplace a listing's, a shelf's or what's added (`market/item?id=<id>`), Settings a page of its own (`settings/notifications`, `settings/hosts/<host>`) and the profile
  // one of its tabs (`profile/upcoming`). Code also has the blank start at `code/new`.
  const under =
    sub === undefined ||
    (page === "threads" ||
    (page === "code" && sub === "new") ||
    ((page === "projects" ||
      page === "routines" ||
      page === "meetings" ||
      page === "research" ||
      page === "rooms" ||
      page === "canvas" ||
      page === "shelf" ||
      (page === "market" && marketAt(sub, search) !== undefined)) &&
      Boolean(sub))
      ? true
      : (page === "settings" && isSettingsSection(sub)) ||
        (page === "profile" && (isProfileTab(sub) || subpageAt(sub) !== undefined)))
  // The profile's Skills and Tools pages now live in Marketplace Installed.
  if (
    page === "profile" &&
    (sub === "skills" || sub === "tools") &&
    more === undefined &&
    extra === undefined
  ) {
    const to = marketAddedPath(sub === "skills" ? "skills" : "mcp", lineup ? bot.id : undefined)
    return (
      <Redirect
        to={lineup ? lineupPath(to) : `/bot/${encodeURIComponent(bot.id)}/${to}`}
        replace
      />
    )
  }
  // The profile's Devices tab replaces the old Browser tab at `profile/browser`.
  if (page === "profile" && sub === "browser" && more === undefined && extra === undefined)
    return <Redirect to={`${botPath(bot.id, "profile")}/devices`} replace />
  if (
    !page ||
    (!runId && !automation && !hostKey && more !== undefined) ||
    (extra !== undefined && !automation && !hostKey) ||
    !under
  )
    return <Redirect to={botPath(bot.id)} replace />
  // In Lineup a place's list holds every bot's work, so a bot has only what is opened from one.
  if (lineup && page !== "chat" && page !== "profile" && (!sub || page === "settings" || page === "market"))
    return (
      <Redirect
        to={`${lineupPath(route.split("/").map(encodeURIComponent).join("/"))}${page === "market" ? search : ""}`}
        replace
      />
    )
  return (
    <BotHubFor
      lineup={lineup}
      bot={bot}
      bots={bots}
      profiles={profiles}
      recent={recent}
      page={page}
      thread={runId ? undefined : sub || undefined}
      runId={runId}
      automation={automation}
      hostKey={hostKey}
    />
  )
}

function BotHubFor({
  lineup,
  bot: shown,
  bots: listedBots,
  profiles,
  recent,
  page,
  thread,
  runId,
  automation,
  hostKey,
}: {
  /** Every bot's work is one list: no bot to switch, and the places are Lineup's. */
  lineup: boolean
  bot: Bot
  bots: Bot[]
  profiles: Profile[]
  recent: string[]
  page: Page
  /** The thread open on Threads: a chat's id, or `new`; on Projects, the project open. */
  thread?: string
  /** The run open on Routines: its run id, from `/bot/:bot/routines/run/:run`. */
  runId?: string
  /** The automation open on Routines, and its run, from `/bot/:bot/routines/automation/…`. */
  automation?: { id: string; runId?: string }
  /** The host open on Settings › Hosts, from `/bot/:bot/settings/hosts/:host`. */
  hostKey?: string
}) {
  const location = useLocation()
  const bots = useBotsActivity(listedBots, profiles)
  const bot = bots.find((b) => b.id === shown.id) ?? shown
  const ownProfiles = useMemo(
    () => profiles.filter((one) => one.id === bot.id),
    [profiles, bot.id],
  )
  const subpage = page === "profile" ? subpageAt(thread) : undefined
  const pageLabel = page === "chat" ? "Main chat" : subpage ? subpageTitle(subpage)
    : page === "threads" ? (thread ? (thread === "new" ? "New thread" : "Thread") : "Threads")
    : page === "profile" ? "Profile"
    : page === "usage" ? "Usage"
    : HUB_PLACES.find((p) => p.id === page)?.name
      ?? (page === "settings" ? "Settings" : "Search")
  const replaceReplayIntent = useNavigate()
  const { visit: navigate, back, fromRoot, passing, backTo } = useHubNavigation(
    lineup ? lineupPath() : botPath(bot.id),
    lineup && page === "chat" ? bot.name : pageLabel,
  )
  // The Bubble's bot stays mirrored to the phone wherever the hub goes, and kept takes drain home.
  useBubbleMirror()
  useBubbleTakeaways()
  useUpdatesMirror()
  const device = useDevice()
  const [savedOrder, saveOrder, pinCount] = usePlaceOrder(lineup ? LINEUP_ID : bot.id)
  const placeCanvases = usePlaceCanvases()
  /** The canvases added to Places, less any this device knows are gone. */
  const order = shownPlaces(savedOrder, placeCanvases, lineup ? bots.map((b) => b.id) : [bot.id])
  /** Adds the canvas to the Places this hub draws, or takes it out. */
  const placeIt = (id: string, on: boolean) => {
    const next = withCanvasPlace(order, pinCount, canvasPlaceId(bot.id, id), on)
    if (next.full)
      return tell.error(`The sidebar holds ${MAX_PLACE_CANVASES} canvases at most.`, "warning")
    saveOrder(next.order, next.pinCount)
  }
  const [wideMoreOpen, saveWideMoreOpen] = useWidePlacesMore()
  const [rosterOpen, setRosterOpen] = useState(false)
  /** Bumped to unmount Roster without its exit motion when a switch takes over from it. */
  const [rosterEpoch, setRosterEpoch] = useState(0)
  /** Where Roster opens: under the face that opened it, or beside the sidebar that did. */
  const [rosterAnchor, setRosterAnchor] = useState<"face" | "side">("face")
  const [query, setQuery] = useState("")
  const [held, setHeld] = useState(false)
  const [sliding, setSliding] = useState<string>()
  const slidBot = sliding ? bots.find((b) => b.id === sliding) : undefined
  const [drawer, setDrawer] = useState(false)
  /**
   * Runs a page change with its move unless the phone's menu covers it. A transitioning page is
   * drawn over everything while it moves, so a menu sliding in or out at the same time showed the
   * page through it: with the menu over it, the page just changes underneath.
   */
  const moved = (
    move: (change: () => void | Promise<void>) => void,
    change: () => void | Promise<void>,
    still = drawer,
  ) => {
    const go = () => (still ? change() : move(change))
    const leaving = leaveOverlays()
    if (leaving) void leaving.then(go)
    else go()
  }
  /** Changes the page with its M3 pattern. */
  const turnPage = (
    change: () => void | Promise<void>,
    pattern: PagePattern,
    dir: 1 | -1 = 1,
    still = drawer,
  ) => moved((c) => changePage(c, pattern, dir), change, still)
  /** Opens or leaves the profile with the bot face's container transform. */
  const morphPage = (change: () => void | Promise<void>, dir: "forward" | "back", still = drawer) =>
    moved((c) => morphFace(c, dir), change, still)
  /** Opens a place's start from its list's box, the box gliding down into it. */
  const boxPage = (change: () => void | Promise<void>) => moved(morphBox, change)
  /** New bot's sheet, with the name a search that found nothing offered. */
  const [newBot, setNewBot] = useState<{ name?: string }>()
  const pointerDown = useRef(false)
  const backPage = (pattern: PagePattern = "back") => changePage(back, pattern, -1)
  const newCode = page === "code" && thread === "new"
  /** A place's blank start page: Back over the coin and greeting, its full box at the foot. */
  const placeNew = START_PLACES.has(page) && thread === "new"
  /** The item open on a place's page, never its start page's `new`. */
  const placeOpen = placeNew ? undefined : thread
  const opens = page === "threads" && thread ? (thread === "new" ? null : thread) : undefined
  const pagePlace: HubPlaceId | null = isHubPlace(page) ? page : null
  const pageHome = pagePlace !== null
  const threadsHome = page === ALL_THREADS && opens === undefined && pageHome
  const projectsHome = page === "projects" && pageHome && !thread
  const codeHome = page === "code" && pageHome && !newCode && !thread
  const routinesHome = page === "routines" && pageHome && !thread && !runId

  /** Shelf's "Research more": the question, put in Research's box for you to start. */
  const [researchFill, setResearchFill] = useState<{ words: string; at: number }>()

  const starting = (opens === null ? location.state : undefined) as NewThread | undefined
  /** A coding session draws a sub-agent in its work panel instead of the chat's sheet. */
  const openAgentRef = useRef<(session: string) => boolean>(() => false)
  /**
   * The places drawn so far. A place's hook runs from its first visit, not before: the hub runs every
   * other place's hook on each draw, so opening one chat (from Lineup, a fresh hub each time) ran all
   * eleven. Once drawn, a place stays, so it keeps what it holds when you come back.
   */
  const [visited, setVisited] = useState<{ bot: string; pages: ReadonlySet<Page> }>(() => ({
    bot: bot.id,
    pages: new Set([page]),
  }))
  // Another bot starts from its own first visits, not from the last bot's.
  if (visited.bot !== bot.id) setVisited({ bot: bot.id, pages: new Set([page]) })
  else if (!visited.pages.has(page)) setVisited({ bot: bot.id, pages: new Set([...visited.pages, page]) })
  /** Whether the hosted place on screen has a box: one without (Profile, a detail) draws no foot. */
  const [hostedDock, setHostedDock] = useState(false)
  const [dockSlot, setDockSlot] = useState<HTMLElement | null>(null)
  const [overSlot, setOverSlot] = useState<HTMLElement | null>(null)
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null)
  const slots = { dock: dockSlot, over: overSlot }
  /** What a hosted place tells the hub: Canvas's width, Shelf's unread count, Profile's tab body. */
  const [canvasWide, setCanvasWide] = useState<"fill" | "scroll">("scroll")
  const [shelfUnread, setShelfUnread] = useState(0)
  const profileTabBody = useRef<RefObject<HTMLDivElement | null>>(undefined)
  const threadCarry = useRef<ThreadStartCarry>(undefined)
  const fromLauncher = starting?.compactCarry === true && opens === null
  const chat = useChatPlace(bot, {
    opens,
    threadCarry: fromLauncher ? threadCarry : undefined,
    onScreen: !passing && (page === "chat" || (page === "threads" && Boolean(thread))),
    onAgent: (agent) => openAgentRef.current(agent.session),
    start: starting?.quote,
    startFiles: starting?.files,
    find: (location.state as { find?: string } | null)?.find,
    sendNow: starting?.send,
    sendMentions: starting?.mentions,
    sessionName: starting?.projectName,
    opensWith: starting?.with,
    hostSttPractice: starting?.practice === "host-stt",
    onOpenedWith: () => {
      if (starting?.with !== "plus") return
      navigate(location.pathname + location.search + location.hash, {
        replace: true,
        state: { ...starting, with: undefined },
      })
    },
    onExitHostSttPractice: () => {
      if (starting?.practice !== "host-stt") return
      navigate(location.pathname + location.search + location.hash, {
        replace: true,
        state: { ...starting, practice: undefined },
      })
    },
    starts:
      starting &&
      (starting.projectId ||
        starting.modelChoice !== undefined ||
        starting.thinking !== undefined)
        ? {
            ...(starting.projectId
              ? {
                  projectId: starting.projectId,
                  ...(starting.mode ? { mode: starting.mode } : {}),
                  ...(starting.startRepos ? { startRepos: starting.startRepos } : {}),
                }
              : {}),
            ...(starting.modelChoice !== undefined
              ? { modelChoice: starting.modelChoice }
              : {}),
            ...(starting.thinking !== undefined ? { thinking: starting.thinking } : {}),
          }
        : undefined,
    onThread: (quote) => openThread("new", { quote: quoteText(quote) }),
    // A side thread Main started: a page over it, whose Back returns to Main rather than the list.
    onOpenThread: (id) => openSideThread(id),
    onRoutine: ({ runId, jobId }) => {
      const segment = runId ? `run/${encodeURIComponent(runId)}` : jobId ? encodeURIComponent(jobId) : undefined
      if (segment) turnPage(() => navigate(`${botPath(bot.id, "routines")}/${segment}`), "forward")
    },
    onBrowserTab: (tab) => openBrowserTab(tab),
    onLeaderboard: () =>
      turnPage(() => navigate(`${botPath(bot.id, "settings")}/community`), "settings"),
    onPhone: () =>
      turnPage(
        () => navigate(`${botPath(bot.id, "profile")}/${subpageSegment("phone")}`),
        "forward",
      ),
    // The new thread has its chat now: the address names it, so back and a reload find it.
    onStarted: (id) => void navigate(threadPath(bot.id, id), { replace: true }),
  })
  /** One tab of your Chrome, over the chat or the profile that named it. */
  const openBrowserTab = (tab: number) =>
    turnPage(
      () => navigate(`${botPath(bot.id, "profile")}/${subpageSegment("browserTab")}?tab=${tab}`),
      "forward",
    )
  /** `replace` hands the current screen's place to the thread, as the blank New code session's first send does. */
  const openThread = (
    id: string,
    state?: NewThread,
    replace = false,
    how: "forward" | "coin" | "box" = "forward",
  ) => {
    setDrawer(false)
    if (id !== "new") void markRead(id)
    const to = threadPath(bot.id, id)
    if (how === "box") {
      boxPage(() => navigate(to, replace ? { state, replace: true } : { state }))
      return
    }
    if (how === "coin") {
      // The first send of a new code session: the start's coin flies into the header it creates.
      const run = () =>
        morphCoin(() => navigate(to, replace ? { state, replace: true } : { state }))
      const leaving = leaveOverlays()
      if (leaving) void leaving.then(run)
      else run()
      return
    }
    turnPage(() => navigate(to, replace ? { state, replace: true } : { state }), "forward", 1)
  }
  // A room opens in Rooms; anything else in place. Every list of threads opens a row this way.
  const roomsPath = botPath(bot.id, "rooms")
  const openRoom = (id: string, replace = false) => {
    setDrawer(false)
    turnPage(
      () =>
        navigate(`${roomsPath}/${encodeURIComponent(id)}`, replace ? { replace: true } : undefined),
      "forward",
    )
  }
  const openRow = (t: Thread) => (t.kind === "room" ? openRoom(t.id) : openThread(t.id))
  /** A side thread's card in Main: pushed over it, and its Back comes back here. */
  const openSideThread = (id: string) => {
    setDrawer(false)
    void markRead(id)
    turnPage(() => navigate(threadPath(bot.id, id)), "forward", 1)
  }
  const work = useLineupWork(bots, profiles, {
    on: lineup,
    onScreen: lineup && (device !== "phone" || drawer),
  })
  const threads = useThreadsPlace(bot, bots, {
    carry: threadCarry,
    // Places can surface unread and failing activity from any of its destination homes.
    onScreen: pageHome || page === "profile" || device !== "phone" || drawer,
    homeRow: threadsHome,
    onBack: () => backPage("top"),
    onSearch: openSearch,
    backTo,
    onOpen: openRow,
    onNew: (text, extra) =>
      openThread("new", {
        send: text,
        files: extra?.files,
        mentions: extra?.mentions,
        ...(extra?.modelChoice !== undefined ? { modelChoice: extra.modelChoice } : {}),
        ...(extra?.thinking !== undefined ? { thinking: extra.thinking } : {}),
      }),
    onStartWith: (how, text, extra) => openThread("new", {
      with: how,
      quote: text || undefined,
      ...(extra?.compactCarry ? { compactCarry: true } : {}),
      ...(extra?.modelChoice !== undefined ? {modelChoice: extra.modelChoice} : {}),
      ...(extra?.thinking !== undefined ? { thinking: extra.thinking } : {}),
    }, false, extra?.compactCarry ? "box" : undefined),
    onNewScreen:
      page === ALL_THREADS && opens === undefined
        ? (extra) =>
            openThread(
              "new",
              extra && (extra.compactCarry || extra.files?.length || extra.modelChoice !== undefined || extra.thinking !== undefined || extra.draft || extra.mentions?.length || extra.withPlus)
                ? {
                    ...(extra.compactCarry ? { compactCarry: true } : {}),
                    ...(extra.withPlus ? { with: "plus" as const } : {}),
                    ...(extra.files?.length ? { files: extra.files } : {}),
                    ...(extra.draft ? {quote:extra.draft}:{}),
                    ...(extra.mentions?.length ? {mentions:extra.mentions}:{}),
                    ...(extra.modelChoice !== undefined
                      ? { modelChoice: extra.modelChoice }
                      : {}),
                    ...(extra.thinking !== undefined ? { thinking: extra.thinking } : {}),
                  }
                : undefined,
              false,
              "box",
            )
        : undefined,
    // A thread deleted from its own menu leaves its screen for the list.
    onRemoved: (ids) => {
      if (opens && ids.includes(opens)) leaveThread()
    },
  })
  const openChat = opens ? threadsRow(threads.rows, opens) : undefined
  const leaveThread = () => backPage()
  const leaveRoom = () => backPage()
  const codeSession = useCodeSession(bot, chat, {
    chatId: opens ?? undefined,
    onScreen: opens !== undefined,
    onBack: leaveThread,
  })
  useEffect(() => {
    openAgentRef.current = (session) => codeSession.openAgent?.(session) ?? false
  })
  // A coding session opens at threads/<id>; its place is Code, not Threads. A canvas added to Places
  // is its own place while it is open.
  const openCanvasPlace =
    page === "canvas" && thread ? canvasPlaceId(bot.id, thread) : undefined
  const place: PlaceId | null =
    pagePlace === "threads" && codeSession.on
      ? "code"
      : openCanvasPlace && order.includes(openCanvasPlace)
        ? openCanvasPlace
        : pagePlace
  /** What a place's start page is handed: the box glides in from the list, and what the start
   * makes opens in the start page's place with the coin flying into its header. */
  const startOptions = (here: Page, path: string) => ({
    starting: page === here && placeNew,
    onStartPage: () => boxPage(() => navigate(`${path}/new`)),
    onMade: (id: string) => madeAt(`${path}/${encodeURIComponent(id)}`),
    onStarted: () => void back(),
  })
  const madeAt = (to: string) =>
    moved(morphCoin, () => navigate(to, { replace: true }))
  const boardOpener = (path: string) => (id?: string) => {
    if (id) turnPage(() => navigate(`${path}/${encodeURIComponent(id)}`), "forward", 1)
    else backPage()
  }
  const projectsPath = botPath(bot.id, "projects")
  const useProjectsRun = () => useProjectsPlace(bot, bots, {
    onScreen: !passing && page === "projects",
    homeRow: projectsHome,
    open: page === "projects" ? thread : undefined,
    onOpen: boardOpener(projectsPath),
    backTo,
    onThread: (id, other) => {
      if (other && other !== bot.id) void navigate(threadPath(other, id))
      else openThread(id)
    },
    onBack: () => backPage("top"),
    onSearch: openSearch,
  })
  const useCodeRun = () => useCodePlace(bot, {
    onScreen: !passing && page === "code",
    homeRow: codeHome,
    newSession: newCode,
    onThread: (id) => {
      openThread(id)
    },
    onStart: (projectId, words, extra) => {
      const state: NewThread = {
        ...extra,
        send: extra?.with ? undefined : words,
        quote: extra?.with ? words : undefined,
        projectId,
      }
      // The blank New code session page is the new session's composer, not a screen to return to.
      openThread("new", state, newCode, newCode ? "coin" : "forward")
    },
    onNewSession: () => boxPage(() => navigate(`${botPath(bot.id, "code")}/new`)),
    onProjects: () => go("projects"),
    onBack: () => backPage("top"),
    backTo,
    onSearch: openSearch,
  })
  const routinesPath = botPath(bot.id, "routines")
  const automationPath = (id: string, run?: string) =>
    `${routinesPath}/automation/${encodeURIComponent(id)}${run ? `/run/${encodeURIComponent(run)}` : ""}`
  const routinesPage = useRoutinesPlace(bot, {
    onScreen: !passing && page === "routines" && !automation,
    homeRow: routinesHome,
    open: page === "routines" && !automation ? placeOpen : undefined,
    onOpenAutomation: (id) => turnPage(() => navigate(automationPath(id)), "forward"),
    ...startOptions("routines", routinesPath),
    openRun: page === "routines" ? runId : undefined,
    backTo,
    onOpenRun: (id) => turnPage(() => navigate(`${routinesPath}/run/${encodeURIComponent(id)}`), "forward"),
    onOpen: boardOpener(routinesPath),
    onThread: (id, replace) => {
      openThread(id, undefined, replace)
    },
    onAsk: (words) => {
      openThread("new", { quote: words })
    },
    onBack: () => backPage("top"),
    onSearch: openSearch,
    onProfile: () => go("profile"),
  })
  const meetingsPath = botPath(bot.id, "meetings")
  const useMeetingsRun = () => useMeetingsPlace(bot, {
    onScreen: !passing && page === "meetings",
    homeRow: pageHome && !placeNew,
    open: page === "meetings" ? placeOpen : undefined,
    ...startOptions("meetings", meetingsPath),
    onOpen: boardOpener(meetingsPath),
    backTo,
    onBack: () => backPage("top"),
    onSearch: openSearch,
    onProfile: () => go("profile"),
    onStart: (projectId, words) => {
      openThread("new", { quote: words, projectId })
    },
  })
  const researchPath = botPath(bot.id, "research")
  const useResearchRun = () => useResearchPlace(bot, {
    onScreen: !passing && page === "research",
    homeRow: pageHome && !placeNew,
    open: page === "research" ? placeOpen : undefined,
    ...startOptions("research", researchPath),
    onOpen: boardOpener(researchPath),
    backTo,
    onBack: () => backPage("top"),
    onSearch: openSearch,
    onProfile: () => go("profile"),
    fill: researchFill,
  })
  const canvasPath = botPath(bot.id, "canvas")
  const canvasStandalone =
    page === "canvas" && Boolean(thread) && standsAlone(new URLSearchParams(location.search))
  const useCanvasRun = () => useCanvasPlace(bot, {
    onScreen: !passing && page === "canvas",
    homeRow: pageHome && !placeNew,
    open: page === "canvas" ? placeOpen : undefined,
    ...startOptions("canvas", canvasPath),
    standalone: canvasStandalone,
    onOpen: boardOpener(canvasPath),
    backTo,
    onBack: () => backPage("top"),
    onSearch: openSearch,
    onProfile: () => go("profile"),
    inPlaces: (id) => order.includes(canvasPlaceId(bot.id, id)),
    onPlaces: placeIt,
  })
  const shelfPath = botPath(bot.id, "shelf")
  const useShelfRun = () => useShelfPlace(bot, {
    onScreen: !passing && page === "shelf",
    homeRow: pageHome && !placeNew,
    open: page === "shelf" ? placeOpen : undefined,
    ...startOptions("shelf", shelfPath),
    onAnswerMade: (id) => madeAt(`${shelfPath}?ask=${encodeURIComponent(id)}`),
    backTo,
    onBack: () => backPage("top"),
    onSearch: openSearch,
    answerId: page === "shelf" ? new URLSearchParams(location.search).get("ask") ?? undefined : undefined,
    onProfile: () => go("profile"),
    onAnswer: (id) => turnPage(() => navigate(`${shelfPath}?ask=${encodeURIComponent(id)}`), "forward"),
    onOpen: boardOpener(shelfPath),
    onChat: (words) => {
      openThread("new", { quote: words })
    },
    onThread: (id, other) => {
      if (other) void navigate(threadPath(other, id))
      else openThread(id)
    },
    onResearch: (words) => {
      setResearchFill({ words, at: Date.now() })
      go("research")
    },
  })
  const market = page === "market" ? marketAt(thread, location.search) : undefined
  const marketPath = botPath(bot.id, "market")
  const roomsPage = useRoomsPlace(bot, bots, profiles, {
    onScreen: !passing && page === "rooms",
    open: page === "rooms" ? thread : undefined,
    homeRow: pageHome && page === "rooms" && !thread,
    backTo,
    onBack: () => backPage("top"),
    onSearch: openSearch,
    onOpen: (id, replace) => {
      // On a desktop the list stays beside the room, so a room picked from it takes the room's place.
      if (thread && thread !== "new" && device === "desktop")
        turnPage(
          () => navigate(`${roomsPath}/${encodeURIComponent(id)}`, { replace: true }),
          "fade",
        )
      else openRoom(id, replace)
    },
    onNew: () => openRoom("new"),
    onLeave: leaveRoom,
  })
  const profileTab: ProfileTab = page === "profile" && isProfileTab(thread) ? thread : "profile"
  const useProfileRun = () => useProfilePlace(bot, bots, {
    onScreen: !passing && page === "profile",
    tab: profileTab,
    replayHostStt: !thread && location.state?.replayGuide === "host-stt",
    onReplayHandled: () => navigate(location.pathname, {
      replace: true,
      state: { ...location.state, replayGuide: undefined },
    }),
    counts: todayCounts(threads.rows, threads.later),
    jobs: threads.jobs,
    // A tab is a place on the same page, so the address follows it without a step back to undo.
    onTab: (next) =>
      void navigate(
        next === "profile" ? botPath(bot.id, "profile") : `${botPath(bot.id, "profile")}/${next}`,
        { replace: true },
      ),
    settings: page === "profile" ? subpageAt(thread) : undefined,
    browserTab: browserTabAt(location.search),
    onBrowserTab: openBrowserTab,
    backTo,
    onSettings: (next) => {
      if (next) {
        changePage(
          () => navigate(`${botPath(bot.id, "profile")}/${subpageSegment(next)}`),
          "forward",
          1,
        )
        return
      }
      backPage()
    },
    onMarket: (tab) => {
      const to = marketAddedPath(tab, lineup ? bot.id : undefined)
      turnPage(
        () => navigate(lineup ? lineupPath(to) : `/bot/${encodeURIComponent(bot.id)}/${to}`),
        "forward",
      )
    },
    onBack: () => morphPage(back, "back"),
    onThreads: () => go("threads"),
    onNewChat: (words, practice) => openThread("new", { quote: words, practice }),
    onRoutine: (id) => {
      changePage(() => void navigate(`${routinesPath}/${encodeURIComponent(id)}`), "forward", 1)
    },
    onLeave: (next) =>
      new Promise<void>((resolve) => {
        open(next)
        // The next bot's page is drawn before this one goes, so the hub never shows a bot that's gone.
        setTimeout(resolve, 400)
      }),
  })

  const closeRoster = () => {
    setRosterOpen(false)
    setQuery("")
  }

  const open = useCallback(
    (next: Bot) => {
      const run = () => {
        setRosterOpen(false)
        setQuery("")
        setDrawer(false)
        if (next.id === bot.id) return
        setRosterEpoch((n) => n + 1)
        // Lineup has no bot to be with: a bot that goes leaves you with the list of the others.
        if (lineup) return void fromRoot(lineupPath())
        const to = botPath(next.id)
        swapBot(() => fromRoot(to, undefined, to))
      }
      const leaving = leaveOverlays()
      if (leaving) void leaving.then(run)
      else run()
    },
    [bot.id, fromRoot, lineup, setRosterOpen, setQuery, setDrawer],
  )

  /** Goes to a top-level page, fading it through unless the phone's menu covers the move. */
  const go = (next: Page, tab?: ProfileTab, still = drawer) => {
    setDrawer(false)
    closeRoster()
    if (rosterOpen) setRosterEpoch((n) => n + 1)
    const to = tab && tab !== "profile" ? `${botPath(bot.id, next)}/${tab}` : botPath(bot.id, next)
    if (next === page) {
      // Another tab of the page on screen is a place on the same page, as its own tabs are.
      if (tab && tab !== thread && next === "profile") {
        const dir = PROFILE_TAB_ORDER.indexOf(tab) > PROFILE_TAB_ORDER.indexOf(profileTab) ? 1 : -1
        swapTabs(() => void navigate(to, { replace: true }), dir, profileTabBody.current?.current ?? null)
      }
      // Threads again from an open thread: back to the list. A thread pushed over Chat gives its
      // place to the list, which then sits over Chat as any page does, so Chat is still a step back.
      if (next === "threads" && thread)
        turnPage(() => navigate(botPath(bot.id, next), { replace: true }), "back", -1, still)
      // Code again from the blank New code session: back to the Code board.
      if (next === "code" && thread === "new")
        turnPage(() => navigate(botPath(bot.id, next), { replace: true }), "back", -1, still)
      return
    }
    const change = () => navigate(to)
    // The bot's face grows into its profile and back: Material's container transform.
    if (next === "profile") morphPage(change, "forward", still)
    else if (page === "profile" && next === "chat") morphPage(change, "back", still)
    else turnPage(change, "top", 1, still)
  }

  /** Lineup starts nothing on its own page: New puts the cursor in the place's box, to pick a bot there. */
  const enterBox = (place: "threads" | "code") => {
    setDrawer(false)
    turnPage(() => navigate(lineupPath(place), { state: { focus: true } }), "top")
  }
  /**
   * Sidebar actions are visits like any other: the page goes on top of the one you were on, so Back
   * returns to it. The page already on screen is not visited again.
   */
  const enter = (to: string, state?: NewThread, pattern: PagePattern = "top") => {
    setDrawer(false)
    closeRoster()
    if (to === location.pathname + location.search && !state) return
    turnPage(() => navigate(to, state ? { state } : undefined), pattern)
  }
  const goRoot = (next: Page) => enter(lineup ? lineupPath(next) : botPath(bot.id, next))
  /** A place from Places: a destination, or a canvas added to them, opened on its own bot's Canvas. */
  const goPlace = (next: PlaceId) => {
    if (!isCanvasPlace(next)) return goRoot(next)
    const of = canvasOfPlace(next)
    if (of) enter(`${botPath(of.bot, "canvas")}/${encodeURIComponent(of.id)}`)
  }
  const sidebarThread = (id: string) => {
    if (lineup && id === "new") return enterBox("threads")
    if (id !== "new") void markRead(id)
    // A chat from the sidebar's own list fades in over the page, which the header and box share.
    enter(threadPath(bot.id, id), undefined, id === "new" ? "top" : "fade")
  }
  const sidebarRow = (t: Thread) => {
    if (lineup) {
      const owner = work.ownerOf(t.id)
      if (!owner) return
      void markRead(t.id)
      const place = t.kind === "room" ? "rooms" : "threads"
      return enter(`${botPath(owner.id, place)}/${encodeURIComponent(t.id)}`, undefined, "fade")
    }
    return t.kind === "room"
      ? enter(`${roomsPath}/${encodeURIComponent(t.id)}`, undefined, "fade")
      : sidebarThread(t.id)
  }
  const inbox = useSideInbox(lineup ? profiles : ownProfiles, {
    faces: lineup ? bots : undefined,
    openRun: runId,
    // Fades in over the page like a thread from the same list.
    onOpen: (owner, run) =>
      enter(`${botPath(owner, "routines")}/run/${encodeURIComponent(run)}`, undefined, "fade"),
  })

  const openById = useEffectEvent((id: string) => {
    const next = bots.find((b) => b.id === id)
    if (next) open(next)
  })
  const openNewBot = (name?: string) => {
    closeRoster()
    setDrawer(false)
    setNewBot({ name })
  }
  const onNewFromSlide = useEffectEvent(() => openNewBot())

  // Whether a finger or button is down, so a hold can go on into a slide.
  useEffect(() => {
    const on = () => (pointerDown.current = true)
    const off = () => (pointerDown.current = false)
    window.addEventListener("pointerdown", on, true)
    window.addEventListener("pointerup", off, true)
    window.addEventListener("pointercancel", off, true)
    return () => {
      window.removeEventListener("pointerdown", on, true)
      window.removeEventListener("pointerup", off, true)
      window.removeEventListener("pointercancel", off, true)
    }
  }, [])

  // Held open: the bot under the finger lights, and letting go on it opens it. Let go elsewhere
  // and Roster stays open to look at.
  useEffect(() => {
    if (!held) return
    const under = (e: PointerEvent) => document.elementFromPoint(e.clientX, e.clientY)
    const botUnder = (e: PointerEvent) =>
      under(e)?.closest<HTMLElement>("[data-bot-id]")?.dataset.botId
    const move = (e: PointerEvent) => setSliding(botUnder(e))
    const end = () => {
      setHeld(false)
      setSliding(undefined)
    }
    const up = (e: PointerEvent) => {
      end()
      const id = botUnder(e)
      if (id) openById(id)
      else if (under(e)?.closest("[data-new-bot]")) onNewFromSlide()
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", end)
    return () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", end)
    }
  }, [held])

  // Alt+1 to Alt+9 open the bots in their order, on a screen with a keyboard to hand.
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (lineup || device === "phone" || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const n = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1]
    const next = n ? rosterOrder(bots, bot.id, recent)[Number(n) - 1] : undefined
    if (!next) return
    e.preventDefault()
    open(next)
  })
  useEffect(() => {
    const key = (e: KeyboardEvent) => onKey(e)
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [])

  const others = needYou(bots, bot.id).length
  const openId = opens ?? undefined
  const unreadRows = threads.rows.filter((r) => r.unread && !isClosed(r))
  const unreadChats = unreadRows.filter((r) => r.kind === "chat").length
  const unreadCode = unreadRows.filter((r) => r.kind === "session").length
  /** A waiting row already counts on the menu button; an unread end adds the rest. */
  const unreadShare = unreadRows.filter((r) => r.state !== "waiting").length
  /** Unread or waiting updates in this bot's other threads and sessions, for an open thread's Back. */
  const elsewhere = threads.rows.filter(
    (r) => r.id !== openId && !isClosed(r) && (r.state === "waiting" || r.unread),
  ).length
  const detailed =
    newCode ||
    (page === "routines" && Boolean(runId)) ||
    (page === "shelf" && Boolean(new URLSearchParams(location.search).get("ask"))) ||
    (Boolean(thread) &&
      (page === "meetings" ||
        page === "rooms" ||
        page === "research" ||
        page === "canvas" ||
        page === "shelf" ||
        page === "projects" ||
        page === "routines" ||
        page === "market" ||
        page === "code"))
  const placeLines: Record<HubPlaceId, PlaceLine> = {
    ...NO_LINES,
    routines: routinesLine(threads.jobs),
    // Known once Shelf has been open: it reads the host only while it shows.
    ...(shelfUnread > 0 && {
      shelf: { line: `${shelfUnread} unread`, tone: "info", dot: true },
    }),
    ...(unreadChats > 0 && { threads: { line: `${unreadChats} unread`, tone: "info", dot: true } }),
    ...(roomsPage.needing > 0 && {
      rooms: { line: `${roomsPage.needing} need you`, tone: "info", dot: true },
    }),
    ...(unreadCode > 0 && { code: { line: `${unreadCode} unread`, tone: "info", dot: true } }),
  }

  const side = {
    rows: lineup ? work.rows : threads.rows,
    answers: inbox.answers,
    current: inbox.current ?? opens ?? undefined,
    onOpen: sidebarRow,
    onAnswer: inbox.onAnswer,
    onRead: inbox.onRead,
    onAskAgain: (t: Thread) => {
      const owner = lineup ? work.ownerOf(t.id) : profiles.find((p) => p.id === bot.id)
      if (owner) void askAgain(owner, t)
    },
  }
  const section = page === "settings" && isSettingsSection(thread) ? thread : undefined
  /** One of Settings' own pages, pushed over the page it was opened from. */
  const openUsage = () => goRoot("usage")
  const openProviders = () =>
    turnPage(
      () => navigate(`${botPath(bot.id, "profile")}/${subpageSegment("providers")}`),
      "forward",
      1,
    )
  const openSettings = (id: SettingsSectionId, replayGuide?: "ai-dictation") => {
    turnPage(
      () => navigate(`${botPath(bot.id, "settings")}/${id}`, { state: { replayGuide } }),
      "settings",
      1,
    )
  }
  const leaveSettings = () => backPage(section ? "settings" : "top")
  /** One linked host's page, pushed under Settings › Hosts so header Back and system back agree. */
  const openHost = (url: string) => {
    turnPage(
      () => navigate(`${botPath(bot.id, "settings")}/hosts/${encodeURIComponent(url)}`),
      "settings",
      1,
    )
  }
  /** A blank coding start, with the shared composer fixed to code and its project chip visible. */
  const startCode = () => lineup ? enterBox("code") : enter(`${botPath(bot.id, "code")}/new`)

  const faceTap = () => (rosterOpen ? closeRoster() : go("profile"))
  const openRosterAt = (anchor: "face" | "side") => {
    setRosterAnchor(anchor)
    setRosterOpen(true)
    if (pointerDown.current) setHeld(true)
  }
  const faceHold = () => openRosterAt("face")
  const cardHold = () => openRosterAt("side")
  const session = codeSession.on ? codeSession.header : null
  // An open thread's bar, a chat thread's and a coding session's alike; on a wider screen the main
  // chat floats the bot's face over its top, as a phone's header does.
  /** The compact pill tucked under the coin on both widths: what the bot is doing now, or its name
   * while it is idle. */
  const livePill = (
    <LiveActivityPill
      line={chat.workingLine ?? chat.bot.name}
      busy={chat.workingLine !== undefined}
      onOpen={chat.workingLine ? chat.openActivity : undefined}
    />
  )

  /** A new thread opened with nothing said yet draws its start, and no thread header until its first send. */
  const blankNew = opens === null && starting?.send === undefined && !chat.said

  const head =
    newCode || blankNew || placeNew ? (
      // Back is a plain history step: the pop picks its move from where it lands, the box gliding
      // up only onto the list it came from (`popMotionFor`), so header and system Back agree.
      <StartBack phone={device === "phone"} backTo={backTo} onBack={() => void back()} />
    ) : opens !== undefined && !blankNew ? (
      <ThreadBar
        bot={bot}
        phone={device === "phone"}
        title={
          session?.title ??
          openChat?.title ??
          (opens === null ? (chat.session ? "New session" : "New thread") : "")
        }
        line={
          session
            ? session.line
            : [
                openChat?.project ?? chat.session?.name,
                openChat?.state === "waiting" ? openChat.reason : null,
              ]
                .filter(Boolean)
                .join(" · ")
        }
        lineTone={session ? "mono" : "info"}
        backTo={backTo}
        onBack={leaveThread}
        elsewhere={elsewhere}
        progress={codeSession.on ? codeSession.progress : null}
        onMenu={
          openChat && (openChat.kind !== "session" || session)
            ? (button) => threads.openMenu(openChat.id, session?.actions, button)
            : undefined
        }
        onProfile={() => go("profile")}
      />
    ) : market && thread && device === "phone" ? (
      <StartBack phone backTo={backTo} onBack={() => backPage()} />
    ) : automation ? (
      <div ref={setHeadSlot} />
    ) : page === "routines" ? (
      routinesPage.head
    ) : page === "rooms" && roomsPage.head ? (
      roomsPage.head
    ) : page === "chat" && lineup ? (
      // One of the Bots list's rows, opened: Back returns to the list, and the coin is its profile.
      // There is no Roster here, so the coin takes no hold and counts no other bots.
      <FaceBar phone={device === "phone"} back={{ to: backTo, go: () => backPage() }}>
        <div className="flex flex-col items-center">
          <FaceButton bot={chat.bot} others={0} onTap={() => go("profile")} />
          {livePill}
        </div>
      </FaceBar>
    ) : page === "chat" && device !== "phone" ? (
      <FaceBar>
        <div className="flex flex-col items-center">
          <FaceButton
            bot={chat.bot}
            others={others}
            open={rosterOpen}
            onTap={faceTap}
            onHold={faceHold}
          />
          <PillAway away={rosterOpen && rosterAnchor === "face"}>{livePill}</PillAway>
        </div>
      </FaceBar>
    ) : undefined

  if (canvasStandalone) {
    return (
      <div className="fixed inset-0 flex min-h-0 flex-col bg-background text-foreground">
        <Place useRun={useCanvasRun} shown inline slots={slots} />
      </div>
    )
  }

  return (
    <Hub
      bot={chat.bot}
      head={head}
      others={others}
      place={place}
      order={order}
      onOrder={saveOrder}
      pinCount={pinCount}
      wideMoreOpen={wideMoreOpen}
      onWideMoreOpen={saveWideMoreOpen}
      placesScope={device === "desktop" ? bot.id : `${bot.id}:${location.key}`}
      lines={{
        ...(lineup
          ? lineupLines(work.rows, work.mains, work.jobs, device === "desktop")
          : placeLines),
        ...canvasLines(order, placeCanvases),
      }}
      lineup={lineup}
      onGo={goPlace}
      onSearch={openSearch}
      waiting={threads.waiting}
      unread={unreadShare + inbox.unread}
      activity={livePill}
      threads={side}
      // Destination homes use the hub; nested screens keep their own Back.
      bare={
        device === "phone" &&
        (page === "settings" ||
          page === "profile" ||
          page === "usage" ||
          page === "market" ||
          opens !== undefined ||
          newCode ||
          detailed)
      }
      noRow={(lineup && page === "chat") || detailed || opens !== undefined || page === "settings" || page === "profile" || page === "usage"}
      usage={{ current: page === "usage", onOpen: openUsage }}
      wide={
        page === "projects"
          ? thread ? "fill" : "scroll"
          : page === "code"
            ? newCode ? "fill" : "scroll"
            : placeNew
              ? "fill"
            : automation
              ? "fill"
              : page === "routines"
              ? routinesPage.wide
              : page === "canvas"
                ? canvasWide
                : page === "meetings" || page === "research" || page === "shelf" || page === "market" || page === "usage"
                  ? "scroll"
                  : undefined
      }
      lane={page === "rooms" ? roomsPage.lane : undefined}
      aside={
        page === "chat"
          ? chat.aside
          : opens !== undefined
            ? (chat.aside ?? codeSession.aside)
            : page === "routines"
              ? routinesPage.aside
              : undefined
      }
      onNewThread={() => sidebarThread("new")}
      onNewCode={startCode}
      onSettings={() => goRoot("settings")}
      dock={
        page === "chat" || opens !== undefined ? (
          codeSession.on && openChat?.archived ? (
            codeSession.slot
          ) : openChat?.state === "resolved" ? (
            <ResolvedCard onReopen={() => void reopenThread(openChat.id)} />
          ) : codeSession.on ? (
            chat.dockWith({
              mode: codeSession.mode,
              slot: codeSession.slot,
              steps: device === "phone",
            })
          ) : codeSession.aside ? (
            // The thread's steps sit in the work beside it, so the box drops its to-do pill.
            chat.dockWith({ steps: false })
          ) : (
            chat.dock
          )
        ) : page === "threads" ? (
          threads.dock
        ) : page === "routines" && !automation ? (
          routinesPage.dock
        ) : page === "rooms" ? (
          roomsPage.dock
        ) : (isHosted(page) || page === "market" || automation) && hostedDock ? (
          // A hosted place puts its box here itself.
          <div ref={setDockSlot} />
        ) : undefined
      }
      rosterOpen={rosterOpen}
      rosterAnchor={rosterAnchor}
      onCard={cardHold}
      onFaceTap={faceTap}
      onFaceHold={faceHold}
      onMenu={() => setDrawer(true)}
      roster={
        <Presence key={rosterEpoch}>
          {rosterOpen && (
            <Roster
              bots={bots}
              current={bot}
              recent={recent.filter((id) => id !== bot.id)}
              query={query}
              onQueryChange={setQuery}
              onPick={open}
              onNew={openNewBot}
              onClose={closeRoster}
              noManage
              noArrow={device !== "phone" && rosterAnchor === "side"}
              sliding={sliding}
            />
          )}
        </Presence>
      }
      over={
        <>
          {rosterOpen && held && (
            <RosterHint>
              {slidBot ? `Let go to open ${slidBot.name}` : "Slide onto a bot, or let go to look"}
            </RosterHint>
          )}
          <Presence>
            {drawer && device === "phone" && (
              <Drawer
                bot={bot}
                others={others}
                usage={{ current: page === "usage", onOpen: openUsage }}
                threads={
                  <SidebarThreads {...side} />
                }
                onNewThread={() => {
                  setDrawer(false)
                  sidebarThread("new")
                }}
                onNewCode={() => {
                  setDrawer(false)
                  startCode()
                }}
                onSettings={() => goRoot("settings")}
                onSearch={() => {
                  setDrawer(false)
                  openSearch()
                }}
                onBot={() => {
                  setDrawer(false)
                  setRosterAnchor("face")
                  setRosterOpen(true)
                }}
                onClose={() => setDrawer(false)}
              />
            )}
          </Presence>
          {chat.activitySheet}
          <Presence>
            {(page === "chat" || opens !== undefined) && chat.sheetWith({ mode: codeSession.mode })}
          </Presence>
          {page === ALL_THREADS && threads.over}
          <div ref={setOverSlot} className="contents" />
          {page === "routines" && routinesPage.over}
          {page === "rooms" && roomsPage.over}
          {opens !== undefined && codeSession.over}
          <Presence>
            {newBot && (
              <NewBotSheet
                bots={bots}
                name={newBot.name}
                onClose={() => setNewBot(undefined)}
                onJoined={(joined) => {
                  setNewBot(undefined)
                  open(joined)
                }}
              />
            )}
          </Presence>
        </>
      }
    >
      <TopOnNewPage page={opens !== undefined ? `${page}:open` : location.pathname} />
      {passing ? null : page === "chat" ? (
        chat.log
      ) : opens !== undefined ? (
        chat.log
      ) : page === "threads" ? (
        threads.body
      ) : page === "settings" ? (
        <SettingsPage
          section={section}
          backTo={backTo}
          hostUrl={hostKey}
          activeBotId={bot.id}
          onHostStt={(id) => turnPage(
            () => navigate(botPath(id, "profile"), { state: { replayGuide: "host-stt" } }),
            "forward",
          )}
          replayAI={location.state?.replayGuide === "ai-dictation"}
          onReplayAIHandled={() =>
            void replaceReplayIntent(location.pathname, {
              replace: true,
              state: { ...location.state, replayGuide: undefined },
            })
          }
          onOpen={openSettings}
          onOpenHost={openHost}
          onBack={leaveSettings}
        />
      ) : page === "usage" ? (
        <UsagePlace
          bot={bot}
          bots={bots}
          profiles={ownProfiles}
          onBack={() => backPage()}
          onAddProvider={openProviders}
        />
      ) : isHosted(page) ? null : market ? (
        <Suspense fallback={null}>
          <MarketPlace
            key={bot.id}
            bots={[bot]}
            at={market}
            onVisit={(path) => turnPage(() => navigate(`${marketPath}/${path}`), "forward")}
            onTab={(tab) =>
              // Narrowing is a page to come back from; going from one kind to another isn't.
              void navigate(`/bot/${encodeURIComponent(bot.id)}/${marketTabPath(tab)}`, {
                replace: location.search !== "",
              })
            }
            onBack={() => backPage()}
            slots={slots}
            onFoot={setHostedDock}
            // A page of its own: its title stands where the bot's face would, and its search is at
            // the foot.
            top={
              device === "phone"
                ? (title, end) => (
                    <PhoneTop
                      count={threads.waiting + unreadShare}
                      onMenu={() => setDrawer(true)}
                      end={end}
                    >
                      {title}
                    </PhoneTop>
                  )
                : undefined
            }
          />
        </Suspense>
      ) : automation ? (
        <Suspense fallback={<div data-lazy-fallback />}>
          <AutomationPlace
            key={`${bot.id}:${automation.id}`}
            bot={bot}
            id={automation.id}
            runId={automation.runId}
            onScreen={!passing}
            backTo={backTo}
            slots={{ head: headSlot, ...slots }}
            onDock={setHostedDock}
            onBack={() => backPage()}
            onOpenRun={(run, replace) =>
              turnPage(() => navigate(automationPath(automation.id, run), { replace }), "forward")
            }
            onCloseRun={() => backPage()}
            onOpen={(id) => void navigate(automationPath(id), { replace: true })}
          />
        </Suspense>
      ) : page === "routines" ? (
        routinesPage.body
      ) : page === "rooms" ? (
        roomsPage.body
      ) : (
        <UnbuiltPage page={page} />
      )}
      {/* In one order, so a place that's drawn keeps its spot, and its state, as others join it. */}
      {visited.pages.has("profile") && (
        <Place
          useRun={useProfileRun}
          shown={page === "profile"}
          slots={slots}
          onDock={setHostedDock}
          onRun={(r) => {
            profileTabBody.current = r.tabBody
          }}
        />
      )}
      {visited.pages.has("projects") && (
        <Place useRun={useProjectsRun} shown={page === "projects"} slots={slots} onDock={setHostedDock} />
      )}
      {visited.pages.has("code") && <Place useRun={useCodeRun} shown={page === "code"} slots={slots} onDock={setHostedDock} />}
      {visited.pages.has("meetings") && (
        <Place useRun={useMeetingsRun} shown={page === "meetings"} slots={slots} onDock={setHostedDock} />
      )}
      {visited.pages.has("research") && (
        <Place useRun={useResearchRun} shown={page === "research"} slots={slots} onDock={setHostedDock} />
      )}
      {visited.pages.has("canvas") && (
        <Place
          useRun={useCanvasRun}
          shown={page === "canvas"}
          slots={slots}
          onDock={setHostedDock}
          onRun={(r) => setCanvasWide(r.wide)}
        />
      )}
      {visited.pages.has("shelf") && (
        <Place
          useRun={useShelfRun}
          shown={page === "shelf"}
          slots={slots}
          onDock={setHostedDock}
          onRun={(r) => setShelfUnread(r.unread)}
        />
      )}
    </Hub>
  )
}


/**
 * The phone's menu: the sidebar. The bot card with Search beside it (tap the card for Roster), then
 * this bot's threads as Pinned and Today, and the foot's New, Usage and Settings. It slides in from
 * the left over a dimmed screen, and out again.
 */
function Drawer({
  bot,
  others,
  usage,
  threads,
  onNewThread,
  onNewCode,
  onSettings,
  onSearch,
  onBot,
  onClose,
}: {
  bot: Bot
  others: number
  usage: UsageEntry
  /** Pinned and Today with this bot's threads. */
  threads: ReactNode
  onNewThread: () => void
  onNewCode: () => void
  onSettings: () => void
  onSearch: () => void
  onBot: () => void
  onClose: () => void
}) {
  return (
    <PhoneMenuDrawer onClose={onClose}>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-3 [scrollbar-gutter:stable]">
        <div className="flex items-start justify-end gap-1">
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <BotCard bot={bot} others={others} onClick={onBot} />
          </div>
          <SearchGhost onClick={onSearch} className="my-1.5" />
        </div>
        {threads}
      </div>
      <SidebarFoot
        usage={usage}
        onNewThread={onNewThread}
        onNewCode={onNewCode}
        onSettings={onSettings}
      />
    </PhoneMenuDrawer>
  )
}

function threadsRow(rows: Thread[], id: string) {
  return rows.find((row) => row.id === id)
}

/**
 * Every page shares the one scrolling middle, so a page opens at its top rather than where the last
 * one was left: Profile opened from a chat scrolled to its end opened partway down. A chat's log
 * then takes itself to its end. Moving between threads keeps the log's own place.
 */
function TopOnNewPage({ page }: { page: string }) {
  const mark = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const scroller = mark.current?.closest("main")
    if (scroller) scroller.scrollTop = 0
  }, [page])
  return <span ref={mark} hidden />
}

/** Routines in Places: how many fail, read off the jobs the Threads list already asks for. */
function routinesLine(jobs: unknown[] | undefined): PlaceLine {
  if (!jobs) return { line: "" }
  const failing = routinesOf({ jobs }).filter((r) => isFailing(r) && !isPaused(r)).length
  return failing ? { line: `${failing} failing`, tone: "danger" } : { line: "" }
}

interface PlaceRun {
  body: ReactNode
  dock?: ReactNode
  over?: ReactNode
}

/**
 * Runs one place's hook in a part of its own and draws it while it is the page: its body in the
 * column, its box and sheets in the hub's own dock and layer. `onRun` hands the hub what it shows
 * from the place, after each draw. `inline` draws the body and sheets where it stands (a canvas
 * standing alone, with no hub around it).
 */
function Place<R extends PlaceRun>({
  useRun,
  shown,
  inline,
  slots,
  onDock,
  onRun,
}: {
  useRun: () => R
  shown: boolean
  inline?: boolean
  slots: Slots
  /** Told, while the place is the page, whether it has a box for the hub's foot. */
  onDock?: (has: boolean) => void
  onRun?: (run: R) => void
}) {
  const run = useRun()
  const hasDock = run.dock !== undefined && run.dock !== null && run.dock !== false
  useLayoutEffect(() => {
    if (shown) onDock?.(hasDock)
  }, [shown, hasDock, onDock])
  useLayoutEffect(() => {
    onRun?.(run)
  })
  if (!shown) return null
  if (inline)
    return (
      <>
        {run.body}
        {run.over}
      </>
    )
  return (
    <>
      {run.body}
      <InSlot slot={slots.dock}>{run.dock}</InSlot>
      <InSlot slot={slots.over}>{run.over}</InSlot>
    </>
  )
}
