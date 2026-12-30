/** Connect all across hosts (ADR 0248). */
import { lacksRoute } from "@/lib/cooldown"
import {
  applyHostMesh,
  deleteHostPeer,
  HermesError,
  listHostPeers,
  upsertHostPeer,
} from "@/lib/hermes"
import { distinctHosts, hostOriginUrl, type LinkedHost } from "@/lib/host-peers-pure"

export { distinctHosts, hostOriginUrl, type LinkedHost }

export const MESH_FEATURE = "peers_mesh"

export type MeshFailure = { host: string; peer?: string; error: string }

type Peer = { name: string; url: string; key?: string }

function shareOf(source: LinkedHost, hosts: readonly LinkedHost[]): Peer[] {
  return hosts
    .filter((target) => target.id !== source.id)
    .map((target) => ({
      name: target.slug,
      url: target.url,
      key: target.config.apiKey || undefined,
    }))
}

const reason = (error: unknown) => (error instanceof Error ? error.message : "Request failed")

/** An older plugin's way: one write per peer, each tried whatever another answered. */
async function pairByPair(
  source: LinkedHost,
  connect: boolean,
  share: Peer[],
): Promise<MeshFailure[]> {
  const existing = connect
    ? new Map((await listHostPeers(source.config).catch(() => [])).map((peer) => [peer.name, peer]))
    : new Map()
  const done = await Promise.allSettled(
    share.map(async (peer) => {
      if (!connect) {
        await deleteHostPeer(source.config, peer.name).catch((error: unknown) => {
          // Already gone is the state asked for.
          if (!(error instanceof HermesError && error.status === 404)) throw error
        })
        return
      }
      const current = existing.get(peer.name)
      if (current && current.url === peer.url && (!peer.key || current.key_set)) return
      await upsertHostPeer(source.config, peer)
    }),
  )
  return done.flatMap((result, at) =>
    result.status === "rejected"
      ? [{ host: source.label, peer: share[at].name, error: reason(result.reason) }]
      : [],
  )
}

async function shareTo(
  source: LinkedHost,
  connect: boolean,
  share: Peer[],
): Promise<MeshFailure[]> {
  try {
    await applyHostMesh(
      source.config,
      connect,
      connect ? share : share.map(({ name }) => ({ name })),
    )
    return []
  } catch (error) {
    // A host that is away or refuses is that host's failure; only a plugin without the route is
    // given the per-peer path, so an unreachable host costs one request rather than a storm.
    if (!(await lacksRoute(source.config, error, MESH_FEATURE)))
      return [{ host: source.label, error: reason(error) }]
    return pairByPair(source, connect, share).catch((fallback: unknown) => [
      { host: source.label, error: reason(fallback) },
    ])
  }
}

export async function setHostMesh(
  hosts: readonly LinkedHost[],
  connect: boolean,
): Promise<MeshFailure[]> {
  if (hosts.length < 2) return []
  const failed = await Promise.all(
    hosts.map((source) => shareTo(source, connect, shareOf(source, hosts))),
  )
  return failed.flat()
}
