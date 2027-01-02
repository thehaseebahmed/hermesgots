/**
 * What Hermes's chat holds at each of the Chat board's moments: the same morning, picked up at a
 * different point. The words are the prototype's, which keep to what the app says today.
 */
import type { SendState, Step } from "./chat-parts"
import type { OrbLook } from "./ui/thinking-orbs"
import { receiptOf, type Receipt } from "@/lib/clarify-receipt"
import { parseTodos, type SessionTodos } from "@/chat-next/todos"

export type ChatItem =
  | { k: "day"; t: string; news?: boolean }
  | { k: "me"; t: string; st?: SendState; /** How long before the board is drawn you sent it, in ms. */ ago?: number }
  | {
      k: "bot"
      t: string
      by?: string
      caret?: boolean
      /** How long before the board is drawn the host wrote it, in ms: the age its row ends on. */
      ago?: number
      /** The routine line above the words, in the prototype's own words. */
      routine?: { name: string; when?: string; runId?: string; jobId?: string }
    }
  | {
      k: "work"
      title: string
      sub?: string
      added?: number
      removed?: number
      steps: Step[]
      done?: boolean
      open?: boolean
    }
  | { k: "thread"; t: string; sub: string }
  | { k: "handoff"; bot: string; t: string; sub: string }
  | { k: "wait"; t: string }
  | { k: "answer"; t: string; deny?: boolean }
  | { k: "asked"; model: Receipt }
  | { k: "stuck"; t: string }
  /** The tab of your Chrome the work row above it is at work in, live. */
  | { k: "browsing"; frame: { image: string; width: number; height: number; title: string; url: string } }
  /** The bot's phone, which the work row above it is using, live. */
  | {
      k: "phoning"
      frame: { image: string; width: number; height: number }
      focus?: { x: number; y: number }
    }
  | { k: "compaction" }
  /** The bot moved to its fallback's account here, or back to its own. */
  | { k: "account"; t: string }
  | {
      /** A turn the host gave up on: its words, and a classified provider failure's typed fields. */
      k: "failed"
      t: string
      failureClass?: string
      retryable?: boolean
      /** How long before the board is drawn a limit resets, in ms. */
      resetsIn?: number
      attempts?: number
      /** How long before the board is drawn the host gave up, in ms. */
      ago?: number
    }

export type ChatStart =
  | "empty"
  | "loading"
  | "talk"
  | "working"
  | "steps"
  | "composersteps"
  | "command"
  | "call"
  | "approval"
  | "question"
  | "paused"
  | "asked"
  | "askedwork"
  | "stuck"
  | "browsing"
  | "phoning"
  | "busytype"
  | "plus"
  | "failed"
  | "failedturn"
  | "usage"
  | "thinking"
  | "low"
  | "switched"
  | "spent"
  | "silent"
  | "offline"
  | "media"
  | "copy"
  | "diagram"
  | "compacted"
  | "routine"
  | "scrolledup"
  | "super"

export interface ChatSeed {
  items: ChatItem[]
  todos?: SessionTodos | null
  /** The transcript is still being read: the log draws the chat skeleton. */
  loading?: boolean
  busy?: boolean
  word?: string
  /** The live pill's line while the bot works: the one call it is on in the continuous. */
  doing?: string
  look?: OrbLook
  dock?: "approval" | "question" | "paused"
  text?: string
  sheet?: "plus" | "usage" | "thinking"
  /** How its account stands, where that isn't with room to spare. */
  usage?: "low" | "out" | "moved" | "silent"
  offline?: boolean
  superAgent?: boolean
  made?: string
  /** A command open whole beside the chat. */
  call?: Step
  /** The host compacted the chat: its archived rows are being read in above the log. */
  earlier?: boolean
  /** The reader scrolled away from the log's end: the Scroll to end control floats over it. */
  away?: boolean
}

/** The prototype's ages are distances back from the moment the board is drawn, never a fixed hour. */
const MINUTE = 60_000

const past: ChatItem[] = [
  { k: "day", t: "Yesterday" },
  { k: "me", t: "Can you get three quotes for a heat pump?", ago: 26 * 60 * MINUTE },
  {
    k: "bot",
    t: "That’s a bigger job, so I set a sub-agent on it in the background. I’ll come back here when the quotes are in.",
    ago: 26 * 60 * MINUTE - 2 * MINUTE,
  },
  { k: "thread", t: "Heat pump quotes", sub: "Sub-agent at work · 2 of 3 quotes in" },
]

const news: ChatItem[] = [
  { k: "day", t: "New since you last looked", news: true },
  {
    k: "bot",
    t: "Tonight’s backup finished at 3:12 with no errors. The photo folder grew by 4 GB, so it took a little longer than usual.",
    ago: 5 * MINUTE,
  },
]

const ask: ChatItem = { k: "me", t: "Why is the photo backup slow?", ago: 7 * MINUTE }

const receiptQuestion = "Where should the drawer remember it was open?"
const receiptChoices = ["On this device", "Synced to the host", "Not at all"]
const receipt: Receipt = receiptOf({
  arguments: JSON.stringify({
    questions: [
      {
        question: receiptQuestion,
        choices: ["On this device (Recommended)", ...receiptChoices.slice(1)],
      },
    ],
  }),
  result: JSON.stringify({
    responses: [
      {
        question: receiptQuestion,
        choices_offered: receiptChoices,
        status: "answered",
        user_response: "Synced to the host",
      },
    ],
    outcome: "submitted",
  }),
}) ?? { questions: [] }

/** The prototype's two-question receipt once its docked question card is answered. */
export function askedReceipt(picks: string[], draft: string): Receipt {
  const checks = "Which checks should run on it?"
  const checkChoices = ["Lint", "Tests", "Build"]
  const open = "Open it as a draft?"
  const draftChoices = ["Yes, as a draft", "No, ready for review"]
  return (
    receiptOf({
      arguments: JSON.stringify({
        questions: [
          { question: checks, choices: checkChoices, multi_select: true },
          { question: open, choices: draftChoices },
        ],
      }),
      result: JSON.stringify({
        responses: [
          {
            question: checks,
            choices_offered: checkChoices,
            status: picks.length ? "answered" : "skipped",
            user_response: picks.length ? picks : null,
          },
          {
            question: open,
            choices_offered: draftChoices,
            status: "answered",
            user_response: draft,
          },
        ],
        outcome: "submitted",
      }),
    }) ?? { questions: [] }
  )
}

const thought: Step = {
  kind: "thought",
  t: "The log shows uploads stalling near 2 MB/s. I’ll test the link before blaming the disk.",
}

/** The bot at work: it has thought, read the log, and is measuring the link. */
const work: ChatItem = {
  k: "work",
  title: "Read a file, running a command",
  steps: [
    thought,
    { kind: "read", t: "Read photos.log", input: "/var/log/restic/photos.log" },
    { kind: "command", t: "Running a command", running: true, input: "iperf3 -c nas.local -t 5" },
  ],
}

/** The same work once the bot has written: folded to one line. */
const looked: ChatItem = {
  k: "work",
  title: "Worked for 14s",
  sub: "4 steps",
  done: true,
  steps: [
    thought,
    { kind: "read", t: "Read photos.log", input: "/var/log/restic/photos.log" },
    {
      kind: "command",
      t: "Ran a command",
      input: "iperf3 -c nas.local -t 5",
      output: ["[  5]   0.00-5.00   sec  58.2 MBytes  97.6 Mbits/sec", "iperf Done."],
      exit: 0,
    },
    {
      kind: "thought",
      t: "The link is fine, so the cap is in the script: it runs with --limit-upload 2048.",
    },
  ],
}

/** The fix, opened: the edit as its diff and the check that followed. */
const fixed: ChatItem = {
  k: "work",
  title: "Worked for 9s",
  sub: "2 steps",
  added: 1,
  removed: 1,
  done: true,
  open: true,
  steps: [
    {
      kind: "edit",
      t: "Edited backup.sh",
      input: "/home/hermes/bin/backup.sh",
      added: 1,
      removed: 1,
      diff: [
        { k: "ctx", t: "export RESTIC_REPOSITORY=/mnt/backup/photos", n: 11 },
        { k: "del", t: "restic backup ~/Pictures --limit-upload 2048", n: 12 },
        { k: "add", t: "restic backup ~/Pictures", n: 12 },
        { k: "ctx", t: 'notify-send "Backup done"', n: 13 },
      ],
    },
    {
      kind: "command",
      t: "Ran a command",
      input: "bash -n backup.sh && echo ok",
      output: ["ok"],
      exit: 0,
    },
  ],
}

/** A command many lines long, sizing each month's photos against the cap, and what it printed. */
const sized: Step = {
  kind: "command",
  t: "Ran a command",
  dir: "/home/hermes/bin",
  input: [
    "for dir in ~/Pictures/2026-*; do",
    '  size=$(du -sm "$dir" | cut -f1)',
    "  # At 2 MB/s, a minute moves 120 MB",
    '  echo "$(basename "$dir")  $size MB  $(( size / 120 )) min"',
    "done",
  ].join("\n"),
  output: [
    "2026-01  1126 MB  9 min",
    "2026-02  922 MB  7 min",
    "2026-03  1434 MB  11 min",
    "2026-04  1229 MB  10 min",
    "2026-05  2048 MB  17 min",
    "2026-06  2662 MB  22 min",
    "2026-07  3174 MB  26 min",
    "2026-08  2253 MB  18 min",
    "2026-09  1331 MB  11 min",
    "2026-10  1024 MB  8 min",
    "2026-11  1638 MB  13 min",
    "2026-12  4096 MB  34 min",
  ],
  exit: 0,
}

/** The bot sizing each month: the long command, its card at a set height. */
const measured: ChatItem = {
  k: "work",
  title: "Worked for 6s",
  sub: "2 steps",
  done: true,
  open: true,
  steps: [
    {
      kind: "thought",
      t: "I’ll size each month’s photos, so the cap shows up as minutes rather than a rate.",
    },
    sized,
  ],
}

const sizedItems: ChatItem[] = [
  ...news,
  ask,
  measured,
  {
    k: "bot",
    t: "At the 2 MB/s cap, December’s photos alone take over half an hour to upload. Lifting the cap in backup.sh fixes it.",
  },
]

/** A bookshop's orders page, as a picture of the tab the bot is reading. */
const ORDERS_PAGE = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" font-family="sans-serif">
  <rect width="1280" height="800" fill="#faf7f2"/>
  <rect width="1280" height="72" fill="#2f4a3a"/>
  <text x="48" y="46" font-size="26" font-weight="700" fill="#fff">Books &amp; Co.</text>
  <text x="1040" y="46" font-size="18" fill="#dfe8e1">Account · Basket (0)</text>
  <text x="48" y="140" font-size="36" font-weight="700" fill="#1d1d1b">Your orders</text>
  <g font-size="20" fill="#1d1d1b">
    <rect x="48" y="180" width="1184" height="170" rx="14" fill="#fff" stroke="#e6e0d6"/>
    <rect x="80" y="208" width="80" height="114" rx="6" fill="#c9774a"/>
    <text x="192" y="236" font-weight="700">The Overstory</text>
    <text x="192" y="270" fill="#6b665e">Order 40-1187 · Placed 21 December</text>
    <text x="192" y="310" fill="#2f7a4f" font-weight="700">Out for delivery · Arrives today by 6 pm</text>
    <rect x="1040" y="236" width="160" height="52" rx="26" fill="#2f4a3a"/>
    <text x="1076" y="270" fill="#fff">Track it</text>
    <rect x="48" y="378" width="1184" height="170" rx="14" fill="#fff" stroke="#e6e0d6"/>
    <rect x="80" y="406" width="80" height="114" rx="6" fill="#5b7fa6"/>
    <text x="192" y="434" font-weight="700">A Psalm for the Wild-Built</text>
    <text x="192" y="468" fill="#6b665e">Order 40-0954 · Placed 2 December</text>
    <text x="192" y="508" fill="#6b665e">Delivered 5 December</text>
  </g>
</svg>`,
)}`

/** The phone's Do Not Disturb settings, as a picture of the screen the bot is on. */
const DND_SCREEN = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="780" font-family="sans-serif">
  <rect width="360" height="780" fill="#f6f8fc"/>
  <text x="24" y="34" font-size="14" fill="#1f1f1f">9:41</text>
  <text x="24" y="120" font-size="30" fill="#1f1f1f">Do Not Disturb</text>
  <rect x="16" y="150" width="328" height="64" rx="32" fill="#d3e3fd"/>
  <text x="40" y="188" font-size="17" fill="#041e49">Use Do Not Disturb</text>
  <rect x="272" y="168" width="52" height="28" rx="14" fill="#0b57d0"/>
  <circle cx="310" cy="182" r="10" fill="#fff"/>
  <g font-size="16" fill="#1f1f1f">
    <text x="24" y="270">People</text><text x="24" y="294" font-size="13" fill="#5f6368">Starred contacts can reach you</text>
    <text x="24" y="350">Apps</text><text x="24" y="374" font-size="13" fill="#5f6368">2 apps can interrupt</text>
    <text x="24" y="430">Duration</text><text x="24" y="454" font-size="13" fill="#0b57d0">Until 18:00</text>
  </g>
  <rect x="120" y="752" width="120" height="4" rx="2" fill="#1f1f1f"/>
</svg>`,
)}`

export function chatSeed(start: ChatStart, name: string): ChatSeed {
  switch (start) {
    case "empty":
      return { items: [] }
    case "loading":
      return { items: [], loading: true }
    case "talk":
      return { items: [...past, ...news], made: "2 files" }
    case "scrolledup":
      return { items: [...past, ...sizedItems], made: "2 files", away: true }
    case "working":
      return {
        items: [...past, ...news, ask, work],
        busy: true,
        word: "Weighing",
        doing: "Running a command",
        look: { state: "working", variant: "gyro" },
        made: "2 files",
      }
    case "composersteps":
      return {
        items: [...news, ask, { k: "bot", t: "Tonight’s backup will use the full link." }],
        todos: parseTodos({
          todos: [
            "Read the backup logs",
            "Check the upload limit",
            "Measure the connection speed",
            "Lift the upload cap",
            "Run a test backup",
            "Confirm the new schedule",
          ].map((content, id) => ({ id, content, status: "completed" })),
        }),
      }
    case "steps":
      return {
        items: [
          ...news,
          ask,
          looked,
          {
            k: "bot",
            t: "backup.sh caps uploads at 2 MB/s. Your link does 97 Mbit/s, so lifting the cap should make it about five times faster.",
          },
          { k: "me", t: "Lift it" },
          fixed,
          { k: "bot", t: "Done. Tonight’s run will use the full link." },
        ],
        made: "2 files",
      }
    case "command":
      return { items: sizedItems, made: "2 files" }
    case "call":
      return { items: sizedItems, made: "2 files", call: sized }
    case "plus":
      return { items: [...past, ...news], sheet: "plus", made: "2 files" }
    case "media":
      return {
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Send me the chart and the report" },
          {
            k: "bot",
            t: "Here they are:\n\nMEDIA:/opt/data/files/chart.png\nMEDIA:/opt/data/files/report.pdf",
          },
        ],
        made: "2 files",
      }
    case "diagram":
      return {
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "How does a message get from my phone to the host?" },
          {
            k: "bot",
            t: [
              "A message goes out over the host's own connection, and the answer comes back the same way:",
              "",
              "```mermaid",
              "sequenceDiagram",
              "  participant Phone",
              "  participant Host as Hermes host",
              "  Phone->>Host: POST /api/sessions/{id}/messages",
              "  Host-->>Phone: the run's events",
              "  Note over Phone,Host: one stream, opened when the run starts",
              "```",
              "",
              "Nothing is held on a server in between.",
            ].join("\n"),
          },
        ],
        made: "1 file",
      }
    case "copy":
      return {
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Check backup.sh and tell me the upload cap", ago: 6 * MINUTE },
          {
            k: "bot",
            ago: 5 * MINUTE,
            t: [
              "The script caps uploads at 2 MB/s.",
              "",
              "```sh",
              "restic backup ~/Pictures --limit-upload 2048",
              "```",
              "",
              "Lifting the cap should make it about five times faster.",
            ].join("\n"),
          },
        ],
      }
    case "compacted":
      return {
        earlier: true,
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Why is the photo backup slow?" },
          {
            k: "bot",
            t: "The log shows uploads stalling near 2 MB/s. It’s the script’s upload cap.",
          },
          { k: "compaction" },
          { k: "me", t: "Lift the cap" },
          { k: "bot", t: "Done. Tonight’s run will use the full link." },
        ],
      }
    case "asked":
      return {
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Make the drawer remember if it was open when I come back." },
          {
            k: "work",
            title: "Worked for 1m 40s",
            sub: "2 steps · 1 file changed",
            added: 12,
            removed: 3,
            done: true,
            steps: [
              { kind: "read", t: "Read drawer.tsx", input: "src/components/drawer.tsx" },
              {
                kind: "edit",
                t: "Edited drawer.tsx",
                input: "src/components/drawer.tsx",
                added: 12,
                removed: 3,
              },
            ],
          },
          { k: "asked", model: receipt },
          {
            k: "bot",
            t: "Done. It’s saved on the host now, so every device opens the drawer the same way.",
          },
        ],
        made: "1 file",
      }
    case "browsing":
      return {
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Check when my parcel from the bookshop arrives." },
          {
            k: "work",
            title: "Browsing",
            steps: [
              { kind: "web", t: "Opened books.example/orders", input: "https://books.example/orders" },
              { kind: "web", t: "Reading the page", running: true },
            ],
          },
          {
            k: "browsing",
            frame: {
              image: ORDERS_PAGE,
              width: 1280,
              height: 800,
              title: "Your orders",
              url: "https://books.example/orders",
            },
          },
        ],
        busy: true,
        word: "Squinting",
        doing: "Reading the page",
        look: { state: "working", variant: "gyro" },
      }
    case "phoning":
      return {
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Put my phone on Do Not Disturb until six." },
          {
            k: "work",
            title: "Using the phone",
            steps: [
              { kind: "web", t: "Opened Settings" },
              { kind: "web", t: "Tapped Until 18:00", running: true },
            ],
          },
          {
            k: "phoning",
            frame: { image: DND_SCREEN, width: 360, height: 780 },
            focus: { x: 0.14, y: 0.575 },
          },
        ],
        busy: true,
        word: "Tapping",
        doing: "Tapped Until 18:00",
        look: { state: "working", variant: "gyro" },
      }
    case "stuck":
      return {
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Check when my parcel from the bookshop arrives." },
          {
            k: "work",
            title: "Worked for 20s",
            sub: "2 steps",
            done: true,
            steps: [{ kind: "web", t: "Browsed", input: "https://books.example/orders" }],
          },
          { k: "stuck", t: "Sign in to the bookshop." },
          {
            k: "bot",
            t: "The bookshop wants you to sign in. Once you give the tab back I’ll look the parcel up.",
          },
        ],
      }
    case "askedwork":
      return {
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Make the drawer remember if it was open when I come back." },
          {
            k: "work",
            title: "Worked for 1m 40s",
            sub: "3 steps · 1 file changed",
            added: 12,
            removed: 3,
            done: true,
            steps: [
              { kind: "read", t: "Read drawer.tsx", input: "src/components/drawer.tsx" },
              {
                kind: "edit",
                t: "Edited drawer.tsx",
                input: "src/components/drawer.tsx",
                added: 12,
                removed: 3,
              },
              { kind: "other", t: "Used a tool", input: "clarify" },
            ],
          },
          { k: "asked", model: receipt },
          {
            k: "work",
            title: "Ran a command",
            sub: "1 step",
            done: true,
            steps: [
              {
                kind: "command",
                t: "Ran a command",
                input: "pnpm test",
                output: ["48 tests passed"],
                exit: 0,
              },
            ],
          },
          {
            k: "bot",
            t: "Done. It’s saved on the host now, so every device opens the drawer the same way.",
          },
        ],
        made: "1 file",
      }
    case "busytype":
      return {
        items: [
          ...past,
          ...news,
          ask,
          work,
          { k: "me", t: "And mail me a summary when it’s done", st: "queued" },
        ],
        busy: true,
        word: "Plotting",
        doing: "Running a command",
        look: { state: "working", variant: "gyro" },
        text: "Also check the shared drive",
      }
    case "approval":
      return {
        dock: "approval",
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "The app won’t build. Can you fix it?" },
          {
            k: "work",
            title: "Ran a command",
            sub: "1 step · 1 failed",
            steps: [
              {
                kind: "command",
                t: "Ran a command",
                input: "pnpm build",
                output: [
                  "ERR_PNPM_MODULES_BROKEN  node_modules is damaged",
                  "Run pnpm install to repair it.",
                ],
                exit: 1,
                failed: true,
              },
              {
                kind: "thought",
                t: "The package folder is broken. Reinstalling it needs your OK.",
              },
            ],
          },
          { k: "wait", t: `${name} needs your OK below` },
        ],
      }
    case "question":
      return {
        dock: "question",
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Open a pull request for the login fix" },
          {
            k: "work",
            title: "Ran a command, edited 2 files",
            steps: [
              {
                kind: "command",
                t: "Ran a command",
                input: "git switch -c fix/login",
                output: ["Switched to a new branch 'fix/login'"],
                exit: 0,
              },
              {
                kind: "edit",
                t: "Edited cookies.ts",
                input: "src/server/cookies.ts",
                added: 1,
                removed: 0,
              },
              {
                kind: "edit",
                t: "Edited login.test.ts",
                input: "src/login.test.ts",
                added: 8,
                removed: 0,
              },
            ],
          },
          { k: "wait", t: `${name} has a question for you below` },
        ],
      }
    case "paused":
      return {
        dock: "paused",
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Where is the space going under /var/log?" },
          {
            k: "work",
            title: "Ran a command",
            sub: "1 step",
            steps: [
              {
                kind: "command",
                t: "Ran a command",
                input: "du -sh /var/log/* | sort -h | tail -3",
                output: ["2.1G /var/log/nginx", "1.4G /var/log/postgres", "0.7G /var/log/app"],
                exit: 0,
              },
            ],
          },
          {
            k: "bot",
            t: "Nginx has 2.1 GB of rotated logs, Postgres 1.4 GB and the app 0.7 GB. Clean up the rotated files older than 90 days?",
          },
        ],
      }
    case "failed":
      return {
        items: [
          ...past,
          ...news,
          { k: "me", t: "Turn the heating down to 18 tonight", st: "failed" },
        ],
      }
    case "failedturn":
      return {
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Check last night's backup report.", ago: 3 * MINUTE },
          {
            k: "failed",
            t: "You have used up this account's usage for now. It comes back at 14:00 UTC.",
            failureClass: "rate_limit",
            retryable: true,
            resetsIn: 12 * MINUTE,
            attempts: 2,
            ago: 2 * MINUTE,
          },
        ],
      }
    case "usage":
      return { items: past, sheet: "usage" }
    case "thinking":
      return { items: past, sheet: "thinking" }
    case "low":
      return { items: past, usage: "low" }
    case "switched":
      return {
        items: [
          ...past,
          { k: "account", t: "Claude ran out. On its fallback, OpenRouter" },
          { k: "me", t: "Did the photos make it into last night's backup?", ago: 3 * MINUTE },
          {
            k: "bot",
            t: "Yes, all of them. The backup finished at 4:12 and the check after it passed.",
            ago: 2 * MINUTE,
          },
        ],
        usage: "moved",
      }
    case "spent":
      return {
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Check last night's backup report.", ago: 3 * MINUTE },
          {
            k: "failed",
            t: "You have reached your session limit.",
            failureClass: "rate_limit",
            retryable: true,
            resetsIn: 130 * MINUTE,
            ago: 2 * MINUTE,
          },
        ],
        usage: "out",
      }
    case "silent":
      return { items: past, sheet: "usage", usage: "silent" }
    case "offline":
      return {
        items: [...past, { k: "me", t: "Did the backup run?", st: "failed" }],
        offline: true,
      }
    case "routine":
      return {
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Remind me to check the Android build after lunch." },
          { k: "bot", t: "Okay. I’ll ping you at 13:30." },
          {
            k: "bot",
            t: "3 pull requests wait on your review. Main is green. Build 1.9.2 went to testers at 6:40. Nothing failed overnight.",
            routine: { name: "Morning brief", when: "7:00", runId: "run-brief-7" },
          },
        ],
      }
    case "super":
      return {
        superAgent: true,
        items: [
          { k: "day", t: "Today" },
          { k: "me", t: "Get Saturday sorted: the food shop and the car service." },
          {
            k: "work",
            title: "Split it between two bots",
            done: true,
            steps: [
              { kind: "other", t: "Asked Chef for the shopping list", input: "agent_ask chef" },
              {
                kind: "other",
                t: "Asked Garage to book the car service",
                input: "agent_ask garage",
              },
            ],
          },
          {
            k: "handoff",
            bot: "chef",
            t: "Asked Chef for the shopping list",
            sub: "Chef answered",
          },
          {
            k: "handoff",
            bot: "garage",
            t: "Asked Garage to book the car service",
            sub: "Garage answered",
          },
          {
            k: "bot",
            by: "chef",
            t: "The list is ready: 14 things for dinner for four on Saturday. I left out what you bought on Tuesday.",
          },
          {
            k: "bot",
            by: "garage",
            t: "Booked for Saturday at 9:00 at your usual garage. It takes about an hour.",
          },
          {
            k: "bot",
            t: "Both are sorted. Saturday starts at 9:00 at the garage, and Chef’s shopping list is above.",
          },
        ],
      }
  }
}
