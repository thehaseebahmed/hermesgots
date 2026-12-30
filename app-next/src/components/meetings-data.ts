/**
 * The meetings the Meetings board draws: what the host keeps once it has written one up, and what is
 * still on its way. Every moment carries the second it was said, as the host's notes do, so the page
 * can pin it on the strip and open the transcript there.
 */
import { CheckIcon, DiamondIcon, FlagIcon, type LucideIcon } from "lucide-react"

export type MomentKind = "decision" | "todo" | "open"

export interface Moment {
  k: MomentKind
  t: string
  /** The second it was said. */
  at: number
  /** A to-do's owner, as the meeting named them, or empty where nobody was named. */
  owner?: string
}

export interface Topic {
  t: string
  s: number
  e: number
  summary: string
  quote: string
  lines: [number, string][]
}

export type Project = "gots" | "home" | ""
export type Source = "rec" | "upload" | "text"
export type Group = "week" | "last" | "earlier"

export interface Meeting {
  id: string
  t: string
  who: string
  day: string
  grp: Group
  len: number
  proj: Project
  src: Source
  summary: string
  topics: Topic[]
  mom: Moment[]
  fresh?: boolean
}

export type Stage = "device" | "upload" | "transcribe" | "write"

/** A meeting still on its way: on this device, uploading, being transcribed or being written up. */
export interface Work {
  id: string
  t: string
  who: string
  src: Source | "device"
  proj: Project
  len: number
  stage: Stage
  part?: number
  parts?: number
  failed?: boolean
  at: string
  error?: string
}

export const PROJ: Record<Project, string> = {
  gots: "Gots app",
  home: "Home server",
  "": "No project",
}

export const SRC: Record<Source, string> = {
  rec: "Recorded",
  upload: "Uploaded recording",
  text: "Transcript",
}

export interface KindLook {
  name: string
  one: string
  many: string
  icon: LucideIcon
  /** The pin's and the section dot's fill. */
  fill: string
  /** Its words on a plain card. */
  text: string
  /** Its tally chip's tint. */
  soft: string
}

export const KIND: Record<MomentKind, KindLook> = {
  decision: {
    name: "Decided",
    one: "decision",
    many: "decisions",
    icon: DiamondIcon,
    fill: "bg-merged",
    text: "text-merged",
    soft: "bg-merged/10",
  },
  todo: {
    name: "To do",
    one: "to-do",
    many: "to-dos",
    icon: CheckIcon,
    fill: "bg-info",
    text: "text-info",
    soft: "bg-info/10",
  },
  open: {
    name: "Left open",
    one: "left open",
    many: "left open",
    icon: FlagIcon,
    fill: "bg-warning",
    text: "text-warning-ink",
    soft: "bg-warning/14",
  },
}

export const KIND_ORDER: MomentKind[] = ["decision", "todo", "open"]

const pad = (n: number) => (n < 10 ? "0" : "") + n

/** A second in a meeting as its clock reads: 12:40, or 1:02:05 past the hour. */
export const stamp = (v: number) => {
  const h = Math.floor(v / 3600)
  const m = Math.floor((v % 3600) / 60)
  return `${h ? `${h}:${pad(m)}` : pad(m)}:${pad(v % 60)}`
}

/** How long a meeting ran, in words. */
export const lenWords = (v: number) => {
  const m = Math.round(v / 60)
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
}

export const ownerOf = (m: Moment) => m.owner || "Owner not stated"

/** The topic a second falls in. */
/** One topic's tint: alternating shades so neighbours stay apart. `block` is the tall labelled one. */
export const topicTint = (i: number, look: "bar" | "block" = "bar") =>
  look === "bar"
    ? i % 2
      ? "bg-primary/30 dark:bg-success/30"
      : "bg-primary/55 dark:bg-success/55"
    : i % 2
      ? "bg-primary/20 dark:bg-success/20"
      : "bg-primary/45 dark:bg-success/40"

/** Where a meeting on its way stands: whether it starts from audio, and which step it is on. */
export function stepOf(w: Work): { audio: boolean; at: number } {
  const audio = w.src !== "text"
  const at = w.stage === "upload" ? 0 : w.stage === "transcribe" ? 1 : audio ? 2 : 1
  return { audio, at }
}

export const topicAt = (x: Meeting, at: number) =>
  Math.max(
    0,
    x.topics.findIndex((tp) => at >= tp.s && at < tp.e),
  )

export const MEETINGS_SEED: Meeting[] = [
  {
    id: "m1",
    t: "Gots redesign review",
    who: "hermes",
    day: "Yesterday at 16:00",
    grp: "week",
    len: 2520,
    proj: "gots",
    src: "rec",
    summary:
      "You went through the new bot switcher and the Threads tab. Long-press on the bot face opens the switcher, and Projects and Code move to Workshop. Rooms is the one place still undecided.",
    topics: [
      {
        t: "Where the redesign stands",
        s: 0,
        e: 390,
        summary: "A quick look at what’s been mocked up so far: the roster, chat and the sidebar.",
        quote: "The roster is the part people will remember.",
        lines: [
          [12, "Okay, so this is where the redesign stands as of this morning."],
          [95, "The roster is the part people will remember."],
          [240, "Chat and the sidebar are done, the rest is still rough."],
        ],
      },
      {
        t: "The bot switcher",
        s: 390,
        e: 910,
        summary:
          "How you move between bots. Tap the face for the profile, press and hold for the switcher, and it has to work from one bot up to twenty.",
        quote: "Press and hold the face, and every bot is right there.",
        lines: [
          [402, "Let’s talk about switching bots."],
          [688, "Press and hold the face, and every bot is right there."],
          [760, "So long-press opens the switcher. I think that’s settled."],
          [860, "Can we see that on a tablet and a desktop too?"],
        ],
      },
      {
        t: "Threads: today versus all",
        s: 910,
        e: 1440,
        summary:
          "Splitting today’s threads from all threads, and whether the timeline on top of Today earns its place.",
        quote: "",
        lines: [
          [930, "The Threads tab splits today from everything else."],
          [1210, "I’m not sure the timeline on top of Today helps."],
          [1335, "Someone should take the timeline out and see how it feels."],
        ],
      },
      {
        t: "What moves to Workshop",
        s: 1440,
        e: 2020,
        summary:
          "Which places sit up front and which move to Workshop. Projects and Code move there; Rooms is still open.",
        quote: "Most people never need to see Code.",
        lines: [
          [1460, "Now, the places in Workshop."],
          [1650, "Should Rooms stay in the sidebar or not?"],
          [1820, "Most people never need to see Code."],
          [1865, "Fine, Projects and Code go in Workshop."],
        ],
      },
      {
        t: "Storybook and what ships first",
        s: 2020,
        e: 2520,
        summary: "Turning the mockups into Storybook pieces, and what to build first.",
        quote: "",
        lines: [
          [2040, "Last thing, Storybook."],
          [2330, "Sara, can you set up the redesign folder in Storybook?"],
          [2480, "Great, let’s wrap there."],
        ],
      },
    ],
    mom: [
      { k: "decision", t: "Press and hold the bot’s face to open the switcher.", at: 760 },
      { k: "decision", t: "Projects and Code move to Workshop.", at: 1865 },
      { k: "todo", t: "Mock up the bot switcher on tablet and desktop.", at: 860, owner: "Haseeb" },
      { k: "todo", t: "Take the timeline off the top of the Today tab.", at: 1335, owner: "" },
      { k: "todo", t: "Set up the redesign folder in Storybook.", at: 2330, owner: "Sara" },
      { k: "open", t: "Does Rooms stay in the sidebar?", at: 1650 },
    ],
  },
  {
    id: "m2",
    t: "Planning call with Sara",
    who: "hermes",
    day: "Friday at 11:00",
    grp: "last",
    len: 1860,
    proj: "gots",
    src: "rec",
    summary:
      "You planned the next two weeks of the redesign. The roster ships first, then chat. Sara asked for the icon set before she starts on Storybook.",
    topics: [
      {
        t: "The next two weeks",
        s: 0,
        e: 840,
        summary: "What gets built first. The roster, then chat.",
        quote: "Roster first, everything hangs off it.",
        lines: [
          [30, "So, the next two weeks."],
          [410, "Roster first, everything hangs off it."],
        ],
      },
      {
        t: "Icons",
        s: 840,
        e: 1380,
        summary: "Which icon set to use, and when Sara needs it.",
        quote: "",
        lines: [
          [900, "I’d like the icons before I start."],
          [1150, "Haseeb will send the icon set over."],
        ],
      },
      {
        t: "Testing on phones",
        s: 1380,
        e: 1860,
        summary: "Who tests on which phones. Nobody has an older Android to hand.",
        quote: "",
        lines: [
          [1400, "Who has an older Android phone?"],
          [1700, "We’ll need to find one."],
        ],
      },
    ],
    mom: [
      { k: "decision", t: "The roster ships before chat.", at: 410 },
      { k: "todo", t: "Send Sara the icon set.", at: 1150, owner: "Haseeb" },
      { k: "todo", t: "Find an older Android phone to test on.", at: 1700, owner: "" },
      { k: "open", t: "Who tests on older Android phones?", at: 1400 },
    ],
  },
  {
    id: "m3",
    t: "Home server upgrade",
    who: "hermes",
    day: "Thursday at 20:30",
    grp: "last",
    len: 1080,
    proj: "home",
    src: "upload",
    summary:
      "You talked through upgrading the home server’s disks. You’ll go to 4 TB drives and move the backups first.",
    topics: [
      {
        t: "Disks",
        s: 0,
        e: 600,
        summary: "How big the new disks should be.",
        quote: "Four terabytes each is plenty for now.",
        lines: [
          [20, "The disks are nearly full."],
          [380, "Four terabytes each is plenty for now."],
        ],
      },
      {
        t: "Moving the backups",
        s: 600,
        e: 1080,
        summary: "What to move before swapping the disks.",
        quote: "",
        lines: [
          [640, "Backups move first."],
          [910, "I’ll copy the backups to the old laptop this weekend."],
        ],
      },
    ],
    mom: [
      { k: "decision", t: "Go to 4 TB drives.", at: 380 },
      { k: "decision", t: "Move the backups before the swap.", at: 640 },
      { k: "todo", t: "Copy the backups to the old laptop.", at: 910, owner: "Haseeb" },
    ],
  },
  {
    id: "m4",
    t: "Landlord call about the boiler",
    who: "hermes",
    day: "Wednesday at 10:15",
    grp: "last",
    len: 540,
    proj: "",
    src: "text",
    summary: "The landlord will send a plumber next week. The day isn’t set yet.",
    topics: [
      {
        t: "The boiler",
        s: 0,
        e: 540,
        summary: "What’s wrong with the boiler and when someone comes.",
        quote: "I’ll get a plumber out next week.",
        lines: [
          [40, "The boiler stops every night."],
          [300, "I’ll get a plumber out next week."],
          [470, "I’ll text you the day."],
        ],
      },
    ],
    mom: [
      { k: "todo", t: "Text the day the plumber comes.", at: 470, owner: "The landlord" },
      { k: "open", t: "Which day the plumber comes.", at: 470 },
    ],
  },
  {
    id: "m5",
    t: "Storybook kickoff",
    who: "hermes",
    day: "Dec 2 at 14:00",
    grp: "earlier",
    len: 3300,
    proj: "gots",
    src: "rec",
    summary:
      "You agreed how the Storybook is organised: foundations, atoms, molecules and screens, all under one redesign folder.",
    topics: [
      {
        t: "How it’s organised",
        s: 0,
        e: 1500,
        summary: "Foundations, atoms, molecules and screens.",
        quote: "",
        lines: [
          [60, "Four levels, like we said."],
          [720, "Foundations, atoms, molecules, screens."],
        ],
      },
      {
        t: "Naming",
        s: 1500,
        e: 2400,
        summary: "How stories are named.",
        quote: "",
        lines: [[1600, "Names follow the screen they’re on."]],
      },
      {
        t: "Who does what",
        s: 2400,
        e: 3300,
        summary: "Splitting the work.",
        quote: "",
        lines: [[2500, "Sara takes atoms, I take screens."]],
      },
    ],
    mom: [
      { k: "decision", t: "Four levels: foundations, atoms, molecules, screens.", at: 720 },
      { k: "decision", t: "Stories are named after their screen.", at: 1600 },
      { k: "decision", t: "Sara takes atoms, Haseeb takes screens.", at: 2500 },
    ],
  },
]

/** Another bot's meeting, for the super agent's list. */
export const OTHERS_MEETINGS: Meeting[] = [
  {
    id: "m6",
    t: "Camera shop call",
    who: "scout",
    day: "Yesterday at 12:20",
    grp: "week",
    len: 660,
    proj: "",
    src: "rec",
    summary:
      "The shop can hold the X-T5 until Friday. They’ll match the online price if you bring the link.",
    topics: [
      {
        t: "The camera",
        s: 0,
        e: 660,
        summary: "Price and how long they hold it.",
        quote: "We can hold it until Friday.",
        lines: [
          [60, "We can hold it until Friday."],
          [420, "Bring the link and we’ll match it."],
        ],
      },
    ],
    mom: [
      { k: "todo", t: "Bring the online price link to the shop.", at: 420, owner: "" },
      { k: "decision", t: "The shop holds the camera until Friday.", at: 60 },
    ],
  },
]

export const WORK_SEED: Work[] = [
  {
    id: "w1",
    t: "Podcast interview prep",
    who: "hermes",
    src: "upload",
    proj: "",
    len: 2640,
    stage: "transcribe",
    part: 3,
    parts: 9,
    at: "Today at 08:31",
  },
  {
    id: "w2",
    t: "Client call with Northwind",
    who: "hermes",
    src: "rec",
    proj: "gots",
    len: 2040,
    stage: "transcribe",
    part: 5,
    parts: 7,
    failed: true,
    at: "Yesterday at 17:05",
    error: "Something went wrong: the speech model ran out of memory.",
  },
  {
    id: "u1",
    t: "Unfinished recording",
    who: "hermes",
    src: "device",
    proj: "gots",
    len: 732,
    stage: "device",
    at: "Today at 08:12",
  },
]

/**
 * What a new meeting comes back as once it's written up: summary, two topics, a decision and a to-do,
 * placed at fixed shares of its length.
 */
const TPL: Record<
  string,
  [string, [string, string, string], [string, string], string, string, string]
> = {
  "Client call with Northwind": [
    "Northwind wants the dashboard before the end of January. You agreed to send a first version on January 12, and they’ll say which reports matter most.",
    ["The dashboard", "What Northwind needs and by when.", "We need it before the end of January."],
    ["Next steps", "Who sends what, and when."],
    "A first version goes to Northwind on January 12.",
    "Send Northwind the first version of the dashboard.",
    "Haseeb",
  ],
  "Design crit": [
    "A look at the Meetings mockup. The record button stays big, and the to-do list moves above the meetings.",
    [
      "The record button",
      "Whether recording deserves the biggest button.",
      "Recording is why you open this page.",
    ],
    ["To-dos", "Where to-dos from meetings live."],
    "The to-do list sits above the meetings.",
    "Try the to-do list on a phone.",
    "",
  ],
  "Standup notes": [
    "A quick standup. The Storybook folder is set up, and the icon set is still on its way.",
    ["Storybook", "Where the Storybook folder stands.", "The folder is set up."],
    ["Icons", "The icon set."],
    "Atoms come before screens in Storybook.",
    "Send the icon set.",
    "Haseeb",
  ],
}

const DEF: (typeof TPL)[string] = [
  "A short meeting about this week. One thing was decided, and one thing is to do.",
  ["This week", "What’s on this week, and what comes first.", "Let’s do Meetings first."],
  ["Next steps", "Who does what next."],
  "Meetings comes first this week.",
  "Write up the Meetings mockup.",
  "",
]

export function writtenUp(w: Work): Meeting {
  const [summary, one, two, decided, todo, owner] = TPL[w.t] ?? DEF
  const a = Math.round(w.len * 0.3)
  const b = Math.round(w.len * 0.6)
  const c = Math.round(w.len * 0.75)
  return {
    id: `n${w.id}`,
    t: w.t,
    who: w.who,
    day: w.at === "Just now" ? "Today at 09:10" : w.at,
    grp: "week",
    len: w.len,
    proj: w.proj,
    src: w.src === "device" ? "rec" : w.src,
    fresh: true,
    summary,
    topics: [
      {
        t: one[0],
        s: 0,
        e: b,
        summary: one[1],
        quote: one[2],
        lines: [
          [20, "Okay, let’s start."],
          [a, one[2] || decided],
        ],
      },
      { t: two[0], s: b, e: w.len, summary: two[1], quote: "", lines: [[c, todo]] },
    ],
    mom: [
      { k: "decision", t: decided, at: a },
      { k: "todo", t: todo, at: c, owner },
    ],
  }
}

/** Which bots can take a recording. Courier's server has no speech model, so it takes transcripts. */
export const AUDIO: Record<string, boolean> = { hermes: true, scout: true, courier: false }
