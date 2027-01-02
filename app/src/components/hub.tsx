/**
 * A bot's hub, the frame every place in the redesign is drawn in, at whatever width it is given
 * (`responsive.tsx`).
 *
 * - On a phone: the floating header on top, the screen's own content scrolling under it, and at the
 *   bottom whatever docks there (the composer, a docked card, a selection bar) above the Places dock. Whatever the face opens, Roster, hangs from the face.
 * - On a tablet: the 80 px rail on the left, as the menu board's tablet frames draw it, and the
 *   screen in a 672 px column beside it with its dock under it. The rail names the places, so the row
 *   under the box goes.
 * - On a desktop: the docked 320 px sidebar, as the menu board's desktop frames draw it — the bot
 *   card, search, the places, Today or All, then account actions — and the same column. The card
 *   opens Roster beside the sidebar, where the phone's face opens it under the face.
 */
import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"

import { COLUMN, PAGE } from "@/lib/layout"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { FloatingFoot, FootFade, useHeight } from "./floating-foot"
import { FloatingHeader } from "./floating-header"
import { HidingDock } from "./hiding-dock"
import { HubScope } from "./hub-scope"
import { AWAY, PLACE_LINES, SIDE_GROUPS, type PlaceLine } from "./menu-data"
import { type PlaceId } from "./places"
import { Responsive, useDevice } from "./responsive"
import { createSideHost, SideHostContext, useSideHost, type SideHost } from "./side-host"
import { usePlacesChrome } from "./use-places-chrome"
import { PlacesPushFrame } from "./places-push-frame"
import { GotsHead, RAIL_NAME } from "./mark"
import { BotCard, PlaceList, Rail, SidebarFrame, ThreadGroups } from "./sidebar"
import { SidebarThreads, type SidebarThreadsProps } from "./sidebar-threads"
import type { UsageEntry } from "./usage-parts"

/** What the hub draws on every device. */
interface FrameProps {
  bot: Bot
  others?: number
  /** The place open now: Chat when left out, none (`null`) on a page with no place. */
  place?: PlaceId | null
  /** Roster, or anything else that hangs from the face, or on a wider screen from the bot card. */
  roster?: ReactNode
  rosterOpen?: boolean
  /** Where a wide screen's Roster opens: under the Chat face, or beside the sidebar or rail. */
  rosterAnchor?: "face" | "side"
  /** Lineup: every bot's work is here, so there is no bot to switch and the bot card is left out. */
  lineup?: boolean
  onFaceHold?: () => void
  onFaceTap?: () => void
  /** Opens Roster from the sidebar's bot card or the rail's face (or closes it while open). */
  onCard?: () => void
  dock?: ReactNode
  /** Starts with a list's box already scrolled away, for the story that shows it. */
  dockAway?: boolean
  /**
   * A bar of the screen's own floating over the top of its pane, such as an open thread's, with the
   * content scrolling under it. On a phone it takes the floating header's place.
   */
  head?: ReactNode
  /** Sheets, toasts, a drawer: anything drawn over the whole hub. */
  over?: ReactNode
  /** The compact pill the face wears on the main chat: what the bot is doing, or its name. */
  activity?: ReactNode
  /** Bot-specific order and persistence; Storybook uses a local sample order. */
  order?: readonly PlaceId[]
  onOrder?: (next: PlaceId[], pinCount: number) => void
  pinCount?: number
  /** Device-level browsing state, only used in wide layouts. */
  wideMoreOpen?: boolean
  onWideMoreOpen?: (open: boolean) => void
  placesScope?: string
  initialPlaces?: "more" | "edit"
  lines?: Partial<Record<PlaceId, PlaceLine>>
  onGo?: (place: PlaceId) => void
  onSearch?: () => void
  /** Leaves out search, the threads list and Profile while none is built. */
  noSearch?: boolean
  noThreads?: boolean
  noProfile?: boolean
  /** A real bot's threads, for the sidebar's Today and All; the mock's lists without them. */
  threads?: SidebarThreadsProps
  /** The sidebar's foot: a new side thread, a new code session, and Settings. */
  onNewThread?: () => void
  onNewCode?: () => void
  onSettings?: () => void
  /** Offers Usage before Settings in the sidebar, the rail and the phone's menu. */
  usage?: UsageEntry
  /**
   * A screen wider than the 672 px column, on a tablet or desktop: one that scrolls as a whole, or
   * one that fills the pane and scrolls its own parts. It lays out its own gutters.
   */
  wide?: "scroll" | "fill"
  /** Beside the column on a tablet or desktop, such as a coding session's work. */
  aside?: ReactNode
  /**
   * A list kept between the sidebar and the column on a desktop, so the item open in the column
   * stays beside the list it came from: the Rooms lane beside an open room.
   */
  lane?: ReactNode
  children: ReactNode
  className?: string
}

/** What only a phone's hub draws: the floating header's own states and the count on its menu. */
interface PhoneProps {
  /** This bot's threads and sessions waiting on the reader, on the menu button's corner. */
  waiting?: number
  /** Unread runs that ended elsewhere in this bot, counted with the waits on the menu button. */
  unread?: number
  holding?: boolean
  onMenu?: () => void
  /** Hides the phone's floating header, for a screen with a bar of its own. */
  bare?: boolean
  /** Hides the row of places, for a screen one step off the hub. */
  noRow?: boolean
}

type HubProps = FrameProps & PhoneProps

type PlacesChrome = ReturnType<typeof usePlacesChrome>

export function Hub(props: HubProps) {
  const device = useDevice()
  const host = useSideHost<HubProps>()
  if (host && device !== "phone") return <ShelledHub {...props} host={host} />
  return <LocalHub {...props} />
}

/** The options the places' controls are drawn from, which the sidebar, rail and dock share. */
function chromeOf(props: HubProps): Parameters<typeof usePlacesChrome>[0] {
  return {
    current: props.place === undefined ? "chat" : props.place,
    lines: props.lines ?? PLACE_LINES,
    order: props.order,
    onOrder: props.onOrder,
    pinCount: props.pinCount,
    wideMoreOpen: props.wideMoreOpen,
    onWideMoreOpen: props.onWideMoreOpen,
    onGo: props.onGo,
    scope: props.placesScope ?? props.bot.id,
    initial: props.initialPlaces,
    noRow: props.noRow,
  }
}

/** A hub that draws its own sidebar, as Storybook and the tests mount one on its own. */
function LocalHub(props: HubProps) {
  const device = useDevice()
  const chrome = usePlacesChrome(chromeOf(props))
  return (
    <PlacesPushFrame bot={props.bot} tray={chrome.pushPanel}>
      {device === "phone" ? (
        <PhoneHub {...props} chrome={chrome} />
      ) : (
        <WideFrame
          {...props}
          rail={device === "tablet"}
          side={<WideSide {...props} chrome={chrome} rail={device === "tablet"} />}
        />
      )}
    </PlacesPushFrame>
  )
}

/**
 * A wide hub inside the app's shell: the shell keeps the one sidebar or rail, and this hub tells it
 * what to show, so a move to another hub (Lineup to a bot's canvas and back) redraws its rows rather
 * than mounting a new sidebar (ADR 0326).
 */
function ShelledHub({ host, ...props }: HubProps & { host: SideHost<HubProps> }) {
  const device = useDevice()
  const [owner] = useState(() => ({}))
  // Every draw: the rows, the current place and the callbacks are this draw's.
  useLayoutEffect(() => host.set(owner, props))
  useLayoutEffect(() => () => host.release(owner), [host, owner])
  // Sheets, dialogs and toasts span the shell, sidebar included, as they spanned the whole hub: a
  // scrim dims the sidebar too and a centred card centres on the screen. They keep the bot's colours.
  const layer = useContext(ShellLayerContext)
  const over =
    props.over && layer
      ? createPortal(
          <HubScope bot={props.bot} className="contents">
            {props.over}
          </HubScope>,
          layer,
        )
      : props.over
  return <WideFrame {...props} over={over} rail={device === "tablet"} />
}

/**
 * The shell's sidebar or rail, drawn once beside every hub's page on a tablet or desktop, from what
 * the hub on screen last handed it. Nothing stands there while no hub is showing (setup, a share, a
 * canvas opened alone).
 */
function ShellSide({ host }: { host: SideHost<HubProps> }) {
  const props = useSyncExternalStore(host.subscribe, host.get, host.get)
  const device = useDevice()
  if (!props || device === "phone") return null
  return <ShellSideFor {...props} rail={device === "tablet"} />
}

function ShellSideFor({ rail, ...props }: HubProps & { rail: boolean }) {
  const chrome = usePlacesChrome(chromeOf(props))
  return (
    <HubScope
      bot={props.bot}
      className="relative z-30 flex h-full shrink-0 bg-background pt-[var(--safe-top)] pb-[var(--safe-bottom)] text-foreground"
    >
      <WideSide {...props} chrome={chrome} rail={rail} />
    </HubScope>
  )
}

/**
 * The app's frame for every hub: the one sidebar or rail on a wide screen, and beside it whatever
 * route is open. It also measures the device once for all of them, so a new hub's first draw is
 * already the wide one.
 */
export function HubShell({
  children,
  over,
}: {
  children: ReactNode
  /** Drawn over every hub and its own layers, such as Search. */
  over?: ReactNode
}) {
  const [host] = useState(() => createSideHost<HubProps>())
  const [layer, setLayer] = useState<HTMLElement | null>(null)
  return (
    <SideHostContext value={host}>
      <ShellLayerContext value={layer}>
        <Responsive className="h-dvh">
          <div className="relative flex size-full">
            <ShellSide host={host} />
            <div className="relative min-w-0 flex-1">{children}</div>
            <div ref={setLayer} data-shell-layer className="contents" />
            {over}
          </div>
        </Responsive>
      </ShellLayerContext>
    </SideHostContext>
  )
}

/** Where a hub inside the shell draws what lies over everything: the shell's whole box. */
const ShellLayerContext = createContext<HTMLElement | null>(null)

/**
 * A hub's screen: inside the shell it fills the room beside the sidebar and takes the shell's
 * device; mounted on its own it measures itself.
 */
export function HubScreen({ children }: { children: ReactNode }) {
  const host = useSideHost()
  if (host) return <div className="relative size-full">{children}</div>
  return <Responsive className="h-dvh">{children}</Responsive>
}

function PhoneHub({
  bot,
  others = 0,
  waiting,
  unread,
  roster,
  rosterOpen,
  holding,
  onFaceHold,
  onFaceTap,
  onMenu,
  dock,
  dockAway,
  head,
  over,
  activity,
  bare,
  chrome,
  onSearch,
  noSearch,
  noProfile,
  children,
  className,
}: HubProps & { chrome: PlacesChrome }) {
  const [top, headHeight] = useHeight()
  const [foot, footHeight] = useHeight()
  const [page, setPage] = useState<HTMLElement | null>(null)
  return (
    <HubScope
      bot={bot}
      className={cn(
        "relative flex size-full flex-col overflow-hidden bg-background text-foreground",
        className,
      )}
    >
      {head && (
        <div ref={top} className="m-head pointer-events-none absolute inset-x-0 top-0 z-20">
          {head}
        </div>
      )}
      {!bare && !head && (
        <FloatingHeader
          className="m-head"
          bot={bot}
          others={others}
          waiting={waiting}
          unread={unread}
          open={rosterOpen}
          holding={holding}
          onFaceHold={onFaceHold}
          onFaceTap={onFaceTap}
          onMenu={
            onMenu
              ? () => {
                  chrome.close()
                  onMenu()
                }
              : undefined
          }
          onSearch={onSearch}
          activity={activity}
          noSearch={noSearch}
          noProfile={noProfile}
        >
          {roster}
        </FloatingHeader>
      )}
      {(bare || head) && (
        // A screen that draws no header of its own still opens Roster from the menu's bot card: it
        // takes the top.
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20">
          <div className="pointer-events-auto absolute top-[calc(var(--safe-top)+8px)] left-1/2 -translate-x-1/2">
            {roster}
          </div>
        </div>
      )}
      <main
        ref={setPage}
        className={cn(
          "m-page min-h-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto px-4",
          head
            ? ""
            : bare
              ? "pt-[calc(var(--safe-top)+1rem)]"
              : activity
                ? "pt-[calc(var(--safe-top)+118px)]"
                : "pt-[calc(var(--safe-top)+94px)]",
        )}
        // The box and the row float over the page's end, as the header floats over its top: the page
        // scrolls under both, and its last line still clears them.
        style={{
          paddingBottom: footHeight + 16,
          scrollPaddingBottom: footHeight + 16,
          ...(head ? { paddingTop: headHeight + 8, scrollPaddingTop: headHeight } : {}),
        }}
      >
        {children}
      </main>
      <div ref={foot} className="m-foot pointer-events-none absolute inset-x-0 bottom-0 z-10">
        <div className="pointer-events-auto relative">
          {dock && (
            // The one column the wide frame gives this same dock (`PAGE`): a tablet held upright
            // draws this frame, and its box stands in the app's column rather than at the screen's
            // edges. `PAGE` is a no-op on a phone, whose screen is narrower than the cap.
            <div inert={chrome.phoneOpen}>
              <HidingDock scroller={page} away={dockAway} className={cn(PAGE, "pb-2")}>
                {dock}
              </HidingDock>
            </div>
          )}
          {/* The places are bare icons, so the page fades out behind them; the box above needs nothing. */}
          <div className="relative flow-root pb-[var(--safe-bottom)]">
            {(dock || chrome.dock) && (
              <FootFade className={chrome.dock ? "-top-8 from-60%" : "h-14"} />
            )}
            {chrome.dock}
          </div>
        </div>
      </div>
      {over}
    </HubScope>
  )
}

/** The sidebar or the rail: the places, the bot card or Gots, the threads and the account foot. */
function WideSide({
  bot,
  onGo,
  others = 0,
  rosterOpen,
  onFaceHold,
  onFaceTap,
  onCard,
  chrome,
  onSearch,
  noSearch,
  noThreads,
  threads,
  onNewThread,
  onNewCode,
  onSettings,
  usage,
  rail,
  lineup,
}: FrameProps & { rail: boolean; chrome: PlacesChrome }) {
  // A click on the card does what the phone's hold does, and with Roster open what its tap does.
  const card = rosterOpen ? (onFaceTap ?? onFaceHold) : (onCard ?? onFaceHold ?? onFaceTap)
  return rail ? (
    <Rail
      bot={bot}
      {...chrome.list}
      face={lineup ? RAIL_NAME : undefined}
      faceLabel={lineup ? "Gots, go to Bots" : undefined}
      onFace={lineup ? () => onGo?.("chat") : card}
      faceOpen={rosterOpen}
      usage={usage}
      onNewThread={onNewThread}
      onNewCode={onNewCode}
      onSettings={onSettings}
      onSearch={onSearch}
      threads={noThreads ? undefined : threads}
    />
  ) : (
    <SidebarFrame
      usage={usage}
      onNewThread={onNewThread}
      onNewCode={onNewCode}
      onSettings={onSettings}
    >
      <PlaceList
        {...chrome.list}
        onSearch={noSearch ? undefined : onSearch}
        head={
          lineup ? (
            <GotsHead onHome={() => onGo?.("chat")} />
          ) : (
            <BotCard bot={bot} others={others} open={rosterOpen} onClick={card} />
          )
        }
      />
      {!noThreads &&
        (threads ? (
          // Keyed by whose it is, so another bot's answers don't play their way out of this list.
          <SidebarThreads key={lineup ? "lineup" : bot.id} {...threads} />
        ) : (
          // A bot that is away has only its last day to show.
          <ThreadGroups groups={bot.presence === "offline" ? AWAY : SIDE_GROUPS} />
        ))}
    </SidebarFrame>
  )
}

/**
 * A wide hub's page: its sidebar where it draws its own (`side`), the lane, the column, the work
 * beside it, and Roster where the sidebar opens it.
 */
function WideFrame({
  bot,
  roster,
  rosterOpen,
  rosterAnchor = "side",
  dock,
  dockAway,
  head,
  over,
  wide,
  aside,
  lane,
  children,
  className,
  rail,
  side,
}: FrameProps & { rail: boolean; side?: ReactNode }) {
  // Roster hangs 12 px off the sidebar's or rail's edge, which is this frame's own edge in the shell.
  const rosterLeft = (side ? (rail ? 80 : 320) : 0) + 12
  return (
    <HubScope
      bot={bot}
      className={cn(
        "relative flex size-full overflow-hidden bg-background pt-[var(--safe-top)] pb-[var(--safe-bottom)] text-foreground",
        className,
      )}
    >
      {side}
      {lane}
      <WideColumn
        dock={dock}
        dockAway={dockAway}
        head={head}
        wide={wide}
        beside={Boolean(aside)}
        roster={rosterAnchor === "face" ? roster : undefined}
        rosterOpen={rosterOpen}
      >
        {children}
      </WideColumn>
      {aside}
      {roster && rosterAnchor !== "face" && (
        <div
          data-roster-at="side"
          className="absolute top-[calc(var(--safe-top)+0.75rem)] z-30"
          style={{ left: rosterLeft }}
        >
          {roster}
        </div>
      )}
      {over}
    </HubScope>
  )
}

/**
 * A wide screen's column beside the rail or sidebar: the content scrolling in the app's 672 px column,
 * and whatever docks under it in the same column with its gutters outside (`@/lib/layout`).
 */
export function WideColumn({
  dock,
  dockAway,
  head,
  wide,
  beside,
  roster,
  rosterOpen,
  children,
}: {
  dock?: ReactNode
  dockAway?: boolean
  head?: ReactNode
  wide?: "scroll" | "fill"
  /**
   * Something stands beside the column, such as a thread's work: the column then keeps to its own
   * 720 px (672 and its gutters) and leaves the rest of the pane to it.
   */
  beside?: boolean
  /** Drawn under the Chat face, centered in the column, with its notch pointing up. */
  roster?: ReactNode
  /** Roster is open, so it sits just under the face and the status pill folds away. */
  rosterOpen?: boolean
  children: ReactNode
}) {
  const [top, headHeight] = useHeight()
  const [foot, footHeight] = useHeight()
  const [page, setPage] = useState<HTMLElement | null>(null)
  const device = useDevice()
  // The head and the foot float over the page, which scrolls under both and still clears them.
  const under = {
    ...(head && { paddingTop: headHeight + 8, scrollPaddingTop: headHeight }),
    ...(dock && { paddingBottom: footHeight + 16, scrollPaddingBottom: footHeight + 16 }),
  }
  return (
    <div
      className={cn(
        "relative flex min-h-0 min-w-0 flex-col",
        beside ? "flex-[1_1_720px]" : "flex-1",
      )}
    >
      {head && (
        <div ref={top} className="m-head pointer-events-none absolute inset-x-0 top-0 z-20">
          {head}
        </div>
      )}
      {roster && (
        <div
          data-roster-at="face"
          className={cn(
            "pointer-events-auto absolute left-1/2 z-30 -translate-x-1/2 transition-[top] duration-[var(--dur-short4)] motion-reduce:transition-none",
            rosterOpen
              ? "top-[94px] ease-[var(--ease-emphasized-decelerate)]"
              : "top-[118px] ease-[var(--ease-emphasized-accelerate)]",
          )}
        >
          {roster}
        </div>
      )}
      {wide ? (
        <main
          ref={setPage}
          className={cn(
            "m-page min-h-0 flex-1 [scrollbar-gutter:stable]",
            wide === "fill" ? "flex flex-col overflow-hidden" : "overflow-y-auto",
          )}
          style={under}
        >
          {children}
        </main>
      ) : (
        <main
          ref={setPage}
          className="m-page min-h-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto px-6 pt-6 pb-4"
          style={under}
        >
          <div className={COLUMN}>{children}</div>
        </main>
      )}
      {dock && (
        <FloatingFoot ref={foot}>
          <HidingDock
            scroller={page}
            away={dockAway}
            off={device === "desktop"}
            className={cn(PAGE, "relative pb-4")}
          >
            {dock}
          </HidingDock>
        </FloatingFoot>
      )}
    </div>
  )
}

/** A short note at the bottom of the screen, as the app's toasts are. */
export function Toast({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="absolute inset-x-0 bottom-36 z-40 mx-auto w-max max-w-[340px] rounded-full bg-foreground px-4 py-2 text-center text-sm text-background shadow-lg"
    >
      {children}
    </p>
  )
}
