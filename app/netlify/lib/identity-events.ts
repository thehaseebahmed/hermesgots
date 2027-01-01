/**
 * Helpers for Netlify Identity metadata: extracting the server-managed provider and GitHub account
 * id (`app_metadata.github_id`), and stamping `github_id` at GitHub signup before a user can edit
 * `user_metadata.avatar_url`.
 *
 * Import-free so `scripts/test-community.mjs` runs this module directly under Node.
 */

export const GITHUB_ID = /^\d{1,12}$/
export const GITHUB_AVATAR_ID = /^https:\/\/avatars\.githubusercontent\.com\/u\/(\d{1,12})(?:[?/]|$)/

/** The provider a sign-in came through, as Identity's server-managed `app_metadata` names it. */
export function providerOfMetadata(metadata: unknown): string {
  const provider = (metadata as { provider?: unknown } | null)?.provider
  return typeof provider === "string" ? provider : ""
}

/**
 * The server-managed GitHub user id (`app_metadata.github_id`), only when `app_metadata.provider`
 * is `github`. Never reads user-editable `user_metadata.avatar_url`.
 */
export function verifiedGithubIdFromMetadata(appMetadata: unknown): string | undefined {
  if (providerOfMetadata(appMetadata) !== "github") return undefined
  const githubId = (appMetadata as { github_id?: unknown } | null)?.github_id
  return typeof githubId === "string" && GITHUB_ID.test(githubId) ? githubId : undefined
}

/**
 * Stamps the GitHub user id parsed from the OAuth-supplied avatar URL into server-managed
 * `appMetadata.github_id` during signup, before any user JWT exists to mutate `user_metadata`.
 */
export function stampGithubIdOnSignup<
  T extends {
    provider?: string
    pictureUrl?: string
    appMetadata?: Record<string, unknown>
    userMetadata?: Record<string, unknown>
  },
>(user: T): { user: T } | undefined {
  const provider = providerOfMetadata(user.appMetadata) || user.provider || ""
  if (provider !== "github") return undefined
  const rawAvatar =
    typeof user.pictureUrl === "string"
      ? user.pictureUrl
      : typeof user.userMetadata?.avatar_url === "string"
        ? user.userMetadata.avatar_url
        : ""
  const id = GITHUB_AVATAR_ID.exec(rawAvatar)?.[1]
  if (!id) return undefined
  return {
    user: {
      ...user,
      appMetadata: {
        ...(user.appMetadata ?? {}),
        github_id: id,
      },
    },
  }
}
