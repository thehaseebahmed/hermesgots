import type { BotTab } from "@/lib/bot-tabs"
import { botTabPath } from "@/lib/bot-tabs"
import { fieldLabel } from "@/lib/general-settings"
import { customEndpointId } from "@/lib/llm-providers"
import { readTarget } from "@/lib/providers"

/**
 * What a page's sub-screens are. An edit is a pushed screen below 1024px and a centred card from it;
 * a detail is a pushed screen below 1024px and the page pane from it (ADR 0055). A pick is neither —
 * it opens as a sheet below 1024px and a centred card from it, without an address of its own.
 */
export type SubKind = "edit" | "detail"

export type BotSub = {
  id: string
  kind: SubKind
  /** What the pushed screen and the card are titled. */
  title: string
  /**
   * Whether the page lists things that each have a page of their own, so its address carries one
   * more segment than the page's own — the providers card's rows, and the page behind any one.
   * Which of them have a page is the entry's own test (`SubEntry`), never another page's.
   */
  holds?: "items"
  /** The item this address names, where it names one of that list's. */
  item?: string
  /**
   * The field's own name, where the screen's title says what the screen does instead ("Edit API base
   * URL" over a field labelled *API base URL*). Left off, the field is labelled with the title.
   */
  label?: string
}

/**
 * An entry in the table: the sub-screen a segment names, and — where that sub-screen is a list whose
 * items each have a page of their own — the list's own test of one of them and the title that page
 * wears. A page that holds items states both, so no page can inherit another's idea of what it
 * holds: which names are pages is the list's to know, and a second such page says its own.
 */
type SubEntry =
  | (BotSub & { holds?: undefined })
  | (BotSub & {
      holds: "items"
      /** Whether this list has a page behind that name; one it doesn't hold names nothing. */
      hasPage: (name: string) => boolean
      /** What the page behind that name is titled. */
      titleOf: (name: string) => string
    })

/** The sub-screens whose ids the pages themselves name. */
const FIXED: Partial<Record<BotTab, SubEntry[]>> = {
  // The bot's own page: how it connects to its Hermes. A bot's name is its host's and is drawn
  // without a row that would open an edit for it (ADR 0149).
  bot: [
    // The screen is named for what it does and the field for the setting it holds, so a form's
    // title and its label are never the same two words.
    { id: "base-url", kind: "edit", title: "Edit API URL", label: "API URL" },
    { id: "server-key", kind: "edit", title: "Edit API key", label: "API key" },
    // The bot's own words, edited whole from its profile: a detail, so a phone pushes the editor and
    // a laptop draws it in the profile's own lane (ADR 0219).
    { id: "soul", kind: "detail", title: "Soul" },
    { id: "user", kind: "detail", title: "User" },
    { id: "memory", kind: "detail", title: "Memory" },
    // The words its speech leans towards, opened from the profile's AI Dictation group: a list that
    // is only read and edited, so it takes the profile's place as a file does.
    { id: "vocabulary", kind: "detail", title: "Vocabulary" },
    // The providers this bot has been given, opened from its profile's provider section: a target
    // spells its kind and its id (`llm:openai`, `stt:groq`), so the list's own test of one is the
    // rule the app reads a target by, and no other name is a screen (ADR 0256).
    {
      id: "provider",
      kind: "detail",
      title: "Provider",
      holds: "items",
      hasPage: (name) => readTarget(name) !== undefined,
      titleOf: () => "Provider",
    },
  ],
  // The topic is Gots's; the server URL and the token are Hermes's own NTFY_ variables.
  notifications: [
    { id: "topic", kind: "edit", title: "Edit Topic", label: "Topic" },
    { id: "server", kind: "edit", title: "Edit Server URL", label: "Server URL" },
    { id: "token", kind: "edit", title: "Edit Auth token", label: "Auth token" },
  ],
  // The address the bot reaches Kimi WebBridge's daemon at: loopback, or https behind a tunnel.
  "web-browser": [
    { id: "address", kind: "edit", title: "Edit WebBridge address", label: "WebBridge address" },
  ],
  // General reads its rows from the host, so its edits are keyed below; the chain after the main
  // model is the one it holds a page of its own for.
  general: [{ id: "fallback_providers", kind: "detail", title: "Fallback providers" }],
  // The LLM Providers page's rows are the host's catalog, which this table can't read: any slug is
  // an address, and the page says in its own words where the host lists no such provider. Every
  // slot's screen carries a verb — the screen names the provider itself once the block it reads has
  // landed, since a slug is not a name a reader knows.
  "llm-providers": [
    // The page's own `+`, which adds an endpoint: a fixed id, since it is no endpoint of the host's
    // and so has no slug to be named by. FIXED is matched before the page's items, so this can never
    // be mistaken for one.
    { id: "add", kind: "detail", title: "Add Custom Provider" },
    {
      id: "key",
      kind: "detail",
      title: "Edit Provider",
      holds: "items",
      hasPage: (name) => name.trim().length > 0,
      titleOf: (name) => (customEndpointId(name) ? "Edit Custom Provider" : "Edit Provider"),
    },
  ],
  agents: [
    { id: "new", kind: "detail", title: "Link external agent" },
    {
      id: "edit",
      kind: "detail",
      title: "External agent",
      holds: "items",
      hasPage: (name) => name.trim().length > 0,
      titleOf: (name) => name,
    },
  ],
}

/** The pages whose sub-screens are named by an item they hold. */
const ITEM_PAGES: BotTab[] = ["mcps", "skills"]

/**
 * The pages whose edits are named by the host's own keys: a host tab's rows are the bot's Hermes
 * settings, so its edit ids are whatever that host spells, and the page titles the one it was asked
 * for.
 */
const KEYED_PAGES: BotTab[] = [
  "general",
  "terminal",
  "delegation",
  "browser-settings",
  "text-to-speech",
  "speech-to-text",
  "vault",
]

/**
 * The sub-screen a URL's fourth and fifth segments name, or nothing where the page has none by that
 * name. A fifth segment is only ever an item of a list, so a deeper address is that list's page for
 * an item rather than an unknown id. The list itself is no screen — its rows are drawn on the page
 * they belong to — so its bare address names nothing and the page draws.
 */
export function botSubOf(
  tab: BotTab,
  segment: string | undefined,
  leaf?: string,
): BotSub | undefined {
  if (!segment) return undefined
  const fixed = FIXED[tab]?.find((sub) => sub.id === segment)
  if (fixed) {
    if (fixed.holds !== "items") return fixed
    if (!leaf) return undefined
    const name = decode(leaf)
    // The list's own test of its leaves: a name this page doesn't hold names nothing, and the
    // address falls back as it did before.
    if (!fixed.hasPage(name)) return undefined
    return {
      id: fixed.id,
      kind: fixed.kind,
      title: fixed.titleOf(name),
      holds: "items",
      item: name,
    }
  }
  if (ITEM_PAGES.includes(tab)) return { id: segment, kind: "detail", title: decode(segment) }
  // A keyed page's edit is titled from the key itself, which is all a URL knows before the host has
  // answered: the page draws the row's own label once the block lands.
  if (KEYED_PAGES.includes(tab)) {
    const label = fieldLabel(decode(segment))
    // Every drill-in form says what it does; its field says which setting it holds.
    return { id: decode(segment), kind: "edit", title: `Edit ${label}`, label }
  }
  return undefined
}

/**
 * A page's own segment, a sub-screen's, and — where that sub-screen is one of a list's items — the
 * item's: each escaped on its own, so an id that holds a slash stays one segment.
 */
export function botSubPath(botId: string, tab: BotTab, id: string, item?: string): string {
  const base = `${botTabPath(botId, tab)}/${encodeURIComponent(id)}`
  return item ? `${base}/${encodeURIComponent(item)}` : base
}

/**
 * What one page of a bot's settings is about — the key a refusal is held under, since a refusal is
 * about the thing that was written and the next bot or the next page carries none of it. A sub is
 * the empty string where the page holds none, so a page and its first sub never share a key.
 */
export function botSubject(botId: string, tab: BotTab, sub?: string): string {
  return `${botId}/${tab}/${sub ?? ""}`
}

function decode(segment: string) {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}
