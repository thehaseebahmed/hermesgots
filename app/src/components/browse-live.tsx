/**
 * The tab of your Chrome a bot is at work in, live under the work row that uses it. It shows only to
 * a reader who watched the work, stays a beat once the work is over, and then folds up into the row.
 */
import { useEffect, useState } from "react"

import type { BrowseFrame } from "@/lib/browse"
import { holdBrowseTab, useBrowseFrame } from "@/lib/browse-host"
import { reducedMotion } from "@/lib/motion"
import type { HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { tell } from "@/lib/tell"
import { LiveTab } from "./browse-parts"

/** How long a finished tab stays in the chat before it folds away. */
export const LINGER_MS = 4_000
/** The fold itself, as `.browse-live` in `index.css` runs it. */
export const FOLD_MS = 400

type Phase = "live" | "after" | "leaving" | "gone"

export function BrowseLive({
  name,
  host,
  chat,
  live,
  onOpen,
}: {
  name: string
  host: HostConnection | undefined
  /** The chat's session on the host, which names the tab it is at work in. */
  chat: string | undefined
  live: boolean
  onOpen?: (tab: number) => void
}) {
  // A chat opened after the work was over has nothing here to watch.
  const [phase, setPhase] = useState<Phase>(live ? "live" : "gone")
  // Once the work is over nothing more is asked for: the beat after and the fold show the last picture.
  const watching = phase === "live"
  const read = useBrowseFrame(host, watching && chat ? { chat } : undefined)
  const [kept, setKept] = useState<BrowseFrame>()
  if (read.frame?.image && read.frame !== kept) setKept(read.frame)
  const frame = read.frame?.image ? read.frame : kept
  // The work moving on ends the watch, and so does the tab it drew closing; a chat that has opened
  // no tab yet is still watched, since its first page may be on its way.
  const gone = Boolean(read.gone)
  if (phase === "live" && (!live || (gone && frame))) setPhase(frame ? "after" : "gone")
  useEffect(() => {
    if (phase !== "after" && phase !== "leaving") return
    const ms = phase === "after" ? LINGER_MS : reducedMotion() ? 0 : FOLD_MS
    const timer = window.setTimeout(() => setPhase(phase === "after" ? "leaving" : "gone"), ms)
    return () => window.clearTimeout(timer)
  }, [phase])
  // Nothing is drawn before the first picture, so a host that can't name the tab shows nothing.
  const [busy, setBusy] = useState(false)
  // Taking it over goes straight to the full screen, where you use it; handing it back stays here.
  const hold = async (tab: number, held: boolean) => {
    if (!host) return
    setBusy(true)
    try {
      await holdBrowseTab(host, tab, held)
      read.now()
      if (held) onOpen?.(tab)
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
      frame={{ ...frame, image: frame.image }}
      live={phase === "live"}
      leaving={phase === "leaving"}
      busy={busy}
      onOpen={onOpen && !gone ? () => onOpen(frame.id) : undefined}
      onHold={host ? (held) => void hold(frame.id, held) : undefined}
    />
  )
}
