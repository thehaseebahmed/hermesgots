import { createHash, timingSafeEqual } from "node:crypto"
import type { Context } from "hono"
import { allowedOrigins, hostnameOfHeader, hostnameOfUrl, normalizeOrigin } from "../model/url.ts"

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"])

export function errorJson(
  c: Context,
  message: string,
  status: number,
  options: { code?: string; syncServer?: string } = {},
): Response {
  const error: { message: string; code?: string } = { message }
  if (options.code) error.code = options.code
  const body: { error: { message: string; code?: string }; syncServer?: string } = { error }
  if (options.syncServer) body.syncServer = options.syncServer
  return c.json(body, status as 400 | 401 | 403 | 404 | 409 | 412 | 413 | 422 | 429 | 500 | 503)
}

export function constantTimeEqual(a: string, b: string): boolean {
  const digestA = createHash("sha256").update(a, "utf8").digest()
  const digestB = createHash("sha256").update(b, "utf8").digest()
  return timingSafeEqual(digestA, digestB)
}

export function bearerTokenOf(header: string | undefined): string | undefined {
  if (!header) return undefined
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim())
  return match?.[1]
}

export function isAllowedHost(
  hostHeader: string | undefined,
  configuredUrl: string | undefined,
  extraHosts: readonly string[] = [],
): boolean {
  const hostname = hostnameOfHeader(hostHeader)
  if (!hostname) return false
  if (LOOPBACK_HOSTS.has(hostname)) return true
  if (configuredUrl) {
    const publicHost = hostnameOfUrl(configuredUrl)
    if (publicHost && hostname === publicHost) return true
  }
  // The addresses the bind answers on itself (`bind.hostsForBind`), never a name: a page that
  // rebinds a domain here still sends that domain, which is what this guard refuses.
  return extraHosts.some((host) => host.toLowerCase() === hostname)
}

export function isAllowedOrigin(originHeader: string, extraOrigins: string[]): string | undefined {
  const normalized = normalizeOrigin(originHeader)
  if (!normalized) return undefined
  const allowed = allowedOrigins(extraOrigins)
  return allowed.includes(normalized) ? normalized : undefined
}

export function applyCorsHeaders(headers: Headers, origin: string): void {
  headers.set("Access-Control-Allow-Origin", origin)
  const existingVary = headers.get("Vary")
  if (
    !existingVary ||
    !existingVary
      .split(",")
      .map((part) => part.trim().toLowerCase())
      .includes("origin")
  ) {
    headers.append("Vary", "Origin")
  }
  headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
  headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key")
  headers.set("Access-Control-Max-Age", "600")
}
