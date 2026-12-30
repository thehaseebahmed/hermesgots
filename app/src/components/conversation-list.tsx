import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { Link, NavLink, type NavLinkProps } from "react-router"
import {
  CheckIcon,
  ChevronRightIcon,
  ListChecksIcon,
  MessageCircleQuestionMarkIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  ShieldAlertIcon,
  SlidersHorizontalIcon,
  TriangleAlertIcon,
  UserIcon,
} from "lucide-react"

import { AccountPicture } from "@/components/account-picture"
import { ROW_LIST, RowList, RowMark } from "@/components/item-list"
import { RailPeek, RailPeekGroup } from "@/components/rail-peek"
import { SidebarEdit } from "@/components/sidebar-edit"
import { SidebarRowBody, type RowForm } from "@/components/sidebar-row-body"
import { newsName, newsOf, spokenNews, wearsDot, type SidebarNews } from "@/components/unread-dot"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { closeCanvas, useCanvasOpened } from "@/lib/canvas-open"
import { updateCanvas, usePinnedCanvases, type Canvas } from "@/lib/canvases"
import { useChatsUnread } from "@/lib/chat-rows"
import { useCharmEnabled, usePairedCharm } from "@/lib/charm"
import { useCodeUnread } from "@/lib/code"
import { useMeetingsEnabled, useMeetingsUnread } from "@/lib/meetings"
import { MODE_MS } from "@/lib/motion"
import { plainPress, pressOpeningRoot, useNav } from "@/lib/nav"
import { useResearchUnread } from "@/lib/research"
import { ROUTINE_FAILING, useRoutineDot } from "@/lib/routine-dot"
import { useListScreensHidden } from "@/lib/use-list-screens-hidden"
import {
  DEFAULT_SIDEBAR_LAYOUT,
  move,
  moveTo,
  sidebarPlacement,
  sidebarRows,
  withHidden,
  type SidebarSwitch,
  type SidebarLayoutRow,
  type SidebarPinRow,
} from "@/lib/sidebar-layout"
import { useSidebarLayout } from "@/lib/sidebar"
import { useSyncState } from "@/lib/sync"
import { cn } from "@/lib/utils"
import {
  reasonText,
  useWaitingSessions,
  type WaitingReason,
  type WaitingSession,
} from "@/lib/waiting"

/** The rule a section draws above itself, shared so two sections cannot draw two hairlines. */
const SECTION_RULE = "mx-1 my-3 data-horizontal:w-auto"

const rowClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    "flex min-h-11 items-center gap-2 rounded-2xl px-3 text-sm transition-colors hover:bg-muted",
    isActive && "bg-muted font-medium",
  )

const railClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    "flex size-11 shrink-0 items-center justify-center rounded-2xl transition-colors hover:bg-muted",
    isActive && "bg-muted font-medium",
  )

/**
 * A row's own box in the form it is drawn in: the rail's 44px square, the open list's row, or the
 * peek's row — which is never drawn as the current page, since the item it stands beside already is.
 */
const formClass = (form: RowForm, state: { isActive: boolean }, extra?: string) =>
  form === "icon"
    ? railClass(state)
    : cn(rowClass({ isActive: form === "row" && state.isActive }), extra)

type PinRow = SidebarPinRow<Canvas>

/**
 * A sidebar destination: top-level, so it opens as the only entry and back leaves the app.
 */
function RootLink({
  to,
  onClick,
  ...props
}: NavLinkProps & { to: string } & Record<`data-${string}`, string | undefined>) {
  const { root } = useNav()
  return <NavLink to={to} replace onClick={pressOpeningRoot(root, to, onClick)} {...props} />
}

const REASON_ICONS: Record<WaitingReason["kind"], typeof ListChecksIcon> = {
  question: MessageCircleQuestionMarkIcon,
  approval: ShieldAlertIcon,
  plan: ListChecksIcon,
  stalled: TriangleAlertIcon,
}

/**
 * One feature row of the sidebar's list, drawn from the table (`lib/sidebar-layout.ts`). A pin's own
 * body is `CanvasRow`, since a pin is marked by the tab that opened it and not by its address.
 */
function SidebarRow({
  row,
  form,
  onNavigate,
  news,
}: {
  row: Exclude<SidebarLayoutRow<Canvas>, PinRow>
  form: RowForm
  onNavigate?: () => void
  /**
   * What this row reports, worn on its mark. Chat, Code, Research and Meetings carry news; Routines
   * carries a state (ADR 0201), which is the same dot spoken in its own words.
   */
  news?: SidebarNews
}) {
  const collapsed = form === "icon"
  return (
    <RootLink
      to={row.address}
      end={row.end}
      onClick={onNavigate}
      aria-current={form === "peek" ? false : undefined}
      // On the rail the label is the row's whole name, so a row's news rides it (`newsName`).
      aria-label={
        collapsed ? (wearsDot(news) ? newsName(row.label, spokenNews(news)) : row.label) : undefined
      }
      data-sidebar-row={form === "peek" ? undefined : row.id}
      data-list-row
      className={(state) => formClass(form, state)}
    >
      <SidebarRowBody row={row} form={form} news={news} />
    </RootLink>
  )
}

/**
 * A pinned canvas's row. No `NavLink`: the canvas this tab opened marks it, not the address
 * (`lib/canvas-open.ts`, ADR 0151).
 */
function CanvasRow({
  row,
  form,
  opened,
  onNavigate,
}: {
  row: PinRow
  form: RowForm
  /** This tab opened the canvas (`useCanvasOpened`), read once for both of the pin's forms. */
  opened: boolean
  onNavigate?: () => void
}) {
  const { root } = useNav()
  const collapsed = form === "icon"
  const peek = form === "peek"
  return (
    <Link
      to={row.address}
      replace
      onClick={pressOpeningRoot(root, row.address, (event) => {
        onNavigate?.()
        // A row's press is a way onto the canvas like any other and no open, so the mark the flow
        // wrote goes with it (ADR 0151) — a press meant for a new tab leaves this tab as it was.
        if (plainPress(event)) closeCanvas()
      })}
      aria-label={collapsed ? row.label : undefined}
      aria-current={opened && !peek ? "page" : undefined}
      data-canvas-pinned={peek ? undefined : ""}
      data-sidebar-row={peek ? undefined : row.id}
      data-list-row
      className={formClass(form, { isActive: opened })}
    >
      <SidebarRowBody row={row} form={form} />
    </Link>
  )
}

/** A row in the form the sidebar draws it, peeked on the rail so its icon still says what it is. */
function Peeked({ collapsed, row }: { collapsed: boolean; row: (form: RowForm) => ReactNode }) {
  if (!collapsed) return row("row")
  return <RailPeek peek={() => row("peek")}>{row("icon")}</RailPeek>
}

/** A pinned canvas, its tab's open mark read once for the rail's icon and its peek alike. */
function CanvasPin({
  row,
  collapsed,
  onNavigate,
}: {
  row: PinRow
  collapsed: boolean
  onNavigate?: () => void
}) {
  const opened = useCanvasOpened(row.pin.id)
  return (
    <Peeked
      collapsed={collapsed}
      row={(form) => <CanvasRow row={row} form={form} opened={opened} onNavigate={onNavigate} />}
    />
  )
}

function WaitingRow({
  session: { sessionId, title, reason, project },
  form,
  onNavigate,
}: {
  session: WaitingSession
  form: RowForm
  onNavigate?: () => void
}) {
  const collapsed = form === "icon"
  const Icon = REASON_ICONS[reason.kind]
  return (
    <RootLink
      to={`/c/${sessionId}`}
      onClick={onNavigate}
      aria-current={form === "peek" ? false : undefined}
      aria-label={collapsed ? title : undefined}
      data-list-row
      className={(state) => formClass(form, state, "min-h-14 py-2")}
    >
      {/* The row wears the app's row mark, as Code's rows do, so the same session reads
          the same on both screens. The peek stands beside the rail's own mark. */}
      {form !== "peek" &&
        (collapsed ? (
          <Icon className="size-5 shrink-0 text-warning" />
        ) : (
          <RowMark icon={<Icon />} tone="warning" />
        ))}
      {!collapsed && (
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{title}</span>
          <span className="flex gap-1 text-xs text-muted-foreground">
            <span className="max-w-full shrink-0 truncate">{reasonText(reason)}</span>
            {project && <span className="min-w-0 truncate">· {project}</span>}
          </span>
        </span>
      )}
    </RootLink>
  )
}

/** Sessions of every kind that wait on the user. Hidden when there are none. */
function Waiting({
  onNavigate,
  collapsed = false,
}: {
  onNavigate?: () => void
  collapsed?: boolean
}) {
  const waiting = useWaitingSessions()
  if (!waiting.length) return null

  return (
    <>
      {/* The rule above is the waiting section's own: with no row waiting, the list runs on into
          whatever follows without a line to cross (a Decision). */}
      <Separator className={SECTION_RULE} />
      <nav
        className={ROW_LIST}
        aria-labelledby={collapsed ? undefined : "waiting-heading"}
        aria-label={collapsed ? "Waiting for input" : undefined}
      >
        {!collapsed && (
          <h2
            id="waiting-heading"
            className="flex items-center gap-2 px-3 pt-1 pb-2 text-sm font-medium text-muted-foreground"
          >
            Waiting for input
            <span className="rounded-full bg-warning/15 px-1.5 text-xs leading-5 font-semibold text-warning tabular-nums">
              {waiting.length}
            </span>
          </h2>
        )}
        <RowList className={collapsed ? "items-center" : undefined}>
          {waiting.map((session) => (
            <li key={session.sessionId}>
              <Peeked
                collapsed={collapsed}
                row={(form) => <WaitingRow session={session} form={form} onNavigate={onNavigate} />}
              />
            </li>
          ))}
        </RowList>
      </nav>
    </>
  )
}

/**
 * The sidebar's foot: the signed-in picture at the row icons' size, the person's name over their
 * email, and the chevron into Settings — one strip below the rows, and the picture alone on the rail.
 */
function AccountStrip({ onNavigate, collapsed }: { onNavigate?: () => void; collapsed: boolean }) {
  const { account } = useSyncState()
  const user = account.status === "signed-in" ? account.user : undefined
  const title = user?.name ?? user?.email ?? "Account"
  const subtitle = user?.name
    ? user.email
    : account.status === "signed-out"
      ? "Signed out"
      : undefined

  return (
    <RootLink
      to="/settings"
      onClick={onNavigate}
      aria-label={collapsed ? "Settings" : undefined}
      data-slot={collapsed ? undefined : "account-strip"}
      className={({ isActive }) =>
        formClass(collapsed ? "icon" : "row", { isActive }, collapsed ? undefined : "flex-1")
      }
    >
      <AccountPicture
        accountId={account.status === "signed-in" ? account.accountId : undefined}
        src={user?.pictureUrl}
        className="size-11 shrink-0 rounded-full object-cover ring-1 ring-foreground/10"
        fallback={
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground ring-1 ring-foreground/10">
            <UserIcon className="size-5" />
          </span>
        }
      />
      {!collapsed && (
        <>
          <span className="min-w-0 flex-1">
            <span data-slot="account-title" className="block truncate font-medium">
              {title}
            </span>
            {subtitle && (
              <span
                data-slot="account-subtitle"
                className="block truncate text-xs font-normal text-muted-foreground"
              >
                {subtitle}
              </span>
            )}
          </span>
          <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
        </>
      )}
    </RootLink>
  )
}

/**
 * The app's sidebar: the screens that are places and the sessions waiting on the reader. It draws no
 * bot list or chat list of its own, and no New chat, since a chat is started from the list it belongs
 * to (ADR 0161).
 */
export function ConversationList({
  onNavigate,
  collapsed = false,
  onToggleCollapsed,
}: {
  onNavigate?: () => void
  /** Shrunk to icons. Only the docked sidebar passes it; the phone drawer always shows labels. */
  collapsed?: boolean
  /** Given only by the docked sidebar, so the drawer grows no collapse control of its own. */
  onToggleCollapsed?: () => void
}) {
  const meetings = useMeetingsEnabled()
  // Developer's **Hide Chat, Projects and Code** (`list-screens.ts`): the three list screens' rows go
  // together, and `undefined` until the settings row has been read.
  const screensHidden = useListScreensHidden()
  // The Charm is the charm's own timeline: its row needs a paired charm **and** Developer Settings'
  // Charm switch on, and draws nothing until both have answered. The screen keeps its own refusal
  // for a bot whose host cannot take takes, which is a thing to say and not a row to leave out.
  const charmLinked = usePairedCharm() !== null
  const charmEnabled = useCharmEnabled() === true
  const gates: Record<SidebarSwitch, boolean> = {
    meetings: meetings === true,
    // Drawn only once the settings row has answered that the three are not hidden: a row this switch
    // can take away waits for its answer.
    listScreens: screensHidden === false,
  }
  // Canvas has no switch left anywhere (ADR 0199), so a row naming no switch is always drawn.
  const open = (row: SidebarLayoutRow<Canvas>) => {
    const gate = row.switch === null || gates[row.switch]
    return gate && (row.kind === "pin" || !row.charm || (charmEnabled && charmLinked))
  }
  // The pins are read where the store has not loaded, and again when a canvas changes.
  const pinned = usePinnedCanvases()
  // Every row this build knows, gate or no gate: the rule holds a switched-off row's id in the
  // account's record, so turning the switch back on returns the row where the reader put it. The gate
  // decides what is drawn, never what the record says.
  const known = sidebarRows(pinned)
  const [layout, saveLayout] = useSidebarLayout()
  // One placement a render, and the three answers drawn from it: the rows at rest, the mode's rows and
  // whether the record already reads as today's list — which is what holds the foot's Reset while
  // there is nothing to clear. The gate decides what is drawn, never where a row stands.
  const { resting, mode, atDefault } = sidebarPlacement(known, layout)
  const rows = resting.filter(open)
  const editRows = mode.filter(({ row }) => open(row))
  // The ids the mode draws, in the order it draws them: the list a press moves among, since a row a
  // switch has taken away is no place on screen for the row to be moved past.
  const shown = editRows.map(({ row }) => row.id)

  // The news each main feature's row wears. One badge per feature, read from every item its screen
  // leads to against the item's read point — so a chat, session, mission or meeting opened on any
  // device clears the dot on all of them — and asked where the sidebar is drawn rather than by the
  // row, so one read per feature stands in for one per row the list might draw. Meetings asks nothing
  // at all while its switch is off: no row of this device's leads to a meeting then.
  // Routines is the fifth row, and the one whose dot is a state rather than news (ADR 0201): it is
  // learnt from this device's failing record — the screen's own reads plus the slow jobs-only pass
  // the app shell arms — opening the screen does not clear it, it is drawn in the destructive ink a
  // failure wears rather than the blue an unread chat wears, and its `words` are what it is spoken
  // as on the rail, where another row says only "new activity".
  const news: Partial<Record<string, SidebarNews>> = {
    chat: newsOf(useChatsUnread()),
    code: newsOf(useCodeUnread()),
    research: newsOf(useResearchUnread()),
    meetings: newsOf(useMeetingsUnread(gates.meetings)),
    routines: useRoutineDot()
      ? { dot: true, words: ROUTINE_FAILING, tone: "destructive" }
      : undefined,
  }

  // The mode is this component's own state and never a stored setting: a reload must not land a
  // reader in a mode where a row press navigates nowhere. The switch's ref is what the mode gives the
  // focus back to.
  const [editing, setEditing] = useState(false)
  /**
   * Whether the mode is on its way out. It stays mounted while its column closes, because at zero the
   * column is the resting row's spacing: the list that replaces it lands exactly where the motion
   * left off, so leaving is not a jump. `MODE_MS` is the column's own transition.
   */
  const [leaving, setLeaving] = useState(false)
  const closing = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(closing.current), [])
  const editButton = useRef<HTMLButtonElement>(null)
  // Held as one function for the sidebar's whole life: the mode answers Escape on the document, and a
  // fresh `onLeave` every render would re-register that listener on every one.
  const leaveEdit = useCallback(() => {
    // A second press while the mode is already folding away is the same press: the focus is back on
    // the switch, and the list underneath is not there yet.
    if (closing.current !== undefined) return
    setLeaving(true)
    editButton.current?.focus()
    closing.current = window.setTimeout(() => {
      closing.current = undefined
      setLeaving(false)
      setEditing(false)
    }, MODE_MS)
  }, [])

  const rail = useRef<HTMLDivElement>(null)

  return (
    <div ref={rail} className="flex h-full min-h-0 flex-col">
      <RailPeekGroup rail={rail}>
        <div
          className={cn(
            "flex items-center gap-2 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-2",
            collapsed && "flex-col gap-1 px-2",
          )}
        >
          {!collapsed && (
            <span className="flex-1 pl-1 text-xl font-semibold tracking-tight">Gots</span>
          )}
          {onToggleCollapsed && !editing && (
            <Button
              variant="ghost"
              size="icon-lg"
              className={cn("size-11 rounded-full", collapsed && "text-muted-foreground")}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              // The control is not drawn while the rows are being arranged (below), so there is no
              // mode to leave on the way to the rail: the press is the fold, and nothing else.
              onClick={onToggleCollapsed}
            >
              {collapsed ? <PanelLeftOpenIcon className="size-5" /> : <PanelLeftCloseIcon />}
            </Button>
          )}
          {/* The rail keeps no edit button, so a collapsed sidebar draws none at all. The switch's
            glyph is the mode's too: sliders while the list is a list, a check while it is being
            arranged, so the press that leaves reads as the press that keeps the order. */}
          {!collapsed && (
            <Button
              ref={editButton}
              variant="ghost"
              size="icon-lg"
              className="size-11 rounded-full aria-pressed:bg-muted aria-pressed:text-foreground"
              aria-label={editing ? "Done editing sidebar" : "Edit sidebar"}
              aria-pressed={editing}
              onClick={() => (editing ? leaveEdit() : setEditing(true))}
            >
              {editing ? (
                <CheckIcon className="size-5" />
              ) : (
                <SlidersHorizontalIcon className="size-5" />
              )}
            </Button>
          )}
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          <nav className={cn(ROW_LIST, collapsed && "items-center")} aria-label="Main">
            {editing || leaving ? (
              <SidebarEdit
                rows={editRows}
                open={!leaving}
                atDefault={atDefault}
                onLeave={leaveEdit}
                onSetHidden={(id, hidden) => saveLayout(withHidden(known, layout, id, hidden))}
                // One write per press, through the appearance clock, so the account and a second device
                // arrive at the same order this one draws. The press is placed over the rows the mode
                // draws (`shown`), so it moves the row past the next row the reader can see rather than
                // swapping with one a lab switch took off the screen.
                onMove={(id, direction) => saveLayout(move(id, direction, layout, known, shown))}
                // A drop names the row whose place the reader took, and the index is read off the whole
                // placement rather than off the rows the mode drew: a row a lab switch has taken off the
                // screen still holds its place, so a drop below it lands below it, not one place early.
                onDrop={(id, onto) => {
                  const at = mode.findIndex(({ row }) => row.id === onto)
                  return at === -1 ? Promise.resolve() : saveLayout(moveTo(id, at, layout, known))
                }}
                // A pin is the host's record, not the account's arrangement: the write goes to the
                // canvas's own bot, and its answer folds into the store the sidebar's pins are read from.
                // The layout record is not touched either way. `quiet`, since the row draws the refusal
                // itself: the same sentence in a toast is gone before the reader finds it there.
                onUnpin={(canvasId) => updateCanvas(canvasId, { pinned: false }, { quiet: true })}
                // Reset clears the arrangement and nothing else: the default record, written through
                // the live record's writer so the account carries it as it carries every other edit.
                // A new object rather than `DEFAULT_SIDEBAR_LAYOUT` itself, which is the default
                // settings row's own. No pin is asked about, so no canvas is unpinned.
                onReset={() => saveLayout({ ...DEFAULT_SIDEBAR_LAYOUT })}
              />
            ) : (
              rows.map((row) =>
                row.kind === "pin" ? (
                  <CanvasPin key={row.id} row={row} collapsed={collapsed} onNavigate={onNavigate} />
                ) : (
                  <Peeked
                    key={row.id}
                    collapsed={collapsed}
                    row={(form) => (
                      <SidebarRow
                        row={row}
                        form={form}
                        onNavigate={onNavigate}
                        news={news[row.id]}
                      />
                    )}
                  />
                ),
              )
            )}
          </nav>
          <Waiting onNavigate={onNavigate} collapsed={collapsed} />
        </div>

        <div
          className={cn(
            "flex items-center px-2 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]",
            collapsed && "justify-center",
          )}
        >
          <AccountStrip onNavigate={onNavigate} collapsed={collapsed} />
        </div>
      </RailPeekGroup>
    </div>
  )
}
