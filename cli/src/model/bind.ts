import { isIP } from "node:net"
import { networkInterfaces } from "node:os"

// The address `gots serve` listens on unless `GOTS_SERVE_HOST` names another. Loopback is the default
// because every route is guarded by a per-profile bearer key and the app reaches the host through a
// tunnel or reverse proxy (ADR 0344), so widening the bind is a deliberate act, never an accident.
export const DEFAULT_BIND_HOST = "127.0.0.1"

export const SERVE_HOST_VAR = "GOTS_SERVE_HOST"

export class BindError extends Error {}

// An address literal, never a name: a name can resolve to an address the operator did not read, and
// what the variable exists for — `0.0.0.0` — is an address.
export function resolveBindHost(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env[SERVE_HOST_VAR] ?? "").trim()
  if (!raw) return DEFAULT_BIND_HOST
  if (isIP(raw) === 0) {
    throw new BindError(
      `${SERVE_HOST_VAR} must be an IP address such as 0.0.0.0 (every interface), :: , 192.168.1.5 or 100.64.0.2 — not "${raw}".`,
    )
  }
  return raw
}

// What `status` and `doctor` probe. The variable this shell holds wins, since it is what a foreground
// `gots serve` would bind; failing that, the bind the installed service carries, so a unit installed
// with a widened bind is not reported as stopped from a shell that names nothing.
export function statusHost(env: NodeJS.ProcessEnv, installed: string | undefined): string {
  if ((env[SERVE_HOST_VAR] ?? "").trim()) return resolveBindHost(env)
  return installed ? resolveBindHost({ [SERVE_HOST_VAR]: installed }) : DEFAULT_BIND_HOST
}

function unbracket(host: string): string {
  return host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
}

// Every 127/8 address is loopback on Linux and macOS, which is why `127.0.0.2` counts too.
export function isLoopbackHost(host: string): boolean {
  const bare = unbracket(host)
  return bare === "::1" || bare === "localhost" || bare.startsWith("127.")
}

export function isWildcardHost(host: string): boolean {
  const bare = unbracket(host)
  return bare === "0.0.0.0" || bare === "::"
}

// The address diagnostics ask after the service, since nothing connects to a wildcard portably.
export function probeHost(host: string): string {
  const bare = unbracket(host)
  if (bare === "0.0.0.0") return "127.0.0.1"
  if (bare === "::") return "::1"
  return bare
}

// How a host is written inside a URL: an IPv6 address keeps its brackets there.
export function urlHost(host: string): string {
  const bare = unbracket(host)
  return bare.includes(":") ? `[${bare}]` : bare
}

export interface BindAddress {
  address: string
  internal?: boolean
}

// What the `Host` guard admits on its own, before any bind is named (`api/security.ts`).
const GUARDED_LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"])

// The `Host` names the bind itself admits. A loopback bind admits none beyond the loopback names the
// guard already holds — though 127/8 is all loopback and the guard names only 127.0.0.1, so another
// address in it has to say its own name or every request would answer `forbidden_host`. A wildcard
// admits this machine's own addresses; one address admits only itself. The guard's job — refusing a
// name that a rebinding attack points at this machine — is kept either way, since an attacker's page
// sends its own name, not the raw address.
export function hostsForBind(
  host: string,
  interfaces: Record<string, ReadonlyArray<BindAddress> | undefined> = networkInterfaces(),
): string[] {
  if (isLoopbackHost(host)) {
    const bare = unbracket(host)
    return GUARDED_LOOPBACK.has(bare) ? [] : [bare]
  }
  const wanted: string[] = []
  if (isWildcardHost(host)) {
    for (const addresses of Object.values(interfaces)) {
      for (const entry of addresses ?? []) {
        if (entry.internal) continue
        wanted.push(zoneless(entry.address))
      }
    }
  } else {
    wanted.push(unbracket(host))
  }
  return [...new Set(wanted)]
}

// A link-local address carries its interface's zone (`fe80::1%eth0`); a `Host` header never does.
function zoneless(address: string): string {
  const bare = unbracket(address)
  const cut = bare.indexOf("%")
  return cut === -1 ? bare : bare.slice(0, cut)
}
