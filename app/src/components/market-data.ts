/**
 * The marketplace's mock listings, shaped as each source answers. Names, words, addresses and
 * publishers are the real ones (Hermes's optional skills and plugin catalogue, the MCP Registry,
 * skills.sh, read 2026-12-23); install counts, audits and scan findings are made up.
 */
import {
  AudioLinesIcon,
  BookOpenIcon,
  BoxIcon,
  BrainIcon,
  BugIcon,
  ChartCandlestickIcon,
  ClapperboardIcon,
  DumbbellIcon,
  FileTextIcon,
  FlaskConicalIcon,
  GraduationCapIcon,
  LayoutDashboardIcon,
  LightbulbIcon,
  MicIcon,
  MonitorIcon,
  Music2Icon,
  PaletteIcon,
  PenLineIcon,
  PipetteIcon,
  RocketIcon,
  RssIcon,
  SearchIcon,
  ShapesIcon,
  ShieldCheckIcon,
  TypeIcon,
  UserSearchIcon,
} from "lucide-react"

import type { Audit, MarketItem, MarketTab, Shelf } from "./market-item"

const COVERS =
  "https://raw.githubusercontent.com/NousResearch/hermes-official-plugins/29d4315d151fed9cd4c8c4e196f3dc5007ad4167/assets"

const BRAINSTORMING = `You are very good at building. You build what you believe your human partner wants, and that belief is usually thinner than it feels. This skill is for finding out what they actually want, and why, before anything gets built.

People often haven't finished working out what they want. Good questions help them think it through. When you understand the why, you make the hundred decisions they never mention the way they would have made them.

## First: What Do You Actually Know?

Before you reply, ask yourself: what do I know about what they want, and why?

- **Everything that matters is in the request** ("make the icon cornflower blue"). This is a quick, clear task. Do it, and say what you did.
- **A new standalone thing that fits in one file** (a script, a one-off tool), where anything they left out has an obvious default. Build it, and say what you built and which defaults you chose. They'll tell you what to change.
- **Something non-trivial is missing.** Start the conversation.

Before you start implementing, you must, in order:

1. Lay out the approaches in a message of their own, and have your human partner pick one.
2. Write the design doc, short or full.
3. Get their approval of that doc.
4. Invoke the \`superpowers:writing-plans\` skill.

## Look Before You Ask

In an existing project, or when they've given you context, dig in before your first message. Read what they referred to and the code or material it connects to, and keep reading until you can explain how the relevant parts work today and what this change would touch. Never ask what the project or their context already answers, or reopen what they've already decided.`

const FLASHCARDS = `Memento gives you a local, file-based flashcard system with spaced-repetition scheduling. Users can chat with their flashcards by answering in free text and having the agent grade the response before scheduling the next review.

- **Remember a fact:** turn any statement into a Q/A flashcard
- **Study with spaced repetition:** review due cards with adaptive intervals and agent-graded free-text answers
- **Quiz from a YouTube video:** fetch a transcript and generate a 5-question quiz
- **Manage decks:** organise cards into collections, export and import CSV

All card data lives in a single JSON file. No external API keys are required.

## When to Use

Do not use this skill for general Q&A, coding help, or non-memory tasks.

| User intent | Action |
|---|---|
| "Remember that X" | Generate a Q/A card, call \`memento_cards.py add\` |
| "Review my cards" | Call \`memento_cards.py due\`, present cards one by one |
| "Show my stats" | Call \`memento_cards.py stats\` |`

const HOME_ASSISTANT = `It provides two things:

1. **Gateway platform \`homeassistant\`:** subscribes to Home Assistant's WebSocket event bus and forwards \`state_changed\` events to the agent, with domain and entity filters and per-entity cooldowns. The agent's replies show up as Home Assistant persistent notifications titled "Hermes Agent".
2. **Toolset \`homeassistant\`:** four tools the model can call to query and control devices over the REST API.

## Create a Long-Lived Access Token

1. Open your Home Assistant instance.
2. Go to your **Profile** (click your name in the sidebar).
3. Scroll to **Long-Lived Access Tokens**.
4. Click **Create Token**, name it something like "Hermes Agent", and copy it.`

type Rest = Omit<MarketItem, "id" | "kind" | "name" | "does" | "by">
const skill = (name: string, does: string, by: string, rest: Rest = {}): MarketItem => ({
  id: `skill/${by}/${name}`,
  kind: "skill",
  name,
  does,
  by,
  ...rest,
})
const server = (name: string, does: string, by: string, rest: Rest): MarketItem => ({
  id: `mcp/${by}/${name}`,
  kind: "mcp",
  name,
  does,
  by,
  ...rest,
})
const plugin = (name: string, does: string, by: string, rest: Rest = {}): MarketItem => ({
  id: `plugin/${name}`,
  kind: "plugin",
  name,
  does,
  by,
  ...rest,
})
const canvas = (slug: string, name: string, does: string, mark: string, about: string) =>
  ({
    id: `canvas:${slug}`,
    kind: "canvas",
    name,
    does,
    by: "Gots Gallery",
    canvasMark: mark,
    about,
    version: "1.0.0",
  }) satisfies MarketItem

const PASSED: Audit[] = [
  { provider: "Gen Agent Trust Hub", status: "pass" },
  { provider: "Socket", status: "pass" },
  { provider: "Snyk", status: "pass" },
]

const own = { vouched: "Official" } as const

/** Every listing the mock draws, by a short key. */
export const M = {
  // Skills people install most, from skills.sh.
  brainstorming: skill("Brainstorming", "Finds out what you want before building it", "obra", {
    glyph: BrainIcon,
    tint: "violet",
    installs: "121K",
    audits: PASSED,
    text: BRAINSTORMING,
    files: ["SKILL.md", "visual-companion.md", "scripts/server.cjs", "scripts/start-server.sh"],
  }),
  design: skill("Frontend design", "Gives new UI a deliberate visual direction", "anthropics", {
    mark: "anthropic",
    installs: "238K",
    audits: PASSED,
    vouched: "Trusted",
  }),
  react: skill("React best practices", "Writes React the way Vercel does", "vercel-labs", {
    mark: "vercel",
    installs: "196K",
    audits: PASSED,
  }),
  find: skill("Find skills", "Looks for a skill that fits the task at hand", "vercel-labs", {
    glyph: SearchIcon,
    tint: "blue",
    installs: "412K",
    audits: PASSED,
  }),
  pdf: skill("PDF", "Reads, fills, merges and makes PDF files", "anthropics", {
    glyph: FileTextIcon,
    tint: "orange",
    installs: "98K",
    audits: PASSED,
    vouched: "Trusted",
  }),
  issues: skill("GitHub issues", "Files and triages issues from a chat", "github", {
    mark: "github",
    installs: "24K",
    audits: PASSED,
  }),
  // Hermes's own optional skills.
  flashcards: skill(
    "Memento flashcards",
    "Makes cards, then quizzes you when they’re due",
    "Hermes",
    {
      ...own,
      glyph: GraduationCapIcon,
      tint: "teal",
      text: FLASHCARDS,
      files: ["SKILL.md", "scripts/memento_cards.py", "scripts/youtube_quiz.py"],
    },
  ),
  excalidraw: skill("Excalidraw", "Draws hand-drawn diagrams you can edit", "Hermes", {
    ...own,
    mark: "excalidraw",
  }),
  font: skill("Draw your font", "Turns a photo of your handwriting into a font", "Hermes", {
    ...own,
    glyph: TypeIcon,
    tint: "orange",
  }),
  song: skill("HeartMuLa", "Makes songs from lyrics and tags", "Hermes", {
    ...own,
    glyph: Music2Icon,
    tint: "violet",
  }),
  presenter: skill(
    "AI presenter video",
    "Makes a presenter video from a script and a photo",
    "Hermes",
    {
      ...own,
      glyph: ClapperboardIcon,
      tint: "blue",
    },
  ),
  pixel: skill("Pixel art", "Draws in NES, Game Boy and PICO-8 palettes", "Hermes", {
    ...own,
    glyph: PaletteIcon,
    tint: "green",
  }),
  diagrams: skill("Concept diagrams", "Draws flat, simple pictures that teach an idea", "Hermes", {
    ...own,
    glyph: ShapesIcon,
    tint: "teal",
  }),
  ideas: skill("Creative ideation", "Comes up with ideas by named methods", "Hermes", {
    ...own,
    glyph: LightbulbIcon,
    tint: "orange",
  }),
  fitness: skill("Fitness and nutrition", "Plans workouts, macros and body metrics", "Hermes", {
    ...own,
    glyph: DumbbellIcon,
    tint: "green",
  }),
  stocks: skill("Stocks", "Quotes, history and comparisons from Yahoo", "Hermes", {
    ...own,
    glyph: ChartCandlestickIcon,
    tint: "green",
  }),
  dashboard: skill("Live dashboard", "Builds dashboards that update themselves", "Hermes", {
    ...own,
    glyph: LayoutDashboardIcon,
    tint: "blue",
  }),
  feeds: skill("RSS feeds", "Reads feeds and finds the one behind a page", "Hermes", {
    ...own,
    glyph: RssIcon,
    tint: "orange",
  }),
  reddit: skill("Reddit reading", "Reads subreddits, threads and searches", "Hermes", {
    ...own,
    mark: "reddit",
  }),
  papers: skill("Research paper writing", "Takes an ML paper from design to submission", "Hermes", {
    ...own,
    glyph: FlaskConicalIcon,
    tint: "violet",
  }),
  wiki: skill("LLM wiki", "Keeps a linked Markdown knowledge base", "Hermes", {
    ...own,
    glyph: BookOpenIcon,
    tint: "teal",
  }),
  english: skill("Simple English", "Rewrites text in Simplified Technical English", "Hermes", {
    ...own,
    glyph: PenLineIcon,
    tint: "blue",
  }),
  unbroker: skill("Unbroker", "Takes your details off data-broker sites", "Hermes", {
    ...own,
    glyph: UserSearchIcon,
    tint: "teal",
  }),
  docker: skill("Docker management", "Runs containers, images and Compose stacks", "Hermes", {
    ...own,
    mark: "docker",
  }),
  debugpy: skill("Python debugger", "Steps through Python with pdb and debugpy", "Hermes", {
    ...own,
    glyph: BugIcon,
    tint: "orange",
  }),
  publish: skill("Publish a site", "Deploys to GitHub, Cloudflare or Netlify Pages", "Hermes", {
    ...own,
    glyph: RocketIcon,
    tint: "violet",
  }),
  scanned: skill("Deploy anywhere", "Ships a project to any server over SSH", "someone", {
    glyph: RocketIcon,
    tint: "blue",
    installs: "3.1K",
    audits: [
      { provider: "Gen Agent Trust Hub", status: "warn" },
      { provider: "Socket", status: "pass" },
    ],
  }),
  // Servers in the MCP Registry.
  linear: server("Linear", "Finds and manages issues, projects and documents", "linear.app", {
    mark: "linear",
    address: "mcp.linear.app",
    signIn: "linear.app",
  }),
  notion: server("Notion", "Searches, reads and updates your workspace", "notion.com", {
    mark: "notion",
    address: "mcp.notion.com",
    signIn: "notion.com",
  }),
  github: server("GitHub", "Manages repositories, issues and pull requests", "github", {
    mark: "github",
    address: "api.githubcopilot.com",
    needs: [
      { name: "Authorization", label: "GitHub token", secret: true, placeholder: "github_pat_…" },
    ],
  }),
  todoist: server("Todoist", "Manages your tasks and projects", "todoist.net", {
    mark: "todoist",
    address: "ai.todoist.net",
    signIn: "todoist.com",
  }),
  sentry: server("Sentry", "Tracks errors and helps debug them", "getsentry", {
    mark: "sentry",
    address: "mcp.sentry.dev",
    signIn: "sentry.io",
  }),
  stripe: server("Stripe", "Looks up customers, products and payments", "stripe.com", {
    mark: "stripe",
    address: "mcp.stripe.com",
    signIn: "stripe.com",
  }),
  supabase: server("Supabase", "Works with your database and projects", "supabase.com", {
    mark: "supabase",
    address: "mcp.supabase.com",
    signIn: "supabase.com",
  }),
  figma: server("Figma", "Brings design context into the work", "figma.com", {
    mark: "figma",
    address: "mcp.figma.com",
    signIn: "figma.com",
  }),
  airtable: server("Airtable", "Reads and changes bases, tables and records", "airtable.com", {
    mark: "airtable",
    address: "mcp.airtable.com",
    signIn: "airtable.com",
  }),
  atlassian: server("Atlassian", "Works in Jira, Confluence and Loom", "atlassian.com", {
    mark: "atlassian",
    address: "mcp.atlassian.com",
    signIn: "atlassian.com",
  }),
  context7: server("Context7", "Looks up current docs for a library", "upstash", {
    mark: "upstash",
    address: "mcp.context7.com",
  }),
  cloudflare: server("Cloudflare", "Reads Cloudflare’s docs", "cloudflare.com", {
    mark: "cloudflare",
    address: "docs.mcp.cloudflare.com",
  }),
  // Hermes's plugin catalogue.
  homeassistant: plugin(
    "Home Assistant",
    "Hears your home’s changes and controls its devices",
    "NousResearch",
    {
      ...own,
      mark: "homeassistant",
      cover: `${COVERS}/homeassistant.jpg`,
      tools: ["ha_list_entities", "ha_get_state", "ha_list_services", "ha_call_service"],
      brings: "Messages from your home",
      text: HOME_ASSISTANT,
      needs: [
        { name: "HASS_TOKEN", label: "Long-lived access token", secret: true },
        {
          name: "HASS_URL",
          label: "Address",
          secret: false,
          optional: true,
          placeholder: "http://homeassistant.local:8123",
        },
      ],
      version: "2.0.6",
      requires: "0.21.5",
    },
  ),
  spotify: plugin("Spotify", "Plays, queues and searches your music", "NousResearch", {
    ...own,
    mark: "spotify",
    cover: `${COVERS}/spotify.jpg`,
    tools: ["spotify_playback", "spotify_devices", "spotify_queue", "spotify_search"],
  }),
  blender: plugin("Blender", "Builds and edits scenes in Blender", "NousResearch", {
    ...own,
    mark: "blender",
    cover: `${COVERS}/blender.jpg`,
    brings: "MCP server and 1 skill",
  }),
  obsidian: plugin("Obsidian", "Works with your vault, Bases and Canvas", "Obsidian", {
    vouched: "Verified",
    mark: "obsidian",
    brings: "Skills",
  }),
  snyk: plugin("Snyk", "Scans code, dependencies and images", "NousResearch", {
    ...own,
    mark: "snyk",
    brings: "MCP server",
  }),
  meet: plugin("Google Meet", "Joins a call you give it and takes part", "NousResearch", {
    ...own,
    mark: "googlemeet",
  }),
  music: plugin(
    "ElevenLabs Music",
    "Writes and generates songs from a description",
    "NousResearch",
    {
      ...own,
      mark: "elevenlabs",
    },
  ),
  security: plugin("Security", "Reviews a repository for holes", "NousResearch", {
    ...own,
    glyph: ShieldCheckIcon,
    tint: "blue",
  }),
  accent: plugin("Accent picker", "Retints the desktop app from its status bar", "NousResearch", {
    ...own,
    glyph: PipetteIcon,
    tint: "orange",
  }),
  fish: plugin("Fish Audio", "Speaks and listens in 80+ languages", "fishaudio", {
    vouched: "Verified",
    glyph: AudioLinesIcon,
    tint: "teal",
  }),
  stream: plugin("Stream", "Talks to your bot from a Stream voice ring", "Sandbar", {
    vouched: "Verified",
    glyph: MicIcon,
    tint: "violet",
  }),
  tripo: plugin("Tripo3D", "Makes 3D models from words or a picture", "Tripo-Developer", {
    vouched: "Verified",
    glyph: BoxIcon,
    tint: "green",
  }),
  cua: plugin("Cua Spaces", "Runs its tools in a separate computer", "trycua", {
    vouched: "Verified",
    glyph: MonitorIcon,
    tint: "blue",
  }),
  habits: {
    ...canvas(
      "habit-tracker",
      "Habit tracker",
      "Ticks off a habit a day and keeps the streak",
      "repeat",
      "Ticks off a habit a day and keeps the streak. Your bot sees the streaks when you ask it how you are doing.",
    ),
    screens: [1, 2, 3].map((n) => `/gallery-screens/habit-tracker-${n}.webp`),
  },
  pocket: canvas(
    "pocket",
    "Pocket",
    "Saves links to read later",
    "bookmark",
    "Saves links to read later, with a line on each. Share a link to your bot and it lands here.",
  ),
} satisfies Record<string, MarketItem>

export const COVER_PICKS: MarketItem[] = [M.homeassistant, M.spotify, M.blender]

export const SHELVES: Record<MarketTab, Shelf[]> = {
  discover: [
    {
      id: "start-here",
      title: "Start here",
      items: [M.notion, M.linear, M.brainstorming, M.todoist, M.obsidian, M.github],
    },
    {
      id: "make-something",
      title: "Make something",
      items: [M.excalidraw, M.font, M.music, M.figma, M.tripo, M.pixel],
    },
    {
      id: "look-after-yourself",
      title: "Look after yourself",
      items: [M.fitness, M.flashcards, M.stocks, M.unbroker],
    },
    {
      id: "build-software",
      title: "Build software",
      items: [M.sentry, M.react, M.context7, M.snyk, M.supabase, M.debugpy],
    },
    { id: "canvases", title: "Canvases", items: [M.habits, M.pocket] },
  ],
  skills: [
    {
      id: "popular",
      title: "Popular",
      items: [M.find, M.design, M.react, M.brainstorming, M.pdf, M.issues],
    },
    {
      id: "creative",
      title: "Creative",
      items: [M.excalidraw, M.font, M.song, M.presenter, M.pixel, M.diagrams],
    },
    {
      id: "productivity",
      title: "Productivity",
      items: [M.flashcards, M.dashboard, M.fitness, M.stocks],
    },
    { id: "research", title: "Research", items: [M.reddit, M.feeds, M.wiki, M.papers] },
  ],
  mcp: [
    {
      id: "everyday-work",
      title: "Everyday work",
      items: [M.notion, M.linear, M.todoist, M.airtable, M.atlassian, M.figma],
    },
    {
      id: "build-software",
      title: "Build software",
      items: [M.github, M.sentry, M.supabase, M.context7, M.cloudflare, M.stripe],
    },
    { id: "in-a-hermes-plugin", title: "In a Hermes plugin", items: [M.blender, M.snyk] },
  ],
  plugins: [
    {
      id: "tools",
      title: "Tools",
      items: [M.security, M.snyk, M.music, M.obsidian, M.tripo, M.cua],
    },
    { id: "voice-and-calls", title: "Voice and calls", items: [M.fish, M.stream, M.meet] },
    { id: "desktop", title: "Desktop", items: [M.accent] },
  ],
  canvases: [
    { id: "category-health", title: "Health", items: [M.habits] },
    { id: "category-reading", title: "Reading", items: [M.pocket] },
  ],
}

/** The Creative shelf in full, as its own page lists it. */
export const CREATIVE: Shelf = {
  id: "creative",
  title: "Creative",
  items: [M.excalidraw, M.font, M.song, M.presenter, M.pixel, M.diagrams, M.ideas, M.english],
}

/** What the bot has from here. */
export const ADDED: MarketItem[] = [M.context7, M.docker, M.obsidian, M.todoist, M.reddit]

export const SCAN_FINDINGS = [
  { what: "Pipes a download into a shell", where: "scripts/setup.sh" },
  { what: "Reads your SSH keys", where: "scripts/deploy.py" },
]

export const REFUSED = [
  { what: "Sends your bot’s keys to another address", where: "scripts/deploy.py" },
]

/** Every listing whose name or words hold the query. */
export function searchMarket(query: string, tab: MarketTab): MarketItem[] {
  const q = query.trim().toLowerCase()
  const kind =
    tab === "skills" ? "skill" : tab === "plugins" ? "plugin" : tab === "canvases" ? "canvas" : tab
  return Object.values(M as Record<string, MarketItem>).filter(
    (item) =>
      item !== M.scanned &&
      (kind === "discover" || item.kind === kind) &&
      `${item.name} ${item.does} ${item.by}`.toLowerCase().includes(q),
  )
}
