/** Menu and sidebar moments, using the same Places controls as the live hub. */
import {
  ArrowLeftIcon,
  BellIcon,
  ChevronDownIcon,
  LinkIcon,
  MicIcon,
  PaletteIcon,
  ServerIcon,
  TrophyIcon,
  UserIcon,
} from "lucide-react"
import { useState } from "react"

import { GitHubMark, GoogleMark } from "./brand-marks"
import { LEADERBOARD_URL } from "@/lib/community"
import { BOTS, THREE, botById, needYou, type Bot } from "./bots"
import { GuidesCard } from "./settings-guides"
import { TalkOnboarding } from "./continuous-talk-onboarding"
import { CoinFace } from "./coin-face"
import { chatSeed } from "./chat-seed"
import { ChatLog } from "./chat-screen"
import { Composer } from "./composer"
import { FloatButton } from "./float-button"
import { HubScope } from "./hub-scope"
import { AWAY_LINES, PLACE_LINES, TODAY } from "./menu-data"
import { Hub, WideColumn } from "./hub"
import type { PlaceId } from "./places"
import { PhoneMenuDrawer } from "./phone-drawer"
import { Presence } from "./presence"
import { SettingsRow, SettingsSection } from "./profile-parts"
import { usePlacesChrome } from "./use-places-chrome"
import { PlacesPushFrame } from "./places-push-frame"
import { useDevice, type Device } from "./responsive"
import { RosterRow } from "./roster"
import { ShelfScreen } from "./shelf-screen"
import { UpdateChannelRow } from "./update-channel-row"
import { BotCard, DockedSidebar, Rail, SearchGhost, SidebarFoot, ThreadGroups } from "./sidebar"

export type MenuStart =
  | "closed"
  | "push"
  | "open"
  | "edit"
  | "settings"
  | "settings-mac"
  | "settings-android"
  | "signin"
  | "full"
  | "more"
  | "active-overflow"
  | "offline"
  | "others"
  | "roster"
  | "rail"
  | "desktop-super"
  | "phone-super"

const hermes = BOTS[0]
/** Offers Usage before Settings. */
const USAGE = {}

/** The chat behind every frame, so the menu is seen over the place it opens from. */
function ChatColumn({ bot }: { bot: Bot }) {
  return (
    <WideColumn dock={<Composer botName={bot.name} value="" />}>
      <ChatLog items={chatSeed("talk", bot.name).items} botName={bot.name} />
    </WideColumn>
  )
}

/**
 * The device each moment was drawn on. A story shows every moment at every width, so a moment drawn
 * on one device is shown on another as that device's nearest moment: a tablet is always on the rail,
 * with whatever of the moment the rail can show; the phone's open drawer is the desktop's docked
 * sidebar, the tablet's rail is a desktop with the sidebar collapsed to it, and a desktop's sidebar
 * moments open the phone's thread drawer.
 */
const DRAWN: Record<MenuStart, Device> = {
  closed: "phone",
  push: "phone",
  open: "phone",
  edit: "phone",
  settings: "phone",
  "settings-mac": "phone",
  "settings-android": "phone",
  signin: "phone",
  "phone-super": "phone",
  rail: "tablet",
  more: "tablet",
  "active-overflow": "desktop",
  full: "desktop",
  offline: "desktop",
  others: "desktop",
  roster: "desktop",
  "desktop-super": "desktop",
}

/** A wide moment as the phone's drawer shows it. */
const ON_PHONE: Partial<Record<MenuStart, MenuStart>> = {
  rail: "closed",
  more: "closed",
  "desktop-super": "phone-super",
}

/** A phone moment as the docked sidebar shows it. */
const ON_WIDE: Partial<Record<MenuStart, MenuStart>> = {
  closed: "full",
  push: "push",
  rail: "full",
  more: "full",
  open: "full",
  edit: "edit",
  settings: "full",
  "settings-mac": "full",
  "settings-android": "full",
  signin: "full",
  "phone-super": "desktop-super",
}

export function MenuScreen({ start = "full" }: { start?: MenuStart }) {
  const device = useDevice()
  // Shelf is an unpinned place in the default arrangement. Its actual screen
  // draws the shared navigation with More closed, not a second mock sidebar.
  if (start === "active-overflow") return <ShelfScreen start="home" />
  if (device === "phone") {
    const moment = ON_PHONE[start] ?? start
    if (moment === "settings") return <PhoneSettings />
    if (moment === "settings-mac") return <PhoneSettings updates />
    if (moment === "settings-android") return <PhoneSettings updates phone />
    if (moment === "signin") return <PhoneSignIn />
    return <PhoneMenu start={DRAWN[moment] === "phone" ? moment : "open"} />
  }
  // A tablet is always on the rail; a desktop always keeps its docked sidebar.
  if (device === "tablet") return <TabletRail start={start} />
  return <DesktopSidebar start={ON_WIDE[start] ?? start} />
}

function PhoneMenu({ start }: { start: MenuStart }) {
  const [open, setOpen] = useState(start !== "closed" && start !== "edit" && start !== "push")
  const superAgent = start === "phone-super"
  return (
    <Hub
      bot={hermes}
      others={1}
      initialPlaces={start === "edit" ? "edit" : start === "push" ? "more" : undefined}
      onMenu={() => setOpen(true)}
      dock={<Composer botName={hermes.name} value="" />}
      over={
        <Presence>
          {open && (
            <PhoneMenuDrawer onClose={() => setOpen(false)}>
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-3">
                <div className="flex items-start justify-end gap-1">
                  <div className="flex min-w-0 flex-1 flex-col gap-3">
                    <BotCard bot={hermes} others={1} superAgent={superAgent} />
                  </div>
                  <SearchGhost className="my-1.5" onClick={() => undefined} />
                </div>
                <ThreadGroups groups={TODAY} superAgent={superAgent} />
              </div>
              <SidebarFoot usage={USAGE} />
            </PhoneMenuDrawer>
          )}
        </Presence>
      }
    >
      <ChatLog items={chatSeed("talk", hermes.name).items} botName={hermes.name} />
    </Hub>
  )
}

/** Settings as its own screen on a phone: a bare hub page with a back header and its groups. */
/** The Mac shell's and Android bridge's answers, for the Updates row the native apps add. */
const readStable = async () => "stable" as const
const writeNothing = async () => undefined
const upToDate = async () => undefined

function PhoneSettings({ updates = false, phone = false }: { updates?: boolean; phone?: boolean }) {
  const [tour, setTour] = useState(false)
  const account = [
    { icon: UserIcon, title: "Account", sub: "ada@example.com" },
    { icon: TrophyIcon, title: "Community", sub: "Not joined" },
  ]
  const device = [
    { icon: ServerIcon, title: "Hosts", sub: "2 hosts · 3 bots" },
    { icon: PaletteIcon, title: "Appearance", sub: "AMOLED" },
    { icon: MicIcon, title: "Dictation" },
    { icon: BellIcon, title: "Notifications", sub: "On" },
  ]
  const rows = (list: typeof device) =>
    list.map((r) => (
      <SettingsRow
        key={r.title}
        icon={r.icon}
        title={r.title}
        sub={r.sub}
        onClick={() => undefined}
      />
    ))
  return (
    <Hub bot={hermes} bare noRow>
      <div className="mx-auto flex w-full max-w-[600px] flex-col gap-6 pb-8">
        <div className="flex min-h-14 items-center gap-2">
          <FloatButton aria-label="Back">
            <ArrowLeftIcon />
          </FloatButton>
          <h1 className="min-w-0 flex-1 truncate px-1 text-[26px] leading-tight font-semibold tracking-tight">
            Settings
          </h1>
        </div>
        <SettingsSection title="This device">
          {rows(device)}
          {updates && (
            <UpdateChannelRow
              read={readStable}
              write={writeNothing}
              check={upToDate}
              phone={phone}
            />
          )}
        </SettingsSection>
        <GuidesCard onHostStt={() => undefined} onTalk={() => setTour(true)} />
        <SettingsSection title="Account">{rows(account)}</SettingsSection>
        {tour && <TalkOnboarding inline onAction={() => setTour(false)} />}
      </div>
    </Hub>
  )
}

/** Settings signed out as its own screen on a phone: This device, the Sign in card and the FAQ. */
function PhoneSignIn() {
  const [tour, setTour] = useState(false)
  const device = [
    { icon: ServerIcon, title: "Hosts", sub: "2 hosts · 3 bots" },
    { icon: PaletteIcon, title: "Appearance", sub: "AMOLED" },
    { icon: MicIcon, title: "Dictation" },
    { icon: BellIcon, title: "Notifications", sub: "Off" },
  ]
  return (
    <Hub bot={hermes} bare noRow>
      <div className="mx-auto flex w-full max-w-[600px] flex-col gap-6 pb-8">
        <div className="flex min-h-14 items-center gap-2">
          <FloatButton aria-label="Back">
            <ArrowLeftIcon />
          </FloatButton>
          <h1 className="min-w-0 flex-1 truncate px-1 text-[26px] leading-tight font-semibold tracking-tight">
            Settings
          </h1>
        </div>
        <SettingsSection title="This device">
          {device.map((r) => (
            <SettingsRow
              key={r.title}
              icon={r.icon}
              title={r.title}
              sub={r.sub}
              onClick={() => undefined}
            />
          ))}
        </SettingsSection>
        <GuidesCard onHostStt={() => undefined} onTalk={() => setTour(true)} />
        {tour && <TalkOnboarding inline onAction={() => setTour(false)} />}
        <SettingsSection title="Sign in">
          <div className="flex flex-col gap-4 px-4 py-4">
            <p className="m-0 text-sm leading-relaxed text-muted-foreground">
              Optional. Signing in connects this host and turns on two extras.
            </p>
            <ul className="m-0 flex list-none flex-col gap-0 p-0">
              <li className="flex min-h-6 items-center gap-2.5 text-sm font-medium text-foreground">
                <BellIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1">Native Push Notifications</span>
              </li>
              <li className="flex min-h-6 items-center gap-2.5 text-sm font-medium text-foreground">
                <TrophyIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0">Community Leaderboard</span>
                <a
                  href={LEADERBOARD_URL}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open the community leaderboard"
                  className="-my-2.5 -ml-4 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <LinkIcon className="size-4" aria-hidden />
                </a>
              </li>
            </ul>
            <div className="grid grid-cols-1 gap-2 self-center pt-1">
              <button
                type="button"
                className="flex h-11 items-center justify-center gap-2.5 rounded-full bg-card px-4 text-sm font-medium whitespace-nowrap text-foreground ring-1 ring-border ring-inset"
              >
                <GitHubMark />
                Sign in with GitHub
              </button>
              <button
                type="button"
                className="flex h-11 items-center justify-center gap-2.5 rounded-full bg-card px-4 text-sm font-medium whitespace-nowrap text-foreground ring-1 ring-border ring-inset"
              >
                <GoogleMark />
                Sign in with Google
              </button>
            </div>
          </div>
        </SettingsSection>
        <SettingsSection title="Frequently Asked Questions">
          {["Why should I sign in?", "Is my data synced?", "What happens when I sign out?"].map(
            (question) => (
              <div
                key={question}
                className="flex min-h-14 items-center justify-between gap-3 px-4 py-3"
              >
                <span className="text-[15px] font-medium">{question}</span>
                <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </div>
            ),
          )}
        </SettingsSection>
      </div>
    </Hub>
  )
}

function DesktopSidebar({ start }: { start: MenuStart }) {
  const offline = start === "offline"
  const bot: Bot = offline ? { ...hermes, presence: "offline" } : hermes
  const superAgent = start === "desktop-super"
  const [place, setPlace] = useState<PlaceId>("chat")
  const [roster, setRoster] = useState(start === "roster")
  const others = start === "others" ? needYou(BOTS, bot.id).length : 0
  return (
    <HubScope bot={bot} away={offline} className="flex size-full bg-background text-foreground">
      <DockedSidebar
        bot={bot}
        others={others}
        superAgent={superAgent}
        open={roster}
        onCard={() => setRoster(!roster)}
        roster={roster && <CardRoster current={bot} />}
        place={place}
        usage={USAGE}
        onSearch={() => undefined}
        lines={offline ? AWAY_LINES : PLACE_LINES}
        onGo={setPlace}
        initialPlaces={start === "edit" ? "edit" : start === "push" ? "more" : undefined}
      />
      <ChatColumn bot={bot} />
    </HubScope>
  )
}

/** Roster as the desktop card opens it: who needs you, then recent bots. */
function CardRoster({ current }: { current: Bot }) {
  const waiting = needYou(BOTS, current.id)
  const recent = ["courier", "atlas", "ledger"].map(botById)
  return (
    <div
      role="dialog"
      aria-label="Switch bots"
      className="absolute top-[72px] right-3 left-3 z-20 rounded-3xl bg-popover p-2 shadow-xl ring-1 ring-border"
    >
      <h3 className="px-3 pt-2 text-xs font-semibold text-info">Needs you</h3>
      {waiting.map((b) => (
        <RosterRow key={b.id} bot={b} />
      ))}
      <h3 className="px-3 pt-2 text-xs font-semibold text-muted-foreground">Recent</h3>
      {recent.map((b, i) => (
        <div key={b.id} className="flex items-center">
          <div className="min-w-0 flex-1">
            <RosterRow bot={b} />
          </div>
          <kbd className="mr-2 rounded-md bg-muted px-1.5 font-mono text-[11px] text-muted-foreground">
            Alt {i + 1}
          </kbd>
        </div>
      ))}
      <button
        type="button"
        className="mt-1 flex h-11 w-full items-center justify-between rounded-xl px-3 text-sm font-medium whitespace-nowrap hover:bg-accent"
      >
        All bots <span className="text-muted-foreground">{BOTS.length}</span>
      </button>
    </div>
  )
}

/** The rail, with the moment's own state where the rail can show it: away, the joined face, a peek. */
function TabletRail({ start }: { start: MenuStart }) {
  const offline = start === "offline"
  const bot: Bot = offline ? { ...hermes, presence: "offline" } : hermes
  const superAgent = start === "desktop-super" || start === "phone-super"
  const [place, setPlace] = useState<PlaceId>("chat")
  const chrome = usePlacesChrome({
    current: place,
    onGo: setPlace,
    lines: offline ? AWAY_LINES : PLACE_LINES,
    scope: bot.id,
    initial: start === "edit" ? "edit" : start === "more" || start === "push" ? "more" : undefined,
  })
  return (
    <PlacesPushFrame bot={bot} tray={chrome.pushPanel}>
      <HubScope bot={bot} away={offline} className="flex size-full bg-background text-foreground">
        <Rail
          bot={bot}
          {...chrome.list}
          usage={USAGE}
          onSearch={() => undefined}
          face={
            superAgent ? (
              <CoinFace coin={bot} members={THREE} size={44} label="Everyone" />
            ) : undefined
          }
        />
        <ChatColumn bot={bot} />
      </HubScope>
    </PlacesPushFrame>
  )
}
