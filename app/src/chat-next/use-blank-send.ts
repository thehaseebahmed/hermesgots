/**
 * The send a chat with no record yet answers its composer with (ADR 0110): the first press makes the
 * chat of the bot's, and the chat's own screen sends the message — it is the thread that draws it,
 * and the row it draws is the one its files are named on (ADR 0111). Nothing is written before the
 * press, and a press that lands while the chat is being made makes no second one.
 *
 * The model pill's pick has no row to be written to yet, so it is held here and rides into the
 * record the first send makes — while the switch still offers it, since a switch turned off under
 * this surface must stop the pick reaching the row, exactly as it stops a send naming one. One hook
 * for both surfaces that stand before a chat: chat-next's blank one and the New chat screen, so the
 * act is worded once.
 */
import { useState } from "react"

import { composerModelPickerShown } from "@/lib/composer-model-picker"
import { getSettings, type Attachment, type ModelChoice, type Profile } from "@/lib/db"
import { chosenOf, storedPick } from "@/lib/model-pick"
import { tell } from "@/lib/tell"
import { beginChat } from "@/lib/threads"
import { useStartSend } from "@/lib/use-start-send"

export function useBlankSend(bot: Profile) {
  const [modelPick, setModelPick] = useState<ModelChoice>()
  const start = useStartSend(async () => {
    // Asked at the press, not when the pick was made: the switch can change under a surface that
    // still stands, and the row this makes is written once.
    const offered = composerModelPickerShown(await getSettings())
    return beginChat(bot.id, { modelChoice: offered ? chosenOf(modelPick) : undefined })
  })
  // A new chat says a failure in passing: there is nowhere on a blank surface to draw it.
  const send = async (text: string, attachments: Attachment[] = []) => {
    try {
      await start(text, attachments)
    } catch (error) {
      tell.error(error instanceof Error ? error.message : "Couldn't start the chat.")
      throw error
    }
  }
  return {
    send,
    modelPick,
    onChooseModel: (choice: ModelChoice | undefined) => setModelPick(storedPick(choice)),
  }
}
