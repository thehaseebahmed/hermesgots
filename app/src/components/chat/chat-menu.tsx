/**
 * A conversation's `…`, drawn once for every bar that trails one (ADR 0196, G7): the marks a
 * conversation can wear — `Pin`, `Archive` — and then the one action that ends it, which is the
 * caller's: a chat is deleted, a room is disbanded, and the words it asks in are not this component's.
 *
 * `Pin` is offered exactly where the row's own mark is — not on Main, and not on an archived row,
 * whose mark no list would draw — and the press is the writer's (`setPinned`): the app's cap is not
 * read here, because reading it mounts a live query over every room's row and its Host's log on every
 * bar, and a menu that never unmounts cannot afford what a sheet could. So a full book is not a shut
 * row but a refused write, answered with the app's own sentence for it (`PIN_FULL_SUBTITLE`), and the
 * pin stays off.
 *
 * `Archive` keeps the latch and the step back: one press is one write and one step, and a row that
 * was never put away is no way out of the conversation.
 */
import type { LucideIcon } from "lucide-react"
import { useState } from "react"

import { BarMenu, archiveItem, pinItem, type BarMenuItem } from "@/components/chat/bar-menu"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import { mayArchive, PIN_FULL_SUBTITLE, pinMarkOf } from "@/lib/chat-list"
import { setPinned, useArchivePress } from "@/lib/chat-marks"
import type { Conversation } from "@/lib/db"
import { tell } from "@/lib/tell"
import { randomId } from "@/lib/utils"

/**
 * What ends a conversation, in the caller's words: the row the `…` offers and the question its press
 * asks. A chat ends by a delete, a room by a disband through its Host, so only the screen that holds
 * the record knows either.
 */
export interface ConversationEnding {
  /** The row's word: `Delete`, `Disband`. */
  label: string
  icon: LucideIcon
  /** The question the row opens, and the three parts `ConfirmDestructive` draws it with. */
  ask: string
  description: string
  confirmLabel: string
  /**
   * The write, handed the id the question was opened under: a retry after a dropped answer is the
   * same event, which is what makes one safe (ADR 0123). A delete asks its Host for nothing, so it
   * ignores the id.
   */
  write: (questionId: string) => Promise<unknown>
}

/** The Pin row a conversation's `…` offers, or nothing where `pinMarkOf` offers none — a chat's, a
 * session's and a room's alike: one rule, read the same way in every menu. */
export function pinAction(chat: Conversation): BarMenuItem | undefined {
  const pin = pinMarkOf(chat)
  if (!pin.offered) return undefined
  return pinItem(pin.checked, () => {
    void setPinned(chat.id, !pin.checked).then((written) => {
      // A refused pin is a sentence about the app's book, not about this conversation: the write
      // answered that it made nothing, and the mark stays off.
      if (!written) tell.error(PIN_FULL_SUBTITLE)
    })
  })
}

export function ChatMenu({
  chat,
  ending,
  onArchived,
}: {
  chat: Conversation
  /** Where to go once the write has answered and the row is put away — the bar's own step back. */
  onArchived: () => void
  /** What ends this conversation; absent where the screen offers no ending at all. */
  ending?: ConversationEnding
}) {
  // The id the question is open under, and with it whether it is open at all: minted at the press,
  // so a question asked again is a new event and a retry of this one is the same (ADR 0123).
  const [question, setQuestion] = useState("")
  const archive = useArchivePress(onArchived)
  const marks: BarMenuItem[] = []
  const pin = pinAction(chat)
  if (pin) marks.push(pin)
  if (mayArchive(chat)) marks.push(archiveItem(chat.archived, () => archive(chat)))
  return (
    <>
      <BarMenu
        label={chat.room ? "Room options" : "Chat options"}
        marks={marks}
        danger={
          ending
            ? [
                {
                  id: "ending",
                  label: ending.label,
                  icon: ending.icon,
                  onSelect: () => setQuestion(randomId()),
                },
              ]
            : []
        }
      />
      {ending && (
        <ConfirmDestructive
          open={Boolean(question)}
          onOpenChange={(open) => {
            if (!open) setQuestion("")
          }}
          title={ending.ask}
          description={ending.description}
          confirmLabel={ending.confirmLabel}
          onConfirm={() => ending.write(question)}
        />
      )}
    </>
  )
}
