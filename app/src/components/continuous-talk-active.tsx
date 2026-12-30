/** Lazily loaded call UI; only this subtree subscribes to voice state. */
import { useEffect, useState, useSyncExternalStore } from "react"
import { createPortal } from "react-dom"
import { useNavigate } from "react-router"
import { ContinuousTalkSurface, type TalkJob } from "./continuous-talk"
import type { Bot } from "./bots"
import { TalkController } from "@/lib/continuous-talk-controller"
import type { HostConnection } from "@/lib/plugin-info"
import { useWide } from "@/lib/media"
import { syncChats } from "@/lib/chat-sync"
import { tell } from "@/lib/tell"
import { stopSpeaking } from "@/lib/host-speak"
import { useMicSounds } from "@/lib/sounds"

// oxlint-disable-next-line react/only-export-components
export function makeTalkController(host: HostConnection, botId: string) {
  stopSpeaking()
  return new TalkController(host, botId)
}
export function ActiveTalk({
  call,
  onClose,
  onRetry,
}: {
  call: { controller: TalkController; bot: Bot; host: HostConnection }
  onClose: () => void
  onRetry: () => void
}) {
  const [compact, setCompact] = useState(false)
  const full = !useWide()
  const navigate = useNavigate()
  const snapshot = useSyncExternalStore(call.controller.subscribe, call.controller.get)
  const { signal } = snapshot
  useMicSounds(
    signal !== "connecting" && signal !== "ended" && signal !== "error",
    "connect",
    "hangup",
  )
  useEffect(() => {
    const root = document.getElementById("root")
    if (!root || !full || compact) return
    const previous = root.inert
    root.inert = true
    return () => {
      root.inert = previous
    }
  }, [full, compact])
  const openWork = async (job: TalkJob) => {
    const base = `/bot/${encodeURIComponent(call.bot.id)}`
    if (job.kind === "research") {
      navigate(`${base}/research/${encodeURIComponent(job.id)}`)
      return
    }
    await syncChats([call.bot.id])
    navigate(`${base}/threads/${encodeURIComponent(job.id)}`)
  }
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-50">
      <ContinuousTalkSurface
        bot={call.bot}
        {...snapshot}
        onInterrupt={snapshot.interruptible ? () => call.controller.interrupt() : undefined}
        meter={call.controller.meter}
        compact={compact}
        onCompact={setCompact}
        onRoute={(route) => {
          void call.controller.setRoute(route).then((moved) => {
            if (!moved) tell.error("Couldn’t switch the speaker.")
          })
        }}
        onMute={() => void call.controller.mute()}
        onEnd={() => {
          call.controller.end()
          onClose()
          tell("Call ended")
        }}
        onRetry={onRetry}
        onClose={onClose}
        onWork={(job) => {
          setCompact(true)
          void openWork(job).catch(() => tell.error("Couldn’t open the session."))
        }}
      />
    </div>,
    document.body,
  )
}
