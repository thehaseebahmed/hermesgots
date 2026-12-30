/**
 * A project's page: its own sessions, then its library and its pull requests. The strip is drawn
 * from this list, so its order and its words live here, and a project opens on the first.
 *
 * Usage is not a tab: it is a read, opened from the page's "…" menu. A device that still holds it —
 * or any id a later build draws and this one does not — lands on Sessions rather than on a panel no
 * trigger names (`docs/adr/0194-a-project-opens-on-its-sessions-and-usage-is-asked-for.md`).
 */

/** One tab of a project's strip: the id its trigger selects it by, and the words it draws. */
export type ProjectTab = {
  id: ProjectTabId
  label: string
}

/** The ids a project's strip runs, which a device may hand an older one of. */
export type ProjectTabId = "sessions" | "library" | "prs"

/** The tabs in order, with the copy the strip draws: the strip's structure as data. */
export const PROJECT_TABS = [
  { id: "sessions", label: "Sessions" },
  { id: "library", label: "Library" },
  { id: "prs", label: "Pull requests" },
] as const satisfies readonly ProjectTab[]

/** The tab a project opens on: its own work, which is the strip's first. */
export const OPEN_TAB: ProjectTabId = "sessions"

/** The tab a project may open on: the one whose id it holds, or Sessions for any id this build
 * does not draw. */
export function openedTab(id: string): ProjectTabId {
  return PROJECT_TABS.find((tab) => tab.id === id)?.id ?? OPEN_TAB
}
