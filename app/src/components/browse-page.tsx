/**
 * A bot's tabs in your own Chrome with its host behind them: the list on its profile's Browser tab,
 * and one tab over the whole app, where you watch it, take it over and hand it back.
 */
import { useRef, useState, type ReactNode } from "react"

import { Banner, Retry } from "@/components/banner"
import { BrowseStatusCard, OpenTabs } from "@/components/browse-parts"
import { Button } from "@/components/ui/button"
import { BrowseScreen } from "@/components/browse-screen"
import { needsSetup, type BrowseAction, type BrowseField, type BrowseTab } from "@/lib/browse"
import {
  closeBrowseTab,
  holdBrowseTab,
  sendBrowse,
  useBrowse,
  useBrowseFrame,
} from "@/lib/browse-host"
import type { HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { tell } from "@/lib/tell"

/** Open tabs, drawn only for a bot that uses your Chrome through browse. */
export function OpenTabsHere({
  name,
  host,
  onOpen,
  onSetUp,
  visits,
}: {
  name: string
  host: HostConnection
  onOpen: (tab: number) => void
  /** Opens a new chat with the setup written in its box. */
  onSetUp: () => void
  /** What stands under the tabs, told whether browse is still read or has yet to be set up. */
  visits: (state: "reading" | "setup" | "shown") => ReactNode
}) {
  const browse = useBrowse(host, true, name)
  const [closing, setClosing] = useState<number>()
  const record = browse.record
  if (!record)
    return browse.failed ? (
      <>
        <Banner action={<Retry onRetry={async () => browse.again()} />}>{browse.failed}</Banner>
        {visits("shown")}
      </>
    ) : (
      visits("reading")
    )
  if (record.mode === "builtin") return visits("shown")
  if (needsSetup(record.status))
    return (
      <>
        <Button
          className="my-6 h-12 self-center bg-(--hub) px-6 text-base hover:bg-(--hub)/85"
          onClick={onSetUp}
        >
          Set up a browser
        </Button>
        {visits("setup")}
      </>
    )
  if (record.status !== "ready")
    return (
      <>
        <BrowseStatusCard bot={name} title="Open tabs" status={record.status} onSetUp={onSetUp} />
        {visits("shown")}
      </>
    )
  const close = async (tab: BrowseTab) => {
    setClosing(tab.id)
    try {
      await closeBrowseTab(host, tab.id)
      browse.keep({ ...record, tabs: record.tabs.filter((one) => one.id !== tab.id) })
    } catch (error) {
      tell.error(words(error, "The tab didn’t close."))
    } finally {
      setClosing(undefined)
    }
  }
  return (
    <>
      <OpenTabs
        name={name}
        tabs={record.tabs}
        closing={closing}
        onOpen={(tab) => onOpen(tab.id)}
        onClose={(tab) => void close(tab)}
      />
      {visits("shown")}
    </>
  )
}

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
