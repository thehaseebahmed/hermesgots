/** What a host has to offer for the marketplace to show, the tabs it can fill, and its addresses. */
import type { MarketTab } from "@/components/market-item"

/** `market` gates the place; each kind's tab needs its own. */
export const MARKET_FEATURES = {
  market: "market",
  installed: "market_installed",
  skills: "market_skills",
  mcp: "market_mcp",
  plugins: "market_plugins",
  canvases: "market_canvases",
} as const

/** The tabs a host can fill: Discover, then each kind it can add. */
export function marketTabs(has: (feature: string) => boolean): MarketTab[] {
  const kinds = (["skills", "mcp", "plugins", "canvases"] as const).filter((tab) =>
    has(MARKET_FEATURES[tab]),
  )
  return ["discover", ...kinds]
}

/** The page an address names: `market`, then `shelf`, `item` or `added` under it. */
export type MarketAt =
  | { on: "home"; tab: MarketTab }
  | { on: "shelf"; tab: MarketTab; shelf: string }
  | { on: "item"; id: string }
  | { on: "yours"; tab?: MarketTab; bot?: string }
  | { on: "downloads" }

const TABS: readonly MarketTab[] = ["discover", "skills", "mcp", "plugins", "canvases"]

/** A listing's id holds slashes, so it is in the query; what comes under `market` is the page's word. */
export function marketAt(under: string | undefined, search: string): MarketAt | undefined {
  const query = new URLSearchParams(search)
  const tab = TABS.find((one) => one === query.get("tab")) ?? "discover"
  const shelf = query.get("shelf")
  const id = query.get("id")
  if (!under) return { on: "home", tab }
  if (under === "added") {
    const chosen = TABS.find((one) => one === query.get("tab"))
    const bot = query.get("bot")?.trim() || undefined
    return {
      on: "yours",
      ...(chosen ? { tab: chosen } : {}),
      ...(bot ? { bot } : {}),
    }
  }
  if (under === "downloads") return { on: "downloads" }
  if (under === "shelf" && shelf) return { on: "shelf", tab, shelf }
  if (under === "item" && id) return { on: "item", id }
  return undefined
}

/** A tab's own address under a bot, as its Skills and Tools rows open it. */
export const marketTabPath = (tab: MarketTab) =>
  tab === "discover" ? "market" : `market?tab=${tab}`

/** Installed narrowed to one kind, and to one bot where several share the page. */
export const marketAddedPath = (tab: MarketTab, bot?: string) => {
  const query = new URLSearchParams({ tab })
  if (bot) query.set("bot", bot)
  return `market/added?${query}`
}
