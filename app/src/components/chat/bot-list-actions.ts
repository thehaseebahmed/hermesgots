/**
 * What a bot's profile chat list does: the press a row makes and the chat its foot starts.
 *
 * The press and the chat stand here once, so one place the lane the shell keeps cannot part ways
 * with itself. The app's one Chat list makes its own.
 */
import type { NavigateFunction } from "react-router"

import type { ChatRowPress } from "@/components/chat/bot-chat-row"
import type { BotListRow } from "@/lib/chat-list"
import { beginChat } from "@/lib/threads"

export interface BotListActions {
  /** A row's press: its chat's address. `replace` is the list's own word about the item already
   * standing beside it. */
  press: (row: BotListRow, replace: boolean) => ChatRowPress
  /**
   * A chat of this bot's, made before the address moves to it, so the screen behind it is the list
   * that started it. `replace` — the same word `press` is given — makes it take the place of the
   * chat the list stands beside rather than stacking above it.
   */
  newChat: (replace: boolean) => Promise<void>
}

export function botListActions(botId: string, navigate: NavigateFunction): BotListActions {
  return {
    press: (row, replace) => ({ to: `/c/${row.id}`, replace }),
    newChat: async (replace) => {
      const chat = await beginChat(botId)
      navigate(`/c/${chat.id}`, { replace })
    },
  }
}
