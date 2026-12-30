/**
 * The app's screen addresses and its three **list screens** — Chat, Projects and Code — as one
 * rule: where each screen answers, whether this device hides the three lists, and where a visit to
 * one lands instead.
 *
 * A list screen is one of the three screens the app draws as a list of what a bot works in: its one
 * list of every bot's chats and rooms (`/chat`), its projects (`/projects`) and its coding sessions
 * (`/code`). Developer Settings' **Hide Chat, Projects and Code** switch takes all three at once, and
 * everything that would land one — the sidebar's rows, the three routes, a chat's way back, a
 * session's or a project's leave — asks this module, so none of them can disagree about it.
 *
 * The addresses are named here, and the rule imports nothing, which is what
 * `scripts/test-list-screens.mjs` reads at the unit tier, as `charm-feature.ts` is read.
 */

/** Chat's list: every bot's chats and rooms (ADR 0182). */
export const CHATS_PATH = "/chat"

/**
 * Projects' and Code's lists. Named once because each keeps its pill under its address
 * (`saveChatFilter`, ADR 0193): the string a screen names in a stored key is the same string the pane
 * matches and a link opens, so a screen reading a literal of its own would silently leave every kept
 * pill behind the day the address moved.
 */
export const PROJECTS_PATH = "/projects"
export const CODE_PATH = "/code"

/** Where a visit to a hidden list screen lands: the app's tree of rooms, agents and work (ADR 0236). */
export const HOME_PATH = "/"

/**
 * New chat: the address one start screen is opened at, where the bot is picked above the composer,
 * **Chat** is the default, and picking a project makes the first send a session instead
 * (`components/new-start-screen.tsx`, ADR 0237). A screen of its own rather than a sheet over the
 * list, so a reader can reload it and back is the list it came from.
 */
export const NEW_CHAT_PATH = "/new"

/**
 * New room: the address the room screen is opened at (`components/room/new-room-screen.tsx`). The
 * list carries the list it came from in the state (`from`, as New chat does) so the way back lands
 * there; a history entry an older build left may still name a bot; and the screen's own seats pick
 * the bots, so no bot is named to start a room.
 */
export const NEW_ROOM_PATH = "/new-room"

/**
 * Whether this device hides the three list screens. **On by default**: a device whose settings row
 * never wrote it — a fresh install, one that predates the switch — draws the smaller app, and only an
 * explicit `false` brings the three lists back. A row not yet read is `undefined` at the hook, which
 * every gate treats as "wait", so a device that turned the switch off is never hidden even for a
 * frame.
 */
export function hidesListScreens(
  settings: { hideListScreens?: boolean } | null | undefined,
): boolean {
  return settings?.hideListScreens !== false
}

/**
 * Whether an address is one of the three list screens, exactly. A project's own screen
 * (`/projects/<bot>/<id>`), a session's chat and Code's old project address are screens of their own,
 * so none of them is a list screen's address and none of them is refused by this rule.
 */
export function isListScreen(path: string | undefined): boolean {
  return path === CHATS_PATH || path === PROJECTS_PATH || path === CODE_PATH
}

/**
 * Where a visit to `path` lands on a device that hides the list screens: Home for one of the three,
 * and the path itself for every other screen — or while the switch is off. `undefined` stays
 * undefined, so a control with nothing to name still names nothing.
 */
export function landingOf(path: string, hidden: boolean | undefined): string
export function landingOf(path: string | undefined, hidden: boolean | undefined): string | undefined
export function landingOf(
  path: string | undefined,
  hidden: boolean | undefined,
): string | undefined {
  return hidden && isListScreen(path) ? HOME_PATH : path
}
