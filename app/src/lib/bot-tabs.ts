/**
 * A bot's settings pages: the URL's third segment is one of these, and every page carries its own.
 * The bot's own page is the entry — its switches, its profile and how it connects, then one card of
 * every page under them — so it carries a segment of its own for its edits, and it is not a row in
 * its own card: the pages that card lists are the settings behind it.
 */

/** One page: the segment naming it, and what its row and its screen are called. */
export type BotPage = {
  segment: BotTab
  title: string
  /** What the page holds, for the row that opens it — the bot's own page is not a row, so it has none. */
  subtitle?: string
}

/** The pages in order with the copy the list draws — the list's structure as data. */
export const BOT_PAGES = [
  {
    segment: "bot",
    title: "Bot",
    subtitle: "The plugin it runs, and how it connects",
  },
  {
    segment: "general",
    title: "General",
    subtitle: "Model, limits, session timeouts and update settings",
  },
  {
    segment: "terminal",
    title: "Terminal",
    subtitle: "The backend and the shell this bot's commands run in",
  },
  {
    segment: "delegation",
    title: "Delegation",
    subtitle: "Subagent model, limits and approvals",
  },
  {
    // The host's browser tab. `browser` is the profile's own sessions tab, so the page's segment
    // carries the word the dashboard does not.
    segment: "browser-settings",
    title: "Browser",
    subtitle: "Timeouts, headed mode, the engine and the profiles",
  },
  {
    segment: "text-to-speech",
    title: "Text-to-speech",
    subtitle: "The provider and the voice this bot speaks with",
  },
  {
    segment: "speech-to-text",
    title: "Speech-to-text",
    subtitle: "Every setting the host's stt section declares",
  },
  {
    segment: "vault",
    title: "Vault",
    subtitle: "The password managers this bot can read",
  },
  {
    segment: "llm-providers",
    title: "LLM Providers",
    subtitle: "The API keys this bot's providers use",
  },
  {
    segment: "coding",
    title: "Coding",
    subtitle: "Away From Keyboard and this bot's pick budget",
  },
  {
    segment: "mcps",
    title: "MCP",
    subtitle: "The servers this bot works with",
  },
  {
    segment: "agents",
    title: "External agents",
    subtitle: "Claude, ChatGPT, Antigravity, inbound and Hermes peers",
  },
  {
    segment: "skills",
    title: "Skills",
    subtitle: "The skills this bot can use",
  },
  {
    segment: "web-browser",
    title: "Browser",
    subtitle: "The built-in browser, or your own Chrome through Kimi WebBridge",
  },
  {
    segment: "notifications",
    title: "Notifications",
    subtitle: "The ntfy server, topic and token this bot publishes to",
  },
] as const

/** The segment naming a page: the list names each one once. */
export type BotTab = (typeof BOT_PAGES)[number]["segment"]

const OLD_TABS: Record<string, BotTab> = {
  dictation: "speech-to-text",
  // The page General held before its rows moved onto the bot's own page.
  "general-old": "bot",
}

/** The settings pages a list draws: every page but the bot's own, whose rows are drawn in its card. */
export const SETTING_PAGES: readonly BotPage[] = BOT_PAGES.filter((page) => page.segment !== "bot")

/** The page a URL's third segment names, old segments included, or nothing where it names none. */
export function botTabOf(segment: string | undefined): BotTab | undefined {
  if (!segment) return undefined
  return BOT_PAGES.find((page) => page.segment === segment)?.segment ?? OLD_TABS[segment]
}

/** The page a segment names: its title and subtitle, for a caller that has one. */
export function botPageOf(tab: BotTab): BotPage {
  return BOT_PAGES.find((page) => page.segment === tab) ?? BOT_PAGES[0]
}

/** A bot's own address: its page, and the settings under it. */
export function botPath(botId: string): string {
  return `/settings/bots/${botId}`
}

/** A host's page under Settings, by the key `groupByHost` names it with (ADR 0248). */
export function hostPath(key: string): string {
  return `/settings/${hostSegment(key)}`
}

/** A host's page under Settings, relative to `/settings/`, by the key `groupByHost` names it with (ADR 0248). */
export function hostSegment(key: string): string {
  return `hosts/${encodeURIComponent(key)}`
}

/**
 * A bot's entry: its own address, which is a doorway rather than a screen. It lands on the bot's Main
 * chat, taking that chat's address in this entry's place, so a bot opens on the conversation it keeps
 * rather than on a list to choose from (an absent Main — a host that publishes none — lands the bot's
 * settings instead, ADR 0213).
 */
export function botMainPath(botId: string): string {
  return `/b/${botId}`
}

/**
 * A bot's routines, at the bot's root. Built from the bot's root and never from a list's address: a
 * routine's notification still opens it, and it is the bot's rather than a list's.
 */
export function botRoutinesPath(botId: string): string {
  return `${botMainPath(botId)}/routines`
}

/**
 * One of a bot's routines, and the address that makes one: a job's id, or `new` where a job id
 * would be — a job id is twelve hex characters, so the two can never be the same segment. Both are
 * children of the bot's routines address, which is the way back from either.
 */
export function botRoutinePath(botId: string, jobId: string): string {
  return `${botRoutinesPath(botId)}/${jobId}`
}

/** The address that makes a routine: the screen a job's own address draws, with nothing in it. */
export function botNewRoutinePath(botId: string): string {
  return botRoutinePath(botId, "new")
}

/**
 * What a bot's routines address hands the one screen: the bot whose heading to open for this visit.
 * Written by `BotRoutinesRoute` and read by the screen, both through here, so neither end casts an
 * untyped navigation state.
 */
export interface RoutinesVisit {
  open?: string
}

/** The state a bot's routines address lands with: this bot's heading open for the visit alone. */
export function routinesVisit(botId: string): RoutinesVisit {
  return { open: botId }
}

/** The bot a routines visit names, where the entry carries one, and nothing for any other state. */
export function openedByVisit(state: unknown): string | undefined {
  const open = (state as RoutinesVisit | null | undefined)?.open
  return typeof open === "string" ? open : undefined
}

/**
 * The pages a bot's profile lists under *Capabilities* rather than `Advanced`: what the bot reaches
 * for beyond its model. Each opens inside the profile and steps back onto it.
 */
export const CAPABILITY_PAGES: readonly BotTab[] = ["mcps", "agents", "skills", "web-browser"]

export function isCapability(tab: BotTab | undefined): boolean {
  return tab !== undefined && CAPABILITY_PAGES.includes(tab)
}

/**
 * Where a page steps back to: a sub-screen to its page, a capability to the profile that lists it,
 * and any other page to `Advanced`.
 */
export function pageBack(botId: string, tab: BotTab, inSub = false): string {
  if (inSub) return botTabPath(botId, tab)
  return isCapability(tab) ? botProfileTabPath(botId, "profile") : botAdvancedPath(botId)
}

/** A page's address: every page carries its own segment, General's included. */
export function botTabPath(botId: string, tab: BotTab): string {
  return `${botPath(botId)}/${tab}`
}

/**
 * The segment the bot's settings pages are listed under, beside the profile that leads them: a bot's
 * address draws its profile, and the pages behind it are `Advanced` — one screen of rows, then the
 * page each row opens at a segment of its own (which is where the pages already stood).
 */
export const ADVANCED_SEGMENT = "advanced"

/** Where a bot's settings pages are listed. */
export function botAdvancedPath(botId: string): string {
  return `${botPath(botId)}/${ADVANCED_SEGMENT}`
}

/**
 * The five tabs a bot's profile holds, in the order its bar draws them. The first is the bot's
 * threads, and it is the address the profile is at, so a reader who opens a bot lands on what it is
 * saying rather than on a list of its own attributes.
 */
export const PROFILE_TABS = ["threads", "approvals", "browser", "upcoming", "profile"] as const

export type ProfileTab = (typeof PROFILE_TABS)[number]

/** The tab a URL's third segment names, or nothing where it names no tab. */
export function profileTabOf(segment: string | undefined): ProfileTab | undefined {
  if (!segment) return undefined
  return PROFILE_TABS.find((tab) => tab === segment)
}

/**
 * A tab's address. The first tab is the profile's own address rather than a segment of its own, so a
 * bot opens on its threads and its bar says so by the address, not by a word the bar invents.
 */
export function botProfileTabPath(botId: string, tab: ProfileTab): string {
  return tab === "threads" ? botPath(botId) : `${botPath(botId)}/${tab}`
}
