import type { ReactNode } from "react"
import { BellOffIcon, MenuIcon } from "lucide-react"

import { BarLineNode } from "@/components/chat/bar-line"
import { useOpenDrawer } from "@/components/drawer-context"
import { LabLabel } from "@/components/lab-badge"
import { Button } from "@/components/ui/button"
import type { BarLine } from "@/lib/bar-line"
import { COLUMN, HEADER_BUTTON } from "@/lib/layout"
import { usePopupSurface } from "@/lib/popup-form"
import { cn } from "@/lib/utils"

/**
 * The app sidebar's door: the drawer, where the sidebar is collapsed behind it. A screen that leads
 * with it passes it as `leading`; the header draws it itself where a caller has no leading control.
 */
export function SidebarButton({ className }: { className?: string }) {
  const openDrawer = useOpenDrawer()
  return (
    <Button
      variant="outline"
      size="icon-lg"
      className={cn(HEADER_BUTTON, "pointer-events-auto shrink-0", className)}
      onClick={openDrawer}
      aria-label="Open conversations"
    >
      <MenuIcon />
    </Button>
  )
}

/**
 * Floating header, read from the left: the drawer button (or `leading`), the picture `head` names (a
 * bot's face, or a project's glyph), then the title with its line under it, both cut with an ellipsis;
 * actions right. The muted mark sits beside the title, in the same middle block.
 * The picture is one 40px box, and only a screen with no list beside it draws one: a list already
 * draws the bot's face, so `head` is the caller's to pass where the bar stands alone, and a caller
 * with a list beside it passes nothing.
 * `heading` draws the title as the screen's `<h1>` rather than a conversation's span, for a screen
 * whose whole page is one thing — a feature's list, a canvas's page, the screen a reader starts
 * something on — while every other caller keeps the span (ADR 0187).
 * `listStep` stands the title at the list's step on a bar that floats: a screen a reader starts
 * something on is its list's item rather than a page one rung down, so its title is the list's size
 * (ADR 0230). A pinned bar that asks for its heading already stands there; a page one rung down — a
 * canvas's, a meeting's — keeps the floating step and passes nothing.
 * `lab` is a lab feature's bar: the Bar itself draws the Labs badge beside the title, so no screen
 * hand-wraps its heading. A screen that is no lab feature passes nothing.
 * `pinned` is the same bar in its other form — see ADR 0140. A screen whose content is a list scrolls
 * its own rows, so its bar cannot float over them: it stands sticky and opaque in that flow, its title
 * is the screen's `<h1>` at the list's step, and `below` holds what the screen pins under the row (the
 * routines page's state chips). The row is the same row either way — the leading control, the title and
 * its line, the actions, every icon control a borderless frosted disc (ADR 0189).
 * `title` takes a node as well as a string, for a screen whose heading is also its way somewhere: the
 * chat list's name is the link to the bot's settings.
 * `onHeadPress` makes the picture a door — the app's one control onto what the picture is of, a bot's
 * profile, which the caller names in `headLabel`. The bar keeps the box, so the door is the bar's one
 * 44px disc with the picture at 40px inside it, overhanging its own gaps by the 2px the target adds on
 * each side so the picture stands where a bar with no door stands it; the picture is not announced a
 * second time under the character's own name. A caller that passes no press keeps the plain 40px
 * picture (ADR 0228).
 * `onTitlePress` makes the whole block — the title and the line under it — one press, for a screen
 * whose title opens something: a thumb on the line, on the space between the lines or beside a short
 * title lands as one on the title does, while the control the caller draws inside stays the one a
 * reader and a keyboard press. The block is also what the thumb is given, so it is 44px tall whatever
 * its two lines come to, with the free space above and below them rather than between. Its background
 * takes 8px of room inside the block and the same 8px is pulled back off its left margin, so the words
 * sit where a bar with no press sits and the line before it keeps its gap (ADR 0228).
 * `className` can pin it in the page's flow instead.
 * `middle` is the row's middle drawn by the caller, for a screen whose bar is not a name but a
 * control — the browser's address, with its refresh inside it (ADR 0228). The caller still passes
 * `title`, which the bar keeps for a screen reader alone, so the screen is still called something;
 * `line` is the title's own and is not drawn beside a control, so such a caller passes none.
 */
export function ChatHeader({
  title,
  middle,
  line,
  head,
  headLabel,
  onHeadPress,
  muted,
  heading = false,
  listStep = false,
  lab = false,
  pinned = false,
  leading,
  leadingDoor = true,
  actions,
  below,
  onTitlePress,
  wide,
  className,
}: {
  title: ReactNode
  /**
   * The row's middle as the caller draws it, in place of the title block: a bar whose middle is a
   * control rather than a name (the browser's address). The title is still moved to where only a
   * screen reader reads it.
   */
  middle?: ReactNode
  /**
   * The picture at the row's start, as a slot the caller fills: a bot's face, a project's glyph. The
   * bar gives it the one 40px box and knows nothing about what it is (ADR 0196). No `head` is a bar
   * with no picture: a list's own bar names what it is of in its title, and a room's and a bot door's
   * draw one only where no list stands beside them.
   */
  head?: ReactNode
  /** What the door of `onHeadPress` says it opens, for a reader who cannot see the picture. */
  headLabel?: string
  /** The press the picture answers, where the picture is a door onto what it is of (ADR 0228). */
  onHeadPress?: () => void
  muted?: boolean
  heading?: boolean
  /** Whether a floating bar stands its title at the list's step (ADR 0230). */
  listStep?: boolean
  /** Whether the screen is a lab feature, whose title carries the Labs badge the Bar draws. */
  lab?: boolean
  pinned?: boolean
  /**
   * The line under the title, as the one rule decided it (ADR 0196, `barLine` in `lib/bar-line.ts`):
   * the words it says or the node a screen draws itself, the kind it is dressed in, whether it is
   * the host-away sentence, and the seed a rotating word is drawn from. A screen hands the object it
   * was answered; it never composes a line of its own.
   */
  line?: BarLine & { seed?: string }
  /** The row's first part: a caller's way back, else the drawer's button where nothing leads back. */
  leading?: ReactNode
  /**
   * Whether the bar falls back to the drawer's door where the caller passes no `leading`. A screen
   * that stands as its own app — a canvas opened from its home-screen shortcut — passes false, so
   * nothing leads out of it but Android's own press.
   */
  leadingDoor?: boolean
  actions?: ReactNode
  /** What a pinned bar holds under its row, inside the same sticky box. */
  below?: ReactNode
  /** The press the whole title block answers, for a title that is a control. */
  onTitlePress?: () => void
  /**
   * Whether the row spans the bar instead of the reading column. A bar whose ends are the browser's
   * own — back at the left corner, its menu at the right, the address between them — is not a title
   * over a column, and a reader's thumb looks for those corners wherever the screen is wide enough
   * (ADR 0228).
   */
  wide?: boolean
  className?: string
}) {
  // The bar takes the surface it stands on: a pop-up is its own ground, so a bar inside one is drawn
  // in the pop-up's fill rather than the page's (ADR 0221).
  const popup = usePopupSurface()
  const mark = muted && (
    <BellOffIcon className="size-3.5 shrink-0 text-muted-foreground" aria-label="Muted" />
  )
  const titleNode = lab ? <LabLabel>{title}</LabLabel> : title
  // The step is the Bar's to decide, and two bars stand at the list's: a pinned one that asks for its
  // heading, and a floating one that asks for the step by `listStep` — the screen a reader starts
  // something on, which is its list's item rather than a page one rung down (ADR 0230). A canvas's
  // page is one rung down: it takes the heading and keeps the floating step.
  const titleClass = cn(
    "min-w-0",
    listStep || (pinned && heading)
      ? "text-xl font-semibold tracking-tight"
      : pinned
        ? "truncate text-base font-semibold tracking-tight"
        : "truncate text-sm font-semibold",
  )

  return (
    <header
      className={cn(
        pinned
          ? cn(
              "sticky top-0 z-10 px-4 pt-[var(--list-header-pt)] pb-3 backdrop-blur",
              popup ? "bg-popover/80" : "bg-background/80",
            )
          : cn(
              // The bar keeps a little of its own background under its row, so the usage ring's
              // lower arc stands on solid fill. The fill reaches 20px up from the bar's foot rather
              // than a share of its height: the bar grows with a phone's notch, which rides in its
              // top padding, and a share would drag the fade back onto the ring there.
              "pointer-events-none absolute inset-x-0 top-0 z-10 bg-gradient-to-b from-[calc(100%_-_1.25rem)] to-transparent px-4 pt-[var(--list-header-pt)] pb-8",
              popup ? "from-popover" : "from-background",
            ),
        className,
      )}
    >
      <div
        data-slot="header-row"
        className={cn(wide ? "w-full" : COLUMN, "flex items-center gap-3")}
      >
        {leading ? (
          <div data-slot="header-leading" className="pointer-events-auto shrink-0">
            {leading}
          </div>
        ) : leadingDoor ? (
          <SidebarButton className="md:hidden" />
        ) : null}
        {head ? (
          onHeadPress ? (
            <button
              type="button"
              data-slot="header-head"
              aria-label={headLabel}
              onClick={onHeadPress}
              className="pointer-events-auto -mx-0.5 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span aria-hidden className="flex size-10 items-center justify-center">
                {head}
              </span>
            </button>
          ) : (
            <span
              data-slot="header-head"
              className="pointer-events-auto flex size-10 shrink-0 items-center justify-center"
            >
              {head}
            </span>
          )
        ) : null}
        {middle ? (
          <>
            {/* The name a screen reader hears, since the row itself is a control. */}
            <h1 data-slot="header-title" className="sr-only">
              {titleNode}
            </h1>
            <div
              data-slot="header-middle"
              className="pointer-events-auto flex min-w-0 flex-1 items-center"
            >
              {middle}
            </div>
          </>
        ) : (
          <div
            data-slot="header-middle"
            className="pointer-events-auto flex min-w-0 flex-1 items-center gap-1.5"
          >
            <div
              className={cn(
                "flex min-w-0 flex-1 flex-col",
                // The block is the press, so it is the thumb's: 44px whatever its two lines come to,
                // with the free space above and below them rather than between, so the line sits as
                // tight under the title as in a head that draws no control at all. The ring lives here,
                // not on the caller's button, so the block can outline a focus the button owns: one
                // tab stop, one ring. Its 8px of room is pulled back off its own margin, so a bar with a
                // press stands its words where one without stands them (ADR 0228).
                onTitlePress &&
                  "-ml-2 min-h-11 cursor-pointer justify-center rounded-lg px-2 hover:bg-muted/60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-inset",
              )}
              onClick={onTitlePress}
            >
              {titleNode &&
                (pinned || heading ? (
                  <h1 data-slot="header-title" className={titleClass}>
                    {titleNode}
                  </h1>
                ) : (
                  <span data-slot="header-title" className={titleClass}>
                    {titleNode}
                  </span>
                ))}
              {line && (
                <span
                  data-slot="header-line"
                  className="flex min-w-0 items-center gap-1.5 text-[11px] leading-tight text-muted-foreground"
                >
                  <BarLineNode
                    words={line.words}
                    kind={line.kind}
                    node={line.node}
                    away={line.away}
                    seed={line.seed ?? ""}
                  />
                </span>
              )}
            </div>
            {mark}
          </div>
        )}
        <div
          data-slot="header-actions"
          className="pointer-events-auto flex shrink-0 items-center gap-2"
        >
          {actions}
        </div>
      </div>
      {pinned && below && <div className={cn(wide ? "w-full" : COLUMN, "pt-3")}>{below}</div>}
    </header>
  )
}
