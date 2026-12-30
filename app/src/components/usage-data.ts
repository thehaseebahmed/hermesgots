/**
 * What the Usage board is seeded with: the providers Hermes reads usage for by itself (Claude, Codex,
 * OpenRouter and OpenCode Go through `fetch_account_usage`, Nous through its portal), each with only
 * the windows and money its fetcher reports. `TODAY` is the same accounts cut to what the plugin's
 * `usage` route sends now, and `LATER` adds providers Hermes can't read yet.
 */
import type { Fallbacks, UsageAccount, UsageWindow } from "@/lib/provider-usage"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** The board's own clock, so a story reads the same on any day: a Tuesday, 14:12. */
export const NOW = new Date(2026, 11, 29, 14, 12).getTime()

const session = (label: string, usedPercent: number, left: number): UsageWindow => ({
  label,
  usedPercent,
  resetsAt: NOW + left,
  lengthMs: 5 * HOUR,
})
const week = (label: string, usedPercent: number, left: number): UsageWindow => ({
  label,
  usedPercent,
  resetsAt: NOW + left,
  lengthMs: 7 * DAY,
})
const month = (label: string, usedPercent: number, left: number): UsageWindow => ({
  label,
  usedPercent,
  resetsAt: NOW + left,
  lengthMs: 30 * DAY,
})
const model = (window: UsageWindow): UsageWindow => ({ ...window, scope: "model" })

const CLAUDE: UsageAccount = {
  id: "claude",
  provider: "anthropic",
  name: "Claude",
  bots: ["hermes", "scout"],
  windows: [
    session("Current session", 38, 2 * HOUR + 10 * MINUTE),
    week("Current week", 41, 3 * DAY + 4 * HOUR),
    model(week("Opus week", 66, 3 * DAY + 4 * HOUR)),
    model(week("Sonnet week", 12, 3 * DAY + 4 * HOUR)),
  ],
  deciding: "Current week",
  facts: [{ label: "Extra usage", value: "$12.40 of $50.00" }],
}

const CODEX: UsageAccount = {
  id: "codex",
  provider: "openai-codex",
  name: "Codex",
  plan: "Plus",
  bots: ["coder"],
  windows: [session("Session", 27, 3 * HOUR + 5 * MINUTE), week("Weekly", 83, 2 * DAY + 6 * HOUR)],
  deciding: "Weekly",
  facts: [
    { label: "Credits", value: "$4.10" },
    { label: "Resets banked", value: "2" },
  ],
}

const OPENCODE: UsageAccount = {
  id: "opencode",
  provider: "opencode-go",
  name: "OpenCode Go",
  bots: ["tutor"],
  windows: [
    session("Rolling window", 6, 4 * HOUR + 20 * MINUTE),
    week("Weekly", 22, 5 * DAY + 1 * HOUR),
    month("Monthly", 31, 18 * DAY),
  ],
  deciding: "Monthly",
  facts: [],
}

const NOUS: UsageAccount = {
  id: "nous",
  provider: "nous",
  name: "Nous Portal",
  plan: "Plus",
  bots: ["atlas"],
  windows: [
    { label: "Today", usedPercent: 18, resetsAt: NOW + 9 * HOUR + 48 * MINUTE, lengthMs: DAY },
    week("This week", 35, 4 * DAY + 9 * HOUR),
    model(month("Large models (monthly)", 52, 12 * DAY)),
  ],
  deciding: "This week",
  facts: [{ label: "Top-up credits", value: "$8.00" }],
}

const OPENROUTER: UsageAccount = {
  id: "openrouter",
  provider: "openrouter",
  name: "OpenRouter",
  bots: ["chef", "ledger"],
  windows: [{ label: "API key quota", usedPercent: 37.6, detail: "$31.20 of $50.00 left" }],
  facts: [
    { label: "Credits", value: "$18.40" },
    { label: "Spent today", value: "$0.31" },
    { label: "Spent this month", value: "$9.72" },
  ],
}

export const HOME = [CLAUDE, CODEX, OPENCODE, NOUS, OPENROUTER]

/**
 * Bots on accounts of their own: two Codex logins, which Hermes knows by email, and two Claude ones,
 * which it can't name, so the bots on them do.
 */
export const LOGINS: UsageAccount[] = [
  { ...CLAUDE, bots: ["hermes"] },
  { ...CODEX, login: "work@acme.example" },
  {
    ...CODEX,
    id: "codex-ada",
    plan: "Pro",
    login: "ada@home.example",
    bots: ["critic"],
    windows: [
      session("Session", 12, 1 * HOUR + 40 * MINUTE),
      week("Weekly", 34, 3 * DAY + 20 * HOUR),
    ],
    facts: [],
  },
  {
    ...CLAUDE,
    id: "claude-scout",
    bots: ["scout", "lens"],
    windows: [
      session("Current session", 71, 48 * MINUTE),
      week("Current week", 58, 2 * DAY + 2 * HOUR),
    ],
    facts: [],
  },
  OPENROUTER,
]

/** An account as the route sends it now: its windows, with no length, money or shared login. */
const asSent = ({ windows, ...account }: UsageAccount): UsageAccount => ({
  ...account,
  bots: ["hermes"],
  windows: windows.map((window) => ({ ...window, lengthMs: undefined })),
  facts: [],
})

export const TODAY = [CLAUDE, CODEX, OPENCODE, OPENROUTER].map(asSent)

/** Two providers set up; the other two Hermes reads are left to set up. */
export const PARTIAL: UsageAccount[] = [CLAUDE, OPENROUTER].map(asSent)

/** Coder is the one bot with a fallback model set. The rest wait for their account to come back. */
export const FALLBACKS: Fallbacks = { coder: ["claude"] }

/** Codex's week and OpenCode Go's month both spent: one bot has a fallback and the other doesn't. */
export const SPENT = HOME.map((account): UsageAccount => {
  const spend = (label: string): UsageAccount => ({
    ...account,
    windows: account.windows.map((w) => (w.label === label ? { ...w, usedPercent: 100 } : w)),
  })
  if (account.id === "codex") return spend("Weekly")
  return account.id === "opencode" ? spend("Monthly") : account
})

/** One login the provider won't let the host check again yet, one it can't, one that failed. */
export const UNREAD: UsageAccount[] = [
  { ...CLAUDE, problem: "throttled", readAt: NOW - 40 * MINUTE },
  { ...CODEX, windows: [], facts: [], deciding: undefined, problem: "failed" },
  { ...CLAUDE, id: "claude-key", bots: ["ledger"], windows: [], facts: [], problem: "key" },
  OPENROUTER,
]

export const LATER: UsageAccount[] = [
  ...HOME,
  {
    id: "copilot",
    provider: "copilot",
    name: "GitHub Copilot",
    plan: "Pro",
    bots: ["builder"],
    windows: [month("Premium requests", 44, 3 * DAY)],
    deciding: "Premium requests",
    facts: [],
  },
  {
    id: "kimi",
    provider: "kimi",
    name: "Kimi",
    bots: ["lens"],
    windows: [session("5 hours", 9, 4 * HOUR), week("Weekly", 14, 6 * DAY)],
    deciding: "Weekly",
    facts: [],
  },
  {
    id: "zai",
    provider: "zai",
    name: "Z.ai",
    plan: "Pro",
    bots: ["critic"],
    windows: [session("5 hours", 55, 1 * HOUR), week("Weekly", 30, 3 * DAY)],
    deciding: "5 hours",
    facts: [],
  },
  {
    id: "deepseek",
    provider: "deepseek",
    name: "DeepSeek",
    bots: ["homelab"],
    windows: [],
    facts: [{ label: "Balance", value: "$6.25" }],
  },
]

const more = (provider: string, name: string, bot: string, used: number): UsageAccount => ({
  id: provider,
  provider,
  name,
  bots: [bot],
  windows: [week("Weekly", used, 3 * DAY)],
  deciding: "Weekly",
  facts: [],
})

/** Thirteen accounts, three past what the screen shows before it is asked for the rest. */
export const MANY: UsageAccount[] = [
  ...LATER,
  more("minimax", "MiniMax", "courier", 21),
  more("qwen", "Qwen", "scribe", 48),
  more("mistral", "Mistral", "sentry", 8),
  more("xai", "xAI", "diary", 33),
]

/** The providers set up on the host that Hermes has no usage for. */
export const SILENT = ["DeepSeek", "Groq"]

/** The accounts with Claude's session this far spent, which is the limit a chat meets first. */
const claudeSession = (usedPercent: number) =>
  HOME.map((account): UsageAccount =>
    account.id === "claude"
      ? {
          ...account,
          deciding: "Current session",
          windows: account.windows.map((w) =>
            w.label === "Current session" ? { ...w, usedPercent } : w,
          ),
        }
      : account,
  )

export const CLAUDE_LOW = claudeSession(88)
export const CLAUDE_OUT = claudeSession(100)

/** How full a chat's own context is, as the plugin already records it. */
export const CONTEXT = { model: "anthropic/claude-opus-5", used: 84_000, size: 200_000 }
