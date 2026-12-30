/**
 * What the Projects board draws: the projects on Hermes's server, and the Gots app's board, as the
 * canvas seeds them. Every field is one the host or plugin already keeps (a project's name, goal,
 * repositories and sessions; a pull request's state; a meeting's action items; issues marked ready
 * for the bot) except the live words on a working card, which need plugin work.
 */
import { GREEN_FILL, type Flow, type Tone } from "./work-marks"
import type { ProjectActivityTime, PullRequest } from "@/lib/project-board"

export interface Project {
  id: string
  name: string
  goal: string
  hue: number
  lobes: number
  phase: number
  repos: [string, string][]
  /** The agents (profiles) attached to it, where the host shares projects between them. */
  agents?: string[]
  /** The bot that worked on it last, whose face a super agent's card wears. */
  who: string
  needs?: boolean
  archived?: boolean
  /** How many of its sessions and items are in each state, in the order its pills show them. */
  flow?: [Flow, number][]
  last: string
  /** Compact age stays visible independently of the message; the full age is read out. */
  lastTime?: ProjectActivityTime
}

const FLOW_WORDS: Record<Flow, (n: number) => string> = {
  needs: (n) => `${n} ${n === 1 ? "needs" : "need"} you`,
  working: (n) => `${n} working`,
  todo: (n) => `${n} to do`,
  rest: (n) => `${n} resting`,
}

/** A flow pill's words: "3 need you", "2 working", "6 to do", "1 resting". */
export const flowWords = (f: Flow, n: number) => FLOW_WORDS[f](n)

/** How many of a project's sessions and items are in one state. */
export const flowOf = (p: Project, f: Flow) => p.flow?.find(([k]) => k === f)?.[1] ?? 0

/** What a project is doing, in a word, as its card says it to a screen reader. */
export function flowWord(p: Project, cloning?: boolean) {
  if (cloning) return "cloning"
  if (p.needs) return "needs you"
  return flowOf(p, "working") ? "working" : "quiet"
}

export const PROJECTS_ON_HOST: Record<string, Project> = {
  gots: {
    id: "gots",
    name: "Gots app",
    goal: "The Gots app and its Hermes plugin",
    hue: 150,
    lobes: 7,
    phase: 0.2,
    repos: [["gotsfather/hermesgots", "main"]],
    who: "hermes",
    needs: true,
    flow: [
      ["needs", 3],
      ["working", 2],
      ["todo", 6],
    ],
    last: "Latest: #212 checks passed",
    lastTime: { short: "6m ago", full: "6 minutes ago" },
  },
  website: {
    id: "website",
    name: "Website",
    goal: "Personal site and blog",
    hue: 255,
    lobes: 5,
    phase: 0.6,
    repos: [["gotsfather/site", "main"]],
    who: "scout",
    needs: true,
    flow: [["needs", 1]],
    last: "Latest: #18 checks passed",
    lastTime: { short: "1d ago", full: "1 day ago" },
  },
  homelab: {
    id: "homelab",
    name: "Homelab",
    goal: "Router, DNS and the home server",
    hue: 30,
    lobes: 9,
    phase: 0.4,
    repos: [["gotsfather/homelab", "main"]],
    who: "scout",
    flow: [
      ["working", 1],
      ["todo", 1],
    ],
    last: "Latest: Hermes is changing the DNS settings",
    lastTime: { short: "12m ago", full: "12 minutes ago" },
  },
  recipes: {
    id: "recipes",
    name: "Family recipes",
    goal: "Our recipe book, kept as notes",
    hue: 70,
    lobes: 6,
    phase: 0.1,
    repos: [],
    who: "hermes",
    last: "Last worked",
    lastTime: { short: "2d ago", full: "2 days ago" },
  },
  hass: {
    id: "hass",
    name: "Home Assistant",
    goal: "Automations for the house",
    hue: 205,
    lobes: 8,
    phase: 0.7,
    repos: [["gotsfather/hass-config", "main"]],
    who: "atlas",
    flow: [["rest", 1]],
    last: "Last worked",
    lastTime: { short: "21d ago", full: "21 days ago" },
  },
  oldblog: {
    id: "oldblog",
    name: "Old blog",
    goal: "The 2019 blog, kept for its posts",
    hue: 320,
    lobes: 5,
    phase: 0.3,
    repos: [["gotsfather/old-blog", "master"]],
    who: "hermes",
    archived: true,
    last: "Archived in October",
  },
  holiday: {
    id: "holiday",
    name: "Holiday planner 2025",
    goal: "Last summer’s road trip",
    hue: 110,
    lobes: 7,
    phase: 0.9,
    repos: [],
    who: "hermes",
    archived: true,
    last: "Archived in September",
  },
  invoices: {
    id: "invoices",
    name: "Invoices",
    goal: "Monthly invoices and receipts",
    hue: 85,
    lobes: 6,
    phase: 0.5,
    repos: [],
    who: "ledger",
    last: "Last worked",
    lastTime: { short: "5d ago", full: "5 days ago" },
  },
  parcels: {
    id: "parcels",
    name: "Parcel tracker",
    goal: "Follows parcels from the inbox",
    hue: 0,
    lobes: 9,
    phase: 0.15,
    repos: [["gotsfather/parcels", "main"]],
    who: "courier",
    flow: [["working", 1]],
    last: "Latest: writing the tracking page",
    lastTime: { short: "now", full: "just now" },
  },
}

/** The home's order: pinned first, as today. */
export const HOME_ORDER = ["gots", "website", "homelab", "recipes", "hass"]
export const ARCHIVED = ["oldblog", "holiday"]
/** A super agent's home: every server's projects, by server. Future. */
export const SHELVES = [
  { name: "Home server", note: "Hermes, Scout, Atlas", ids: HOME_ORDER },
  { name: "Office VPS", note: "Ledger, Courier", ids: ["parcels", "invoices"] },
]

export type Lane = "needs" | "working" | "todo" | "done"

/** What a lane card's button does, whatever its words say. */
export type CardAct = "plan" | "open" | "failed" | "github" | "start"

export interface LaneCardData {
  id: string
  title: string
  sub: string
  /**
   * Where a To do card came from: a meeting and the moment in it, or an issue. `from` is how a
   * session started from it names it: the meeting, or the issue's number.
   */
  source?: { kind: "meeting" | "issue"; t: string; from: string }
  tone?: "info" | "green" | "muted"
  spin?: boolean
  faded?: boolean
  /** Finished work that sits in Done. */
  done?: boolean
  /** When it last moved, in the card's own foot words ("Updated Nov 2024"). */
  stamp?: string
  /** The GitHub issue the card stands for. */
  issueNumber?: number
  /** Labels the card's issue carries. */
  labels?: string[]
  /** GitHub label colours by label name. */
  labelColors?: Record<string, string>
  /** Checklist or to-do list progress, when the card has tasks. */
  tasks?: { done: number; total: number }
  /** Pull requests the card's PR icon opens. */
  prs?: PullRequest[]
  /** Its pill buttons, the first in ink. */
  acts?: { id: CardAct; t: string }[]
  /** A meeting's action item can be ticked off. */
  tick?: boolean
  /** An issue that waits on another can't start yet. */
  blocked?: boolean
}

const PR = {
  open: {
    repo: "gotsfather/hermesgots",
    number: 212,
    title: "Roster on tablet",
    state: "open",
    checks: "success",
    url: "https://github.com/gotsfather/hermesgots/pull/212",
  },
  failed: {
    repo: "gotsfather/hermesgots",
    number: 214,
    title: "Fix the sync test",
    state: "open",
    checks: "failure",
    url: "https://github.com/gotsfather/hermesgots/pull/214",
  },
  merged: {
    repo: "gotsfather/hermesgots",
    number: 209,
    title: "Smoother drawer, part 1",
    state: "merged",
    checks: "success",
    url: "https://github.com/gotsfather/hermesgots/pull/209",
    mergedAt: 1_767_225_600_000,
  },
} satisfies Record<string, PullRequest>

export const GOTS_BOARD: Record<Lane, LaneCardData[]> = {
  needs: [
    {
      id: "drawer",
      title: "Smoother drawer",
      sub: "Hermes wrote a plan and waits for your go",
      tone: "info",
      issueNumber: 265,
      labels: ["enhancement", "app-next", "design"],
      tasks: { done: 1, total: 3 },
      stamp: "Updated Nov 2026",
      acts: [{ id: "plan", t: "Read the plan" }],
    },
    {
      id: "sync",
      title: "Fix the sync test",
      sub: "Checks failed on #214",
      tone: "info",
      issueNumber: 214,
      labels: ["bug", "checks", "plugin", "extra"],
      tasks: { done: 2, total: 4 },
      stamp: "Updated Oct 2026",
      prs: [PR.failed],
      acts: [{ id: "failed", t: "See what failed" }],
    },
    {
      id: "roster",
      title: "Roster on tablet",
      sub: "#212 checks passed",
      tone: "info",
      issueNumber: 212,
      labels: ["ready-for-agent", "app-next"],
      tasks: { done: 3, total: 3 },
      stamp: "Updated Nov 2026",
      prs: [PR.open],
      acts: [{ id: "github", t: "Open on GitHub" }],
    },
  ],
  working: [
    {
      id: "storybook",
      title: "Storybook redesign section",
      sub: "Writing the Atoms stories",
      tone: "green",
      spin: true,
      issueNumber: 266,
      labels: ["app-next", "docs", "storybook", "design"],
      tasks: { done: 1, total: 5 },
      stamp: "Updated Nov 2026",
    },
    {
      id: "faces",
      title: "Bot faces in the switcher",
      sub: "Running the tests · 2 sub-agents",
      tone: "green",
      spin: true,
      issueNumber: 267,
      labels: ["app-next", "ui"],
      tasks: { done: 2, total: 4 },
      stamp: "Updated Nov 2026",
    },
    {
      id: "export",
      title: "Meetings export",
      sub: "Resting since yesterday",
      faded: true,
      issueNumber: 268,
      labels: ["meetings"],
      stamp: "Updated Sep 2026",
    },
  ],
  todo: [
    {
      id: "a1",
      title: "Add a Today view to Threads",
      sub: "Haseeb",
      source: { kind: "meeting", t: "Weekly team sync · 12:04", from: "Weekly team sync" },
      tick: true,
      issueNumber: 269,
      labels: ["threads", "today-view", "ui"],
      stamp: "Updated Nov 2026",
      acts: [{ id: "start", t: "Start" }],
    },
    {
      id: "a2",
      title: "Check the plugin version on the office VPS",
      sub: "No owner",
      source: { kind: "meeting", t: "Weekly team sync · 31:40", from: "Weekly team sync" },
      tick: true,
      issueNumber: 270,
      labels: ["plugin", "vps"],
      stamp: "Updated Oct 2026",
      acts: [{ id: "start", t: "Start" }],
    },
    {
      id: "a3",
      title: "Write the release notes for 0.9.5",
      sub: "Haseeb",
      source: { kind: "meeting", t: "Planning call · 04:12", from: "Planning call" },
      tick: true,
      issueNumber: 271,
      labels: ["release"],
      stamp: "Updated Nov 2026",
      acts: [{ id: "start", t: "Start" }],
    },
    {
      id: "i231",
      title: "Dark mode for Canvas",
      sub: "Ready for Hermes",
      source: { kind: "issue", t: "#231 on GitHub", from: "#231" },
      issueNumber: 231,
      labels: ["app-next", "canvas", "dark-mode", "design"],
      tasks: { done: 1, total: 2 },
      stamp: "Updated Nov 2026",
      acts: [{ id: "start", t: "Start" }],
    },
    {
      id: "i229",
      title: "Search in Library",
      sub: "Ready for Hermes",
      source: { kind: "issue", t: "#229 on GitHub", from: "#229" },
      issueNumber: 229,
      labels: ["library", "search"],
      tasks: { done: 0, total: 2 },
      stamp: "Updated Nov 2026",
      acts: [{ id: "start", t: "Start" }],
    },
    {
      id: "i233",
      title: "Offline queue",
      sub: "Waits on #229",
      source: { kind: "issue", t: "#233 on GitHub", from: "#233" },
      issueNumber: 233,
      labels: ["sync", "offline"],
      tasks: { done: 0, total: 3 },
      stamp: "Updated Nov 2026",
      blocked: true,
    },
  ],
  done: [
    {
      id: "d1",
      title: "Smoother drawer, part 1",
      sub: "Merged #209 on Monday",
      faded: true,
      done: true,
      issueNumber: 209,
      labels: ["app-next", "drawer"],
      tasks: { done: 4, total: 4 },
      stamp: "Updated Nov 2026",
      prs: [PR.merged],
    },
    {
      id: "d2",
      title: "Faster thread list",
      sub: "Merged #207 on Sunday",
      faded: true,
      done: true,
      issueNumber: 207,
      labels: ["threads"],
      stamp: "Updated Nov 2026",
    },
    {
      id: "d3",
      title: "Quieter notifications",
      sub: "Merged #205 on Saturday",
      faded: true,
      done: true,
      issueNumber: 205,
      labels: ["notifications"],
      stamp: "Updated Nov 2026",
    },
    {
      id: "d4",
      title: "Fix the share preview",
      sub: "Merged #204 on Saturday",
      faded: true,
      done: true,
      issueNumber: 204,
      labels: ["share"],
      stamp: "Updated Nov 2026",
    },
    {
      id: "d5",
      title: "Plugin 0.9.4 notes",
      sub: "Closed on Friday",
      faded: true,
      done: true,
      issueNumber: 197,
      labels: ["docs"],
      stamp: "Updated Oct 2026",
    },
    {
      id: "d6",
      title: "Thread search speed-up",
      sub: "Merged #201 on Thursday",
      faded: true,
      done: true,
      issueNumber: 201,
      labels: ["threads", "search"],
      stamp: "Updated Oct 2026",
    },
  ],
}

/** GitHub label colours for the prototype's labels; an unlisted label draws the grey dot. */
const LABEL_COLORS: Record<string, string> = {
  enhancement: "a2eeef",
  "app-next": "1d76db",
  design: "d4c5f9",
  bug: "d73a4a",
  checks: "fbca04",
  plugin: "bfd4f2",
  "ready-for-agent": "0e8a16",
  docs: "0075ca",
  storybook: "ff9bce",
  canvas: "fef2c0",
  "dark-mode": "0e8a16",
  library: "c2e0c6",
  search: "d93f0b",
  sync: "0052cc",
  offline: "7a5dc7",
  threads: "bfdadc",
  "today-view": "f9d0c4",
  vps: "e99695",
  release: "d4c5f9",
  drawer: "a2eeef",
  notifications: "e4e669",
  meetings: "5319e7",
}

for (const cards of Object.values(GOTS_BOARD)) {
  for (const card of cards) {
    if (!card.labels?.length) continue
    const colors = Object.fromEntries(
      card.labels.flatMap((label) =>
        LABEL_COLORS[label] ? [[label, LABEL_COLORS[label] as string]] : [],
      ),
    )
    if (Object.keys(colors).length) card.labelColors = colors
  }
}

/** Done shows the last two until you ask for the rest of the week's. */
export const DONE_SHOWN = 2

export const LANES: { key: Lane; name: string; dot: string; tone?: Tone; empty: string }[] = [
  {
    key: "needs",
    name: "Needs you",
    dot: "bg-info",
    tone: "info",
    empty: "Plans to read, failed checks and pull requests whose checks passed show here",
  },
  {
    key: "working",
    name: "Working",
    dot: GREEN_FILL,
    tone: "green",
    empty: "Nothing is running. Ask below to start a session.",
  },
  {
    key: "todo",
    name: "To do",
    dot: "bg-muted-foreground",
    empty: "To-dos from meetings and GitHub issues ready for Hermes show here",
  },
  {
    key: "done",
    name: "Done",
    dot: "bg-merged",
    tone: "merged",
    empty: "Finished work shows here",
  },
]

export const MADE_LATELY = [
  { t: "roster-open.png", image: true },
  { t: "after.png", image: true },
  { t: "plan.md", image: false },
]

export const FILE_GROUPS: { name: string; rows: [string, string, boolean][] }[] = [
  {
    name: "roster-tablet",
    rows: [
      ["roster-open.png", "Today, 06:20", true],
      ["plan.md", "Today, 05:58", false],
    ],
  },
  {
    name: "smoother-drawer",
    rows: [
      ["before.png", "Yesterday", true],
      ["after.png", "Yesterday", true],
      ["notes.md", "Yesterday", false],
    ],
  },
  {
    name: "sync-test",
    rows: [
      ["failure-log.txt", "Monday", false],
      ["fix-plan.md", "Monday", false],
    ],
  },
]

export const USAGE = {
  stats: [
    ["$14.20", "Cost"],
    ["3.1M", "Tokens"],
    ["18", "Sessions"],
  ],
  kinds: [
    ["Input", 41, "bg-usage-input"],
    ["Output", 9, "bg-usage-output"],
    ["Cache write", 12, "bg-usage-cache-write"],
    ["Cache read", 38, "bg-usage-cache-read"],
  ] as [string, number, string][],
  biggest: [
    ["Storybook redesign section", "$3.80"],
    ["Smoother drawer", "$2.95"],
    ["Fix the sync test", "$1.70"],
  ],
}

export const REPO_PICKS = [
  "gotsfather/smart-garden",
  "gotsfather/garden-sensors",
  "gotsfather/hermesgots",
]
