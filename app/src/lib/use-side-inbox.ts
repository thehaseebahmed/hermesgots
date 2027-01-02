/**
 * The answers in the sidebar's inbox: the given bots' unread ones as rows, newest first. One opened
 * from here is read at once, on every device, but its row stays until the reader leaves its page, so
 * the list never moves under the finger that opened it.
 */
import { useMemo, useState } from "react"

import type { Bot } from "@/components/bots"
import type { AnswerRow } from "@/components/threads-data"
import type { Profile } from "@/lib/db"
import { readInbox, useInboxes, type InboxItem } from "@/lib/routine-inbox"
import { routineWhen } from "@/lib/routine-message"
import { useMinute } from "@/lib/use-minute"
import { plainLine } from "@/lib/words"

interface Held {
  owner: Profile
  item: InboxItem
}

const keyOf = ({ owner, item }: Held) => `${owner.id}/${item.id}`

export function useSideInbox(
  profiles: Profile[],
  {
    faces,
    openRun,
    onOpen,
  }: {
    /** The bots to put a face to, in a list that mixes every bot's. */
    faces?: Bot[]
    /** The run on screen. */
    openRun?: string
    onOpen: (bot: string, run: string) => void
  },
) {
  const inboxes = useInboxes(profiles)
  const now = useMinute()
  const unread = useMemo(
    () =>
      profiles.flatMap((owner) =>
        (inboxes.get(owner.id) ?? []).map((item): Held => ({ owner, item })),
      ),
    [profiles, inboxes],
  )
  const [staying, setStaying] = useState<Held>()
  const shown = unread.find(({ item }) => item.run === openRun)
  if (shown && staying?.item.id !== shown.item.id) setStaying(shown)
  else if (staying && staying.item.run !== openRun) setStaying(undefined)

  const held = new Map(unread.map((one) => [keyOf(one), one]))
  if (staying && staying.item.run === openRun) held.set(keyOf(staying), staying)
  const answers = [...held]
    .map(([id, { owner, item }]): AnswerRow => ({
      id,
      name: item.name,
      line: plainLine(item.text) ?? "",
      at: item.at,
      when: routineWhen(item.at, now),
      bot: faces?.find((bot) => bot.id === owner.id),
    }))
    .sort((a, b) => b.at - a.at)

  return {
    answers,
    /** How many are unread, the one on screen left out. */
    unread: unread.filter(({ item }) => item.run !== openRun).length,
    current: staying && staying.item.run === openRun ? keyOf(staying) : undefined,
    onAnswer: ({ id }: AnswerRow) => {
      const one = held.get(id)
      if (one) onOpen(one.owner.id, one.item.run)
    },
    onRead: (rows: AnswerRow[]) => {
      const ids = new Map<Profile, string[]>()
      for (const { id } of rows) {
        const one = held.get(id)
        if (one) ids.set(one.owner, [...(ids.get(one.owner) ?? []), one.item.id])
      }
      for (const [owner, mine] of ids) void readInbox(owner, mine)
    },
  }
}
