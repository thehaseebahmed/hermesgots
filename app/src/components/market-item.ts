/** What a marketplace listing is to the app, whichever source it came from. */
import type { LucideIcon } from "lucide-react"

import type { MarkName } from "./market-marks"

export type MarketKind = "skill" | "mcp" | "plugin" | "canvas"
export type MarketTab = "discover" | "skills" | "mcp" | "plugins" | "canvases"

/** A tint for a listing with no picture of its own, from the chart tokens. */
export type Tint = "green" | "orange" | "blue" | "violet" | "teal"

export interface Audit {
  provider: string
  status: "pass" | "warn" | "fail"
}

/** One value a listing asks for before it is added. */
export interface Need {
  name: string
  label: string
  secret: boolean
  /** Whether it can be left empty. */
  optional?: boolean
  placeholder?: string
  /** What it holds until something else is typed; never a secret. */
  preset?: string
}

/** A thing Hermes's scan found, and the file it is in. */
export interface Finding {
  what: string
  where: string
}

export interface MarketItem {
  id: string
  kind: MarketKind
  name: string
  /** What it does, in one sentence. */
  does: string
  /** Who publishes it: a repository's owner, a verified domain, or Hermes's catalogue's maintainer. */
  by: string
  /** A canvas's own mark, one icon's name or one emoji, drawn as Canvas draws it. */
  canvasMark?: string
  /** Its brand's mark, or a glyph from its tags on a tint. */
  mark?: MarkName
  glyph?: LucideIcon
  tint?: Tint
  /** The host can fetch a picture for it; an address is one Storybook draws. */
  picture?: boolean | string
  /** That picture is the logo of a product it works with, which its publisher rarely owns. */
  logo?: boolean
  /** Vouched for: Hermes's `official` and `trusted`, or the catalogue's `verified`. */
  vouched?: "Official" | "Verified" | "Trusted"
  installs?: string
  audits?: Audit[]
  /** Its publisher's own description, where it says more than `does`. */
  about?: string
  /** Its SKILL.md or README, without the front matter and its first heading. */
  text?: string
  files?: string[]
  /** How many phone screenshots a Gallery canvas has, or their addresses where Storybook draws them. */
  screens?: number | string[]
  /** The catalogue's 2:1 picture: its address, or `true` for one the host fetches. */
  cover?: string | true
  tools?: string[]
  /** What comes with a plugin besides its tools. */
  brings?: string
  /** Where a server runs. */
  address?: string
  /** What the host runs for a server with no address. */
  runs?: string
  needs?: Need[]
  /** The site a server sends the reader to, to sign in. */
  signIn?: string
  version?: string
  requires?: string
  /** What its maintainer says doesn't work yet. */
  issues?: string[]
}

export interface Shelf {
  /** What its own page is asked for by. */
  id: string
  title: string
  items: MarketItem[]
}

export const KIND_NAME: Record<MarketKind, string> = {
  skill: "Skill",
  mcp: "MCP server",
  plugin: "Plugin",
  canvas: "Canvas",
}

/** A command's words, with a quoted part kept as one. */
export function commandWords(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3])
}
