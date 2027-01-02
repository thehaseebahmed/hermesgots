/**
 * Hosts and agents (`docs/specs/hosts.md`): Settings › Hosts › <Host>, its Hermes peers (scoped to
 * that host only, with an in-place toggle to enable/disable and full-page add/edit screens), and
 * its external agents (full-page Outbound / Inbound editor).
 */
import { useState } from "react"

import { connectionOf } from "@/lib/host-stream"
import { BOTS, botById } from "./bots"
import {
  ExternalAgentEditor,
  HostConnectionEditor,
  HostDetailView,
  PeerEditor,
  type ExternalAgentItem,
  type HostPeerItem,
} from "./host-agents-parts"
import { HubScope } from "./hub-scope"

export type HostsStart =
  | "host"
  | "host-address"
  | "host-delete"
  | "host-api"
  | "plugin-update"
  | "cli-host"
  | "empty"
  | "peer-add"
  | "peer-edit"
  | "agent-outbound"
  | "agent-outbound-api"
  | "agent-tested"
  | "agent-inbound"
  | "agent-token"
  | "agent-regenerate"
  | "agent-delete"

const HOST_NAME = "Home Server"
const HOST_URL = "https://home-server.ts.net:8642"

const SEED_PEERS: HostPeerItem[] = [
  {
    name: "mac-mini",
    url: "https://mac-mini.ts.net:8642",
    keySet: true,
    enabled: true,
    profiles: ["default", "reviewer"],
  },
  {
    name: "work-box",
    url: "https://work-box.ts.net:8642",
    keySet: true,
    enabled: false,
    profiles: [],
  },
]

const SEED_AGENTS: ExternalAgentItem[] = [
  {
    id: "claude",
    name: "Claude",
    kind: "anthropic",
    url: "https://api.anthropic.com/v1/messages",
    apiKeyEnv: "ANTHROPIC_API_KEY",
    model: "claude-sonnet-4-5",
    hasOutbound: true,
    hasInbound: true,
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    kind: "openai",
    url: "https://api.openai.com/v1/chat/completions",
    apiKeyEnv: "OPENAI_API_KEY",
    model: "gpt-4o",
    hasOutbound: true,
    hasInbound: false,
  },
  {
    id: "antigravity",
    name: "Antigravity",
    kind: "mcp",
    url: "https://antigravity.local/mcp",
    hasOutbound: false,
    hasInbound: true,
  },
]

export function HostsScreen({ start = "host" }: { start?: HostsStart }) {
  const apiAgentsShown =
    start === "host-api" ||
    start === "agent-outbound-api" ||
    start === "agent-token" ||
    start === "agent-regenerate" ||
    start === "agent-delete"
  const [bots, setBots] = useState(() =>
    [botById("hermes"), botById("scout"), botById("chef")].map((bot, idx) => ({
      ...bot,
      shown: idx !== 2,
    })),
  )
  const [peers, setPeers] = useState<HostPeerItem[]>(() => (start === "empty" ? [] : SEED_PEERS))
  const [agents, setAgents] = useState<ExternalAgentItem[]>(() =>
    start === "empty" ? [] : SEED_AGENTS,
  )

  const [editingPeer, setEditingPeer] = useState<"new" | HostPeerItem | null>(() =>
    start === "peer-add" ? "new" : start === "peer-edit" ? SEED_PEERS[0] : null,
  )
  const [editingAddress, setEditingAddress] = useState(start === "host-address")
  const [hostUrl, setHostUrl] = useState(HOST_URL)
  const [apiKeySet, setApiKeySet] = useState(true)
  const [editingAgent, setEditingAgent] = useState<"new" | ExternalAgentItem | null>(() => {
    if (
      start === "agent-outbound" ||
      start === "agent-outbound-api" ||
      start === "agent-tested" ||
      start === "agent-inbound"
    ) {
      return "new"
    }
    if (start === "agent-token" || start === "agent-regenerate" || start === "agent-delete") {
      return SEED_AGENTS[0]
    }
    return null
  })

  const editorTab =
    start === "agent-inbound" || start === "agent-token" || start === "agent-regenerate"
      ? "inbound"
      : "outbound"

  return (
    <HubScope
      bot={BOTS[0]}
      className="relative flex size-full flex-col bg-background text-foreground"
    >
      <main className="min-h-0 flex-1 overflow-y-auto px-4 pt-[max(0.5rem,var(--safe-top))]">
        {editingAddress ? (
          <HostConnectionEditor
            hostUrl={hostUrl}
            onBack={() => setEditingAddress(false)}
            onSave={(draft) => {
              setHostUrl(draft.address)
              if (draft.apiKey) setApiKeySet(true)
              setEditingAddress(false)
            }}
          />
        ) : editingPeer ? (
          <PeerEditor
            peer={editingPeer === "new" ? undefined : editingPeer}
            onBack={() => setEditingPeer(null)}
            onSave={(draft) => {
              const prev = editingPeer === "new" ? undefined : editingPeer
              const next: HostPeerItem = {
                name: draft.name,
                url: draft.url,
                keySet: Boolean(draft.apiKey) || Boolean(prev?.keySet),
                enabled: prev ? prev.enabled : true,
              }
              setPeers((list) => {
                const exists = list.some((p) => p.name === next.name)
                return exists ? list.map((p) => (p.name === next.name ? next : p)) : [...list, next]
              })
              setEditingPeer(null)
            }}
            onRemove={(peerName) => {
              setPeers((list) => list.filter((p) => p.name !== peerName))
              setEditingPeer(null)
            }}
          />
        ) : editingAgent ? (
          <ExternalAgentEditor
            hostUrl={hostUrl}
            agent={editingAgent === "new" ? undefined : editingAgent}
            apiAgentsShown={apiAgentsShown}
            initialTab={editorTab}
            initialToken={
              start === "agent-token" ? "claude:gots_live_9f4c2e8a71b0d3e5a8c4f192" : undefined
            }
            initialHasToken={
              start === "agent-inbound"
                ? false
                : start === "agent-regenerate" || start === "agent-token"
                  ? true
                  : undefined
            }
            initialTestResult={
              start === "agent-tested"
                ? { ok: true, message: "Connected · 142 ms" }
                : undefined
            }
            initialAskRegenerate={start === "agent-regenerate"}
            initialAskDelete={start === "agent-delete"}
            onMintToken={async (agentName) => {
              const slug =
                agentName
                  .trim()
                  .toLowerCase()
                  .replace(/[^a-z0-9-]+/g, "-")
                  .slice(0, 24) || "agent"
              return `${slug}:gots_live_9f4c2e8a71b0d3e5a8c4f192`
            }}
            onBack={() => setEditingAgent(null)}
            onSave={(draft) => {
              const id =
                editingAgent === "new"
                  ? draft.name.toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "agent"
                  : editingAgent.id
              const next: ExternalAgentItem = {
                id,
                name: draft.name,
                kind: draft.kind,
                url: draft.url,
                apiKeyEnv: draft.apiKeyEnv || undefined,
                model: draft.model || undefined,
                hasOutbound: Boolean(draft.url),
                hasInbound: draft.hasInbound,
              }
              setAgents((prev) => {
                const exists = prev.some((item) => item.id === id)
                return exists ? prev.map((item) => (item.id === id ? next : item)) : [...prev, next]
              })
              setEditingAgent(null)
            }}
            onDelete={(id) => {
              setAgents((prev) => prev.filter((item) => item.id !== id))
              setEditingAgent(null)
            }}
          />
        ) : (
          <HostDetailView
            hostName={HOST_NAME}
            hostUrl={hostUrl}
            apiKeySet={apiKeySet}
            bots={bots}
            peers={peers}
            agents={agents}
            initialAskDelete={start === "host-delete"}
            deleteBody="Its bots leave every device in your sync group. Their chats stay on your server."
            plugin={
              start === "plugin-update"
                ? { version: "0.161.0", latest: "0.162.0" }
                : start === "cli-host"
                  ? { version: "0.1.0", runtime: "claude", latest: "0.2.0" }
                  : { version: "0.162.0", latest: "0.162.0" }
            }
            apiAgentsShown={apiAgentsShown}
            connection={connectionOf("open")}
            onToggleBot={(id, shown) =>
              setBots((prev) => prev.map((b) => (b.id === id ? { ...b, shown } : b)))
            }
            onTogglePeer={(peerName, enabled) =>
              setPeers((prev) => prev.map((p) => (p.name === peerName ? { ...p, enabled } : p)))
            }
            onAddPeer={() => setEditingPeer("new")}
            onEditPeer={(peer) => setEditingPeer(peer)}
            onAddAgent={() => setEditingAgent("new")}
            onEditAgent={(agent) => setEditingAgent(agent)}
            onEditAddress={() => setEditingAddress(true)}
          />
        )}
      </main>
    </HubScope>
  )
}
