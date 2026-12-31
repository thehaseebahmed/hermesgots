/**
 * The Devices tab of a bot's profile: its browser and its phone, one card each, then what the
 * browser did, in its open tabs and visits. `web-browser-page.tsx` is where the browser's own
 * settings live, opened from the Browser row.
 */
import { GlobeIcon, SlidersHorizontalIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { Banner, Retry } from "@/components/banner"
import { OpenTabs } from "@/components/browse-parts"
import { DeviceCard, type DeviceActionProps } from "@/components/device-card"
import { PhoneHere } from "@/components/phone-page"
import { BrowserTab } from "@/components/profile-pages"
import { SettingsRow } from "@/components/profile-parts"
import {
  BROWSE_FEATURE,
  BROWSE_URL,
  browseFix,
  browseLine,
  needsSetup,
  type BrowseStatus,
  type BrowseTab as OpenTab,
} from "@/lib/browse"
import { closeBrowseTab, useBrowse } from "@/lib/browse-host"
import { PHONE_FEATURE } from "@/lib/phone"
import type { HostConnection, PluginInfo } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { tell } from "@/lib/tell"
import {
  daemonLine,
  modeLabel,
  shownBridge,
  shownMode,
  usesChrome,
  type WebBridgeMode,
} from "@/lib/webbridge"
import { useWebBridge } from "@/lib/webbridge-host"

/** The Devices tab's two cards while their host answers. */
function DevicesSkeleton({ label }: { label: string }) {
  return (
    <div role="status" data-skeleton="devices" className="m-skeleton flex flex-col gap-5">
      <span className="sr-only">{label}</span>
      {["Browser", "Phone"].map((name) => (
        <div key={name} aria-hidden className="flex flex-col gap-2">
          <div className="px-5">
            <span className="m-skeleton-block block h-4 w-20 rounded-full" />
          </div>
          <div className="divide-y divide-border overflow-hidden rounded-[20px] bg-card ring-1 ring-border">
            {[0, 1].map((row) => (
              <div key={row} className="flex min-h-[60px] items-center gap-3 px-4 py-2">
                <span className="m-skeleton-block size-9 shrink-0 rounded-xl" />
                <span className="min-w-0 flex-1 space-y-1.5">
                  <span className="m-skeleton-block block h-4 w-1/3 rounded-full" />
                  <span className="m-skeleton-block block h-3 w-1/4 rounded-full" />
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

export function DevicesTab({
  id,
  name,
  host,
  info,
  has,
  onOpenSettings,
  onOpenBrowserTab,
  onSetUp,
  onOpenPhone,
}: {
  /** The bot's profile id, which names its device copy of the browser settings. */
  id: string
  name: string
  host: HostConnection
  /** The host's plugin info: undefined while asked, null when it didn't answer. */
  info: PluginInfo | null | undefined
  has: (feature: string) => boolean
  /** Opens the browser's settings page. */
  onOpenSettings: () => void
  onOpenBrowserTab: (tab: number) => void
  /** Opens a new chat with browse's setup written in its box. */
  onSetUp: () => void
  onOpenPhone: () => void
}) {
  const browses = has(BROWSE_FEATURE)
  const bridged = has("webbridge")
  const bridge = useWebBridge(host, id, name, bridged)
  const browse = useBrowse(host, browses, name)
  const [closing, setClosing] = useState<number>()

  const loading =
    info === undefined ||
    (bridged && bridge.read.state === "reading") ||
    (browses && !browse.record && !browse.failed)
  if (loading) return <DevicesSkeleton label={`Reading ${name}’s devices…`} />

  const bridgeFailure = bridged && bridge.read.state === "failed" ? bridge.read.said : undefined
  const browseFailed = browses && !browse.record && browse.failed ? browse.failed : undefined
  const value = bridged && bridge.read.state === "read" ? bridge.read.value : undefined
  const record = browse.record
  const webBridgeMode: WebBridgeMode = value?.mode ?? "builtin"
  const mode = shownMode(webBridgeMode, record?.mode)
  const through = shownBridge(webBridgeMode, record?.mode)
  const chrome = usesChrome(mode)
  const showsBrowser = has("browser")

  const close = async (tab: OpenTab) => {
    setClosing(tab.id)
    try {
      await closeBrowseTab(host, tab.id)
      if (record) browse.keep({ ...record, tabs: record.tabs.filter((one) => one.id !== tab.id) })
    } catch (error) {
      tell.error(words(error, "The tab didn’t close."))
    } finally {
      setClosing(undefined)
    }
  }

  const lead = bridged ? (
    <SettingsRow
      icon={SlidersHorizontalIcon}
      title="Browser"
      value={modeLabel(mode)}
      onClick={onOpenSettings}
    />
  ) : undefined

  let browser: ReactNode
  if (bridgeFailure)
    browser = <Banner action={<Retry onRetry={async () => bridge.again()} />}>{bridgeFailure}</Banner>
  else if (browseFailed)
    browser = <Banner action={<Retry onRetry={async () => browse.again()} />}>{browseFailed}</Banner>
  else if (info === null)
    browser = (
      <DeviceCard
        name="Browser"
        icon={GlobeIcon}
        state={`${name}’s host didn’t answer whether it can show a browser.`}
      />
    )
  else if (!chrome)
    browser = showsBrowser ? (
      lead ? (
        <DeviceCard name="Browser" icon={GlobeIcon} lead={lead} />
      ) : (
        <DeviceCard name="Browser" icon={GlobeIcon} state={modeLabel("builtin")} />
      )
    ) : (
      <DeviceCard
        name="Browser"
        icon={GlobeIcon}
        state={`${name}’s host can’t show a browser.`}
        sub={info?.browserReason}
        lead={lead}
      />
    )
  else if (through === "browse") {
    const status: BrowseStatus = record?.status ?? "unknown"
    if (status === "ready")
      browser = (
        <DeviceCard
          name="Browser"
          icon={GlobeIcon}
          state="Chrome"
          value="Connected via browse"
          lead={lead}
        />
      )
    else {
      const action: DeviceActionProps | undefined = needsSetup(status)
        ? {
            label: "Ask Hermes to set up",
            onPress: onSetUp,
            learnMore: { href: BROWSE_URL, about: "browse" },
          }
        : undefined
      browser = (
        <DeviceCard
          name="Browser"
          icon={GlobeIcon}
          state={browseLine(status)}
          sub={browseFix(status)}
          action={action}
          lead={lead}
        />
      )
    }
  } else {
    const state = value?.status.state ?? "unknown"
    browser =
      value && state === "ready" ? (
        <DeviceCard
          name="Browser"
          icon={GlobeIcon}
          state="Chrome"
          value="Connected via Kimi WebBridge"
          lead={lead}
        />
      ) : (
        <DeviceCard
          name="Browser"
          icon={GlobeIcon}
          state={daemonLine(state, value?.status.version ?? null)}
          value={value?.url}
          sub="Through Kimi WebBridge"
          lead={lead}
        />
      )
  }

  const bare = chrome && through === "browse" && needsSetup(record?.status ?? "unknown")
  return (
    <div className="m-loaded flex flex-col gap-5">
      {browser}
      {has(PHONE_FEATURE) && (
        <PhoneHere key={`phone:${id}`} name={name} host={host} onOpen={onOpenPhone} />
      )}
      {chrome && through === "browse" && record?.status === "ready" && (
        <OpenTabs
          name={name}
          tabs={record.tabs}
          closing={closing}
          onOpen={(tab) => onOpenBrowserTab(tab.id)}
          onClose={(tab) => void close(tab)}
        />
      )}
      {info && showsBrowser && (
        <BrowserTab name={name} host={host} info={info} has={has} bare={bare} />
      )}
    </div>
  )
}
