/**
 * The shelf's words and numbers: one item's shape, as both the board and the real place draw it, the
 * board's own items, and the small rules the two share (an item's time, who saved it, what fits the
 * time you have).
 */
import { BookOpenIcon, FileTextIcon, HeadphonesIcon, TvIcon, type LucideIcon } from "lucide-react"

export type ShelfKind = "read" | "watch" | "listen" | "notes"
export type ShelfState = "reading" | "ready" | "failed" | "link"
export type ShelfHow = "share" | "app" | "upload" | "chat" | "routine"
export type ShelfStep = "fetching" | "reading" | "summarising"

export interface ShelfPart {
  n: number
  title: string
  minutes: number
}

/** A chat, research or canvas that read the item. */
export interface ShelfUse {
  kind: "chat" | "research" | "canvas"
  title: string
  when: string
  /** The chat's session, where the real place can open it. */
  session?: string
  /** The host's name for the bot whose chat it is, which may not be the bot whose shelf this is. */
  bot?: string
}

export interface ShelfItem {
  id: string
  /** The bot that saved it, or that read it for you. */
  bot: string
  /** Saved by you, or by a bot. */
  who: "you" | "bot"
  how: ShelfHow
  kind: ShelfKind
  /** Where it came from: a site, a file's name. */
  source: string
  url?: string
  file?: string
  /** When it was saved, in words. */
  when: string
  title: string
  why: string
  take: string
  summary: string
  points: string[]
  parts: ShelfPart[]
  tags: string[]
  /** What the host says about how it read it, as for a video read from its page only. */
  note?: string
  /** How long it takes, where the host knows. */
  minutes?: number
  state: ShelfState
  step?: ShelfStep
  error?: string
  done: boolean
  unread: boolean
  used: ShelfUse[]
}

/** An answer from the shelf: its words, and the items it says it used. */
export interface ShelfAnswer {
  question: string
  text: string
  used: { id: string; title: string; kind: ShelfKind; source: string; part?: string }[]
  searched: number
}

export const KINDS: Record<
  ShelfKind,
  { name: string; icon: LucideIcon; open: string; tint: string; ink: string }
> = {
  read: {
    name: "Read",
    icon: BookOpenIcon,
    open: "Read",
    tint: "bg-info/12",
    ink: "text-info-ink",
  },
  watch: {
    name: "Watch",
    icon: TvIcon,
    open: "Watch",
    tint: "bg-destructive/10",
    ink: "text-destructive-ink",
  },
  listen: {
    name: "Listen",
    icon: HeadphonesIcon,
    open: "Listen",
    tint: "bg-merged/12",
    ink: "text-merged",
  },
  notes: {
    name: "Notes",
    icon: FileTextIcon,
    open: "Open",
    tint: "bg-warning/16",
    ink: "text-warning-ink",
  },
}

const HOW: Record<ShelfHow, string> = {
  share: "shared",
  app: "saved",
  upload: "uploaded",
  chat: "from chat",
  routine: "from a routine",
}

/** "42 min read", "1 h 5 min", or nothing where the host doesn't know. */
export function timeOf(item: Pick<ShelfItem, "minutes" | "kind" | "state">): string {
  if (item.state !== "ready" || !item.minutes) return ""
  const m = item.minutes
  const t = m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
  return item.kind === "watch" || item.kind === "listen" ? t : `${t} read`
}

/** "You · shared · Today", "Hermes · from chat · Dec 12". */
export const savedLine = (item: ShelfItem, botName: string) =>
  `${item.who === "you" ? "You" : botName} · ${HOW[item.how]} · ${item.when}`

/** The words of what opens the original. */
export const openWord = (item: ShelfItem) =>
  item.how === "chat" && !item.url && !item.file
    ? "Open chat"
    : item.state === "ready"
      ? KINDS[item.kind].open
      : item.file
        ? "Open the file"
        : "Open the page"

/** The times you can pick, and the most minutes each takes. Evening takes anything that has a time. */
export const TIMES: { key: number; name: string; most: number }[] = [
  { key: 10, name: "10 min", most: 10 },
  { key: 30, name: "30 min", most: 30 },
  { key: 60, name: "1 hour", most: 60 },
  { key: 999, name: "Evening", most: Number.POSITIVE_INFINITY },
]

/**
 * What fits the time you have: unread, ready, not done, not put off, and as long as the time or
 * shorter, the longest first so the time is used. An item with no known length never fits.
 */
export function fits(items: ShelfItem[], time: number, later: string[]): ShelfItem[] {
  const most = TIMES.find((t) => t.key === time)?.most ?? 0
  return items
    .filter(
      (x) =>
        x.state === "ready" &&
        x.unread &&
        !x.done &&
        !later.includes(x.id) &&
        x.minutes !== undefined &&
        x.minutes > 0 &&
        x.minutes <= most,
    )
    .sort((a, b) => (b.minutes ?? 0) - (a.minutes ?? 0))
}

export type ShelfFilter = "all" | ShelfKind | "done"

/** The cards a filter shows: the ready ones (and kept links), done only under Done. */
export function filtered(items: ShelfItem[], filter: ShelfFilter, who: string): ShelfItem[] {
  return items.filter(
    (x) =>
      (x.state === "ready" || x.state === "link") &&
      (filter === "all" ? true : filter === "done" ? x.done : x.kind === filter && !x.done) &&
      (who === "all" || (who === "you" ? x.who === "you" : x.who === "bot" && x.bot === who)),
  )
}

/** The items ready to open, and how many of them are unread, for the lead line. */
export function shelfCounts<T extends ShelfItem>(items: T[]) {
  const ready = items.filter((x) => x.state === "ready" || x.state === "link")
  return { ready, unread: ready.filter((x) => x.unread && !x.done).length }
}

/** The bots that saved something, each once, in the order they first appear. */
export const saversOf = (items: ShelfItem[]) => [
  ...new Set(items.filter((x) => x.who === "bot").map((x) => x.bot)),
]

/** The steps an item is read in, and the one it is on. */
export const READ_STEPS = ["Saved", "Reading", "Summarising", "Ready"] as const

export const stepAt = (step?: ShelfStep) => (step === "summarising" ? 2 : 1)

/** The board's items. */
const item = (x: Partial<ShelfItem> & Pick<ShelfItem, "id" | "title">): ShelfItem => ({
  bot: "hermes",
  who: "you",
  how: "share",
  kind: "read",
  source: "",
  when: "Today",
  why: "",
  take: "",
  summary: "",
  points: [],
  parts: [],
  tags: [],
  state: "ready",
  done: false,
  unread: false,
  used: [],
  ...x,
})

const parts = (...p: [string, number][]): ShelfPart[] =>
  p.map(([title, minutes], n) => ({ n, title, minutes }))

export const LOCAL_FIRST = item({
  id: "a1",
  who: "bot",
  how: "chat",
  source: "inkandswitch.com",
  url: "https://www.inkandswitch.com/local-first/",
  minutes: 42,
  unread: true,
  title: "Local-first software",
  why: "For the Gots sync design",
  take: "Your data should live on your own devices first and sync second, tested against seven ideals.",
  summary:
    "An essay from Ink & Switch. Cloud apps make sharing easy but take ownership away; local-first apps keep the main copy on your devices and sync in the background. It weighs the options and suggests CRDTs as the most promising way to merge changes.",
  points: [
    "Seven ideals: fast, multi-device, offline, collaboration, longevity, privacy, user control",
    "Cloud apps lose on offline, longevity and control",
    "CRDTs merge changes without a central server",
    "Their prototypes worked, but sync stayed hard to debug",
  ],
  parts: parts(
    ["Motivation", 4],
    ["Seven ideals for local-first software", 11],
    ["Existing data storage and sync", 9],
    ["CRDTs as a foundation", 12],
    ["What you can do today", 6],
  ),
  tags: ["sync", "local-first", "crdt"],
  used: [
    { kind: "chat", title: "Sync between bots", when: "yesterday" },
    { kind: "research", title: "How should Gots sync?", when: "Dec 12" },
  ],
})

export const SEED: ShelfItem[] = [
  LOCAL_FIRST,
  item({
    id: "f1",
    source: "figma.com",
    url: "https://www.figma.com/blog/how-figmas-multiplayer-technology-works/",
    when: "Yesterday",
    minutes: 14,
    title: "How Figma’s multiplayer technology works",
    why: "Simpler than CRDTs?",
    take: "A central server settles conflicts one property at a time, instead of a full CRDT.",
    summary:
      "Figma’s engineering post on its multiplayer editing. Clients send changes to a server, which decides the winner per property of each object. It took ideas from CRDTs but kept a server in charge because that was simpler.",
    points: [
      "A server is the source of truth",
      "Conflicts are settled per property, last writer wins",
      "Borrowed from CRDTs without the full cost",
    ],
    parts: parts(["Background", 3], ["How syncing works", 6], ["Trees and ordering", 5]),
    tags: ["sync", "figma"],
    used: [{ kind: "chat", title: "Sync between bots", when: "yesterday" }],
  }),
  item({
    id: "v1",
    bot: "scribe",
    who: "bot",
    how: "routine",
    kind: "watch",
    source: "youtube.com",
    url: "https://www.youtube.com/watch?v=tools",
    when: "Yesterday",
    unread: true,
    title: "Designing tools an agent can use",
    take: "Give agents fewer, clearer tools, and return short results with a way to ask for more.",
    summary:
      "A conference talk on tool design for AI agents, as its page describes it: a small set of well-named tools, results that fit in a few lines, and a way to dig deeper on request.",
    note: "Read from the page only. Gots can’t hear videos or podcasts yet.",
    tags: ["agents", "tools"],
  }),
  item({
    id: "p1",
    kind: "listen",
    source: "overcast.fm",
    url: "https://overcast.fm/calm",
    when: "Dec 13",
    unread: true,
    title: "Calm software, with two indie developers",
    why: "Ideas for the Gots tone",
    take: "Two app makers on software that doesn’t ask for attention: fewer alerts and no streaks.",
    summary:
      "A podcast episode about calm technology, as its page describes it: notification habits, apps that respect the user’s time, and deciding what deserves a push.",
    note: "Read from the page only. Gots can’t hear videos or podcasts yet.",
    tags: ["design", "notifications"],
  }),
  item({
    id: "n1",
    who: "bot",
    how: "chat",
    kind: "notes",
    source: "Chat with Hermes",
    when: "Dec 12",
    minutes: 3,
    title: "Ideas for the Coin icons",
    why: "You said: keep this for later",
    take: "Your notes on making each bot’s coin unique: hue, glyph, lobes and phase.",
    summary:
      "Notes Hermes kept from your chat: each bot gets a coin made from a hue, a glyph, a number of lobes and a phase, chosen so no two bots on one host look alike.",
    points: ["Four knobs: hue, glyph, lobes, phase", "No two bots on a host share a hue"],
    parts: parts(["The four knobs", 1], ["Rules", 1], ["Open questions", 1]),
    tags: ["gots", "icons"],
    used: [{ kind: "canvas", title: "Coin icons", when: "Dec 12" }],
  }),
  item({
    id: "d1",
    how: "upload",
    source: "hermes-plugin-guide.pdf",
    file: "hermes-plugin-guide.pdf",
    when: "Dec 9",
    minutes: 25,
    unread: true,
    title: "Hermes plugin guide",
    why: "Before the plugin rewrite",
    take: "How a Hermes plugin registers tools, hooks and settings, and runs long work.",
    summary:
      "A 38-page PDF on writing Hermes plugins: registering tools and hooks, storing settings, and running long work without blocking the agent.",
    points: [
      "Tools register with a name, schema and handler",
      "Hooks run before and after each turn",
      "Long work belongs in a background task",
    ],
    parts: parts(["Getting started", 4], ["Tools", 8], ["Hooks", 6], ["Background work", 7]),
    tags: ["hermes", "plugin"],
  }),
  item({
    id: "b1",
    source: "offline-first.dev",
    url: "https://offline-first.dev/talk",
    when: "Just now",
    state: "reading",
    step: "fetching",
    unread: true,
    title: "Notes from a talk on offline-first apps",
  }),
  item({
    id: "x1",
    source: "medium.com",
    url: "https://medium.com/@team/why-we-moved-off-our-sync-engine",
    when: "Today",
    state: "failed",
    error: "The site wouldn’t let Gots read the page. It may need a sign-in.",
    unread: true,
    title: "Why we moved off our sync engine",
    why: "Counterpoint for the sync design",
  }),
  item({
    id: "o1",
    source: "a blog",
    url: "https://example.com/fast",
    when: "Dec 2",
    minutes: 9,
    done: true,
    title: "Making apps feel fast",
    take: "Show the change at once and confirm it later; most speed is in what you see first.",
    summary:
      "A short post on perceived speed: optimistic updates, skeletons that match the final layout, and never blocking on the network for a tap.",
    points: ["Update the screen before the server answers"],
    parts: parts(["Optimistic updates", 4], ["Skeletons", 5]),
    tags: ["design"],
  }),
]

/** Another host's items, for the shelf across hosts that is still to come. */
export const OTHER_HOST: ShelfItem[] = [
  item({
    id: "s1",
    bot: "courier",
    who: "bot",
    how: "routine",
    source: "capacitorjs.com",
    url: "https://capacitorjs.com/blog/7",
    minutes: 7,
    unread: true,
    title: "Release notes: Capacitor 7",
    take: "What changed for Android apps, including the new minimum SDK.",
    summary: "Release notes for Capacitor 7 with the breaking changes for Android and iOS.",
    points: ["New minimum Android SDK", "Plugin API changes"],
    parts: parts(["Breaking changes", 4], ["New features", 3]),
    tags: ["capacitor", "android"],
  }),
  item({
    id: "s2",
    bot: "scout",
    who: "bot",
    how: "chat",
    source: "dpreview.com",
    url: "https://www.dpreview.com/reviews/fujifilm-x-s20",
    when: "Dec 11",
    minutes: 18,
    unread: true,
    title: "Fujifilm X-S20 in-depth review",
    take: "A small body with strong video; the battery is the big step up.",
    summary: "A long review of the X-S20 covering stills, video, battery and handling.",
    points: ["Much better battery", "Strong video for its size"],
    parts: parts(["Handling", 5], ["Stills", 7], ["Video", 6]),
    tags: ["camera"],
  }),
]

export const ASK_CHIPS = [
  ["Sync ideas", "What did I save on sync?"],
  ["Agent tools", "What did I save on agent tools?"],
  ["Plugin hooks", "How do Hermes plugin hooks work?"],
] as const

export const SEED_ANSWER: ShelfAnswer = {
  question: "What did I save on sync?",
  text: "Two ways to sync. The local-first essay keeps a full copy on each device and merges changes with CRDTs, with no server in charge. Figma keeps it simpler: one server settles conflicts property by property. Your coin notes don’t touch sync.",
  used: [
    {
      id: "a1",
      title: "Local-first software",
      kind: "read",
      source: "inkandswitch.com",
      part: "CRDTs as a foundation",
    },
    {
      id: "f1",
      title: "How Figma’s multiplayer technology works",
      kind: "read",
      source: "figma.com",
      part: "How syncing works",
    },
  ],
  searched: 7,
}
