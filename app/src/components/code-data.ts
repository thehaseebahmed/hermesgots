/**
 * What the Code board draws: Hermes's coding sessions, as the host and the plugin know them. A
 * session has its own branch in a project, the ask that started it, its to-do list, the files it
 * changed, its helpers, its pull request and what it made. Its state is one of the waits the app
 * already shows (a command to allow, a plan to read, a question), working, checks passed or resting.
 */
import type { WorkListHelper } from "@/lib/session-work"

export type SessionState = "approval" | "plan" | "question" | "working" | "ready" | "resting"
export type Mode = "plan" | "edits" | "auto"
export type StepKind = "done" | "doing" | "todo"

export interface ToolRow {
  verb: string
  what: string
  add?: number
  rem?: number
  /** A command run in the terminal, not a file read or edited. */
  term?: boolean
}

export interface Session {
  id: string
  title: string
  project: string
  branch: string
  ask: string
  state: SessionState
  mode: Mode
  cmd?: string
  plan?: string[]
  question?: string
  options?: string[]
  todos: [string, StepKind][]
  changes: [string, number, number][]
  helpers: WorkListHelper[]
  pr?: { n: number; passed: boolean }
  made: [string, string][]
  said: string
  tools: ToolRow[]
  /** Resting sessions say since when. */
  since?: string
  /** A working session's last move, as its row shows it. */
  when?: string
  /** A run that ended since the read point. */
  unread?: boolean
  /** The bot that runs it, for a super agent's faces. */
  who: string
}

export const SESSIONS: Session[] = [
  {
    id: "sync",
    title: "Fix the sync test",
    project: "Gots app",
    branch: "fix/sync-test",
    ask: "The sync test fails on main since this morning. Find out why and fix it.",
    state: "approval",
    mode: "edits",
    cmd: "pnpm vitest run sync --reporter verbose",
    todos: [
      ["Read the failing test", "done"],
      ["Find what changed in sync.ts", "done"],
      ["Run the sync tests", "doing"],
      ["Fix the cause", "todo"],
    ],
    changes: [["app/src/lib/sync.ts", 12, 4]],
    helpers: [],
    pr: { n: 214, passed: false },
    made: [],
    said: "The test started failing after the read-point change. It expects the newer of two moments, and the merge now keeps the older one. I want to run the sync tests to be sure before I change it.",
    tools: [
      { verb: "Read", what: "sync.test.ts" },
      { verb: "Searched", what: "“readPoint” in app/src" },
      { verb: "Edited", what: "sync.ts", add: 12, rem: 4 },
    ],
    who: "scout",
  },
  {
    id: "drawer",
    title: "Smoother drawer",
    project: "Gots app",
    branch: "feat/smoother-drawer",
    ask: "The drawer stutters when it opens on my phone. Make it smooth.",
    state: "plan",
    mode: "plan",
    plan: [
      "Measure the open on a phone build with the performance panel.",
      "Move the drawer to a transform instead of animating its width.",
      "Stop the thread list from redrawing while the drawer slides.",
      "Check it on a slow phone and in reduced motion.",
      "Open a pull request with a before and after.",
    ],
    todos: [],
    changes: [],
    helpers: [],
    made: [],
    said: "I looked at how the drawer opens. It animates its width, which makes the whole page lay out again on every frame. Here’s how I’d fix it.",
    tools: [
      { verb: "Read", what: "drawer.tsx" },
      { verb: "Read", what: "app-shell.tsx" },
    ],
    who: "hermes",
  },
  {
    id: "faces",
    title: "Bot faces in the switcher",
    project: "Gots app",
    branch: "feat/switcher-faces",
    ask: "Show each bot’s Coin face in the switcher rows.",
    state: "question",
    mode: "edits",
    question: "Should the face sit before the name, or after it?",
    options: ["Before", "After"],
    todos: [
      ["Draw the Coin in the row", "done"],
      ["Size it for tablet and desktop", "done"],
      ["Place it beside the name", "doing"],
      ["Update the stories", "todo"],
    ],
    changes: [
      ["app/src/components/bot-strip.tsx", 38, 6],
      ["app/src/components/coin.tsx", 64, 0],
    ],
    helpers: [],
    made: [],
    said: "The face is drawn and sized. One thing to settle before I place it.",
    tools: [
      { verb: "Created", what: "coin.tsx", add: 64, rem: 0 },
      { verb: "Edited", what: "bot-strip.tsx", add: 38, rem: 6 },
    ],
    who: "hermes",
  },
  {
    id: "storybook",
    when: "14:24",
    title: "Storybook redesign section",
    project: "Gots app",
    branch: "feat/storybook-redesign",
    ask: "Turn the redesign into Storybook stories under a new Redesign folder: Foundation, Atoms, Molecules and Screens.",
    state: "working",
    mode: "auto",
    todos: [
      ["Make the Redesign folder", "done"],
      ["Write the Foundation stories", "done"],
      ["Check the colour tokens", "done"],
      ["Write the Atoms stories", "doing"],
      ["Write the Molecules stories", "todo"],
      ["Write the Screens stories", "todo"],
    ],
    changes: [
      ["stories/redesign/foundation/colors.stories.tsx", 148, 0],
      ["stories/redesign/foundation/type.stories.tsx", 96, 0],
      ["stories/redesign/atoms/coin.stories.tsx", 88, 0],
      ["stories/redesign/atoms/pill.stories.tsx", 9, 0],
      [".storybook/preview.ts", 3, 2],
    ],
    helpers: [
      {
        id: "h-atoms",
        goal: "Checking the Atoms against the canvas",
        state: "running",
        model: "opencode-go/deepseek-v4.1-flash",
      },
      {
        id: "h-molecules",
        goal: "Drafting the Molecules stories",
        state: "done",
        model: "opencode-go/deepseek-v4.1-flash",
      },
    ],
    made: [
      ["tokens-check.md", "Today, 08:02"],
      ["atoms-sheet.png", "Today, 08:10"],
    ],
    said: "Foundation is done: colours, type and spacing, read from the app’s own tokens. I’ve asked two sub-agents to check the Atoms against the canvas and to draft the Molecules while I write the Atoms.",
    tools: [
      { verb: "Created", what: "colors.stories.tsx", add: 148, rem: 0 },
      { verb: "Created", what: "type.stories.tsx", add: 96, rem: 0 },
      { verb: "Edited", what: "preview.ts", add: 3, rem: 2 },
      { verb: "Ran", what: "pnpm storybook build", term: true },
    ],
    who: "courier",
  },
  {
    id: "dns",
    when: "13:58",
    title: "Fix the router’s DNS",
    project: "Homelab",
    branch: "fix/dns",
    ask: "Lookups are slow on the home network. Fix the DNS.",
    state: "working",
    mode: "edits",
    todos: [
      ["Find the slow lookups", "done"],
      ["Change the DNS settings", "doing"],
      ["Test from three devices", "todo"],
    ],
    changes: [["router/dnsmasq.conf", 6, 2]],
    helpers: [],
    made: [],
    said: "The router asks a resolver that times out first. I’m moving it to the end of the list.",
    tools: [{ verb: "Edited", what: "dnsmasq.conf", add: 6, rem: 2 }],
    who: "scout",
  },
  {
    id: "tags",
    when: "12:41",
    unread: true,
    title: "Tags page",
    project: "Website",
    branch: "feat/tags",
    ask: "Add a page that lists posts by tag.",
    state: "working",
    mode: "edits",
    todos: [
      ["List the tags", "done"],
      ["Build the page", "done"],
      ["Link it from each post", "done"],
      ["Check the page on a phone", "doing"],
      ["Open a pull request", "todo"],
    ],
    changes: [
      ["src/pages/tags.astro", 54, 0],
      ["src/layouts/post.astro", 9, 2],
    ],
    helpers: [],
    made: [],
    said: "The page is built and linked. Checking it on a phone size now.",
    tools: [{ verb: "Created", what: "tags.astro", add: 54, rem: 0 }],
    who: "scout",
  },
  {
    id: "roster",
    title: "Roster on tablet",
    project: "Gots app",
    branch: "feat/roster-tablet",
    ask: "Bring the Roster to tablets.",
    state: "ready",
    mode: "edits",
    todos: [
      ["Lay the Roster out for tablets", "done"],
      ["Hold to open on the rail", "done"],
      ["Write the stories", "done"],
      ["Run the tests", "done"],
      ["Open a pull request", "done"],
    ],
    changes: [
      ["app/src/components/roster.tsx", 120, 14],
      ["app/src/components/rail.tsx", 22, 3],
    ],
    helpers: [],
    pr: { n: 212, passed: true },
    made: [["roster-open.png", "Today, 06:20"]],
    said: "Done. #212 is open and all 7 checks passed. I’ll close this session once it lands.",
    tools: [
      { verb: "Ran", what: "pnpm test", term: true },
      { verb: "Opened", what: "pull request #212" },
    ],
    who: "hermes",
  },
  {
    id: "meetings",
    title: "Meetings export",
    project: "Gots app",
    branch: "feat/meetings-export",
    ask: "Let me export a meeting as Markdown.",
    state: "resting",
    mode: "edits",
    todos: [
      ["Write the export", "done"],
      ["Add the menu row", "todo"],
    ],
    changes: [["app/src/lib/meeting-export.ts", 71, 0]],
    helpers: [],
    made: [],
    said: "The export works. I stopped before adding the menu row.",
    tools: [],
    since: "Idle since yesterday",
    who: "hermes",
  },
  {
    id: "backup",
    title: "Back up the router settings",
    project: "Homelab",
    branch: "chore/router-backup",
    ask: "Back up the router’s settings every night.",
    state: "resting",
    mode: "edits",
    todos: [["Write the backup script", "done"]],
    changes: [["scripts/router-backup.sh", 31, 0]],
    helpers: [],
    made: [],
    said: "The script is written. Say when you want it scheduled.",
    tools: [],
    since: "Idle since Friday",
    who: "atlas",
  },
]

export const CODE_PROJECTS = ["Gots app", "Website", "Homelab"]

/** The repositories each prototype project codes in, as a new code session's start lists them. */
export const CODE_REPOS: Record<string, { name: string; path: string }[]> = {
  "Gots app": [
    { name: "gotsfather/hermesgots", path: "/w/hermesgots" },
    { name: "gotsfather/gots-website", path: "/w/gots-website" },
  ],
  Website: [{ name: "gotsfather/gots-website", path: "/w/gots-website" }],
  Homelab: [
    { name: "homelab/nix", path: "/w/nix" },
    { name: "homelab/scripts", path: "/w/scripts" },
  ],
}

/** Sessions resolved this week, for the board's Done band. */
export const RESOLVED_THIS_WEEK: {
  id: string
  title: string
  project: string
  branch: string
}[] = [
  { id: "r1", title: "Fix the sync test", project: "Gots app", branch: "fix/sync-test" },
  { id: "r2", title: "Tidy the tag list", project: "Gots app", branch: "fix/tag-list" },
  { id: "r3", title: "Move the DNS records", project: "Homelab", branch: "chore/dns-records" },
  { id: "r4", title: "Pin the meeting notes", project: "Gots app", branch: "feat/pin-notes" },
  { id: "r5", title: "Shorten the release notes", project: "Website", branch: "docs/release-notes" },
  { id: "r6", title: "Back up the database", project: "Homelab", branch: "feat/db-backup" },
  { id: "r7", title: "Rename the billing job", project: "Gots app", branch: "chore/billing-job" },
  {
    id: "r8",
    title: "Fix the dark theme border",
    project: "Website",
    branch: "fix/dark-border",
  },
  { id: "r9", title: "Clean up old packages", project: "Homelab", branch: "chore/old-packages" },
  { id: "r10", title: "Tidy the changelog", project: "Gots app", branch: "docs/changelog" },
  { id: "r11", title: "Update the pricing page", project: "Website", branch: "feat/pricing" },
  { id: "r12", title: "Rotate the server logs", project: "Homelab", branch: "chore/rotate-logs" },
]

/** A new session's branch, made from its ask the way the plugin names one. */
export const branchFor = (title: string) =>
  "feat/" +
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 28)

export const stepOf = (s: Session) => s.todos.find(([, k]) => k === "doing")?.[0] ?? "Working"
export const doneOf = (s: Session) => s.todos.filter(([, k]) => k === "done").length
export const sumOf = (s: Session): [number, number] =>
  s.changes.reduce<[number, number]>((a, c) => [a[0] + c[1], a[1] + c[2]], [0, 0])
export const isWaiting = (state: SessionState) =>
  state === "approval" || state === "plan" || state === "question"

/** A session Hermes has just started from what you asked: working on its own branch, nothing done yet. */
export function makeSession(id: string, ask: string, project: string): Session {
  const title = ask.length > 44 ? `${ask.slice(0, 43)}…` : ask
  return {
    id,
    title,
    project,
    branch: branchFor(title),
    ask,
    state: "working",
    mode: "edits",
    todos: [["Read the code around it", "doing"]],
    changes: [],
    helpers: [],
    made: [],
    said: "",
    tools: [],
    who: "hermes",
  }
}

const patch = (path: string, diff: string) => ({
  name: "patch",
  arguments: JSON.stringify({ path }),
  result: JSON.stringify({ success: true, diff }),
})

/** The edit calls behind a few of the files the sessions changed, for the file sheet they open. */
export const EDITS: Record<string, { name: string; arguments: string; result?: string }[]> = {
  "stories/redesign/atoms/pill.stories.tsx": [
    {
      name: "write_file",
      arguments: JSON.stringify({
        path: "stories/redesign/atoms/pill.stories.tsx",
        content: [
          'import type { Meta } from "@storybook/react-vite"',
          "",
          'import { Pill } from "@/components/pill"',
          "",
          'export default { title: "Redesign/Atoms/Pill" } satisfies Meta',
          "",
          "export const Idle = () => <Pill>Idle</Pill>",
          'export const Working = () => <Pill tone="green">Working</Pill>',
          'export const Waiting = () => <Pill tone="info">Needs you</Pill>',
        ].join("\n"),
      }),
      result: JSON.stringify({ success: true }),
    },
  ],
  ".storybook/preview.ts": [
    patch(
      ".storybook/preview.ts",
      '--- a\n+++ b\n@@ -4,2 +4,3 @@\n import "../src/index.css"\n-import { withTheme } from "./theme"\n+import { withTheme } from "./theme"\n+import { withViewport } from "./viewport"',
    ),
    patch(
      ".storybook/preview.ts",
      '--- a\n+++ b\n@@ -12,2 +13,2 @@\n-  decorators: [withTheme],\n+  decorators: [withTheme, withViewport],\n   parameters: { layout: "fullscreen" },',
    ),
  ],
}
