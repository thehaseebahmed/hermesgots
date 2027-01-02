/** Shared screen frame: a wide rail/sidebar and a scrolling column with its own dock. */
import {
  ArrowLeftIcon,
  ArrowUpIcon,
  MenuIcon,
  SearchIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import type { ReactNode } from "react"

import { openSearch } from "@/lib/search-open"
import { cn } from "@/lib/utils"
import { BOTS, type Bot } from "./bots"
import { ComposerBox, PromptForm } from "./composer"
import { CompactComposerLauncher, type PlaceLauncher } from "./compact-composer-launcher"
import { useDevice } from "./responsive"
import { FloatButton } from "./float-button"
import { FloatingFoot, useHeight } from "./floating-foot"
import { HubScope } from "./hub-scope"
import { PLACE_LINES, type PlaceLine, SIDE_THREADS } from "./menu-data"
import type { PlaceId } from "./places"
import { usePlacesChrome } from "./use-places-chrome"
import { GotsHead, RAIL_NAME } from "./mark"
import { PlacesPushFrame } from "./places-push-frame"
import { SheetFrame } from "./sheets"
import { BotCard, PlaceList, Rail, SidebarFrame } from "./sidebar"
import { CountBadge } from "./status-marks"
import { toneText, type Tone } from "./work-marks"
import type { UsageEntry } from "./usage-parts"
import type { SoundName } from "tonette"

interface FrameProps {
  /** The destination whose shortcut or More item is current. */
  current?: PlaceId
  /** The place this is, for Meetings and Research. */
  place?: PlaceId
  /** A place's own live line over the sidebar's usual ones. */
  placeLines?: Partial<Record<PlaceId, PlaceLine>>
  /** The bot whose screen this is. */
  bot?: Bot
  /** Every bot's work in one, with no bot to switch: the sidebar and rail start at the places. */
  superAgent?: boolean
  /** This screen's own live status lines. */
  lines?: Partial<Record<PlaceId, PlaceLine>>
  /** The Places this screen draws, where a story keeps its own; the sample catalog otherwise. */
  order?: readonly PlaceId[]
  pinCount?: number
  onOrder?: (next: PlaceId[], pinCount: number) => void
  onGo?: (next: PlaceId) => void
  /** Offers Usage before Settings in the sidebar and the rail. */
  usage?: UsageEntry
  /** The box at the screen's foot, under its scrolling content. */
  foot?: ReactNode
  /** Sheets, menus and toasts, drawn over the whole frame. */
  over?: ReactNode
  children: ReactNode
}

export function PageFrame({
  current,
  place,
  placeLines,
  bot = BOTS[0],
  superAgent,
  lines,
  order,
  pinCount,
  onOrder,
  onGo,
  usage,
  foot,
  over,
  children,
}: FrameProps) {
  const device = useDevice()
  const shown = { ...PLACE_LINES, ...placeLines, ...lines }
  const chrome = usePlacesChrome({
    current: current ?? place ?? null,
    lines: superAgent ? { ...shown, chat: { ...shown.chat, name: "Bots" } } : shown,
    order,
    pinCount,
    onOrder,
    onGo,
    scope: bot.id,
  })
  const [footRef, footHeight] = useHeight()
  const column = (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        className="min-h-0 flex-1 overflow-y-auto"
        style={foot ? { paddingBottom: footHeight, scrollPaddingBottom: footHeight } : undefined}
      >
        {children}
      </div>
      {foot && <FloatingFoot ref={footRef}>{foot}</FloatingFoot>}
    </div>
  )
  return (
    <PlacesPushFrame bot={bot} tray={chrome.pushPanel}>
      <HubScope bot={bot} className="relative flex size-full bg-background text-foreground">
        {device === "desktop" && (
          <SidebarFrame usage={usage}>
            <PlaceList
              {...chrome.list}
              onSearch={openSearch}
              head={superAgent ? <GotsHead /> : <BotCard bot={bot} />}
            />
          </SidebarFrame>
        )}
        {device === "tablet" && (
          <Rail
            bot={bot}
            {...chrome.list}
            threads={SIDE_THREADS}
            onSearch={openSearch}
            face={superAgent ? RAIL_NAME : undefined}
            usage={usage}
          />
        )}
        {column}
        {over}
      </HubScope>
    </PlacesPushFrame>
  )
}

/**
 * A phone's top row on these screens: the menu on the left, any title between, and on the right search
 * or, on a page with a search of its own, what the page puts there.
 */
export function PhoneTop({
  search,
  onSearch,
  onMenu,
  count = 0,
  end,
  children,
}: {
  search?: string
  onSearch?: () => void
  /** What waits or is unread, on the menu button's corner. */
  count?: number
  onMenu?: () => void
  /** What stands in search's place; `null` for nothing. */
  end?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex min-h-14 items-center gap-2 pt-2 pb-2">
      <span className="relative inline-flex">
        <FloatButton
          aria-label={count ? `Open the menu. ${count} new` : "Open the menu"}
          onClick={onMenu}
        >
          <MenuIcon />
        </FloatButton>
        <CountBadge count={count} className="pointer-events-none absolute -top-1 -right-1" />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
      {end === undefined ? (
        <FloatButton aria-label={search} onClick={onSearch}>
          <SearchIcon />
        </FloatButton>
      ) : (
        end
      )}
    </div>
  )
}

/**
 * A phone detail page's top bar: Back on the leading edge, the page's title beside it and Search
 * on the trailing edge.
 */
export function PageTopBar({
  onBack,
  backTo,
  onSearch,
  children,
}: {
  onBack?: () => void
  backTo?: string
  onSearch?: () => void
  children?: ReactNode
}) {
  return (
    <div className="flex min-h-14 items-center gap-2">
      <FloatButton aria-label={`Back to ${backTo ?? "Main chat"}`} onClick={onBack}>
        <ArrowLeftIcon />
      </FloatButton>
      <div className="min-w-0 flex-1">{children}</div>
      <FloatButton aria-label="Search" onClick={onSearch}>
        <SearchIcon />
      </FloatButton>
    </div>
  )
}

/** A home's title and the line under it, in the size each device gives them. */
export function HomeTitle({ title, children }: { title: string; children?: ReactNode }) {
  const device = useDevice()
  return (
    <div className="flex flex-col gap-1.5">
      <h1
        className={cn(
          "font-semibold tracking-tight",
          device === "phone" ? "text-[32px]" : "text-[30px]",
        )}
      >
        {title}
      </h1>
      {children}
    </div>
  )
}

/**
 * A page's title and its one subtitle line, in the format Threads draws: a 22px title with a muted
 * xs line under it.
 */
export function PageTitle({
  title,
  sub,
  className,
}: {
  title: string
  /** The line under the title: plain words, or `LeadParts` where a word carries a tone. */
  sub?: ReactNode
  className?: string
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <h1 className="truncate px-1 text-[22px] leading-tight font-semibold tracking-tight">
        {title}
      </h1>
      {sub !== undefined && (
        <div className="truncate px-1 text-xs text-muted-foreground">{sub}</div>
      )}
    </div>
  )
}

/**
 * The way back from one project, session or routine to its home: the arrow alone, everywhere. Its
 * name says where it goes, or just "Back" where there is no page to name.
 */
export function BackButton({
  to,
  onClick,
  setupAnchor,
}: {
  to?: string
  onClick?: () => void
  setupAnchor?: string
}) {
  return (
    <button
      type="button"
      aria-label={to ? `Back to ${to}` : "Back"}
      data-setup-anchor={setupAnchor}
      onClick={onClick}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"
    >
      <ArrowLeftIcon aria-hidden className="size-5" />
    </button>
  )
}

/**
 * The box at a screen's foot. It asks the bot for more in plain words: a change in a project, a new
 * session, a new routine. Things that set where or how it runs sit before the words; a second way in
 * (the routine form) after them.
 */
export function AskBox({
  label,
  value,
  onChange,
  onSend,
  before,
  after,
  send,
  launcher,
  className,
}: {
  label: string
  value: string
  onChange?: (v: string) => void
  onSend?: () => void
  before?: ReactNode
  after?: ReactNode
  /** Replaces the send button, as a working session's Stop does. */
  send?: ReactNode
  /** A place's main screen on a phone: one row with the same controls, opening its start page. */
  launcher?: PlaceLauncher
  className?: string
}) {
  return (
    <FootSlot className={className}>
      <ComposerBox>
        {launcher ? (
          <div data-place-launcher="" className="contents">
            <CompactComposerLauncher
              text={value}
              placeholder={label}
              fieldLabel={launcher.label}
              lead={before}
              trail={
                <>
                  {after}
                  {send ?? <SendButton typed={Boolean(value.trim())} />}
                </>
              }
              onOpen={() => launcher.onOpen("focus")}
              onIntent={launcher.onOpen}
              opener={launcher.opener}
            />
          </div>
        ) : (
          <PromptForm
            multiline
            value={value}
            onChange={onChange}
            onSend={onSend}
            label={label}
            before={
              before ? (
                <span data-start-lead="" className="contents">
                  {before}
                </span>
              ) : undefined
            }
            after={(typed) => (
              <span data-start-end="" className="contents">
                {after}
                {send ?? <SendButton typed={typed} />}
              </span>
            )}
          />
        )}
      </ComposerBox>
    </FootSlot>
  )
}

/** The round send button at the end of a box: the bot's colour once something is typed, muted until then. */
export function SendButton({ typed, label = "Send" }: { typed: boolean; label?: string }) {
  return (
    <button
      type="submit"
      data-sound="none"
      aria-label={label}
      disabled={!typed}
      className={cn(
        "inline-flex size-11 shrink-0 items-center justify-center rounded-full",
        typed ? "bg-(--hub) text-primary-foreground" : "bg-muted-foreground/25 text-background",
      )}
    >
      <ArrowUpIcon aria-hidden className="size-5" />
    </button>
  )
}

/**
 * The foot of a screen, under its scrolling content: the box, or the card that
 * waits in its place. Both keep the box's 720 px measure, so a card lines up with the box it stands
 * in for.
 */
export function FootSlot({ className, children }: { className?: string; children: ReactNode }) {
  const device = useDevice()
  return (
    <div
      data-foot-slot
      className={cn("pt-2", device === "phone" ? "px-3 pb-6" : "px-7 pb-5", className)}
    >
      <div className="pointer-events-auto mx-auto max-w-[720px]">{children}</div>
    </div>
  )
}

/**
 * A sheet over the whole frame: from the bottom edge on a phone, a 520 px card under the top edge on
 * anything wider. It holds a form, a menu or a run read back.
 */
export function PageSheet({
  title,
  sub,
  subMono,
  onClose,
  action,
  foot,
  flush,
  narrow,
  children,
}: {
  title: string
  sub?: string
  /** Draw the subtitle in the code face, as a project and branch are. */
  subMono?: boolean
  onClose?: () => void
  /** One button beside the close, for what acts on the whole sheet, as a run's Stop does. */
  action?: ReactNode
  /** Buttons that stay under the content while it scrolls. */
  foot?: ReactNode
  /** Let the content carry its own side padding, as the work list does. */
  flush?: boolean
  /** A card as wide as a 390 px phone's sheet, for content that is never wider than it is there. */
  narrow?: boolean
  children: ReactNode
}) {
  const card = useDevice() !== "phone"
  return (
    <SheetFrame
      label={title}
      onClose={onClose}
      className={cn("max-h-[88%] overflow-hidden", narrow && card && "w-[390px]")}
    >
      <header className="flex items-start gap-3 px-5 pt-5 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{title}</h2>
          {sub && (
            <p className={cn("text-sm text-muted-foreground", subMono && "font-mono")}>{sub}</p>
          )}
        </div>
        {action}
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-muted hover:bg-accent"
        >
          <XIcon aria-hidden className="size-5" />
        </button>
      </header>
      <div
        className={cn(
          "flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain",
          !flush && "px-5",
          foot ? "pb-3" : "pb-[max(1.5rem,var(--safe-bottom))]",
        )}
      >
        {children}
      </div>
      {foot && (
        <div className="flex gap-2.5 border-t border-border px-5 pt-3 pb-[max(1.5rem,var(--safe-bottom))]">
          {foot}
        </div>
      )}
    </SheetFrame>
  )
}

/** A field in a sheet's form: its name over the control. */
export function SheetField({
  label,
  note,
  children,
}: {
  label: string
  note?: string
  children: ReactNode
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">
        {label} {note && <span className="font-normal text-muted-foreground">{note}</span>}
      </span>
      {children}
    </label>
  )
}

export const INPUT =
  "h-12 w-full rounded-2xl bg-muted px-4 text-base outline-none ring-1 ring-transparent focus:ring-ring"

/** The pill buttons on cards and sheets: ink for the move you'd make, grey for the rest. `wide`
 * fills its row at 48 px, as a sheet's one action does. */
export function PillButton({
  dark,
  danger,
  size = 34,
  wide,
  disabled,
  className,
  children,
  onClick,
  label,
  sound,
}: {
  dark?: boolean
  danger?: boolean
  size?: 34 | 38 | 44 | 48
  wide?: boolean
  disabled?: boolean
  className?: string
  children: ReactNode
  onClick?: () => void
  label?: string
  /** What its press plays, where it is more than a tap: `none` where what it does plays its own. */
  sound?: SoundName | "none"
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-sound={sound}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold whitespace-nowrap",
        wide && "w-full text-base",
        disabled
          ? "bg-muted-foreground/40 text-background"
          : dark
            ? "bg-foreground text-background hover:bg-foreground/90"
            : danger
              ? "bg-destructive/12 text-destructive-ink hover:bg-destructive/20"
              : "bg-muted text-foreground hover:bg-accent",
        className,
      )}
      style={{ height: wide ? 48 : size }}
    >
      {children}
    </button>
  )
}

/**
 * An action in a page's header: its icon and words on a desktop, the icon alone in a 44 px circle on
 * a phone or a tablet, where the header has no room for words (DESIGN.md, Buttons).
 */
export function HeadAction({
  icon: Icon,
  children,
  label,
  dark,
  danger,
  spin,
  className,
  onClick,
  sound,
}: {
  icon: LucideIcon
  /** The words a desktop shows beside the icon. */
  children: string
  /** What it is called, where that says more than its words. */
  label?: string
  dark?: boolean
  danger?: boolean
  /** Turns its icon, for an action under way. */
  spin?: boolean
  className?: string
  onClick?: () => void
  sound?: SoundName | "none"
}) {
  const words = useDevice() === "desktop"
  return (
    <PillButton
      size={44}
      dark={dark}
      danger={danger}
      label={label ?? children}
      sound={sound}
      onClick={onClick}
      className={cn(!words && "w-11 px-0", className)}
    >
      <Icon
        aria-hidden
        className={cn(words ? "size-4" : "size-5", spin && "motion-safe:animate-spin")}
      />
      {words && children}
    </PillButton>
  )
}

/** One move a card offers: its words, ink if it's the one you'd make, and what it does. */
export interface Act {
  /** What the screen does with it, so a change of words changes nothing else. */
  id?: string
  t: string
  dark?: boolean
  label?: string
  go?: () => void
}

/** A card's moves, in a row that wraps. */
export function Acts({
  acts,
  size = 34,
  className,
}: {
  acts: Act[]
  size?: 34 | 38 | 44
  /** Applied to each pill, for a card that sets its pills larger. */
  className?: string
}) {
  return (
    <span className="flex flex-wrap gap-2">
      {acts.map((a) => (
        <PillButton
          key={a.id ?? a.t}
          size={size}
          dark={a.dark}
          label={a.label}
          onClick={a.go}
          className={className}
        >
          {a.t}
        </PillButton>
      ))}
    </span>
  )
}

/** A section's name with its coloured dot and count, as lanes, bands and lists all open. */
export function SectionHead({
  name,
  count,
  dot,
  tone,
  className,
}: {
  name: string
  count?: number
  dot: string
  tone?: Tone
  className?: string
}) {
  return (
    <h2
      className={cn(
        "flex items-center gap-2 text-[15px] font-semibold",
        tone && toneText(tone),
        className,
      )}
    >
      <span aria-hidden className={cn("size-2 rounded-full", dot)} />
      {name}
      {count !== undefined && (
        <span className="font-medium text-muted-foreground tabular-nums">{count}</span>
      )}
    </h2>
  )
}
