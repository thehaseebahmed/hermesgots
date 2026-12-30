/** Sample sidebar statuses and thread groups; the app supplies its real host values. */
import { CodeXmlIcon, HistoryIcon, LayersIcon, type LucideIcon } from "lucide-react"
import type { HubPlaceId } from "@/lib/place-order"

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
  done?: boolean
  /** The bot doing it, for a super agent's list. */
  bot?: string
}

export interface SideGroup {
  name: string
  note?: string
  urgent?: boolean
  rows: SideRow[]
}

export const TODAY: SideGroup[] = [
  {
    name: "Needs you",
    urgent: true,
    rows: [
      {
        title: "Heat pump quotes",
        line: "Which installer visits first?",
        icon: LayersIcon,
        tone: "info",
        bot: "hermes",
      },
    ],
  },
  {
    name: "Working",
    note: "2",
    rows: [
      {
        title: "Fix the router’s DNS",
        line: "Step 3 of 5",
        icon: LayersIcon,
        working: true,
        bot: "scout",
      },
      {
        title: "Smoother drawer in Gots",
        line: "Code · checks running",
        icon: CodeXmlIcon,
        working: true,
        bot: "courier",
      },
    ],
  },
  {
    name: "Idle",
    note: "1",
    rows: [
      {
        title: "Morning brief",
        line: "Sent to Chat at 7:00",
        icon: HistoryIcon,
        done: true,
        bot: "hermes",
      },
    ],
  },
  {
    name: "Later",
    note: "20:00",
    rows: [
      {
        title: "Bin reminder",
        line: "Paper and plastic this week",
        icon: HistoryIcon,
        bot: "hermes",
      },
    ],
  },
  {
    name: "Done",
    note: "6",
    rows: [
      {
        title: "Tidy the changelog",
        line: "Resolved today at 13:50",
        icon: CodeXmlIcon,
        done: true,
        bot: "hermes",
      },
      {
        title: "Gym membership",
        line: "Archived today at 13:40",
        icon: HistoryIcon,
        done: true,
        bot: "hermes",
      },
      {
        title: "Renew the domain",
        line: "Resolved today at 13:10",
        icon: CodeXmlIcon,
        done: true,
        bot: "hermes",
      },
      {
        title: "Kitchen tap drip",
        line: "Archived today at 12:40",
        icon: HistoryIcon,
        done: true,
        bot: "hermes",
      },
      {
        title: "Clear the downloads folder",
        line: "Archived today at 11:55",
        icon: HistoryIcon,
        done: true,
        bot: "hermes",
      },
      {
        title: "Old invoice",
        line: "Archived today at 10:20",
        icon: HistoryIcon,
        done: true,
        bot: "hermes",
      },
    ],
  },
]

export const ALL: SideGroup[] = [
  {
    name: "Needs you",
    note: "1",
    urgent: true,
    rows: [
      {
        title: "Heat pump quotes",
        line: "Which installer visits first?",
        icon: LayersIcon,
        tone: "info",
      },
    ],
  },
  {
    name: "This week",
    note: "9",
    rows: [
      { title: "Fix the router’s DNS", line: "Working", icon: LayersIcon, working: true },
      { title: "Holiday photo album", line: "Done yesterday", icon: LayersIcon, done: true },
      { title: "New lights in the hall", line: "Done Monday", icon: LayersIcon, done: true },
    ],
  },
  {
    name: "Earlier",
    note: "13",
    rows: [
      { title: "Cheaper energy contract", line: "Done in November", icon: LayersIcon, done: true },
    ],
  },
]

export const AWAY: SideGroup[] = [
  {
    name: "Needs you",
    urgent: true,
    rows: [
      {
        title: "Heat pump quotes",
        line: "Answer when Hermes is back",
        icon: LayersIcon,
        tone: "info",
      },
    ],
  },
  {
    name: "Paused",
    note: "Hermes is offline",
    rows: [
      {
        title: "Fix the router’s DNS",
        line: "Picks up when Hermes is back",
        icon: LayersIcon,
        done: true,
      },
      { title: "Smoother drawer in Gots", line: "Code · paused", icon: CodeXmlIcon, done: true },
    ],
  },
  {
    name: "Later",
    note: "20:00",
    rows: [{ title: "Bin reminder", line: "Runs if Hermes is back by then", icon: HistoryIcon }],
  },
]

export const TONE_CLASS: Record<LineTone, string> = {
  muted: "text-muted-foreground",
  info: "text-info",
  hub: "text-(--hub-fg)",
  danger: "text-destructive-ink",
  green: "text-primary dark:text-success",
}
