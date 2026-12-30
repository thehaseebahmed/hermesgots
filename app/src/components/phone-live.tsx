/**
 * The bot's phone, live under the work row that uses it, as `browse-live.tsx` draws a tab of your
 * Chrome: only to a reader who watched the work, a beat after it is over, then folded into the row.
 */
import { useEffect, useState } from "react"

import type { PhoneFrame } from "@/lib/phone"
import { holdPhone, usePhoneFrame } from "@/lib/phone-host"
import { reducedMotion } from "@/lib/motion"
import type { HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { tell } from "@/lib/tell"
import { FOLD_MS, LINGER_MS } from "./browse-live"
import { LiveTab } from "./browse-parts"

type Phase = "live" | "after" | "leaving" | "gone"

export function PhoneLive({
  name,
  host,
  live,
  onOpen,
}: {
  name: string
  host: HostConnection | undefined
  live: boolean
  /** Opens the phone full screen. */
  onOpen?: () => void
}) {
  // A chat opened after the work was over has nothing here to watch.
  const [phase, setPhase] = useState<Phase>(live ? "live" : "gone")
  // Once the work is over nothing more is asked for: the beat after and the fold show the last picture.
  const watching = phase === "live"
  const read = usePhoneFrame(watching ? host : undefined)
  const [kept, setKept] = useState<PhoneFrame>()
  if (read.frame?.image && read.frame !== kept) setKept(read.frame)
  const frame = read.frame?.image ? read.frame : kept
  // An unpaired phone has nothing to draw; a phone paired away mid-work ends the watch.
  const gone = Boolean(read.gone)
  if (phase === "live" && (!live || gone)) setPhase(frame && !gone ? "after" : "gone")
  useEffect(() => {
    if (phase !== "after" && phase !== "leaving") return
    const ms = phase === "after" ? LINGER_MS : reducedMotion() ? 0 : FOLD_MS
    const timer = window.setTimeout(() => setPhase(phase === "after" ? "leaving" : "gone"), ms)
    return () => window.clearTimeout(timer)
  }, [phase])
  const [busy, setBusy] = useState(false)
  // Taking it over goes straight to the full screen, where you use it; handing it back stays here.
  const hold = async (held: boolean) => {
    if (!host) return
    setBusy(true)
    try {
      await holdPhone(host, held)
      read.now()
      if (held) onOpen?.()
    } catch (error) {
      tell.error(words(error, held ? "Couldn’t take it over." : "Couldn’t hand it back."))
    } finally {
      setBusy(false)
    }
  }
  if (phase === "gone" || !frame?.image) return null
  return (
    <LiveTab
      name={name}
      pan={{ focus: frame.focus }}
      frame={{ ...frame, image: frame.image, title: "Phone", url: "" }}
      live={phase === "live"}
      leaving={phase === "leaving"}
      busy={busy}
      onOpen={onOpen}
      onHold={host ? (held) => void hold(held) : undefined}
    />
  )
}
