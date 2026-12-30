/**
 * The marketplace's browsing pieces: a listing's picture, its row and its Add, a shelf, the
 * catalogue's covers, what is installed, and the kinds it can be narrowed to. Rows stand on the page
 * itself, with no card round them, and a shelf takes as many columns as its own width holds.
 */
import {
  BadgeCheckIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  PlusIcon,
  type LucideIcon,
} from "lucide-react"
import type { ReactNode, Ref } from "react"

import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { hueOf } from "./canvas-data"
import { CanvasMark } from "./canvas-parts"
import { CoinFace } from "./coin-face"
import { KIND_NAME, type MarketItem, type MarketTab, type Shelf, type Tint } from "./market-item"
import { MARKET_MARKS, type MarketMark } from "./market-marks"
import { usePicture, useScreen } from "./market-picture"
import { PillTabs } from "./pill-tabs"
import { Spinner } from "./ui/spinner"

const TINTS: Record<Tint, string> = {
  green: "bg-(--chart-1)/16 text-(--chart-1)",
  orange: "bg-(--chart-2)/16 text-(--chart-2)",
  blue: "bg-(--chart-3)/16 text-(--chart-3)",
  violet: "bg-(--chart-4)/16 text-(--chart-4)",
  teal: "bg-(--chart-5)/16 text-(--chart-5)",
}

/** Whether a brand's colour is light enough that its mark is drawn dark on it. */
function isLight(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16))
  return (r * 299 + g * 587 + b * 114) / 1000 > 165
}

/** A listing's picture: its brand's mark, else the one the host found, else a glyph on a tint. */
export function ItemIcon({
  item,
  size = 48,
  className,
}: {
  item: MarketItem
  size?: number
  className?: string
}) {
  const mark: MarketMark | undefined = item.mark && MARKET_MARKS[item.mark]
  const Glyph = item.glyph ?? PlusIcon
  const picture = usePicture(item)
  // A canvas wears the mark it wears in Canvas, on the hue its slug gives it there.
  if (item.kind === "canvas")
    return (
      <CanvasMark
        mark={item.canvasMark}
        hue={hueOf(item.id.slice("canvas:".length))}
        size={size}
        className={className}
      />
    )
  // Other people's artwork keeps its own colours in every theme: DESIGN.md's one exception to tokens.
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden",
        "after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-foreground/10 after:ring-inset",
        !mark && (picture ? "bg-white" : TINTS[item.tint ?? "blue"]),
        className,
      )}
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.27,
        ...(mark && { backgroundColor: mark.hex, color: isLight(mark.hex) ? "#000" : "#fff" }),
      }}
    >
      {mark ? (
        <svg viewBox="0 0 24 24" fill="currentColor" style={{ width: size * 0.54 }}>
          <path d={mark.path} />
        </svg>
      ) : picture ? (
        <img
          src={picture}
          alt=""
          // A logo is a bare shape with nothing round it, where an icon fills its square.
          className={item.logo ? "size-[68%] object-contain" : "size-full object-cover"}
        />
      ) : (
        <Glyph style={{ width: size * 0.5, height: size * 0.5 }} strokeWidth={1.75} />
      )}
    </span>
  )
}

/** The tick beside a name that Hermes or its catalogue vouches for. */
export function Vouched({ item, className }: { item: MarketItem; className?: string }) {
  if (!item.vouched) return null
  return (
    <BadgeCheckIcon
      role="img"
      aria-label={item.vouched}
      className={cn("size-4 shrink-0 text-info-ink", className)}
    />
  )
}

export type AddState = "open" | "adding" | "added"

/** The bots that have something, as their faces side by side. */
export function Coins({
  bots,
  size = 24,
  most = 3,
}: {
  bots: Bot[]
  size?: number
  most?: number
}) {
  const over = bots.length - most
  return (
    <span
      role="img"
      aria-label={`On ${bots.map((bot) => bot.name).join(", ")}`}
      className="inline-flex shrink-0 items-center gap-0.5"
    >
      {bots.slice(0, over > 0 ? most - 1 : most).map((bot) => (
        <CoinFace key={bot.id} coin={bot} size={size} cue={false} />
      ))}
      {over > 0 && (
        <span
          className="inline-flex items-center justify-center rounded-full bg-muted text-[11px] font-semibold"
          style={{ width: size, height: size }}
        >
          +{over + 1}
        </span>
      )}
    </span>
  )
}

/** A round button with an icon in place of its words, which its name says. */
export function RoundButton({
  icon: Icon,
  label,
  tone = "quiet",
  busy,
  disabled,
  onClick,
}: {
  icon: LucideIcon
  label: string
  tone?: "quiet" | "danger"
  busy?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled || busy}
      onClick={onClick}
      className={cn(
        "inline-flex size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-50",
        tone === "danger"
          ? "text-destructive-ink hover:bg-destructive/10"
          : "bg-muted hover:bg-accent",
      )}
    >
      {busy ? <Spinner className="size-5" /> : <Icon className="size-5" aria-hidden />}
    </button>
  )
}

/**
 * A row's Add: a plus, a spinner while the host adds it, then a tick. In Lineup the bots that have it
 * stand there instead, and a tap on them offers it to the others.
 */
export function AddButton({
  item,
  state,
  owners = [],
  onAdd,
}: {
  item: MarketItem
  state: AddState
  owners?: Bot[]
  onAdd: () => void
}) {
  if (owners.length && state !== "adding")
    return state === "added" ? (
      <span className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center">
        <Coins bots={owners} />
      </span>
    ) : (
      <button
        type="button"
        aria-label={`Add ${item.name} to another bot`}
        onClick={onAdd}
        className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"
      >
        <Coins bots={owners} />
      </button>
    )
  if (state === "added")
    return (
      <span className="inline-flex size-11 shrink-0 items-center justify-center text-muted-foreground">
        <CheckIcon role="img" aria-label="Added" className="size-5" />
      </span>
    )
  return (
    <button
      type="button"
      aria-label={state === "adding" ? `Adding ${item.name}` : `Add ${item.name}`}
      disabled={state === "adding"}
      onClick={onAdd}
      className="group/add inline-flex size-11 shrink-0 items-center justify-center rounded-full"
    >
      <span className="inline-flex size-9 items-center justify-center rounded-full bg-muted group-hover/add:bg-accent">
        {state === "adding" ? <Spinner className="size-4.5" /> : <PlusIcon className="size-5" />}
      </span>
    </button>
  )
}

/**
 * One listing on the page: its picture, then two lines, its name and what it does. Under its
 * cover, which is its picture, it has no other, and what it does may take a second line.
 */
export function MarketRow({
  item,
  mixed,
  covered,
  state,
  owners,
  onOpen,
  onAdd,
}: {
  item: MarketItem
  /** The list holds more than one kind, so the name is followed by which this is. */
  mixed?: boolean
  /** It stands under its cover. */
  covered?: boolean
  state: AddState
  /** The bots that have it, in Lineup. */
  owners?: Bot[]
  onOpen: () => void
  onAdd: () => void
}) {
  // A borrowed logo says what it works with, so who made it is said beside the name.
  const beside = item.logo && item.by ? item.by : mixed && KIND_NAME[item.kind]
  return (
    <div className="-mr-1 -ml-2 flex min-w-0 items-center gap-1">
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "flex min-h-15 min-w-0 flex-1 gap-3.5 rounded-2xl px-2 py-2 text-left hover:bg-accent",
          covered ? "items-start" : "items-center",
        )}
      >
        {!covered && <ItemIcon item={item} size={44} />}
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-medium">{item.name}</span>
            <Vouched item={item} />
            {beside && (
              <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">
                {beside}
              </span>
            )}
          </span>
          <span
            className={cn(
              "text-sm leading-snug text-muted-foreground",
              covered ? "line-clamp-2" : "block truncate",
            )}
          >
            {item.does}
          </span>
        </span>
      </button>
      <AddButton item={item} state={state} owners={owners} onAdd={onAdd} />
    </div>
  )
}

/** Rows in as many columns as their own width holds: one on a phone, two, then three. */
export function RowGrid({ children, label }: { children: ReactNode; label?: string }) {
  const Rows = label ? "ul" : "div"
  return (
    <Rows
      aria-label={label}
      className="grid grid-cols-1 gap-x-8 gap-y-0.5 @min-[640px]:grid-cols-2 @min-[1000px]:grid-cols-3"
    >
      {children}
    </Rows>
  )
}

/** A shelf: its name, which opens the whole of it, over its first few listings. */
export function ShelfBlock({
  shelf,
  onOpen,
  row,
}: {
  shelf: Shelf
  onOpen: () => void
  row: (item: MarketItem) => ReactNode
}) {
  return (
    <section className="flex flex-col gap-1">
      <h2>
        <button
          type="button"
          onClick={onOpen}
          className="-mx-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-lg font-semibold whitespace-nowrap hover:bg-accent"
        >
          {shelf.title}
          <ChevronRightIcon className="size-4.5 text-muted-foreground" aria-hidden />
        </button>
      </h2>
      {/* A phone's shelf stops at four; the wider ones fill their rows with six. */}
      <div className="[&>div>*:nth-child(n+5)]:hidden @min-[640px]:[&>div>*:nth-child(n+5)]:flex">
        <RowGrid>{shelf.items.map(row)}</RowGrid>
      </div>
    </section>
  )
}

/** The catalogue's own picture of a plugin, 2:1. It keeps its room while it loads or if it can't. */
export function Cover({ item, className }: { item: MarketItem; className?: string }) {
  const src = usePicture(item, true)
  return (
    <span
      className={cn(
        "relative block aspect-[2/1] w-full overflow-hidden rounded-3xl bg-terminal",
        className,
      )}
    >
      {src && <img src={src} alt="" className="absolute inset-0 size-full object-cover" />}
    </span>
  )
}

/** One phone screenshot of a canvas. It keeps a phone's shape while it loads or if it can't. */
function Screen({ item, number }: { item: MarketItem; number: number }) {
  const src = useScreen(item, number)
  return (
    <span className="relative block aspect-[390/844] w-44 shrink-0 snap-start overflow-hidden rounded-3xl border bg-muted @min-[640px]:w-52">
      {src && (
        <img
          src={src}
          alt={`${item.name}, screenshot ${number}`}
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </span>
  )
}

/** A Gallery canvas's screenshots in one line that scrolls sideways, in the app's light or dark. */
export function Screens({ item }: { item: MarketItem }) {
  const count = Array.isArray(item.screens) ? item.screens.length : (item.screens ?? 0)
  if (!count) return null
  return (
    <div className="-mx-4 flex snap-x snap-mandatory scroll-px-4 [scrollbar-width:none] gap-3 overflow-x-auto px-4 @min-[640px]:mx-0 @min-[640px]:scroll-px-0 @min-[640px]:px-0">
      {Array.from({ length: count }, (_, at) => (
        <Screen key={at} item={item} number={at + 1} />
      ))}
    </div>
  )
}

/** Hermes's picks: a phone shows one, a wider page two or three, each picture over its row. */
export function CoverPicks({
  items,
  onOpen,
  row,
}: {
  items: MarketItem[]
  onOpen: (item: MarketItem) => void
  row: (item: MarketItem) => ReactNode
}) {
  return (
    <div className="grid grid-cols-1 gap-x-8 @min-[640px]:grid-cols-2 @min-[1000px]:grid-cols-3">
      {items.map((item, at) => (
        <div
          key={item.id}
          className={cn(
            "min-w-0 flex-col gap-1",
            at === 0 ? "flex" : at === 1 ? "hidden @min-[640px]:flex" : "hidden @min-[1000px]:flex",
          )}
        >
          <button type="button" aria-label={`Open ${item.name}`} onClick={() => onOpen(item)}>
            <Cover item={item} />
          </button>
          {row(item)}
        </div>
      ))}
    </div>
  )
}

/** What the marketplace, and what is installed, can be narrowed to. */
const TAB_NAME: Record<MarketTab, string> = {
  discover: "All",
  skills: "Skills",
  mcp: "MCP servers",
  plugins: "Plugins",
  canvases: "Canvases",
}

/** The switch between the kinds. */
export function KindTabs({
  tabs,
  tab,
  onTab,
}: {
  tabs: readonly MarketTab[]
  tab: MarketTab
  onTab: (tab: MarketTab) => void
}) {
  return (
    <PillTabs
      label="Kind"
      tabs={tabs.map((value) => ({ value, label: TAB_NAME[value] }))}
      value={tab}
      onChange={onTab}
    />
  )
}

/** Whose installed things are shown, and the way to change it. */
export function BotFilter({
  bot,
  ref,
  onClick,
}: {
  /** The one bot they are narrowed to. */
  bot?: Bot
  ref?: Ref<HTMLButtonElement>
  onClick: () => void
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-haspopup="menu"
      aria-label={`Installed on ${bot?.name ?? "all bots"}. Change`}
      onClick={onClick}
      className="inline-flex h-11 max-w-[50%] min-w-0 items-center gap-2 rounded-full bg-muted px-3.5 text-sm font-medium hover:bg-accent"
    >
      {bot && <CoinFace coin={bot} size={24} cue={false} />}
      <span className="truncate">{bot?.name ?? "All bots"}</span>
      <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
}

/** One installed thing in the strip at the top of the marketplace. */
export interface InstalledTile {
  item: MarketItem
  /** The bots that have it, in Lineup. */
  owners?: Bot[]
  /** It stopped on a step only the reader can take. */
  waits?: boolean
}

/** What is installed, as pictures in one line that scrolls sideways; its title opens the whole list. */
export function InstalledStrip({
  tiles,
  onOpen,
  onAll,
}: {
  tiles: InstalledTile[]
  onOpen: (item: MarketItem) => void
  onAll: () => void
}) {
  return (
    <section className="flex flex-col gap-1">
      <h2>
        <button
          type="button"
          onClick={onAll}
          className="-mx-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-lg font-semibold whitespace-nowrap hover:bg-accent"
        >
          Installed
          <ChevronRightIcon className="size-4.5 text-muted-foreground" aria-hidden />
        </button>
      </h2>
      <ul className="-mx-4 flex [scrollbar-width:none] gap-1 overflow-x-auto px-2 @min-[640px]:-mx-2 @min-[640px]:px-0">
        {tiles.map(({ item, owners, waits }) => (
          <li key={item.id} className="shrink-0">
            <button
              type="button"
              aria-label={[
                item.name,
                owners && `on ${owners.map((bot) => bot.name).join(", ")}`,
                waits && "needs you",
              ]
                .filter(Boolean)
                .join(", ")}
              onClick={() => onOpen(item)}
              className="flex w-20 flex-col items-center gap-1.5 rounded-2xl px-1 py-2 hover:bg-accent"
            >
              <span className="relative inline-flex">
                <ItemIcon item={item} size={52} />
                {waits && (
                  <span className="absolute -top-1 -right-1 size-3 rounded-full bg-info ring-2 ring-background" />
                )}
              </span>
              <span className="w-full truncate text-center text-xs">{item.name}</span>
              {owners && <Coins bots={owners} size={20} />}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
