/**
 * The bot profile, as Detail 4 draws it: face and name, its three files, models, what it can use,
 * how it reaches you and everything else the app already offers. It has three labelled tabs;
 * Threads and Approvals live in the Threads place. Frames tagged New in the app are
 * ones it doesn't do yet.
 */
import {
  ArrowLeftIcon,
  AudioLinesIcon,
  BellOffIcon,
  BrainIcon,
  CalendarIcon,
  CpuIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  EyeIcon,
  GlobeIcon,
  HeartIcon,
  HandIcon,
  KeyRoundIcon,
  LifeBuoyIcon,
  NetworkIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  SmartphoneIcon,
  SparklesIcon,
  Trash2Icon,
  UserIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react"
import { useState, type ReactNode } from "react"

import { Banner } from "@/components/banner"
import { HostConnectionEditor } from "@/components/host-agents-parts"
import { HostSettingsView, type HostSettingsRead } from "@/components/host-settings"
import { AdvancedSettingsList, ProfileFrame, Upcoming } from "@/components/profile-pages"
import { Button } from "@/components/ui/button"
import type { BrowseTab, Size } from "@/lib/browse"
import type { GeneralSettings } from "@/lib/general-settings"
import { BOTS, type Bot } from "./bots"
import { OpenTabs } from "./browse-parts"
import { BrowseScreen } from "./browse-screen"
import { PhoneScreen } from "./phone-screen"
import { FaceMaker } from "./face-maker"
import { HubScope } from "./hub-scope"
import {
  FileTiles,
  ProfileTabs,
  ProfileTop,
  RightNow,
  NOT_SET,
  SettingsRow,
  SettingsSection,
  type ProfileTab,
} from "./profile-parts"
import { Previewer } from "./previewer"
import { AskOnce, BottomSheet } from "./sheets"
import { todayCounts } from "./threads-data"
import { Toast } from "./hub"

export type ProfileStart =
  | "top"
  | "picture"
  | "rename"
  | "outdated"
  | "middle"
  | "bottom"
  | "advanced"
  | "connection"
  | "delete"
  | "upcoming"
  | "upcomingreading"
  | "devices"
  | "devicesnone"
  | "devicesjoining"
  | "deviceswaiting"
  | "devicesfailed"
  | "nobrowser"
  | "tabs"
  | "tab"
  | "taken"
  | "phonestuck"
  | "phonetaken"
  | "file"
  | SettingsStart

const CHROME_TABS: BrowseTab[] = [
  {
    id: 1,
    url: "https://books.example/sign-in",
    title: "Sign in to The Bookshop",
    lent: false,
    held: false,
    waiting: { message: "Sign in to the bookshop.", session: "s1" },
  },
  { id: 2, url: "https://post.example/track", title: "Track a parcel", lent: false, held: false },
  { id: 3, url: "https://mail.example/inbox", title: "Inbox", lent: true, held: false },
]

/** The size of the Chrome window the story's page is open in. */
const WINDOW: Size = { width: 1265, height: 757 }

/** A page drawn for the story: a shop's sign-in form, at the size it is given. */
function signIn({ width, height }: Size) {
  const wide = Math.min(420, width - 32)
  const x = (width - wide) / 2 + 24
  const y = Math.min(150, height * 0.14)
  const field = wide - 48
  const box = `x="${x}" width="${field}" rx="8"`
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="sans-serif">
<rect width="${width}" height="${height}" fill="#fff"/><rect width="${width}" height="64" fill="#1f3a5f"/>
<text x="24" y="41" font-size="22" font-weight="700" fill="#fff">The Bookshop</text>
<rect x="${x - 24}" y="${y}" width="${wide}" height="400" rx="16" fill="#f5f6f8"/>
<text x="${x}" y="${y + 56}" font-size="28" font-weight="700" fill="#222">Sign in</text>
<text x="${x}" y="${y + 100}" font-size="16" fill="#555">Email</text>
<rect ${box} y="${y + 112}" height="48" fill="#fff" stroke="#b9bec8"/>
<text x="${x}" y="${y + 196}" font-size="16" fill="#555">Password</text>
<rect ${box} y="${y + 208}" height="48" fill="#fff" stroke="#1f3a5f" stroke-width="2"/>
<rect ${box} y="${y + 296}" height="52" fill="#1f3a5f"/>
<text x="${width / 2}" y="${y + 328}" font-size="18" fill="#fff" text-anchor="middle">Sign in</text></svg>`,
  )}`
}

/** The moments of one of the host's own settings pages, which Advanced settings opens. */
type SettingsStart =
  | "settings"
  | "settingspick"
  | "settingsedit"
  | "settingsreading"
  | "settingsfailed"
  | "settingsnone"

const SETTINGS_STARTS: string[] = [
  "settings",
  "settingspick",
  "settingsedit",
  "settingsreading",
  "settingsfailed",
  "settingsnone",
] satisfies SettingsStart[]

/** Delegation as a host answers it: its own keys, the subagent model drawn apart over them. */
const DELEGATION: GeneralSettings = {
  fields: [
    { key: "delegation.max_iterations", kind: "number", section: "" },
    { key: "delegation.child_timeout_seconds", kind: "number", section: "" },
    { key: "delegation.orchestrator_enabled", kind: "switch", section: "" },
    {
      key: "delegation.reasoning_effort",
      kind: "pick",
      section: "",
      options: ["", "low", "medium", "high"],
    },
  ],
  values: { "delegation.max_iterations": 250, "delegation.orchestrator_enabled": true },
  defaults: { "delegation.child_timeout_seconds": 0, "delegation.reasoning_effort": "" },
}

/** General, for its two keys the host opens only when it starts. */
const GENERAL: GeneralSettings = {
  fields: [
    {
      key: "timezone",
      kind: "pick",
      section: "",
      searchable: true,
      restart: true,
      options: ["Europe/Amsterdam", "Europe/London", "America/New_York", "Asia/Karachi"],
    },
    { key: "max_concurrent_sessions", kind: "number", section: "", restart: true },
    { key: "compression.enabled", kind: "switch", section: "compression" },
  ],
  values: { timezone: "Europe/Amsterdam", max_concurrent_sessions: 8, "compression.enabled": true },
  defaults: { max_concurrent_sessions: 4 },
}

const FILES = [
  { title: "Soul", sub: "Who Hermes is", when: "Edited 2 days ago", icon: HeartIcon },
  { title: "User", sub: "What it knows about you", when: "Edited today", icon: UserIcon },
  { title: "Memory", sub: "What it keeps", when: "Edited today", icon: BrainIcon },
]

const FILE_TEXT: Record<string, string> = {
  Soul: "Calm and brief. Says when it isn’t sure.\nAsks before it spends money.",
  User: "Likes answers in a few lines.\nKeeps Friday afternoons free.",
  Memory:
    "Bins go out on Tuesday evenings.\nPrefers short answers.\nThe car’s service is due in March.",
}

const ROUTINES = {
  Daily: [
    { name: "Morning brief", when: "Every day at 07:00" },
    { name: "Plan tomorrow", when: "Every day at 21:00" },
  ],
  Weekly: [{ name: "Bin day reminder", when: "Tuesdays at 19:30" }],
  Monthly: [{ name: "Backup check", when: "On the 15th at 22:00" }],
}

const VISITS = [
  { site: "energievergelijk.nl", why: "Compared energy contracts", when: "Today, 09:12" },
  { site: "thuisbezorgd.nl", why: "Looked up opening hours", when: "Yesterday, 18:40" },
  { site: "gemeente.nl", why: "Checked the bin calendar", when: "12 Dec" },
]

/** The open tabs a joined browser shows when none waits on you. */
const CHROME_PLAIN: BrowseTab[] = [
  { id: 2, url: "https://post.example/track", title: "Track a parcel", lent: false, held: false },
  { id: 3, url: "https://mail.example/inbox", title: "Inbox", lent: true, held: false },
]

/** The open tabs with one waiting on you and one you took over. */
const CHROME_BUSY: BrowseTab[] = [
  CHROME_TABS[0],
  { ...CHROME_TABS[1], held: true },
  CHROME_TABS[2],
]

/** The one press, and the link or way out under it, a device shows while it joins. */
function JoinBlock({
  label,
  more,
  cancel,
}: {
  label: string
  more?: string
  cancel?: string
}) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3">
      <Button className="h-11 w-full bg-(--hub) hover:bg-(--hub)/85">{label}</Button>
      {more && (
        <a className="-mb-2 flex h-11 items-center justify-center gap-1.5 rounded-full text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground">
          {more} <ExternalLinkIcon className="size-4" aria-hidden />
        </a>
      )}
      {cancel && (
        <button
          type="button"
          className="h-11 rounded-full text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground"
        >
          {cancel}
        </button>
      )}
    </div>
  )
}

/** One device on the Devices tab: its state row, its join press and any setting under it. */
function DeviceCard({
  name,
  icon,
  title,
  value,
  sub,
  accent,
  action,
  children,
}: {
  name: string
  icon: LucideIcon
  title: string
  value?: string
  sub?: string
  accent?: boolean
  action?: { label: string; more?: string; cancel?: string }
  children?: ReactNode
}) {
  return (
    <SettingsSection title={name}>
      <SettingsRow icon={icon} title={title} value={value} sub={sub} accent={accent} />
      {action && <JoinBlock {...action} />}
      {children}
    </SettingsSection>
  )
}

/** The browser's card on the Devices tab, one state per moment. */
function BrowserSection({ start }: { start: ProfileStart }) {
  if (start === "devicesnone")
    return (
      <DeviceCard
        name="Browser"
        icon={GlobeIcon}
        title="No Chrome is paired yet"
        action={{ label: "Ask Hermes to set up", more: "Learn more" }}
      >
        <SettingsRow
          icon={SlidersHorizontalIcon}
          title="Browses with"
          value="Your Chrome and built-in"
        />
      </DeviceCard>
    )
  if (start === "devicesjoining")
    return (
      <DeviceCard
        name="Browser"
        icon={GlobeIcon}
        title="Chrome’s extension isn’t connected"
        value="http://127.0.0.1:10086"
        sub="Through Kimi WebBridge"
      >
        <SettingsRow icon={SlidersHorizontalIcon} title="Browses with" value="Your Chrome only" />
      </DeviceCard>
    )
  if (start === "devicesfailed")
    return (
      <DeviceCard
        name="Browser"
        icon={GlobeIcon}
        title="browse isn’t running on its host"
        sub="Run browse status there"
      >
        <SettingsRow
          icon={SlidersHorizontalIcon}
          title="Browses with"
          value="Your Chrome and built-in"
        />
      </DeviceCard>
    )
  if (start === "nobrowser")
    return (
      <DeviceCard name="Browser" icon={GlobeIcon} title="Hermes’s host can’t show a browser." />
    )
  return (
    <DeviceCard
      name="Browser"
      icon={GlobeIcon}
      title="Your Chrome"
      value="Connected"
      sub="Through browse"
    >
      <SettingsRow
        icon={SlidersHorizontalIcon}
        title="Browses with"
        value="Your Chrome and built-in"
      />
    </DeviceCard>
  )
}

/** The phone's card on the Devices tab, one state per moment. */
function PhoneSection({ start }: { start: ProfileStart }) {
  if (start === "devicesnone")
    return (
      <DeviceCard
        name="Phone"
        icon={SmartphoneIcon}
        title="No phone paired"
        action={{ label: "Pair a phone", more: "Learn more" }}
      />
    )
  if (start === "devicesjoining")
    return (
      <DeviceCard
        name="Phone"
        icon={SmartphoneIcon}
        title="Waiting for you on the phone"
        value="KQ4M-7TXB-2WPA"
        action={{ label: "Approve on the phone", cancel: "Cancel" }}
      />
    )
  if (start === "deviceswaiting")
    return (
      <DeviceCard
        name="Phone"
        icon={HandIcon}
        accent
        title="Pixel 4"
        value={PHONE_WAITING.message}
      />
    )
  if (start === "devicesfailed")
    return <DeviceCard name="Phone" icon={SmartphoneIcon} title="The phone isn’t answering" />
  return <DeviceCard name="Phone" icon={SmartphoneIcon} title="Pixel 4" value="Connected" />
}

/** What the browser did, in the tabs it has open and the pages it visited. */
function DeviceUse({ start, name }: { start: ProfileStart; name: string }) {
  if (start !== "devices" && start !== "tabs" && start !== "deviceswaiting") return null
  const tabs =
    start === "devices" ? CHROME_PLAIN : start === "deviceswaiting" ? CHROME_BUSY : CHROME_TABS
  return (
    <>
      <OpenTabs name={name} tabs={tabs} onOpen={() => undefined} onClose={() => undefined} />
      <SettingsSection title="Visits">
        {VISITS.map((v) => (
          <SettingsRow
            key={v.site}
            icon={GlobeIcon}
            title={v.site}
            sub={`${v.why} · ${v.when}`}
          />
        ))}
      </SettingsSection>
    </>
  )
}

/** The Devices tab: one card per device, then what the browser did. */
function DevicesTab({ start, name }: { start: ProfileStart; name: string }) {
  return (
    <>
      <BrowserSection start={start} />
      <PhoneSection start={start} />
      <DeviceUse start={start} name={name} />
    </>
  )
}

export interface ProfileGuideDemo {
  enabled: boolean
  model: string
  onToggle: (on: boolean) => void
  onModel: () => void
  onProviders: () => void
}

export function ProfileScreen({
  start = "top",
  bot: given,
  guideDemo,
}: {
  start?: ProfileStart
  bot?: Bot
  guideDemo?: ProfileGuideDemo
}) {
  const bot = given ?? BOTS[0]
  if (start === "advanced") return <AdvancedPage bot={bot} />
  if (start === "connection") return <ConnectionPage bot={bot} />
  if (start === "tab" || start === "taken") return <TabPage bot={bot} taken={start === "taken"} />
  if (start === "phonestuck" || start === "phonetaken")
    return <PhonePage bot={bot} taken={start === "phonetaken"} />
  if (SETTINGS_STARTS.includes(start))
    return <SettingsPage start={start as SettingsStart} bot={bot} />
  return <ProfileBody start={start} bot={bot} guideDemo={guideDemo} />
}

function ProfileBody({
  start,
  bot,
  guideDemo,
}: {
  start: ProfileStart
  bot: Bot
  guideDemo?: ProfileGuideDemo
}) {
  const [tab, setTab] = useState<ProfileTab>(
    start === "upcoming" || start === "upcomingreading"
      ? "upcoming"
      : start === "devices" ||
          start === "devicesnone" ||
          start === "devicesjoining" ||
          start === "deviceswaiting" ||
          start === "devicesfailed" ||
          start === "nobrowser" ||
          start === "tabs"
        ? "browser"
        : "profile",
  )
  const [renaming, setRenaming] = useState(start === "rename")
  const [draft, setDraft] = useState(bot.name)
  const [name, setName] = useState(bot.name)
  const [face, setFace] = useState(bot.face)
  const [sheet, setSheet] = useState<"" | "picture" | "file" | "delete">(
    start === "picture" || start === "file" || start === "delete" ? start : "",
  )
  const [mute, setMute] = useState(false)
  const [show, setShow] = useState(true)
  const [dictation, setDictation] = useState(true)
  const [toast, setToast] = useState("")
  const [file, setFile] = useState("Memory")
  // A saved face reaches the coin behind the sheet and the hub's colour.
  const shown: Bot = { ...bot, name, face }
  const scrollTo = start === "middle" || start === "bottom" ? start : undefined

  return (
    <HubScope
      bot={shown}
      className="relative flex size-full flex-col bg-background text-foreground"
    >
      <header className="flex h-14 shrink-0 items-center justify-between px-2">
        <button
          type="button"
          aria-label="Back"
          className="inline-flex size-11 items-center justify-center rounded-full hover:bg-accent"
        >
          <ArrowLeftIcon className="size-5" />
        </button>
        <button
          type="button"
          aria-label={`More for ${name}`}
          className="inline-flex size-11 items-center justify-center rounded-full hover:bg-accent"
        >
          <EllipsisIcon className="size-5" />
        </button>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        <div className="mx-auto flex max-w-[560px] flex-col gap-5">
          {start === "outdated" && (
            <div className="flex flex-col gap-2">
              <Banner>Hermes’s plugin is out of date. Update it on its host.</Banner>
              <Banner tone="info">Hermes is polling, so replies may arrive late.</Banner>
            </div>
          )}
          {!scrollTo && (
            <>
              <ProfileTop
                bot={shown}
                renaming={renaming}
                draft={draft}
                onDraft={setDraft}
                onPicture={() => setSheet("picture")}
                onRename={() => {
                  setDraft(name)
                  setRenaming(true)
                }}
                onCancel={() => setRenaming(false)}
                onSave={() => {
                  setName(draft.trim() || name)
                  setRenaming(false)
                  setToast("Renamed")
                }}
              />
              <ProfileTabs tab={tab} upcoming={4} onTab={setTab} labels={{ browser: "Devices" }} />
            </>
          )}
          {tab === "profile" && (
            <>
              {!scrollTo && (
                <>
                  <RightNow {...todayCounts()} />
                  <FileTiles files={FILES} onOpen={(t) => setFile(t)} />
                  <SettingsSection title="Models">
                    <SettingsRow icon={CpuIcon} title="Model" value="claude-sonnet" />
                    <SettingsRow icon={LifeBuoyIcon} title="Fallback model" value="gpt-5-mini" />
                    <SettingsRow
                      icon={AudioLinesIcon}
                      title="Speech to text"
                      setupAnchor={guideDemo ? "host-stt-model" : undefined}
                      value={guideDemo?.model ?? "local/base"}
                      onClick={guideDemo?.onModel}
                    />
                  </SettingsSection>
                </>
              )}
              {scrollTo !== "bottom" && (
                <>
                  <SettingsSection
                    title="What it can use"
                    note="Rows the host doesn’t offer aren’t listed"
                  >
                    <SettingsRow icon={SparklesIcon} title="Skills" value="12" />
                    <SettingsRow icon={WrenchIcon} title="Tools" value="18" />
                  </SettingsSection>
                  <SettingsSection
                    title="Dictation"
                    setupAnchor={guideDemo ? "host-stt-dictation-card" : undefined}
                  >
                    <SettingsRow
                      icon={AudioLinesIcon}
                      title="Host STT"
                      sub="Speech turns into text through Hermes"
                      checked={guideDemo?.enabled ?? dictation}
                      setupAnchor={guideDemo ? "host-stt-enable" : undefined}
                      onCheckedChange={guideDemo?.onToggle ?? setDictation}
                    />
                  </SettingsSection>
                  <SettingsSection title="Providers">
                    <SettingsRow icon={KeyRoundIcon} title="Anthropic" value="Key ending 4f2a" />
                    <SettingsRow icon={KeyRoundIcon} title="OpenAI" value={NOT_SET} />
                    <SettingsRow
                      icon={KeyRoundIcon}
                      title="Groq (speech-to-text)"
                      value="Key ending 7c11"
                    />
                    <SettingsRow
                      icon={PlusIcon}
                      title="Add new provider"
                      setupAnchor={guideDemo ? "host-stt-add-provider" : undefined}
                      onClick={guideDemo?.onProviders}
                    />
                  </SettingsSection>
                </>
              )}
              {scrollTo !== "middle" && (
                <>
                  <SettingsSection title="Notifications" aside="New">
                    <SettingsRow
                      icon={BellOffIcon}
                      title="Mute Hermes"
                      sub="No alerts until you turn this off"
                      checked={mute}
                      onCheckedChange={setMute}
                    />
                  </SettingsSection>
                  <SettingsSection title="Everything else" note="Also in Settings › Hosts">
                    <SettingsRow
                      icon={EyeIcon}
                      title="Show in Gots"
                      checked={show}
                      onCheckedChange={setShow}
                    />
                    <SettingsRow icon={SlidersHorizontalIcon} title="Advanced settings" />
                    <SettingsRow
                      icon={Trash2Icon}
                      title={`Delete ${name}`}
                      danger
                      onClick={() => setSheet("delete")}
                    />
                  </SettingsSection>
                </>
              )}
            </>
          )}
          {tab === "upcoming" &&
            (start === "upcomingreading" ? (
              <Upcoming name={name} jobs={undefined} />
            ) : (
              <div className="flex flex-col gap-4">
                {Object.entries(ROUTINES).map(([group, items]) => (
                  <SettingsSection key={group} title={group}>
                    {items.map((r) => (
                      <SettingsRow key={r.name} icon={CalendarIcon} title={r.name} value={r.when} />
                    ))}
                  </SettingsSection>
                ))}
              </div>
            ))}
          {tab === "browser" && <DevicesTab start={start} name={name} />}
        </div>
      </main>
      {sheet === "picture" && (
        <BottomSheet
          label={`${name}’s face`}
          onClose={() => setSheet("")}
          className="max-h-[90dvh]"
        >
          <FaceMaker
            name={name}
            face={face}
            others={BOTS.filter((other) => other.id !== bot.id)}
            onCancel={() => setSheet("")}
            onSave={(next) => {
              setFace(next)
              setSheet("")
            }}
          />
        </BottomSheet>
      )}
      {sheet === "file" && (
        <Previewer
          key={file}
          files={[
            { key: file, name: file, type: "text/markdown", from: name, text: FILE_TEXT[file] },
          ]}
          index={0}
          onIndex={() => undefined}
          onClose={() => setSheet("")}
          onSave={async () => undefined}
          onRemove={async () => undefined}
          start={{ note: "write" }}
        />
      )}
      {sheet === "delete" && (
        <AskOnce
          title={`Delete ${name}?`}
          body="Its files and routines on its Hermes host are deleted too. This can’t be undone."
          yes="Delete"
          no="Cancel"
          onYes={() => setSheet("")}
          onNo={() => setSheet("")}
        />
      )}
      {toast && <Toast>{toast}</Toast>}
    </HubScope>
  )
}

const PHONE_WAITING = { message: "Unlock the banking app with your fingerprint.", session: "s1" }

/** A phone's home screen drawn for the story, at DroidPod's picture size. */
function phoneHome() {
  const apps = [
    "#e8453c",
    "#4285f4",
    "#34a853",
    "#fbbc05",
    "#7e57c2",
    "#00897b",
    "#f06292",
    "#5d4037",
  ]
  const icons = apps
    .map((fill, i) => {
      const x = 42 + (i % 4) * 76
      const y = 520 + Math.floor(i / 4) * 92
      return `<rect x="${x}" y="${y}" width="56" height="56" rx="16" fill="${fill}"/>`
    })
    .join("")
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="780" font-family="sans-serif">
<rect width="360" height="780" fill="#1d2733"/><text x="180" y="190" font-size="64" fill="#fff" text-anchor="middle">9:41</text>
<text x="180" y="226" font-size="16" fill="#c9d1db" text-anchor="middle">Friday, 25 December</text>${icons}
<rect x="36" y="712" width="288" height="44" rx="22" fill="#2c3846"/></svg>`,
  )}`
}

/** The bot's phone over the whole app, with the bot stuck on a step only you can do. */
function PhonePage({ bot, taken }: { bot: Bot; taken: boolean }) {
  const [held, setHeld] = useState(taken)
  return (
    <HubScope bot={bot} className="relative flex size-full flex-col bg-background text-foreground">
      <PhoneScreen
        name={bot.name}
        frame={{
          held,
          waiting: held ? undefined : PHONE_WAITING,
          frame: "1",
          image: phoneHome(),
          width: 360,
          height: 780,
          screenWidth: 1080,
          screenHeight: 2340,
        }}
        onHold={setHeld}
        onAct={() => Promise.resolve(true)}
        onOwner={() => undefined}
        onUnpair={() => undefined}
        onClose={() => undefined}
      />
    </HubScope>
  )
}

/** One tab of your Chrome over the whole app, stuck at a sign-in, watched or taken over. */
function TabPage({ bot, taken }: { bot: Bot; taken: boolean }) {
  const [held, setHeld] = useState(taken)
  // The page takes the screen's own size while it is yours, as Chrome gives it.
  const [fit, setFit] = useState<Size>(WINDOW)
  const size = held ? fit : WINDOW
  return (
    <HubScope bot={bot} className="relative flex size-full flex-col bg-background text-foreground">
      <BrowseScreen
        name={bot.name}
        frame={{ ...CHROME_TABS[0], held, frame: "1", image: signIn(size), ...size }}
        field={taken ? { label: "Password", multiline: false, secret: true } : undefined}
        onHold={setHeld}
        onAct={(action) => {
          if (action.type === "fit") setFit({ width: action.width, height: action.height })
          return Promise.resolve(true)
        }}
        onShut={() => undefined}
        onClose={() => undefined}
      />
    </HubScope>
  )
}

/**
 * The host's own settings pages over the profile, or the list of them and the Gots ntfy page, which
 * Advanced settings opens as its own page.
 */
function AdvancedPage({ bot }: { bot: Bot }) {
  return (
    <HubScope bot={bot} className="relative flex size-full flex-col bg-background text-foreground">
      <main className="min-h-0 flex-1 overflow-y-auto px-4">
        <ProfileFrame
          name={bot.name}
          back="Profile"
          title="Advanced settings"
          onBack={() => undefined}
        >
          <AdvancedSettingsList ntfy />
        </ProfileFrame>
      </main>
    </HubScope>
  )
}

/**
 * The bot's own connection over the profile: its address and API key, with Save and Cancel on the
 * page floor.
 */
function ConnectionPage({ bot }: { bot: Bot }) {
  return (
    <HubScope bot={bot} className="relative flex size-full flex-col bg-background text-foreground">
      <main className="min-h-0 flex-1 overflow-y-auto px-4">
        <HostConnectionEditor
          hostUrl="https://home.example:8642/v1"
          title="Connection"
          backTo="Advanced settings"
        />
      </main>
    </HubScope>
  )
}

/**
 * One of the host's own settings pages over the profile: Delegation led by its subagent model, or
 * General for a searched pick and a key the host opens only when it starts.
 */
function SettingsPage({ start, bot }: { start: SettingsStart; bot: Bot }) {
  const general = start === "settingspick" || start === "settingsedit"
  const [block, setBlock] = useState(general ? GENERAL : DELEGATION)
  const title = general ? "General" : "Delegation"
  const read: HostSettingsRead =
    start === "settingsreading"
      ? { state: "reading" }
      : start === "settingsfailed"
        ? { state: "failed", said: "Couldn’t reach Hermes’s host." }
        : start === "settingsnone"
          ? { state: "none" }
          : { state: "read", block }
  return (
    <HubScope bot={bot} className="relative flex size-full flex-col bg-background text-foreground">
      <main className="min-h-0 flex-1 overflow-y-auto px-4">
        <ProfileFrame name={bot.name} back="Profile" title={title} onBack={() => undefined}>
          <HostSettingsView
            name={bot.name}
            title={title}
            read={read}
            opened={
              start === "settingspick"
                ? "timezone"
                : start === "settingsedit"
                  ? "max_concurrent_sessions"
                  : undefined
            }
            lead={
              !general && (
                <SettingsSection title="Subagents">
                  <SettingsRow icon={NetworkIcon} title="Subagent model" value="Same as Model" />
                </SettingsSection>
              )
            }
            onWrite={async (key, value) => {
              setBlock((now) => {
                const values = { ...now.values }
                if (value === null) delete values[key]
                else values[key] = value as GeneralSettings["values"][string]
                return { ...now, values }
              })
              return true
            }}
            onRetry={() => undefined}
          />
        </ProfileFrame>
      </main>
    </HubScope>
  )
}
