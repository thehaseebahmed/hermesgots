// Server access, as a bot's Host offers it — the piece of the MCP screen that is a rule rather than
// a request, kept here so the cases that read oddly (a Host that says nothing about a row, an answer
// with no URL because the stored access still works, an expiry Hermes didn't send) are driven by
// `scripts/test-mcp-access.mjs` instead of by a browser flow. `hermes.ts` is the client that carries
// these values over the wire; `components/mcps-tab.tsx` is what shows them.

/** Whether the Host can start Server access for a row: the wire's own `access` flag, in Gots' words. */
export type McpAccessOffer = "startable" | "none"

/**
 * A Server access flow the Host has started, as the plugin's `mcp/<name>/access` answers it: the URL
 * to open in a browser and how many seconds the Host waits for it, after which the browser's answer
 * arrives on the Gots site's own page for that server, `<site>/mcp/callback/<name>`, and the app
 * posts it back. Hermes's card start binds a loopback receiver instead, and that mode is gone — a
 * phone's browser can't reach it. `url` is null when the access already stored for the server still
 * works — there is nothing to open.
 */
export interface McpAccess {
  name: string
  url: string | null
  expires: number
}

/**
 * Whether one server a Host listed offers the action: its own `access` flag, and nothing else. The
 * screen never decides a server needs access from its state word, since only the Host knows whether
 * Hermes can start a flow for it.
 */
export function readMcpAccessOffer(row: { access?: unknown } | null | undefined): McpAccessOffer {
  return row?.access === true ? "startable" : "none"
}

/** Reads the plugin's access answer (`{"object": {"access": {...}}}`). */
export function parseMcpAccess(value: unknown): McpAccess {
  const access = (value as { object?: { access?: unknown } } | null)?.object?.access as
    Record<string, unknown> | undefined
  const name = typeof access?.name === "string" ? access.name : ""
  return {
    name,
    url: typeof access?.url === "string" && access.url ? access.url : null,
    expires: typeof access?.expires === "number" ? access.expires : 0,
  }
}

/**
 * The flow state a start's URL carries: the one value a provider hands back untouched, which is what
 * the site's page looks its flow up by. Nothing else on that page says which bot and which server the
 * address belongs to, and the path names only the server.
 */
export function stateOf(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  try {
    const state = new URL(url).searchParams.get("state")
    return state ? state : undefined
  } catch {
    // A value that isn't an address is no address at all.
    return undefined
  }
}

/**
 * The state and server a return address names: everything a browser that holds no bot can learn
 * from the address a provider ended on. `name` is the segment the path carries, since a provider
 * appends only `code`, `state` and `iss` to the query — nothing in it names the server.
 */
export interface McpReturn {
  name: string
  state: string
}

/**
 * The path segments a flow's return page stands under: `<site>/mcp/callback/<name>`. The app's route
 * table and `returnOf` below read this one string; the plugin builds the same page from its own
 * literal, in `_page`, so a change here is a change there too — a drift between them is a flow that
 * comes back to nothing.
 */
export const RETURN_PATH = "mcp/callback"

/**
 * The page a flow comes back to, as the Host minted it: `/mcp/callback/<name>`, one segment for the
 * server and nothing after it. Whatever comes before it is the site the flow was started on — a
 * prefix, or a second build's own — since a host that serves the app under a path writes that path
 * into the redirect too.
 */
export function returnOf(url: string | null | undefined): McpReturn | undefined {
  if (!url) return undefined
  let address: URL
  try {
    address = new URL(url)
  } catch {
    // A value that isn't an address is no address at all.
    return undefined
  }
  // Any http(s) page of that shape is one to try: the host is the one that judges whether the address
  // is the running flow's own redirect, and it refuses one that isn't. Pinning the origin here only
  // dropped the pages a site with a path, or another build, really mints.
  if (address.protocol !== "https:" && address.protocol !== "http:") return undefined
  const parts = address.pathname.split("/")
  if (parts.length < 4 || `${parts[parts.length - 3]}/${parts[parts.length - 2]}` !== RETURN_PATH)
    return undefined
  let name: string
  try {
    name = decodeURIComponent(parts[parts.length - 1])
  } catch {
    return undefined
  }
  const state = address.searchParams.get("state")
  if (!name || !state) return undefined
  return { name, state }
}

/**
 * The address that hands a return to the app, for a browser that holds none of its data:
 * `gots://mcp?url=<the ended-on address>`. It carries the address whole, since the code, the state
 * and whatever the provider appended are all the Host is judging.
 */
export function handoffFor(url: string): string {
  return `gots://mcp?url=${encodeURIComponent(url)}`
}

/**
 * The address a `gots://mcp` link carries, or nothing when the link isn't that handoff — the reverse
 * of `handoffFor`, read by the app's listener. A host other than `mcp` belongs to another listener
 * (`gots://auth` is the sign-in's), so the two never answer for each other's link.
 */
export function handedOver(link: string | null | undefined): string | undefined {
  if (!link) return undefined
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return undefined
  }
  // Android hands over `gots://mcp?url=…` and a browser may add the path's own slash; the host is
  // what says which handoff this is, so the path is not read.
  if (url.protocol !== "gots:" || url.host !== "mcp") return undefined
  const carried = url.searchParams.get("url")
  return carried ? carried : undefined
}

/**
 * Whether the sheet should offer the action at all: the Host advertises the feature, and this row is
 * one it offers it for. Both halves matter — a host that can start a flow for no server of this bot
 * must not draw a button whose every tap would be refused.
 */
export function offersAccess(advertised: boolean, offer: McpAccessOffer): boolean {
  return advertised && offer === "startable"
}
