/**
 * The lane a press keeps: the list that stands beside what it opens, as the tag its address carries.
 *
 * A chat is one address for every screen, so which list stands beside one is the **record's** to say
 * (ADR 0115) — a chat the bot lists opens beside the Chat list, a project session beside Code's. A
 * screen that is a list's own item is the exception: Home's tree and the Projects list each stand
 * beside what they open, and the press says so, so the item lands in the pane beside the list the
 * reader came from rather than the list whose record happens to hold it (ADR 0236).
 *
 * The tag travels with the state a press hands over, and a screen that hands a thread on — a first
 * message, a room's `first` turn — keeps the lane alone, so the tree or the list stays beside the
 * thread rather than falling back to Code's.
 */
export interface Lane {
  /** Home's tree (`/`). */
  home?: true
  /** The Projects list (`/projects`). */
  projects?: true
  /**
   * Code's own list, as the hint a row's press carries so the pane holds while the record is read:
   * whether a session belongs to Code is the record's to say, and the address is read a commit before
   * it answers.
   */
  code?: true
}

/** Home's tree, as its presses carry it. */
export const HOME_STATE: Lane = { home: true }

/** The Projects list, as a project's press carries it on to the sessions it opens. */
export const PROJECTS_STATE: Lane = { projects: true }

/**
 * The lane an address's state names, or nothing where it names none: what a screen hands on when it
 * opens something of its own, so the list the reader came from is the one that stays. The `code` hint
 * stays with the press that carried it — it is a pane held while a row loads, not a lane a screen
 * opens something beside.
 */
export function laneState(state: unknown): Lane | undefined {
  const held = state as Lane | null
  if (!held) return undefined
  const lane: Lane = {}
  if (held.home) lane.home = true
  if (held.projects) lane.projects = true
  return Object.keys(lane).length ? lane : undefined
}
