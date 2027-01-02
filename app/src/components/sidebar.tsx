/**
 * The sidebar, rebuilt around one bot. The bot card on top opens Roster, so the sidebar never lists
 * bots and stays one length whether you have 3 or 30. Under it: the places with a live line each,
 * and the pinned threads and the inbox, scrolling under them. Account actions sit at the foot:
 * New on the left, then Usage and Settings, and never scroll away. Search is a ghost button beside
 * the edit control for the places, on every width. On a phone the Places dock owns destination
 * navigation, so the drawer omits it.
 */
import { PlaceMark } from "./place-mark"
import { DesktopPlaceRow } from "./places-navigation"
import { PLACE_WIGGLE, placeEditTone, type PlaceEditor } from "./use-places-editor"
import {
  ChevronsUpDownIcon,
  CheckIcon,
  CodeXmlIcon,
  InboxIcon,
  MessageSquarePlusIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
} from "lucide-react"
import { useRef, useState, type ReactNode } from "react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { useClosing } from "@/lib/motion"
import { THREE, botById, faceState, type Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { Presence } from "./presence"
import { useDevice } from "./responsive"
import { BottomSheet, SheetRow } from "./sheets"
import {
  AWAY,
  NO_LINES,
  SIDE_GROUPS,
  TONE_CLASS,
  type PlaceLine,
  type SideGroup,
} from "./menu-data"
import { FacedKind } from "./faced-kind"
import { DEFAULT_PLACE_ORDER, hubPlace, isHubPlace, type PlaceId } from "./places"
import { splitPlaces } from "@/lib/places-navigation"
import { usePlacesChrome } from "./use-places-chrome"
import { CountBadge } from "./status-marks"
import { SidebarThreads, type SidebarThreadsProps } from "./sidebar-threads"
import { inboxCount } from "./threads-data"
import { UsageButton, type UsageEntry } from "./usage-parts"

const DEFAULT_SHORTCUTS = splitPlaces(DEFAULT_PLACE_ORDER).quick

interface BotCardProps {
  bot: Bot
  others?: number
  superAgent?: boolean
  open?: boolean
  onClick?: () => void
}

/**
 * The sidebar's and drawer's card for the bot whose hub this is. Its face moves as the bot works but
 * wears no ring or arc: the header's face already carries this bot's state, so Roster is the one list
 * that rings a face, since those are other bots (ADR 0305). The rail's face follows the same rule.
 */
export function BotCard({ bot, others = 0, superAgent, open, onClick }: BotCardProps) {
  const away = bot.presence === "offline"
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={!!open}
      onClick={onClick}
      aria-label={
        superAgent
          ? "Everyone. Switch bots"
          : `${bot.name}, ${away ? "offline" : "online"}. ${others ? `${others} other ${others === 1 ? "bot needs you or has news" : "bots need you or have news"}. ` : ""}Switch bots`
      }
      className={cn(
        "flex h-14 w-full items-center gap-3 rounded-2xl px-2 text-left hover:bg-accent",
        open && "bg-accent",
      )}
    >
      <span className="relative">
        <CoinFace
          coin={bot}
          state={faceState(bot)}
          size={44}
          members={superAgent ? THREE : undefined}
          cue={false}
        />
        <CountBadge count={others} className="absolute -top-1 -right-1.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{superAgent ? "Everyone" : bot.name}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {superAgent
            ? "Hermes, Scout and Courier together"
            : `${bot.host} · ${bot.news ? `${bot.news} unread` : away ? "offline" : "online"}`}
        </span>
      </span>
      <ChevronsUpDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

/** Search as the edit control's twin: a ghost icon button beside it, on every width. */
export function SearchGhost({
  onClick,
  className,
  iconClassName = "size-4",
}: {
  onClick?: () => void
  className?: string
  iconClassName?: string
}) {
  return (
    <button
      type="button"
      aria-label="Search"
      onClick={onClick}
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent",
        className,
      )}
    >
      <SearchIcon className={iconClassName} aria-hidden />
    </button>
  )
}

/** The places, with what heads the sidebar above them and the way to rearrange them beside it. */
export function PlaceList({
  head,
  current,
  editor,
  lines = NO_LINES,
  places = DEFAULT_SHORTCUTS,
  onGo,
  onEditPlaces,
  onSearch,
  editButtonRef,
  editingPlaces,
  onResetPlaces,
  canResetPlaces,
  overflow,
}: {
  /** The bot card, or in Lineup the app's name. */
  head?: ReactNode
  /** The current destination, if the sidebar should mark one as selected. */
  current?: PlaceId
  editor?: PlaceEditor
  lines?: Partial<Record<PlaceId, PlaceLine>>
  /** The ordered shortcuts. */
  places?: readonly PlaceId[]
  onGo?: (p: PlaceId) => void
  onEditPlaces?: () => void
  onSearch?: () => void
  editButtonRef?: React.RefObject<HTMLButtonElement | null>
  editingPlaces?: boolean
  onResetPlaces?: () => void
  canResetPlaces?: boolean
  overflow?: ReactNode
}) {
  const localEditButton = useRef<HTMLButtonElement>(null)
  const editButton = editButtonRef ?? localEditButton
  const finishEdit = () => {
    onEditPlaces?.()
    requestAnimationFrame(() => editButton.current?.focus())
  }
  return (
    <div
      className="flex flex-col gap-3"
      onKeyDown={
        editingPlaces
          ? (e) => {
              if (e.key !== "Escape") return
              e.preventDefault()
              e.stopPropagation()
              finishEdit()
            }
          : undefined
      }
    >
      {(head || onEditPlaces || onSearch) && (
        <div className="flex items-start justify-end gap-1">
          {head && <div className="flex min-w-0 flex-1 flex-col gap-3">{head}</div>}
          {!editingPlaces && onSearch && (
            <SearchGhost onClick={onSearch} className={head ? "my-1.5" : undefined} />
          )}
          {onEditPlaces &&
            (editingPlaces ? (
              <div className={cn("flex shrink-0 items-center gap-1", head && "h-14")}>
                {onResetPlaces && (
                  <button
                    type="button"
                    disabled={!canResetPlaces}
                    onClick={onResetPlaces}
                    aria-label="Reset places to default"
                    className="min-h-11 rounded-full px-3 text-xs font-medium whitespace-nowrap text-muted-foreground hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
                  >
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={finishEdit}
                  className="min-h-11 rounded-full bg-(--hub-soft) px-3.5 text-xs font-semibold whitespace-nowrap text-(--hub-fg)"
                >
                  Done
                </button>
              </div>
            ) : (
              <button
                type="button"
                ref={editButton}
                aria-label="Edit places"
                onClick={onEditPlaces}
                className={cn(
                  "grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent",
                  head && "my-1.5",
                )}
              >
                <SlidersHorizontalIcon className="size-4" aria-hidden />
              </button>
            ))}
        </div>
      )}
      <nav aria-label="Places" className="flex flex-col gap-1">
        {places.map((id) => (
          <DesktopPlaceRow
            key={id}
            id={id}
            current={current}
            line={lines[id]}
            onGo={onGo}
            editor={editor}
          />
        ))}
        {overflow}
      </nav>
    </div>
  )
}

export function ThreadGroups({
  groups,
  superAgent,
}: {
  groups: SideGroup[]
  superAgent?: boolean
}) {
  return (
    <div className="flex flex-col gap-2">
      {groups.map((g) => (
        <section key={g.name} aria-label={g.name} className="flex flex-col">
          <h3 className="flex min-h-11 items-center px-3 text-[13px] font-semibold text-muted-foreground">
            {g.name}
          </h3>
          {g.rows.map((r) => (
            <button
              key={r.title}
              type="button"
              className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-accent"
            >
              {superAgent && r.bot ? (
                <FacedKind bot={botById(r.bot)} icon={r.icon} waiting={r.tone === "info"} />
              ) : (
                <span
                  className={cn(
                    "inline-flex size-7 shrink-0 items-center justify-center rounded-lg",
                    r.tone === "info"
                      ? "bg-info/12 text-info"
                      : r.working
                        ? "bg-(--hub-soft) text-(--hub-fg)"
                        : r.when
                          ? "bg-routine-soft text-routine-ink"
                          : "bg-muted text-muted-foreground",
                  )}
                >
                  <r.icon className="size-3.5" aria-hidden />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate text-sm",
                      r.when ? "font-semibold" : "font-medium",
                    )}
                  >
                    {r.title}
                  </span>
                  {r.when && <span className="text-xs text-muted-foreground">{r.when}</span>}
                </span>
                <span className={cn("block truncate text-xs", TONE_CLASS[r.tone ?? "muted"])}>
                  {r.line}
                </span>
              </span>
              {r.working && <Spinner aria-label="Working" className="shrink-0 text-(--hub)" />}
            </button>
          ))}
        </section>
      ))}
    </div>
  )
}

/**
 * The desktop's 320 px sidebar scrolls above its fixed account actions.
 */
export function SidebarFrame({
  children,
  usage,
  onNewThread,
  onNewCode,
  onSettings,
}: {
  children: ReactNode
  usage?: UsageEntry
  onNewThread?: () => void
  onNewCode?: () => void
  onSettings?: () => void
}) {
  return (
    <aside
      aria-label="Sidebar"
      className="relative flex h-full w-80 shrink-0 flex-col border-r border-border bg-sidebar"
    >
      <div className="m-side flex min-h-0 flex-1 [scrollbar-gutter:stable] flex-col gap-3 overflow-y-auto p-3">
        {children}
      </div>
      <SidebarFoot
        usage={usage}
        onNewThread={onNewThread}
        onNewCode={onNewCode}
        onSettings={onSettings}
      />
    </aside>
  )
}

/**
 * The docked sidebar a bot's places draw beside their column: the bot card (and Roster under it, when
 * the screen opens it there), the places, then Pinned and Today. The hub and the menu board
 * draw this one sidebar, so the two cannot drift.
 */
export function DockedSidebar({
  bot,
  others,
  superAgent,
  open,
  onCard,
  roster,
  place,
  lines,
  onGo,
  onSearch,
  initialPlaces,
  usage,
}: {
  bot: Bot
  others?: number
  superAgent?: boolean
  /** Whether Roster is open from the card. */
  open?: boolean
  onCard?: () => void
  /** Roster, when the screen opens it inside the sidebar under the card. */
  roster?: ReactNode
  place?: PlaceId
  lines: Partial<Record<PlaceId, PlaceLine>>
  onGo?: (p: PlaceId) => void
  onSearch?: () => void
  initialPlaces?: "more" | "edit"
  usage?: UsageEntry
}) {
  // A bot that's away has only its last day to show.
  const away = bot.presence === "offline"
  const chrome = usePlacesChrome({
    current: place ?? null,
    lines,
    onGo,
    scope: bot.id,
    initial: initialPlaces,
  })
  return (
    <SidebarFrame usage={usage}>
      <PlaceList
        {...chrome.list}
        onSearch={onSearch}
        head={
          <>
            <BotCard
              bot={bot}
              others={others}
              superAgent={superAgent}
              open={open}
              onClick={onCard}
            />
            {roster}
          </>
        }
      />
      <ThreadGroups groups={away ? AWAY : SIDE_GROUPS} superAgent={superAgent} />
    </SidebarFrame>
  )
}

/**
 * The foot the sidebar and the phone's menu share: New, then Usage where the screen has one, and
 * Settings.
 */
export function SidebarFoot({
  usage,
  onNewThread,
  onNewCode,
  onSettings,
}: {
  /** Offers Usage before Settings; the app leaves it out until it has the screen. */
  usage?: UsageEntry
  /** Starts a new side thread with this bot. */
  onNewThread?: () => void
  /** Opens the picker that starts a code session. */
  onNewCode?: () => void
  onSettings?: () => void
}) {
  return (
    <div className="relative shrink-0">
      <div className="relative border-t border-border px-3 py-2">
        <div className="flex items-center gap-2">
          <NewChatButton onNewThread={onNewThread} onNewCode={onNewCode} />
          {usage && <UsageButton {...usage} />}
          <button
            type="button"
            aria-label="Settings"
            onClick={onSettings}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
          >
            <SettingsIcon className="size-5" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  )
}

/** New starts: a phone bottom sheet, or an upward menu beside the wide sidebar or rail. */
export function NewChatButton({
  onNewThread,
  onNewCode,
}: {
  onNewThread?: () => void
  onNewCode?: () => void
}) {
  const device = useDevice()
  const [open, setOpen] = useState(false)
  if (device === "phone")
    return (
      <>
        <button
          type="button"
          aria-label="New thread or code session"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          className="inline-flex h-11 min-w-0 flex-1 shrink-0 items-center justify-center gap-2 rounded-full bg-(--hub-soft) px-4 text-sm font-semibold text-(--hub-fg) hover:opacity-90"
        >
          <PlusIcon className="size-5" aria-hidden />
          New
        </button>
        <Presence>
          {open && (
            <BottomSheet label="New" onClose={() => setOpen(false)}>
              <SheetRow
                icon={MessageSquarePlusIcon}
                title="New thread"
                onClick={() => {
                  setOpen(false)
                  onNewThread?.()
                }}
              />
              <SheetRow
                icon={CodeXmlIcon}
                title="New code session"
                onClick={() => {
                  setOpen(false)
                  onNewCode?.()
                }}
              />
            </BottomSheet>
          )}
        </Presence>
      </>
    )
  if (device === "tablet")
    return (
      <>
        {open && (
          <button
            type="button"
            aria-label="Close the menu"
            tabIndex={-1}
            onClick={() => setOpen(false)}
            className="absolute inset-y-0 left-0 z-20 w-[100vw] cursor-default"
          />
        )}
        <div className="relative">
          <button
            type="button"
            aria-label="New thread or code session"
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-(--hub-soft) text-(--hub-fg) hover:opacity-90"
          >
            <PlusIcon className="size-5" aria-hidden />
          </button>
          {open && (
            <div
              role="menu"
              aria-label="New"
              className="absolute bottom-0 left-[72px] z-30 w-[260px] rounded-2xl bg-popover p-1.5 shadow-xl ring-1 ring-border"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  onNewThread?.()
                }}
                className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium hover:bg-accent"
              >
                <MessageSquarePlusIcon className="size-4 shrink-0 text-(--hub-fg)" aria-hidden />
                New thread
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  onNewCode?.()
                }}
                className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium hover:bg-accent"
              >
                <CodeXmlIcon className="size-4 shrink-0 text-info" aria-hidden />
                New code session
              </button>
            </div>
          )}
        </div>
      </>
    )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="New thread or code session"
        className="inline-flex h-11 min-w-0 flex-1 shrink-0 items-center justify-center gap-2 rounded-full bg-(--hub-soft) px-4 text-sm font-semibold text-(--hub-fg) hover:opacity-90 data-[popup-open]:opacity-90"
      >
        <PlusIcon className="size-5" aria-hidden />
        New
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label="New" side="top" align="end" sideOffset={6} className="p-1.5">
        <DropdownMenuItem
          onClick={() => onNewThread?.()}
          className="h-11 gap-3 rounded-xl px-3 text-sm font-medium"
        >
          <MessageSquarePlusIcon className="size-4 shrink-0 text-(--hub-fg)" aria-hidden />
          New thread
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => onNewCode?.()}
          className="h-11 gap-3 rounded-xl px-3 text-sm font-medium"
        >
          <CodeXmlIcon className="size-4 shrink-0 text-info" aria-hidden />
          New code session
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function RailPlace({
  id,
  bot,
  current,
  line,
  editor,
  overflowPlace,
  onGo,
}: {
  id: PlaceId
  bot: Bot
  current?: PlaceId
  line?: PlaceLine
  editor?: PlaceEditor
  overflowPlace?: boolean
  onGo?: (p: PlaceId) => void
}) {
  const name = line?.name ?? hubPlace(id).name
  const closing = useClosing()
  const on = !closing && id === current
  const L = line ?? (isHubPlace(id) ? NO_LINES[id] : { line: "" })
  return (
    <button
      data-more-place={overflowPlace ? id : undefined}
      type="button"
      aria-current={on ? "page" : undefined}
      data-edit-place={editor ? id : undefined}
      onPointerDown={(e) => editor?.begin(id, e)}
      onKeyDown={(e) => editor?.key(id, e)}
      onClick={() => (editor ? editor.toggle(id) : onGo?.(id))}
      aria-label={
        editor
          ? `${editor.pinned(id) ? "Unpin" : "Pin"} ${name}`
          : L.line
            ? `${name}: ${L.line}`
            : name
      }
      aria-pressed={editor ? editor.pinned(id) : undefined}
      className={cn(
        "relative flex h-14 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border border-transparent bg-clip-padding text-[11px]",
        !editor && on
          ? "bg-(--hub-soft) font-semibold text-(--hub-fg)"
          : "font-medium text-muted-foreground hover:bg-accent",
        editor && PLACE_WIGGLE,
        editor && placeEditTone(editor.pinned(id)),
        editor?.dragging === id && "opacity-55 ring-2 ring-(--hub)",
        editor?.target === id && "ring-2 ring-(--hub)",
      )}
    >
      <span className="relative">
        <PlaceMark id={id} size={18} bot={bot} />
        {!editor && id !== "chat" && L.ring && (
          <span
            aria-hidden
            data-place-status
            className="absolute -inset-1 rounded-full border-2 border-(--hub)/30 border-t-(--hub) motion-safe:animate-spin motion-safe:[animation-duration:2s]"
          />
        )}
      </span>
      {overflowPlace && <span className="max-w-full truncate px-1">{name}</span>}
      {!editor && (L.dot || L.tone === "danger" || L.tone === "info" || L.tone === "green") && (
        <span
          aria-hidden
          data-place-status
          className={cn(
            "absolute top-2 right-3 size-2 rounded-full",
            L.tone === "danger" ? "bg-destructive" : L.tone === "green" ? "bg-success" : "bg-info",
          )}
        />
      )}
    </button>
  )
}

/** The rail's way to Pinned and the inbox: a button with the inbox's count, and the list beside it. */
function RailInbox(props: SidebarThreadsProps) {
  const [open, setOpen] = useState(false)
  const count = inboxCount(props.rows, props.answers)
  const close = () => setOpen(false)
  return (
    <>
      <button
        type="button"
        aria-label={count ? `Inbox, ${count} new` : "Inbox"}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          "relative grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent",
          open && "bg-accent text-foreground",
        )}
      >
        <InboxIcon aria-hidden className="size-5" />
        <CountBadge count={count} className="absolute -top-0.5 -right-1 ring-sidebar" />
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-label="Close the inbox"
            tabIndex={-1}
            onClick={close}
            className="absolute inset-y-0 left-0 z-20 w-[100vw] cursor-default"
          />
          <div
            role="dialog"
            aria-label="Pinned and inbox"
            onKeyDown={(e) => e.key === "Escape" && close()}
            className="absolute top-3 left-[92px] z-30 max-h-[calc(100%-24px)] w-80 overflow-y-auto overscroll-contain rounded-2xl bg-popover p-2 shadow-xl ring-1 ring-border"
          >
            <SidebarThreads
              {...props}
              onOpen={(t) => {
                close()
                props.onOpen(t)
              }}
              onAnswer={(a) => {
                close()
                props.onAnswer?.(a)
              }}
            />
          </div>
        </>
      )}
    </>
  )
}

/**
 * The tablet's 80 px rail: bot face, pinned shortcuts and More, then account actions.
 */
export function Rail({
  bot,
  editor,
  editingPlaces,
  current,
  lines = NO_LINES,
  places = DEFAULT_SHORTCUTS,
  railMorePlaces,
  railMoreOpen,
  railSurface,
  onGo,
  onEditPlaces,
  editButtonRef,
  overflow,
  face,
  faceLabel,
  onFace,
  faceOpen,
  usage,
  onNewThread,
  onNewCode,
  onSettings,
  onSearch,
  threads,
}: {
  bot: Bot
  /** Pinned and the inbox, behind a button: the rail has no room to list them. */
  threads?: SidebarThreadsProps
  editor?: PlaceEditor
  editingPlaces?: boolean
  current?: PlaceId
  lines?: Partial<Record<PlaceId, PlaceLine>>
  /** The ordered shortcuts. */
  places?: readonly PlaceId[]
  railMorePlaces?: readonly PlaceId[]
  railMoreOpen?: boolean
  railSurface?: React.RefObject<HTMLDivElement | null>
  onGo?: (p: PlaceId) => void
  onEditPlaces?: () => void
  editButtonRef?: React.RefObject<HTMLButtonElement | null>
  overflow?: ReactNode
  /** Drawn in place of the bot's face, as a super agent's joined Coin is. */
  face?: ReactNode
  /** What a press on `face` does, where that isn't opening Roster. */
  faceLabel?: string
  /** Makes the face a button, as the desktop's bot card is: a click opens Roster beside the rail. */
  onFace?: () => void
  faceOpen?: boolean
  usage?: UsageEntry
  onNewThread?: () => void
  onNewCode?: () => void
  onSettings?: () => void
  onSearch?: () => void
}) {
  const showMorePlaces = !!railMorePlaces?.length
  const drawn = face ?? (
    <CoinFace coin={bot} state={faceState(bot)} size={44} label={bot.name} cue={false} />
  )
  const tile = (id: PlaceId, overflowPlace = false) => (
    <RailPlace
      key={id}
      id={id}
      bot={bot}
      current={current}
      line={lines[id]}
      editor={editor}
      overflowPlace={overflowPlace}
      onGo={onGo}
    />
  )
  return (
    <nav
      aria-label="Places"
      className="relative flex h-full w-20 flex-col items-center gap-2 border-r border-border bg-sidebar py-3"
    >
      {onFace ? (
        <button
          type="button"
          aria-haspopup={faceLabel ? undefined : "dialog"}
          aria-expanded={faceLabel ? undefined : !!faceOpen}
          aria-label={faceLabel ?? `${bot.name}. Switch bots`}
          onClick={onFace}
          className={cn(
            "mb-2 grid size-12 place-items-center rounded-full",
            faceOpen && "ring-2 ring-(--hub)",
          )}
        >
          {drawn}
        </button>
      ) : (
        <span className="mb-2">{drawn}</span>
      )}
      {threads && <RailInbox {...threads} />}
      <div
        ref={railSurface}
        role="group"
        aria-label="Sidebar places"
        className="flex min-h-0 w-full flex-1 flex-col items-center gap-0.5"
      >
        <div
          data-places-scroll
          className="flex min-h-0 w-full shrink [scrollbar-width:none] flex-col items-center gap-0.5 overflow-y-auto overscroll-contain [&::-webkit-scrollbar]:hidden"
        >
          {places.map((id) => tile(id))}
          <div
            role={railMoreOpen ? "group" : undefined}
            aria-label={railMoreOpen ? "More destinations" : undefined}
            inert={!showMorePlaces}
            className={cn(
              "relative grid w-full shrink-0 transition-[grid-template-rows] duration-200 motion-reduce:transition-none",
              showMorePlaces ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
            )}
          >
            <div className="min-h-0 overflow-hidden">
              <Presence>
                {showMorePlaces && (
                  <div className="flex flex-col items-center gap-0.5">
                    {railMorePlaces?.map((id) => tile(id, true))}
                  </div>
                )}
              </Presence>
            </div>
          </div>
          {editingPlaces && overflow}
          {editingPlaces && onEditPlaces && (
            <button
              type="button"
              aria-label="Done"
              onClick={onEditPlaces}
              className="grid h-14 w-16 shrink-0 place-items-center rounded-2xl bg-(--hub-soft) text-(--hub-fg)"
            >
              <CheckIcon className="size-5" aria-hidden />
              <span className="sr-only">Done</span>
            </button>
          )}
        </div>
        {!editingPlaces && overflow}
      </div>
      {/* Edit places, Search, New, Usage and Settings stay below the scrollable shortcuts. */}
      <div className="mt-auto flex shrink-0 flex-col items-center gap-1">
        {!editingPlaces && onEditPlaces && (
          <button
            type="button"
            aria-label="Edit places"
            ref={editButtonRef}
            onClick={onEditPlaces}
            className="grid size-11 place-items-center rounded-full text-muted-foreground hover:bg-accent"
          >
            <SlidersHorizontalIcon className="size-5" aria-hidden />
          </button>
        )}
        {!editingPlaces && <SearchGhost onClick={onSearch} iconClassName="size-5" />}
        <NewChatButton onNewThread={onNewThread} onNewCode={onNewCode} />
        {usage && <UsageButton {...usage} />}
        <button
          type="button"
          aria-label="Settings"
          onClick={onSettings}
          className="inline-flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
        >
          <SettingsIcon aria-hidden className="size-5" />
        </button>
      </div>
    </nav>
  )
}
