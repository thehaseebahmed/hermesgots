/**
 * The pages that open over a bot's profile: the Gots pages for what it can use (Skills, Tools, Browser) its Providers and ntfy,
 * Advanced settings listing them and the host's own Hermes settings pages. Each has a segment in the address
 * (`profile/skills`, `profile/terminal`), a title for its bar and the plugin feature it needs.
 */
import { BROWSE_FEATURE } from "@/lib/browse"
import { CONFIG_TAB_IDS, CONFIG_TABS, configTabAt, type ConfigTab } from "@/lib/host-config"
import { LLM_PROVIDERS } from "@/lib/llm-providers"
import { MCP_FEATURES } from "@/lib/mcp-host"
import { PHONE_FEATURE } from "@/lib/phone"
import { SKILL_FEATURES } from "@/lib/skills-host"
import { STT_KEYS } from "@/lib/stt-providers"
import { WEBBRIDGE_FEATURE } from "@/lib/webbridge"

/** The plugin feature a bot's ntfy page is offered on (`plugin/ntfy.py`). */
export const NTFY_FEATURE = "push_ntfy"

const OWN_PAGES = {
  skills: { segment: "skills", title: "Skills", feature: SKILL_FEATURES.list },
  tools: { segment: "tools", title: "Tools", feature: MCP_FEATURES.list },
  webBrowser: { segment: "web-browser", title: "Browser", feature: WEBBRIDGE_FEATURE },
  browserTab: { segment: "browser-tab", title: "Your Chrome", feature: BROWSE_FEATURE },
  phone: { segment: "phone", title: "Phone", feature: PHONE_FEATURE },
  providers: { segment: "providers", title: "Providers", feature: LLM_PROVIDERS },
  ntfy: { segment: "ntfy", title: "ntfy", feature: NTFY_FEATURE },
} as const

const ADVANCED_PAGE = { segment: "advanced", title: "Advanced settings" } as const
const CONNECTION_PAGE = { segment: "connection", title: "Connection" } as const

export type OwnPage = keyof typeof OWN_PAGES
export type ProfileSubpage = ConfigTab | OwnPage | "advanced" | "connection"

const OWN_IDS = Object.keys(OWN_PAGES) as OwnPage[]

export const isOwnPage = (page: ProfileSubpage): page is OwnPage => page in OWN_PAGES

const about = (page: ProfileSubpage) =>
  page === "advanced"
    ? ADVANCED_PAGE
    : page === "connection"
      ? CONNECTION_PAGE
      : isOwnPage(page)
        ? OWN_PAGES[page]
        : CONFIG_TABS[page]

export const subpageSegment = (page: ProfileSubpage) => about(page).segment
export const subpageTitle = (page: ProfileSubpage) => about(page).title

/**
 * The page a subpage steps back to, or undefined for the profile itself. Advanced settings is the
 * profile's own page; the pages it lists step back to it, and the capability pages to the profile.
 */
export function subpageBack(page: ProfileSubpage): ProfileSubpage | undefined {
  if (page === "advanced") return undefined
  if (page === "connection") return "advanced"
  if (isOwnPage(page)) return page === "ntfy" ? "advanced" : undefined
  return "advanced"
}

/**
 * Whether the host offers this page: Providers opens for either kind of provider key it can write,
 * Advanced while any page it lists does, and Advanced and Connection for a bot this device links to
 * no host of its own (`unlinked`).
 */
export function subpageOffered(
  page: ProfileSubpage,
  has: (feature: string) => boolean,
  unlinked = false,
) {
  if (page === "connection") return unlinked
  if (page === "advanced")
    return (
      unlinked ||
      has(NTFY_FEATURE) ||
      CONFIG_TAB_IDS.some((one) => has(CONFIG_TABS[one].feature))
    )
  if (page === "providers") return has(LLM_PROVIDERS) || has(STT_KEYS)
  return has(isOwnPage(page) ? OWN_PAGES[page].feature : CONFIG_TABS[page].feature)
}

/** The tab a browser tab's address names (`profile/browser-tab?tab=12`). */
export function browserTabAt(search: string) {
  const tab = new URLSearchParams(search).get("tab")
  return tab && /^\d+$/.test(tab) ? Number(tab) : undefined
}

/** The page a segment of the address names, if any. */
export function subpageAt(segment: string | undefined): ProfileSubpage | undefined {
  if (!segment) return undefined
  if (segment === ADVANCED_PAGE.segment) return "advanced"
  if (segment === CONNECTION_PAGE.segment) return "connection"
  return OWN_IDS.find((page) => OWN_PAGES[page].segment === segment) ?? configTabAt(segment)
}
