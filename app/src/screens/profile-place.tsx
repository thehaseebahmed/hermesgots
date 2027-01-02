/**
 * The bot profile with a real bot (`docs/specs/profile.md`): its face and name, Right now, its three
 * files, its models, notifications and delete, then the Upcoming and Devices tabs. Every control
 * stands on a route the bot's plugin advertises, and a row the host hasn't got stays hidden.
 *
 * What it can use opens its Gots pages (Skills, Tools and Providers), and Advanced settings opens
 * its own page listing the Gots ntfy page and the host's own Hermes settings pages; each opens over
 * the profile at its own address. The Devices tab opens the browser's settings page from its Browser
 * row, with Back returning there. The Delegation page leads with the model its subagents run on.
 */
import {
  AudioLinesIcon,
  BellOffIcon,
  BrainIcon,
  CpuIcon,
  HeartIcon,
  LifeBuoyIcon,
  LogInIcon,
  NetworkIcon,
  PencilIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  UserIcon,
  type LucideIcon,
  KeyRoundIcon,
  SparklesIcon,
  WrenchIcon,
} from "lucide-react"
import { lazy, Suspense, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { offersHostSttGuide, type HostGuideEntry } from "@/lib/host-stt-guide"
import { readDictation } from "@/chat-next/api"
import { Button } from "@/components/ui/button"

import { Banner } from "@/components/banner"
import { BotCoin } from "@/components/bot-coin"
import type { Bot } from "@/components/bots"
import { FaceMaker } from "@/components/face-maker"
import { HostConnectionEditor } from "@/components/host-agents-parts"
import { HostSettings } from "@/components/host-settings"
import { McpPage } from "@/components/mcp-page"
import { NtfyPage } from "@/components/ntfy-page"
import { WebBrowserPage } from "@/components/web-browser-page"
import type { HostGuideStep, HostGuideRoute } from "@/components/host-stt-guide"
import { ProvidersPage } from "@/components/providers-page"
import { SkillsPage } from "@/components/skills-page"
import { ModelChooser } from "@/components/model-picker"
import { BrowseTabPage } from "@/components/browse-page"
import { DevicesTab } from "@/components/devices-page"
import { PhonePage } from "@/components/phone-page"
import { Presence } from "@/components/presence"
import { Previewer } from "@/components/previewer"
import { AdvancedSettingsList, ProfileFrame, Upcoming } from "@/components/profile-pages"
import {
  FileTiles,
  NOT_SET,
  ProfileSkeleton,
  ProfileTabs,
  ProfileTop,
  RightNow,
  SettingsRow,
  SettingsSection,
  type ProfileTab,
} from "@/components/profile-parts"
import { OptionsMenu } from "@/components/options-menu"
import { AskOnce, BottomSheet, SheetRow } from "@/components/sheets"
import { renameBot } from "@/lib/bots"
import { BROWSE_FEATURE, SETUP_PROMPT } from "@/lib/browse"
import { cronJobsOf } from "@/lib/cron-jobs"
import {
  db,
  deleteHostBots,
  deleteProfile,
  forgetHostCaches,
  updateProfile,
  writeSetting,
  speechSetupKey,
  type ModelChoice,
  type Profile,
} from "@/lib/db"
import { faceOf } from "@/lib/face"
import { isDefaultProfile, profileSlugOf } from "@/lib/hermes"
import { CONFIG_TAB_IDS, CONFIG_TABS, readConfig, writeConfig } from "@/lib/host-config"
import { normalizeWebAddress } from "@/lib/host-url"
import { orphanHostAddresses } from "@/lib/host-rules"
import {
  NTFY_FEATURE,
  subpageBack,
  subpageOffered,
  subpageTitle,
  type ProfileSubpage,
} from "@/lib/profile-subpages"
import { accountRows, LLM_ACCOUNTS } from "@/lib/llm-accounts"
import { useProviderAccounts } from "@/lib/llm-accounts-host"
import { LLM_PROVIDERS, providerRows } from "@/lib/llm-providers"
import { useProviders } from "@/lib/providers-host"
import { STT_KEYS, sttProviderRows } from "@/lib/stt-providers"
import { useSttProviders } from "@/lib/stt-host"
import {
  SPEECH_MODEL,
  changeSpeech,
  readSpeech,
  speechDetail,
  speechLine,
  speechMenu,
  speechPick,
  type SpeechRead,
} from "@/lib/speech-host"
import { rowOn } from "@/lib/settings-values"
import { useRead, type Read } from "@/lib/use-read"
import { MCP_FEATURES } from "@/lib/mcp-host"
import { SKILL_FEATURES } from "@/lib/skills-host"
import { samePick } from "@/lib/model-pick"
import { usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { pluginOutdated } from "@/lib/plugin-version"
import {
  deleteHostProfile,
  readDelegation,
  readFallbacks,
  readProfileFiles,
  removeProfileFile,
  saveDelegation,
  saveFallbacks,
  setHostModel,
  writeProfileFile,
  type ProfileFile,
  type ProfileFileId,
} from "@/lib/profile-host"
import { editedWhen, tileIds, words } from "@/lib/profile-words"
import { setBotMuted } from "@/lib/push"
import { syncNow } from "@/lib/sync"
import { tell } from "@/lib/tell"
import { useModelMenu } from "@/lib/use-model-menu"
import { useAllProfiles, useProfile } from "@/lib/shared-records"
import { useHostRead } from "@/screens/host-reads"
import { play } from "@/lib/sounds"

const HostSttGuide = lazy(() =>
  import("@/components/host-stt-guide").then((m) => ({ default: m.HostSttGuide })),
)
const HostSttSetupCheck = lazy(() =>
  import("@/components/host-stt-guide").then((m) => ({ default: m.HostSttSetupCheck })),
)
const GuideTip = lazy(() =>
  import("@/components/setup-guide-tip").then((m) => ({ default: m.GuideTip })),
)

/** The host key Dictation's switch writes. */
const DICTATION_KEY = "stt.enabled"
/** The model chooser's heading for each row that opens it. */
const CHOOSER_TITLES = {
  model: "Model",
  fallback: "Fallback model",
  subagent: "Subagent model",
  speech: "Speech to text",
} as const

/** The three files, as the profile names them and in its order. */
const FILES: { id: ProfileFileId; title: string; icon: LucideIcon }[] = [
  { id: "soul", title: "Soul", icon: HeartIcon },
  { id: "user", title: "User", icon: UserIcon },
  { id: "memory", title: "Memory", icon: BrainIcon },
]

type Sheet =
  | { kind: "more" }
  | { kind: "picture" }
  | { kind: "file"; id: string }
  | { kind: "model" }
  | { kind: "fallback" }
  | { kind: "subagent" }
  | { kind: "speech" }
  | { kind: "delete" }

export interface ProfilePlaceOptions {
  replayHostStt?: boolean
  onReplayHandled?: () => void
  /** Whether the profile is the page shown: the hook stays mounted, and reads only then. */
  onScreen: boolean
  tab: ProfileTab
  /** The same counts as Threads' Today view, so the tiles agree with it. */
  counts: { waiting: number; working: number; later: number }
  /** The host's cron jobs as Threads last read them; undefined until the first answer. */
  jobs: unknown[] | undefined
  onTab: (tab: ProfileTab) => void
  /** The page open over the profile: Advanced settings, Skills, or a Hermes settings page from it. */
  settings?: ProfileSubpage
  backTo?: string
  /** Opens one of those pages, or leaves it for the profile. */
  onSettings: (page: ProfileSubpage | undefined) => void
  /** Opens the Marketplace on one kind's tab. */
  onMarket: (tab: "skills" | "mcp") => void
  /** The tab of your Chrome its own page shows. */
  browserTab?: number
  onBrowserTab: (tab: number) => void
  onBack: () => void
  onThreads: () => void
  /** Opens one of the bot's routines, from the Upcoming tab. */
  onRoutine: (id: string) => void
  /** Opens a new chat with these words in its box, unsent. */
  onNewChat: (words: string, practice?: "host-stt") => void
  /** Moves to another bot before this one is deleted. */
  onLeave: (next: Bot) => Promise<void> | void
}

/** The profile's page, and the sheets it draws over the whole hub. */
export function useProfilePlace(bot: Bot, bots: Bot[], options: ProfilePlaceOptions) {
  const { onScreen, tab, counts, jobs, onTab, onBack, onThreads, onRoutine, onLeave } = options
  const { settings, onSettings } = options
  const setUpBrowse = () => options.onNewChat(SETUP_PROMPT)
  const profile = useProfile(bot.id)
  const baseUrl = onScreen ? profile?.baseUrl : undefined
  const apiKey = onScreen ? profile?.apiKey : undefined
  const host = useMemo<HostConnection | undefined>(
    () => (baseUrl !== undefined && apiKey !== undefined ? { baseUrl, apiKey } : undefined),
    [baseUrl, apiKey],
  )
  const info = usePluginInfo(host)
  const has = (feature: string) => Boolean(info?.features.includes(feature))
  const unlinked = Boolean(profile && !profile.hostId)
  const page =
    settings &&
    subpageOffered(settings, has, unlinked) &&
    (settings === "connection" || settings === "advanced" || Boolean(host))
      ? settings
      : undefined
  const [sheet, setSheet] = useState<Sheet>()
  const [guide, setGuide] = useState<{
    step: HostGuideStep
    route?: HostGuideRoute
    provider?: string
    entry?: HostGuideEntry
  }>()
  // Coaching state belongs to this bot’s visible profile, not to the app-wide hub.
  const guideScope = onScreen && tab === "profile" ? bot.id : undefined
  const [previousGuideScope, setPreviousGuideScope] = useState(guideScope)
  if (previousGuideScope !== guideScope) {
    setPreviousGuideScope(guideScope)
    setGuide(undefined)
  }
  // Follow the visible subpage, not an individual navigation button. Browser/Android Back and
  // the existing configured provider rows take the same path as the guide's own highlighted row.
  const [previousPage, setPreviousPage] = useState(page)
  if (previousPage !== page) {
    setPreviousPage(page)
    if (previousGuideScope === guideScope && guide) {
      if (page === "providers" && guide.step === "add-provider") {
        setGuide({ ...guide, step: "providers" })
      } else if (previousPage === "providers" && !page) {
        if (guide.step === "return") setGuide({ ...guide, step: "model" })
        else if (guide.step === "providers") setGuide({ ...guide, step: "add-provider" })
      } else if (page || (previousPage === "stt" && guide.step === "offer")) {
        setGuide(undefined)
      }
    }
  }
  const practiceRead = useRef<AbortController | null>(null)
  const [checkingGuide, setCheckingGuide] = useState<typeof guide>()
  const checkingPractice = !!guide && checkingGuide === guide
  const cancelPractice = () => {
    practiceRead.current?.abort()
    practiceRead.current = null
    setCheckingGuide(undefined)
  }
  // Abort on a change of guide, page, bot, evidence source or unmount. An old response can
  // never navigate after dismissal; a new request has its own controller, not a shared flag.
  useLayoutEffect(
    () => () => {
      if (practiceRead.current) {
        practiceRead.current.abort()
        practiceRead.current = null
        setCheckingGuide(undefined)
      }
    },
    [guide, guideScope, page, host, sheet],
  )
  const exitGuide = () => {
    cancelPractice()
    setGuide(undefined)
  }
  const tabBody = useRef<HTMLDivElement>(null)
  const menuFrom = useRef<HTMLElement | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)

  const files = useHostRead(host, {
    offered: has("profile_files"),
    read: (h, signal) => readProfileFiles(h, signal),
    key: `files:${bot.id}`,
    cache: { kind: "profile-files", item: bot.id },
  })
  const [savedFiles, setSavedFiles] = useState<{ key: string; files: ProfileFile[] }>()
  const shownFiles = savedFiles?.key === bot.id ? savedFiles.files : files.value
  const models = useModelMenu(host, has("host_model"))
  const fallbacks = useHostRead(host, {
    offered: has("fallbacks"),
    read: (h, signal) => readFallbacks(h, signal),
    key: `fallbacks:${bot.id}`,
    cache: { kind: "fallbacks", item: bot.id },
  })
  const [chain, setChain] = useState<{ key: string; picks: ModelChoice[] }>()
  const shownChain = chain?.key === bot.id ? chain.picks : fallbacks.value
  // The Delegation page leads with the model its subagents run on, which the host keeps apart from
  // the page's own keys; picking one needs the host's model menu, so both routes must be there.
  const subagentOffered = settings === "delegation" && has("delegation_model") && has("host_model")
  const delegation = useHostRead(host, {
    offered: subagentOffered,
    read: (h, signal) => readDelegation(h, signal),
    key: `delegation:${bot.id}`,
    cache: { kind: "delegation", item: bot.id },
  })
  const [subagent, setSubagent] = useState<{ key: string; pick?: ModelChoice }>()
  const shownSubagent =
    subagent?.key === bot.id ? { pick: subagent.pick, custom: false } : delegation.value

  const pickSubagent = async (pick: ModelChoice | undefined) => {
    setSheet(undefined)
    if (!host || !shownSubagent) return
    const same = pick ? samePick(pick, shownSubagent.pick) : !shownSubagent.pick
    if (same && !shownSubagent.custom) return
    try {
      const saved = await saveDelegation(host, pick)
      setSubagent({ key: bot.id, pick: saved })
    } catch (error) {
      tell.error(words(error, "Couldn’t change the subagent model."))
    }
  }

  const routines = useMemo(() => cronJobsOf({ jobs: jobs ?? [] }).filter((j) => j.enabled), [jobs])
  const outdated = pluginOutdated(profile?.pluginVersion, profile?.runtime)
  const name = bot.name
  const others = bots.filter((b) => b.id !== bot.id)
  // The maker counts hidden profiles too; navigation and deletion still use the visible roster.
  const allProfiles = useAllProfiles()
  const otherFaces = allProfiles
    ? allProfiles
        .filter((one) => one.id !== bot.id)
        .map((one) => ({ name: one.name, face: faceOf(one.face, one.id, one.runtime) }))
    : others
  // Unlinking a host removes every bot it linked, so the hub can only move to a bot on another host.
  const hostOf = allProfiles && new Map(allProfiles.map((one) => [one.id, one.hostId]))
  const deleting = deleteWords(profile, has("profiles_delete"))
  const stays =
    deleting?.kind === "unlink"
      ? others.filter((b) => hostOf && hostOf.get(b.id) !== profile?.hostId)
      : others

  const startRename = () => {
    setSheet(undefined)
    setDraft(name)
    setRenaming(true)
  }
  const saveName = async () => {
    const next = draft.trim()
    if (!profile || busy) return
    if (!next || next === name) {
      setRenaming(false)
      return
    }
    setBusy(true)
    try {
      await renameBot(profile, next)
      play("success")
      setRenaming(false)
    } catch (error) {
      tell.error(words(error, "Couldn’t rename it."))
    } finally {
      setBusy(false)
    }
  }

  const pickModel = async (pick: ModelChoice | undefined) => {
    setSheet(undefined)
    if (!host || !pick || samePick(pick, models.own)) return
    try {
      const chosen = await setHostModel(host, pick)
      models.applyChoice(chosen)
      models.reread()
    } catch (error) {
      tell.error(words(error, "Couldn’t change its model."))
    }
  }
  const pickFallback = async (pick: ModelChoice | undefined) => {
    setSheet(undefined)
    // A chain not read yet is unknown, never empty: nothing is sent in its place.
    if (!host || !shownChain) return
    const now = shownChain
    // The row is the first fallback: a pick takes its place and the rest stay after it; none clears
    // the chain, so the bot then runs on its own model alone, as the row said.
    const next = pick ? [pick, ...now.slice(1).filter((one) => !samePick(one, pick))] : []
    if (pick && samePick(pick, now[0])) return
    try {
      setChain({ key: bot.id, picks: await saveFallbacks(host, next) })
    } catch (error) {
      tell.error(words(error, "Couldn’t change its fallback model."))
    }
  }

  const providers = useProviders(host, name, has(LLM_PROVIDERS) && !settings)
  const accountsOn = has(LLM_ACCOUNTS) && !settings
  const accounts = useProviderAccounts(host, name, accountsOn)
  // Dictation's switch is the host's own `stt.enabled`, read from its Speech-to-text tab.
  const hearing = has(CONFIG_TABS.stt.feature) && !settings && host
  const stt = useRead(
    (signal) =>
      hearing ? readConfig(host, "stt", signal) : new Promise<undefined>(() => undefined),
    `Couldn’t read ${name}’s dictation.`,
    hearing ? `${host.baseUrl}\n${host.apiKey}` : "",
  )
  const sttBlock = stt.read.state === "read" ? stt.read.value : undefined
  const hears = sttBlock?.fields.some((f) => f.key === DICTATION_KEY) ? sttBlock : undefined
  // The model its takes are heard on — who hears them, and on what — read from the host's own
  // speech settings, which is the catalogue its Dictation tab measures.
  const speechModelOn = has(SPEECH_MODEL) && !settings && host
  const speechModel = useRead<SpeechRead>(
    (signal) =>
      speechModelOn ? readSpeech(speechModelOn, signal) : new Promise<SpeechRead>(() => undefined),
    `Couldn’t read ${name}’s speech model.`,
    speechModelOn ? `${speechModelOn.baseUrl}\n${speechModelOn.apiKey}` : "",
  )
  const shownSpeech = speechModel.read.state === "read" ? speechModel.read.value : undefined
  const setupOffered = offersHostSttGuide(info?.features)
  // An explicit Settings visit is independent of the first-enable marker. Consume its intent
  // once so returning from Providers or navigating Back does not restart a dismissed guide.
  const replay = !!(options.replayHostStt && guideScope && info !== undefined)
  const [claimedReplay, setClaimedReplay] = useState(false)
  if (replay !== claimedReplay) {
    setClaimedReplay(replay)
    if (replay && setupOffered) setGuide({ step: "offer", entry: "settings-guides" })
  }
  const consumeReplay = useEffectEvent(() => {
    if (!setupOffered) tell.error("This host’s speech guide isn’t available.")
    options.onReplayHandled?.()
  })
  useLayoutEffect(() => {
    if (replay) consumeReplay()
  }, [replay])
  const checkingSetup = stt.read.state !== "read" || speechModel.read.state !== "read"
  const setupFailed = stt.read.state === "failed" || speechModel.read.state === "failed"
  const setupSeen = useLiveQuery(
    async () =>
      onScreen ? Boolean((await db.settings.get(speechSetupKey(bot.id)))?.value) : false,
    [bot.id, onScreen],
  )
  const [hearSaving, setHearSaving] = useState(false)
  const rememberSetup = () =>
    db.transaction("rw", db.profiles, db.settings, async () => {
      if (await db.profiles.get(bot.id)) await writeSetting(speechSetupKey(bot.id), true)
    })
  const advanceAfterModel = (provider: string) =>
    setGuide((old) =>
      old?.step === "model"
        ? { ...old, provider, step: hears && rowOn(hears, DICTATION_KEY) ? "practice" : "enable" }
        : old,
    )
  const pickSpeech = async (pick: ModelChoice | undefined) => {
    setSheet(undefined)
    if (!host || !shownSpeech || !pick) return
    const held = shownSpeech.providers.find((one) => one.name === pick.provider)
    try {
      if (guide?.step === "model" || !(held?.chosen && held.inUse === pick.model)) {
        const updated = await changeSpeech(
          host,
          pick.provider,
          pick.model,
          shownSpeech.provider.name,
          guide?.step === "model",
        )
        speechModel.keep(updated)
        const actual = updated.providers.find((one) => one.name === pick.provider)
        if (guide && actual?.inUse !== pick.model) {
          if (guide) tell.error("The host hasn’t confirmed that model yet. Choose it again.")
          return
        }
      }
      advanceAfterModel(pick.provider)
    } catch (error) {
      tell.error(words(error, "Couldn’t change its speech model."))
    }
  }
  const interceptSetup = async (key: string, value: unknown) => {
    if (key !== DICTATION_KEY || !setupOffered) return false
    if (value === false) {
      await rememberSetup()
      return false
    }
    if (value === true && !guide && !(await db.settings.get(speechSetupKey(bot.id)))?.value) {
      setGuide({
        step: "offer",
        entry: settings === "stt" ? "host-stt-advanced" : "host-stt-enable",
      })
      return true
    }
    return false
  }
  const setHearing = async (on: boolean, direct = false) => {
    if (!host) return
    setHearSaving(true)
    try {
      if (!direct && (await interceptSetup(DICTATION_KEY, on))) return
      const block = await writeConfig(host, "stt", DICTATION_KEY, on)
      stt.keep(block)
      if (on && block && rowOn(block, DICTATION_KEY)) {
        await rememberSetup()
        speechModel.again()
        setGuide((old) => (old?.step === "enable" ? { ...old, step: "practice" } : old))
      }
    } catch (error) {
      tell.error(words(error, "Couldn’t change dictation."))
    } finally {
      setHearSaving(false)
    }
  }
  const guideLocal = Boolean(
    shownSpeech?.providers.some((p) => p.name === "local" && p.models.length),
  )
  const guideCloud = Boolean(
    shownSpeech?.providers.some(
      (p) => p.name !== "local" && p.models.length && (has(STT_KEYS) || !p.keyless),
    ),
  )
  const readyCloud = Boolean(
    shownSpeech?.providers.some((p) => p.name !== "local" && p.models.length && !p.keyless),
  )
  const chooseRoute = (route: HostGuideRoute) => {
    setGuide({ route, step: route === "local" || !has(STT_KEYS) ? "model" : "add-provider" })
  }
  const startGuide = () => {
    if (settings) options.onTab("profile")
    if (shownSpeech && guideLocal !== guideCloud) chooseRoute(guideLocal ? "local" : "cloud")
    else setGuide({ step: "route" })
  }
  const openProviders = () => onSettings("providers")
  const returnFromSettings = () => onSettings(undefined)
  const saveConnection = async ({
    address,
    apiKey,
  }: {
    address: string
    apiKey: string
  }) => {
    if (!profile || profile.hostId) return
    const baseUrl = address.trim()
    if (!baseUrl || !normalizeWebAddress(baseUrl)) {
      tell.error("Enter a valid address")
      return
    }
    const oldBaseUrl = profile.baseUrl
    const key = apiKey.trim()
    try {
      await updateProfile(profile.id, { baseUrl, ...(key ? { apiKey: key } : {}) })
      const remaining = (await db.profiles.toArray()).map((row) => row.baseUrl)
      await forgetHostCaches(orphanHostAddresses([oldBaseUrl], remaining))
      void syncNow()
      returnFromSettings()
    } catch (error) {
      tell.error(words(error, "Couldn’t update its connection."))
    }
  }
  const practice = async () => {
    if (!host || guide?.step !== "practice" || !guide.provider || practiceRead.current) return
    const controller = new AbortController()
    practiceRead.current = controller
    setCheckingGuide(guide)
    const active = () => practiceRead.current === controller && !controller.signal.aborted
    try {
      const readiness = await readDictation(
        { server: host.baseUrl, key: host.apiKey },
        controller.signal,
      )
      if (!active()) return
      if (!readiness.ready || readiness.provider !== guide.provider) {
        tell.error(
          "Hermes hasn’t confirmed this speech provider is ready. Check its model and try again.",
        )
        return
      }
      exitGuide()
      void rememberSetup().catch(() => undefined)
      options.onNewChat("", "host-stt")
    } catch {
      if (active()) tell.error("Couldn’t check speech-to-text readiness. Try again.")
    } finally {
      if (active()) {
        practiceRead.current = null
        setCheckingGuide(undefined)
      }
    }
  }
  const keyed =
    providers.read.state === "read" ? providerRows(providers.read.value).filter((r) => r.value) : []
  // The provider accounts the host holds a sign-in for: a row each, as the Providers page lists
  // them under its Accounts caption. A signed-out account is not one of the bot's providers yet.
  const accountKeyed =
    accountsOn && accounts.read.state === "read"
      ? accountRows(accounts.read.value).filter((row) => row.value)
      : []
  // Speech-to-text providers live under the same Providers caption, read where the host writes keys.
  const speechOn = has(STT_KEYS) && !settings
  const speech = useSttProviders(host, name, speechOn)
  const speechRows =
    speechOn && speech.read.state === "read"
      ? sttProviderRows(
          speech.read.value,
          providers.read.state === "read" ? providers.read.value : undefined,
        ).filter((row) => row.configured)
      : []

  // The host's own settings pages, as many as its plugin carries.
  const pages = CONFIG_TAB_IDS.filter((one) => has(CONFIG_TABS[one].feature))
  const ntfy = has(NTFY_FEATURE)
  const advanced = pages.length > 0 || ntfy || unlinked
  const remove = async () => {
    setSheet(undefined)
    if (!profile || !host || !deleting) return
    const next = stays[0]
    if (!next) return
    try {
      if (deleting.kind === "host") await deleteHostProfile(host, profileSlugOf(profile))
      // The hub moves first, so it never shows a bot that's gone.
      await onLeave(next)
      if (deleting.kind === "unlink") await deleteHostBots(profile.hostId!)
      else await deleteProfile(profile.id)
      if (deleting.kind === "unlink") void syncNow()
    } catch (error) {
      tell.error(words(error, "Couldn’t delete it."))
    }
  }

  const fileOpen = sheet?.kind === "file" ? FILES.find((f) => f.id === sheet.id) : undefined
  const fileHeld = fileOpen ? shownFiles?.find((f) => f.id === fileOpen.id) : undefined

  const parent = page ? subpageBack(page) : undefined
  const backWord =
    page === "webBrowser"
      ? "Devices"
      : (options.backTo ?? (parent ? subpageTitle(parent) : "Profile"))
  // A tab of your Chrome, or the phone, covers the whole app, so it is drawn over the hub rather than in its page.
  const body =
    page === "browserTab" || page === "phone" ? null : page === "connection" ? (
      profile && (
        <HostConnectionEditor
          key={`${bot.id}:connection`}
          hostUrl={profile.baseUrl}
          title={subpageTitle("connection")}
          backTo={backWord}
          validateOnSave
          onBack={returnFromSettings}
          onSave={saveConnection}
        />
      )
    ) : page ? (
      <ProfileFrame
        name={name}
        back={backWord}
        title={subpageTitle(page)}
        onBack={returnFromSettings}
      >
        {page === "skills" ? (
          <SkillsPage
            key={bot.id}
            name={name}
            host={host!}
            has={has}
            onMarket={() => options.onMarket("skills")}
          />
        ) : page === "tools" ? (
          <McpPage
            key={bot.id}
            botId={bot.id}
            name={name}
            host={host!}
            has={has}
            onMarket={() => options.onMarket("mcp")}
          />
        ) : page === "webBrowser" ? (
          <WebBrowserPage
            key={bot.id}
            id={bot.id}
            name={name}
            host={host!}
            browses={has(BROWSE_FEATURE)}
            onSetUp={setUpBrowse}
          />
        ) : page === "providers" ? (
          <ProvidersPage
            key={bot.id}
            name={name}
            host={host!}
            llmOn={has(LLM_PROVIDERS)}
            accountsOn={has(LLM_ACCOUNTS)}
            sttOn={has(STT_KEYS)}
            guide={
              guide?.step === "providers"
                ? {
                    onReady: () =>
                      setGuide((old) =>
                        old?.step === "providers" ? { ...old, step: "return" } : old,
                      ),
                    onClose: exitGuide,
                  }
                : undefined
            }
          />
        ) : page === "ntfy" ? (
          profile && <NtfyPage key={bot.id} name={name} profile={profile} />
        ) : page === "advanced" ? (
          <AdvancedSettingsList
            ntfy={ntfy}
            pages={pages}
            connection={
              unlinked && profile
                ? { baseUrl: profile.baseUrl, apiKey: profile.apiKey }
                : undefined
            }
            onOpen={onSettings}
          />
        ) : (
          <HostSettings
            key={`${bot.id}:${page}`}
            beforeWrite={page === "stt" ? interceptSetup : undefined}
            name={name}
            host={host!}
            tab={page}
            lead={
              page === "delegation" &&
              subagentOffered && (
                <SettingsSection title="Subagents">
                  <SettingsRow
                    icon={NetworkIcon}
                    title="Subagent model"
                    value={subagentWords(shownSubagent, delegation.failed)}
                    disabled={!shownSubagent || models.menu === null}
                    onClick={() => setSheet({ kind: "subagent" })}
                  />
                </SettingsSection>
              )
            }
          />
        )}
      </ProfileFrame>
    ) : (
      <ProfileFrame
        name={name}
        back={options.backTo ?? "Main chat"}
        onBack={onBack}
        onMore={(button) => {
          menuFrom.current = button
          setSheet((s) => (s?.kind === "more" ? undefined : { kind: "more" }))
        }}
      >
        {outdated && <Banner>{name}’s plugin is out of date. Update it on its host.</Banner>}
        <ProfileTop
          bot={bot}
          renaming={renaming}
          draft={draft}
          onDraft={setDraft}
          onPicture={() => setSheet({ kind: "picture" })}
          onRename={has("profiles_rename") ? startRename : undefined}
          onSave={() => void saveName()}
          onCancel={() => setRenaming(false)}
        />
        <ProfileTabs
          tab={tab}
          upcoming={routines.length || undefined}
          onTab={onTab}
          body={tabBody}
        />
        <div ref={tabBody} className="flex flex-col gap-5">
          {tab === "profile" &&
            (info === undefined ? (
              <ProfileSkeleton label={`Reading ${name}’s profile…`} />
            ) : (
              <>
                <RightNow {...counts} onOpen={onThreads} />
                {has("profile_files") &&
                  (files.failed && !shownFiles ? (
                    <p className="text-sm text-muted-foreground">{files.said}</p>
                  ) : (
                    <FileTiles
                      disabled={!shownFiles}
                      files={tileIds(
                        FILES.map((f) => f.id),
                        info?.runtime,
                      ).map((tile) => {
                        const { id, title, icon } = FILES.find((f) => f.id === tile)!
                        const file = shownFiles?.find((f) => f.id === id)
                        return {
                          title,
                          // The file's own name on the host, for the tile's spoken name.
                          sub: file?.path || title,
                          icon,
                          when: shownFiles ? editedWhen(file) : "…",
                        }
                      })}
                      onOpen={(title) => {
                        const file = FILES.find((f) => f.title === title)
                        if (file && shownFiles) setSheet({ kind: "file", id: file.id })
                      }}
                    />
                  ))}
                {(has("host_model") || has("fallbacks") || Boolean(speechModelOn)) && (
                  <SettingsSection title="Models">
                    {has("host_model") && (
                      <SettingsRow
                        icon={CpuIcon}
                        title="Model"
                        value={
                          models.menu === null ? "Couldn’t read it" : (models.menu?.model ?? " ")
                        }
                        sub={models.stale ? "Couldn’t refresh it." : undefined}
                        onClick={() => setSheet({ kind: "model" })}
                      />
                    )}
                    {has("fallbacks") && (
                      <SettingsRow
                        icon={LifeBuoyIcon}
                        title="Fallback model"
                        value={chainWords(shownChain, fallbacks.failed)}
                        disabled={!shownChain}
                        onClick={() => setSheet({ kind: "fallback" })}
                      />
                    )}
                    {speechModelOn && (
                      <SettingsRow
                        icon={AudioLinesIcon}
                        title="Speech to text"
                        setupAnchor="host-stt-model"
                        value={speechWords(speechModel.read)}
                        disabled={!shownSpeech}
                        onClick={() => setSheet({ kind: "speech" })}
                      />
                    )}
                  </SettingsSection>
                )}
                {(has(SKILL_FEATURES.list) || has(MCP_FEATURES.list)) && (
                  <SettingsSection title="What it can use">
                    {has(SKILL_FEATURES.list) && (
                      <SettingsRow
                        icon={SparklesIcon}
                        title="Skills"
                        onClick={() => onSettings("skills")}
                      />
                    )}
                    {has(MCP_FEATURES.list) && (
                      <SettingsRow
                        icon={WrenchIcon}
                        title="Tools"
                        onClick={() => onSettings("tools")}
                      />
                    )}
                  </SettingsSection>
                )}
                {hears && (
                  <SettingsSection title="Dictation" setupAnchor="host-stt-dictation-card">
                    <SettingsRow
                      icon={AudioLinesIcon}
                      title="Host STT"
                      sub="Speech turns into text through Hermes"
                      setupAnchor="host-stt-enable"
                      checked={rowOn(hears, DICTATION_KEY)}
                      disabled={hearSaving || (setupOffered && setupSeen === undefined)}
                      onCheckedChange={(on) => void setHearing(on)}
                    />
                  </SettingsSection>
                )}
                {(has(LLM_PROVIDERS) || speechOn || accountsOn) && (
                  <SettingsSection title="Providers">
                    {accountKeyed.map((one) => (
                      <SettingsRow
                        key={one.target}
                        icon={LogInIcon}
                        title={one.title}
                        value={one.value}
                        onClick={openProviders}
                      />
                    ))}
                    {keyed.map((one) => (
                      <SettingsRow
                        key={one.target}
                        icon={KeyRoundIcon}
                        title={one.title}
                        value={`Key ${one.value}`}
                        onClick={openProviders}
                      />
                    ))}
                    {speechRows.map((one) => (
                      <SettingsRow
                        key={one.target}
                        icon={KeyRoundIcon}
                        title={one.title}
                        value={one.line}
                        onClick={openProviders}
                      />
                    ))}
                    <SettingsRow
                      icon={PlusIcon}
                      title="Add new provider"
                      setupAnchor="host-stt-add-provider"
                      sub={
                        providers.read.state === "failed"
                          ? "Couldn’t read its keys"
                          : accounts.read.state === "failed"
                            ? "Couldn’t read its accounts"
                            : undefined
                      }
                      onClick={openProviders}
                    />
                  </SettingsSection>
                )}
                <SettingsSection title="Notifications">
                  <SettingsRow
                    icon={BellOffIcon}
                    title={`Mute ${name}`}
                    sub="No alerts until you turn this off"
                    checked={Boolean(profile?.muted)}
                    onCheckedChange={(on) => void setBotMuted(bot.id, on)}
                  />
                </SettingsSection>
                {(deleting || advanced) && (
                  <SettingsSection title="Everything else">
                    {advanced && (
                      <SettingsRow
                        icon={SlidersHorizontalIcon}
                        title="Advanced settings"
                        onClick={() => onSettings("advanced")}
                      />
                    )}
                    {deleting && (
                      <SettingsRow
                        icon={Trash2Icon}
                        title={`Delete ${name}`}
                        sub={
                          stays.length
                            ? undefined
                            : others.length
                              ? "All your bots are on this host"
                              : "It’s your only bot"
                        }
                        danger
                        disabled={!stays.length}
                        onClick={() => setSheet({ kind: "delete" })}
                      />
                    )}
                  </SettingsSection>
                )}
              </>
            ))}
          {tab === "upcoming" && <Upcoming name={name} jobs={jobs} onOpen={onRoutine} />}
          {tab === "devices" && host && (
            <DevicesTab
              key={`devices:${bot.id}`}
              id={bot.id}
              name={name}
              host={host}
              info={info}
              has={has}
              onOpenSettings={() => onSettings("webBrowser")}
              onOpenBrowserTab={options.onBrowserTab}
              onSetUp={setUpBrowse}
              onOpenPhone={() => onSettings("phone")}
            />
          )}
        </div>
      </ProfileFrame>
    )

  const close = () => setSheet(undefined)
  const over = (
    <>
      {page === "phone" && (
        <PhonePage key={bot.id} name={name} host={host!} onClose={() => onSettings(undefined)} />
      )}
      {page === "browserTab" && (
        <BrowseTabPage
          key={`${bot.id}:${options.browserTab}`}
          name={name}
          host={host!}
          tab={options.browserTab}
          onClose={() => onSettings(undefined)}
        />
      )}
      <Presence>
        {sheet?.kind === "more" && (
          <OptionsMenu label={`More for ${name}`} title={name} anchor={menuFrom} onClose={close}>
            {has("profiles_rename") && (
              <SheetRow icon={PencilIcon} title="Rename" onClick={startRename} />
            )}
            <SheetRow
              icon={BellOffIcon}
              title={profile?.muted ? "Unmute notifications" : "Mute notifications"}
              onClick={() => {
                close()
                void setBotMuted(bot.id, !profile?.muted)
              }}
            />
          </OptionsMenu>
        )}
      </Presence>
      <Presence>
        {sheet?.kind === "picture" && (
          <BottomSheet label={`${name}’s face`} onClose={close} className="max-h-[90dvh]">
            <FaceMaker
              name={name}
              face={bot.face}
              others={otherFaces}
              onCancel={close}
              onSave={(face) => {
                close()
                void updateProfile(bot.id, { face }).then(() => syncNow())
              }}
            />
          </BottomSheet>
        )}
      </Presence>
      <Presence>
        {fileOpen && host && (
          <Previewer
            key={fileOpen.id}
            files={[
              {
                key: fileOpen.id,
                name: fileOpen.title,
                // A bot's files are markdown, though their names here carry no .md.
                type: "text/markdown",
                text: fileHeld?.text ?? "",
                line: fileHeld?.path || editedWhen(fileHeld),
              },
            ]}
            index={0}
            onIndex={() => undefined}
            onClose={close}
            start={{ note: "write" }}
            onSave={async (text) => {
              const next = await writeProfileFile(host, fileOpen.id, text)
              setSavedFiles({ key: bot.id, files: next })
            }}
            onRemove={
              fileHeld?.modified
                ? async () => {
                    const next = await removeProfileFile(host, fileOpen.id)
                    setSavedFiles({ key: bot.id, files: next })
                    close()
                  }
                : undefined
            }
          />
        )}
      </Presence>
      <Presence>
        {(sheet?.kind === "model" ||
          sheet?.kind === "fallback" ||
          sheet?.kind === "subagent" ||
          sheet?.kind === "speech") && (
          <BottomSheet
            label={CHOOSER_TITLES[sheet.kind]}
            onClose={close}
            className="max-h-[min(640px,85dvh)]"
          >
            <ModelChooser
              setupAnchor={
                sheet.kind === "speech" && guide?.step === "model"
                  ? "host-stt-model-refresh"
                  : undefined
              }
              botName={name}
              face={<BotCoin face={bot.face} label={name} size={32} still />}
              title={CHOOSER_TITLES[sheet.kind]}
              none={
                sheet.kind === "model"
                  ? null
                  : sheet.kind === "fallback"
                    ? { title: "No fallback", line: `Only ${name}’s own model` }
                    : sheet.kind === "subagent"
                      ? { title: "Same as Model", line: `Subagents run on ${name}’s own model` }
                      : null
              }
              menu={
                sheet.kind === "speech"
                  ? shownSpeech
                    ? speechMenu(shownSpeech)
                    : speechModel.read.state === "failed"
                      ? null
                      : undefined
                  : models.menu
              }
              catalog={sheet.kind === "speech" ? undefined : models.catalog}
              // The host's speech models are another catalogue: `local`'s carries a download and a
              // measurement instead of BenchLM's facts, which rank nothing here.
              detail={
                sheet.kind === "speech"
                  ? (provider, model) => speechDetail(shownSpeech, provider, model)
                  : undefined
              }
              ranked={sheet.kind !== "speech"}
              recent={
                sheet.kind === "model"
                  ? [...(models.own ? [models.own] : []), ...(shownChain ?? [])]
                  : sheet.kind === "fallback"
                    ? [...(shownChain ?? [])]
                    : sheet.kind === "subagent"
                      ? [...(models.own ? [models.own] : []), ...(shownChain ?? [])]
                      : []
              }
              chosen={
                sheet.kind === "model"
                  ? models.own
                  : sheet.kind === "fallback"
                    ? shownChain?.[0]
                    : sheet.kind === "subagent"
                      ? shownSubagent?.pick
                      : speechPick(shownSpeech)
              }
              onPick={(pick) =>
                void (sheet.kind === "model"
                  ? pickModel(pick)
                  : sheet.kind === "fallback"
                    ? pickFallback(pick)
                    : sheet.kind === "subagent"
                      ? pickSubagent(pick)
                      : pickSpeech(pick))
              }
              onRefresh={sheet.kind === "speech" ? speechModel.again : models.refresh}
              refreshing={sheet.kind !== "speech" && models.refreshing}
              onClose={close}
            />
            {sheet.kind === "speech" && guide?.step === "model" && (
              <Suspense fallback={null}>
                <GuideTip
                  anchor={
                    shownSpeech && speechMenu(shownSpeech)?.providers.length
                      ? "host-stt-model-list"
                      : "host-stt-model-refresh"
                  }
                  title={
                    shownSpeech && speechMenu(shownSpeech)?.providers.length
                      ? "Pick a model"
                      : "Refresh speech models"
                  }
                  body={
                    !shownSpeech || !speechMenu(shownSpeech)?.providers.length
                      ? "Tap Refresh to ask Hermes for its speech models again."
                      : guide.route === "local"
                        ? "Open Local, then select the model you want Hermes to run."
                        : "Open your configured speech provider and choose a model."
                  }
                  onClose={exitGuide}
                />
              </Suspense>
            )}
          </BottomSheet>
        )}
      </Presence>
      {onScreen &&
        guide &&
        !sheet &&
        (!page || page === "providers" || (page === "stt" && guide.step === "offer")) && (
          <Suspense fallback={null}>
            {guide.entry === "settings-guides" && guide.step === "offer" && checkingSetup ? (
              <HostSttSetupCheck
                failed={setupFailed}
                onClose={exitGuide}
                onRetry={() => {
                  stt.again()
                  speechModel.again()
                }}
              />
            ) : guide.step === "route" && (!shownSpeech || (!guideLocal && !guideCloud)) ? (
              <GuideTip
                alignAnchor="host-stt-dictation-card"
                anchor="host-stt-enable"
                title={
                  speechModel.read.state === "failed"
                    ? "Couldn’t read speech options"
                    : shownSpeech
                      ? "No speech models available"
                      : "Checking speech options"
                }
                body={
                  shownSpeech
                    ? "Hermes hasn’t offered a speech model. Check its configuration and retry."
                    : "When Hermes returns its speech options, you can choose where to process audio."
                }
                onClose={exitGuide}
                actions={
                  (speechModel.read.state === "failed" || Boolean(shownSpeech)) && (
                    <Button size="lg" variant="secondary" onClick={speechModel.again}>
                      Retry
                    </Button>
                  )
                }
              />
            ) : (
              <HostSttGuide
                step={guide.step}
                route={guide.route}
                entry={guide.entry}
                name={name}
                local={guideLocal}
                cloud={guideCloud}
                readyCloud={readyCloud}
                configured={
                  guide.entry === "settings-guides" &&
                  !!hears &&
                  rowOn(hears, DICTATION_KEY) &&
                  !!shownSpeech?.providers.some((p) => p.chosen && p.inUse)
                }
                onUseCurrent={() => {
                  if (shownSpeech)
                    setGuide({ step: "practice", provider: shownSpeech.provider.name })
                }}
                onAccept={startGuide}
                onDecline={() => {
                  exitGuide()
                  if (guide.entry !== "settings-guides") void rememberSetup().catch(() => undefined)
                }}
                onRoute={chooseRoute}
                onPractice={() => void practice()}
                practiceBusy={checkingPractice}
                onClose={exitGuide}
              />
            )}
          </Suspense>
        )}
      <Presence>
        {sheet?.kind === "delete" && deleting && (
          <AskOnce
            title={`Delete ${name}?`}
            body={deleting.body}
            yes="Delete"
            no="Cancel"
            onYes={() => void remove()}
            onNo={close}
          />
        )}
      </Presence>
    </>
  )
  return { body, over, tabBody }
}

/** What deleting the bot does, as its confirm says it, or nothing where it can't be deleted. */
function deleteWords(profile: Profile | undefined, hostDeletes: boolean) {
  if (!profile) return undefined
  if (hostDeletes && !isDefaultProfile(profile))
    return {
      kind: "host" as const,
      body: "Deletes this profile and its data on your Hermes host. This can’t be undone.",
    }
  if (profile.hostId)
    return {
      kind: "unlink" as const,
      body: "Its host unlinks, and the bots it linked. Chats stay on your server.",
    }
  return { kind: "local" as const, body: "Its chats go too. Its sessions on your server stay." }
}

/** The Subagent model row's value: its pick, an endpoint only the config file shows, or the bot's own. */
function subagentWords(held: { pick?: ModelChoice; custom: boolean } | undefined, failed: boolean) {
  if (!held) return failed ? "Couldn’t read it" : " "
  if (held.custom) return "Custom endpoint"
  return held.pick?.model ?? "Same as Model"
}

/** The Fallback model row's value: the first of the chain, and how many more stand behind it. */
function chainWords(chain: ModelChoice[] | undefined, failed: boolean) {
  if (!chain) return failed ? "Couldn’t read it" : " "
  if (!chain.length) return NOT_SET
  return chain.length > 1 ? `${chain[0].model}, and ${chain.length - 1} more` : chain[0].model
}

/** The Speech to text row's value: who hears its takes and on what, or a read still owed. */
function speechWords(read: Read<SpeechRead>) {
  if (read.state === "read") return speechLine(read.value)
  return read.state === "failed" ? "Couldn’t read it" : " "
}
