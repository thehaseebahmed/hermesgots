import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type Ref,
} from "react"

import { ChevronRightIcon, EyeIcon, EyeOffIcon, Trash2Icon, type LucideIcon } from "lucide-react"

import { Link } from "react-router"

import { Refusal } from "@/components/banner"
import { ModelPicker } from "@/components/chat/model-picker"
import { LabBadge } from "@/components/lab-badge"
import { PickSurface } from "@/components/pick-surface"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import type { ModelChoice, Profile } from "@/lib/db"
import type { RefusalHold } from "@/lib/refusal"
import { useModelInfo } from "@/lib/model-info"
import { useRefusal, useSaidRefusal } from "@/lib/use-refusal"
import { holdsUnsavedChanges, useUnsavedChanges } from "@/lib/unsaved"
import { usePopupSurface } from "@/lib/popup-form"
import { cn } from "@/lib/utils"
import { PAGE_BODY, COLUMN } from "@/lib/layout"

/**
 * The slot a page fills in the header of the Screen holding it, keyed so one page's action replaces
 * another's. Each Screen provides its own, so a page beside its list never reaches the list's head.
 */
const HeaderSlot = createContext<(key: string, draw: (() => ReactNode) | null) => void>(() => {})

/**
 * The title a page names the Screen it draws under with, where the route's own can't: a screen that
 * is one of a list's rows is titled by the row it holds, and only the answer the screen reads knows
 * what that row is called. Nothing published leaves the route's title standing.
 */
const TitleSlot = createContext<(title: string | undefined) => void>(() => {})

/**
 * The one refusal the page holds, handed down rather than passed: a bot's page draws its rows
 * several components below the `Screen` that holds them, and the write a row makes is the page's to
 * answer. A row drawn with no `Screen` above it has no notice to draw the words in, so it says them
 * in passing instead — a refusal is never kept where nothing renders it.
 */
const RefusalSlot = createContext<RefusalHold | null>(null)

/** The refusal the `Screen` above holds, or one that says the words where there is no `Screen`. */
export function useScreenRefusal(): RefusalHold {
  const slot = useContext(RefusalSlot)
  const said = useSaidRefusal()
  return slot ?? said
}

/** The chrome every Settings screen wears: a sticky header over one centred column of groups. */
export function Screen({
  title,
  subject,
  leading,
  action,
  className,
  scroller,
  children,
}: {
  title: string
  /**
   * What this page is about, where its title doesn't say: the bot and page it holds. A refusal is
   * about the thing that was written, so a page about something else carries none of it.
   */
  subject?: string
  leading?: ReactNode
  /** A control at the header's right edge, after the title: the screen's own action. */
  action?: ReactNode
  className?: string
  /**
   * The ref a list-shaped page's scroller takes, handed down by the screen that keeps its place
   * (ADR 0257). A page that is not a list of things to open hands none, and this chrome reads no
   * router of its own: it draws pages inside pop-ups as well as routes.
   */
  scroller?: Ref<HTMLDivElement>
  children: ReactNode
}) {
  const [page, setPage] = useState<{ key: string; draw: () => ReactNode } | null>(null)
  const [named, setNamed] = useState<string>()
  const refusal = useRefusal(subject ?? title)
  const popup = usePopupSurface()
  const publish = useCallback((key: string, draw: (() => ReactNode) | null) => {
    setPage(draw ? { key, draw } : null)
  }, [])
  const shown = action ?? page?.draw() ?? null
  return (
    <div ref={scroller} className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto", className)}>
      <header
        className={cn(
          "sticky top-0 z-10 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur",
          // A page drawn inside a pop-up is on the pop-up's surface, not a page's (ADR 0221).
          popup ? "bg-popover/80" : "bg-background/80",
        )}
      >
        <div className={cn(COLUMN, "flex min-h-11 items-center gap-3")}>
          {leading}
          <h1 className="text-xl font-semibold tracking-tight">{named ?? title}</h1>
          {shown && (
            <div className="ml-auto flex min-h-11 shrink-0 items-center gap-2">{shown}</div>
          )}
        </div>
        {/* The page's refusal is pinned with the header: a write made at the foot of a long page is
            answered where the reader is looking, not a screenful above them. */}
        {refusal.words && (
          <div className={cn(COLUMN, "mt-3")}>
            <Refusal hold={refusal} />
          </div>
        )}
      </header>
      <HeaderSlot.Provider value={publish}>
        <TitleSlot.Provider value={setNamed}>
          <RefusalSlot.Provider value={refusal}>
            <div
              className={cn(
                PAGE_BODY,
                "flex flex-1 flex-col gap-4 pb-[max(2rem,env(safe-area-inset-bottom))]",
              )}
            >
              {children}
            </div>
          </RefusalSlot.Provider>
        </TitleSlot.Provider>
      </HeaderSlot.Provider>
    </div>
  )
}

/**
 * Names the screen this page draws under, under nothing: the title is the page's fact while it is
 * mounted, and the route's own returns when it unmounts or says nothing. Hand it an undefined title
 * while the answer it is named by is still out, and the route's title stands.
 */
export function useHeaderTitle(title: string | undefined) {
  const publish = useContext(TitleSlot)
  useEffect(() => {
    publish(title)
    return () => publish(undefined)
  }, [publish, title])
}

/**
 * Puts a control in the header of the Screen this page renders under, under `key`: the page owns the
 * slot until it unmounts, and a page that returns nothing takes its control with it. The header draws
 * the node the page last published, and only the page's own renders can say what that node should be
 * — a copy that has to be shut until there is a log to copy is the page's state, not the header's — so
 * each render publishes it again rather than leaving the header as it was drawn when the page opened.
 */
export function useHeaderAction(key: string, action: ReactNode) {
  const publish = useContext(HeaderSlot)
  useEffect(() => {
    publish(key, () => action)
  }, [publish, key, action])
  // The slot is the page's for as long as it is mounted, and a page that leaves takes its control with
  // it: a Screen still holding the last node would draw a button whose handlers belong to nothing.
  useEffect(() => {
    return () => publish(key, null)
  }, [publish, key])
}

/**
 * The rounded card list with hairline separators the Settings rows sit in. A group whose rows are
 * all left out draws nothing, rather than an empty card.
 */
export function Group({ children }: { children: ReactNode }) {
  return (
    <div
      data-settings-group
      className="flex flex-col gap-px overflow-hidden rounded-3xl bg-border ring-1 ring-foreground/10 *:rounded-none empty:hidden"
    >
      {children}
    </div>
  )
}

export const rowClass =
  "flex min-h-14 w-full items-center gap-4 bg-card px-5 py-3 text-left text-card-foreground"
/** `rowClass` for a row that opens something. */
export const linkRowClass = `${rowClass} transition-colors hover:bg-muted`
/** The row that heads the group it controls: the card's own fill, taller than the rows beneath it. */
export const headerRowClass = `${rowClass} bg-muted py-4`

/**
 * A row's title over its muted second line.
 *
 * `subtitleOwnsBox` is for a line that is itself a tap: the clamp both truncates the words and clips
 * its box, which on a 44px press box leaves the thumb only the two lines of text it can see. A
 * subtitle that owns its box is drawn whole, and keeps whatever box it gives itself.
 */
export function RowText({
  title,
  subtitle,
  subtitleOwnsBox,
}: {
  title: ReactNode
  subtitle?: ReactNode
  subtitleOwnsBox?: boolean
}) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-base">{title}</span>
      {subtitle &&
        (subtitleOwnsBox ? (
          <span className="text-sm text-muted-foreground">{subtitle}</span>
        ) : (
          <span className="line-clamp-2 text-sm text-muted-foreground">{subtitle}</span>
        ))}
    </span>
  )
}

/** A row that goes somewhere: one composition for the Settings menu and every screen that lists bots. */
export function LinkRow({
  to,
  current,
  replace,
  leading,
  title,
  subtitle,
  ...rest
}: {
  to: string
  current?: boolean
  replace?: boolean
  leading?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
} & Omit<ComponentProps<typeof Link>, "to" | "children" | "title" | "subtitle">) {
  return (
    <Link
      to={to}
      replace={replace}
      aria-current={current ? "page" : undefined}
      className={cn(linkRowClass, "aria-[current=page]:bg-muted")}
      {...rest}
    >
      {leading}
      <RowText title={title} subtitle={subtitle} />
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  )
}

/** A row that opens a pop-up of its own: the row chrome, and the open state the sheet takes. */
export function SheetRow({
  icon: Icon,
  title,
  sheet,
}: {
  icon: LucideIcon
  title: string
  sheet: (sheetProps: { open: boolean; onOpenChange: (open: boolean) => void }) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={linkRowClass}>
        <Icon className="size-5 shrink-0 text-muted-foreground" />
        <RowText title={title} />
      </button>
      {sheet({ open, onOpenChange: setOpen })}
    </>
  )
}

/**
 * A row that runs something: its icon, its title over the line saying what it does, and the chevron
 * a row that opens something wears. A row that works in place rather than opening anything draws
 * `chevron={false}` (ADR 0055 draws a row's jump, never its work); `disabled` is the row's own — a
 * send already running, or nothing to send to — and `iconClassName` is where the icon moves with what
 * the row is doing, as the sync's arrow spins.
 */
export function ActionRow({
  icon: Icon,
  iconClassName,
  title,
  subtitle,
  chevron = true,
  disabled,
  onClick,
}: {
  icon: LucideIcon
  /** The icon's own class, where it moves with what the row is doing: the sync's arrow spins. */
  iconClassName?: string
  title: string
  subtitle?: string
  /** Whether the row wears the chevron of one that opens something; a row that works in place does not. */
  chevron?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={chevron ? linkRowClass : rowClass}
    >
      <Icon className={cn("size-5 shrink-0 text-muted-foreground", iconClassName)} />
      <RowText title={title} subtitle={subtitle} />
      {chevron && <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />}
    </button>
  )
}

/** The row every Settings switch wears: an optional icon, a title over a muted line, and the switch. */
export function SwitchRow({
  id,
  icon: Icon,
  title,
  lab,
  subtitle,
  extra,
  checked,
  disabled,
  variant,
  onCheckedChange,
  ...rest
}: {
  id: string
  /** A category header is a title alone, so a row without one draws nothing in the icon's place. */
  icon?: LucideIcon
  title: string
  lab?: boolean
  subtitle?: string
  /** Extra lines under the subtitle, inside the row's own column (a skill's health line). */
  extra?: ReactNode
  checked: boolean
  disabled?: boolean
  /** `header` tops a group of switches it controls; `nested` is one of them. */
  variant?: "header" | "nested"
  onCheckedChange: (checked: boolean) => void
} & Record<`data-${string}`, string | undefined>) {
  return (
    <label
      htmlFor={id}
      className={cn(
        variant === "header" ? headerRowClass : rowClass,
        "cursor-pointer",
        variant === "nested" && "pl-9",
        // A shut row dims as a whole: the switch greys itself, and a title left at full strength
        // would read as a setting a reader can still change.
        disabled && "opacity-60",
      )}
      {...rest}
    >
      {Icon && <Icon className="size-5 shrink-0 text-muted-foreground" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={cn("line-clamp-2 text-base", variant === "header" && "font-semibold")}
          >
            {title}
          </span>
          {lab && <LabBadge />}
        </span>
        {subtitle && <span className="line-clamp-2 text-sm text-muted-foreground">{subtitle}</span>}
        {extra}
      </span>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} />
    </label>
  )
}

/** The muted caption over a card: how a page names its groups now, in place of a heading. */
export function Caption({ children }: { children: ReactNode }) {
  return <p className="px-5 text-[13px] font-medium text-muted-foreground">{children}</p>
}

/**
 * The one control a page ends on when it takes something away: a pill in the destructive ink over
 * the tint `DESIGN.md` gives that act, with the trash at its lead, in the words of the thing it
 * removes — *Delete bot* at a bot's page's foot, *Remove server* on a server's sheet. One shape, so
 * two pages that both destroy don't read two ways.
 */
export function DestructiveButton({
  onClick,
  disabled,
  className,
  children,
  ...props
}: {
  onClick: () => void
  disabled?: boolean
  children: ReactNode
} & Omit<ComponentProps<typeof Button>, "onClick" | "disabled" | "children" | "variant">) {
  return (
    <Button
      type="button"
      variant="destructive"
      className={cn("h-11 rounded-full", className)}
      onClick={onClick}
      disabled={disabled}
      {...props}
    >
      <Trash2Icon data-icon="inline-start" />
      {children}
    </Button>
  )
}

/**
 * The pick's surface and list were hoisted out of this file into `components/pick-surface.tsx`: the
 * chat's bot chooser draws through them now, and a chat screen should not pull a settings screen in to
 * get a pop-up. They are re-exported here so every screen that already reads them from the settings
 * chrome keeps reading them from it.
 */
export { PickList, PickSurface } from "@/components/pick-surface"
export type { PickOption } from "@/components/pick-surface"

/** The centred card a wide screen shows an edit in; below 1024px the edit is a pushed screen. */
export function EditCard({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

/**
 * A back that leaves an *edit screen* holding changes asks first: the dialog is the screen's to draw,
 * and the handler it hands out is the one a back button calls. An edit drawn as a card registers no
 * changes at all, so a back over one leaves without a word — a pop-up is closed, not committed.
 */
export function useLeaveGuard(leave: () => void) {
  const [asking, setAsking] = useState(false)
  // The handler is stable, so a screen can publish the same one to the system's own back without
  // publishing it again on every render.
  const latest = useRef(leave)
  latest.current = leave
  const go = useCallback(() => latest.current(), [])
  const back = useCallback(() => {
    if (holdsUnsavedChanges()) setAsking(true)
    else go()
  }, [go])
  return {
    back,
    dialog: (
      <ConfirmDestructive
        open={asking}
        title="Discard changes?"
        description="Your edits are lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        onOpenChange={setAsking}
        onConfirm={async () => {
          setAsking(false)
          go()
        }}
      />
    ),
  }
}

/** A form field's label: the muted line above the input, the same everywhere one is typed into. */
export const fieldLabelClass = "px-1 text-sm text-muted-foreground"
/** A form field's input: a filled pill a thumb can find, at the height every edit screen uses. */
export const fieldInputClass = "h-12 rounded-full bg-muted px-4 text-base"
/** The same field inside a group that already draws the pill: only the room and the type are left. */
export const fieldInnerClass = "h-12 px-4 text-base"
/** A field holding several lines: the same filled room, with the room a sentence needs. */
export const fieldAreaClass = "bg-muted px-4 text-base"

export const NOT_SET = "Not set"

/**
 * A setting's row: its title, the line saying what it is for where that earns its place, and the
 * value it holds in the accent colour — mute `purpose` and the row is title over value. No chevron:
 * the value and the press state are what mark a row tappable (ADR 0055).
 */
export function ValueRow({
  title,
  tag,
  leading,
  purpose,
  value,
  tone,
  muted,
  onClick,
  disabled,
  busy,
  trailing,
  children,
  ...rest
}: {
  title: string
  /** A short mark beside the title, in the accent colour: which side of the app owns the row. */
  tag?: string
  /**
   * A mark at the row's start: the vendor whose provider the row is, and never a whole control. It
   * stands in a column of its own, centred on the title and the line under it, so every title starts
   * at the same edge whether its row has a mark or not.
   */
  leading?: ReactNode
  /** What the setting is for: kept only where the row drills in or the purpose isn't obvious. */
  purpose?: string
  /** The value the setting holds; left off where the row holds something other than a value. */
  value?: string | null
  /**
   * The value's own tone, where the fact it reports has a state a colour says faster than the words: a
   * `warning` while what it reports is degraded. Left off, the value is the accent colour a value is.
   */
  tone?: "warning"
  /** The value is not this row's to claim as written here — the host's own default, a copy this
   * device cached, or a setting that is unavailable — so it reads muted rather than accented. */
  muted?: boolean
  onClick?: () => void
  disabled?: boolean
  /** While a pick is on its way to the host: the row wears `aria-busy` and takes no taps. */
  busy?: boolean
  /** A control of the row's own, after its value: a bot's avatar, or the button that runs it. */
  trailing?: ReactNode
  /** A line of the row's own under its value: the answer a row reports rather than holds. */
  children?: ReactNode
} & Record<`data-${string}`, string | undefined>) {
  const holds = Boolean(value && String(value).trim())
  // The mark stands in a column of its own, centred on the title and the line under it — the two
  // facts that name the row. It is not centred on the whole row: a row's value is a second fact, and
  // a mark dropped to the middle of three lines would sit beside the value rather than beside the
  // name it belongs to. `row-span-2` is that pair, and every line after it starts at the title's own
  // edge because the grid keeps one second column.
  const mark = leading ? (
    <span className="col-start-1 row-span-2 flex items-center justify-center">{leading}</span>
  ) : null
  // Every line after the mark is placed in the text column by hand: the grid's own flow would start
  // the row below a two-row mark back at column one, which is where the mark is.
  const text = leading ? "col-start-2" : undefined
  const body = (
    <span
      className={cn(
        "grid min-w-0 flex-1 gap-x-4 gap-y-0.5 py-0.5",
        leading ? "grid-cols-[auto_1fr]" : "grid-cols-1",
      )}
    >
      {mark}
      <span className={cn("flex min-w-0 items-center gap-2", text)}>
        <span className="truncate text-base">{title}</span>
        {tag && (
          <span
            data-tag={tag}
            className="shrink-0 rounded-full bg-primary/10 px-1.5 text-xs leading-5 text-primary"
          >
            {tag}
          </span>
        )}
      </span>
      {purpose && (
        <span className={cn("line-clamp-2 min-w-0 text-sm text-muted-foreground", text)}>
          {purpose}
        </span>
      )}
      {value != null && (
        <span
          className={cn(
            "min-w-0 truncate text-sm",
            tone === "warning"
              ? "text-warning"
              : holds && !muted
                ? "text-primary"
                : "text-muted-foreground",
            text,
          )}
        >
          {holds ? value : NOT_SET}
        </span>
      )}
      {children ? <span className={cn("min-w-0", text)}>{children}</span> : null}
    </span>
  )
  const state = { "aria-busy": busy || undefined, ...rest }
  // A row with a control of its own can't be one button: the tap column and the control sit side by
  // side, as a split switch row's do, so the control's own tap never reaches the row behind it.
  if (onClick && trailing)
    return (
      <div className={cn(rowClass, "gap-0 p-0", disabled && "opacity-60")}>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          className="flex min-h-14 min-w-0 flex-1 items-center gap-4 px-5 py-3 text-left transition-colors hover:bg-muted disabled:cursor-default"
          {...state}
        >
          {body}
        </button>
        <span className="flex shrink-0 items-center pr-5">{trailing}</span>
      </div>
    )
  if (!onClick)
    return (
      <div
        className={cn(
          rowClass,
          trailing ? "items-center" : "items-start",
          disabled && "opacity-60",
        )}
        aria-disabled={disabled || undefined}
        {...state}
      >
        {body}
        {trailing}
      </div>
    )
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(linkRowClass, "items-start disabled:opacity-60")}
      {...state}
    >
      {body}
    </button>
  )
}

/**
 * The column an edit fills when it is the screen the route pushed: it takes the screen's height, so
 * its last row — the actions — stands on the screen's floor rather than halfway up it.
 */
export const formColumnClass = "flex min-h-[calc(100dvh-7rem)] flex-1 flex-col gap-6"

/**
 * A screen-form's foot: the actions pinned to the bottom of the screen, so a form taller than a phone
 * keeps its Save within a thumb's reach while the fields scroll under it.
 *
 * The bar stands on the page's own floor, not a composer's: `DESIGN.md` gives the 0.75rem floor to a
 * composer, a sheet's last row and a toast, and a form's actions are none of those — they are the last
 * row of a page, so they stop where a page's content stops. The foot cancels the screen column's own
 * bottom padding and adds that same floor back, so the pill keeps its band of air under it and the
 * safe area is the floor where a phone's is deeper. It holds its height whatever the form is short of
 * (`shrink-0`): a squeezed foot is a bar sitting on the screen's very edge. Only ever a screen's — a
 * card is closed, not committed, and its actions stand under its last field (ADR 0266).
 */
export function FormFoot({ children }: { children: ReactNode }) {
  return (
    <div
      data-form-foot
      className="sticky bottom-0 z-10 mt-auto -mb-[max(2rem,env(safe-area-inset-bottom))] flex shrink-0 flex-col bg-gradient-to-t from-background from-40% via-background/95 to-transparent px-1 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))]"
    >
      {children}
    </div>
  )
}

/**
 * The bar an edit form's actions sit in: one pill, the cancel and the save divided by a hairline,
 * centred under the fields. Every edit wears it — pushed as a screen on a phone, drawn as a card
 * above 1024px — so the two ways of editing are one form, and a reset, where the form has one,
 * leads the bar. Save is the form's submit, so a caller keeps its own `onSubmit`.
 */
export function FormActions({
  onCancel,
  onReset,
  resetLabel = "Reset",
  saveLabel = "Save",
  disabled,
  busy,
  className,
  destructive,
}: {
  /** The form's way out. Left off by a form whose Reset leads instead: back is its cancel. */
  onCancel?: () => void
  /**
   * The form's nothing value: for a host setting, the key leaving the file. A form that has one leads
   * with it in place of Cancel — back is what cancels, and the bar asks only what the screen can do.
   */
  onReset?: () => void
  resetLabel?: string
  saveLabel?: string
  /** The leading action deletes something, so it wears the destructive ink rather than a row's. */
  destructive?: boolean
  /** Cancels and saves both wait while the form holds nothing worth writing. */
  disabled?: boolean
  busy?: boolean
  className?: string
}) {
  return (
    <div
      data-form-actions
      className={cn(
        "mx-auto flex w-fit max-w-full items-center rounded-full bg-muted p-1",
        className,
      )}
    >
      {onReset ? (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onReset}
            className={cn(actionClass, destructive && "text-destructive")}
          >
            {resetLabel}
          </button>
          <Divider />
        </>
      ) : onCancel ? (
        <>
          <button type="button" onClick={onCancel} className={actionClass}>
            Cancel
          </button>
          <Divider />
        </>
      ) : null}
      <button type="submit" disabled={disabled || busy} className={cn(actionClass, "font-medium")}>
        {busy && <Spinner />}
        {saveLabel}
      </button>
    </div>
  )
}

const actionClass =
  "flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-base text-foreground transition-colors hover:bg-background/40 disabled:opacity-50"

/** The hairline between two of the bar's actions: drawn, never read out. */
function Divider() {
  return <span aria-hidden className="h-6 w-px shrink-0 bg-border" />
}

/**
 * The form a text value is edited in, whether it is pushed as a screen or shown as a centred card:
 * a labelled field holding the value, and the actions bar beneath it. Nothing is written until Save,
 * and Cancel writes nothing at all — the one write is what the row then shows. On a phone the form
 * fills the screen so the bar stands at its foot; in a card it stops under its field.
 */
export function EditForm({
  label,
  value,
  placeholder,
  kind = "text",
  note,
  busy,
  surface,
  saveable,
  subject,
  resetLabel,
  resetDestructive,
  onSave,
  onReset,
  onCancel,
}: {
  label: string
  value: string
  placeholder?: string
  /** `url` asks for a keyboard's URL key; `secret` masks the value behind a show toggle. */
  kind?: "text" | "url" | "secret" | "number"
  /** A line under the field about the write itself: when the host reads the key, say. */
  note?: string
  /** The one write Save makes: it lands by returning, and is refused by throwing. */
  onSave: (value: string) => unknown
  /** The form's nothing value, where the host holds one: the key leaving the file. */
  onReset?: () => unknown
  /**
   * What this form is about, where the field's label doesn't say: a card retargeted to another bot
   * keeps its label, so the label alone would hold one bot's refusal over another's field.
   */
  subject?: string
  /** What the reset is called where its own word says what goes: *Delete key*. */
  resetLabel?: string
  /** The reset deletes something rather than clearing a value: it wears the destructive ink. */
  resetDestructive?: boolean
  onCancel?: () => void
  /** A write already on its way: the bar waits, and says so. */
  busy?: boolean
  /**
   * Where this form is drawn: the screen the route pushed, or a card over a page. It is the caller's
   * fact — the container chose it — and it decides both how the form fills and whether a back asks.
   */
  surface?: "screen" | "card"
  /**
   * Whether Save is offered for what the field holds. The default is the whole of an ordinary edit —
   * a value that differs from the one it started at — and a form whose field may hold something
   * that must not be written passes its own rule, as the key form does with a mask.
   */
  saveable?: (next: string) => boolean
}) {
  const [draft, setDraft] = useState(value)
  const [shown, setShown] = useState(false)
  // The form's own write is answered here, above its actions: on a phone an edit *is* the screen, and
  // a notice a screen-height above Save is a toast with better manners.
  const refusal = useRefusal(subject ?? label)
  const id = `edit-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`
  const next = kind === "text" ? draft.trim() : draft
  const offers = saveable ?? ((held: string) => held !== value)
  // What a back would throw away — only where the form is the screen. A card is a pop-up, and closing
  // a pop-up is the whole of saying no: nothing is asked.
  useUnsavedChanges(surface === "screen" && next !== value)
  // The reset is the form's write too, so its refusal is drawn in the form's own notice rather than
  // said from wherever the caller's handler ran.
  const reset = onReset
    ? () => void refusal.write("reset that", async () => onReset())
    : undefined
  const actions = (
    <FormActions
      className={surface === "screen" ? undefined : "mt-auto"}
      onCancel={onCancel}
      onReset={reset}
      resetLabel={resetLabel}
      destructive={resetDestructive}
      disabled={!offers(next)}
      busy={busy}
    />
  )
  return (
    <form
      className={cn(surface === "screen" ? formColumnClass : "flex flex-col gap-6")}
      onSubmit={(event) => {
        event.preventDefault()
        void refusal.write("save that", async () => onSave(next))
      }}
    >
      <div className="flex flex-col gap-2">
        <label htmlFor={id} className={fieldLabelClass}>
          {label}
        </label>
        <InputGroup className="h-12 rounded-full bg-muted">
          <InputGroupInput
            id={id}
            className={fieldInnerClass}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode={kind === "url" ? "url" : kind === "number" ? "decimal" : undefined}
            type={kind === "secret" && !shown ? "password" : "text"}
            placeholder={placeholder}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          {kind === "secret" && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-sm"
                className="mr-1 size-10 rounded-full"
                aria-label={shown ? "Hide key" : "Show key"}
                onClick={() => setShown((open) => !open)}
              >
                {shown ? <EyeOffIcon /> : <EyeIcon />}
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
        {note && <p className="mt-3 px-1 text-center text-sm text-muted-foreground">{note}</p>}
      </div>
      <Refusal hold={refusal} />
      {surface === "screen" ? <FormFoot>{actions}</FormFoot> : actions}
    </form>
  )
}

/**
 * One model pick, wherever a setting offers one: its surface, the sentence a host that answered no
 * models leaves, and the close every pick makes. `onPick`'s refusal is said once, over the page.
 */
export function ModelPick({
  open,
  title,
  profile,
  choice,
  fallback,
  onPick,
  onClose,
}: {
  open: boolean
  title: string
  profile: Profile
  /** The model the pick marks as in force. */
  choice?: ModelChoice
  /**
   * The row that clears the choice: its label, the model it runs, and the provider that model belongs
   * to, which the row wears the mark of.
   */
  fallback: { label: string; model?: string; provider?: string }
  onPick: (choice: ModelChoice | undefined) => void | Promise<void>
  onClose: () => void
}) {
  const info = useModelInfo(profile)
  const providers = info?.providers ?? []
  // The pick closes as it writes, so the words land on the page the pick was opened from.
  const refusal = useScreenRefusal()
  return (
    <PickSurface open={open} onOpenChange={(next) => !next && onClose()} title={title} bare>
      {providers.length ? (
        <ModelPicker
          header={false}
          providers={providers}
          fallback={fallback}
          recent={profile.recentModels}
          choice={choice}
          onChoose={(next) => {
            void refusal.write("save that", async () => onPick(next))
            onClose()
          }}
          profile={profile}
        />
      ) : (
        <p className="px-6 py-2 text-sm text-muted-foreground">Couldn't read this bot's models.</p>
      )}
    </PickSurface>
  )
}

/** A row that both opens something and toggles: two fully clickable columns, the left doing the tap
 * and the right the switch, so turning a setting on never opens the screen behind it.
 */
export function SplitSwitchRow({
  icon: Icon,
  leading,
  title,
  subtitle,
  extra,
  switchLabel,
  checked,
  disabled,
  onOpen,
  onCheckedChange,
}: {
  icon?: LucideIcon
  leading?: ReactNode
  title: string
  subtitle?: ReactNode
  /** Extra lines under the subtitle, still inside the clickable left column (a skill's health line). */
  extra?: ReactNode
  /** The switch's own accessible name; defaults to `title`. */
  switchLabel?: string
  checked: boolean
  disabled?: boolean
  onOpen: () => void
  onCheckedChange: (checked: boolean) => void
}) {
  return (
    <div className={cn(rowClass, "gap-0 p-0")}>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-4 px-5 py-3 text-left transition-colors hover:bg-muted"
      >
        {leading ?? (Icon && <Icon className="size-5 shrink-0 text-muted-foreground" />)}
        <span className="flex min-w-0 flex-1 flex-col">
          <RowText title={title} subtitle={subtitle} />
          {extra}
        </span>
      </button>
      {/* The label holds only the switch, so a tap here toggles and never reaches the column beside
          it. Its words are hidden: the switch's element is a span, which takes its name from the
          label it sits in, and without them the name is empty. */}
      <label className="flex min-h-14 shrink-0 cursor-pointer items-center px-5 py-3">
        <span className="sr-only">{switchLabel ?? title}</span>
        <Switch
          aria-label={switchLabel ?? title}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onCheckedChange}
        />
      </label>
    </div>
  )
}
