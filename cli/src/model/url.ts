export const DEFAULT_ALLOWED_ORIGINS = [
  "https://app.hermesgots.dev",
  "https://localhost",
  "tauri://localhost",
] as const

export function normalizeExactAddress(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (!/^https?:\/\//i.test(trimmed)) return undefined
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return undefined
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined
  if (!parsed.hostname) return undefined
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return undefined
  const cleanPath = parsed.pathname.replace(/\/+$/, "")
  return `${parsed.protocol}//${parsed.host}${cleanPath}`
}

export function normalizeOrigin(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return undefined
  }
  if (parsed.protocol === "tauri:" && parsed.hostname === "localhost") {
    return "tauri://localhost"
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined
  if (!parsed.hostname || parsed.username || parsed.password) return undefined
  return `${parsed.protocol}//${parsed.host}`
}

export function allowedOrigins(extras: string[] = []): string[] {
  const ordered: string[] = []
  for (const raw of [...DEFAULT_ALLOWED_ORIGINS, ...extras]) {
    const normalized = normalizeOrigin(raw)
    if (normalized && !ordered.includes(normalized)) {
      ordered.push(normalized)
    }
  }
  return ordered
}

export function hostnameOfUrl(value: string): string | undefined {
  try {
    const host = new URL(value).hostname.toLowerCase()
    return host.replace(/^\[|\]$/g, "") || undefined
  } catch {
    return undefined
  }
}

export function hostnameOfHeader(hostHeader: string | undefined): string | undefined {
  if (!hostHeader) return undefined
  const trimmed = hostHeader.trim()
  if (!trimmed) return undefined
  try {
    const parsed = new URL(`http://${trimmed}`)
    return parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "") || undefined
  } catch {
    return undefined
  }
}

export function deepLink(url: string, key: string): string {
  const params = new URLSearchParams({ url, key })
  return `gots://link?${params.toString()}`
}

export function httpWarning(url: string): string | undefined {
  if (url.startsWith("http://") && !/^http:\/\/(localhost|127\.|\[::1\])/.test(url)) {
    return "A browser on https won't call an http:// URL. Use https (Tailscale Serve, Caddy or a tunnel)."
  }
  return undefined
}
