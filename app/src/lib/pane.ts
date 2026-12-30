import { useEffect, useRef } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { matchPath, useLocation } from "react-router"

import { botMainPath } from "@/lib/bot-tabs"
import { CANVAS_NEW_PATH, CANVAS_PATH } from "@/lib/canvas-list"
import { standsAlone } from "@/lib/canvas-shortcut"
import { db } from "@/lib/db"
import {
  CHATS_PATH,
  CODE_PATH,
  NEW_CHAT_PATH,
  NEW_ROOM_PATH,
  PROJECTS_PATH,
} from "@/lib/list-screens"
import { listsAsChat } from "@/lib/lists-as-chat"
import { useListScreensHidden } from "@/lib/use-list-screens-hidden"
import { useHuge, useLarge, useXLarge, useXXLarge } from "@/lib/media"
import { ROUTINES_PATH } from "@/lib/routine-run"
import { useSidebarCollapsed } from "@/lib/sidebar"

/**
 * Whether a list and what it opened fit side by side: the list pane is 412px and the item needs
 * about 520px more, so that's 1024px with the sidebar as a rail (a tablet in landscape) and 1280px
 * with it open (a laptop, where the sidebar is the third pane).
 */
export function useSplit() {
  const [collapsed] = useSidebarCollapsed()
  const large = useLarge()
  const xlarge = useXLarge()
  return collapsed ? large : xlarge
}

/**
 * Whether three panes fit beside the sidebar, where a feature draws two of them itself: the app's
 * 412px list, a 412px chat and at least 400px of page are 1224px, and the sidebar stands beside
 * them — 80px as a rail and 320px open from `lg` — so 1440px with the rail and 1600px with it open.
 * The same pair `useSplit` reads, a step further out.
 */
export function useSplitWide() {
  const [collapsed] = useSidebarCollapsed()
  const xxlarge = useXXLarge()
  const huge = useHuge()
  return collapsed ? xxlarge : huge
}

export interface FeaturePane {
  /**
   * Whether the list is narrowed to its lane with the item pane standing beside it — something open
   * there, or a list whose own screen says what a lane with nothing picked holds.
   */
  open: boolean
  /** The item open beside the list. */
  selected?: string
}

/**
 * Where there's room (`useSplit`), a feature's list stays on screen as a pane to the left of the
 * item it opened, the way a project stays beside its session: two panes on a tablet with the
 * sidebar as a rail, three with the sidebar open on a laptop. The feature's own screen is then the
 * item pane, never empty: the item opened last, else the top one, else a way to make one.
 */
function useFeaturePane(base: string): FeaturePane | undefined {
  const split = useSplit()
  const { pathname } = useLocation()
  if (!split) return undefined
  if (matchPath(base, pathname)) return { open: true }
  const id = matchPath(`${base}/:id/*`, pathname)?.params.id
  return id ? { open: true, selected: id } : undefined
}

export const useMeetingsPane = () => useFeaturePane("/meetings")
export const useResearchPane = () => useFeaturePane("/research")

/**
 * Routines, in Meetings' and Research's lane (ADR 0242): the list beside the routine it opened, named
 * by its bot and its job (`<bot>/<job>`). A run's screen is no routine: it takes the whole screen, as
 * a run's transcript needs, and steps back to whatever opened it, else the list.
 */
export function useRoutinesPane(): FeaturePane | undefined {
  const split = useSplit()
  const { pathname } = useLocation()
  if (!split) return undefined
  if (matchPath(ROUTINES_PATH, pathname)) return { open: true }
  if (matchPath(`${ROUTINES_PATH}/run/:runId`, pathname)) return undefined
  const params = matchPath(`${ROUTINES_PATH}/:profileId/:jobId`, pathname)?.params
  return params ? { open: true, selected: `${params.profileId}/${params.jobId}` } : undefined
}

/**
 * The canvas open beside the Canvas list, and which of its two screens the item lane is holding: the
 * page at `/canvas/:id`, the edit chat at `/canvas/:id/edit`.
 *
 * A canvas is its own address rather than a chat, so nothing else claims these two — and both belong
 * to one lane, since the list is what stands beside either. At `/canvas` itself the pair stands with
 * the lane asking for an item: the canvas opened last, or the hero that makes a new one.
 */
export interface CanvasFeaturePane extends FeaturePane {
  /** Which of the canvas's screens stands in the item lane; absent at the list's own address. */
  screen?: "page" | "edit"
}

export function useCanvasPane(): CanvasFeaturePane | undefined {
  const split = useSplit()
  const { pathname, search } = useLocation()
  // A canvas opened from its own home-screen shortcut stands as an app of its own: no list stands
  // beside its page, whatever the display's width, and nothing of the app's is drawn round it
  // (ADR 0233).
  if (standsAlone(new URLSearchParams(search))) return undefined
  if (!split) return undefined
  if (matchPath(CANVAS_PATH, pathname)) return { open: true }
  // The screen that makes one is this list's item rather than a page of its own: it stands in the
  // item lane with no row selected, as Code's New session stands beside Code's list (ADR 0236).
  if (matchPath(CANVAS_NEW_PATH, pathname)) return { open: true }
  const edit = matchPath(`${CANVAS_PATH}/:id/edit`, pathname)?.params.id
  if (edit) return { open: true, selected: edit, screen: "edit" }
  const id = matchPath(`${CANVAS_PATH}/:id`, pathname)?.params.id
  return id ? { open: true, selected: id, screen: "page" } : undefined
}

/** A project is named by its bot and its id, so its pane's selection is both: `<bot>/<project>`. */
export function useProjectsPane(): FeaturePane | undefined {
  const split = useSplit()
  const screensHidden = useListScreensHidden()
  const { pathname, state } = useLocation()
  if (!split) return undefined
  // Developer's **Hide Chat, Projects and Code**: the lane waits for the settings row to answer, as a
  // row gated to a layout waits for its layout, so a device that hides the list never draws its lane
  // for a commit first; once it answers that the list is hidden, no lane of it stands beside a
  // project either (ADR 0240).
  if (screensHidden !== false) return undefined
  // A project Home opened keeps Home's lane, as a chat Home opened does (ADR 0236).
  if ((state as { home?: boolean } | null)?.home) return undefined
  if (matchPath(PROJECTS_PATH, pathname)) return { open: true }
  const project = matchPath(`${PROJECTS_PATH}/:profileId/:projectId`, pathname)?.params
  if (project) return { open: true, selected: `${project.profileId}/${project.projectId}` }
  // A session a project's page opened keeps this list beside it: the project's page is this list's
  // item, so the session that takes its place in the pane is this list's too. No row is marked, since
  // the list holds projects and the pane holds a session (ADR 0236).
  return (state as { projects?: boolean } | null)?.projects ? { open: true } : undefined
}

/**
 * Code's list of every session stays beside the open session. A session is a chat (`/c/<id>`), so
 * whether one is open is read from its row; links from the list say so in `state.code`, so the
 * layout holds while the row loads.
 */
export function useCodePane(): FeaturePane | undefined {
  const split = useSplit()
  const screensHidden = useListScreensHidden()
  const { pathname, state } = useLocation()
  const chat = matchPath("/c/:id", pathname)?.params.id
  // Tagged with the id it's for, since a new id still sees the last answer for a moment.
  const read = useLiveQuery(
    async () => ({ chat, found: chat ? ((await db.conversations.get(chat)) ?? null) : null }),
    [chat],
  )
  if (!split) return undefined
  // Developer's **Hide Chat, Projects and Code**: the lane waits for the settings row to answer, so a
  // hidden list's lane is never drawn for a commit first; answered hidden, a session draws no lane of
  // it (ADR 0240).
  if (screensHidden !== false) return undefined
  // A chat Home opened is Home's item, not Code's: the press carried `home` (ADR 0236).
  if ((state as { home?: boolean } | null)?.home) return undefined
  // Nor is a session the page of a project the Projects list opened: that press carried `projects`,
  // and the list that stood beside the project is the one that stays beside the session.
  if ((state as { projects?: boolean } | null)?.projects) return undefined
  // The one start screen, opened from Code's foot, is Code's item: it stands beside this list and
  // starts either a session or a chat (ADR 0237).
  if (matchPath(NEW_CHAT_PATH, pathname) && (state as { from?: string } | null)?.from === CODE_PATH)
    return { open: true }
  // Every address under Code is its list's item pane — a session's, or the start screen where one
  // would stand — claimed once here, before the chat branch, so a later `/code/...` screen is never
  // read as a session id.
  if (matchPath({ path: CODE_PATH, end: false }, pathname)) return { open: true }
  if (!chat) return undefined
  const found = read?.chat === chat ? read.found : undefined
  const hint = Boolean((state as { code?: boolean } | null)?.code)
  return found?.projectId || (found === undefined && hint)
    ? { open: true, selected: chat }
    : undefined
}

/**
 * The **Chat** list beside the chat it opened: the app's one list of every bot's chats and rooms
 * (ADR 0182), at `/chat`.
 *
 * At its own address the pair still stands — the lane holds the list and the item lane asks for a
 * chat, since this list is not a screen a chat opens over but the left half of the two — so `open`
 * is true there with nothing selected. A chat is one address for every screen (`/c/<id>`), so which
 * list one opens beside is the **record's** to say: this lane claims a chat the Chat list draws — a
 * chat the bot lists, or a room — and never a project session or a canvas, which are Code's and their
 * own screen's (ADR 0115). The press's tag is not the claim (ADR 0182): a chat reached from a
 * notification or a reload opens beside the list that holds it too.
 *
 * The two screens it starts something on — New chat and New room — are its item as well, standing in
 * the item lane with no row selected: they are where a chat would be, so the list that opened them
 * is the one that stays beside them (Code's New session has always stood beside Code's list this way).
 * A bot's doorway is the third (ADR 0222): the tile over this list opens a bot, and a bot with no Main
 * to open is its door's, so the door stands beside the lane rather than over the whole screen.
 */
export function useChatsPane(): FeaturePane | undefined {
  const split = useSplit()
  const screensHidden = useListScreensHidden()
  const { pathname, state } = useLocation()
  // A chat Home opened is Home's item, not this list's, however the Chat list would draw it: the
  // press carried `home`, and the tree the reader left is the lane that stays (ADR 0236).
  const fromHome = Boolean((state as { home?: boolean } | null)?.home)
  // The list the start screen was opened from, where one named it: New chat stands beside this list
  // only when its foot is what opened it (ADR 0237).
  const from = (state as { from?: string } | null)?.from
  // The bot whose doorway this address is, where it is one: `/b/<bot>` alone, never one of the
  // screens under it, which are the bot's own rather than this list's (ADR 0222).
  const doorway = matchPath(botMainPath(":profileId"), pathname)?.params.profileId
  const id = matchPath("/c/:id", pathname)?.params.id
  // Tagged with the id it ran for, since a new id still sees the last answer for a moment.
  const read = useLiveQuery(async () => {
    const found = id ? await db.conversations.get(id) : undefined
    // The bot the record names has to be one the list shows: a chat of a bot this device turned off
    // is no row of the list, so the lane claims nothing beside it.
    const bot = found ? await db.profiles.get(found.profileId) : undefined
    return {
      id,
      listed: Boolean(found && listsAsChat(found)),
      room: Boolean(found?.room),
      enabled: Boolean(bot && !bot.disabled),
    }
  }, [id])
  // The lane the last render held. A chat is only claimable once its record has been read, and the
  // read is a store away — so a chat pressed from this list would blink out of the lane it was
  // pressed in for a frame. The held lane covers exactly that: a lane already standing stays standing
  // while the record is still out, and the answer it lands corrects it. A cold address holds nothing,
  // so a session or a canvas opened by a notification draws no Chat lane it never had.
  const last = useRef<{ open: boolean }>({ open: false })
  // Developer's **Hide Chat, Projects and Code**: the lane waits for the settings row to answer, so a
  // hidden list's lane is never drawn for a frame first; answered hidden, no lane of it stands beside
  // a chat — or beside the screens it would start something on (ADR 0240).
  if (screensHidden !== false) return undefined
  let pane: FeaturePane | undefined
  if (split) {
    if (fromHome) return undefined
    if (matchPath(CHATS_PATH, pathname)) pane = { open: true }
    // The screens this list starts something on are its item, not a page of their own: New chat and
    // New room stand beside the list that opened them, as Code's New session stands beside Code's
    // list. They select no row, since no chat exists yet. New chat says which list opened it, since
    // the one screen serves Home, Chat and Code (ADR 0237).
    else if (matchPath(NEW_ROOM_PATH, pathname)) pane = { open: true }
    else if (matchPath(NEW_CHAT_PATH, pathname) && from === CHATS_PATH) pane = { open: true }
    // A bot's doorway is one of them (ADR 0222): the tile over this list opens the bot's chat, and a
    // bot whose Main this device holds no longer passes through here — but one it holds none of does,
    // and the press that brought the reader there is this list's. The door stands beside its lane
    // rather than taking the whole screen down, and its item is the bot, so the chat it replaced fades
    // out under it like any other item's.
    else if (doorway) pane = { open: true, selected: `bot:${doorway}` }
    else if (id) {
      const answered = read?.id === id ? read : undefined
      const listed = Boolean(answered && (answered.listed || answered.room) && answered.enabled)
      const claimed = answered ? listed : last.current.open
      if (claimed) pane = { open: true, selected: id }
    }
  }
  last.current = { open: Boolean(pane?.open) }
  return pane
}

/**
 * Home's lane: the tree the reader left stays beside what it opened. Home is `/`, and every press of
 * its own carries `home` in the state, so a chat, a project or a start screen opened from it keeps
 * the tree beside it rather than the lane of the list that would otherwise hold it (ADR 0236). A
 * chat reached from a notification or a reload carries no state, and opens beside the list whose
 * record holds it, as it does today (ADR 0182).
 */
export function useHomePane(): FeaturePane | undefined {
  const split = useSplit()
  const { pathname, state } = useLocation()
  if (!split) return undefined
  if (pathname === "/") return { open: true }
  if (!(state as { home?: boolean } | null)?.home) return undefined
  if (matchPath(NEW_CHAT_PATH, pathname) || matchPath(NEW_ROOM_PATH, pathname))
    return { open: true }
  // An agent's door, where this device holds no Main to open instead: it is Home's item too.
  if (matchPath("/b/:id", pathname)) return { open: true }
  const chat = matchPath("/c/:id", pathname)?.params.id
  if (chat) return { open: true, selected: chat }
  const project = matchPath(`${PROJECTS_PATH}/:profileId/:projectId`, pathname)?.params
  if (project) return { open: true, selected: `${project.profileId}/${project.projectId}` }
  return undefined
}

/** The features whose item pane opens on the one opened last, per device. */
type Feature = "meetings" | "research" | "code" | "projects" | "canvas" | "routines"

const lastKey = (feature: Feature) => `gots:last-${feature}`

/** Notes the item open in a feature, for its pane to open again. */
export function useRememberOpened(feature: Feature, id: string | undefined) {
  useEffect(() => {
    if (!id) return
    try {
      localStorage.setItem(lastKey(feature), id)
    } catch {
      // Storage can be blocked; the top item is the fallback.
    }
  }, [feature, id])
}

/** Which of `ids` (top first) a feature's item pane opens: the one opened last, else the top one. */
export function itemToOpen(feature: Feature, ids: string[]) {
  let last: string | null = null
  try {
    last = localStorage.getItem(lastKey(feature))
  } catch {
    // As above.
  }
  return last && ids.includes(last) ? last : ids[0]
}
