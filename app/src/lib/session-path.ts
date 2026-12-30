/**
 * One Hermes session's address in this app: `/s/<id>`, the route that opens a chat this device does
 * not hold by the session the host named. Two callers built it themselves — a tapped notification
 * (`push-kinds.ts`) and a bot to-do's card (`routes/charm.tsx`) — so the id's own encoding is
 * decided once, here. Import-free, so `scripts/test-session-path.mjs` runs it as a pure rule.
 */

/** Where one session is opened: its id, encoded as one path segment. */
export function sessionPath(id: string) {
  return `/s/${encodeURIComponent(id)}`
}
