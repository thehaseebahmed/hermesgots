/**
 * Rooms in Lineup: every room any of your bots sits in, once each. A room opens on a bot it seats,
 * and a new one starts on the host of the bot last picked, since a room's bots share a host.
 */
import type { ReactNode } from "react"

import { Skeleton } from "@/components/skeleton"
import type { Bot } from "@/components/bots"
import { Gather, InSlot, LineupWide, boardOf, type Gathered } from "@/components/lineup-gather"
import { allAway, LineupSub, useFaceChoice, type LineupPlaceProps } from "@/components/lineup-parts"
import { PageTitle } from "@/components/page-frame"
import { NewRoomButton, RoomList, RoomsEmpty } from "@/components/room-parts"
import { SelectionScope } from "@/components/selection"
import type { Profile } from "@/lib/db"
import { useHubBots } from "@/lib/hub-bots"
import { useRoomsPlace } from "./rooms-place"
import { useRoomsSelection } from "./rooms-selection"

type RoomsBoard = ReturnType<typeof useRoomsPlace>["board"]

interface With {
  bots: Bot[]
  profiles: Profile[]
}

function RoomsOf({
  bot,
  with: { bots, profiles },
  children,
}: {
  bot: Bot
  with: With
  children: (board: RoomsBoard) => ReactNode
}) {
  const none = () => undefined
  const place = useRoomsPlace(bot, bots, profiles, {
    onScreen: true,
    homeRow: true,
    backTo: "Rooms",
    onOpen: none,
    onNew: none,
    onLeave: none,
    onBack: none,
  })
  return children(place.board)
}

export function LineupRooms(props: LineupPlaceProps) {
  const { profiles } = useHubBots()
  return (
    <Gather bots={props.bots} one={RoomsOf} with={{ bots: props.bots, profiles }}>
      {(boards) => <Page {...props} boards={boards} profiles={profiles} />}
    </Gather>
  )
}

function Page({
  bots,
  top,
  slots,
  boards,
  profiles,
  openIn,
}: LineupPlaceProps & { boards: Gathered<RoomsBoard>[]; profiles: Profile[] }) {
  const makers = bots.filter((b) => boardOf(boards, b)?.makes && b.presence !== "offline")
  const faces = useFaceChoice(makers)
  const maker = faces.bot ?? faces.bots[0]
  const onNew = maker ? () => openIn(maker.id, "rooms/new") : undefined

  // Each room under the first bot it seats that answers, so an away bot doesn't open it empty.
  const seat = new Map<string, Bot>()
  for (const { bot, board } of boards)
    for (const room of board.items) {
      const had = seat.get(room.id)
      if (!had || (had.presence === "offline" && bot.presence !== "offline")) seat.set(room.id, bot)
    }
  const seated = boards
    .flatMap(({ bot, board }) => board.items.filter((room) => seat.get(room.id) === bot))
    .toSorted((a, b) => Number(a.archived) - Number(b.archived) || b.at - a.at)
  const picking = useRoomsSelection(
    seated.map((room) => {
      const bot = seat.get(room.id)
      return {
        id: room.id,
        archived: Boolean(room.archived),
        by: profiles.find((p) => p.id === bot?.id),
        disbands: Boolean(bot && boardOf(boards, bot)?.makes),
      }
    }),
    true,
  )
  const rooms = seated.filter((room) => !picking.sel.gone.has(picking.keyFor(room.id)))
  const needs = rooms.filter((room) => room.needs && !room.archived).length
  const settled = boards.every(({ board }) => board.settled)
  const lead = needs
    ? [{ t: `${needs} ${needs === 1 ? "needs" : "need"} you`, tone: "info" as const }]
    : rooms.length
      ? [{ t: "Nothing needs you" }]
      : settled
        ? [{ t: "No rooms yet" }]
        : []

  return (
    <LineupWide
      narrow
      top={top(
        <div className="flex items-center justify-between gap-2">
          <PageTitle title="Rooms" sub={<LineupSub bots={bots} parts={lead} />} />
          {onNew && rooms.length > 0 && <NewRoomButton onNew={onNew} />}
        </div>,
      )}
    >
      {rooms.length > 0 ? (
        <SelectionScope value={picking.sel}>
          <RoomList
            rooms={rooms}
            onOpen={(room) => {
              const bot = seat.get(room.id)
              if (bot) openIn(bot.id, `rooms/${encodeURIComponent(room.id)}`)
            }}
            pickKeyOf={(room) => picking.keyFor(room.id)}
          />
        </SelectionScope>
      ) : allAway(bots) ? null : settled ? (
        <RoomsEmpty faces={bots.slice(0, 4)} onNew={onNew} />
      ) : (
        <Skeleton label="Reading rooms…" />
      )}
      <InSlot slot={slots.dock}>{picking.bar}</InSlot>
      <InSlot slot={slots.over}>{picking.over}</InSlot>
    </LineupWide>
  )
}
