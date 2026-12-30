/**
 * A chat with no record yet, as chat-next draws it (ADR 0110): the bot's face, an empty thread and
 * the app's own composer — nothing more, and nothing written. Its first send makes the chat of the
 * bot's, sends the message as its opening turn and moves the address to it, so the chat screen that
 * opens there reads the turn as any other device's send (the send itself is `useBlankSend`).
 */
import { useLiveQuery } from "dexie-react-hooks"
import { useLayoutEffect } from "react"

import { useBlankSend } from "@/chat-next/use-blank-send"
import { ChatComposer } from "@/components/chat/chat-composer"
import { ChatHeader } from "@/components/chat/chat-header"
import { EmptyChatState } from "@/components/chat/empty-states"
import { hold, type HoldSlot } from "@/lib/chat-hold"
import { db, type Profile } from "@/lib/db"
import { dictationHint } from "@/lib/dictation-hint"
import { draftKey } from "@/lib/drafts"
import { COMPOSER_SLOT } from "@/lib/layout"

/**
 * The bot a new chat would go to, drawn before the chat exists — the bot's own, since a chat is
 * started from its list.
 */
export function ChatNextBlank({ botId, slot }: { botId: string; slot: HoldSlot }) {
  const bot = useLiveQuery(() => db.profiles.get(botId), [botId])
  // A new chat gives its id without a fade: there is no chat it left behind.
  useLayoutEffect(() => {
    hold(slot, undefined)
  }, [slot])
  if (!bot) return null
  return <BlankSurface bot={bot} slot={slot} />
}

/** The surface once its bot is read: nothing names it, and there is no picker to draw. */
function BlankSurface({ bot, slot }: { bot: Profile; slot: HoldSlot }) {
  const { send, modelPick, onChooseModel } = useBlankSend(bot)
  return (
    <div
      data-slot="chat-pane"
      data-pane={slot}
      data-chat-next
      data-blank
      className="relative flex min-h-0 flex-1 flex-col"
    >
      <ChatHeader title="" />
      <EmptyChatState botId={bot.botId} configured />
      <div data-slot="composer-slot" data-toast-above className={COMPOSER_SLOT}>
        <ChatComposer
          bot={bot}
          mentionable={{ bot }}
          draftKey={draftKey(undefined, bot.id)}
          modelChoice={modelPick}
          onChooseModel={onChooseModel}
          dictationHint={dictationHint({})}
          busy={false}
          canSteer={false}
          subagents={0}
          onSend={send}
          // Nothing runs in a chat that has not been made: every press is a send.
          onQueue={send}
          onSteer={send}
          onStop={() => false}
        />
      </div>
    </div>
  )
}
