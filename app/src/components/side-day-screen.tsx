/**
 * The redesigned sidebar at each of its moments, beside the chat it opens from. A resize across the
 * layouts keeps the day as it stands: what was answered on the rail is work on the phone's line.
 */
import { useState } from "react"

import { ChatLog } from "./chat-screen"
import { chatSeed } from "./chat-seed"
import { Composer } from "./composer"
import { Hub } from "./hub"
import { HubScope } from "./hub-scope"
import { PhoneMenuDrawer } from "./phone-drawer"
import { Presence } from "./presence"
import { useDevice } from "./responsive"
import { DayColumn, DayRail, DaySidebar } from "./side-day"
import { DAY_PLACES } from "./side-day-data"
import { ChatBehind } from "./sidebar-roster"
import { useSideDay, type SideDay, type SideDayStart } from "./use-side-day"

const WORDS = "ro"

/** The stop on the rail that shows a moment the wider sidebar has open. */
const RAIL_STOP: Partial<Record<SideDayStart, string>> = {
  approve: "asks",
  peek: "asks",
  earlier: "day",
  places: "places",
  edit: "places",
  find: "find",
}

export function SideDayScreen({ start = "day" }: { start?: SideDayStart }) {
  const device = useDevice()
  const side = useSideDay(start)
  const startFind = start === "find" ? WORDS : undefined
  if (device === "phone") return <PhoneDay side={side} start={start} startFind={startFind} />
  return (
    <HubScope
      bot={side.bot}
      className="relative flex size-full overflow-hidden bg-background text-foreground"
    >
      {device === "tablet" ? (
        <DayRail side={side} start={RAIL_STOP[start]} startFind={startFind} />
      ) : (
        <DaySidebar side={side} startFind={startFind} startUnfolded={start === "earlier"} />
      )}
      <ChatBehind bot={side.bot} />
    </HubScope>
  )
}

function PhoneDay({
  side,
  start,
  startFind,
}: {
  side: SideDay
  start: SideDayStart
  startFind?: string
}) {
  const { bot } = side
  const dock = start === "places" ? "more" : start === "edit" ? "edit" : undefined
  // The places are the dock's on a phone, so those two moments show it with the menu shut.
  const [open, setOpen] = useState(!dock)
  return (
    <Hub
      bot={bot}
      others={side.others.length}
      waiting={side.day.waits.length}
      place={side.place}
      lines={DAY_PLACES}
      onGo={side.go}
      initialPlaces={dock}
      onMenu={() => setOpen(true)}
      dock={<Composer botName={bot.name} value="" />}
      over={
        <Presence>
          {open && (
            <PhoneMenuDrawer onClose={() => setOpen(false)}>
              <DayColumn
                side={side}
                phone
                startFind={startFind}
                startUnfolded={start === "earlier"}
                onLeave={() => setOpen(false)}
              />
            </PhoneMenuDrawer>
          )}
        </Presence>
      }
    >
      <ChatLog items={chatSeed("talk", bot.name).items} botName={bot.name} />
    </Hub>
  )
}
