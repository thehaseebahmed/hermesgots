/**
 * A bot's chat that could not be made, drawn as the chat it would have opened (ADR 0221).
 *
 * It stands from the press — the bot's Main read, and the ask that follows it — so the item lane beside
 * a list is never empty while the host is asked, and the sentence it has not earned yet waits for that
 * answer (ADR 0222).
 *
 * A bot's entry opens the chat its host keeps as the bot's **Main** (ADR 0211), and where the host
 * names none there is no chat to open. What a reader pressed was a face on their way into a
 * conversation, so leaving them on a settings page with a message that disappears undercuts the one
 * thing they asked for: this screen is that chat in a blocked state — the bot's bar, its face, the
 * greeting a chat nothing was said in draws, and, in the composer's place, the card every chat that
 * cannot go on wears (`NoticeCard`), with *Try again* where its other cards keep their one action.
 *
 * Everything reads as it does on any of the bot's chats: the bar presses onto the profile (the drawer
 * from 1024px, the profile's screen below it), the way back lands the list the reader came from, and a
 * host that was away is tried again on one press.
 */
import { CircleAlertIcon } from "lucide-react"
import { useState } from "react"
import { useNavigate } from "react-router"

import { Bot } from "@/components/bot"
import { BotProfileDrawer } from "@/components/bot-profile-drawer"
import { ChatHeader } from "@/components/chat/chat-header"
import { EmptyChatState } from "@/components/chat/empty-states"
import { NoticeCard } from "@/components/chat/session-cards"
import type { Profile } from "@/lib/db"
import { Button } from "@/components/ui/button"
import { barLine } from "@/lib/bar-line"
import { botName } from "@/lib/bot-name"
import { botPath } from "@/lib/bot-tabs"
import { useChatLead } from "@/lib/chat-lead"
import { COLUMN, COMPOSER_SLOT } from "@/lib/layout"
import { useLarge } from "@/lib/media"
import { useOnline } from "@/lib/online"
import { presenceLine } from "@/lib/presence"
import { useSyncState } from "@/lib/sync"
import { useNow } from "@/lib/threads"
import { cn } from "@/lib/utils"

/**
 * What the screen says when a bot's host makes no chat (ADR 0211): one sentence for every way that
 * happens — the host named no Main, the host could not be asked, or the bot is away — since the
 * reader has one thing to learn from it.
 */
export const NO_CHAT = "This bot's host couldn't make a chat."

/**
 * What it says before that answer is in (ADR 0222): the door stands from the press, so the sentence
 * above would be one the screen has not earned yet.
 */
export const ASKING_CHAT = "Asking this bot's host for a chat."

/**
 * The bot's chat, where it has none. `retry` asks its host again: the bot's own name opens the
 * profile, as it does over any chat of the bot's.
 */
export function BotDoor({
  profile,
  retry,
  asking = false,
}: {
  profile: Profile
  /** Asks the host once more whether it will make the chat now. */
  retry: () => void
  /** That ask is out: the card says so rather than taking a second press it cannot spend. */
  asking?: boolean
}) {
  const label = botName(profile)
  const lead = useChatLead({ listed: Boolean(profile.id) })
  const navigate = useNavigate()
  const large = useLarge()
  const [profileOpen, setProfileOpen] = useState(false)
  const now = useNow()
  const { chatStores } = useSyncState()
  const online = useOnline()
  // A bot this device's last pass could not reach is away, which is the bar's own sentence (ADR 0196,
  // G5); any other has the presence every one of its chats shows.
  const away = chatStores[profile.id] === "unreachable"
  const rest = away ? undefined : presenceLine(profile, now, chatStores[profile.id])
  return (
    <div data-slot="bot-door" className="relative flex min-h-0 flex-1 flex-col">
      <ChatHeader
        pinned
        title={label}
        // Main's bar presses onto the bot rather than onto an Edit sheet (ADR 0182), and the profile
        // opens over the screen where there is a drawer for it: from 1024px alone.
        onTitlePress={large ? () => setProfileOpen(true) : () => void navigate(botPath(profile.id))}
        line={barLine({ away, online, rest })}
        head={lead.besideList ? undefined : <Bot id={profile.botId} className="size-10" />}
        leading={lead.leading}
      />
      {/* Nothing was said in this chat, so it draws what a chat nothing was said in draws — and the
          card takes the composer's place under it, as it does in a chat that cannot go on. */}
      <EmptyChatState
        botId={profile.botId}
        configured={Boolean(profile.baseUrl.trim())}
        line={false}
      />
      <div className={cn(COMPOSER_SLOT, "pt-2")}>
        <div className={COLUMN}>
          <NoticeCard
            icon={<CircleAlertIcon className="text-destructive" />}
            title={<span data-bot-door-words>{asking ? ASKING_CHAT : NO_CHAT}</span>}
            action={
              <Button
                variant="outline"
                className="h-11 shrink-0 rounded-full px-4"
                data-bot-door-retry
                disabled={asking}
                onClick={retry}
              >
                {asking ? "Trying…" : "Try again"}
              </Button>
            }
          />
        </div>
      </div>
      {large && (
        <BotProfileDrawer
          profile={profile}
          open={profileOpen}
          onOpenChange={setProfileOpen}
        />
      )}
    </div>
  )
}
