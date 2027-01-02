/**
 * Where a bot's routes live, from its base URL alone. Import-free, so both chat screens' clients
 * and the unit tests that drive them read one rule.
 */

/**
 * The scheme a typed address wears, lowercased — `http` in `http://100.64.0.2:8642` — or undefined
 * for one that names none, since a host and a port (`bot.example:8642`) are a scheme of their own to
 * a URL parser.
 */
export function schemeOf(url: string) {
  return /^([a-z][a-z0-9+.-]*):\/\//i.exec(url.trim())?.[1]?.toLowerCase()
}

/**
 * Root of the server (strips a trailing `/v1`), for non-OpenAI routes like `/health`. A query or a
 * fragment is no part of the path a route is built on, so it goes first: an address pasted with one
 * is still the server it names.
 */
export function serverRoot(baseUrl: string) {
  return baseUrl
    .trim()
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .replace(/\/v1$/, "")
}

/** The profile `name` when the bot is a profile a multiplexing gateway serves at `/p/<name>/`. */
export function multiplexedProfile(baseUrl: string) {
  return serverRoot(baseUrl).match(/\/p\/([^/?#]+)$/)?.[1]
}

export const PLUGIN_ROOT = "/api/plugins/gots"

/**
 * Where the Gots Hermes plugin serves its routes for this bot. Hermes registers its catch-all
 * for `/p/<profile>/...` before plugin routes, so a multiplexed profile's plugin is reached with
 * the profile inside the plugin's own prefix, which Hermes still scopes to that profile.
 */
export function pluginRoot(baseUrl: string) {
  const root = serverRoot(baseUrl)
  const profile = multiplexedProfile(baseUrl)
  if (!profile) return `${root}${PLUGIN_ROOT}`
  return `${root.slice(0, -`/p/${profile}`.length)}${PLUGIN_ROOT}/p/${profile}`
}

/** The host's own address, without the `/p/<profile>` a multiplexed profile's carries. */
export function hostOriginUrl(baseUrl: string): string {
  const root = serverRoot(baseUrl)
  const profile = multiplexedProfile(baseUrl)
  if (!profile) return root
  return root.slice(0, -`/p/${profile}`.length).replace(/\/+$/, "")
}

/** The host a bot runs on, as people know it: its address's host name. */
export function hostLabel(baseUrl: string) {
  try {
    return new URL(hostOriginUrl(baseUrl)).hostname
  } catch {
    return baseUrl
  }
}

/**
 * The Hermes profile a bot is: the one its record names, else the one its address carries. One rule
 * for every reader — a discovery matching rows, a screen naming one, a take's row choosing its log —
 * so the copies cannot drift about which bot is the default.
 */
export function profileSlugOf(bot: { baseUrl: string; hermesProfile?: string }): string {
  const held = typeof bot.hermesProfile === "string" ? bot.hermesProfile.trim() : ""
  if (held) return held
  return multiplexedProfile(bot.baseUrl) ?? "default"
}

/** True when the bot is its host's built-in `default` profile, whose name is a display name. */
export function isDefaultProfile(bot: { baseUrl: string; hermesProfile?: string }): boolean {
  return profileSlugOf(bot).toLowerCase() === "default"
}

/**
 * The one default-profile bot of a host group: the row at the host's own root first, then the
 * oldest created, then the lowest id, so every screen picks the same bot for the same host.
 */
export function defaultProfileOf<
  T extends { id: string; baseUrl: string; hermesProfile?: string; createdAt: number },
>(bots: Iterable<T>): T | undefined {
  let best: T | undefined
  for (const bot of bots) {
    if (!best) {
      best = bot
      continue
    }
    const root = Number(Boolean(multiplexedProfile(bot.baseUrl))) - Number(Boolean(multiplexedProfile(best.baseUrl)))
    if (
      root < 0 ||
      (root === 0 &&
        (bot.createdAt < best.createdAt || (bot.createdAt === best.createdAt && bot.id < best.id)))
    )
      best = bot
  }
  return best
}

/** Whether a URL's host name is this device itself, as a browser on https still calls over http. */
export function isLoopbackHost(hostname: string) {
  const name = hostname.toLowerCase().replace(/\.$/, "")
  return (
    name === "localhost" ||
    name.endsWith(".localhost") ||
    name === "[::1]" ||
    /^127\.\d+\.\d+\.\d+$/.test(name)
  )
}

/** Whether a URL's host name is on this device, its own network or a tailnet. */
export function isLocalHost(hostname: string) {
  const name = hostname.toLowerCase().replace(/\.$/, "")
  if (isLoopbackHost(name)) return true
  // Unique local and link-local IPv6; Tailscale's addresses are among the former.
  if (name.startsWith("[")) return /^\[(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(name)
  const ip = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(name)
  if (ip) {
    const [first, second] = [Number(ip[1]), Number(ip[2])]
    return (
      first === 10 ||
      (first === 192 && second === 168) ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 100 && second >= 64 && second <= 127)
    )
  }
  // "homelab" is a name on this network; "com." is the public one, spelled out.
  return !hostname.includes(".") || /\.(local|lan|home\.arpa|ts\.net)$/.test(name)
}

/**
 * A web address as this app stores one: scheme (https where none is typed), host and port, any
 * path under it, no trailing slash and no `/v1` API suffix; or undefined where it names no http(s)
 * host this app may call (credentials, query or fragment are refused).
 */
export function normalizeWebAddress(value: string): string | undefined {
  const typed = value.trim()
  // "http//box" and "https:box" are a mistyped scheme, never a host by that name.
  if (!typed || (!schemeOf(typed) && /^https?[:/]/i.test(typed))) return undefined
  let url: URL
  try {
    url = new URL(schemeOf(typed) ? typed : `https://${typed}`)
  } catch {
    return undefined
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined
  if (!url.hostname || url.search || url.hash || url.username || url.password) return undefined
  let path = url.pathname.replace(/\/+$/, "")
  if (/\/v1$/i.test(path)) path = path.slice(0, -3).replace(/\/+$/, "")
  return `${url.protocol}//${url.host}${path}`
}
