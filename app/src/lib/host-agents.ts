/**
 * Host-level Hermes peers, External agents, Inbound MCP tokens, and the `@` mention agent roster,
 * through the host's Gots plugin (`/peers`, `/external-agents`, `/peers/mcp/tokens`, `/agents`).
 */
import type { ExternalAgentItem, ExternalAgentKind, HostPeerItem } from "@/components/host-agents-parts"
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"

export const HERMES_PEERS_FEATURE = "hermes_peers"
export const EXTERNAL_AGENTS_FEATURE = "external_agents"
export const MCP_BRIDGE_FEATURE = "mcp_bridge"
export const AGENT_ROSTER_FEATURE = "agent_roster"

export interface RawExternalAgent {
  id: string
  name: string
  kind: ExternalAgentKind
  url: string
  api_key_env?: string
  model?: string
  enabled?: boolean
}

export interface RawMcpPeer {
  id: string
  name: string
  created_at?: number
}

export interface RosterAgent {
  id: string
  name: string
  kind: "peer" | "a2a" | "external"
  host?: string
  transport?: string
}

const VALID_KINDS = new Set<ExternalAgentKind>(["anthropic", "openai", "a2a", "mcp"])

function toKind(raw: unknown): ExternalAgentKind {
  return typeof raw === "string" && VALID_KINDS.has(raw as ExternalAgentKind)
    ? (raw as ExternalAgentKind)
    : "mcp"
}

function profilesOf(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw.filter((one): one is string => typeof one === "string")
}

export async function listHostPeers(host: HostConnection, signal?: AbortSignal): Promise<HostPeerItem[]> {
  const timeout = AbortSignal.timeout(READ_TIMEOUT_MS)
  const res = await pluginCall<{ peers?: unknown }>(host, "/peers", {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (!Array.isArray(res?.peers)) return []
  return res.peers.flatMap((row: Record<string, unknown> | null) => {
    if (!row || typeof row.name !== "string" || typeof row.url !== "string") return []
    return [
      {
        name: row.name,
        url: row.url,
        keySet: Boolean(row.key_set),
        enabled: row.enabled !== false,
        profiles: profilesOf(row.profiles),
      },
    ]
  })
}

export async function upsertHostPeer(
  host: HostConnection,
  payload: { name: string; url: string; key?: string; enabled?: boolean },
): Promise<HostPeerItem> {
  const res = await pluginCall<{ peer?: Record<string, unknown> }>(host, "/peers", {
    body: payload,
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const row = res?.peer
  if (!row || typeof row.name !== "string" || typeof row.url !== "string") {
    throw new Error("The host answered without the peer.")
  }
  return {
    name: row.name,
    url: row.url,
    keySet: Boolean(row.key_set),
    enabled: row.enabled !== false,
    profiles: profilesOf(row.profiles),
  }
}

export async function removeHostPeer(host: HostConnection, name: string): Promise<void> {
  await pluginCall(host, `/peers/${encodeURIComponent(name)}`, {
    method: "DELETE",
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

export async function listExternalAgents(
  host: HostConnection,
  signal?: AbortSignal,
): Promise<RawExternalAgent[]> {
  const res = await pluginCall<{ agents?: unknown }>(host, "/external-agents", { signal })
  if (!Array.isArray(res?.agents)) return []
  return res.agents.flatMap((row: Record<string, unknown> | null) => {
    if (!row || typeof row.id !== "string" || typeof row.name !== "string") return []
    return [
      {
        id: row.id,
        name: row.name,
        kind: toKind(row.kind),
        url: typeof row.url === "string" ? row.url : "",
        api_key_env: typeof row.api_key_env === "string" ? row.api_key_env : undefined,
        model: typeof row.model === "string" ? row.model : undefined,
        enabled: row.enabled !== false,
      },
    ]
  })
}

export async function upsertExternalAgent(
  host: HostConnection,
  payload: {
    id: string
    name: string
    kind: ExternalAgentKind
    url: string
    api_key_env?: string
    model?: string
  },
): Promise<RawExternalAgent> {
  const res = await pluginCall<{ agent?: Record<string, unknown> }>(host, "/external-agents", {
    body: payload,
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const row = res?.agent
  if (!row || typeof row.id !== "string" || typeof row.name !== "string") {
    throw new Error("The host answered without the external agent.")
  }
  return {
    id: row.id,
    name: row.name,
    kind: toKind(row.kind),
    url: typeof row.url === "string" ? row.url : "",
    api_key_env: typeof row.api_key_env === "string" ? row.api_key_env : undefined,
    model: typeof row.model === "string" ? row.model : undefined,
    enabled: row.enabled !== false,
  }
}

export async function deleteExternalAgent(host: HostConnection, id: string): Promise<void> {
  await pluginCall(host, `/external-agents/${encodeURIComponent(id)}`, {
    method: "DELETE",
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

export async function listMcpTokens(
  host: HostConnection,
  signal?: AbortSignal,
): Promise<RawMcpPeer[]> {
  const res = await pluginCall<{ peers?: unknown }>(host, "/peers/mcp/tokens", { signal })
  if (!Array.isArray(res?.peers)) return []
  return res.peers.flatMap((row: Record<string, unknown> | null) => {
    if (!row || typeof row.id !== "string") return []
    return [
      {
        id: row.id,
        name: typeof row.name === "string" && row.name ? row.name : row.id,
        created_at: typeof row.created_at === "number" ? row.created_at : undefined,
      },
    ]
  })
}

export async function mintMcpToken(
  host: HostConnection,
  id: string,
  name?: string,
): Promise<{ id: string; name: string; token: string }> {
  const res = await pluginCall<{ id?: string; name?: string; token?: string }>(
    host,
    "/peers/mcp/tokens",
    {
      body: { id, name },
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    },
  )
  if (!res?.token || !res.id) throw new Error("The host answered without a token.")
  return { id: res.id, name: res.name || res.id, token: res.token }
}

export async function revokeMcpToken(host: HostConnection, id: string): Promise<void> {
  await pluginCall(host, `/peers/mcp/tokens/${encodeURIComponent(id)}`, {
    method: "DELETE",
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

export async function readAgentRoster(
  host: HostConnection,
  signal?: AbortSignal,
): Promise<RosterAgent[]> {
  const res = await pluginCall<{ agents?: unknown }>(host, "/agents", { signal })
  if (!Array.isArray(res?.agents)) return []
  return res.agents.flatMap((row: Record<string, unknown> | null) => {
    if (!row || typeof row.id !== "string" || typeof row.name !== "string") return []
    const kind =
      row.kind === "peer" || row.kind === "a2a" || row.kind === "external" ? row.kind : null
    if (!kind) return []
    return [
      {
        id: row.id,
        name: row.name,
        kind,
        host: typeof row.host === "string" ? row.host : undefined,
        transport: typeof row.transport === "string" ? row.transport : undefined,
      },
    ]
  })
}

/** Combine outbound external agents and inbound MCP peers into unified rows by normalized id. */
export function mergeExternalAgents(
  outbound: readonly RawExternalAgent[],
  inbound: readonly RawMcpPeer[],
): ExternalAgentItem[] {
  const byId = new Map<string, ExternalAgentItem>()
  for (const one of outbound) {
    const id = one.id.trim().toLowerCase()
    byId.set(id, {
      id,
      name: one.name,
      kind: one.kind,
      url: one.url,
      apiKeyEnv: one.api_key_env,
      model: one.model,
      hasOutbound: true,
      hasInbound: false,
    })
  }
  for (const one of inbound) {
    const id = one.id.trim().toLowerCase()
    const existing = byId.get(id)
    if (existing) {
      existing.hasInbound = true
    } else {
      byId.set(id, {
        id,
        name: one.name,
        kind: "mcp",
        url: "",
        hasOutbound: false,
        hasInbound: true,
      })
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export function slugifyAgentId(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")
      .slice(0, 64) || "agent"
  )
}
