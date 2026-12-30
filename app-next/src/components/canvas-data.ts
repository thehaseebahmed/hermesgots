/**
 * What the Canvas board draws: pages a bot made, each with at most one widget, which can stand in
 * Canvas's list in place of the canvas's card when you choose. A canvas is the host's record (`plugin/canvases.py`): a
 * title, a mark, the version it's at, whether it's pinned, archived or came from the Gallery, and the
 * build working on it, if one is. A widget is the host's picture of the canvas, drawn at 2×2, 4×2 or
 * 4×4 and refreshed every 15 minutes to a day, or by hand.
 *
 * The screens draw the same shapes from the host (`screens/canvas-place.tsx`) and from the board's
 * seed here, so every story reads the same.
 */
import {
  BookOpenIcon,
  BookmarkIcon,
  CalculatorIcon,
  CalendarIcon,
  FootprintsIcon,
  FrameIcon,
  GiftIcon,
  HeartIcon,
  HouseIcon,
  LeafIcon,
  PlaneIcon,
  RepeatIcon,
  ShoppingCartIcon,
  Trash2Icon,
  WalletIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react"

import type { HostPhase } from "@/lib/canvas-host"
import { inOrder } from "@/lib/canvas-order"
import { WIDGET_SIZES, type WidgetSize } from "@/lib/widget-sizes"

export { WIDGET_SIZES, type WidgetSize }

/** The widget size nearest a span of columns and rows, among the sizes the widget allows. */
export function sizeFor(cols: number, rows: number, sizes: WidgetSize[]): WidgetSize {
  const want: WidgetSize = rows > 1 ? "4x4" : cols > 1 ? "4x2" : "2x2"
  if (sizes.includes(want)) return want
  const rank = (s: WidgetSize) => WIDGET_SIZES.indexOf(s)
  return (
    [...sizes].sort((x, y) => Math.abs(rank(x) - rank(want)) - Math.abs(rank(y) - rank(want)))[0] ??
    want
  )
}

/** A widget's size as the board says it: 2×2. */
export const sizeWords = (size: WidgetSize) => size.replace("x", "×")

/** A tile's pixels, as the host's check draws it (`WIDGET_VIEWPORTS`). */
export const TILE_PX: Record<WidgetSize, [number, number]> = {
  "2x2": [170, 170],
  "4x2": [356, 170],
  "4x4": [356, 356],
}

/** How often a widget can be drawn again, in minutes. 0 is by hand only. */
export const REFRESH: { minutes: number; name: string }[] = [
  { minutes: 15, name: "15 min" },
  { minutes: 30, name: "30 min" },
  { minutes: 60, name: "1 hour" },
  { minutes: 360, name: "6 hours" },
  { minutes: 1440, name: "1 day" },
  { minutes: 0, name: "By hand" },
]

/** A refresh as a line says it: every 30 minutes, every 6 hours, by hand. */
export function refreshWords(minutes: number) {
  if (minutes <= 0) return "by hand"
  if (minutes < 60) return `every ${minutes} minutes`
  if (minutes === 60) return "every hour"
  if (minutes === 1440) return "once a day"
  if (minutes % 60 === 0) return `every ${minutes / 60} hours`
  return `every ${minutes} minutes`
}

export interface WidgetView {
  /** The sizes the bot wrote it for. */
  sizes: WidgetSize[]
  /** The size it is drawn at as the canvas's face, or its default. */
  size: WidgetSize
  /** Minutes between drawings; 0 is by hand. */
  refresh: number
}

/** Where a build is, as the host says it (`plugin/builds.py`). */
/** A build still under way: the host's phases before it ends. */
export type Phase = Exclude<HostPhase, "published" | "failed" | "stopped">

export interface BuildView {
  phase: Phase
  /** The bot's plan, in its own words, once it filed one. */
  plan?: string
  /** What was asked. */
  ask?: string
  /** Whether the ask is for a widget, so the steps say Drawing the widget. */
  widget?: boolean
}

export interface VersionView {
  version: number
  line: string
  /** When it went live, as a line says it. */
  when?: string
  /** Whether the host's checks passed it. */
  checked?: boolean
}

export interface ToolView {
  id: string
  name: string
  what: string
  allowed: boolean
}

export interface CanvasView {
  id: string
  /** The bot whose canvas it is. */
  bot: string
  title: string
  /** One lucide icon's name or one emoji; empty is the frame. */
  mark?: string
  /** The hue its tile and thumbnail take. */
  hue: number
  /** The version it's at; 0 before the first is published. */
  version: number
  /** How long ago its page or its data last changed, as a line says it. */
  age: string
  pinned?: boolean
  archived?: boolean
  /** It came from the Gallery or a file, and runs locked down until you trust it. */
  foreign?: boolean
  widget: WidgetView | null
  build?: BuildView
}

/** What a seeded canvas draws on its page and its widget. */
export interface Drawn {
  kpis: [string, string][]
  bars: number[]
  rows: [string, string][]
  /** The widget's own face. */
  value?: string
  sub?: string
  spark?: number[]
  wrows?: [string, string][]
  wage?: string
  history: VersionView[]
  tools: ToolView[]
}

/** The marks the options offer, by lucide's own name. */
export const MARKS: Record<string, LucideIcon> = {
  zap: ZapIcon,
  leaf: LeafIcon,
  footprints: FootprintsIcon,
  wallet: WalletIcon,
  plane: PlaneIcon,
  calculator: CalculatorIcon,
  "book-open": BookOpenIcon,
  "trash-2": Trash2Icon,
  gift: GiftIcon,
  calendar: CalendarIcon,
  house: HouseIcon,
  heart: HeartIcon,
  "shopping-cart": ShoppingCartIcon,
  bookmark: BookmarkIcon,
  repeat: RepeatIcon,
}

/** The icon a mark names, or the frame for none, an emoji or a name the app doesn't carry. */
export const markIcon = (mark?: string): LucideIcon => (mark && MARKS[mark]) || FrameIcon

/** A mark that is an emoji, drawn as text. */
export const isEmoji = (mark?: string) => Boolean(mark && !/^[a-z0-9-]+$/.test(mark))

/** A canvas's hue from its id, for a host's canvas that has none of its own. */
export function hueOf(id: string) {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

const W3: WidgetSize[] = [...WIDGET_SIZES]

export const SEED: (CanvasView & { drawn: Drawn })[] = [
  {
    id: "energy",
    bot: "hermes",
    title: "Energy use",
    mark: "zap",
    hue: 85,
    version: 4,
    age: "10 min ago",
    pinned: true,
    widget: { sizes: W3, size: "4x2", refresh: 30 },
    drawn: {
      value: "8.2 kWh",
      sub: "Today, 12% under usual",
      spark: [3, 4, 6, 5, 8, 7, 4, 3, 5, 9, 7, 5],
      wrows: [
        ["Heat pump", "3.1 kWh"],
        ["Dishwasher", "1.4 kWh"],
        ["Oven", "0.9 kWh"],
      ],
      wage: "10m",
      kpis: [
        ["Today", "8.2 kWh"],
        ["This week", "51 kWh"],
        ["Cost", "€14.30"],
      ],
      bars: [6, 7, 5, 8, 6, 4, 5],
      rows: [
        ["Heat pump", "3.1 kWh"],
        ["Dishwasher", "1.4 kWh"],
        ["Oven", "0.9 kWh"],
      ],
      history: [
        { version: 4, line: "Added the cost card", when: "10 min ago", checked: true },
        { version: 3, line: "A week view", when: "Monday", checked: true },
        { version: 2, line: "Bigger numbers on phones", when: "2 Dec", checked: true },
        { version: 1, line: "First version", when: "28 Nov", checked: true },
      ],
      tools: [
        { id: "home_assistant", name: "Home Assistant", what: "Reads your meters", allowed: true },
      ],
    },
  },
  {
    id: "plants",
    bot: "hermes",
    title: "Plant care",
    mark: "leaf",
    hue: 150,
    version: 2,
    age: "1 h ago",
    widget: { sizes: ["2x2", "4x2"], size: "2x2", refresh: 360 },
    drawn: {
      value: "2",
      sub: "need water today",
      spark: [2, 1, 0, 3, 1, 0, 2],
      wrows: [
        ["Monstera", "Today"],
        ["Fern", "Today"],
      ],
      wage: "1h",
      kpis: [
        ["Plants", "7"],
        ["Water today", "2"],
        ["Next", "Friday"],
      ],
      bars: [2, 1, 0, 3, 1, 0, 2],
      rows: [
        ["Monstera", "Today"],
        ["Fern", "Today"],
        ["Cactus", "In 9 days"],
      ],
      history: [
        { version: 2, line: "A photo per plant", when: "1 h ago", checked: true },
        { version: 1, line: "First version", when: "4 Dec", checked: true },
      ],
      tools: [],
    },
  },
  {
    id: "run",
    bot: "hermes",
    title: "Run log",
    mark: "footprints",
    hue: 25,
    version: 3,
    age: "Yesterday",
    widget: { sizes: ["2x2", "4x2"], size: "2x2", refresh: 60 },
    drawn: {
      value: "12",
      sub: "day streak",
      spark: [2, 3, 3, 5, 4, 6, 5, 7],
      wrows: [
        ["Monday", "5.2 km"],
        ["Saturday", "10 km"],
      ],
      wage: "25m",
      kpis: [
        ["This week", "20 km"],
        ["Streak", "12 days"],
        ["Pace", "5:31 /km"],
      ],
      bars: [5, 0, 5, 0, 0, 10, 0],
      rows: [
        ["Monday", "5.2 km"],
        ["Wednesday", "4.8 km"],
        ["Saturday", "10 km"],
      ],
      history: [
        { version: 3, line: "A pace line", when: "Yesterday", checked: true },
        { version: 2, line: "The streak", when: "9 Dec", checked: true },
        { version: 1, line: "First version", when: "1 Dec", checked: true },
      ],
      tools: [],
    },
  },
  {
    id: "spend",
    bot: "hermes",
    title: "Spending",
    mark: "wallet",
    hue: 255,
    version: 5,
    age: "2 h ago",
    widget: null,
    drawn: {
      kpis: [
        ["December", "€1,240"],
        ["Groceries", "€312"],
        ["Left", "€460"],
      ],
      bars: [4, 6, 3, 7, 5, 8, 4],
      rows: [
        ["Albert Heijn", "€188"],
        ["Jumbo", "€97"],
        ["Market", "€27"],
      ],
      history: [
        { version: 5, line: "Split by shop", when: "2 h ago", checked: true },
        { version: 4, line: "A budget line", when: "Friday", checked: true },
        { version: 3, line: "Receipts from Mail", when: "8 Dec", checked: true },
        { version: 2, line: "Months side by side", when: "3 Dec", checked: true },
        { version: 1, line: "First version", when: "30 Nov", checked: true },
      ],
      tools: [{ id: "gmail_search", name: "Mail", what: "Finds receipts", allowed: true }],
    },
  },
  {
    id: "trip",
    bot: "hermes",
    title: "Lisbon trip",
    mark: "plane",
    hue: 200,
    version: 0,
    age: "Just now",
    widget: null,
    build: {
      phase: "waiting",
      ask: "A plan for 3 days in Lisbon in March",
      plan: "A day-by-day plan for three days, a map of the places, and the costs split by person. I’ll check it fits a phone.",
    },
    drawn: {
      kpis: [
        ["Days", "3"],
        ["Places", "14"],
        ["Each", "€410"],
      ],
      bars: [3, 5, 4, 2, 6, 3, 2],
      rows: [
        ["Day 1", "Alfama"],
        ["Day 2", "Belém"],
        ["Day 3", "Sintra"],
      ],
      history: [],
      tools: [],
    },
  },
  {
    id: "tip",
    bot: "hermes",
    title: "Tip splitter",
    mark: "calculator",
    hue: 300,
    version: 1,
    age: "3 days ago",
    widget: null,
    foreign: true,
    drawn: {
      kpis: [
        ["Bill", "€86.00"],
        ["Tip", "10%"],
        ["Each", "€23.65"],
      ],
      bars: [2, 3, 4, 3, 2, 4, 3],
      rows: [
        ["People", "4"],
        ["Round up", "Yes"],
        ["Each", "€23.65"],
      ],
      history: [{ version: 1, line: "From the Gallery", when: "3 days ago", checked: true }],
      tools: [],
    },
  },
  {
    id: "papers",
    bot: "scout",
    title: "Reading list",
    mark: "book-open",
    hue: 288,
    version: 6,
    age: "5 h ago",
    widget: { sizes: W3, size: "4x2", refresh: 360 },
    drawn: {
      value: "4",
      sub: "papers to read",
      spark: [6, 5, 7, 4, 5, 3, 4],
      wrows: [
        ["Agent memory", "14 pages"],
        ["Tool use survey", "31 pages"],
      ],
      wage: "5h",
      kpis: [
        ["To read", "4"],
        ["Read in December", "9"],
        ["Saved", "62"],
      ],
      bars: [1, 2, 0, 3, 1, 2, 1],
      rows: [
        ["Agent memory", "14 pages"],
        ["Tool use survey", "31 pages"],
        ["Long context", "22 pages"],
      ],
      history: [
        { version: 6, line: "Sort by length", when: "5 h ago", checked: true },
        { version: 1, line: "First version", when: "20 Nov", checked: true },
      ],
      tools: [],
    },
  },
  {
    id: "bins",
    bot: "courier",
    title: "Bin days",
    mark: "trash-2",
    hue: 60,
    version: 2,
    age: "Monday",
    widget: { sizes: ["2x2"], size: "2x2", refresh: 1440 },
    drawn: {
      value: "Paper",
      sub: "Thursday",
      wage: "3h",
      kpis: [
        ["Next", "Paper"],
        ["Day", "Thursday"],
        ["Then", "Plastic"],
      ],
      bars: [1, 0, 0, 1, 0, 0, 0],
      rows: [
        ["Paper", "Thursday"],
        ["Plastic", "Next Tuesday"],
        ["Glass", "2 January"],
      ],
      history: [
        { version: 2, line: "Holiday dates", when: "Monday", checked: true },
        { version: 1, line: "First version", when: "25 Nov", checked: true },
      ],
      tools: [],
    },
  },
  {
    id: "advent",
    bot: "hermes",
    title: "Advent calendar",
    mark: "gift",
    hue: 20,
    version: 2,
    age: "1 Dec",
    widget: null,
    archived: true,
    drawn: {
      kpis: [
        ["Day", "15"],
        ["Opened", "14"],
        ["Left", "9"],
      ],
      bars: [1, 1, 1, 1, 1, 1, 1],
      rows: [],
      history: [
        { version: 2, line: "Snow", when: "1 Dec", checked: true },
        { version: 1, line: "First version", when: "30 Nov", checked: true },
      ],
      tools: [],
    },
  },
]

/** The canvases a seed shows as their widget, and at which size. */
export const SEED_FACES: SeedTile[] = [
  { id: "energy", size: "4x2" },
  { id: "plants", size: "2x2" },
  { id: "run", size: "2x2" },
  { id: "papers", size: "4x2" },
  { id: "bins", size: "2x2" },
]

/** A canvas a story shows as its widget; the app's own choice is `lib/canvas-board.ts`. */
export interface SeedTile {
  /** The canvas whose widget is its face. */
  id: string
  size: WidgetSize
}

/** What a new canvas can start from. */
export const STARTERS = ["A habit tracker", "Split a bill", "A packing list", "My week at a glance"]

/** The steps a build goes through, as the changes say them. */
export function stepsOf(build: BuildView) {
  const at: Record<Phase, number> = {
    planning: 0,
    waiting: 0,
    building: 1,
    checking: 2,
    publishing: 2,
  }
  const now = at[build.phase]
  const names = [
    "Plan",
    build.widget ? "Drawing the widget" : "Building",
    "Checking on phone and tablet",
  ]
  return names.map((name, i) => ({
    name,
    state: i < now ? ("done" as const) : i === now ? ("now" as const) : ("next" as const),
  }))
}

/** What a canvas's header says under its title: when its page or its data last changed, or nothing before it has one. */
export function updatedLine(c: Pick<CanvasView, "version" | "age">): string | undefined {
  if (!c.version || !c.age) return undefined
  return `Updated ${/^(Just now|Yesterday)$/.test(c.age) ? c.age.toLowerCase() : c.age}`
}

/** What a canvas's card says under its title. */
export function cardLine(c: CanvasView): { t: string; tone?: "info" | "work" } {
  if (c.build?.phase === "waiting") return { t: "Waiting for your OK", tone: "info" }
  if (c.build?.phase === "checking" || c.build?.phase === "publishing")
    return { t: "Checking it", tone: "work" }
  if (c.build) return { t: c.version ? "Building a change" : "Building", tone: "work" }
  return { t: c.age }
}

/** The sheet a Canvas screen has open, or none. */
export type CanvasSheet = "" | "widget" | "newwidget" | "options" | "settings" | "delete"

/** Whether a canvas's Settings has anything to hold on this host. */
export function hasSettings(c: {
  canvas: CanvasView
  onRename?: unknown
  onMark?: unknown
  vault?: boolean
  tools: ToolView[]
  onExport?: unknown
}) {
  return Boolean(
    c.onRename ||
      c.onMark ||
      c.vault !== undefined ||
      c.tools.length ||
      (c.onExport && c.canvas.version > 0),
  )
}

/**
 * The canvases the home lists, in the order you arranged them, archived ones after the rest. The
 * ones you haven't placed come first, pinned before the rest; pinning one also puts it first in
 * your order.
 */
export function shownCanvases<T extends CanvasView>(all: T[], order: string[] = []): T[] {
  const ranked = inOrder(
    [...all].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))),
    order,
  )
  return [...ranked.filter((c) => !c.archived), ...ranked.filter((c) => c.archived)]
}

/** The home's lead line: what needs you, what's building, and how many canvases there are. */
export function leadParts(all: CanvasView[]) {
  const waiting = all.filter((c) => c.build?.phase === "waiting").length
  const building = all.filter((c) => c.build && c.build.phase !== "waiting").length
  return [
    ...(waiting
      ? [{ t: `${waiting} ${waiting === 1 ? "needs" : "need"} you. `, tone: "info" as const }]
      : []),
    ...(building ? [{ t: `${building} building. `, tone: "green" as const }] : []),
    { t: `${all.length} ${all.length === 1 ? "canvas" : "canvases"}.` },
  ]
}
