/**
 * One of a bot's tabs in your own Chrome over the whole app, where you watch it, take it over and hand
 * it back; `devices-page.tsx` lists the tabs on its profile's Devices tab.
 */
import { useRef, useState } from "react"

import { Banner, Retry } from "@/components/banner"
import { BrowseScreen } from "@/components/browse-screen"
import type { BrowseAction, BrowseField } from "@/lib/browse"
import {
  closeBrowseTab,
  holdBrowseTab,
  sendBrowse,
  useBrowseFrame,
} from "@/lib/browse-host"
import type { HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { tell } from "@/lib/tell"

interface Queued {
  action: BrowseAction
  done: ((took: boolean) => void)[]
}

/** What says nothing of where the page's cursor is, so the field you were in stays. */
const QUIET = new Set<BrowseAction["type"]>(["text", "scroll", "fit"])

export function BrowseTabPage({
  name,
  host,
  tab,
  onClose,
}: {
  name: string
  host: HostConnection
  tab: number | undefined
  onClose: () => void
}) {
  const { frame, failed, gone, now } = useBrowseFrame(host, tab === undefined ? undefined : { tab })
  const [field, setField] = useState<BrowseField>()
  const [busy, setBusy] = useState(false)
  const queue = useRef<Queued[]>([])
  const sending = useRef(false)

  // One at a time, in the order they were made: a letter must not overtake the tap before it.
  const drain = async () => {
    if (sending.current || tab === undefined) return
    sending.current = true
    for (let next = queue.current.shift(); next; next = queue.current.shift()) {
      const { action, done } = next
      try {
        const found = await sendBrowse(host, tab, action)
        if (!QUIET.has(action.type)) setField(found)
        done.forEach((one) => one(true))
      } catch (error) {
        // What was queued behind it was meant for a page that never got there.
        const dropped = queue.current.splice(0)
        for (const one of [...done, ...dropped.flatMap((q) => q.done)]) one(false)
        // A page that keeps its own size is still a page you can use.
        if (action.type !== "fit") tell.error(words(error, "The page didn’t take that."))
      }
      now()
    }
    sending.current = false
  }
  const act = (action: BrowseAction) =>
    new Promise<boolean>((resolve) => {
      const last = queue.current.at(-1)
      if (action.type === "scroll" && last?.action.type === "scroll") {
        last.action = { ...action, dy: action.dy + last.action.dy }
        last.done.push(resolve)
      } else queue.current.push({ action, done: [resolve] })
      void drain()
    })
  const hold = async (held: boolean) => {
    if (tab === undefined) return
    setBusy(true)
    try {
      await holdBrowseTab(host, tab, held)
      setField(undefined)
      now()
    } catch (error) {
      tell.error(words(error, held ? "Couldn’t take it over." : "Couldn’t hand it back."))
    } finally {
      setBusy(false)
    }
  }

  const shut = async () => {
    if (tab === undefined) return
    try {
      await closeBrowseTab(host, tab)
      onClose()
    } catch (error) {
      tell.error(words(error, "The tab didn’t close."))
    }
  }

  return (
    <BrowseScreen
      name={name}
      frame={frame}
      gone={tab === undefined || gone}
      notice={failed && <Banner action={<Retry onRetry={async () => now()} />}>{failed}</Banner>}
      field={field}
      busy={busy}
      onHold={(held) => void hold(held)}
      onAct={act}
      onShut={() => void shut()}
      onClose={onClose}
    />
  )
}
