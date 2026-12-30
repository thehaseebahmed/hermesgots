/**
 * The header and Roster, as Detail 1 draws them, over Hermes's chat. Hold the face (or press the
 * down arrow on it) and Roster grows out of it; pick a bot and the hub moves to it.
 * Each `start` is one of the board's frames: at rest, mid-hold, open, a finger sliding onto Scout,
 * twenty bots grouped, a search, a search with no match, and the super agent that does not exist yet.
 */
import { useState } from "react"

import { LiveActivityPill, PillAway } from "./activity-rail"
import { BOTS, THREE, needYou, type Bot } from "./bots"
import { chatSeed } from "./chat-seed"
import { ChatLog } from "./chat-screen"
import { Composer, MadeChip } from "./composer"
import { FaceButton } from "./face-button"
import { useDevice } from "./responsive"
import { Hub, Toast } from "./hub"
import { FaceBar } from "./thread-bar"
import { Roster, RosterHint } from "./roster"

export type HeaderStart =
  "rest" | "holding" | "open" | "slide" | "grouped" | "search" | "nomatch" | "super"

const QUERY: Partial<Record<HeaderStart, string>> = { search: "co", nomatch: "Gardener" }

export function HeaderRosterScreen({
  start = "rest",
  bots: count = 3,
}: {
  start?: HeaderStart
  bots?: number
}) {
  const bots = count > 3 ? BOTS : THREE
  const device = useDevice()
  const [current, setCurrent] = useState<Bot>(bots[0])
  const [recent, setRecent] = useState(["scout", "courier", "atlas"])
  const [open, setOpen] = useState(!["rest", "holding"].includes(start))
  const [anchor, setAnchor] = useState<"face" | "side">("side")
  const [query, setQuery] = useState(QUERY[start] ?? "")
  const [toast, setToast] = useState("")
  const pick = (b: Bot) => {
    setRecent([current.id, ...recent.filter((id) => id !== b.id && id !== current.id)])
    setCurrent(b)
    setOpen(false)
    setQuery("")
  }
  const faceTap = () => (open ? setOpen(false) : setToast(`Opens ${current.name}’s profile`))
  const openFromFace = () => {
    setAnchor("face")
    setToast("")
    setOpen(true)
  }
  const pill = <LiveActivityPill line={current.name} />
  return (
    <Hub
      bot={current}
      others={needYou(bots, current.id).length}
      rosterOpen={open}
      rosterAnchor={anchor}
      holding={start === "holding"}
      activity={device === "phone" ? pill : undefined}
      head={
        device !== "phone" ? (
          <FaceBar>
            <div className="flex flex-col items-center">
              <FaceButton
                bot={current}
                others={needYou(bots, current.id).length}
                open={open}
                holding={start === "holding"}
                onTap={faceTap}
                onHold={openFromFace}
              />
              <PillAway away={open && anchor === "face"}>{pill}</PillAway>
            </div>
          </FaceBar>
        ) : undefined
      }
      onFaceHold={device === "phone" ? openFromFace : undefined}
      onFaceTap={faceTap}
      roster={
        open && (
          <Roster
            bots={bots}
            current={current}
            recent={recent}
            query={query}
            onQueryChange={setQuery}
            onPick={pick}
            onClose={() => setOpen(false)}
            noArrow={device !== "phone" && anchor === "side"}
            sliding={start === "slide" ? "scout" : undefined}
            superAgent={start === "super"}
          />
        )
      }
      dock={<Composer botName={current.name} value="" edge={<MadeChip label="2 files" />} />}
      over={
        <>
          {open && start === "slide" && (
            <RosterHint>{`Let go to open ${bots.find((b) => b.id === "scout")?.name}`}</RosterHint>
          )}
          {toast && <Toast>{toast}</Toast>}
        </>
      }
    >
      <ChatLog items={chatSeed("talk", current.name).items} botName={current.name} />
    </Hub>
  )
}
