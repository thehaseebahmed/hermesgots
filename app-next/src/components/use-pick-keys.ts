/**
 * The keys of the composer's `/` and `@` menu, which the words field keeps focus through: the arrows
 * walk the rows, wrapping at either end, Tab or Enter puts the lit row into the message, and Escape
 * closes the menu until the next edit. The first row is lit whenever the rows change. Backspace just
 * past a picked skill and the space after it steps the caret back onto the skill rather than gluing
 * the next word to it, which opens the menu the skill was picked from.
 */
import { useState, type KeyboardEvent } from "react"

import { pickMarks } from "@/chat-next/pick-token"
import type { Draft } from "@/lib/draft"
import type { PickItem } from "./pick-menu"

export function usePickKeys<T extends PickItem>({
  items,
  open,
  onPick,
  draft,
  skills,
}: {
  items: T[]
  open: boolean
  onPick: (item: T) => void
  /** The words, whose caret Escape and a Backspace onto a skill move the menu by. */
  draft: Draft
  /** The skills the bot runs, which a Backspace steps back onto. */
  skills: string[]
}) {
  const rows = open ? items.map((item) => item.key).join("\n") : ""
  const [held, setHeld] = useState({ rows: "", index: 0 })
  const index = held.rows === rows ? Math.min(held.index, items.length - 1) : 0
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === "Backspace") return backOntoSkill(event, draft, skills)
    if (!open) return
    const walk = (by: number) => {
      if (!items.length) return
      event.preventDefault()
      setHeld({ rows, index: (index + by + items.length) % items.length })
    }
    if (event.key === "ArrowDown") walk(1)
    else if (event.key === "ArrowUp") walk(-1)
    else if ((event.key === "Tab" || event.key === "Enter") && !event.shiftKey && items[index]) {
      event.preventDefault()
      onPick(items[index])
    } else if (event.key === "Escape") {
      event.preventDefault()
      draft.close()
    }
  }
  return { active: open && items.length ? index : -1, onKey }
}

function backOntoSkill(event: KeyboardEvent<HTMLTextAreaElement>, draft: Draft, skills: string[]) {
  const field = event.currentTarget
  const at = field.selectionStart
  if (at !== field.selectionEnd || !/\s/.test(field.value[at - 1] ?? "")) return
  const onto = pickMarks(field.value, skills).some(
    (mark) => mark.kind === "skill" && mark.end === at - 1,
  )
  if (!onto) return
  event.preventDefault()
  field.setSelectionRange(at - 1, at - 1)
  draft.edit(field.value, at - 1)
}
