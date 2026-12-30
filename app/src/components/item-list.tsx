import type { ComponentProps, MouseEventHandler, ReactNode } from "react"
import { BellOffIcon, CheckIcon, ChevronUpIcon, PinIcon } from "lucide-react"
import { Link } from "react-router"

import { Bot } from "@/components/bot"
import { UnreadNews, type MarkerTone } from "@/components/unread-dot"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { ListGroup } from "@/lib/item-groups"
import type { RowTone } from "@/lib/session-work"
import { HOLD_CALLOUT, useHold } from "@/lib/use-hold"
import { cn } from "@/lib/utils"

/**
 * The fold a section heading wears: the `<h2>` and the one trigger inside it — the press that opens
 * and closes the section, its spoken name, and the chevron that says which way it is — so a heading
 * over a list's rows (`GroupHeading`), a project's pull request groups and a library's folders all
 * fold the same way. `children` is what the heading says, which each caller words for its own
 * section: the fold scaffolding is the shared part, not the words.
 *
 * `sticky` pins the heading under the screen's own header while its section scrolls: the header
 * publishes its height as `--list-header-h` on the list's scroll container, and the heading stops
 * beneath it. `chevron` and the two class props are for a section whose heading is arranged as
 * something else than small muted text — a library folder is a row with a mark and two lines.
 */
export function SectionHeading({
  children,
  fold,
  sticky,
  name,
  headingClassName,
  triggerClassName,
  chevron: Chevron = ChevronUpIcon,
  chevronClassName = "size-4 rotate-180 transition-transform group-data-panel-open:rotate-0 motion-reduce:transition-none",
}: {
  children: ReactNode
  /** Drawn as the trigger of the collapsible section around it, with the chevron a fold wears. */
  fold?: boolean
  sticky?: boolean
  /** What the fold's trigger is called where a screen reader speaks it. */
  name?: string
  /** The `<h2>`'s own arrangement. */
  headingClassName?: string
  /** The trigger's own arrangement: the press, its spacing, and how its mark and words sit. */
  triggerClassName?: string
  chevron?: typeof ChevronUpIcon
  chevronClassName?: string
}) {
  const stickyClass = sticky ? "sticky z-[5] bg-background top-[var(--list-header-h)]" : ""
  if (!fold) return <h2 className={cn(headingClassName, stickyClass)}>{children}</h2>
  return (
    <h2 className={cn(headingClassName, stickyClass)}>
      <CollapsibleTrigger aria-label={name} className={triggerClassName}>
        {children}
        <Chevron className={chevronClassName} />
      </CollapsibleTrigger>
    </h2>
  )
}

/**
 * A group's heading: its name, the count beside it, and the word for what the group's whole set is —
 * drawn by `ItemGroup` over a list of rows, and by a screen whose group is not a list of rows at all
 * (the one Routines screen's per-bot sections), so both wear the same heading.
 *
 * `count` is the count as its caller draws it — a number, or the words a caller writes ("2
 * routines"): `null` draws no pill at all — a heading over a set nobody has answered for makes no
 * claim about how many it holds.
 *
 * `fold` draws the heading as the trigger of the collapsible group around it, with the chevron a fold
 * wears. `sticky` pins the heading under the screen's own header while the group scrolls (Code's
 * four): the header publishes its height as `--list-header-h` on the list's scroll container, and the
 * heading stops beneath it.
 */
export function GroupHeading({
  label,
  count = null,
  fold,
  sticky,
  groupKey,
  name,
}: {
  label: string
  /** The count as its caller words it; `null` for no pill. */
  count?: ReactNode
  /** Drawn as the trigger of the collapsible group around it. */
  fold?: boolean
  sticky?: boolean
  /** The group's kind, whose `waiting` count is drawn in the warning tone. */
  groupKey?: ListGroup["key"]
  /**
   * What the fold's trigger is called where a screen reader speaks it. The visible heading is
   * several spans with no space between them, so a caller with more than a label and a count names
   * the trigger itself, with separators; left out, the trigger is spoken as its visible words.
   */
  name?: string
}) {
  const heading = (
    <>
      {label}
      {count !== null && (
        <span
          className={cn(
            "rounded-full px-1.5 text-xs leading-5 font-semibold tabular-nums",
            groupKey === "waiting" ? TONES.warning : TONES.muted,
          )}
        >
          {count}
        </span>
      )}
    </>
  )
  if (!fold)
    return (
      <SectionHeading
        sticky={sticky}
        headingClassName="flex min-h-8 items-center gap-2 px-1 text-sm font-medium text-muted-foreground"
      >
        {heading}
      </SectionHeading>
    )
  return (
    <SectionHeading
      fold
      sticky={sticky}
      name={name}
      headingClassName="flex"
      triggerClassName="group -mx-1 flex min-h-11 w-full items-center gap-2 rounded-xl px-2 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      // The fold's chevron stands at the row's end, where a reader looks for it, rather than trailing
      // the heading's last word: the whole row is the press, so the row's edge is where its control
      // belongs, the way a list's own rows carry theirs.
      chevronClassName="ml-auto size-4 shrink-0 rotate-180 transition-transform group-data-panel-open:rotate-0 motion-reduce:transition-none"
    >
      {heading}
    </SectionHeading>
  )
}

/**
 * A titled group of rows with its count; a `folded` group starts closed. The heading is `GroupHeading`
 * and the rows are its `<ul>`, so a screen whose group is not rows can draw the heading alone.
 *
 * `listSlot` names the `<ul>` for a screen whose rows are read without the heading — a list that
 * draws its heading only where it divides something — so a reader of the DOM finds the rows at every
 * width.
 */
export function ItemGroup({
  group,
  sticky,
  listSlot,
  footer,
  children,
}: {
  group: ListGroup
  sticky?: boolean
  /** The `data-slot` the `<ul>` wears, where a screen's rows are read apart from its heading. */
  listSlot?: string
  /**
   * What the group draws after its rows — a list's next-page control. It stands inside the fold, so
   * a section put away puts its control away with it, and never inside the `<ul>`, so a reader of
   * the rows counts rows.
   */
  footer?: ReactNode
  children: ReactNode
}) {
  const heading = (
    <GroupHeading
      label={group.label}
      groupKey={group.key}
      count={group.items.length}
      sticky={sticky}
      fold={group.folded}
    />
  )
  const list = <RowList data-slot={listSlot}>{children}</RowList>
  const body = footer ? (
    <>
      {list}
      {footer}
    </>
  ) : (
    list
  )
  if (!group.folded)
    return (
      <section className="flex flex-col gap-1" aria-label={group.label}>
        {heading}
        {body}
      </section>
    )
  return (
    <Collapsible
      defaultOpen={false}
      render={<section className="flex flex-col gap-1" aria-label={group.label} />}
    >
      {heading}
      <CollapsibleContent>{body}</CollapsibleContent>
    </Collapsible>
  )
}

/** A row's status line, trimmed: the words a row says about itself, in the one place they are cut. */
export function rowLine(text: string | undefined) {
  return text ? <span className="truncate">{text}</span> : undefined
}

/** The icon's three tones, whichever list picks them. */
const TONES: Record<RowTone, string> = {
  warning: "bg-warning/15 text-warning",
  success: "bg-primary/10 text-primary",
  muted: "bg-muted text-muted-foreground",
  merged: "bg-merged/15 text-merged",
  destructive: "bg-destructive/15 text-destructive",
}

/**
 * A row's leading mark: the 40px disc that says what the row is, and the bot whose row it is on that
 * disc's corner.
 *
 * `className` is the row's business rather than the mark's: a screen row aligns its body from the
 * top and nudges the disc onto the title's line, while a row that centres its body passes nothing.
 */
export type RowMarkProps = {
  /** The glyph the disc carries, where the row's mark is one; a row with a `lead` or an `avatar` needs none. */
  icon?: ReactNode
  /** A mark of its own in the icon's place, for a row that is more than one thing (a room's members). */
  avatar?: ReactNode
  /**
   * The icon's colour, when the list picks it per row (Code: warning for what waits, success for
   * done or healthy, muted for at rest).
   */
  tone?: RowTone
  /**
   * The bot whose face stands on the corner, whatever the disc is showing: the corner is what says
   * whose a row is, so a list that draws rows of many bots hands it one, and a row with none — a
   * room, whose mark is already its members — has no corner face.
   */
  botId?: string
  /**
   * The name the corner's face announces, where the row knows the bot it stands for: the bot's own
   * name rather than its character's.
   */
  botName?: string
  /**
   * Whether the row's corner carries the pick, while its list is selecting and the row is one of the
   * picks: the corner where a bot's face stands fills with the app's ink and a tick instead. A row
   * that is not picked wears nothing there — a list in selection mode marks what is picked, not what
   * could be.
   */
  pick?: boolean
  className?: string
}

export function RowMark({ icon, avatar, tone, botId, botName, pick, className }: RowMarkProps) {
  return (
    /*
      The mark's column is the icon disc's own height, and whatever stands in it is centred on that
      column's axis. A row with a disc fills it; a row whose mark is the members' pictures — a room's
      cluster — fills the same square, so every row's words start on one line (ADR 0216).
    */
    <span data-slot="row-mark" className={cn("flex h-10 shrink-0 items-center", className)}>
      <span className="relative">
        {avatar ?? (
          <span
            className={cn(
              "flex size-10 items-center justify-center rounded-full [&_svg]:size-5",
              tone ? TONES[tone] : TONES.success,
            )}
          >
            {icon}
          </span>
        )}
        {pick ? (
          <span
            data-slot="pick-mark"
            data-picked=""
            aria-hidden
            className="absolute -right-1 -bottom-1 flex size-4.5 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-background"
          >
            <CheckIcon className="size-2.5" strokeWidth={3} />
          </span>
        ) : (
          botId && (
            <span className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center overflow-hidden rounded-full bg-background ring-2 ring-background">
              <Bot id={botId} label={botName} className="size-[85%]" />
            </span>
          )
        )}
      </span>
    </span>
  )
}

/**
 * A tree row's pick, standing in place of the row's own glyph: the circle that row fills with a tick
 * once it is picked, at the measure that row's marks are drawn at. A row that is not picked keeps its
 * glyph — a list in selection mode marks what is picked, not what could be.
 */
function PickMark({ mark }: { mark: "glyph" | "disc" }) {
  const glyph = mark === "glyph"
  return (
    <span
      data-slot="pick-mark"
      data-picked=""
      aria-hidden
      className={cn(
        "flex items-center justify-center rounded-full bg-primary text-primary-foreground",
        glyph ? "size-4" : "size-10",
      )}
    >
      <CheckIcon className={glyph ? "size-2.5" : "size-5"} strokeWidth={3} />
    </span>
  )
}

/**
 * A row whose mark is not one glyph — a room, wearing its members' pictures — hands it over as
 * `avatar`, which stands in the icon's place with no disc behind it: a cluster of four faces is wider
 * than the icon's circle, and the cluster is the app's own mark for a room wherever it is drawn
 * (ADR 0126).
 */
/**
 * The box a row stands in: the bleed that makes its press reach the list's gutters, the height its
 * mark and two lines make, and its padding. A row that is still being read draws the same box, so
 * nothing shifts when the rows land.
 *
 * The row keeps 2px of the 64px pitch outside its press, and `ROW_LIST` stands it back between rows
 * (ADR 0247).
 */
export const ROW_BOX = "-mx-2 flex min-h-15.5 w-[calc(100%+1rem)] items-start gap-3 px-2 py-2.75"

/**
 * A column of rows, 2px apart so two shaded rows — the open one and a hovered one, or two picks —
 * never meet.
 */
export const ROW_LIST = "flex flex-col gap-0.5"

/** A list of rows: the `<ul>` that stands them `ROW_LIST` apart, so no list is drawn without the gap. */
export function RowList({
  className,
  ...rest
}: Omit<ComponentProps<"ul">, "className"> & { className?: string }) {
  return <ul className={cn(ROW_LIST, className)} {...rest} />
}

export function ItemRow({
  icon,
  avatar,
  tone,
  unread,
  pinned,
  muted,
  botId,
  botName,
  title,
  label,
  badge,
  when,
  line,
  warn,
  children,
  selected,
  unreadTone,
  lead,
  center,
  tight,
  endColumn,
  disabled,
  onOpen,
  link,
  selecting,
  picked,
  onPick,
  onHold,
  pickSize = "disc",
}: Omit<RowMarkProps, "className"> & {
  /** New activity since this device last rendered the item: the app's dot at the row's end. */
  unread?: boolean
  /**
   * The item is pinned: the pin stands at the row's end, under its time. The dot outranks it, since a
   * row says the loudest thing it has there, and the pin waits until the news is read.
   */
  pinned?: boolean
  /** The item's pushes are muted: the bell stands with the pin at the row's end, before it. */
  muted?: boolean
  title: string
  /** The button's own name where the words inside it do not say what pressing it does. */
  label?: string
  /** A mark beside the title, for what the row is rather than what it's doing. */
  badge?: ReactNode
  when?: string
  line?: ReactNode
  /** The status line reads as a warning (a failed step). */
  warn?: boolean
  children?: ReactNode
  selected?: boolean
  /**
   * The ink of the row's news dot: the unread blue by default, the warning ink where the row's news
   * is a wait for the reader (a session holding a question) rather than something to catch up on.
   */
  unreadTone?: MarkerTone
  /**
   * A leading mark of the row's own, in place of the icon disc: a tree that draws bare glyphs, or a
   * row whose state is the mark (a loader while it works, the dot while it holds news).
   */
  lead?: ReactNode
  /** Centre the row's body on one line, rather than aligning it from the top (a one-line tree row). */
  center?: boolean
  /** Draw the mark and the words a little closer: half the usual 12px, for a tree whose marks are bare. */
  tight?: boolean
  /**
   * Hold the row's end in the 44px column a fold's chevron wears, centred on it, so a tree's ages and
   * its chevrons stand on one line down the right edge.
   */
  endColumn?: boolean
  /**
   * A row a list draws but cannot pick — a project a start screen may not choose. The button takes
   * no press and the row dims; nothing dims a row a list only reads.
   */
  disabled?: boolean
  onOpen?: () => void
  link?: {
    to: string
    /** Whether the press takes the place of an item already beside the list, rather than stepping onto it. */
    replace?: boolean
    state?: unknown
    /** What the press does besides navigate: a flow's own open, noted by the screen that owns it. */
    onClick?: MouseEventHandler<HTMLAnchorElement>
  }
  /**
   * The list is in selection mode: the row draws the selection mark in place of its own and its press
   * toggles the pick rather than opening it — a row that is selecting never navigates.
   */
  selecting?: boolean
  /** Whether the row is one of the picks, while the list is selecting. */
  picked?: boolean
  /** What the press does while selecting: the list toggles this row. */
  onPick?: () => void
  /**
   * A finger held on the row starts a selection with this row picked. A hold never navigates: the
   * press it ends in is swallowed, so a held row is opened by the tap that follows it.
   */
  onHold?: () => void
  /**
   * The measure the pick takes while the list is selecting: a tree whose marks are bare glyphs keeps a
   * glyph's 16px, and a list whose rows wear a disc or a bot's picture takes a disc their own 40px.
   */
  pickSize?: "glyph" | "disc"
}) {
  const className = cn(
    ROW_BOX,
    "rounded-2xl text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring",
    center && "items-center",
    tight && "gap-1.5",
    selected && "bg-muted hover:bg-muted",
    // A picked row wears the app's own ink at a tenth, so a pick reads down a list without shouting
    // over the row it is on — and it outranks the current row's shade, since a selection is what the
    // screen is about while one stands.
    picked && "bg-primary/10 hover:bg-primary/10",
    disabled && "opacity-60 disabled:hover:bg-transparent",
    selecting && "cursor-default",
    // Held off for as long as the row can be held, selecting or not: the hold that opens a selection
    // redraws this row as a pick under a finger that is still down, and a pick without the class is
    // text the phone's own long press goes on to select.
    onHold && HOLD_CALLOUT,
  )
  // A held finger starts a selection with this row picked. The rule stays armed while the list is
  // selecting too: the click a hold ends in arrives *after* the row has become a pick, and it is the
  // hold that has to swallow it — a press disarmed by the very selection it started would hand that
  // click to the pick and toggle the row straight back off.
  const hold = useHold(() => onHold?.(), { enabled: Boolean(onHold), guardText: true })
  // Where the pick is drawn, while the list is selecting: a tree's bare glyph is too small to carry a
  // corner, so the pick stands in its place at its own measure; a row with a disc big enough for a
  // bot's face carries the pick in that corner instead, and the icon the row is stays where it is.
  const cornerPick = pickSize === "disc" && !lead
  const body = (
    <>
      {selecting && picked && !cornerPick ? (
        // The mark's column is the same 40px the row's own mark stands in, so the title does not move
        // out from under the finger that picked the row.
        <span
          className={cn("flex h-10 w-10 shrink-0 items-center justify-center", !center && "mt-0.5")}
        >
          <PickMark mark={pickSize} />
        </span>
      ) : (
        (lead ?? (
          <RowMark
            className="mt-0.5"
            icon={icon}
            avatar={avatar}
            tone={tone}
            botId={botId}
            botName={botName}
            pick={Boolean(selecting && picked && cornerPick)}
          />
        ))
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
          {badge}
        </span>
        {line && (
          <span
            data-slot="row-line"
            className={cn(
              "flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground",
              warn && "text-warning",
            )}
          >
            {line}
          </span>
        )}
        {children}
      </span>
      {/* The row's end, in two parts: how long since it was last busy, and under it the one mark the
          row has to stand there — the dot that says something landed since this device read it, or
          the pin, which gives way to it. Each part takes the height of the line it stands beside, so
          the mark is centred on the row's subtext however the two are worded. */}
      {(when || unread || muted || pinned) && (
        <span
          data-slot="row-end"
          className={cn(
            "grid shrink-0 justify-items-end",
            endColumn && "w-11 justify-items-center",
          )}
        >
          {when && (
            <span
              data-slot="row-when"
              className={cn(
                "h-6 text-xs leading-6",
                unread ? "text-info" : "text-muted-foreground",
              )}
            >
              {when}
            </span>
          )}
          {(unread || muted || pinned) && (
            <span
              data-slot="row-marks"
              className="flex h-5 items-center justify-end gap-1.5 text-muted-foreground"
            >
              {unread && (
                <span data-slot="row-unread" className="flex items-center">
                  <UnreadNews tone={unreadTone} />
                </span>
              )}
              {muted && (
                <span data-slot="row-muted" className="flex items-center">
                  <BellOffIcon className="size-3.5" aria-label="Muted" />
                </span>
              )}
              {pinned && !unread && (
                <span data-slot="row-pinned" className="flex items-center">
                  <PinIcon className="size-3.5" aria-label="Pinned" />
                </span>
              )}
            </span>
          )}
        </span>
      )}
    </>
  )
  // A row that is selecting is a pick and nothing else: it never walks the link it was handed, so
  // the list's press cannot open a row out from under the selection being assembled.
  if (selecting)
    return (
      <button
        type="button"
        data-slot="row-pick"
        data-list-row
        onClick={onPick}
        aria-pressed={Boolean(picked)}
        aria-label={label}
        className={className}
        {...hold}
      >
        {body}
      </button>
    )
  if (link)
    return (
      <Link
        to={link.to}
        replace={link.replace}
        state={link.state}
        onClick={link.onClick}
        aria-current={selected ? "page" : undefined}
        data-list-row
        className={className}
        {...hold}
      >
        {body}
      </Link>
    )
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={disabled}
      aria-label={label}
      aria-current={selected || undefined}
      data-list-row
      className={className}
      {...hold}
    >
      {body}
    </button>
  )
}

import { SearchField } from "@/components/search-field"

/** The search field at the top of a list. */
export function ItemSearch({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (value: string) => void
  label: string
}) {
  return <SearchField value={value} onChange={onChange} label={label} />
}
