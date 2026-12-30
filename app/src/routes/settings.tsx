import { ConfirmDestructive } from "@/components/confirm-destructive"
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { useTheme } from "next-themes"
import { Navigate, useParams } from "react-router"
import {
  ActivityIcon,
  BugIcon,
  AudioLinesIcon,
  BellIcon,
  BellRingIcon,
  BookOpenCheckIcon,
  BrainIcon,
  CalendarXIcon,
  ClipboardCheckIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CodeXmlIcon,
  FolderXIcon,
  MessageCircleQuestionIcon,
  SlidersHorizontalIcon,
  TerminalIcon,
  DatabaseIcon,
  EyeOffIcon,
  LayoutListIcon,
  MessagesSquareIcon,
  MessageSquareTextIcon,
  MoonStarIcon,
  PaletteIcon,
  RotateCcwClockIcon,
  ServerIcon,
  SmartphoneIcon,
  TrophyIcon,
  TelescopeIcon,
  TimerIcon,
  TypeIcon,
  UserIcon,
  UsersIcon,
  WatchIcon,
  type LucideIcon,
} from "lucide-react"

import { AccountPicture } from "@/components/account-picture"
import { AccountSettings } from "@/components/account-settings"
import { BackButton } from "@/components/back-button"
import { CommunitySettings } from "@/components/community-settings"
import { BotSettingsList, BotSettingsPage } from "@/components/bot-settings"
import { botName, botsByName, byBotName } from "@/lib/bot-name"
import { hostGroups } from "@/lib/host-peers-pure"
import { afkShown } from "@/lib/afk-mode"
import { typingShown } from "@/lib/typing-animation"
import { hidesListScreens } from "@/lib/list-screens"
import type { BotSub } from "@/lib/bot-subs"
import {
  ADVANCED_SEGMENT,
  botPageOf,
  botPath,
  hostSegment,
  botTabOf,
  botTabPath,
  botMainPath,
  isCapability,
  pageBack,
  profileTabOf,
  type BotPage,
  type ProfileTab,
} from "@/lib/bot-tabs"
import { botSubject, botSubOf, botSubPath } from "@/lib/bot-subs"
import { CharmDebugScreen } from "@/components/charm-debug"
import { CharmUpdateScreen } from "@/components/charm-update"
import { NetworkLogScreen } from "@/components/network-log"
import { Gated } from "@/components/gated"
import { DeveloperOnly } from "@/components/developer-only"
import { Bot } from "@/components/bot"
import { BotHostGroups } from "@/components/bot-host-groups"
import { BotProfile } from "@/components/bot-profile"
import { AppearanceSettings } from "@/components/settings/appearance"
import { CharmSettings } from "@/components/settings/charm"
import { DictationSettings } from "@/components/settings/dictation"
import { HostMenu, HostSettings, HostsGroup } from "@/components/settings/hosts"
import { GenUISwitch, MeetingsSwitch } from "@/components/settings/lab-rows"
import { ModelTimeoutRow } from "@/components/settings/model-timeout"
import {
  ActionRow,
  Group,
  LinkRow,
  PickList,
  PickSurface,
  RowText,
  SheetRow,
  SwitchRow,
  ValueRow,
  rowClass,
  Screen,
  useLeaveGuard,
  useScreenRefusal,
} from "@/components/settings-chrome"
import { SidebarButton } from "@/components/chat/chat-header"
import { DeviceStateSheet } from "@/components/device-state"
import { FeedbackSheet } from "@/components/feedback"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  DEFAULT_SETTINGS,
  clearAllData,
  db,
  getSettings,
  listProfiles,
  saveSettings,
  type Profile,
  type Settings,
} from "@/lib/db"
import { wordsLabel } from "@/lib/dictation-log"
import { useDictationTotals } from "@/lib/dictations"
import { sendTestAlert, useCharmEnabled, usePairedCharm, type TestAlertReason } from "@/lib/charm"
import { CHARM, charmSubtitle } from "@/lib/charm-words"
import { useLarge } from "@/lib/media"
import { openNotificationSettings, setBackGuard, siteUrl } from "@/lib/native"
import { useListScroll } from "@/lib/list-scroll"
import { useNav } from "@/lib/nav"
import {
  disablePush,
  enablePush,
  pushAvailable,
  sendTestPush,
  setPushCategory,
  setPushFeature,
  setPushTransport,
  usePush,
  usePushFeatures,
  useNtfyTargets,
  usePushTransport,
} from "@/lib/push"
import type { NtfyState, PushTransportId, PushTransportInfo } from "@/lib/push-transport"
import type { PushCategory, PushFeature } from "@/lib/push-kinds"
import { AppWords } from "@/lib/refusal"
import { tell } from "@/lib/tell"
import { themeLabel } from "@/lib/theme"
import { forgetLocalKey, useSyncState } from "@/lib/sync"
import { cn } from "@/lib/utils"
import { spoken } from "@/lib/words"
import { APP_VERSION } from "@/lib/version"

/** What both the notification row and the screen it opens are called: one name, two places. */
export const NOTIFICATIONS = "Notifications"

/** The row that opens the phone's own screen, where a Firebase phone switches its channels. */
export const SYSTEM_NOTIFICATION_SETTINGS = "Android notification settings"

/** The sections of the menu, by the URL segment that opens each, with the title its screen carries. */
const SECTIONS: Record<string, { title: string; render: () => ReactNode }> = {
  account: { title: "Account", render: () => <AccountSettings /> },
  appearance: { title: "Appearance", render: () => <AppearanceSettings /> },
  dictation: { title: "AI Dictation", render: () => <DictationSettings /> },
  charm: { title: CHARM, render: () => charmOnly(<CharmSettings />) },
  "charm-firmware": { title: "Firmware update", render: () => charmOnly(<CharmUpdateScreen />) },
  community: { title: "Community", render: () => <CommunitySettings /> },
  notifications: { title: NOTIFICATIONS, render: () => <NotificationsSettings /> },
  data: { title: "Local data", render: () => <DataSettings /> },
  developer: { title: "Developer", render: () => developerOnly(<DeveloperSettings />) },
  network: { title: "Network log", render: () => developerOnly(<NetworkLogScreen />) },
  "debug-charm": {
    title: "Debug Charm",
    render: () => developerOnly(charmOnly(<CharmDebugScreen />)),
  },
}

/** A section behind Developer's switch: Developer itself, and what it holds. */
const developerOnly = (section: ReactNode) => <DeveloperOnly>{section}</DeveloperOnly>

/**
 * A section that is the charm's own — its settings, its firmware, its log — drawn only where
 * Developer Settings' Charm switch is on. The menu's row is absent with it, so this decides the
 * address a reader typed or a bookmark kept: it lands on the settings menu, as a developer's section
 * does with Developer's switch off.
 */
const charmOnly = (section: ReactNode) => <CharmOnly>{section}</CharmOnly>

function CharmOnly({ children }: { children: ReactNode }) {
  return (
    <Gated open={useCharmEnabled()} to="/settings">
      {children}
    </Gated>
  )
}

/** Which section the menu shows as open, and whether picking one swaps it in place. */
const MenuContext = createContext<{ active?: string; replace: boolean }>({ replace: false })

/**
 * Settings: a menu whose rows each open a section. Up to tablet width the menu and a section are
 * separate screens; wider, they sit side by side, with the first section open by default.
 *
 * A bot's settings are no longer a row of it: a bot is entered from its **Main** chat's header, and
 * its page still stands at `/settings/bots/<botId>` for the reader who typed or kept that address.
 */
export function SettingsPage() {
  const { section, botId: segment, tab, sub, leaf } = useParams()
  // The second segment names a bot under `bots` and a host under `hosts`; nothing reads it as both.
  const botId = section === "hosts" ? undefined : segment
  const hostKey = section === "hosts" ? segment : undefined
  const large = useLarge()
  const { up, back } = useNav()
  const { account } = useSyncState()
  // A bot's page and a host's need the device's bots here, so the read runs only where an address names
  // one; the menu's hosts group reads them for itself (ADR 0213, ADR 0248).
  const profiles = useLiveQuery(() => (segment ? listProfiles() : undefined), [segment])
  // A bare `/settings/bots` is the menu, as it was when the bots stood on it.
  const screen = section === "bots" && !botId ? undefined : section
  const separate = !large && Boolean(screen)
  const bot = botId ? profiles?.find((p) => p.id === botId) : undefined
  // The bot's own screens are titled with the name its host gave it, as its profile is (ADR 0253):
  // a list of bots says which host each answers at, and a screen about one bot is not a list.
  // One reading of the URL's third segment, so nothing downstream narrows it again with a cast.
  const botTab = botTabOf(tab)
  // The bot's settings pages are `Advanced`'s, listed under a segment of their own — a segment that
  // names no page, since the list is no page of the host's.
  const advanced = tab === ADVANCED_SEGMENT
  // The bot's profile: its own address is its first tab, so a bot with no third segment opens on its
  // threads rather than on a list of its attributes.
  // A bot's own page is its profile, so the page's own sub-screens — its files, its providers, and how
  // it connects — are the profile's, drawn under its fifth tab. The `bot` segment itself is
  // `Advanced`'s page for what the bot runs and how it connects; under it, only a detail (a file, a
  // provider) is the profile's, since it is read as the document or the screen it is rather than as a
  // field of a page. The leaf is read here because a provider's screen is one of a list's items.
  const ownSub = tab === "bot" && sub ? botSubOf("bot", sub, leaf) : undefined
  const profileTab =
    tab === "bot"
      ? ownSub?.kind === "detail"
        ? "profile"
        : undefined
      : tab
        ? profileTabOf(tab)
        : botId
          ? "threads"
          : undefined
  const page = botTab ? botPageOf(botTab) : undefined
  // A page's sub-screen: the row's edit or the list it drills into, named by the fourth segment —
  // and, where that segment names a list, the item behind it by the fifth.
  const botSub = botTab && sub ? botSubOf(botTab, sub, leaf) : undefined
  // A screen sits under the one that opened it: a section under the Settings menu on a phone, and a
  // bot's list under whatever opened it — from `lg` the list takes the menu's pane and is a step in
  // as well. A page's own entry is its list's on a phone only: at that width the list's rows
  // `replace` it into the list's entry, which is on screen beside it.
  const botScreen = section === "bots" && Boolean(botId)
  useEffect(() => {
    // A bot's own page on a phone publishes the guard itself — it is the screen that can ask about
    // unsaved changes — so this one would only compete with it.
    if (separate && botScreen && botTab) return
    // The menu itself is a screen a chat can open, and from `lg` so is a section; each steps back to
    // whatever opened it, and the drawer's own menu — the first entry — leaves the press to the app.
    if (!separate && !botScreen) return setBackGuard(back())
    // A bot's profile is a step off its chat, so the system's back returns to that chat — the address
    // a bot's own entry lands, which is what the profile was opened over.
    const parent = botSub
      ? botTabPath(botId!, botTab!)
      : profileTab && botId
        ? botMainPath(botId)
        : botId && botTab
          ? isCapability(botTab)
            ? pageBack(botId, botTab)
            : botPath(botId)
          : "/settings"
    return setBackGuard(() => {
      up(parent)
      return true
    })
  }, [separate, botScreen, up, back, section, botId, botTab, botSub, profileTab])

  // A host's page: the hosts group's rows open it, by the host's key (ADR 0248).
  if (section === "hosts") {
    if (!hostKey || tab) return <Navigate to="/settings" replace />
    if (profiles === undefined) return null
    const group = hostGroups(profiles).find((g) => g.key === hostKey)
    if (!group) return <Navigate to="/settings" replace />
    const subject = `host:${group.key}`
    // A host deleted here is gone from the menu behind it, so the page it opened returns there.
    const action = <HostMenu group={group} onDeleted={() => up("/settings")} />
    return large ? (
      <MenuBeside active={hostSegment(group.key)}>
        <Screen
          key={group.key}
          subject={subject}
          title={group.label}
          action={action}
          className={PANE_IN}
        >
          <HostSettings group={group} />
        </Screen>
      </MenuBeside>
    ) : (
      <Screen
        subject={subject}
        title={group.label}
        leading={<BackButton label="Back" onClick={() => up("/settings")} />}
        action={action}
      >
        <HostSettings group={group} />
      </Screen>
    )
  }
  if (section && section !== "bots" && !SECTIONS[section])
    return <Navigate to="/settings" replace />
  // The bot pages: a hand-typed segment naming one this screen doesn't have lands on the bot's own
  // list, and one asked for on anything but a bot lands on the section without it.
  if (tab && !botTab && !advanced && !profileTab)
    return <Navigate to={botId ? botPath(botId) : "/settings"} replace />
  if (tab && (section !== "bots" || !botId)) return <Navigate to="/settings" replace />
  // A segment that named a page before the list: the page that took its place, in its entry.
  if (botId && botTab && tab !== botTab) return <Navigate to={botTabPath(botId, botTab)} replace />
  // A fourth segment that names nothing on this page is the page itself, in its own entry.
  if (sub && botTab && !botSub) return <Navigate to={botTabPath(botId!, botTab)} replace />
  // A fifth segment on a page that lists no items addresses the page itself.
  if (leaf && botSub && !botSub.item)
    return <Navigate to={botSubPath(botId!, botTab!, botSub.id)} replace />
  if (sub && !botTab) return <Navigate to={botId ? botPath(botId) : "/settings"} replace />
  // A botId that isn't one of this device's bots is the menu, and nothing of a bot's screen.
  if (botScreen && !bot) return profiles === undefined ? null : <Navigate to="/settings" replace />

  if (!large) {
    if (botScreen) {
      if (!bot) return null
      if (profileTab) return <BotProfileScreen profile={bot} tab={profileTab} sub={botSub} />
      if (page) return <BotPageScreen profile={bot} page={page} sub={botSub} />
      return <BotListScreen profile={bot} label={botName(bot)} />
    }
    return screen ? <SectionScreen section={screen} /> : <MenuScreen />
  }

  // The profile is one column whatever the window, so on a laptop it stands in a lane of its own
  // rather than stretched across the pane.
  if (profileTab && botScreen) {
    if (!bot) return null
    return (
      <div className="flex min-h-0 flex-1 justify-center">
        <BotProfileScreen
          profile={bot}
          tab={profileTab}
          sub={botSub}
          className="w-103 flex-none border-x"
        />
      </div>
    )
  }

  // A bot's settings is two panes of its own: the list where the menu was, the page beside it.
  // A capability page is the profile's, so it stands alone in the profile's lane rather than beside
  // the Advanced list, which never lists it, and steps back onto the profile.
  if (botScreen) {
    if (!bot) return null
    const solo = isCapability(botTab)
    const detail = botSub?.kind === "detail"
    return (
      <div className={cn("flex min-h-0 flex-1", solo && "justify-center")}>
        {!solo && (
          <Screen
            title={botName(bot)}
            className="w-90 flex-none border-r min-[1200px]:w-103"
            leading={<BackButton label="Back" onClick={() => up("/settings")} />}
          >
            <BotSettingsList profile={bot} replace />
          </Screen>
        )}
        <Screen
          key={botTab ?? "bot"}
          // The pane is about this bot's page, and a refusal is about the thing that was written: the
          // next bot, or the next page, carries none of the last one's.
          subject={botSubject(bot.id, botTab ?? "bot", botSub?.id)}
          // The pane is titled by the sub only where the sub is the pane: an edit rides over the page
          // as a card and names itself there, so the page's own title still heads the pane.
          title={
            (botSub?.kind === "detail" ? botSub.title : undefined) ??
            page?.title ??
            botPageOf("general").title
          }
          leading={
            botTab && (solo || botSub) ? (
              <PaneBack to={pageBack(bot.id, botTab, solo ? detail : true)} />
            ) : undefined
          }
          className={cn(
            "duration-200 ease-out motion-safe:animate-in motion-safe:fade-in-0",
            solo && "w-103 flex-none border-x",
          )}
        >
          <BotSettingsPage profile={bot} tab={botTab} sub={botSub} />
        </Screen>
      </div>
    )
  }

  const open =
    screen ??
    (account.status === "signed-in" || account.status === "signed-out" ? "account" : "appearance")
  return (
    <MenuBeside active={open}>
      <Screen key={open} title={SECTIONS[open].title} className={PANE_IN}>
        {SECTIONS[open].render()}
      </Screen>
    </MenuBeside>
  )
}

/** How the pane beside the menu arrives when the section or host in it changes. */
const PANE_IN = "duration-200 ease-out motion-safe:animate-in motion-safe:fade-in-0"

/** From `lg`, the menu in its own pane with a screen beside it, the row of `active` marked open. */
function MenuBeside({ active, children }: { active: string; children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1">
      <MenuContext.Provider value={{ active, replace: true }}>
        <MenuScreen className="w-90 flex-none border-r min-[1200px]:w-103" />
      </MenuContext.Provider>
      {children}
    </div>
  )
}

/** A bot's settings as pushed screens: the list, and a page over it. */
function BotListScreen({ profile, label }: { profile: Profile; label: string }) {
  const { up } = useNav()
  return (
    <Screen
      title={label}
      subject={profile.id}
      leading={<BackButton label="Back" onClick={() => up("/settings")} />}
    >
      <BotSettingsList profile={profile} />
    </Screen>
  )
}

/** A bot's profile as a pushed screen: its close returns to the chat it was opened over. */
function BotProfileScreen({
  profile,
  tab,
  sub,
  className,
}: {
  profile: Profile
  tab: ProfileTab
  sub?: BotSub
  className?: string
}) {
  const { up } = useNav()
  const leave = () => up(botMainPath(profile.id))
  // A file holding changes asks before its back throws them away — the header's back and the
  // system's own (Android's gesture) alike, since both leave the same screen.
  const guard = useLeaveGuard(leave)
  useEffect(
    () =>
      setBackGuard(() => {
        guard.back()
        return true
      }),
    [guard.back],
  )
  return (
    <>
      <BotProfile
        profile={profile}
        tab={tab}
        sub={sub}
        onClose={guard.back}
        className={className}
      />
      {guard.dialog}
    </>
  )
}

/** One page of a bot's settings, or one of its sub-screens, under the list that opened it. */
function BotPageScreen({ profile, page, sub }: { profile: Profile; page: BotPage; sub?: BotSub }) {
  const { up } = useNav()
  // A page's own step back is the list of pages it was opened from: `Advanced`, or the profile for a
  // capability; a sub-screen's is its page.
  const back = pageBack(profile.id, page.segment, Boolean(sub))
  // An edit holding changes asks before its back throws them away — the header's back and the
  // system's own (Android's gesture) alike, since both leave the same screen.
  const guard = useLeaveGuard(() => up(back))
  // The screen's own guard answers the system's back: it either leaves or asks, and either way the
  // press is handled here.
  useEffect(
    () =>
      setBackGuard(() => {
        guard.back()
        return true
      }),
    [guard.back],
  )
  return (
    <Screen
      title={sub?.title ?? page.title}
      subject={botSubject(profile.id, page.segment, sub?.id)}
      leading={<BackButton label="Back" onClick={guard.back} />}
    >
      <BotSettingsPage profile={profile} tab={page.segment} sub={sub} />
      {guard.dialog}
    </Screen>
  )
}

/** The pane's own back: it leaves the sub-screen, and asks first where an edit holds changes. */
function PaneBack({ to }: { to: string }) {
  const { up } = useNav()
  const guard = useLeaveGuard(() => up(to))
  return (
    <>
      <BackButton label="Back" onClick={guard.back} />
      {guard.dialog}
    </>
  )
}

function MenuScreen({ className }: { className?: string }) {
  const settings = useLiveQuery(
    async () => ({ ...DEFAULT_SETTINGS, ...(await db.settings.get("settings")) }),
    [],
  )
  const { theme } = useTheme()
  // The menu is a list the reader drills into, so a section pressed from it leaves it where it was
  // (ADR 0257).
  const scroller = useListScroll("settings")

  return (
    <Screen
      title="Settings"
      className={className}
      scroller={scroller}
      leading={<SidebarButton className="md:hidden" />}
    >
      <AccountRow />
      <HostsGroup
        row={(group, subtitle) => (
          <Row
            key={group.key}
            to={hostSegment(group.key)}
            icon={ServerIcon}
            title={group.label}
            subtitle={subtitle}
          />
        )}
      />
      <Group>
        <Row to="appearance" icon={PaletteIcon} title="Appearance" subtitle={themeLabel(theme)} />
        <DictationRow />
        <NotificationsRow />
        <CharmRow />
      </Group>
      <Group>
        <CommunityRow />
      </Group>
      <Group>
        <Row to="data" icon={DatabaseIcon} title="Local data" />
        <FeedbackRow />
        {settings?.developer && <Row to="developer" icon={TerminalIcon} title="Developer" />}
      </Group>
      <VersionLabel developer={Boolean(settings?.developer)} />
    </Screen>
  )
}

/**
 * The one notification entry: whether they are on, and by which transport where this build offers
 * more than one. Everything about them — the switch, the transport and the types — is behind it.
 */
export function NotificationsRow() {
  const { permission, on } = usePush()
  const { info, offered } = usePushTransport()
  if (!pushAvailable() || !info) return null
  const blocked = permission === "denied" ? BLOCKED[info.permission] : undefined
  const state = on ? (offered.length > 1 ? `On · ${info.title}` : "On") : "Off"
  return (
    <Row to="notifications" icon={BellIcon} title={NOTIFICATIONS} subtitle={blocked ?? state} />
  )
}

/** What a withheld permission is called, by whose it is; ntfy's is the ntfy app's, not ours. */
const BLOCKED: Record<PushTransportInfo["permission"], string | undefined> = {
  browser: "Blocked in browser settings",
  phone: "Blocked in system settings",
  none: undefined,
}

function CommunityRow() {
  const { account } = useSyncState()
  if (account.status !== "signed-in") return null
  return <Row to="community" icon={TrophyIcon} title="Community" />
}

/**
 * The Notifications screen: the switch, how they are delivered, and their types. The transport is
 * asked what it can do rather than the platform: one whose categories are the phone's channels gets
 * the row that opens the phone's own settings — shown while notifications are off too, since that
 * screen is where they are turned back on — and one with no channels gets the app's own list.
 */
export function NotificationsSettings() {
  const { on } = usePush()
  const { id, info, offered, ready } = usePushTransport()
  if (!pushAvailable() || !ready || !info) return null
  return (
    <>
      <Group>
        <NotificationsSwitch transport={info} />
      </Group>
      <Group>
        {offered.length > 1 && <TransportRow transport={info} offered={offered} />}
        {info.categories === "system" && <SystemNotificationSettingsRow />}
      </Group>
      {id === "ntfy" && <NtfyBots />}
      {info.categories === "app" && on && <NotificationTypes />}
    </>
  )
}

function NotificationsSwitch({ transport }: { transport: PushTransportInfo }) {
  const { permission, on } = usePush()
  const [busy, setBusy] = useState(false)
  const refusal = useScreenRefusal()
  const blocked = BLOCKED[transport.permission]
  const toggle = async (checked: boolean) => {
    setBusy(true)
    await refusal.write("turn on notifications", async () => {
      if (!checked) return await disablePush()
      // A permission the platform holds back is the row's own answer, in the app's words: said in
      // passing, since the host wrote none of it.
      if ((await enablePush()) === "denied")
        throw new AppWords(
          transport.permission === "phone"
            ? "Notifications are blocked in system settings"
            : "Notifications are blocked in your browser",
        )
    })
    setBusy(false)
  }
  return (
    <SwitchRow
      id="notifications"
      icon={BellIcon}
      title={NOTIFICATIONS}
      subtitle={permission === "denied" && blocked ? blocked : "A session needs you"}
      checked={on}
      disabled={busy}
      onCheckedChange={toggle}
    />
  )
}

/** How this phone is notified, where the build offers a choice: the value, and the pick behind it. */
function TransportRow({
  transport,
  offered,
}: {
  transport: PushTransportInfo
  offered: PushTransportInfo[]
}) {
  const [open, setOpen] = useState(false)
  const refusal = useScreenRefusal()
  return (
    <>
      <ValueRow
        title="Delivery"
        value={transport.title}
        onClick={() => setOpen(true)}
        data-transport={transport.id}
      />
      <PickSurface open={open} onOpenChange={setOpen} title="Delivery">
        <PickList
          label="Delivery"
          selected={transport.id}
          options={offered.map((one) => ({ id: one.id, label: one.title, detail: one.detail }))}
          onPick={(id) => {
            setOpen(false)
            void refusal.write("change that", () => setPushTransport(id as PushTransportId))
          }}
        />
      </PickSurface>
    </>
  )
}

/**
 * ntfy is set per bot, so the screen lists the bots as Speech-to-text's Bots tab does — the Settings
 * menu's own row, the bot's picture, and a line saying what its host does — each opening the bot's
 * own Notifications page. One card per host, captioned by it where two hosts serve them (ADR 0258).
 */
function NtfyBots() {
  const targets = useNtfyTargets()
  if (!targets.length) return null
  const states = new Map(targets.map((target) => [target.bot.id, target.state]))
  const bots = targets.map((target) => target.bot).sort(byBotName)
  return (
    <BotHostGroups
      bots={bots}
      row={(bot) => (
        <LinkRow
          key={bot.id}
          to={botTabPath(bot.id, "notifications")}
          data-ntfy={bot.id}
          leading={
            <Bot id={bot.botId} className={cn("size-8 shrink-0", bot.disabled && "opacity-40")} />
          }
          title={botName(bot)}
          subtitle={ntfyLine(states.get(bot.id))}
        />
      )}
    />
  )
}

/**
 * What a bot's host does with ntfy, in Speech-to-text's words: on, off, or not known. A topic is 27
 * characters nobody reads, so it is the bot's page that names it.
 */
function ntfyLine(state: NtfyState | null | undefined) {
  if (state === undefined) return "Checking…"
  if (state === null) return "Couldn't check"
  return state.configured ? "On" : "Off"
}

/** Firebase: the phone's screen for this app, which the app can read but not draw. */
function SystemNotificationSettingsRow() {
  const refusal = useScreenRefusal()
  const open = async () => {
    refusal.clear()
    let words: string | undefined
    try {
      // A build too old to have the screen says nothing; one that refused says why.
      words = await openNotificationSettings()
    } catch (error) {
      // The call is made off the tap, so a throw from the step before the call's own guard is
      // answered here rather than lost — worded with what the row was doing, since a bridge's own
      // words don't say it.
      words = `Couldn't open notification settings. ${spoken(error, "The phone didn't say why.")}`
    }
    if (words) refusal.refuse({ ok: false, said: words })
  }
  return (
    <ActionRow
      icon={SlidersHorizontalIcon}
      title={SYSTEM_NOTIFICATION_SETTINGS}
      onClick={() => void open()}
    />
  )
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

const FEATURE_ICONS: Record<PushFeature, LucideIcon> = {
  chats: MessagesSquareIcon,
  code: CodeXmlIcon,
  routines: RotateCcwClockIcon,
  research: TelescopeIcon,
  meetings: AudioLinesIcon,
}

/**
 * Which pushes this device gets, by feature: a switch for the whole feature and one for each kind
 * in it — drawn where the transport has no channels, so this list is the only switch there is.
 */
function NotificationTypes() {
  const features = usePushFeatures()
  const refusal = useScreenRefusal()
  return (
    <div className="flex flex-col gap-4" data-notification-types>
      {features.map((feature) => {
        const [only] = feature.categories
        const single = feature.categories.length === 1
        return (
          <Group key={feature.id}>
            <SwitchRow
              id={`push-${feature.id}`}
              variant="header"
              icon={FEATURE_ICONS[feature.id]}
              title={feature.title}
              subtitle={single ? only.title : `${feature.on} of ${feature.categories.length} on`}
              checked={feature.on > 0}
              onCheckedChange={(checked) =>
                void refusal.write("change that", () => setPushFeature(feature.id, checked))
              }
            />
            {!single &&
              feature.categories.map((category) => (
                <SwitchRow
                  key={category.id}
                  id={`push-${category.id}`}
                  variant="nested"
                  icon={CATEGORY_ICONS[category.id]}
                  title={category.title}
                  checked={category.checked}
                  onCheckedChange={(checked) =>
                    void refusal.write("change that", () => setPushCategory(category.id, checked))
                  }
                />
              ))}
          </Group>
        )
      })}
    </div>
  )
}

const TAPS_TO_UNLOCK = 5
const TAP_WINDOW_MS = 2000

function VersionLabel({ developer }: { developer: boolean }) {
  const taps = useRef<number[]>([])
  const tap = () => {
    const now = Date.now()
    taps.current = [...taps.current.filter((at) => now - at < TAP_WINDOW_MS), now]
    if (developer || taps.current.length < TAPS_TO_UNLOCK) return
    taps.current = []
    void saveSettings({ developer: true })
  }
  return (
    <button
      type="button"
      onClick={tap}
      className="min-h-11 text-center text-xs text-muted-foreground select-none"
    >
      Gots v{APP_VERSION}
      <br />
      Built {new Date(__BUILD_TIME__).toLocaleString()}
    </button>
  )
}

export function DeveloperSettings() {
  const bots = useLiveQuery(listProfiles, [])
  // One sort for the card below.
  const listed = botsByName(bots ?? [])
  const settings = useLiveQuery(getSettings, [])
  // The charm's own rows ask the rule its screens ask — this app, and the switch on — since a row
  // that opened a screen the platform refuses is the one thing the switch exists to prevent.
  const charm = useCharmEnabled() === true
  // Two counts off the store's own indexes, never the whole table read to filter it in JS.
  const log = useLiveQuery(async () => {
    const [count, failed] = await Promise.all([
      db.netLog.count(),
      db.netLog.where("ending").notEqual("answered").count(),
    ])
    return { count, failed }
  }, [])
  return (
    <>
      <Group>
        {/*
          The app's three list screens — Chat, Projects and Code — taken away together: their rows,
          their addresses, and every way back or out that would land one (`list-screens.ts`, ADR
          0240). On by default, so a device draws the smaller app until its developer turns this off,
          and local: a phone and a laptop answer it separately.
        */}
        <SwitchRow
          id="hide-list-screens"
          icon={LayoutListIcon}
          title="Hide Chat, Projects and Code"
          checked={hidesListScreens(settings)}
          onCheckedChange={(checked) => saveSettings({ hideListScreens: checked })}
        />
        <SwitchRow
          id="show-progress-reminders"
          icon={MessageSquareTextIcon}
          title="Show progress reminders"
          subtitle="Each reminder a thread hides, as a row of its own"
          checked={Boolean(settings?.showProgressReminders)}
          onCheckedChange={(checked) => saveSettings({ showProgressReminders: checked })}
        />
        {/*
          Whether a model is picked in the composer at all, and so whether a chat's runs name one.
          Local, like the pair above it: which models a device offers to pick from is that device's
          own answer, so it never rides the account's appearance record.
        */}
        <SwitchRow
          id="composer-model-picker"
          icon={BrainIcon}
          title="Composer Model Picker"
          subtitle="Pick the model a chat runs on, from the composer"
          checked={Boolean(settings?.composerModelPicker)}
          onCheckedChange={(checked) => saveSettings({ composerModelPicker: checked })}
        />
        <GenUISwitch />
        <MeetingsSwitch />
        {/*
          AFK's own surfaces — a project's options row and its pop-up, Code's AFK pill and a bot's
          Coding page — behind one switch, off by default while AFK is hidden for now (`afk-mode.ts`,
          ADR 0254). Local, like the switches above it: which device draws AFK is that device's own
          answer, and a project already left to work is untouched by it. It stands after the lab
          switches rather than among them: it hides a shipped feature, and wears no Labs pill.
        */}
        <SwitchRow
          id="afk"
          icon={MoonStarIcon}
          title="AFK"
          subtitle="A project works its own ready tasks while you are away"
          checked={afkShown(settings)}
          onCheckedChange={(checked) => saveSettings({ afk: checked })}
        />
        {/*
          Whether a reply's words are paced out word by word, or stand whole the render they arrive
          (`typing-animation.ts`, ADR 0262). On by default, so this is the app as it ships until a
          developer turns it off to feel it without the pacing; local, like the switches above it, and
          it decides the pace alone — every word is drawn either way.
        */}
        <SwitchRow
          id="typing-animation"
          icon={TypeIcon}
          title="Typing animation"
          subtitle="Replies type out a word at a time"
          checked={typingShown(settings)}
          onCheckedChange={(checked) => saveSettings({ typingAnimation: checked })}
        />
      </Group>
      <TestPushRow />
      <Group>
        <SyncServerRow />
        <DeviceStateRow />
      </Group>
      <Group>
        <SwitchRow
          id="network-log"
          icon={TimerIcon}
          title="Network log"
          subtitle="Records this device's requests to each bot"
          checked={Boolean(settings?.netLog)}
          onCheckedChange={(checked) => saveSettings({ netLog: checked })}
        />
        {(settings?.netLog || Boolean(log?.count)) && (
          <Row
            to="network"
            icon={ActivityIcon}
            title="View the log"
            subtitle={
              log?.count ? `${log.count} requests · ${log.failed} failed` : "Nothing recorded yet"
            }
          />
        )}
        {charm && (
          <Row
            to="debug-charm"
            icon={BugIcon}
            title="Debug Charm"
            subtitle="What the last press refused at, and the charm's own log"
          />
        )}
      </Group>
      {/* The connection row lives on the bot's page now (ADR 0259); this page keeps the timeout. */}
      <BotHostGroups
        bots={listed}
        row={(bot) => <ModelTimeoutRow key={bot.id} bot={bot} title={botName(bot)} />}
      />
      <Group>
        <LinkRow
          to="/docs/open-ui"
          leading={<BookOpenCheckIcon className="size-5 shrink-0 text-muted-foreground" />}
          title="Component reference"
          subtitle="The blocks a bot can draw"
        />
      </Group>
      <CharmFeatureSwitch settings={settings} />
      {charm && <CharmTests bots={bots ?? []} />}
      <Button
        variant="ghost"
        className="h-11 rounded-full"
        onClick={() => saveSettings({ developer: false, netLog: false })}
      >
        <EyeOffIcon data-icon="inline-start" />
        Hide developer settings
      </Button>
    </>
  )
}

/**
 * Developer > Charm: the switch that decides whether the charm is in the app at all. Off, the app
 * draws none of it — the Settings row and section, the firmware screen, the Charm row and `/charm`,
 * and this page's own Charm rows — and reads no capture off a paired charm
 * (`charm-feature.ts`). On is everything the section had before the switch existed.
 */
function CharmFeatureSwitch({ settings }: { settings: Settings | undefined }) {
  return (
    <Group>
      <SwitchRow
        id="charm"
        icon={WatchIcon}
        title="Charm"
        subtitle="Its settings, its firmware and the Charm it feeds"
        checked={Boolean(settings?.charm)}
        onCheckedChange={(checked) => saveSettings({ charm: checked })}
      />
    </Group>
  )
}

/**
 * Developer > Charm tests: one row per moment a charm can draw, so the card can be looked at
 * without waiting for a bot to need something. Each row sends the alert the plugin would send — the
 * same title, body and buttons — for the first bot the charm holds, since the charm has to know the
 * bot before it can draw it.
 */
function CharmTests({ bots }: { bots: Profile[] }) {
  const [busy, setBusy] = useState<TestAlertReason | null>(null)
  const refusal = useScreenRefusal()
  const first = botsByName(bots).filter((bot) => !bot.disabled)[0]
  const send = async (reason: TestAlertReason) => {
    if (!first) return
    setBusy(reason)
    if (await refusal.write(`send the ${reason} alert`, () => sendTestAlert(first, reason)))
      tell.note(reason === "approval" ? "Sent an approval" : "Sent a question")
    setBusy(null)
  }
  return (
    <>
      <p className="px-5 text-sm text-muted-foreground">Charm tests</p>
      <Group>
        {TEST_ALERTS.map(({ reason, title, subtitle }) => (
          <button
            key={reason}
            type="button"
            className={rowClass}
            onClick={() => void send(reason)}
            disabled={busy !== null || !first}
          >
            <BellRingIcon className="size-5 shrink-0 text-muted-foreground" />
            <RowText
              title={busy === reason ? "Sending…" : title}
              subtitle={first ? subtitle : "No bots on your charm to test with"}
            />
          </button>
        ))}
      </Group>
    </>
  )
}

/** The two moments, in the words the developer page uses for them. */
const TEST_ALERTS: { reason: TestAlertReason; title: string; subtitle: string }[] = [
  {
    reason: "approval",
    title: "Test Approval Alert",
    subtitle: "Allow once, Deny and Show on Phone, as an approval draws them",
  },
  {
    reason: "question",
    title: "Test Question Alert",
    subtitle: "Show on Phone alone, as a question draws it",
  },
]

function TestPushRow() {
  const { on } = usePush()
  const { id } = usePushTransport()
  const [busy, setBusy] = useState(false)
  const refusal = useScreenRefusal()
  const send = async () => {
    setBusy(true)
    // The row redraws nothing when a test push lands, so this one confirmation is the only evidence
    // it did — and it is the app's own sentence, so it stays a toast.
    if (await refusal.write("send the test notification", () => sendTestPush()))
      tell.note("Test notification sent")
    setBusy(false)
  }
  // The test is the registry's own send, so it is Firebase's alone.
  if (id !== "firebase") return null
  return (
    <Group>
      <button type="button" className={rowClass} disabled={!on || busy} onClick={send}>
        <BellRingIcon className="size-5 shrink-0 text-muted-foreground" />
        <RowText
          title="Send test notification"
          subtitle={on ? undefined : "Turn on Notifications"}
        />
      </button>
    </Group>
  )
}

function SyncServerRow() {
  return (
    <div className={rowClass}>
      <RowText title="Sync server" subtitle={siteUrl() || "Not set"} />
    </div>
  )
}

/** A section's own screen, under the Settings menu. */
function SectionScreen({ section }: { section: string }) {
  const { up } = useNav()
  return (
    <Screen
      title={SECTIONS[section].title}
      leading={<BackButton label="Back" onClick={() => up("/settings")} />}
    >
      {SECTIONS[section].render()}
    </Screen>
  )
}

function Row({
  to,
  icon: Icon,
  leading,
  title,
  subtitle,
}: {
  to: string
  icon?: LucideIcon
  leading?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
}) {
  const { active, replace } = useContext(MenuContext)
  return (
    <LinkRow
      to={`/settings/${to}`}
      current={active === to}
      replace={replace}
      leading={
        leading ?? (Icon ? <Icon className="size-5 shrink-0 text-muted-foreground" /> : null)
      }
      title={title}
      subtitle={subtitle}
    />
  )
}

function FeedbackRow() {
  return <SheetRow icon={MessageSquareTextIcon} title="Send feedback" sheet={FeedbackSheet} />
}

/**
 * The way into the dictation log: the words spoken so far where a host has reported them, else what
 * the screen holds. Its number is the same one the Stats tab draws (ADR 0060).
 */
/** The charm's row: on the Android app only, where there is a radio to reach it with. */
function CharmRow() {
  const charm = usePairedCharm()
  const enabled = useCharmEnabled()
  if (!enabled) return null
  return <Row to="charm" icon={WatchIcon} title={CHARM} subtitle={charmSubtitle(charm)} />
}

function DictationRow() {
  const { totals, reported } = useDictationTotals()
  return (
    <Row
      to="dictation"
      icon={AudioLinesIcon}
      title="AI Dictation"
      subtitle={reported ? wordsLabel(totals.words) : "History, bots and stats"}
    />
  )
}

function DeviceStateRow() {
  return <SheetRow icon={SmartphoneIcon} title="Device state" sheet={DeviceStateSheet} />
}

/** The signed-in account on top, like the Claude app; hidden where there's no sign-in at all. */
function AccountRow() {
  const sync = useSyncState()
  const { account } = sync
  if (account.status === "loading" || account.status === "unavailable") return null
  if (account.status === "signed-out")
    return (
      <Group>
        <Row to="account" icon={UserIcon} title="Account" subtitle="Signed out" />
      </Group>
    )
  const status =
    sync.vault === "locked" ? "Sync locked" : sync.vault === "missing" ? "Sync off" : undefined
  return (
    <Group>
      <Row
        to="account"
        leading={
          <AccountPicture
            accountId={account.accountId}
            src={account.user.pictureUrl}
            className="size-8 shrink-0 rounded-full object-cover ring-1 ring-foreground/10"
            fallback={<UserIcon className="size-5 shrink-0 text-muted-foreground" />}
          />
        }
        title={account.user.name ?? account.user.email}
        subtitle={status ?? (account.user.name ? account.user.email : undefined)}
      />
    </Group>
  )
}

function DataSettings() {
  const [clearing, setClearing] = useState(false)
  return (
    <Card className="rounded-3xl">
      <CardHeader>
        <CardTitle>Data</CardTitle>
        <CardDescription>
          Bots, chats and settings are cached on this device in IndexedDB.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="destructive" onClick={() => setClearing(true)}>
          Clear local data
        </Button>
        <ConfirmDestructive
          open={clearing}
          onOpenChange={setClearing}
          title="Clear everything?"
          description="Deletes every bot, chat and setting in this browser. Server sessions stay."
          confirmLabel="Clear"
          onConfirm={async () => {
            await clearAllData()
            forgetLocalKey()
            tell.success("Local data cleared")
          }}
        />
      </CardContent>
    </Card>
  )
}
