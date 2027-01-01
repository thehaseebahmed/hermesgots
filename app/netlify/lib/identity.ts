import { getStore } from "@netlify/blobs"
import { getUser, verifyRequestOrigin } from "@netlify/identity"

import { accountOf } from "./accounts.ts"
import { providerOfMetadata, verifiedGithubIdFromMetadata } from "./identity-events.ts"
import { orphaned as rememberOrphan } from "./orphans.ts"

/**
 * The signed-in account behind a request. One person, however many providers they signed in with:
 * `accounts.ts` resolves the id every document, vault and leaderboard record is keyed by.
 */
export interface SignedIn {
  /** The Gots account id: never the raw Identity id where that address already has an account. */
  id: string
  /** The provider this sign-in came through, as Identity names it (`github`, `google`). */
  provider: string
  /** Server-managed GitHub user id from `app_metadata.github_id`; never derived from editable avatars. */
  githubId?: string
  pictureUrl?: string
}

/** What Identity's own answer about a Bearer token amounts to. */
type BearerCheck =
  | { kind: "user"; user: SignedIn }
  /** Identity declined this token: the caller is not signed in. */
  | { kind: "declined" }
  /** Identity couldn't be asked (a hiccup, a rate limit, no answer): no verdict about the token. */
  | { kind: "unreachable" }

/**
 * The account a sign-in belongs to: its own identity, or the one that already proved its address.
 * The registry holds that mapping and the sync store holds the vaults the rule turns on, so both
 * are read here rather than threaded through every route.
 */
async function accountOfSignIn(signIn: {
  id: string
  email?: string
  provider: string
  githubId?: string
  pictureUrl?: string
}): Promise<SignedIn> {
  const registry = getStore({ name: "gots-registry", consistency: "strong" })
  const sync = getStore({ name: "gots-sync", consistency: "strong" })
  const community = getStore({ name: "gots-community", consistency: "strong" })
  const id = await accountOf(
    {
      registry,
      ownsVault: async (candidate) => Boolean(await sync.get(`${candidate}/vault`)),
      // An address settles on one identity, and the other may keep sealed documents of its own that
      // this side can never open: the record is what lets the account be told (ADR 0209).
      orphaned: (owner, displaced) =>
        rememberOrphan({ registry, sync, community }, owner, displaced),
    },
    signIn,
  )
  return {
    id,
    provider: signIn.provider,
    ...(signIn.githubId ? { githubId: signIn.githubId } : {}),
    pictureUrl: signIn.pictureUrl,
  }
}

/** The Android app authenticates with a Bearer token; Identity vouches for it. */
async function bearerUser(req: Request, authorization: string): Promise<BearerCheck> {
  let response: Response
  try {
    response = await fetch(new URL("/.netlify/identity/user", req.url), {
      headers: { Authorization: authorization },
    })
  } catch {
    return { kind: "unreachable" }
  }
  // Only Identity's own refusal is a verdict about the token; anything else is us failing to ask.
  if (response.status === 401 || response.status === 403) return { kind: "declined" }
  if (!response.ok) return { kind: "unreachable" }
  const user = (await response.json()) as {
    id?: string
    email?: unknown
    app_metadata?: unknown
    user_metadata?: { avatar_url?: unknown }
  }
  const picture = user.user_metadata?.avatar_url
  if (!user.id) return { kind: "unreachable" }
  return {
    kind: "user",
    user: await accountOfSignIn({
      id: user.id,
      email: typeof user.email === "string" ? user.email : undefined,
      provider: providerOfMetadata(user.app_metadata),
      githubId: verifiedGithubIdFromMetadata(user.app_metadata),
      pictureUrl: typeof picture === "string" ? picture : undefined,
    }),
  }
}

/** What a caller without a session gets, whether it carried no token or Identity declined one. */
function signInFirst() {
  return Response.json({ error: "Sign in first" }, { status: 401 })
}

/**
 * The signed-in account behind a request, or an error response. Writes need the site's own origin
 * unless they carry a Bearer header.
 */
export async function requireUser(req: Request): Promise<SignedIn | Response> {
  const authorization = req.headers.get("authorization") ?? ""
  const bearer = /^Bearer\s/i.test(authorization)
  const cookie = await getUser()
  if (!cookie) {
    if (!bearer) return signInFirst()
    const check = await bearerUser(req, authorization)
    // "Couldn't check" is not "not signed in": the app keeps its session on a 5xx (docs/adr/0001).
    if (check.kind === "unreachable") {
      return Response.json({ error: "Couldn't check the session" }, { status: 503 })
    }
    if (check.kind === "declined") return signInFirst()
    return check.user
  }
  // The origin check stops cookie-carrying cross-site writes. A Bearer header can't be attached by
  // another site without a CORS preflight, which these functions never grant.
  if (req.method !== "GET" && !bearer) {
    try {
      verifyRequestOrigin(req)
    } catch {
      return Response.json({ error: "Cross-origin request refused" }, { status: 403 })
    }
  }
  return accountOfSignIn({
    id: cookie.id,
    email: cookie.email,
    provider: providerOfMetadata(cookie.appMetadata),
    githubId: verifiedGithubIdFromMetadata(cookie.appMetadata),
    pictureUrl: cookie.pictureUrl,
  })
}
