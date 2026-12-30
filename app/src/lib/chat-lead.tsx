/**
 * The lead a chat-shaped screen draws and the press it answers (ADR 0144, ADR 0154): which list its
 * row stands in, what its bar leads with, and what the platform's back does there.
 *
 * A bot's chat, a room, a routine's run and the routines screen are all screens of one bot, so all
 * four ask the same three questions — is my list a real screen here, is it already on screen beside
 * me, and what does the press do — and answered them separately until this module. What a screen still
 * decides for itself is which bot carries it (a chat's own, a room's history entry); the words its
 * control wears come from here, named for the list it lands on, so four screens cannot word one move
 * four ways. Which list stands beside it is the pane's answer, not a bot id compared here.
 *
 * A bot's **Main** is a chat like any other, so it stands one rung off its list and draws the same
 * way back the rest of the bot's chats do.
 */
import { useCallback, useEffect, useRef } from "react"
import { useLocation } from "react-router"

import { BackButton } from "@/components/back-button"
import { CHATS_PATH, landingOf } from "@/lib/list-screens"
import { useListScreensHidden } from "@/lib/use-list-screens-hidden"
import { useNav } from "@/lib/nav"
import { setBackGuard } from "@/lib/native"
import { useChatsPane, useHomePane } from "@/lib/pane"

export function useChatLead({
  listed,
  beside,
  underCode = false,
  leave,
}: {
  /**
   * Whether a list holds this screen's row: one that does has a way back, one that does not draws
   * none.
   */
  listed?: boolean
  /** Whether that list is on screen beside this one; by default, whether the shell draws its lane. */
  beside?: boolean
  /** A project session under Code leads back to Code rather than to any list. */
  underCode?: boolean
  /** Where that control goes; the session's own way out of Code. */
  leave?: () => void
}) {
  // The other list a chat can stand beside: the app's one Chat list holds every bot's chats and the
  // Home tree holds what Home opened.
  const chats = useChatsPane()
  // Developer's **Hide Chat, Projects and Code** (`list-screens.ts`): where this device hides a list
  // screen, the way back names and lands the tree instead.
  const screensHidden = useListScreensHidden()
  const { up, root } = useNav()
  // The list this screen's row stands in: the app's one Chat list — and until the list screens have
  // answered, there is no list to name and no control onto one, since a control drawn on a guess
  // would land a reader on a list this device may not draw.
  const listPath =
    listed && screensHidden !== undefined ? landingOf(CHATS_PATH, screensHidden) : undefined
  // A row pressed in Home carries Home in the address: its list is the tree, not the Chat list the
  // row's record belongs to, so the way back lands where the press came from. A screen a list starts
  // that names no bot — New room on the Chat list — carries the list it came from (`from`), as New
  // chat does; a New room from an older build's history entry may still name its bot.
  const state = useLocation().state as { home?: boolean; from?: string } | null
  const fromHome = Boolean(state?.home)
  const fromList =
    state?.from && screensHidden !== undefined ? landingOf(state.from, screensHidden) : undefined
  const homePane = useHomePane()
  const list = fromHome ? "/" : (fromList ?? listPath)
  // Which list stands beside this screen is the pane's to say: the Chat list's lane and Home's tree
  // each hold every chat that list or tree draws.
  const besideHeld = Boolean(chats?.open) || Boolean(homePane?.open)
  const besideList = (beside ?? besideHeld) && Boolean(list)
  const ontoList = useCallback(() => {
    if (list) up(list)
  }, [list, up])
  /**
   * Steps back onto the list, or home where no list holds this screen — the move a press that
   * leaves a conversation answers with.
   */
  const stepBack = useCallback(() => {
    if (list) up(list)
    else root("/")
  }, [list, up, root])
  // `useNav` hands back a fresh move whenever the address does, while the guard must not re-register
  // with it: the guard reads the move it was made with.
  const step = useRef(ontoList)
  useEffect(() => {
    step.current = ontoList
  }, [ontoList])
  const backToList = useCallback(() => {
    if (!list) return false
    step.current()
    return true
  }, [list])
  // A conversation — and the routines screen — answer the platform's back with the list, whether the
  // list opened them or the reader arrived at the address another way: the press's move is the leading
  // control's, so the two can never disagree about where back goes.
  useEffect(() => {
    if (!list) return
    return setBackGuard(backToList)
  }, [list, backToList])
  // A Code session's way out leads to Code, which is a place a screen opened, not a list its row
  // stands in; every other screen of a bot leads back to the list its row stands in. A session begun
  // from Home is the tree's item, so its way out leads back to the tree (ADR 0236). The words name
  // that list: the app's one Chat list, which is no bot's and cannot be named as one. A device
  // that hides the list screens names the tree those ways back land on (ADR 0240).
  const words = fromHome || list === "/" || listPath === "/" ? "Back to Home" : "Back to Chat"
  const leading = underCode ? (
    <BackButton
      // Both the press that opened it from Home and a device that hides Code name the tree; the
      // row's own answer is `!== false`, so a device that turned the switch off keeps Back to Code.
      label={fromHome || screensHidden !== false ? "Back to Home" : "Back to Code"}
      onClick={() => void leave?.()}
      floating
    />
  ) : list && !besideList ? (
    // A screen the list stands beside is the list's open item, not a step off it: the row is how the
    // reader moves on, so the bar offers no way back or out of it.
    <BackButton label={words} onClick={ontoList} floating />
  ) : undefined
  return {
    /** Whether the list stands beside this screen, so its bar drops the bot's face. */
    besideList,
    /** The list's address, where one holds this screen: what a screen that deletes itself steps onto. */
    list,
    /** Steps back onto that list, which is what a room's and a run's control answers with. */
    ontoList,
    /** Steps back onto the list, or home where none holds this screen: what a leaving press takes. */
    stepBack,
    /**
     * The bar's leading control: the way back onto that list where it is not beside this screen, or
     * to Code for a session under it.
     */
    leading,
  }
}
