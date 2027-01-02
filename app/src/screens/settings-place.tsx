/**
 * Settings: the linked hosts, then how this device looks and is notified.
 * Appearance and Dictation come with the bot's profile and settings; until then the list holds the
 * rows this build has. Every width opens the list as a page of the hub, and each row opens its own
 * page.
 */
import { useLiveQuery } from "dexie-react-hooks"
import {
  ArrowLeftIcon,
  BellIcon,
  BellRingIcon,
  CheckIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ClipboardCheckIcon,
  BookOpenCheckIcon,
  CalendarXIcon,
  FolderXIcon,
  LinkIcon,
  MessageCircleQuestionIcon,
  MessageSquareTextIcon,
  MicIcon,
  PaletteIcon,
  PlusIcon,
  SendIcon,
  ServerIcon,
  SlidersHorizontalIcon,
  TerminalIcon,
  Trash2Icon,
  TrophyIcon,
  UserIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react"
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { AppearanceSettings, SoundSettings } from "@/components/appearance-settings"
import { AccountSettings, SignInSettings } from "@/components/account-settings"
import { CommunitySettings } from "@/components/community-settings"
import { DictationSection } from "@/components/bubble-settings"
import { DeveloperSettings as DeveloperPanel } from "@/components/developer-settings"
import { SpeedTestSettings } from "@/components/speed-test-settings"
import { FloatButton } from "@/components/float-button"
import { SettingsGuides } from "@/components/settings-guides"
import { LayoutPicker } from "@/components/layout-picker"
import { LinkHostForm } from "@/components/link-host-form"
import { ThisMacSettings } from "@/components/this-mac"
import { BackButton } from "@/components/page-frame"
import { SettingsRow, SettingsSection } from "@/components/profile-parts"
import { UpdateChannelRow } from "@/components/update-channel-row"
import { HostDetailPlace } from "@/screens/host-detail-place"
import { Presence } from "@/components/presence"
import { useDevice } from "@/components/responsive"
import { AskOnce, BottomSheet, SheetRow } from "@/components/sheets"
import { hostLabel } from "@/lib/bots"
import { bubbleAvailable } from "@/lib/bubble"
import { isDesktop } from "@/lib/desktop"
import { botHostGroups } from "@/lib/bot-host-groups"
import { db, type Profile } from "@/lib/db"
import { getSettings, saveSettings } from "@/lib/device-settings"
import { tapUnlock } from "@/lib/developer-settings"
import { useAccountSession } from "@/lib/account-session"
import { LEADERBOARD_URL } from "@/lib/community"
import { setLayout, useLayout } from "@/lib/layout-choice"
import { useSyncServer } from "@/lib/link-host-runtime"
import { linkedHostSummaries, type LinkedHostSummary } from "@/lib/linked-hosts"
import { liveLocalModelBridge } from "@/lib/local-model-bridge"
import { openNotificationSettings } from "@/lib/native"
import {
  disablePush,
  enablePush,
  pushAvailable,
  sendTestPush,
  setPushCategory,
  setPushTransport,
  useNtfyTargets,
  usePush,
  usePushFeatures,
  usePushTransport,
} from "@/lib/push"
import type { PushCategory } from "@/lib/push-kinds"
import type { NtfyState, PushTransportId, PushTransportInfo } from "@/lib/push-transport"
import type { SettingsSectionId } from "@/lib/settings-sections"
import { forgetDevice, useSyncState } from "@/lib/sync"
import { tell } from "@/lib/tell"
import { currentTheme, subscribeTheme, themeLabel } from "@/lib/theme"
import { useDeveloperShown } from "@/lib/use-developer-settings"
import { normalizeWebAddress } from "@/lib/host-url"
import { momentWords } from "@/lib/format"
import { useAllProfiles } from "@/lib/shared-records"

/** Appearance's Layout, once there is more than one bot to line up. */
function LayoutSettings() {
  const layout = useLayout()
  const bots = useLiveQuery(() => db.profiles.filter((p) => !p.disabled).count(), [])
  return (bots ?? 0) > 1 ? <LayoutPicker mode={layout} onPick={setLayout} /> : null
}

const DictationTestSettings = lazy(() =>
  import("@/components/dictation-test-settings").then((m) => ({
    default: m.DictationTestSettings,
  })),
)

const TITLES: Record<SettingsSectionId, string> = {
  account: "Account",
  appearance: "Appearance",
  community: "Community",
  developer: "Developer",
  dictation: "Dictation",
  "dictation-test": "Dictation test",
  hosts: "Hosts",
  "notification-categories": "Notification Categories",
  notifications: "Notifications",
  "speed-test": "Speed test",
}

/** What a withheld permission is called, by whose it is; ntfy's is the ntfy app's, not this one's. */
const BLOCKED: Record<PushTransportInfo["permission"], string | undefined> = {
  browser: "Blocked in browser settings",
  phone: "Blocked in system settings",
  none: undefined,
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function hostsLine(hosts: LinkedHostSummary[] | undefined): string {
  if (!hosts) return ""
  if (hosts.length === 0) return "No hosts linked"
  const bots = hosts.reduce((total, host) => total + host.bots.length, 0)
  return `${plural(hosts.length, "host", "hosts")} · ${plural(bots, "bot", "bots")}`
}

type GuideLaunch = { activeBotId?: string; onHostStt?: (botId: string) => void }

/** The rows of Settings, each opening its page: a card on a page. */
export function SettingsList({
  onOpen,
  activeBotId,
  onHostStt,
  bubble = bubbleAvailable() || isDesktop(),
}: GuideLaunch & {
  onOpen: (id: SettingsSectionId, replay?: "ai-dictation") => void
  /** Whether the Dictation row shows: Android's Bubble, or the Mac app's hold to dictate. */
  bubble?: boolean
}) {
  const profiles = useAllProfiles()
  const hosts = useMemo(() => (profiles ? linkedHostSummaries(profiles) : undefined), [profiles])
  const account = useAccountSession()
  const { permission, on } = usePush()
  const { info, offered } = usePushTransport()
  const developer = useDeveloperShown() === true
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, currentTheme)
  const blocked = permission === "denied" && info ? BLOCKED[info.permission] : undefined
  const state = on ? (offered.length > 1 && info ? `On · ${info.title}` : "On") : "Off"
  const accountRows =
    account.status === "signed-in"
      ? [
          {
            id: "account" as const,
            icon: UserIcon,
            title: "Account",
            sub: account.user.email ?? account.user.name ?? "Signed in",
          },
          {
            id: "community" as const,
            icon: TrophyIcon,
            title: "Community",
            sub: undefined,
          },
        ]
      : []
  const deviceRows = [
    {
      id: "hosts" as const,
      icon: ServerIcon,
      title: "Hosts",
      sub: hostsLine(hosts),
    },
    {
      id: "appearance" as const,
      icon: PaletteIcon,
      title: "Appearance",
      sub: themeLabel(theme),
    },
    ...(bubble
      ? [
          {
            id: "dictation" as const,
            icon: MicIcon,
            title: "Dictation",
            sub: undefined,
          },
        ]
      : []),
    ...(pushAvailable() && info
      ? [
          {
            id: "notifications" as const,
            icon: BellIcon,
            title: "Notifications",
            sub: blocked ?? state,
          },
        ]
      : []),
  ]
  const row = (r: (typeof deviceRows)[number] | (typeof accountRows)[number]) => (
    <SettingsRow
      key={r.id}
      icon={r.icon}
      title={r.title}
      sub={r.sub}
      onClick={() => onOpen(r.id)}
    />
  )
  return (
    <div className="flex flex-col gap-6">
      <section aria-label="Settings" className="flex flex-col gap-6">
        <SettingsSection title="This device">
          {deviceRows.map(row)}
          <UpdateChannelRow />
        </SettingsSection>
        {onHostStt && (
          <SettingsGuides
            key={activeBotId ?? "lineup"}
            profiles={profiles}
            activeBotId={activeBotId}
            onHostStt={onHostStt}
            onAIDictation={() => onOpen("dictation", "ai-dictation")}
          />
        )}
        {accountRows.length > 0 && (
          <SettingsSection title="Account">{accountRows.map(row)}</SettingsSection>
        )}
        {account.status === "signed-out" && <SignInSettings />}
      </section>
      {developer && (
        <SettingsSection title="">
          <SettingsRow icon={TerminalIcon} title="Developer" onClick={() => onOpen("developer")} />
        </SettingsSection>
      )}
      <VersionLabel unlocked={developer} />
    </div>
  )
}

/** The build this device runs, at the foot of Settings; five quick taps reveal Developer settings. */
function VersionLabel({ unlocked }: { unlocked: boolean }) {
  const taps = useRef<number[]>([])
  const tap = () => {
    if (unlocked) return
    const next = tapUnlock(taps.current, Date.now())
    taps.current = next.taps
    if (next.unlock) void saveSettings({ developer: true })
  }
  return (
    <button
      type="button"
      onClick={tap}
      data-press="off"
      data-sound="none"
      className="min-h-11 text-center text-xs text-muted-foreground select-none"
    >
      Gots v{__APP_VERSION__}
      <br />
      Built {momentWords(new Date(__BUILD_TIME__))}
    </button>
  )
}

/** Settings as a page of the hub: the list, or one of its pages with the way back to it. */
export function SettingsPage({
  section,
  backTo,
  hostUrl,
  onOpen,
  onOpenHost,
  onBack,
  activeBotId,
  onHostStt,
  replayAI,
  onReplayAIHandled,
}: GuideLaunch & {
  replayAI?: boolean
  onReplayAIHandled?: () => void
  section?: SettingsSectionId
  /** The page the Back control names, from the history entry that opened this one. */
  backTo?: string
  /** The host open under `settings/hosts/<url>`, read from the route so Back and reload stay in step. */
  hostUrl?: string
  onOpen: (id: SettingsSectionId, replay?: "ai-dictation") => void
  onOpenHost?: (url: string) => void
  onBack: () => void
}) {
  const wide = useDevice() !== "phone"
  const developer = useDeveloperShown()
  const account = useAccountSession()
  const profiles = useAllProfiles()
  const hosts = useMemo(() => (profiles ? linkedHostSummaries(profiles) : undefined), [profiles])
  const selectedHost =
    section === "hosts" && hostUrl ? hosts?.find((h) => h.url === hostUrl) : undefined

  // A visit to Developer while the switch is off, or before the settings row has answered, is
  // the Settings list; nothing behind it is drawn or asked for.
  const developerPage =
    section === "developer" || section === "speed-test" || section === "dictation-test"
  if (developerPage && developer === undefined) return null
  if (section === "account" && account.status === "loading") return null
  if (section === "hosts" && hostUrl) {
    if (!hosts) return null
    if (selectedHost) return <HostDetailPlace host={selectedHost} onBack={onBack} />
  }
  // Account is a signed-in page; signed out, its address is the Settings list with the Sign in card.
  const current = developerPage
    ? // Dictation test runs this device's own models, so it is no page where there are none.
      developer && (section !== "dictation-test" || liveLocalModelBridge.available())
      ? section
      : undefined
    : section === "account" && account.status !== "signed-in"
      ? undefined
      : section
  return (
    <div className="mx-auto flex w-full max-w-[600px] flex-col gap-6 pb-8">
      <div className="flex min-h-14 items-center gap-2">
        {wide ? (
          <BackButton to={backTo} onClick={onBack} />
        ) : (
          <FloatButton aria-label="Back" onClick={onBack}>
            <ArrowLeftIcon />
          </FloatButton>
        )}
        <h1 className="min-w-0 flex-1 truncate px-1 text-[26px] leading-tight font-semibold tracking-tight">
          {current ? TITLES[current] : "Settings"}
        </h1>
        {current === "community" && account.status === "signed-in" && (
          <a
            href={LEADERBOARD_URL}
            target="_blank"
            rel="noreferrer"
            aria-label="Open the leaderboard"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-1 ring-border hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <LinkIcon className="size-4.5" aria-hidden />
          </a>
        )}
      </div>
      {current === "account" ? (
        <AccountSettings />
      ) : current === "community" ? (
        <CommunitySettings />
      ) : current === "dictation" ? (
        <DictationEntry replay={replayAI} onHandled={onReplayAIHandled} />
      ) : current === "notification-categories" ? (
        <NotificationCategories />
      ) : current === "notifications" ? (
        <NotificationsSettings onOpen={onOpen} />
      ) : current === "hosts" ? (
        <HostsSettings onSelectHost={onOpenHost} />
      ) : current === "appearance" ? (
        <>
          <AppearanceSettings />
          <LayoutSettings />
          <SoundSettings />
        </>
      ) : current === "developer" ? (
        <DeveloperPage onOpen={onOpen} />
      ) : current === "speed-test" ? (
        <SpeedTestSettings />
      ) : current === "dictation-test" ? (
        <Suspense fallback={null}>
          <DictationTestSettings />
        </Suspense>
      ) : (
        <SettingsList onOpen={onOpen} activeBotId={activeBotId} onHostStt={onHostStt} />
      )}
    </div>
  )
}

/** Capture the replay intent for this visit, then remove it from the history
 * entry so ordinary Settings visits, refresh and Forward don't relaunch it. */
function DictationEntry({ replay, onHandled }: { replay?: boolean; onHandled?: () => void }) {
  const [requested] = useState(replay === true)
  useEffect(() => {
    if (replay) onHandled?.()
  }, [replay, onHandled])
  return <DictationSection replay={requested} />
}

/** The Developer page's stored settings, drawn by the presentational panel. */
function DeveloperPage({ onOpen }: { onOpen: (id: SettingsSectionId) => void }) {
  const settings = useLiveQuery(getSettings, [])
  return (
    <DeveloperPanel
      settings={settings}
      onSpeedTest={() => onOpen("speed-test")}
      onDictationTest={
        liveLocalModelBridge.available() ? () => onOpen("dictation-test") : undefined
      }
      onWorkflows={(on) => void saveSettings({ workflows: on })}
      onSmartCleanup={(on) => void saveSettings({ smartCleanup: on })}
      smartEngines={liveLocalModelBridge.available()}
      onSmartEngine={(engine) => void saveSettings({ smartEngine: engine })}
      onComposerModelPicker={(on) => void saveSettings({ composerModelPicker: on })}
      onOpenaiAnthropicAgents={(on) => void saveSettings({ openaiAnthropicAgents: on })}
      onKimiWebBridge={(on) => void saveSettings({ kimiWebBridge: on })}
    />
  )
}

function HostsSettings({ onSelectHost }: { onSelectHost?: (url: string) => void }) {
  const server = useSyncServer()
  const sync = useSyncState()
  const profiles = useAllProfiles()
  const hosts = useMemo(() => (profiles ? linkedHostSummaries(profiles) : undefined), [profiles])
  const [adding, setAdding] = useState(false)
  const [ask, setAsk] = useState(false)
  const serverUrl = server ? normalizeWebAddress(server.url) : undefined
  return (
    <>
      <SettingsSection title="Linked hosts" note={sync.error}>
        {!hosts ? (
          <p className="m-0 px-4 py-4 text-sm text-muted-foreground">Reading hosts…</p>
        ) : (
          <>
            {hosts.length === 0 ? (
              <p className="m-0 px-4 py-4 text-sm text-muted-foreground">No hosts linked yet.</p>
            ) : (
              hosts.map((host) => (
                <HostRow
                  key={host.url}
                  host={host}
                  syncServer={host.url === serverUrl}
                  onClick={() => onSelectHost?.(host.url)}
                />
              ))
            )}
            {adding ? (
              <div className="flex flex-col gap-2.5 p-4">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[13px] font-semibold text-muted-foreground">
                    Link another host
                  </span>
                  <button
                    type="button"
                    onClick={() => setAdding(false)}
                    className="h-8 rounded-full px-3 text-[13px] font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
                  >
                    Cancel
                  </button>
                </div>
                <LinkHostForm onLinked={() => setAdding(false)} />
              </div>
            ) : (
              <SettingsRow
                icon={PlusIcon}
                title="Link a host"
                sub="Enter its address"
                onClick={() => setAdding(true)}
              />
            )}
          </>
        )}
      </SettingsSection>
      {isDesktop() && <ThisMacSettings />}
      <SettingsSection title="This device">
        <SettingsRow
          icon={Trash2Icon}
          title="Forget this device"
          danger
          onClick={() => setAsk(true)}
        />
      </SettingsSection>
      <Presence>
        {ask && (
          <AskOnce
            title="Forget this device?"
            body="Removes your bots, threads and settings from this device. Your host keeps them."
            yes="Forget"
            no="Cancel"
            onYes={() => {
              setAsk(false)
              void forgetDevice()
            }}
            onNo={() => setAsk(false)}
          />
        )}
      </Presence>
    </>
  )
}

function HostRow({
  host,
  syncServer,
  onClick,
}: {
  host: LinkedHostSummary
  syncServer: boolean
  onClick?: () => void
}) {
  const label = hostLabel(`${host.url}/v1`)
  const on = host.bots.filter((bot) => !bot.disabled).length
  const count =
    on === host.bots.length
      ? plural(host.bots.length, "bot", "bots")
      : `${on} of ${plural(host.bots.length, "bot", "bots")} on`
  return (
    <button
      type="button"
      onClick={onClick}
      data-host={host.url}
      data-sync-server={syncServer ? "true" : undefined}
      className="flex min-h-[64px] w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-accent"
    >
      <span
        className={`inline-flex size-9 shrink-0 items-center justify-center rounded-xl ${
          syncServer ? "bg-(--hub-soft) text-(--hub-fg)" : "bg-muted text-muted-foreground"
        }`}
      >
        <ServerIcon className="size-4.5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-semibold">{label}</span>
        <span className="block truncate text-[13px] text-muted-foreground">
          {host.url.replace(/^https?:\/\//, "")} · {count}
        </span>
      </span>
      {syncServer && (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-(--hub-soft) px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-(--hub-fg)">
          <CheckIcon className="size-3.5" aria-hidden />
          Sync server
        </span>
      )}
    </button>
  )
}

/** Says why a step didn't go through, in its own words where it has some. */
function said(error: unknown, fallback: string) {
  const words = error instanceof Error ? error.message.trim() : ""
  tell.error(words || fallback)
}

/**
 * The switch, how notices are delivered, and the Notification Categories row. That row is shown on
 * every transport, even while notifications are off: Firebase opens the phone's own settings (where
 * notifications can be turned back on); ntfy and the web open the app's grouped categories page.
 */
function NotificationsSettings({ onOpen }: { onOpen: (id: SettingsSectionId) => void }) {
  const { on } = usePush()
  const { id, info, offered, ready, canChoose } = usePushTransport()
  if (!pushAvailable() || !ready || !info) return null
  return (
    <>
      <SettingsSection title="This device">
        <NotificationsSwitch transport={info} />
        {canChoose && <DeliveryRow transport={info} offered={offered} />}
        <NotificationCategoriesRow
          system={info.categories === "system"}
          onOpen={() => onOpen("notification-categories")}
        />
        {id === "firebase" && <TestRow on={on} />}
      </SettingsSection>
      {id === "ntfy" && on && <NtfyBots />}
    </>
  )
}

function NotificationsSwitch({ transport }: { transport: PushTransportInfo }) {
  const { permission, on } = usePush()
  const [busy, setBusy] = useState(false)
  const blocked = BLOCKED[transport.permission]
  const toggle = async (checked: boolean) => {
    setBusy(true)
    try {
      if (!checked) await disablePush()
      else if ((await enablePush()) === "denied")
        tell.error(
          transport.permission === "phone"
            ? "Notifications are blocked in system settings"
            : "Notifications are blocked in your browser",
        )
    } catch (error) {
      said(error, checked ? "Couldn't turn on notifications" : "Couldn't turn off notifications")
    }
    setBusy(false)
  }
  return (
    <SettingsRow
      icon={BellIcon}
      title="Notifications"
      sub={permission === "denied" && blocked ? blocked : "When a thread needs you or finishes"}
      checked={on}
      disabled={busy}
      onCheckedChange={(checked) => void toggle(checked)}
    />
  )
}

/** How this phone is notified, where the build offers a choice: the value, and a sheet to pick. */
function DeliveryRow({
  transport,
  offered,
}: {
  transport: PushTransportInfo
  offered: PushTransportInfo[]
}) {
  const [open, setOpen] = useState(false)
  const pick = (id: PushTransportId) => {
    setOpen(false)
    setPushTransport(id).catch((error: unknown) => said(error, "Couldn't change that"))
  }
  return (
    <>
      <SettingsRow
        icon={SendIcon}
        title="Delivery"
        value={transport.title}
        onClick={() => setOpen(true)}
      />
      <Presence>
        {open && (
          <BottomSheet label="Delivery" onClose={() => setOpen(false)}>
            <p className="px-2 pb-1 text-sm font-semibold">Delivery</p>
            {offered.map((one) => (
              <SheetRow
                key={one.id}
                icon={one.id === "ntfy" ? SendIcon : BellIcon}
                title={one.title}
                sub={one.detail}
                end={
                  one.id === transport.id ? (
                    <CheckIcon aria-label="Chosen" className="size-5 text-(--hub-fg)" />
                  ) : undefined
                }
                onClick={() => pick(one.id)}
              />
            ))}
          </BottomSheet>
        )}
      </Presence>
    </>
  )
}

/**
 * Firebase: the phone's own screen for this app, where each kind of notice is a channel. Every
 * other transport opens the app's own Notification Categories page, grouped by feature.
 */
function NotificationCategoriesRow({ system, onOpen }: { system: boolean; onOpen: () => void }) {
  const open = async () => {
    if (!system) return onOpen()
    try {
      const words = await openNotificationSettings()
      if (words) tell.error(words)
    } catch (error) {
      said(error, "Couldn't open notification settings")
    }
  }
  return (
    <SettingsRow
      icon={SlidersHorizontalIcon}
      title="Notification Categories"
      sub={system ? "In your phone's settings" : undefined}
      onClick={() => void open()}
    />
  )
}

/** The registry's own send, so Firebase's alone; the toast is the only sign it went. */
function TestRow({ on }: { on: boolean }) {
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    try {
      await sendTestPush()
      tell("Test notification sent", "success")
    } catch (error) {
      said(error, "Couldn't send the test notification")
    }
    setBusy(false)
  }
  return (
    <SettingsRow
      icon={BellRingIcon}
      title="Send a test notification"
      sub={on ? undefined : "Turn on Notifications first"}
      disabled={!on || busy}
      onClick={() => void send()}
    />
  )
}

/**
 * ntfy is each bot's own target, held by its host: whether each one publishes to this phone, by the
 * host's word that this phone joined. Shown while notifications are on, grouped under one card per
 * host where more than one host serves bots and one "Bots on ntfy" card where one does.
 */
export function NtfyBots() {
  const targets = useNtfyTargets()
  if (!targets.length) return null
  const states = new Map(targets.map(({ bot, state }) => [bot.id, state]))
  const groups = botHostGroups(targets.map(({ bot }) => bot))
  const rows = (bots: Profile[]) =>
    bots.map((bot) => (
      <SettingsRow
        key={bot.id}
        icon={SendIcon}
        title={bot.name}
        sub={ntfyLine(states.get(bot.id))}
      />
    ))
  if (groups.length === 1)
    return <SettingsSection title="Bots on ntfy">{rows(groups[0].bots)}</SettingsSection>
  return (
    <>
      {groups.map((group) => (
        <SettingsSection key={group.host} title={group.host}>
          {rows(group.bots)}
        </SettingsSection>
      ))}
    </>
  )
}

function ntfyLine(state: NtfyState | null | undefined) {
  if (state === undefined) return "Checking…"
  if (state === null) return "Couldn't check"
  if (!state.configured) return "No target set"
  return state.joined ? "On" : "Not on this phone"
}

const CATEGORY_ICONS: Record<PushCategory, LucideIcon> = {
  chat_input: MessageCircleQuestionIcon,
  chat_run_failed: CircleAlertIcon,
  chat_run_done: CircleCheckIcon,
  code_input: MessageCircleQuestionIcon,
  code_run_failed: CircleAlertIcon,
  code_run_done: CircleCheckIcon,
  code_setup_failed: FolderXIcon,
  routine_failed: CalendarXIcon,
  routine_message: MessageSquareTextIcon,
  research_input: ClipboardCheckIcon,
  research_done: BookOpenCheckIcon,
  research_failed: CircleAlertIcon,
  meeting_done: CircleCheckIcon,
  meeting_failed: CircleAlertIcon,
  room_input: UsersIcon,
}

/**
 * The app's own version of Android's Notification Categories screen, where the transport has no
 * channels: every feature group, each with its category rows and their setting toggles.
 */
export function NotificationCategories() {
  const features = usePushFeatures()
  const change = (task: Promise<unknown>) =>
    task.catch((error: unknown) => said(error, "Couldn't change that"))
  return (
    <div className="m-loaded flex flex-col gap-5">
      {features.map((feature) => (
        <SettingsSection
          key={feature.id}
          title={feature.id === "chats" ? "Threads" : feature.title}
          aside={`${feature.on} of ${feature.categories.length} on`}
        >
          {feature.categories.map((category) => (
            <SettingsRow
              key={category.id}
              icon={CATEGORY_ICONS[category.id]}
              title={category.title}
              checked={category.checked}
              onCheckedChange={(checked) => void change(setPushCategory(category.id, checked))}
            />
          ))}
        </SettingsSection>
      ))}
    </div>
  )
}
