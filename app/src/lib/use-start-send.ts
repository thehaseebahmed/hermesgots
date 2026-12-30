/**
 * The first send of a surface that stands before a chat or a session: one guard, one handover, one
 * address change.
 *
 * A surface with no record yet — a new chat, a new session — makes the record on its first press and
 * hands the words to the screen that owns the thread, which sends them (ADR 0110, ADR 0111). The
 * parts that must not differ between the two: a press that lands while the record is being made makes
 * no second one, and the message travels as navigation state the thread takes once. What the record
 * is (a chat of the bot's, a session in a project and its folders) stays with the caller, which is
 * also where a failure is answered — said in passing by one, drawn by the other.
 *
 * The lane travels too: a surface opened from Home carries Home in its own address, and the thread
 * it makes carries it on, so the item lane keeps the tree beside it instead of the Chat or Code list
 * whose record happens to hold the new thread (ADR 0236).
 */
import { useRef } from "react"
import { useLocation, useNavigate } from "react-router"

import type { Attachment } from "@/lib/db"
import { laneState } from "@/lib/lane"
import { randomId } from "@/lib/utils"

export function useStartSend(make: () => Promise<{ id: string }>) {
  const navigate = useNavigate()
  const location = useLocation()
  // A press that lands while the record is being made must not make a second one.
  const starting = useRef(false)
  const send = async (text: string, attachments: Attachment[] = []) => {
    if (starting.current) return
    starting.current = true
    try {
      const row = await make()
      // Handed over as the surface leaves: the thread's own screen takes the address and sends it.
      const handover =
        text.trim() || attachments.length
          ? { quiet: true, handover: { id: randomId(), text, attachments } }
          : { quiet: true }
      navigate(`/c/${row.id}`, {
        replace: true,
        state: { ...handover, ...laneState(location.state) },
      })
    } catch (error) {
      // A record that was never made can be pressed again.
      starting.current = false
      throw error
    }
  }
  return send
}
