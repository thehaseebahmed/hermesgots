/**
 * The quiet sidebar at each of its moments, beside the chat it opens from. A resize across the
 * layouts keeps what is open.
 */
import { useState } from "react"

import { ChatLog } from "./chat-screen"
import { chatSeed } from "./chat-seed"
import { Composer } from "./composer"
import { Hub } from "./hub"
import { HubScope } from "./hub-scope"
import { PhoneMenuDrawer } from "./phone-drawer"
import { Presence } from "./presence"
import { QuietColumn, QuietRail, QuietSidebar } from "./quiet-side"
import { useDevice } from "./responsive"
import { ChatBehind } from "./sidebar-roster"
import { useQuietSide, type QuietSide, type QuietSideStart } from "./use-quiet-side"

export function QuietSideScreen({ start = "day" }: { start?: QuietSideStart }) {
  const device = useDevice()
  const side = useQuietSide(start)
  const startFind = start === "find" ? "ro" : undefined
  const startPlaces = start === "places" ? "more" : start === "edit" ? "edit" : undefined
  if (device === "phone")
    return <PhoneMenu side={side} startFind={startFind} startPlaces={startPlaces} />
  return (
    <HubScope
      bot={side.bot}
      className="relative flex size-full overflow-hidden bg-background text-foreground"
    >
      {device === "tablet" ? (
        <QuietRail
          side={side}
          startOpen={start === "threads"}
          startFind={startFind}
          startPlaces={startPlaces}
        />
      ) : (
        <QuietSidebar side={side} startFind={startFind} startPlaces={startPlaces} />
      )}
      <ChatBehind bot={side.bot} />
    </HubScope>
  )
}

function PhoneMenu({
  side,
  startFind,
  startPlaces,
}: {
  side: QuietSide
  startFind?: string
  startPlaces?: "more" | "edit"
}) {
  const { bot } = side
  // The places are the dock's on a phone, so those two moments show it with the menu shut.
  const [open, setOpen] = useState(!startPlaces)
  return (
    <Hub
      bot={bot}
      others={side.others.length}
      waiting={side.threads.filter((t) => t.state === "waiting").length}
      place={side.place}
      lines={{}}
      onGo={side.go}
      initialPlaces={startPlaces}
      onMenu={() => setOpen(true)}
      dock={<Composer botName={bot.name} value="" />}
      over={
        <Presence>
          {open && (
            <PhoneMenuDrawer onClose={() => setOpen(false)}>
              <QuietColumn side={side} phone startFind={startFind} onLeave={() => setOpen(false)} />
            </PhoneMenuDrawer>
          )}
        </Presence>
      }
    >
      <ChatLog items={chatSeed("talk", bot.name).items} botName={bot.name} />
    </Hub>
  )
}
