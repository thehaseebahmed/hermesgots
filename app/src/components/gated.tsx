import type { ReactNode } from "react"
import { Navigate } from "react-router"

/**
 * A screen behind a switch, which is the one shape every such door has: nothing is drawn until the
 * switch has been read — a live query answers `undefined` for the first frame, and a redirect there
 * would bounce the visit that had just arrived — the visit lands at `to` when the switch is off, and
 * the screen is drawn when it is on.
 *
 * The fact is the caller's, not this component's: a door names its own switch (`useDeveloper`,
 * `useCharmEnabled`) and its own landing, since a settings section returns to the menu and a
 * feature's own screen to the home screen.
 */
export function Gated({
  open,
  to,
  children,
}: {
  /** The switch's answer, or `undefined` while it has not been read. */
  open: boolean | undefined
  /** Where a visitor goes while the switch is off. */
  to: string
  children: ReactNode
}) {
  if (open === undefined) return null
  return open ? <>{children}</> : <Navigate to={to} replace />
}
