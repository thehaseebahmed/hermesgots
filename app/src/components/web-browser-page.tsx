/**
 * The bot's Browser page, from What it can use: which browser it browses with (the built-in one on
 * its host, your own Chrome beside it, or your Chrome alone). It reaches your Chrome through browse,
 * whose state shows, with a chat to set it up in. Kimi WebBridge is the other way, for a bot already
 * on it or with Developer's switch on: an address, how its daemon answered and whether page scripts
 * may run.
 * Handing it your signed-in Chrome is asked each time. The host holds all of it, so a refused write
 * shows in the host's words and every row keeps what the host says.
 */
import {
  CableIcon,
  CheckIcon,
  CodeIcon,
  GlobeIcon,
  LinkIcon,
  MonitorIcon,
  RadioIcon,
  type LucideIcon,
} from "lucide-react"
import { useState } from "react"

import { Banner, Retry } from "@/components/banner"
import { Presence } from "@/components/presence"
import { BrowseStatusCard } from "@/components/browse-parts"
import { SettingsRow, SettingsSection } from "@/components/profile-parts"
import { AskOnce, BottomSheet, SheetHead } from "@/components/sheets"
import { Input } from "@/components/ui/input"
import { useBrowse, writeBrowseMode } from "@/lib/browse-host"
import type { HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { tell } from "@/lib/tell"
import {
  BROWSER_MODES,
  daemonLine,
  modeShort,
  usesChrome,
  type WebBridgeChange,
  type WebBridgeMode,
} from "@/lib/webbridge"
import { useWebBridge, writeWebBridge } from "@/lib/webbridge-host"
import { useKimiWebBridgeShown } from "@/lib/use-developer-settings"
import { cn } from "@/lib/utils"

/** What stands between a bot and your Chrome. */
type Bridge = "browse" | "webbridge"
const BRIDGES: { id: Bridge; label: string; detail: string }[] = [
  {
    id: "browse",
    label: "browse",
    detail: "See its tabs, take one over, and hear when it’s stuck",
  },
  { id: "webbridge", label: "Kimi WebBridge", detail: "Works from an address you give it" },
]
const bridgeName = (bridge: Bridge) => BRIDGES.find((one) => one.id === bridge)!.label

const MODE_ICONS: Record<WebBridgeMode, typeof GlobeIcon> = {
  builtin: MonitorIcon,
  alongside: GlobeIcon,
  webbridge: GlobeIcon,
}

/** The Browser page's browser and WebBridge rows while its host setting reads. */
function WebBrowserSkeleton({ label }: { label: string }) {
  return (
    <div role="status" data-skeleton="web-browser" className="m-skeleton flex flex-col gap-5">
      <span className="sr-only">{label}</span>
      <SettingsSection title="">
        <div aria-hidden className="flex min-h-[60px] items-center gap-3 px-5 py-3">
          <span className="m-skeleton-block size-5 shrink-0 rounded-md" />
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="m-skeleton-block h-4 w-1/3 rounded-full" />
            <span className="m-skeleton-block h-3 w-1/4 rounded-full" />
          </span>
        </div>
      </SettingsSection>
      <SettingsSection title="Kimi WebBridge">
        {[0, 1, 2].map((row) => (
          <div key={row} aria-hidden className="flex min-h-[60px] items-center gap-3 px-5 py-3">
            <span className="m-skeleton-block size-5 shrink-0 rounded-md" />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="m-skeleton-block h-4 w-1/3 rounded-full" />
              <span className="m-skeleton-block h-3 w-1/2 rounded-full" />
            </span>
            {row === 2 && <span className="m-skeleton-block h-6 w-10 shrink-0 rounded-full" />}
          </div>
        ))}
      </SettingsSection>
    </div>
  )
}

export function WebBrowserPage({
  id,
  name,
  host,
  browses,
  onSetUp,
}: {
  /** The bot's profile id, which names its device copy of the settings. */
  id: string
  name: string
  host: HostConnection
  /** Its host can reach your Chrome through browse as well. */
  browses: boolean
  /** Opens a new chat with browse's setup written in its box. */
  onSetUp: () => void
}) {
  const bridge = useWebBridge(host, id, name)
  const browse = useBrowse(host, browses, name)
  const switchOn = useKimiWebBridgeShown() === true
  const [sheet, setSheet] = useState<"mode" | "bridge" | "address">()
  const [asking, setAsking] = useState<WebBridgeMode>()
  const [saving, setSaving] = useState(false)

  if (bridge.read.state === "reading" || (browses && !browse.record && !browse.failed))
    return <WebBrowserSkeleton label={`Reading ${name}’s browser…`} />
  if (bridge.read.state === "failed")
    return (
      <Banner action={<Retry onRetry={async () => bridge.again()} />}>{bridge.read.said}</Banner>
    )
  if (browses && !browse.record)
    return <Banner action={<Retry onRetry={async () => browse.again()} />}>{browse.failed}</Banner>
  const value = bridge.read.value
  const tabs = browse.record
  const through: Bridge =
    tabs && (tabs.mode !== "builtin" || !usesChrome(value.mode)) ? "browse" : "webbridge"
  // A bot already on WebBridge keeps its rows with the switch off, or there'd be no way to leave it.
  const bridged = switchOn || (usesChrome(value.mode) && through === "webbridge")
  const mode: WebBridgeMode =
    tabs?.mode === "browse" ? "webbridge" : tabs && tabs.mode !== "builtin" ? tabs.mode : value.mode
  const write = async (fields: WebBridgeChange) => {
    setSaving(true)
    try {
      bridge.keep(await writeWebBridge(host, fields, value.status))
    } catch (error) {
      tell.error(words(error, "Couldn’t change its browser."))
    } finally {
      setSaving(false)
    }
  }
  /** Its host keeps one way into your Chrome at a time, so turning one on turns the other off. */
  const change = async (next: WebBridgeMode, by: Bridge) => {
    if (by === "webbridge") {
      await write({ mode: next })
      if (browses) browse.again()
      return
    }
    setSaving(true)
    try {
      browse.keep(await writeBrowseMode(host, next === "webbridge" ? "browse" : next))
      bridge.keep({ ...value, mode: "builtin" })
    } catch (error) {
      tell.error(words(error, "Couldn’t change its browser."))
    } finally {
      setSaving(false)
    }
  }
  const pick = (next: WebBridgeMode) => {
    setSheet(undefined)
    if (next === mode) return
    // Handing the bot your own signed-in Chrome is asked each time it's handed over.
    if (!usesChrome(mode) && usesChrome(next)) setAsking(next)
    else void change(next, through)
  }
  const ready = value.status.state === "ready"
  return (
    <div className="m-loaded flex flex-col gap-5">
      <SettingsSection title="">
        <SettingsRow
          icon={MODE_ICONS[mode]}
          title="Browses with"
          value={modeShort(mode)}
          disabled={saving}
          sub={browses || bridged ? undefined : "Update its plugin to use your Chrome"}
          onClick={browses || bridged ? () => setSheet("mode") : undefined}
        />
        {browses && bridged && usesChrome(mode) && (
          <SettingsRow
            icon={CableIcon}
            title="Reaches it through"
            value={bridgeName(through)}
            disabled={saving}
            onClick={() => setSheet("bridge")}
          />
        )}
      </SettingsSection>
      {tabs && usesChrome(mode) && through === "browse" && (
        <BrowseStatusCard bot={name} title="browse" status={tabs.status} onSetUp={onSetUp} />
      )}
      {usesChrome(value.mode) && through === "webbridge" && (
        <SettingsSection title="Kimi WebBridge">
          <SettingsRow
            icon={LinkIcon}
            title="Address"
            value={value.url}
            disabled={saving}
            onClick={() => setSheet("address")}
          />
          <SettingsRow
            icon={RadioIcon}
            title={daemonLine(value.status.state, value.status.version)}
            sub={
              value.status.update
                ? "An update is waiting on your computer"
                : ready
                  ? undefined
                  : "Checked when it browses"
            }
          />
          <SettingsRow
            icon={CodeIcon}
            title="Page scripts"
            sub="Run scripts and read traffic in pages you’re signed in to"
            checked={value.scripts}
            disabled={saving}
            onCheckedChange={(scripts) => void write({ scripts })}
          />
        </SettingsSection>
      )}
      <Presence>
        {sheet === "mode" && (
          <PickSheet
            title="Browses with"
            rows={BROWSER_MODES.map((one) => ({ ...one, icon: MODE_ICONS[one.id] }))}
            picked={mode}
            onPick={pick}
            onClose={() => setSheet(undefined)}
          />
        )}
      </Presence>
      <Presence>
        {sheet === "bridge" && (
          <PickSheet
            title="Reaches it through"
            rows={BRIDGES.map((one) => ({ ...one, icon: CableIcon }))}
            picked={through}
            onPick={(next) => {
              setSheet(undefined)
              if (next !== through) void change(mode, next)
            }}
            onClose={() => setSheet(undefined)}
          />
        )}
      </Presence>
      <Presence>
        {sheet === "address" && (
          <AddressSheet
            url={value.url}
            defaultUrl={value.defaultUrl}
            onClose={() => setSheet(undefined)}
            onSave={async (url) => {
              setSheet(undefined)
              await write({ url })
            }}
          />
        )}
      </Presence>
      <Presence>
        {asking && (
          <AskOnce
            title="Use your own Chrome?"
            body={`${name} will act in your Chrome, signed in as you.`}
            yes="Use Chrome"
            sound="tap"
            no="Cancel"
            onYes={() => {
              setAsking(undefined)
              void change(asking, through)
            }}
            onNo={() => setAsking(undefined)}
          />
        )}
      </Presence>
    </div>
  )
}

function PickSheet<Id extends string>({
  title,
  rows,
  picked,
  onPick,
  onClose,
}: {
  title: string
  rows: { id: Id; label: string; detail: string; icon: LucideIcon }[]
  picked: Id
  onPick: (id: Id) => void
  onClose: () => void
}) {
  return (
    <BottomSheet label={title} onClose={onClose}>
      <p className="px-2 pb-1 font-semibold">{title}</p>
      <div role="radiogroup" aria-label={title} className="flex flex-col">
        {rows.map(({ id, label, detail, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={id === picked}
            onClick={() => onPick(id)}
            className="flex min-h-[60px] items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-accent"
          >
            <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block">{label}</span>
              <span className="block text-[13px] text-muted-foreground">{detail}</span>
            </span>
            <CheckIcon
              className={cn("size-5 shrink-0 text-(--hub-fg)", id !== picked && "invisible")}
              aria-hidden
            />
          </button>
        ))}
      </div>
    </BottomSheet>
  )
}

function AddressSheet({
  url,
  defaultUrl,
  onClose,
  onSave,
}: {
  url: string
  defaultUrl: string
  onClose: () => void
  onSave: (url: string) => Promise<void>
}) {
  const [draft, setDraft] = useState(url)
  const can = draft.trim() !== "" && draft.trim() !== url
  return (
    <BottomSheet label="WebBridge address" onClose={onClose}>
      <SheetHead title="WebBridge address" onClose={onClose} />
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (can) void onSave(draft.trim())
        }}
      >
        <Input
          aria-label="WebBridge address"
          type="url"
          inputMode="url"
          autoComplete="off"
          value={draft}
          placeholder={defaultUrl}
          onChange={(event) => setDraft(event.target.value)}
          className="h-11"
        />
        <div className="flex items-center gap-2">
          {url !== defaultUrl && (
            <button
              type="button"
              onClick={() => void onSave(defaultUrl)}
              className="h-11 rounded-full px-4 font-medium whitespace-nowrap hover:bg-accent"
            >
              Use default
            </button>
          )}
          <span className="flex-1" />
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-full px-4 font-medium whitespace-nowrap hover:bg-accent"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!can}
            className="h-11 rounded-full bg-primary px-5 font-medium whitespace-nowrap text-primary-foreground disabled:opacity-50"
          >
            Save
          </button>
        </div>
      </form>
    </BottomSheet>
  )
}
