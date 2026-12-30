/**
 * Rooms' selection, in one bot's Rooms and in Lineup's: Archive (or Unarchive, when every picked room
 * is put away) and Disband, each through the write a room's own menu makes. Disband asks once for the
 * whole pick, takes the rooms off the list at the press, and brings back any a host refused.
 */
import { ArchiveIcon, Trash2Icon } from "lucide-react"
import { useState } from "react"

import { BarButton, SelectionBar, useSelection } from "@/components/selection"
import { AskOnce } from "@/components/sheets"
import type { Profile } from "@/lib/db"
import { byBot, counted, eachSideBySide, keyParts, pickKey, refusedWords } from "@/lib/selection"
import { archiveThreads, removeThreads } from "@/lib/thread-marks"

export interface PickableRoom {
  id: string
  archived: boolean
  /** The bot the room is written as. */
  by?: Profile
  /** Its host lets a member disband it. */
  disbands: boolean
}

/** The selection over `rooms`, keyed by the bot each is written as, with its bar and its question. */
export function useRoomsSelection(rooms: PickableRoom[], shown: boolean) {
  const keyOf = (room: PickableRoom) => pickKey(room.by?.id ?? "", room.id)
  const keys = rooms.map(keyOf)
  const sel = useSelection(keys, shown)
  const [asking, setAsking] = useState<string[]>()
  const picked = rooms.filter((room) => sel.has(keyOf(room)))
  const profileOf = (botId: string) => rooms.find((room) => room.by?.id === botId)?.by
  const unarchive = picked.length > 0 && picked.every((room) => room.archived)

  const archive = () => {
    const archived = !unarchive
    sel.run(
      sel.picked,
      async (all) => {
        const refused: string[] = []
        await Promise.all(
          [...byBot(all)].map(async ([botId, ids]) => {
            const by = profileOf(botId)
            const said = by ? await archiveThreads(by, ids, archived) : "gone"
            if (said) refused.push(...ids.map((id) => pickKey(botId, id)))
          }),
        )
        return refused
      },
      { failed: (n) => refusedWords(n, archived ? "archive" : "bring back", "room") },
    )
  }
  const disband = (all: string[]) =>
    sel.run(
      all,
      (keys) =>
        eachSideBySide(keys, async (key) => {
          const { botId, id } = keyParts(key)
          const by = profileOf(botId)
          return Boolean(by) && !(await removeThreads(by!, [id]))
        }),
      { hide: true, failed: (n) => refusedWords(n, "disband", "room") },
    )

  const bar = sel.selecting ? (
    <SelectionBar count={sel.picked.length} onDone={sel.clear}>
      <BarButton icon={ArchiveIcon} label={unarchive ? "Unarchive" : "Archive"} onClick={archive} />
      <BarButton
        icon={Trash2Icon}
        label="Disband"
        danger
        disabled={!picked.every((room) => room.disbands)}
        onClick={() => setAsking(sel.picked)}
      />
    </SelectionBar>
  ) : undefined

  const over = asking && (
    <AskOnce
      title={`Disband ${counted(asking.length, "room")}?`}
      body="The rooms and their messages go for every member."
      yes="Disband"
      no="Cancel"
      onYes={() => {
        disband(asking)
        setAsking(undefined)
      }}
      onNo={() => setAsking(undefined)}
    />
  )

  /** A room's key in this selection, by its id. */
  const keyFor = (id: string) => {
    const room = rooms.find((one) => one.id === id)
    return room ? keyOf(room) : id
  }
  return { sel, keyFor, bar, over }
}
