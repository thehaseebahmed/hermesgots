/**
 * The face at the top of every screen: tap it for the bot's profile, hold it 450 ms for Roster. It
 * is one button, so a keyboard reaches both: Enter or Space for the profile, the down arrow, Shift+F10
 * or the menu key for Roster. Nobody has to time a hold.
 */
import { useEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import { FACE_WORDS, faceState, type Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { FaceRing } from "./face-ring"
import { HOLD_MS, HoldRing } from "./hold-ring"
import { CountBadge } from "./status-marks"

interface FaceButtonProps {
  bot: Bot
  /** How many other bots wait on the reader, failed, or hold unread finished runs. */
  others: number
  open?: boolean
  /** Draws the ring mid-fill, for a story of the moment before Roster opens. */
  holding?: boolean
  onTap?: () => void
  /** Opens Roster. Left out where there is none, as in Lineup, the face only leads to the profile. */
  onHold?: () => void
  /** A tap switches bots too, while the profile isn't built. */
  noProfile?: boolean
  className?: string
}

export function FaceButton({
  bot,
  others,
  open,
  holding,
  onTap,
  onHold,
  noProfile,
  className,
}: FaceButtonProps) {
  const [pressed, setPressed] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const fired = useRef(false)
  // A face that goes away mid-press must not open Roster afterwards.
  useEffect(() => () => clearTimeout(timer.current), [])
  const stop = () => {
    clearTimeout(timer.current)
    setPressed(false)
  }
  const need =
    others === 1
      ? "1 other bot needs you or has news"
      : `${others} other bots need you or have news`
  const how = !onHold
    ? "Tap for its profile."
    : noProfile
      ? "Tap, hold or press the menu key to switch bots."
      : "Tap for its profile. Hold, or press the menu key, to switch bots."
  const label = `${bot.name}, ${FACE_WORDS[bot.presence]}. ${others ? need + ". " : ""}${how}`
  const state = faceState(bot)
  return (
    <button
      type="button"
      aria-label={label}
      aria-haspopup={onHold && "dialog"}
      aria-expanded={onHold && !!open}
      className={cn(
        "relative z-10 inline-flex size-[70px] shrink-0 touch-none items-center justify-center rounded-full bg-background/85 shadow-sm ring-1 ring-border backdrop-blur-md transition-transform select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none",
        open && "scale-105",
        className,
      )}
      onPointerDown={() => {
        fired.current = false
        if (!onHold) return
        setPressed(true)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => {
          fired.current = true
          setPressed(false)
          onHold()
        }, HOLD_MS)
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => {
        e.preventDefault()
        if (!onHold) return
        stop()
        fired.current = true
        onHold()
      }}
      onKeyDown={(e) => {
        if (!onHold) return
        if (e.key === "ArrowDown" || e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
          e.preventDefault()
          onHold()
        }
      }}
      onClick={() => {
        if (fired.current) {
          fired.current = false
          return
        }
        onTap?.()
      }}
    >
      <span data-bot-face className="inline-flex">
        <CoinFace coin={bot} state={state} size={70} cue={false} />
      </span>
      <FaceRing state={state} />
      <HoldRing holding={pressed || !!holding} className="-inset-[2.5px]" />
      <CountBadge count={others} className="absolute -top-1 -right-1" />
    </button>
  )
}
