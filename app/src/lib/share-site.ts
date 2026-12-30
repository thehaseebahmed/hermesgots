/**
 * The share site's address, read by the app (which builds links to it) and by the share page's
 * build (which names its preview pictures by it), from the one `VITE_SHARE_URL` both are given —
 * the `SHARE_URL` repository variable. Nothing in the code names a site: unset is `""`, which the
 * app reads as no share site and the share page's build refuses. Import-free, so
 * `vite.share.config.ts` can read it too.
 */
export const shareSite = (url?: string) => (url ?? "").trim().replace(/\/+$/, "")

/**
 * The share site a new link is built on. Every deploy but a published one has its own staging page,
 * and must name that page instead of production's: its shares live in a store of their own, so a
 * production link would open a page that can't find them. Which of the two it is comes from the
 * `share` function's answer (`published`), never from the address the app is served at — the
 * function asks Netlify, so an alias, a deploy's own permalink and a custom domain all answer alike.
 * An unpublished deploy with no staging address has no site at all, rather than production's.
 */
export const shareSiteFor = (published: boolean, url?: string, candidate?: string) =>
  shareSite(published ? url : candidate)
