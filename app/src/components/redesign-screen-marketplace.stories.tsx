/**
 * The Marketplace, one story per moment, in the order a reader meets them. Each story is named and
 * tagged as its moment in `docs/specs/marketplace.md`, which holds what the moment shows; the tests
 * hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { MarketScreen, type MarketStart } from "./market-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Marketplace",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const at = (name: string, tag: string, start: MarketStart): Story => ({
  name,
  tags: [tag],
  render: () => (
    <Screen>
      <MarketScreen start={start} />
    </Screen>
  ),
})

export const Discover = at("Discover", "works-today", "discover")
export const Skills = at("Skills", "works-today", "skills")
export const Mcp = at("MCP servers", "works-today", "mcp")
export const Plugins = at("Plugins", "works-today", "plugins")
export const Canvases = at("Canvases", "works-today", "canvases")
export const Shelf = at("A shelf", "works-today", "shelf")
export const Search = at("Searching", "works-today", "search")
export const Nomatch = at("Nothing matches", "works-today", "nomatch")
export const Loading = at("Reading the marketplace", "works-today", "loading")
export const Nohost = at("Host can't add yet", "works-today", "nohost")
export const Skill = at("A skill", "works-today", "skill")
export const Server = at("An MCP server", "works-today", "server")
export const Plugin = at("A plugin", "works-today", "plugin")
export const Canvas = at("A canvas", "works-today", "canvas")
export const Adding = at("Adding", "works-today", "adding")
export const DownloadActive = at("Downloads indicator", "works-today", "download-active")
export const Downloads = at("Downloads", "works-today", "downloads")
export const DownloadEmpty = at("No downloads", "works-today", "download-empty")
export const Added = at("Added", "works-today", "added")
export const Key = at("What it asks for", "works-today", "key")
export const Signin = at("Signing in", "works-today", "signin")
export const Scan = at("Hermes's scan warns", "works-today", "scan")
export const Refused = at("Hermes's scan refuses", "works-today", "refused")
export const Asks = at("A plugin asks for more", "works-today", "asks")
export const Custom = at("Your own server", "works-today", "custom")
export const Command = at("Your own command", "works-today", "command")
export const Yours = at("What's added", "works-today", "yours")
export const Empty = at("Nothing added", "works-today", "empty")
export const Lineup = at("Every bot's", "works-today", "lineup")
export const Bots = at("Which bots", "works-today", "bots")
export const Everywhere = at("On several bots", "works-today", "everywhere")
export const Installed = at("What every bot has", "works-today", "installed")
export const Failed = at("Didn't start", "works-today", "failed")
