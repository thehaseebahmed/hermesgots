/**
 * Lineup, the layout that shows every bot's work in the same places (`lib/layout-choice.ts`). Its
 * pages live under `/all/<place>`: Bots is every bot's main chat, and each other place is that place
 * with every bot's work in one list. Opening something goes to its own bot's screen under
 * `/bot/<id>/…`, which wears that bot's colours, and Back returns here.
 */
import { PlusIcon } from "lucide-react"
import { lazy, Suspense, useMemo, useState, type ComponentType, type ReactNode } from "react"
import { flushSync } from "react-dom"
import { useLocation, useNavigate, useParams } from "react-router"

import type { Bot } from "@/components/bots"
import { FloatButton } from "@/components/float-button"
import { Hub, HubScreen } from "@/components/hub"
import {
  LineupPage,
  LineupSub,
  liveParts,
  useFaceChoice,
  type LineupPlaceProps,
} from "@/components/lineup-parts"
import { GotsHead, Mark, Redirect } from "@/components/mark"
import { PageTitle, PhoneTop } from "@/components/page-frame"
import { PhoneMenuDrawer } from "@/components/phone-drawer"
import { HUB_PLACES, isHubPlace, type HubPlaceId, type PlaceId } from "@/components/places"
import { canvasOfPlace, isCanvasPlace } from "@/lib/place-order"
import { canvasLines, shownPlaces, usePlaceCanvases } from "@/lib/place-canvases"
import { Presence } from "@/components/presence"
import { useDevice } from "@/components/responsive"
import { SearchGhost, SidebarFoot } from "@/components/sidebar"
import { SidebarThreads } from "@/components/sidebar-threads"
import { ThreadRow } from "@/components/thread-row"
import type { ThreadsSend } from "@/components/thread-start"
import { isClosed, type Thread } from "@/components/threads-data"
import { useThreadsList } from "@/components/threads-screen"
import { StartBack } from "@/components/thread-bar"
import { useBotsActivity } from "@/lib/bot-activity"
import { useBubbleMirror, useBubbleTakeaways } from "@/lib/bubble"
import { useUpdatesMirror } from "@/lib/use-updates-mirror"
import type { Profile } from "@/lib/db"
import { openingBot, useHubBots, useRecentBots } from "@/lib/hub-bots"
import { useHubNavigation } from "@/lib/hub-navigation"
import { LINEUP_ID, lineupPath, useLineup } from "@/lib/layout-choice"
import { lineupLines } from "@/lib/lineup-lines"
import { marketAt } from "@/lib/market-features"
import { changePage, morphCoin, type PagePattern } from "@/lib/motion"
import { leaveOverlays } from "@/lib/overlay-back"
import { openSearch } from "@/lib/search-open"
import { isSettingsSection, type SettingsSectionId } from "@/lib/settings-sections"
import { subpageSegment } from "@/lib/profile-subpages"
import { tell } from "@/lib/tell"
import { askAgain } from "@/lib/ask-again"
import { useSideInbox } from "@/lib/use-side-inbox"
import {
  archiveThreads,
  markRead,
  removeThreads,
  renameThread,
  toggleMute,
  togglePin,
} from "@/lib/thread-marks"
import { useLineupWork, type LineupWork } from "@/lib/use-lineup-work"
import { usePlaceOrder, useWidePlacesMore } from "@/lib/use-place-order"
import { useLineupCode } from "./lineup-code"
import { LineupCanvas } from "./lineup-canvas"
import { LineupProjects } from "./lineup-projects"
import { LineupRooms } from "./lineup-rooms"
import { LineupShelf } from "./lineup-shelf"
import { LineupMeetings } from "./lineup-meetings"
import { LineupResearch } from "./lineup-research"
import { LineupRoutines } from "./lineup-routines"
import { NewBotSheet } from "./new-bot-sheet"
import { SettingsPage } from "./settings-place"
import { UnbuiltPage } from "./unbuilt-page"
import { UsagePlace } from "./usage-place"

const LineupMarket = lazy(() =>
  import("./lineup-market").then((m) => ({ default: m.LineupMarket })),
)

type Page = HubPlaceId | "settings" | "usage"

/** The places that gather every bot's own board (`components/lineup-gather.tsx`). */
const GATHERED: Partial<Record<Page, ComponentType<LineupPlaceProps>>> = {
  routines: LineupRoutines,
  research: LineupResearch,
  meetings: LineupMeetings,
  canvas: LineupCanvas,
  projects: LineupProjects,
  shelf: LineupShelf,
  rooms: LineupRooms,
  market: LineupMarket,
}

const botPath = (id: string, page = "chat") => `/bot/${encodeURIComponent(id)}/${page}`

/** What a page is opened with: New thread and New code session put the cursor in its box. */
interface Opened {
  focus?: boolean
}

export function LineupScreen() {
  return (
    <HubScreen>
      <Lineup />
    </HubScreen>
  )
}

function Lineup() {
  const { "*": rest = "" } = useParams()
  const { search } = useLocation()
  const { bots, loaded, profiles } = useHubBots()
  const recent = useRecentBots()
  const on = useLineup(bots.length)
  if (!loaded) return <Mark />
  if (!on) {
    // Spotlight, or down to one bot: the same page of the bot this device was in last.
    const bot = openingBot(bots, recent)
    return bot ? <Redirect to={botPath(bot.id, rest || "chat")} replace /> : <Mark />
  }
  const [head, sub] = rest.split("/")
  const hostKey =
    head === "settings" && sub === "hosts" && rest.length > "settings/hosts/".length
      ? rest.slice("settings/hosts/".length)
      : undefined
  const section = head === "settings" && isSettingsSection(sub) ? sub : undefined
  const inMarket = head === "market" && marketAt(sub, search) !== undefined
  if (
    !(isHubPlace(head) || head === "settings" || head === "usage") ||
    (sub !== undefined && !section && !inMarket)
  )
    return <Redirect to={lineupPath()} replace />
  return (
    <LineupFor
      listed={bots}
      profiles={profiles}
      page={head}
      under={sub}
      section={section}
      hostKey={hostKey}
    />
  )
}

function LineupFor({
  listed,
  profiles,
  page,
  under,
  section,
  hostKey,
}: {
  listed: Bot[]
  profiles: Profile[]
  page: Page
  /** What is open under the place, which only the Marketplace has here. */
  under?: string
  section?: SettingsSectionId
  hostKey?: string
}) {
  const location = useLocation()
  const device = useDevice()
  const phone = device === "phone"
  const bots = useBotsActivity(listed, profiles)
  const name =
    page === "chat"
      ? "Bots"
      : page === "usage"
        ? "Usage"
        : (HUB_PLACES.find((p) => p.id === page)?.name ?? "Settings")
  const replaceReplayIntent = useNavigate()
  const { visit, back, backTo } = useHubNavigation(lineupPath(), name)
  useBubbleMirror()
  useBubbleTakeaways()
  useUpdatesMirror()
  const [savedOrder, saveOrder, pinCount] = usePlaceOrder(LINEUP_ID)
  const placeCanvases = usePlaceCanvases()
  /** The canvases added to Places, less any this device knows are gone. */
  const order = shownPlaces(
    savedOrder,
    placeCanvases,
    listed.map((b) => b.id),
  )
  const [wideMoreOpen, saveWideMoreOpen] = useWidePlacesMore()
  const [drawer, setDrawer] = useState(false)
  const [newBot, setNewBot] = useState(false)
  const [dockSlot, setDockSlot] = useState<HTMLElement | null>(null)
  const [overSlot, setOverSlot] = useState<HTMLElement | null>(null)
  const focus = (location.state as Opened | null)?.focus === true

  /** Runs a page change with its move, unless the phone's menu covers it. */
  const turn = (change: () => void | Promise<void>, pattern: PagePattern, dir: 1 | -1 = 1) => {
    const still = drawer
    setDrawer(false)
    const go = () => (still ? void change() : changePage(change, pattern, dir))
    const leaving = leaveOverlays()
    if (leaving) void leaving.then(go)
    else go()
  }
  const go = (next: Page, state?: Opened) => {
    if (next === page && !state) return setDrawer(false)
    // A place from the sidebar goes on top of the page you were on, so Back returns to it.
    turn(() => visit(lineupPath(next), state ? { state } : undefined), "top")
  }
  /** Something of one bot's, in that bot's own screens. */
  const openIn = (bot: string, path: string, state?: unknown) =>
    turn(() => visit(botPath(bot, path), state ? { state } : undefined), "forward")
  /** A page of a place's own, or the same page narrowed. */
  const goUnder = (path: string, { replace }: { replace?: boolean } = {}) =>
    turn(() => visit(lineupPath(path), { replace }), replace ? "fade" : "forward")
  const work = useLineupWork(bots, profiles, {
    on: true,
    onScreen: page !== "settings" || !phone || drawer,
  })
  const openRow = (t: Thread) => {
    const owner = work.ownerOf(t.id)
    if (!owner) return
    void markRead(t.id)
    openIn(owner.id, `${t.kind === "room" ? "rooms" : "threads"}/${encodeURIComponent(t.id)}`)
  }
  const inbox = useSideInbox(profiles, {
    faces: bots,
    onOpen: (bot, run) => openIn(bot, `routines/run/${encodeURIComponent(run)}`),
  })
  /** What a first message starts with, handed to the bot's own new thread: the start's coin flies
   * into the header the bot's page creates, so the dialog closes inside that same transition. */
  const start = (bot: Bot, words: string, extra: object = {}) =>
    morphCoin(() => {
      const leaving = leaveOverlays(true)
      const commit = () =>
        flushSync(() =>
          visit(botPath(bot.id, "threads/new"), { state: { send: words, ...extra } }),
        )
      return leaving ? leaving.then(commit) : commit()
    })

  const waits = (rows: Thread[]) => rows.filter((r) => r.state === "waiting" && !r.archived).length
  // A bot's row can stand for one of its chats, which Threads lists too: the badge counts it once.
  const botRows = work.mains.filter((one) => !work.rows.some((row) => row.id === one.id))
  const count =
    inbox.unread +
    waits(work.rows) +
    waits(botRows) +
    [...work.rows, ...botRows].filter((r) => r.unread && r.state !== "waiting" && !isClosed(r))
      .length

  /** Each page's title in its bar: the menu and search beside it on a phone, alone on a wide screen. */
  const top = (title: ReactNode, end?: ReactNode) =>
    phone ? (
      <PhoneTop
        search="Search every bot"
        count={count}
        onMenu={() => setDrawer(true)}
        onSearch={openSearch}
        end={end}
      >
        {title}
      </PhoneTop>
    ) : (
      title
    )

  const threads = useLineupThreads(bots, profiles, work, {
    onScreen: page === "threads",
    top,
    autoFocus: page === "threads" && focus,
    onOpen: openRow,
    onStart: (bot, words, extra) => start(bot, words, { ...extra }),
  })
  const code = useLineupCode(bots, profiles, work, {
    onScreen: page === "code",
    top,
    autoFocus: page === "code" && focus,
    onOpen: (chat) => {
      void markRead(chat.id)
      openIn(chat.profileId, `threads/${encodeURIComponent(chat.id)}`)
    },
    onStart: (bot, projectId, words, extra) => start(bot, words, { ...extra, projectId }),
    onProjects: () => go("projects"),
  })
  const mains = (
    <LineupPage
      top={top(
        <div className="flex items-center justify-between gap-2">
          <PageTitle
            title="Bots"
            sub={
              <LineupSub
                bots={bots}
                parts={liveParts(
                  waits(work.mains),
                  work.mains.filter((r) => r.state === "working").length,
                )}
              />
            }
          />
          <FloatButton aria-label="New bot" onClick={() => setNewBot(true)}>
            <PlusIcon />
          </FloatButton>
        </div>,
      )}
    >
      {/* A bot's Chat opens the chat its row stands for (`botChat`), so the press lands on the same
          conversation the row's words came from. */}
      <div className="flex flex-col gap-0.5">
        {work.mains.map((t) => (
          <ThreadRow key={t.id} thread={t} onOpen={() => openIn(t.id, "chat")} />
        ))}
      </div>
    </LineupPage>
  )

  const onJoined = (bot: Bot) => {
    setNewBot(false)
    openIn(bot.id, "chat")
  }
  const newThread = () => go("threads", { focus: true })
  const newCode = () => go("code", { focus: true })
  const side = {
    rows: work.rows,
    answers: inbox.answers,
    onOpen: openRow,
    onAnswer: inbox.onAnswer,
    onRead: inbox.onRead,
    onAskAgain: (t: Thread) => {
      const owner = work.ownerOf(t.id)
      if (owner) void askAgain(owner, t)
    },
  }
  // Only the full sidebar has the inbox under its places: the rail and the phone's dock say the waits.
  const lines = useMemo(
    () => lineupLines(work.rows, work.mains, work.jobs, device === "desktop"),
    [work, device],
  )

  // The other places gather every bot's board into one page, which fills the hub's own slots.
  const Gathered = GATHERED[page]
  const slots = { dock: dockSlot, over: overSlot }

  const openUsage = () => go("usage")
  const usage =
    page === "usage" ? (
      <UsagePlace
        bot={listed[0]}
        bots={bots}
        profiles={profiles}
        onBack={() => changePage(back, "top", -1)}
        onAddProvider={() => openIn(listed[0].id, `profile/${subpageSegment("providers")}`)}
      />
    ) : undefined

  const shown =
    page === "chat"
      ? { body: mains }
      : page === "usage"
        ? { body: usage, wide: "scroll" as const }
      : page === "threads"
        ? threads
        : page === "code"
          ? code
          : page === "settings"
            ? {
                body: (
                  <SettingsPage
                    section={section}
                    backTo={backTo}
                    hostUrl={hostKey}
                    onHostStt={(id) => openIn(id, "profile", { replayGuide: "host-stt" })}
                    replayAI={location.state?.replayGuide === "ai-dictation"}
                    onReplayAIHandled={() =>
                      void replaceReplayIntent(location.pathname, {
                        replace: true,
                        state: { ...location.state, replayGuide: undefined },
                      })
                    }
                    onOpen={(id, replayGuide) =>
                      turn(
                        () => visit(lineupPath(`settings/${id}`), { state: { replayGuide } }),
                        "settings",
                      )
                    }
                    onOpenHost={(url) =>
                      turn(
                        () => visit(lineupPath(`settings/hosts/${encodeURIComponent(url)}`)),
                        "settings",
                      )
                    }
                    onBack={() => changePage(back, section ? "settings" : "top", -1)}
                  />
                ),
              }
            : Gathered
              ? {
                  body: (
                    <Suspense fallback={null}>
                      <Gathered
                        key={page}
                        bots={bots}
                        top={top}
                        slots={slots}
                        openIn={openIn}
                        onVisit={goUnder}
                        onBack={() => changePage(back, "forward", -1)}
                      />
                    </Suspense>
                  ),
                  dock: <div ref={setDockSlot} />,
                  wide: "scroll" as const,
                }
              : { body: <UnbuiltPage page={page} /> }

  return (
    <Hub
      // The page is no one bot's, so it keeps one colour whoever is picked: the first bot's here.
      bot={listed[0]}
      lineup
      bare={phone}
      noRow={page === "settings" || page === "usage"}
      place={isHubPlace(page) ? page : null}
      order={order}
      onOrder={saveOrder}
      pinCount={pinCount}
      wideMoreOpen={wideMoreOpen}
      onWideMoreOpen={saveWideMoreOpen}
      placesScope={phone ? `${LINEUP_ID}:${location.key}` : LINEUP_ID}
      lines={{ ...lines, ...canvasLines(order, placeCanvases) }}
      onGo={(next: PlaceId) => {
        if (!isCanvasPlace(next)) return go(next)
        const of = canvasOfPlace(next)
        if (of) openIn(of.bot, `canvas/${encodeURIComponent(of.id)}`)
      }}
      onSearch={openSearch}
      usage={{ current: page === "usage", onOpen: openUsage }}
      threads={side}
      onNewThread={newThread}
      onNewCode={newCode}
      onSettings={() => go("settings")}
      head={
        phone && page === "market" && under ? (
          <StartBack phone backTo={backTo} onBack={() => changePage(back, "forward", -1)} />
        ) : undefined
      }
      dock={"dock" in shown ? shown.dock : undefined}
      wide={"wide" in shown ? shown.wide : undefined}
      over={
        <>
          <div ref={setOverSlot} className="contents" />
          {"over" in shown ? shown.over : undefined}
          {code.readers}
          <Presence>
            {drawer && phone && (
              <PhoneMenuDrawer onClose={() => setDrawer(false)}>
                <div className="flex min-h-0 flex-1 [scrollbar-gutter:stable] flex-col gap-3 overflow-y-auto overscroll-contain p-3">
                  <div className="flex items-start justify-end gap-1">
                    <div className="flex min-w-0 flex-1 flex-col gap-3">
                      <GotsHead onHome={() => go("chat")} />
                    </div>
                    <SearchGhost
                      className="my-1.5"
                      onClick={() => {
                        setDrawer(false)
                        openSearch()
                      }}
                    />
                  </div>
                  <SidebarThreads {...side} />
                </div>
                <SidebarFoot
                  usage={{ current: page === "usage", onOpen: openUsage }}
                  onNewThread={newThread}
                  onNewCode={newCode}
                  onSettings={() => go("settings")}
                />
              </PhoneMenuDrawer>
            )}
          </Presence>
          <Presence>
            {newBot && (
              <NewBotSheet bots={bots} onClose={() => setNewBot(false)} onJoined={onJoined} />
            )}
          </Presence>
        </>
      }
    >
      {shown.body}
    </Hub>
  )
}

/** Threads: every bot's side chats in one list, and the box whose send button is the bot. */
function useLineupThreads(
  bots: Bot[],
  profiles: Profile[],
  work: LineupWork,
  {
    top,
    onScreen,
    autoFocus,
    onOpen,
    onStart,
  }: {
    top: (title: ReactNode) => ReactNode
    onScreen: boolean
    autoFocus: boolean
    onOpen: (t: Thread) => void
    onStart: (bot: Bot, words: string, extra?: ThreadsSend) => void
  },
) {
  const faces = useFaceChoice(bots)
  const profile = profiles.find((p) => p.id === faces.bot?.id)
  const chats = work.rows.filter((r) => r.kind === "chat" && !r.archived)
  /** Runs a mark on each thread's own bot, and says the first thing any of them has to say. */
  const each = async (
    ids: string[],
    run: (bot: Profile, ids: string[]) => Promise<string | void | undefined>,
  ) => {
    const said = await Promise.all(
      profiles.map((p) => {
        const mine = ids.filter((id) => work.ownerOf(id)?.id === p.id)
        return mine.length ? run(p, mine) : undefined
      }),
    )
    return said.find(Boolean)
  }
  return useThreadsList({
    botName: faces.bot?.name ?? "",
    botId: faces.bot?.id,
    connection: profile && { server: profile.baseUrl, key: profile.apiKey },
    faces,
    top,
    shown: onScreen,
    autoFocus,
    sub: (
      <LineupSub
        bots={bots}
        parts={liveParts(
          chats.filter((r) => r.state === "waiting").length,
          chats.filter((r) => r.state === "working").length,
        )}
      />
    ),
    rows: work.rows,
    marks: {
      pin: (t) => each([t.id], (p) => togglePin(p, t.id)),
      mute: (t) => toggleMute(t.id),
      rename: (t, title) => each([t.id], (p) => renameThread(p, t.id, title)),
      archive: (ids, archived) => each(ids, (p, mine) => archiveThreads(p, mine, archived)),
      remove: (ids) => each(ids, (p, mine) => removeThreads(p, mine)),
    },
    onOpen,
    onNew: (words, extra, to) => {
      if (to) onStart(to, words, extra)
    },
    say: tell,
  })
}
