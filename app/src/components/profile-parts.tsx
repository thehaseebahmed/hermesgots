/**
 * The bot profile's pieces. The top is the face, name, host and presence, with the
 * Coin in place of a picture, three labelled tabs in place of five icons, and the "Right now" tiles
 * that open Threads. The rows below have titles and wording in 20 px cards of 60 px rows.
 */
import { CheckIcon, PencilIcon, XIcon, type LucideIcon } from "lucide-react"
import {
  isValidElement,
  useEffect,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react"

import { Switch } from "@/components/ui/switch"
import { swapTabsAcross } from "@/lib/motion"
import { PROFILE_TABS, type ProfileTab } from "@/lib/profile-tabs"
import { cn } from "@/lib/utils"
import { faceState, type Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { StatusDot } from "./status-marks"

export function ProfileTop({
  bot,
  renaming,
  draft,
  onDraft,
  onPicture,
  onRename,
  onSave,
  onCancel,
}: {
  bot: Bot
  renaming?: boolean
  draft?: string
  onDraft?: (v: string) => void
  /** Opens the Face maker. */
  onPicture?: () => void
  /** Turns the name into a field. */
  onRename?: () => void
  onSave?: () => void
  onCancel?: () => void
}) {
  const draftName = (draft ?? bot.name).trim()
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <span className="relative inline-flex size-[120px] items-center justify-center rounded-full bg-(--coin-pale)">
        <span data-bot-face className="inline-flex">
          <CoinFace coin={bot} state={faceState(bot)} size={104} />
        </span>
        {!renaming && (
          <button
            type="button"
            aria-label={`Change ${bot.name}’s picture`}
            onClick={onPicture}
            className="group absolute -right-1.5 -bottom-1.5 inline-flex size-11 items-center justify-center rounded-full focus-visible:outline-none"
          >
            {/* The board's 32 px badge, inside a 44 px press. */}
            <span className="inline-flex size-8 items-center justify-center rounded-full bg-background shadow ring-1 ring-border group-focus-visible:ring-2 group-focus-visible:ring-ring">
              <PencilIcon className="size-4" />
            </span>
          </button>
        )}
      </span>
      <div className="flex w-full flex-col items-center gap-1">
        {/* The name stays centred with the pencil just to its right; renaming, the pencil turns into
          Save and Cancel takes the name's other side. The name's row stands as tall as its text, so
          the host reads as its second line: the 44 px presses spill over the row, not into it. */}
        {renaming ? (
          <form
            className="-mt-2 mb-0.5 grid w-full max-w-sm grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault()
              if (draftName) onSave?.()
            }}
          >
            <button
              type="button"
              aria-label="Cancel"
              onClick={onCancel}
              className="inline-flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
            >
              <XIcon className="size-5" />
            </button>
            <input
              aria-label="Bot name"
              autoFocus
              value={draft ?? bot.name}
              onChange={(e) => onDraft?.(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") onCancel?.()
              }}
              className="h-12 min-w-0 rounded-2xl bg-muted px-4 text-center text-xl font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <button
              type="submit"
              aria-label="Save name"
              disabled={!draftName}
              className="inline-flex size-11 items-center justify-center rounded-full bg-(--hub) text-primary-foreground disabled:opacity-50"
            >
              <CheckIcon className="size-5" />
            </button>
          </form>
        ) : (
          <div className="grid w-full grid-cols-[minmax(44px,1fr)_minmax(0,max-content)_minmax(44px,1fr)] items-center gap-1">
            <h2 className="col-start-2 truncate text-[26px] leading-tight font-semibold">
              {bot.name}
            </h2>
            {onRename && (
              <button
                type="button"
                aria-label={`Rename ${bot.name}`}
                onClick={onRename}
                className="-my-1.5 inline-flex size-11 items-center justify-center justify-self-start rounded-full text-muted-foreground hover:bg-accent"
              >
                <PencilIcon className="size-4" />
              </button>
            )}
          </div>
        )}
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <StatusDot presence={bot.presence} size={8} className="ring-0" />
          {bot.host}
        </p>
      </div>
    </div>
  )
}

export type { ProfileTab }
const TAB_LABELS: Record<ProfileTab, string> = {
  profile: "Profile",
  upcoming: "Upcoming",
  browser: "Browser",
}

/**
 * The Profile tab before its host answers: the same three tiles, three file tiles and settings
 * sections the loaded page draws, in the same boxes and gaps. Skeleton blocks are decorative;
 * screen readers hear the status line.
 */
export function ProfileSkeleton({ label }: { label: string }) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  if (!shown) return null
  const row = (key: number) => (
    <div key={key} className="flex min-h-[60px] items-center gap-3 px-4 py-2">
      <span className="m-skeleton-block size-9 shrink-0 rounded-xl" />
      <span className="min-w-0 flex-1 space-y-1.5">
        <span className="m-skeleton-block block h-4 w-1/3 rounded-full" />
        <span className="m-skeleton-block block h-3 w-1/4 rounded-full" />
      </span>
    </div>
  )
  return (
    <div role="status" data-skeleton="profile" className="m-skeleton flex flex-col gap-5">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="flex min-h-20 flex-col items-start justify-between rounded-2xl bg-card p-3"
          >
            <span className="m-skeleton-block h-7 w-8 rounded-md" />
            <span className="m-skeleton-block h-3 w-16 rounded-full" />
          </div>
        ))}
      </div>
      <div aria-hidden className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex min-h-24 flex-col items-start gap-1 rounded-2xl bg-card p-3">
            <span className="m-skeleton-block size-5 rounded-md" />
            <span className="m-skeleton-block mt-1 h-4 w-14 rounded-full" />
            <span className="m-skeleton-block h-3 w-10 rounded-full" />
          </div>
        ))}
      </div>
      {[2, 3, 1, 2, 1, 2].map((rows, section) => (
        <div aria-hidden key={section} className="flex flex-col gap-2">
          <div className="px-5">
            <span className="m-skeleton-block block h-4 w-24 rounded-full" />
          </div>
          <div className="divide-y divide-border/20 overflow-hidden rounded-[20px] bg-card">
            {Array.from({ length: rows }, (_, i) => row(i))}
          </div>
        </div>
      ))}
    </div>
  )
}

/** One pill with three labelled choices and a sliding thumb. */
export function ProfileTabs({
  tab,
  upcoming,
  onTab,
  body,
  labels,
}: {
  tab: ProfileTab
  upcoming?: number
  onTab?: (t: ProfileTab) => void
  /** The tab body that swaps when the pill moves. */
  body?: RefObject<HTMLElement | null>
  /** The words the pill draws for a tab, where a design shows a coming name. */
  labels?: Partial<Record<ProfileTab, string>>
}) {
  const tabs = PROFILE_TABS.map((k) => [k, labels?.[k] ?? TAB_LABELS[k]] as const)
  const at = tabs.findIndex(([k]) => k === tab)
  const pick = (next: ProfileTab) => {
    if (next === tab) return
    swapTabsAcross(PROFILE_TABS, tab, next, () => onTab?.(next), body?.current)
  }
  return (
    <div
      role="tablist"
      aria-label="Profile sections"
      className="relative grid h-12 grid-cols-3 rounded-full bg-muted p-1"
    >
      <span
        aria-hidden
        className="absolute inset-y-1 left-1 w-[calc((100%-8px)/3)] rounded-full bg-background shadow-sm transition-transform motion-reduce:transition-none"
        style={{ transform: `translateX(${at * 100}%)` }}
      />
      {tabs.map(([k, label]) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={k === tab}
          onClick={() => pick(k)}
          className={cn(
            "relative rounded-full text-[15px]",
            k === tab ? "font-semibold" : "font-medium text-muted-foreground",
          )}
        >
          {label}
          {k === "upcoming" && upcoming ? (
            <span className="ml-1.5 text-xs text-muted-foreground">{upcoming}</span>
          ) : null}
        </button>
      ))}
    </div>
  )
}

/** A titled card of rows, with an aside at the heading's end and an optional note under it. */
export function SettingsSection({
  title,
  aside,
  note,
  noteRole,
  children,
  setupAnchor,
}: {
  title: string
  setupAnchor?: string
  aside?: string
  note?: string
  noteRole?: "status"
  children: ReactNode
}) {
  return (
    <section data-setup-anchor={setupAnchor} className="flex flex-col gap-2">
      {/* A page's own settings, ahead of its sections, carry no caption. */}
      {(title || aside) && (
        /* Inset to where the card's 20 px corner ends, so the caption lines up with its flat edge. */
        <div className="flex items-baseline justify-between px-5">
          <h3 className="text-sm font-semibold text-muted-foreground">{title}</h3>
          {aside && <span className="text-xs text-muted-foreground">{aside}</span>}
        </div>
      )}
      <div className="divide-y divide-border overflow-hidden rounded-[20px] bg-card ring-1 ring-border">
        {children}
      </div>
      {note && (
        <p role={noteRole} className="px-1 text-xs text-muted-foreground">
          {note}
        </p>
      )}
    </section>
  )
}

/** The value a row shows where nothing is set, in grey rather than the accent. */
export const NOT_SET = "Not set"

interface SettingsRowProps {
  setupAnchor?: string
  /** An icon, or a drawn mark where the row stands for something with one of its own. */
  icon: LucideIcon | ReactElement
  title: string
  /** What the setting is for: only where the row drills in or its purpose isn't plain. */
  sub?: string
  /** What the setting holds, under the title in the accent colour, or `NOT_SET` in grey. */
  value?: string
  /** A switch at the row's end. */
  checked?: boolean
  onCheckedChange?: (on: boolean) => void
  /** The switch's accessible name where the title alone doesn't tell two rows apart. */
  switchLabel?: string
  /** A switch held while its change is under way. */
  disabled?: boolean
  onClick?: () => void
  danger?: boolean
  accent?: boolean
  /**
   * A control at the row's end that acts in place, on a row that doesn't drill in. Only the
   * update channel's picker trigger takes it (a bottom sheet on a phone, a dropdown on wider
   * screens, exception E13); a value that is picked from drills in.
   */
  end?: ReactNode
}

export function SettingsRow({
  icon: Icon,
  title,
  sub,
  value,
  checked,
  onCheckedChange,
  switchLabel,
  disabled,
  onClick,
  danger,
  accent,
  end,
  setupAnchor,
}: SettingsRowProps) {
  const toggle = checked !== undefined
  const body = (
    <>
      <span
        className={cn(
          "inline-flex size-9 shrink-0 items-center justify-center rounded-xl",
          danger
            ? "bg-destructive/10 text-destructive-ink"
            : accent
              ? "bg-(--hub-soft) text-(--hub-fg)"
              : "bg-muted text-muted-foreground",
        )}
      >
        {isValidElement(Icon) ? Icon : <Icon className="size-4.5" aria-hidden />}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block text-base",
            danger && "text-destructive-ink",
            accent && "text-(--hub-fg)",
          )}
        >
          {title}
        </span>
        {value && (
          <span
            className={cn(
              "block text-[13px]",
              value === NOT_SET ? "text-muted-foreground" : "text-(--hub-fg)",
            )}
          >
            {value}
          </span>
        )}
        {sub && <span className="block text-[13px] text-muted-foreground">{sub}</span>}
      </span>
    </>
  )
  if (toggle)
    return (
      <label
        data-setup-anchor={setupAnchor}
        className="flex min-h-[60px] items-center gap-3 px-4 py-2"
      >
        {body}
        <Switch
          checked={checked}
          onCheckedChange={onCheckedChange}
          disabled={disabled}
          aria-label={switchLabel ?? title}
          className="data-checked:bg-(--hub)"
        />
      </label>
    )
  // A row that only says something isn't a button, so it reads and looks as text.
  if (!onClick)
    return (
      <div
        data-setup-anchor={setupAnchor}
        className="flex min-h-[60px] items-center gap-3 px-4 py-2"
      >
        {body}
        {end}
      </div>
    )
  return (
    <button
      type="button"
      onClick={onClick}
      data-setup-anchor={setupAnchor}
      disabled={disabled}
      className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2 text-left hover:bg-accent disabled:opacity-50 disabled:hover:bg-transparent"
    >
      {body}
    </button>
  )
}

/** Three tiles that count what needs you, what is working and what runs later today; each opens Threads. */
export function RightNow({
  waiting,
  working,
  later,
  onOpen,
}: {
  waiting: number
  working: number
  later: number
  onOpen?: () => void
}) {
  const tiles = [
    [waiting, "Needs you", "text-info"],
    [working, "Working now", "text-(--hub-fg)"],
    [later, "Later today", "text-foreground"],
  ] as const
  return (
    <div className="grid grid-cols-3 gap-2">
      {tiles.map(([n, t, tone]) => (
        <button
          key={t}
          type="button"
          onClick={onOpen}
          className="flex min-h-20 flex-col items-start justify-between rounded-2xl bg-card p-3 text-left ring-1 ring-border hover:bg-accent"
        >
          <span className={cn("text-2xl font-semibold", tone)}>{n}</span>
          <span className="text-xs text-muted-foreground">{t}</span>
        </button>
      ))}
    </div>
  )
}

/** Soul, User and Memory, each with the date it changed; a Gots CLI host keeps no Soul. */
export function FileTiles({
  files,
  disabled,
  onOpen,
}: {
  files: { title: string; sub: string; when: string; icon: LucideIcon }[]
  /** While the files are still on their way, the tiles hold still. */
  disabled?: boolean
  onOpen?: (title: string) => void
}) {
  return (
    <div className={cn("grid gap-2", files.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
      {files.map(({ title, sub, when, icon: Icon }) => (
        <button
          key={title}
          type="button"
          aria-label={`${title}, ${sub}, ${when}`}
          disabled={disabled}
          onClick={() => onOpen?.(title)}
          className="flex min-h-24 flex-col items-start gap-1 rounded-2xl bg-card p-3 text-left ring-1 ring-border hover:bg-accent disabled:opacity-60 disabled:hover:bg-card"
        >
          <Icon aria-hidden className="size-5 text-(--hub-fg)" />
          <span className="text-sm font-semibold">{title}</span>
          <span className="text-[11px] text-muted-foreground">{when}</span>
        </button>
      ))}
    </div>
  )
}
