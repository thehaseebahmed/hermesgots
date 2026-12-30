/**
 * What a box needs to send to a bot of your choosing (`send-face.tsx`): the face at its end, the fan
 * round it, the whole list past the fan's seats, and the note that says the picked bot is offline.
 * Lineup's boxes all use it; a box with no choice of bot passes none and keeps its own Send.
 */
import { useState, type ReactNode } from "react"

import { BotMenu } from "./bot-menu"
import type { Bot } from "./bots"
import { EdgeNote } from "./composer"
import { HubScope } from "./hub-scope"
import { SendFace } from "./send-face"

export interface FaceChoice {
  /** Every bot this box can send to, the last picked first. */
  bots: Bot[]
  /** The bot a tap sends to; none before the reader has ever picked one. */
  bot?: Bot
  onPick: (bot: Bot) => void
}

/** What the fan is out for: who to send to, who hears the mic, or whose form or file it is. */
export type FanFor = "send" | "talk" | "which"

const ASKS: Record<FanFor, string> = {
  send: "Send to…",
  talk: "Talk to…",
  which: "Which bot?",
}

/** A face was let go. The box sends there, starts the mic there, or just points at it. */
type Picked = (bot: Bot, why: FanFor) => void

// oxlint-disable-next-line react/only-export-components
export function useSendFace(choice: FaceChoice | undefined) {
  const [fan, setFan] = useState<FanFor>()
  const [every, setEvery] = useState<FanFor>()
  const [said, setSaid] = useState("")
  const bots = choice?.bots ?? []
  const bot = choice?.bot
  const away = bot?.presence === "offline"
  const allAway = bots.length > 0 && bots.every((b) => b.presence === "offline")
  const pick = (b: Bot, why: FanFor, onPicked: Picked) => {
    setFan(undefined)
    setEvery(undefined)
    setSaid(`${b.name} picked`)
    choice?.onPick(b)
    onPicked(b, why)
  }
  return {
    fan,
    openFan: setFan,
    offline: away,
    face: (typed: boolean, onPicked: Picked) => (
      <SendFace
        bot={bot}
        fan={bots.filter((b) => b.id !== bot?.id)}
        typed={typed}
        open={fan !== undefined}
        onOpen={(open) => setFan(open ? "send" : undefined)}
        onPick={(b) => pick(b, fan ?? "send", onPicked)}
        onEvery={() => setEvery(fan ?? "send")}
        ask={fan && fan !== "send" ? ASKS[fan] : bot ? undefined : ASKS.send}
      />
    ),
    menu: (onPicked: Picked) =>
      every ? (
        <BotMenu
          current={bot}
          bots={bots}
          recent={bots.slice(0, 3)}
          onPick={(b) => pick(b, every, onPicked)}
        />
      ) : undefined,
    // Every host away is the page's own line to say, once, rather than each box's too.
    edge: bot && away && !allAway ? <EdgeNote>{bot.name} is offline</EdgeNote> : undefined,
    /** The box in the picked bot's colours, with the page behind it dimmed while the fan is out. */
    wrap: (box: ReactNode) => {
      const whose = bot ?? bots[0]
      const inner = (
        <>
          {fan && <FanVeil />}
          {box}
          <p role="status" className="sr-only">
            {said}
          </p>
        </>
      )
      return whose ? (
        <HubScope bot={whose} className="relative">
          {inner}
        </HubScope>
      ) : (
        <div className="relative">{inner}</div>
      )
    },
  }
}

/** Quiets the page and the box behind a fan, so its faces and their names read on anything. */
export function FanVeil() {
  return (
    <div
      aria-hidden
      className="m-fade pointer-events-none absolute inset-x-0 -top-64 bottom-0 z-10 bg-linear-to-t from-background/80 via-background/60 to-transparent sm:[mask-image:radial-gradient(ellipse_at_bottom_right,black_30%,transparent_70%)]"
    />
  )
}
