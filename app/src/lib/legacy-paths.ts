/**
 * Addresses from links made by earlier versions, which pushes, the service worker and
 * shared links still carry: `/s/<id>` for a Hermes session, `/c/<id>` for a chat,
 * `/routines/run/<id>` for a routine's run, and the places' own. The app answers each of them
 * (`screens/legacy-links.tsx`), so a link made by an earlier version, or by a plugin that knows
 * only these, lands on the matching screen. Import-free, so the rules run under `node --test`.
 */

/** Where one session is opened: its id, encoded as one path segment. */
export function sessionPath(id: string) {
  return `/s/${encodeURIComponent(id)}`
}

/** A routine run's address, as a push names it. */
export function routineRunPath(runId: string): string {
  return `/routines/run/${encodeURIComponent(runId)}`
}
