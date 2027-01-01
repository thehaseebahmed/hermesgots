import { getStore } from "@netlify/blobs"

import { handleCommunity, type Caller } from "../lib/community.ts"
import { resolveDeviceSession } from "../lib/registry.ts"
import { requireUser } from "../lib/identity.ts"
import { knownCatalog } from "../lib/models-dev.ts"

/**
 * GitHub answers this without a key for public profiles; a token only lifts the rate limit.
 */
function githubHeaders() {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "gots-community",
  }
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  return headers
}

/** The login behind a GitHub account id: the board's name for somebody who signed in with GitHub. */
async function githubLogin(id: string) {
  const res = await fetch(`https://api.github.com/user/${encodeURIComponent(id)}`, {
    headers: githubHeaders(),
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  const user = (await res.json()) as { login?: unknown }
  return typeof user.login === "string" ? user.login : null
}

/**
 * Whether an account by this login exists, which is the one name the board may not mint: a GitHub
 * login is someone's, and the board shows no mark that separates the two kinds of name.
 */
async function githubHolds(login: string) {
  const res = await fetch(`https://api.github.com/users/${encodeURIComponent(login)}`, {
    headers: githubHeaders(),
  })
  if (res.status === 404) return false
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  return true
}

export default async (req: Request) => {
  const url = new URL(req.url)
  const route = url.searchParams.get("route")
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET" },
    })
  }
  const registry = getStore({ name: "gots-registry", consistency: "strong" })
  let caller: Caller = null
  const authorization = req.headers.get("authorization") ?? ""
  const token = /^Bearer\s+(mh_\S+)$/i.exec(authorization)?.[1]
  const deviceToken = /^Bearer\s+(md_\S+)$/i.exec(authorization)?.[1]
  if (token) caller = { kind: "host", token }
  else if (deviceToken) {
    const device = await resolveDeviceSession(registry, deviceToken)
    if (!device) return Response.json({ error: "Sign in first" }, { status: 401 })
    caller = {
      kind: "device",
      userId: device.userId,
      ...(device.provider ? { provider: device.provider } : {}),
      ...(device.pictureUrl ? { pictureUrl: device.pictureUrl } : {}),
    }
  } else if (!(req.method === "GET" && route === "board")) {
    const user = await requireUser(req)
    if (user instanceof Response) return user
    caller = {
      kind: "user",
      userId: user.id,
      pictureUrl: user.pictureUrl,
      provider: user.provider,
    }
  }
  const store = getStore({ name: "gots-community", consistency: "strong" })
  return handleCommunity(req, {
    store,
    registry,
    caller,
    github: githubLogin,
    githubHas: githubHolds,
    catalog: () => knownCatalog(store, Date.now()),
  })
}
