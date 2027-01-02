/**
 * The marketplace on a bot's host, through its Gots plugin (`plugin/market.py`): shelves, search and
 * one listing from the places skills, MCP servers and plugins are published, adding one, and what the
 * bot has. The host asks the sources and runs the adds, so an add finishes with the app closed.
 *
 * Everything in a listing was written by a stranger. It is drawn as text and never acted on.
 */
import type {
  Audit,
  Finding,
  MarketItem,
  MarketKind,
  MarketTab,
  Need,
  Shelf,
} from "@/components/market-item"
import { lookOf } from "@/components/market-look"
import type { TypedServer } from "@/components/market-sheets"
import { MARKET_MARKS, type MarkName } from "@/components/market-marks"
import { MARKET_READ_MS, MCP_ACCESS_MS, WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { pluginBlob, pluginCall, type HostConnection } from "@/lib/plugin-info"

export interface MarketHome {
  covers: MarketItem[]
  shelves: Shelf[]
}

export type ServerState = "on" | "off" | "connecting" | "failed" | "needs_access" | "plugin"

/** Something the bot has. */
export interface AddedItem extends MarketItem {
  /** What the bot itself calls it: a skill's name, a server's, a plugin's key. */
  local: string
  on: boolean
  /** Whether this host can switch it off and on. Absent reads as yes. */
  switchable?: boolean
  /** Whether this host can take it off the bot. Absent reads as yes. */
  removable?: boolean
  state?: ServerState
  /** Why a server isn't running, in the host's words. */
  reason?: string
  /** The host can start its sign-in. */
  access?: boolean
}

export interface CanvasDownload {
  phase: "checking" | "downloading" | "verifying" | "installing"
  title?: string
  mark?: string
  total?: number
  received?: number
}

export interface MarketJob {
  id: string
  state: "adding" | "added" | "failed" | "scan" | "refused" | "signin" | "asks"
  reason?: string
  findings: Finding[]
  /** What a plugin wants beyond a plugin's own. */
  asks: string[]
  /** What the bot calls the server that waits for a sign-in. */
  server?: string
  /** A plugin the bot loads the next time Hermes starts. */
  restart: boolean
  at?: number
  download?: CanvasDownload
}

export interface MarketAdded {
  items: AddedItem[]
  jobs: MarketJob[]
}

type Raw = Record<string, unknown>
const text = (value: unknown) => (typeof value === "string" ? value : "")
const texts = (value: unknown) =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v !== "") : []
const raws = (value: unknown): Raw[] =>
  Array.isArray(value) ? value.filter((v): v is Raw => Boolean(v) && typeof v === "object") : []

const KINDS = new Set<string>(["skill", "mcp", "plugin", "canvas"])
/** The Gallery's own limit on a canvas's screenshots (`plugin/gallery.py`). */
const MOST_SCREENS = 4
const VOUCHED = new Set<string>(["Official", "Verified", "Trusted"])
const STATES = new Set<string>(["on", "off", "connecting", "failed", "needs_access", "plugin"])

/** 412,318 installs as 412K. */
export function countWords(count: number) {
  if (count < 1000) return String(count)
  const [size, unit] = count < 999_500 ? [count / 1000, "K"] : [count / 1_000_000, "M"]
  return `${size < 9.95 ? size.toFixed(1).replace(/\.0$/, "") : Math.round(size)}${unit}`
}

function need(raw: Raw): Need[] {
  const name = text(raw.name)
  if (!name) return []
  // A value the host says nothing about is read the stricter way: secret and needed.
  const secret = raw.secret !== false
  const preset = secret ? "" : text(raw.default)
  const placeholder = text(raw.placeholder)
  return [
    {
      name,
      label: text(raw.label) || name,
      secret,
      ...(raw.optional === true ? { optional: true } : {}),
      ...(placeholder ? { placeholder } : {}),
      ...(preset ? { preset } : {}),
    },
  ]
}

const audit = (raw: Raw): Audit[] => {
  const status = text(raw.status)
  return status === "pass" || status === "warn" || status === "fail"
    ? [{ provider: text(raw.provider), status }]
    : []
}

export function marketItem(raw: Raw): MarketItem | undefined {
  const id = text(raw.id)
  const kind = text(raw.kind)
  if (!id || !KINDS.has(kind)) return undefined
  const name = text(raw.name) || id
  const own = { id, kind: kind as MarketKind, name }
  const mark = text(raw.mark)
  const vouched = text(raw.vouched)
  const said = Object.fromEntries(
    (
      ["about", "text", "address", "runs", "signIn", "version", "requires", "canvasMark"] as const
    ).flatMap((key) => (text(raw[key]) ? [[key, text(raw[key])]] : [])),
  )
  const lists = Object.fromEntries(
    (["files", "tools", "issues"] as const).flatMap((key) =>
      texts(raw[key]).length ? [[key, texts(raw[key])]] : [],
    ),
  )
  const needs = raws(raw.needs).flatMap(need)
  const audits = raws(raw.audits).flatMap(audit)
  return {
    ...own,
    does: text(raw.does),
    by: text(raw.by),
    ...lookOf(own, texts(raw.tags)),
    ...(Object.hasOwn(MARKET_MARKS, mark) ? { mark: mark as MarkName } : {}),
    ...(raw.picture === true ? { picture: true } : {}),
    ...(raw.logo === true ? { logo: true } : {}),
    ...(raw.cover === true ? { cover: true as const } : {}),
    ...(typeof raw.screens === "number" && raw.screens > 0
      ? { screens: Math.min(Math.floor(raw.screens), MOST_SCREENS) }
      : {}),
    ...(VOUCHED.has(vouched) ? { vouched: vouched as MarketItem["vouched"] } : {}),
    ...(typeof raw.installs === "number" && raw.installs > 0
      ? { installs: countWords(raw.installs) }
      : {}),
    ...said,
    ...lists,
    ...(needs.length ? { needs } : {}),
    ...(audits.length ? { audits } : {}),
  }
}

const items = (value: unknown) => raws(value).flatMap((raw) => marketItem(raw) ?? [])
const shelfOf = (raw: Raw): Shelf => ({
  id: text(raw.id),
  title: text(raw.title),
  items: items(raw.items),
})

export function marketAdded(body: unknown): MarketAdded {
  const answer = (body ?? {}) as Raw
  return {
    items: raws(answer.items).flatMap((raw) => {
      const item = marketItem(raw)
      const local = text(raw.local)
      if (!item || !local) return []
      const state = text(raw.state)
      return [
        {
          ...item,
          local,
          on: raw.on !== false,
          ...(typeof raw.switchable === "boolean" ? { switchable: raw.switchable } : {}),
          ...(typeof raw.removable === "boolean" ? { removable: raw.removable } : {}),
          ...(STATES.has(state) ? { state: state as ServerState } : {}),
          ...(text(raw.reason) ? { reason: text(raw.reason) } : {}),
          ...(raw.access === true ? { access: true } : {}),
        },
      ]
    }),
    jobs: marketJobs(answer.jobs),
  }
}

const JOBS = new Set<string>(["adding", "added", "failed", "scan", "refused", "signin", "asks"])

function canvasDownload(value: unknown): CanvasDownload | undefined {
  if (!value || typeof value !== "object") return
  const raw = value as Raw
  const phase = text(raw.phase)
  if (!["checking", "downloading", "verifying", "installing"].includes(phase)) return
  const count = (v: unknown) =>
    typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : undefined
  const total = count(raw.total)
  const received = count(raw.received)
  return {
    phase: phase as CanvasDownload["phase"],
    title: text(raw.title) || undefined,
    mark: text(raw.mark) || undefined,
    total: total && total > 0 ? total : undefined,
    received: total && received !== undefined ? Math.min(received, total) : undefined,
  }
}

export function marketJobs(value: unknown): MarketJob[] {
  return raws(value).flatMap((raw) => {
    const id = text(raw.id)
    const state = text(raw.state)
    if (!id || !JOBS.has(state)) return []
    return [
      {
        id,
        state: state as MarketJob["state"],
        findings: raws(raw.findings).map((f) => ({ what: text(f.what), where: text(f.where) })),
        asks: texts(raw.asks),
        restart: raw.restart === true,
        ...(typeof raw.at === "number" && Number.isFinite(raw.at) ? { at: raw.at } : {}),
        ...(id.startsWith("canvas:") && raw.download
          ? { download: canvasDownload(raw.download) }
          : {}),
        ...(text(raw.reason) ? { reason: text(raw.reason) } : {}),
        ...(text(raw.server) ? { server: text(raw.server) } : {}),
      },
    ]
  })
}

const path = (route: string, asked: Record<string, string> = {}) => {
  const query = new URLSearchParams(asked).toString()
  return `/market${route}${query ? `?${query}` : ""}`
}
/** The host asks a source in turn before it answers, so these reads are given longer than its own. */
const reading = (signal?: AbortSignal) =>
  AbortSignal.any([AbortSignal.timeout(MARKET_READ_MS), ...(signal ? [signal] : [])])
const write = (host: HostConnection, route: string, body: unknown) =>
  pluginCall(host, path(route), { body, signal: AbortSignal.timeout(MARKET_READ_MS) })

export async function readMarketHome(
  host: HostConnection,
  tab: MarketTab,
  signal?: AbortSignal,
): Promise<MarketHome> {
  const body = await pluginCall<Raw>(host, path("", { tab }), { signal: reading(signal) })
  return { covers: items(body.covers), shelves: raws(body.shelves).map(shelfOf) }
}

export async function readMarketShelf(
  host: HostConnection,
  tab: MarketTab,
  shelf: string,
  signal?: AbortSignal,
): Promise<Shelf> {
  return shelfOf(
    await pluginCall<Raw>(host, path("/shelf", { tab, shelf }), { signal: reading(signal) }),
  )
}

export async function searchMarket(
  host: HostConnection,
  tab: MarketTab,
  q: string,
  signal?: AbortSignal,
): Promise<MarketItem[]> {
  const body = await pluginCall<Raw>(host, path("/search", { tab, q }), { signal: reading(signal) })
  return items(body.items)
}

export async function readMarketItem(
  host: HostConnection,
  id: string,
  signal?: AbortSignal,
): Promise<MarketItem> {
  const item = marketItem(
    await pluginCall<Raw>(host, path("/item", { id }), { signal: reading(signal) }),
  )
  if (!item) throw new Error("The host answered without the listing.")
  return item
}

export async function readMarketAdded(host: HostConnection, signal?: AbortSignal) {
  return marketAdded(await pluginCall(host, path("/added"), { signal: reading(signal) }))
}

export async function readMarketJobs(host: HostConnection, signal?: AbortSignal) {
  return marketJobs((await pluginCall<Raw>(host, path("/jobs"), { signal })).jobs)
}

/**
 * Starts an add, and answers how it stands. `anyway` passes a scan's warning the reader has seen;
 * `bot` is the app's name for the bot, which a canvas keeps as its own.
 */
export async function addFromMarket(
  host: HostConnection,
  id: string,
  {
    values = {},
    anyway = false,
    bot,
  }: { values?: Record<string, string>; anyway?: boolean; bot?: string } = {},
): Promise<MarketJob> {
  const [job] = marketJobs([
    await pluginCall(host, path("/add"), {
      body: { id, values, anyway, ...(bot ? { profile_id: bot } : {}) },
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    }),
  ])
  if (!job) throw new Error("The host answered without saying how the add stands.")
  return job
}

/** Answers what a plugin asked for beyond a plugin's own. */
export const allowInMarket = async (host: HostConnection, id: string, allow: boolean) =>
  marketAdded(await write(host, "/allow", { id, allow }))

export const switchInMarket = async (host: HostConnection, one: AddedItem, enabled: boolean) =>
  marketAdded(await write(host, "/switch", { id: one.id, local: one.local, enabled }))

export const removeFromMarket = async (host: HostConnection, one: AddedItem) =>
  marketAdded(await write(host, "/remove", { id: one.id, local: one.local }))

export const marketPicture = (host: HostConnection, id: string, cover: boolean) =>
  pluginBlob(host, path("/picture", { id, ...(cover ? { cover: "1" } : {}) }), reading())

/** One of a Gallery canvas's screenshots, fetched by the host at the commit the store pinned. */
export const marketScreen = (
  host: HostConnection,
  id: string,
  number: number,
  theme: "light" | "dark",
) => pluginBlob(host, path("/screen", { id, n: String(number), theme }), reading())

/** Adds a server of the reader's own; a refusal carries Hermes's reason. */
export async function addOwnServer(host: HostConnection, server: TypedServer) {
  await pluginCall(host, "/mcp/custom", {
    body: server,
    signal: AbortSignal.timeout(MCP_ACCESS_MS),
  })
}
