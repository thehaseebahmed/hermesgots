/** Sample sidebar statuses and thread groups; the app supplies its real host values. */
import {
  CodeXmlIcon,
  HistoryIcon,
  LayersIcon,
  MessageCircleIcon,
  type LucideIcon,
} from "lucide-react"
import type { HubPlaceId } from "@/lib/place-order"
import type { SidebarThreadsProps } from "./sidebar-threads"

export type LineTone = "muted" | "info" | "hub" | "danger" | "green"

export interface PlaceLine {
  /** What this hub calls the place, where it isn't the usual name: Lineup's Chat is Bots. */
  name?: string
  line: string
  tone?: LineTone
  dot?: boolean
  /** Research's reading progress, drawn as a ring round its icon. */
  ring?: boolean
}

export const PLACE_LINES: Record<HubPlaceId, PlaceLine> = {
  chat: { line: "" },
  canvas: { line: "4" },
  research: { line: "Reading", ring: true },
  meetings: { line: "Record" },
  shelf: { line: "4 unread", tone: "info", dot: true },
  threads: { line: "" },
  projects: { line: "2 need you", tone: "info" },
  code: { line: "3 need you", tone: "info" },
  routines: { line: "1 failing", tone: "danger" },
  rooms: { line: "1" },
  market: { line: "" },
}

/** No live lines yet: every place is quiet. */
export const NO_LINES: Record<HubPlaceId, PlaceLine> = {
  chat: { line: "" },
  canvas: { line: "" },
  research: { line: "" },
  meetings: { line: "" },
  shelf: { line: "" },
  threads: { line: "" },
  projects: { line: "" },
  code: { line: "" },
  routines: { line: "" },
  rooms: { line: "" },
  market: { line: "" },
}

export const AWAY_LINES: Record<HubPlaceId, PlaceLine> = {
  chat: { line: "Offline" },
  canvas: { line: "4" },
  research: { line: "" },
  meetings: { line: "" },
  shelf: { line: "" },
  threads: { line: "" },
  projects: { line: "" },
  code: { line: "" },
  routines: { line: "" },
  rooms: { line: "" },
  market: { line: "" },
}

export interface SideRow {
  title: string
  line: string
  icon: LucideIcon
  tone?: LineTone
  working?: boolean
  /** When a routine's answer came, which marks the row as one. */
  when?: string
  /** The bot doing it, for a super agent's list. */
  bot?: string
}

export interface SideGroup {
  name: string
  rows: SideRow[]
}

/** What the sidebar lists under the places: the pinned threads, then the inbox. */
export const SIDE_GROUPS: SideGroup[] = [
  {
    name: "Pinned",
    rows: [
      {
        title: "Smoother drawer in Gots",
        line: "Checks running",
        icon: CodeXmlIcon,
        working: true,
        bot: "courier",
      },
      {
        title: "Holiday packing list",
        line: "Added chargers and the kids’ passports.",
        icon: MessageCircleIcon,
        bot: "hermes",
      },
    ],
  },
  {
    name: "Inbox",
    rows: [
      {
        title: "Heat pump quotes",
        line: "Which installer visits first?",
        icon: LayersIcon,
        tone: "info",
        bot: "hermes",
      },
      {
        title: "Morning brief",
        line: "3 pull requests wait on your review.",
        icon: HistoryIcon,
        when: "7:05",
        bot: "hermes",
      },
      {
        title: "Lisbon fares",
        line: "Returns start at €86 on Tuesday.",
        icon: HistoryIcon,
        when: "7:00",
        bot: "scout",
      },
    ],
  },
]

/** The same list as the rail's Inbox opens it. */
export const SIDE_THREADS: SidebarThreadsProps = {
  rows: SIDE_GROUPS.flatMap((g) =>
    g.rows
      .filter((r) => !r.when)
      .map((r) => ({
        id: r.title,
        kind: r.working ? ("session" as const) : ("chat" as const),
        title: r.title,
        line: r.line,
        reason: r.line,
        when: "",
        day: 0,
        pinned: g.name === "Pinned",
        state: r.working ? ("working" as const) : r.tone ? ("waiting" as const) : undefined,
      })),
  ),
  answers: SIDE_GROUPS.flatMap((g) => g.rows)
    .filter((r) => r.when)
    .map((r, i) => ({ id: r.title, name: r.title, line: r.line, at: -i, when: r.when! })),
  onOpen: () => undefined,
}

/** The same while the bot is away: its work is paused, and what it said still reads. */
export const AWAY: SideGroup[] = [
  {
    name: "Pinned",
    rows: [
      { title: "Smoother drawer in Gots", line: "Paused", icon: CodeXmlIcon },
      {
        title: "Holiday packing list",
        line: "Added chargers and the kids’ passports.",
        icon: MessageCircleIcon,
      },
    ],
  },
  {
    name: "Inbox",
    rows: [
      {
        title: "Heat pump quotes",
        line: "Answer when Hermes is back",
        icon: LayersIcon,
        tone: "info",
      },
      {
        title: "Morning brief",
        line: "3 pull requests wait on your review.",
        icon: HistoryIcon,
        when: "7:05",
      },
    ],
  },
]

export const TONE_CLASS: Record<LineTone, string> = {
  muted: "text-muted-foreground",
  info: "text-info",
  hub: "text-(--hub-fg)",
  danger: "text-destructive-ink",
  green: "text-primary dark:text-success",
}
