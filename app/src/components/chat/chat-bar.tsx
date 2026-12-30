/**
 * A chat's bar, answered once for both chat screens.
 *
 * Main is the bot's own conversation with its host, so its bar is the bot's: the title is the bot's
 * own name, and the press leads to the bot's settings page rather than an Edit sheet (ADR 0182) —
 * that page is where a bot is configured and the Chat list's menu no longer lists bots. Every other
 * chat keeps its own title, with the `…` the caller offers after it. One answer for the title, the
 * actions, the line under the title, the head and the door its picture is, so the two screens cannot
 * drift (ADR 0196, ADR 0228).
 */
import { useMemo, type ReactNode } from "react"
import { Link, useNavigate } from "react-router"

import { ChatTitlePress } from "@/components/chat/chat-settings"
import { ContextRing } from "@/components/chat/usage-sheet"
import { barLine, type BarLine, type ThreadLine } from "@/lib/bar-line"
import { botPath } from "@/lib/bot-tabs"
import { useBotName } from "@/lib/use-bot"

/**
 * Main's title block, as the press onto the page a bot is configured on (ADR 0182): the bot itself, not a
 * chat a reader made, so there is nothing behind its title to edit — the press leads to the bot's own
 * settings page, and no Edit sheet follows it. The words are the bot's own name, which is the one thing
 * the screen is of.
 */
function MainTitle({
  botId,
  name,
  onPress,
}: {
  botId: string
  name: string
  /** Where the press opens the profile over the chat instead of leaving for its address. */
  onPress?: () => void
}) {
  if (onPress)
    return (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          onPress()
        }}
        className="flex w-full min-w-0 text-left outline-none"
      >
        <span className="min-w-0 truncate">{name}</span>
      </button>
    )
  return (
    <Link
      to={botPath(botId)}
      // The block answers the press too (`onTitlePress`), so a thumb on the line under the words lands
      // as one on them does. Only the link's own press is left to the link, so one press is one step.
      // The block is already the 44px press target, so the link is the words alone: a height of its
      // own would open a gap between the name and the line under it.
      onClick={(event) => event.stopPropagation()}
      className="flex w-full min-w-0 text-left outline-none"
    >
      <span className="min-w-0 truncate">{name}</span>
    </Link>
  )
}

export function useChatBar({
  botChat,
  botId,
  title,
  editable,
  open,
  usage,
  onOpenUsage,
  onEdit,
  /** A press on Main's title, where the profile opens over the chat rather than leaving it. */
  openProfile,
  menu,
  away = false,
  online,
  thread,
  rest,
  seed,
  head,
}: {
  /**
   * Whether the record is the bot's own conversation, which the bar names as the bot and presses onto
   * its settings, since that page is the bot's and the Chat list's menu no longer lists it.
   */
  botChat: boolean
  /** The bot whose bar this is, where the screen has one armed to answer it. */
  botId?: string
  /** The title to draw where nothing presses it: the record's own, or none yet. */
  title: string
  editable: boolean
  open: boolean
  usage: Parameters<typeof ContextRing>[0]["usage"]
  onOpenUsage: () => void
  onEdit: () => void
  /** A press on Main's title, where the profile opens over the chat rather than leaving it. */
  openProfile?: () => void
  /** The `…` the screen offers, after the ring: a chat's marks and endings, or a session's. */
  menu?: ReactNode
  /** This device could not reach the host. Only the screen that reads away passes it (ADR 0196). */
  away?: boolean
  /** The device has a network, the only thing that tells a dead host from a dead device. */
  online: boolean
  /** What the thread's own live row is showing, where the screen was told. */
  thread?: ThreadLine
  /** What the screen says when nothing is live: presence, or a session's repositories. */
  rest?: string
  /** What the rotating word is drawn from when the thread draws no line: the chat's own id. */
  seed: string
  /** The picture the caller fills the bar's head with: a bot's face, at every width a chat's or a
   * session's bar stands one (ADR 0228). */
  head?: ReactNode
}): {
  actions: ReactNode
  title: ReactNode
  onTitlePress: (() => void) | undefined
  /** What the picture's door opens, for a reader who cannot see it. */
  headLabel: string | undefined
  /** The press the picture answers: the bot's profile, over the screen or at its address. */
  onHeadPress: (() => void) | undefined
  line: (BarLine & { seed: string }) | undefined
  head: ReactNode
} {
  const navigate = useNavigate()
  // The bot whose bar this is: the picture's door says whose profile it is, by the bot's own name.
  const named = useBotName(botId)
  // The one line under the title, from the one rule (ADR 0196): away, the thread's word, then rest.
  // The bar draws it; this answers the object and the seed its rotating word turns from.
  const decided = useMemo(
    () => barLine({ away, online, thread, rest }),
    [away, online, thread, rest],
  )
  const line = useMemo(
    () => (decided ? { ...decided, seed: thread?.seed ?? seed } : undefined),
    [decided, thread?.seed, seed],
  )
  const actions = useMemo(
    () =>
      botId ? (
        <>
          <ContextRing usage={usage} onClick={onOpenUsage} />
          {menu}
        </>
      ) : (
        menu
      ),
    [botId, menu, usage, onOpenUsage],
  )
  return {
    actions,
    headLabel: named ? `Open ${named}'s profile` : "Open the bot's profile",
    // The picture is the bot's door, and it leads where its title leads: the profile over the screen
    // where that screen draws one, else the bot's address (ADR 0228).
    onHeadPress: botId ? (openProfile ?? (() => navigate(botPath(botId)))) : undefined,
    title: botChat ? (
      botId ? (
        <MainTitle botId={botId} name={title} onPress={openProfile} />
      ) : (
        title
      )
    ) : editable ? (
      <ChatTitlePress title={title} open={open} />
    ) : (
      title
    ),
    onTitlePress: botChat
      ? botId
        ? (openProfile ?? (() => navigate(botPath(botId))))
        : undefined
      : editable
        ? onEdit
        : undefined,
    line,
    head,
  }
}
