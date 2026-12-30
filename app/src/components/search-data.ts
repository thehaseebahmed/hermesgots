/**
 * What Search's stories look through, on Thursday 24 December at 14:30. The things are made up; which
 * of their words a device already holds, and which only a host can look through, are not:
 * `docs/specs/search.md` says where each comes from.
 */
import {
  insideOf,
  look,
  wordsOf,
  type Answer,
  type Destination,
  type Findable,
  type Said,
} from "@/lib/search"
import { botById, type Bot } from "./bots"
import { HUB_PLACES } from "./places"

interface Words {
  said?: Said[]
  /** A chat opened on this device, whose words it keeps for when the host is away. */
  kept?: boolean
}
type MadeUp = Omit<Findable, "at" | "to"> & Words

/** The bots the stories search: three on the home server, two on the laptop. */
export const SEARCHED = ["hermes", "scout", "ledger", "homelab", "courier"].map(botById)

const MADE_UP: MadeUp[] = [
  {
    id: "quotes",
    kind: "chat",
    bot: botById("hermes"),
    title: "Heat pump quotes",
    line: "Three installers answered. The middle one can start in February.",
    when: "14:06",
    kept: true,
    said: [
      {
        mine: true,
        text: "Can you ask three installers for a heat pump quote? Nothing over €9,000.",
      },
      {
        by: "Hermes",
        text: "Two have answered. Warmtewacht wants to see the attic first, and Bries quotes €8,450 with the heat pump, the boiler and the old unit taken away.",
      },
      { mine: true, text: "Does Bries include the outdoor unit’s feet?" },
      {
        by: "Hermes",
        text: "Yes, rubber feet and a drip tray. Their heat pump runs at 38 dB at night, under the limit for your street.",
      },
      {
        mine: true,
        text: "Good. Ask Bries for a date, and keep the heat pump subsidy form ready.",
      },
    ],
  },
  {
    id: "installer",
    kind: "meeting",
    bot: botById("hermes"),
    title: "Call with the installer",
    line: "32 min. 4 to-dos.",
    when: "Yesterday",
    said: [
      { text: "The boiler stays where it is, so the pipes are short.", at: "12:18" },
      {
        text: "The heat pump needs two square metres outside, away from the neighbour’s window.",
        at: "12:40",
      },
      { text: "Then the shed wall is the better spot.", at: "12:52" },
    ],
  },
  {
    id: "best",
    kind: "research",
    bot: botById("scout"),
    title: "Best heat pump for a 1930s house",
    line: "Compared 4. Hybrid leads by 6 points.",
    when: "Mon",
    said: [
      {
        text: "With single glazing upstairs, a hybrid heat pump covers about 70% of the year.",
        at: "Verdict",
      },
      {
        text: "Full electric pays back sooner once the roof is insulated.",
        at: "What would change it",
      },
    ],
  },
  {
    id: "readings",
    kind: "code",
    bot: botById("homelab"),
    title: "Heat pump readings in Home Assistant",
    line: "PR 41 merged.",
    when: "18 Dec",
    said: [
      {
        by: "Homelab",
        text: "The heat pump speaks Modbus, so I read flow temperature and power every 30 seconds.",
      },
      { mine: true, text: "Every minute is enough." },
    ],
  },
  {
    id: "december",
    kind: "chat",
    bot: botById("ledger"),
    title: "December budget",
    line: "You’re 4% under.",
    when: "Sun",
    kept: true,
    said: [
      { mine: true, text: "What’s left this month?" },
      { by: "Ledger", text: "€610, after setting aside €4,000 for the heat pump deposit." },
      { mine: true, text: "Keep it there until the date is fixed." },
    ],
  },
  {
    id: "house",
    kind: "room",
    bot: botById("ledger"),
    title: "House renovation",
    line: "Hermes, Ledger and Scout",
    when: "16 Dec",
    said: [
      { by: "Scout", text: "The permit takes six weeks either way." },
      { by: "Ledger", text: "If we do the windows first, the heat pump can be one size smaller." },
      { by: "Hermes", text: "Then I’ll ask for both quotes together." },
    ],
  },
  {
    id: "video",
    kind: "shelf",
    bot: botById("scout"),
    title: "Old houses, new heating",
    line: "Watch, 18 min",
    when: "12 Dec",
    said: [
      {
        text: "Why a heat pump likes big radiators, and what to do when yours are small.",
        at: "Part 3",
      },
    ],
  },
  {
    id: "subsidy",
    kind: "routine",
    bot: botById("ledger"),
    title: "Watch heat pump subsidies",
    line: "Mondays at 08:00",
    when: "Mon",
  },
  {
    id: "savings",
    kind: "canvas",
    bot: botById("hermes"),
    title: "Heat pump savings",
    line: "Updated 2 days ago",
    when: "Tue",
    bars: [2, 3, 3, 4, 5, 5, 6, 7],
  },
  {
    id: "router",
    kind: "code",
    bot: botById("homelab"),
    title: "Move DNS off the router",
    line: "Step 3 of 5",
    when: "11:20",
    kept: true,
    said: [
      {
        by: "Homelab",
        text: "The router still answers for two devices: the printer and the doorbell.",
      },
    ],
  },
  {
    id: "porto",
    kind: "chat",
    bot: botById("scout"),
    title: "Porto in March",
    line: "Two flights under €90 are left.",
    when: "Yesterday",
    kept: true,
    said: [{ by: "Scout", text: "The 10:40 lands before the museum closes. Shall I hold it?" }],
  },
  {
    id: "guide",
    kind: "research",
    bot: botById("hermes"),
    title: "How plugins load in Hermes",
    line: "Guide, 6 chapters",
    when: "15 Dec",
    said: [{ text: "A plugin registers its routes before the router freezes.", at: "Chapter 2" }],
  },
  {
    id: "parcels",
    kind: "routine",
    bot: botById("courier"),
    title: "Chase late parcels",
    line: "Every day at 17:00",
    when: "17:00",
  },
  {
    id: "website",
    kind: "project",
    bot: botById("hermes"),
    title: "Website",
    line: "2 repositories",
    when: "Sat",
  },
]

/** Newest first, as the device orders its own. */
export const THINGS: (Findable & Words)[] = MADE_UP.map((thing, i) => ({
  ...thing,
  at: MADE_UP.length - i,
  to: "",
}))

export const thingById = (id: string) => THINGS.find((t) => t.id === id) ?? THINGS[0]

const DESTINATIONS: Destination[] = [
  ...HUB_PLACES.map((p): Destination => ({
    id: p.id,
    name: p.id === "chat" ? "Bots" : p.name,
    what: "Place",
  })),
  ...SEARCHED.map((b): Destination => ({ id: b.id, name: b.name, what: "Bot", bot: b })),
  { id: "appearance", name: "Appearance", what: "Setting" },
  { id: "hosts", name: "Hosts", what: "Setting" },
]

/**
 * Whether a thing's words can be looked through now: by its host once that answers, or by this
 * device, which holds every room it has opened and, while a host is away, the chats it kept.
 */
const readable = (thing: Findable & Words, answer: Answer = "in") =>
  answer === "in" || thing.kind === "room" || (answer === "away" && Boolean(thing.kept))

/** What a query finds, given how each host stands. */
export function lookThrough(
  query: string,
  { answers = {}, bots = SEARCHED }: { answers?: Record<string, Answer>; bots?: Bot[] } = {},
) {
  const words = wordsOf(query)
  const ids = new Set(bots.map((b) => b.id))
  const things = THINGS.filter((thing) => ids.has(thing.bot.id))
  return look(query, {
    go: DESTINATIONS.filter((to) => !to.bot || ids.has(to.bot.id)),
    things,
    inside: things.flatMap((thing) =>
      readable(thing, answers[thing.bot.id])
        ? (insideOf(thing, thing.said ?? [], words) ?? [])
        : [],
    ),
  })
}

/** What this device was asked before, newest first. */
export const RECENT_WORDS = ["porto flights", "router dns", "invoice kpn"]
/** What was open last, whichever bot's it was. */
export const LAST_OPEN = ["quotes", "router", "porto", "guide"].map(thingById)
