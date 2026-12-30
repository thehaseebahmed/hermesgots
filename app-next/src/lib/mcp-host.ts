/**
 * A bot's MCP servers on its host, through its Gots plugin (`/mcp`): the list, switching one on or
 * off, removing one, and adding one from Hermes's Catalogue with the values it declares. The routes,
 * their answers and their features are today's app's (`app/src/lib/hermes.ts`, `app/src/lib/mcps.ts`).
 */
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"

/**
 * `list` gates the page, `write` each switch, `remove` a server's Remove, and `catalogue` with `add`
 * the Add button and the form behind it, since a host may carry one without the other. `access` is a
 * server's own sign-in.
 */
export const MCP_FEATURES = {
  list: "mcps",
  write: "mcps_write",
  remove: "mcps_remove",
  catalogue: "mcps_catalogue",
  add: "mcps_add",
  access: "mcps_access",
} as const

export type McpState = "on" | "off" | "connecting" | "failed" | "needs_access" | "plugin"

export interface McpServer {
  name: string
  state: McpState
  /** Whether its configuration leaves it on; a host that doesn't say is read from its state. */
  enabled: boolean
  /** The bot's own configuration, or a Hermes plugin that provides it (which can't be changed). */
  source: "config" | "plugin"
  /** The host's own failure text. */
  reason?: string
  /** The host can start its sign-in. */
  access?: boolean
  /** How many tools it offers, where Hermes knows. */
  tools?: number
}

export interface McpCatalogueEntry {
  name: string
  description: string
  /** Whether the bot already has it. */
  installed: boolean
}

/** One value an entry declares: the environment variable its manifest names. */
export interface McpCatalogueValue {
  name: string
  prompt: string
  required: boolean
  /** A credential, so its field is masked and never prefilled. */
  secret: boolean
  default: string
  /** Whether the bot already holds a value for it. */
  set: boolean
}

const STATES = new Set<string>(["on", "off", "connecting", "failed", "needs_access", "plugin"])

/** The rows a plugin answer wraps (`{"object": {"servers": [...]}}`). */
const wrapped = (value: unknown, key: string): unknown =>
  (value as { object?: Record<string, unknown> } | null)?.object?.[key]

function rows<T>(value: unknown, read: (raw: unknown) => T | undefined): T[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((raw) => {
    const one = read(raw)
    return one === undefined ? [] : [one]
  })
}

function serverRow(raw: unknown): McpServer | undefined {
  const row = raw as Record<string, unknown> | null
  if (typeof row?.name !== "string" || !row.name || !STATES.has(String(row.state))) return undefined
  const state = row.state as McpState
  return {
    name: row.name,
    state,
    enabled: typeof row.enabled === "boolean" ? row.enabled : state !== "off",
    source: row.source === "plugin" ? "plugin" : "config",
    ...(typeof row.reason === "string" && row.reason ? { reason: row.reason } : {}),
    ...(row.access === true ? { access: true } : {}),
    ...(typeof row.tools === "number" && Number.isFinite(row.tools) ? { tools: row.tools } : {}),
  }
}

function entryRow(raw: unknown): McpCatalogueEntry | undefined {
  const entry = raw as Record<string, unknown> | null
  if (typeof entry?.name !== "string" || !entry.name) return undefined
  return {
    name: entry.name,
    description: typeof entry.description === "string" ? entry.description : "",
    installed: entry.installed === true,
  }
}

function valueRow(raw: unknown): McpCatalogueValue | undefined {
  const value = raw as Record<string, unknown> | null
  if (typeof value?.name !== "string" || !value.name) return undefined
  // A value the host says nothing about is read the stricter way: required and secret.
  const secret = value.secret !== false
  return {
    name: value.name,
    prompt: typeof value.prompt === "string" ? value.prompt : "",
    required: value.required !== false,
    secret,
    // A secret is never prefilled, whatever the host sends.
    default: !secret && typeof value.default === "string" ? value.default : "",
    set: value.set === true,
  }
}

export const mcpServersIn = (body: unknown) => rows(wrapped(body, "servers"), serverRow)
export const mcpCatalogueIn = (body: unknown) => rows(wrapped(body, "entries"), entryRow)
export const mcpValuesIn = (body: unknown) =>
  rows((wrapped(body, "entry") as { values?: unknown } | undefined)?.values, valueRow)

const path = (...segments: string[]) =>
  `/mcp${segments.map((one) => `/${encodeURIComponent(one)}`).join("")}`
const writing = () => AbortSignal.timeout(WRITE_TIMEOUT_MS)

export async function listMcpServers(host: HostConnection, signal?: AbortSignal) {
  return mcpServersIn(await pluginCall(host, path(), { signal }))
}

/** Switches one on or off, and answers the server as the change landed. */
export async function setMcpEnabled(host: HostConnection, name: string, enabled: boolean) {
  const server = serverRow(
    wrapped(
      await pluginCall(host, path(name, "enabled"), { body: { enabled }, signal: writing() }),
      "server",
    ),
  )
  if (!server) throw new Error("The host answered without the server.")
  return server
}

/** Removes one, and answers the servers the bot has left. */
export async function removeMcpServer(host: HostConnection, name: string) {
  return mcpServersIn(await pluginCall(host, path(name), { method: "DELETE", signal: writing() }))
}

export async function listMcpCatalogue(host: HostConnection, signal?: AbortSignal) {
  return mcpCatalogueIn(await pluginCall(host, path("catalogue"), { signal }))
}

/** The values one entry declares, which the form that adds it is built from. */
export async function readMcpEntryValues(host: HostConnection, name: string, signal?: AbortSignal) {
  return mcpValuesIn(await pluginCall(host, path("catalogue", name), { signal }))
}

/** Adds an entry with the values the form collected, and answers every server the bot has. */
export async function installMcpServer(
  host: HostConnection,
  name: string,
  values: Record<string, string>,
) {
  return mcpServersIn(
    await pluginCall(host, path("install"), { body: { name, values }, signal: writing() }),
  )
}

/** A row's second line: how the server is doing, in a few words. */
export function mcpHealth(server: McpServer): { text: string; failed: boolean } {
  if (server.state === "needs_access")
    return { text: "Waiting for you to sign in to it", failed: false }
  if (server.reason) return { text: server.reason, failed: true }
  if (server.state === "failed") return { text: "Didn’t start", failed: true }
  if (server.state === "off") return { text: "Off", failed: false }
  if (server.state === "connecting") return { text: "Starting…", failed: false }
  // Hermes answers 0 for a server it has no runtime state for, which isn't a count.
  if (!server.tools) return { text: "Running", failed: false }
  return { text: `${server.tools} ${server.tools === 1 ? "tool" : "tools"}`, failed: false }
}

/** The Tools row's count: every tool the running servers report. */
export const toolCount = (servers: readonly McpServer[]) =>
  servers.reduce((sum, server) => sum + (server.enabled ? (server.tools ?? 0) : 0), 0)
