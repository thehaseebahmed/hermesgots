/**
 * Settings › Hosts › <Host>: live view for one linked Hermes host, managing its bots' visibility,
 * its Hermes peers (scoped to this host only), and its external agents (outbound + inbound MCP).
 */
import { useCallback, useEffect, useMemo, useState } from "react"

import type { Bot } from "@/components/bots"
import {
  ExternalAgentEditor,
  HostConnectionEditor,
  HostDetailView,
  PeerEditor,
  type ExternalAgentItem,
  type HostPeerItem,
} from "@/components/host-agents-parts"
import { hostLabel } from "@/lib/bots"
import { db, deleteHostBots, deleteProfile, forgetHostCaches, updateProfile } from "@/lib/db"
import { faceOf } from "@/lib/face"
import { isDefaultProfile } from "@/lib/hermes"
import { useHostConnection } from "@/lib/host-stream"
import { hostOriginUrl } from "@/lib/host-url"
import {
  modifyHostKey,
  orphanHostAddresses,
  removeHost,
  rewriteHostAddress,
} from "@/lib/host-rules"
import { normalizeHostAddress, readSyncServer, writeSyncServer } from "@/lib/link-host"
import { useSyncServer } from "@/lib/link-host-runtime"
import {
  deleteExternalAgent,
  EXTERNAL_AGENTS_FEATURE,
  HERMES_PEERS_FEATURE,
  listExternalAgents,
  listHostPeers,
  listMcpTokens,
  MCP_BRIDGE_FEATURE,
  mergeExternalAgents,
  mintMcpToken,
  removeHostPeer,
  revokeMcpToken,
  slugifyAgentId,
  upsertExternalAgent,
  upsertHostPeer,
} from "@/lib/host-agents"
import { agentKindAllowed } from "@/lib/developer-settings"
import type { LinkedHostSummary } from "@/lib/linked-hosts"
import { pluginCall, usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { useLatestHostVersion } from "@/lib/plugin-release"
import { syncNow } from "@/lib/sync"
import { tell } from "@/lib/tell"
import { useOpenaiAnthropicAgentsShown } from "@/lib/use-developer-settings"

function said(err: unknown, fallback: string) {
  const words = err instanceof Error ? err.message.trim() : ""
  tell.error(words || fallback)
}

export function HostDetailPlace({
  host,
  onBack,
}: {
  host: LinkedHostSummary
  onBack: () => void
}) {
  const rep = useMemo(
    () =>
      host.bots.find((b) => isDefaultProfile(b) && b.apiKey.trim()) ??
      host.bots.find((b) => b.apiKey.trim()) ??
      host.bots[0],
    [host.bots],
  )
  const conn: HostConnection | undefined = useMemo(
    () => (rep ? { baseUrl: rep.baseUrl, apiKey: rep.apiKey } : undefined),
    [rep],
  )

  const info = usePluginInfo(conn)
  const connection = useHostConnection(hostOriginUrl(host.url))
  const latest = useLatestHostVersion(info?.runtime, info?.version)
  const features = useMemo(() => new Set(info?.features ?? []), [info])
  const apiAgentsShown = useOpenaiAnthropicAgentsShown() === true
  const peersSupported = features.has(HERMES_PEERS_FEATURE)
  const outboundSupported = features.has(EXTERNAL_AGENTS_FEATURE)
  const inboundSupported = features.has(MCP_BRIDGE_FEATURE)
  const agentsSupported = outboundSupported || inboundSupported

  const [peers, setPeers] = useState<HostPeerItem[]>([])
  const [agents, setAgents] = useState<ExternalAgentItem[]>([])
  const [editingPeer, setEditingPeer] = useState<"new" | HostPeerItem | null>(null)
  const [editingAgent, setEditingAgent] = useState<"new" | ExternalAgentItem | null>(null)
  const [editingAddress, setEditingAddress] = useState(false)
  const server = useSyncServer()
  const deleteBody = server && host.bots.some((bot) => bot.hostId?.trim())
    ? "Its bots leave every device in your sync group. Their chats stay on your server."
    : "Its bots leave this device. Their chats stay on your server."

  const loadAll = useCallback(
    (signal?: AbortSignal) => {
      if (!conn || !info) return Promise.resolve(null)
      return Promise.all([
        peersSupported ? listHostPeers(conn, signal).catch(() => [] as HostPeerItem[]) : [],
        outboundSupported ? listExternalAgents(conn, signal).catch(() => []) : [],
        inboundSupported ? listMcpTokens(conn, signal).catch(() => []) : [],
      ]).then(([peerRows, outboundRows, inboundRows]) => ({
        peers: peerRows,
        agents: mergeExternalAgents(outboundRows, inboundRows),
      }))
    },
    [conn, info, peersSupported, outboundSupported, inboundSupported],
  )

  const refresh = useCallback(async () => {
    const data = await loadAll()
    if (!data) return
    setPeers(data.peers)
    setAgents(data.agents)
  }, [loadAll])

  useEffect(() => {
    const controller = new AbortController()
    void loadAll(controller.signal).then((data) => {
      if (!data || controller.signal.aborted) return
      setPeers(data.peers)
      setAgents(data.agents)
    })
    return () => controller.abort()
  }, [loadAll])

  const label = hostLabel(`${host.url}/v1`)
  const bots: (Bot & { shown: boolean })[] = useMemo(
    () =>
      host.bots.map((profile) => ({
        id: profile.id,
        name: profile.name,
        glyph: profile.name.slice(0, 1).toUpperCase() || "H",
        face: faceOf(profile.face, profile.id, profile.runtime),
        presence: "idle",
        host: label,
        shown: !profile.disabled,
      })),
    [host.bots, label],
  )

  if (editingAddress) {
    return (
      <HostConnectionEditor
        hostUrl={host.url}
        onBack={() => setEditingAddress(false)}
        onSave={async ({ address, apiKey }) => {
          const next = normalizeHostAddress(address)
          const stored = readSyncServer()
          const rewrite = next ? rewriteHostAddress(host, next, stored) : undefined
          if (!rewrite) {
            tell.error("Enter a valid address")
            return
          }
          try {
            const oldBaseUrls = host.bots.map((bot) => bot.baseUrl)
            const currentBase = new Map(host.bots.map((bot) => [bot.id, bot.baseUrl]))
            const currentKey = new Map(host.bots.map((bot) => [bot.id, bot.apiKey]))
            let changed = false
            for (const row of rewrite.rows) {
              if (row.baseUrl === currentBase.get(row.id)) continue
              await updateProfile(row.id, { baseUrl: row.baseUrl })
              changed = true
            }
            const newKey = apiKey.trim()
            const keyChanges = newKey ? modifyHostKey(host, newKey, rep?.apiKey ?? "") : []
            for (const change of keyChanges) {
              if (change.apiKey === currentKey.get(change.id)) continue
              await updateProfile(change.id, { apiKey: change.apiKey })
              changed = true
            }
            let server = rewrite.server ?? stored
            const syncKeyMoves =
              keyChanges.length > 0 &&
              stored !== null &&
              normalizeHostAddress(stored.url) === normalizeHostAddress(host.url)
            if (syncKeyMoves && server) server = { ...server, key: newKey }
            if (server && server !== stored) {
              writeSyncServer(server)
              changed = true
            }
            const remaining = (await db.profiles.toArray()).map((row) => row.baseUrl)
            await forgetHostCaches(orphanHostAddresses(oldBaseUrls, remaining))
            if (changed) void syncNow()
            setEditingAddress(false)
          } catch (err) {
            said(err, "Couldn’t update host connection")
          }
        }}
      />
    )
  }

  if (editingPeer) {
    return (
      <PeerEditor
        peer={editingPeer === "new" ? undefined : editingPeer}
        onBack={() => setEditingPeer(null)}
        onSave={async (draft) => {
          if (!conn) return
          try {
            const saved = await upsertHostPeer(conn, {
              name: draft.name,
              url: draft.url,
              key: draft.apiKey || undefined,
              enabled: editingPeer === "new" ? true : editingPeer.enabled,
            })
            setPeers((prev) => {
              const exists = prev.some((p) => p.name === saved.name)
              return exists
                ? prev.map((p) => (p.name === saved.name ? saved : p))
                : [...prev, saved]
            })
            setEditingPeer(null)
          } catch (err) {
            said(err, "Couldn’t save Hermes peer")
          }
        }}
        onRemove={async (peerName) => {
          if (!conn) return
          try {
            await removeHostPeer(conn, peerName)
            setPeers((prev) => prev.filter((p) => p.name !== peerName))
            setEditingPeer(null)
          } catch (err) {
            said(err, "Couldn’t remove Hermes peer")
          }
        }}
      />
    )
  }

  if (
    editingAgent &&
    (editingAgent === "new" || agentKindAllowed(editingAgent.kind, apiAgentsShown))
  ) {
    const current = editingAgent === "new" ? undefined : editingAgent
    return (
      <ExternalAgentEditor
        hostUrl={host.url}
        agent={current}
        apiAgentsShown={apiAgentsShown}
        onBack={() => setEditingAgent(null)}
        onMintToken={
          inboundSupported
            ? async (agentName) => {
                if (!conn) throw new Error("No host connection.")
                const id = current?.id ?? slugifyAgentId(agentName)
                const minted = await mintMcpToken(conn, id, agentName)
                void refresh()
                return minted.token
              }
            : undefined
        }
        onTestConnection={async ({ url }) => {
          if (!url) return { ok: false, message: "Enter a URL first" }
          const started = Date.now()
          try {
            const parsed = new URL(url)
            if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
              return { ok: false, message: "URL must use http or https" }
            }
            const res = await fetch(url, {
              method: "HEAD",
              signal: AbortSignal.timeout(6000),
            })
            const ms = Date.now() - started
            return res.ok || res.status === 401 || res.status === 405
              ? { ok: true, message: `Connected · ${ms} ms` }
              : { ok: false, message: `HTTP ${res.status}` }
          } catch {
            return { ok: false, message: "Couldn’t reach endpoint" }
          }
        }}
        onSave={async (draft) => {
          if (!conn) return
          try {
            const id = current?.id ?? slugifyAgentId(draft.name)
            if (outboundSupported && draft.url.trim()) {
              await upsertExternalAgent(conn, {
                id,
                name: draft.name,
                kind: draft.kind,
                url: draft.url,
                api_key_env: draft.apiKeyEnv || undefined,
                model: draft.model || undefined,
              })
            }
            await refresh()
            setEditingAgent(null)
          } catch (err) {
            said(err, "Couldn’t save external agent")
          }
        }}
        onDelete={async (id) => {
          if (!conn) return
          try {
            if (current?.hasOutbound) await deleteExternalAgent(conn, id).catch(() => {})
            if (current?.hasInbound) await revokeMcpToken(conn, id).catch(() => {})
            await refresh()
            setEditingAgent(null)
          } catch (err) {
            said(err, "Couldn’t delete external agent")
          }
        }}
      />
    )
  }

  return (
    <HostDetailView
      hostName={label}
      hostUrl={host.url}
      apiKeySet={Boolean(rep?.apiKey.trim())}
      bots={bots}
      peers={peers}
      agents={agents}
      plugin={{ version: info?.version, runtime: info?.runtime, latest }}
      connection={connection}
      apiAgentsShown={apiAgentsShown}
      peersSupported={peersSupported}
      agentsSupported={agentsSupported}
      onBack={onBack}
      deleteBody={deleteBody}
      onDeleteHost={async () => {
        try {
          await removeHost(host, {
            deleteHostBots,
            deleteProfile,
            syncNow,
            readSyncServer,
            writeSyncServer,
            removeSyncMember: async (hostId) => {
              const stored = readSyncServer()
              if (!stored) return
              await pluginCall(
                { baseUrl: stored.url, apiKey: stored.key },
                "/sync/members",
                { method: "DELETE", body: { group: stored.group, hostId } },
              )
            },
          })
          onBack()
        } catch (err) {
          said(err, "Couldn’t delete host")
        }
      }}
      onToggleBot={async (botId, shown) => {
        try {
          await updateProfile(botId, { disabled: !shown })
          void syncNow()
        } catch (err) {
          said(err, "Couldn’t update bot visibility")
        }
      }}
      onTogglePeer={async (peerName, enabled) => {
        if (!conn) return
        const target = peers.find((p) => p.name === peerName)
        if (!target) return
        setPeers((prev) => prev.map((p) => (p.name === peerName ? { ...p, enabled } : p)))
        try {
          const saved = await upsertHostPeer(conn, {
            name: target.name,
            url: target.url,
            enabled,
          })
          setPeers((prev) => prev.map((p) => (p.name === peerName ? saved : p)))
        } catch (err) {
          setPeers((prev) =>
            prev.map((p) => (p.name === peerName ? { ...p, enabled: target.enabled } : p)),
          )
          said(err, "Couldn’t update Hermes peer")
        }
      }}
      onAddPeer={() => setEditingPeer("new")}
      onEditPeer={(peer) => setEditingPeer(peer)}
      onAddAgent={() => setEditingAgent("new")}
      onEditAgent={(agent) => setEditingAgent(agent)}
      onEditAddress={() => setEditingAddress(true)}
    />
  )
}
