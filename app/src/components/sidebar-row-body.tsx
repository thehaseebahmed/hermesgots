/**
 * What a sidebar row shows in either state, so the resting sidebar's rows and the mode's cannot
 * drift apart: one label, one pill, one mark. A resting row wraps it in the link that makes it a
 * destination; the mode wraps it in a row that goes nowhere.
 *
 * Its own file because both draw it: held in the mode's file, the resting sidebar's rows changed
 * whenever the mode did.
 */
import type { ReactNode } from "react"
import {
  AudioLinesIcon,
  CalendarDaysIcon,
  CodeXmlIcon,
  FolderKanbanIcon,
  FrameIcon,
  HouseIcon,
  MessagesSquareIcon,
  RotateCcwClockIcon,
  TelescopeIcon,
} from "lucide-react"

import { CanvasMark } from "@/components/canvas-mark"
import {
  UnreadDot,
  UnreadNews,
  NEW_ACTIVITY,
  wearsDot,
  type MarkerTone,
  type SidebarNews,
} from "@/components/unread-dot"
import { LabLabel } from "@/components/lab-badge"
import { MODE_REVEAL } from "@/lib/motion"
import type { SidebarFeatureId, SidebarLayoutRow, SidebarPin } from "@/lib/sidebar-layout"
import { cn } from "@/lib/utils"

/**
 * Each feature's mark, by the id the table files it under. Typed by those ids, so a feature added to
 * the table without an icon here fails `pnpm typecheck` rather than drawing a row with no mark.
 */
const FEATURE_ICONS: Record<SidebarFeatureId, typeof FolderKanbanIcon> = {
  home: HouseIcon,
  projects: FolderKanbanIcon,
  chat: MessagesSquareIcon,
  code: CodeXmlIcon,
  routines: RotateCcwClockIcon,
  canvas: FrameIcon,
  research: TelescopeIcon,
  meetings: AudioLinesIcon,
  charm: CalendarDaysIcon,
}

/**
 * The narrow column the mode's rows start with: 12px of it — a hairline, since a column is only a
 * place for the grip to stand and a mark does not want the room — down the row's whole height.
 *
 * Only the mode has one. At rest the column is not drawn at all, so the sidebar keeps exactly the
 * spacing it shipped with; `open` tweens it in from zero when the mode opens and back to zero when it
 * closes. That tween is what makes the mode's arrival seamless: at zero the column costs nothing —
 * its width is 0 and its negative margin cancels the row's gap — so the row's mark sits exactly where
 * the resting row's does, and a row remounted at either end of the transition looks unchanged
 * (transitions.dev's card resize, on the app's own curve).
 *
 * `touch-action: none` is this column's alone, and only while the grip stands at full width: a finger
 * here starts a drag, while a finger anywhere else on the row still scrolls the list and swipes the
 * drawer.
 */
export function RowGutter({
  open = false,
  children,
}: {
  /** Full width, or closed: the row reads the same at zero as it does at rest. */
  open?: boolean
  children?: ReactNode
}) {
  return (
    <span
      data-sidebar-gutter=""
      data-open={open ? "" : undefined}
      className={cn(
        "flex shrink-0 items-center justify-center self-stretch overflow-hidden",
        "transition-[width,margin]",
        MODE_REVEAL,
        // At zero the column is a hairline of nothing, and the gap beside it is paid back so the mark
        // does not stand 8px in on a row that is not being arranged.
        open ? "w-3" : "-mr-2 w-0",
        open && "touch-none",
      )}
    >
      {children}
    </span>
  )
}

type RowPlacement = "end" | "rail"

/**
 * How a row is drawn: its icon alone on the rail, its whole row in the open sidebar, or its whole
 * row in the rail's peek — which is a picture of the rail's own row, so it claims none of the row's
 * identity (`data-sidebar-row`, the current page) a second time.
 */
export type RowForm = "icon" | "row" | "peek"

function SidebarRowMark({
  id,
  placement,
  unread,
  tone,
}: {
  id: SidebarFeatureId
  placement: RowPlacement
  unread: boolean
  /** The ink the mark is drawn in, where the row's news is a failure rather than news. */
  tone?: MarkerTone
}) {
  const Icon = FEATURE_ICONS[id]
  // The mark is the row's first element, as it always was. On the rail the link's own name says the
  // news it carries (`newsName`), and an `aria-label` overrides what the inside words would say, so
  // no span here is repeated: the dot is decoration beside a name already spoken.
  const mark = <Icon className="size-5 text-muted-foreground" />
  if (!(unread && placement === "rail")) return mark
  return (
    <span className="relative flex shrink-0">
      {mark}
      <UnreadDot tone={tone} className="absolute -top-0.5 -right-0.5 ring-2 ring-sidebar" />
    </span>
  )
}

/**
 * A feature row's name: its label, with the pill a lab feature's name wears. The pill stays in the
 * mode too, beside the grip and the eye: the reader is arranging the same features the resting list
 * draws, and the mark is part of the feature's name.
 */
function SidebarRowName({ label, lab }: { label: string; lab: boolean }) {
  if (lab) return <LabLabel fill>{label}</LabLabel>
  return <span className="min-w-0 flex-1 truncate">{label}</span>
}

function SidebarRowEnd({
  unread,
  placement,
  words = NEW_ACTIVITY,
  tone,
}: {
  unread: boolean
  placement: RowPlacement
  /** What the mark says in words: the generic news, or a state the row names itself. */
  words?: string
  /** The ink it is drawn in, where the row's mark is a failure rather than news. */
  tone?: MarkerTone
}) {
  if (!unread || placement === "rail") return null
  return <UnreadNews words={words} tone={tone} className="ml-auto" />
}

/**
 * A row's three parts, so the resting sidebar's rows and the mode's cannot drift apart: a leading
 * mark, the name, and the trailing slot a row's news stands in — or, for a canvas's own row, its
 * mark and title. A resting row wraps it in the link that makes it a destination; the mode wraps it
 * in a row that goes nowhere.
 *
 * Its own file because both draw it: held in the mode's file, the resting sidebar's rows changed
 * whenever the mode did.
 */
export function SidebarRowBody<Pin extends SidebarPin>({
  row,
  form = "row",
  news,
}: {
  row: SidebarLayoutRow<Pin>
  /** The form the caller draws it in: the rail draws no name, and the peek no mark. */
  form?: RowForm
  /**
   * What this row has to report, worn as the same dot an unread chat's row does. Only the row a
   * caller has news for passes it, so a feature that has none draws nothing new.
   */
  news?: SidebarNews
}) {
  if (row.kind === "pin")
    // A pin is a canvas, and a canvas's row is its own: it draws the canvas's mark and title, and
    // no pill.
    return (
      <>
        {form !== "peek" && <CanvasMark mark={row.pin.mark} />}
        {form !== "icon" && <span className="min-w-0 flex-1 truncate">{row.label}</span>}
      </>
    )
  const placement: RowPlacement = form === "icon" ? "rail" : "end"
  const unread = wearsDot(news)
  return (
    <>
      {/* The peek stands beside the rail's own row, so the mark it would repeat is already there. */}
      {form !== "peek" && (
        <SidebarRowMark id={row.id} placement={placement} unread={unread} tone={news?.tone} />
      )}
      {form !== "icon" && <SidebarRowName label={row.label} lab={row.lab} />}
      <SidebarRowEnd unread={unread} placement={placement} words={news?.words} tone={news?.tone} />
    </>
  )
}
