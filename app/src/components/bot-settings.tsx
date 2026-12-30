import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import {
  AudioLinesIcon,
  BellIcon,
  BotIcon,
  CodeXmlIcon,
  GlobeIcon,
  KeyRoundIcon,
  LockIcon,
  MonitorIcon,
  NetworkIcon,
  PlusIcon,
  PlugZapIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  TerminalIcon,
  Volume2Icon,
  WrenchIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import { Link, useNavigate } from "react-router"

import { Banner, Retry } from "@/components/banner"
import { botName } from "@/lib/bot-name"
import { AGENTS_FEATURE, BotAgentsTab } from "@/components/bot-agents-tab"
import { CodingTab } from "@/components/bot-coding-tab"
import { LlmProvidersTab } from "@/components/bot-llm-providers-tab"
import { McpsTab } from "@/components/mcps-tab"
import { SkillsTab } from "@/components/skills-tab"
import { NTFY_FEATURE, NtfyTab } from "@/components/bot-ntfy-tab"
import { BrowserModeIcon, BrowserSettingsPage } from "@/components/bot-browser-page"
import { modeShort, useWebBridge, WEBBRIDGE_FEATURE } from "@/lib/webbridge"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import {
  Caption,
  DestructiveButton,
  EditCard,
  EditForm,
  Group,
  ModelPick,
  PickList,
  PickSurface,
  RowText,
  SwitchRow,
  ValueRow,
  linkRowClass,
  useHeaderAction,
  useScreenRefusal,
} from "@/components/settings-chrome"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { AFK_PICKS_FEATURE } from "@/lib/afk-picks"
import {
  botPath,
  botTabPath,
  isCapability,
  SETTING_PAGES,
  type BotPage,
  type BotTab,
} from "@/lib/bot-tabs"
import { botSubPath, botSubject, type BotSub } from "@/lib/bot-subs"
import { connectionKey } from "@/lib/connection"
import {
  db,
  deleteProfile,
  getActiveProfile,
  setActiveProfile,
  updateProfile,
  type ModelChoice,
  type Profile,
} from "@/lib/db"
import { useDelegationModel } from "@/lib/delegation"
import { MAX_FALLBACKS } from "@/lib/fallback-list"
import { useFallbackModels } from "@/lib/fallbacks"
import { usePluginFeatureAnswers, usePluginFeatureOn, usePluginVersion } from "@/lib/features"
import { CONNECTION_LABELS, useLiveStatus } from "@/lib/live"
import { useAfkShown } from "@/lib/use-afk-shown"
import { isDefaultProfile, PROFILE_FEATURES, profileSlugOf } from "@/lib/bot-profiles"
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from "@/lib/freshness"
import {
  BROWSER_PAGE,
  DELEGATION_PAGE,
  STT_PAGE,
  GENERAL_PAGE,
  TERMINAL_PAGE,
  TTS_PAGE,
  VAULT_PAGE,
  draftOf,
  draftValue,
  fieldLabel,
  generalGroups,
  generalRowValue,
  optionLabel,
  type GeneralField,
  type GeneralSettings,
} from "@/lib/general-settings"
import {
  CONFIG_ROUTES,
  deleteHostProfile,
  getConfigSettings,
  setConfigSetting,
  type ConfigTab,
} from "@/lib/hermes"
import { cachedHost, keepHost } from "@/lib/host-cache"
import { noteHeardSetting } from "@/lib/host-speech"
import { useLarge } from "@/lib/media"
import { LLM_PROVIDERS } from "@/lib/llm-providers"
import { MCP_FEATURES } from "@/lib/mcps"
import { effective, explicitly, rowOn } from "@/lib/settings-values"
import { botModel, fullModel, setDefaultModel, useModelInfo } from "@/lib/model-info"
import { seedsFromCache, useReadAttempt } from "@/lib/read-attempt"
import { presenceLine } from "@/lib/presence"
import { removeHost, setBotEnabled } from "@/lib/registry"
import { SKILL_FEATURES } from "@/lib/skills"
import { AppWords } from "@/lib/refusal"
import { useSyncState } from "@/lib/sync"
import { tell } from "@/lib/tell"
import { useNow } from "@/lib/threads"
import { plural } from "@/lib/tools"
import { cn } from "@/lib/utils"

/** What a page wears, and the plugin feature it needs where a host can withhold it. */
type PageMeta = {
  /** The icon a page's row, and the screen it opens, wear. */
  icon: LucideIcon
  /** The feature the page is gated on: a page that is always there has none. */
  feature?: string
}

/**
 * Every page's own row: what it wears and, where a plugin can withhold it, the feature it is gated
 * on. One table, so a page can gain neither without the other being written beside it; the screen
 * each page draws is `PAGE_BODIES`, keyed on the same union.
 */
const PAGE_META: Record<BotTab, PageMeta> = {
  bot: { icon: BotIcon },
  // General mirrors the bot's own Hermes, so it needs a plugin that can read the host's schema. A
  // host without it draws no General row, and a general address lands on the bot's own page.
  general: { icon: SlidersHorizontalIcon, feature: GENERAL_PAGE },
  // The host's other config tabs: each is the same page with a different category, and a host whose
  // schema carries none of them draws no row for it.
  terminal: { icon: TerminalIcon, feature: TERMINAL_PAGE },
  "browser-settings": { icon: GlobeIcon, feature: BROWSER_PAGE },
  "text-to-speech": { icon: Volume2Icon, feature: TTS_PAGE },
  vault: { icon: LockIcon, feature: VAULT_PAGE },
  // The host's API-key providers: a Hermes whose catalog can't be read withholds the page, so an
  // older plugin draws no row and the address lands on the bot's own page.
  "llm-providers": { icon: KeyRoundIcon, feature: LLM_PROVIDERS },
  coding: { icon: CodeXmlIcon, feature: AFK_PICKS_FEATURE },
  // The host's speech tab: the page is the same one, so a host whose schema carries `stt` draws it.
  "speech-to-text": { icon: AudioLinesIcon, feature: STT_PAGE },
  mcps: { icon: PlugZapIcon, feature: MCP_FEATURES.list },
  agents: { icon: SparklesIcon, feature: AGENTS_FEATURE },
  skills: { icon: WrenchIcon, feature: SKILL_FEATURES.list },
  // The bot's browser: a plugin from before Kimi WebBridge draws no row (webbridge.py).
  "web-browser": { icon: MonitorIcon, feature: WEBBRIDGE_FEATURE },
  delegation: { icon: NetworkIcon, feature: DELEGATION_PAGE },
  // A bot's ntfy target is its host's: a plugin without the route draws no row.
  notifications: { icon: BellIcon, feature: NTFY_FEATURE },
}

/** The pages a plugin can withhold, by the segment naming them: the rest are always there. */
const PAGE_FEATURES = gatedFeatures(PAGE_META)

/** That table, read off `PAGE_META` alone: a page with no feature in it is always there. */
function gatedFeatures(meta: Record<BotTab, PageMeta>): Record<string, string> {
  const features: Record<string, string> = {}
  for (const [page, one] of Object.entries(meta)) if (one.feature) features[page] = one.feature
  return features
}

function gated(page: BotTab): boolean {
  return page in PAGE_FEATURES
}

const GENERAL_ANSWERS = { fallbacks: "fallbacks" } as const

/**
 * The one rule for a bot's on and off, for every row that draws it: what the switch says, the line
 * under it (when this device last heard the bot's host, or that it is hidden) and the write, which
 * is the registry's and which hands the composer to another bot (`setBotEnabled`).
 */
export function useBotEnabled(profile: Profile) {
  const now = useNow()
  const [saving, setSaving] = useState(false)
  const refusal = useScreenRefusal()
  const { chatStores } = useSyncState()
  const seen = presenceLine(profile, now, chatStores[profile.id]) ?? "Not seen yet"
  return {
    checked: !profile.disabled,
    subtitle: profile.disabled ? "Hidden in Gots" : seen,
    saving,
    onCheckedChange: async (checked: boolean) => {
      setSaving(true)
      await refusal.write("save that", () => setBotEnabled(profile, checked))
      setSaving(false)
    },
  }
}

/**
 * The confirmation a bot's deletion asks for, in the words its kind settled: a named profile on a
 * host advertising `profiles_delete` is deleted through Hermes's own `delete_profile` API; the
 * default profile (or an older host) unlinks its host when linked, or removes the local copy when
 * unlinked. It lives at the foot of the bot's profile, so its open state dies with the screen that
 * opened it.
 */
function DeleteBotDialog({
  profile,
  open,
  onOpenChange,
  onDeleted,
}: {
  profile: Profile
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted?: () => void
}) {
  const linked = Boolean(profile.hostId)
  const hostSupportsDelete = usePluginFeatureOn(profile, PROFILE_FEATURES.delete)
  const deleteOnHost = hostSupportsDelete && !isDefaultProfile(profile)

  return (
    <ConfirmDestructive
      open={open}
      title={`Delete ${botName(profile)}?`}
      description={
        deleteOnHost
          ? "Deletes this profile and its data on your Hermes host. This can't be undone."
          : linked
            ? "Its host unlinks, and the bots it linked. Chats stay on your server."
            : "Its chats go too. Its sessions on your server stay."
      }
      confirmLabel="Delete"
      onOpenChange={onOpenChange}
      onConfirm={async () => {
        if (deleteOnHost) {
          const deleted = await deleteHostProfile(profile, profileSlugOf(profile))
          await deleteProfile(profile.id, { last: true })
          if (deleted.settlement_pending) {
            tell.info("Profile deleted; identity cleanup is still finishing on your host.")
          }
        } else if (linked) {
          await removeHost(profile.hostId!)
        } else {
          await deleteProfile(profile.id)
        }
        const next = await getActiveProfile()
        if (next) await setActiveProfile(next.id)
        onDeleted?.()
      }}
    />
  )
}

/**
 * A page's row: its icon, its name over what it holds. No chevron — the row itself is the sign.
 *
 * `onOpen` makes the row a press rather than a link: a profile open as a drawer over a chat keeps its
 * pages inside it, where moving the address would take the chat away with it.
 */
function PageRow({
  page,
  botId,
  replace,
  onOpen,
  leading,
}: {
  page: BotPage
  botId: string
  /** Whether the row swaps the pane beside it rather than opening a screen of its own. */
  replace?: boolean
  /** What the press does instead of leaving for the page's address, where the page opens in place. */
  onOpen?: () => void
  /** A mark that says the row's value, in place of the page's own icon (the browser's mode). */
  leading?: ReactNode
}) {
  const Icon = PAGE_META[page.segment].icon
  const inside = (
    <>
      {leading ?? <Icon className="size-5 shrink-0 text-muted-foreground" />}
      <RowText title={page.title} subtitle={page.subtitle ?? ""} />
    </>
  )
  if (onOpen)
    return (
      <button
        type="button"
        data-bot-page={page.segment}
        className={cn(linkRowClass, "w-full text-left")}
        onClick={onOpen}
      >
        {inside}
      </button>
    )
  return (
    <Link
      to={botTabPath(botId, page.segment)}
      replace={replace}
      data-bot-page={page.segment}
      className={linkRowClass}
    >
      {inside}
    </Link>
  )
}

/**
 * The pages of a bot's settings, listed under `Advanced`: one card of rows, each opening the page it
 * names. What the bot itself is — its switches, its picture, how it connects — is its profile's, so
 * this list holds no row of it, and nor does it carry the Delete bot the profile's foot holds.
 * A page the plugin withholds draws no row.
 */
export function BotSettingsList({
  profile,
  replace,
}: {
  profile: Profile
  /** Whether the row swaps the pane beside it rather than opening a screen of its own. */
  replace?: boolean
}) {
  const answers = usePluginFeatureAnswers(profile, PAGE_FEATURES)
  const navigate = useNavigate()
  // AFK's own page goes with AFK's switch (`afk-mode.ts`, ADR 0254): a host that advertises
  // `afk_picks` still draws no Coding row while Developer Settings' AFK switch is off. A switch not
  // read yet draws no row either — a row that arrives a frame late is better than one that vanishes.
  const afk = useAfkShown()
  // A row the host says it hasn't got is not drawn; a row whose answer hasn't come back yet is, so
  // the card fills in rather than appearing a row at a time.
  const pages = (segments: BotTab[]) =>
    SETTING_PAGES.filter((page) => segments.includes(page.segment)).map((page) => {
      if (page.segment === "coding" && afk !== true) return null
      if (gated(page.segment) && answers[page.segment] === "no") return null
      return <PageRow key={page.segment} page={page} botId={profile.id} replace={replace} />
    })

  return (
    <div className="flex flex-col gap-4" data-bot-settings-list>
      {/* What this app owns: the bot's own address, key and plugin, and the two pages Gots keeps
          for it — apart from the pages Hermes serves, since the two answer to different hosts. */}
      <Caption>Gots</Caption>
      <Group>
        <BotRows
          profile={profile}
          onOpen={(id) => void navigate(botSubPath(profile.id, "bot", id))}
        />
      </Group>
      <Group>{pages(["coding", "notifications"])}</Group>

      <Caption>Hermes</Caption>
      <Group>
        {pages([
          "general",
          "terminal",
          "delegation",
          "browser-settings",
          "text-to-speech",
          "speech-to-text",
          "vault",
          "llm-providers",
        ])}
      </Group>
    </div>
  )
}

/**
 * What the bot reaches for beyond its own model — the servers it works with and the skills it can
 * load — drawn on its profile rather than under `Advanced`, since a reader looks for what a bot can
 * do where the bot is. A row the host says it hasn't got is not drawn, as in the list.
 */
export function CapabilityRows({
  profile,
  onOpen,
}: {
  profile: Profile
  /** What a page's row does where its pages open in place: the profile's drawer (ADR 0221). */
  onOpen?: (page: BotTab) => void
}) {
  const answers = usePluginFeatureAnswers(profile, PAGE_FEATURES)
  return (
    <>
      {SETTING_PAGES.filter((page) => isCapability(page.segment)).map((page) => {
        if (gated(page.segment) && answers[page.segment] === "no") return null
        const open = onOpen ? () => onOpen(page.segment) : undefined
        if (page.segment === "web-browser")
          return <BrowserRow key={page.segment} profile={profile} page={page} onOpen={open} />
        return (
          <PageRow
            key={page.segment}
            page={{ segment: page.segment, title: page.title }}
            botId={profile.id}
            onOpen={open}
          />
        )
      })}
    </>
  )
}

/** The browser's capability row: the browser the bot uses now, as its mark and its subtitle. */
function BrowserRow({
  profile,
  page,
  onOpen,
}: {
  profile: Profile
  page: BotPage
  onOpen?: () => void
}) {
  const { value } = useWebBridge(profile)
  return (
    <PageRow
      page={{ segment: page.segment, title: page.title, subtitle: modeShort(value.mode) }}
      botId={profile.id}
      onOpen={onOpen}
      leading={<BrowserModeIcon mode={value.mode} className="text-muted-foreground" />}
    />
  )
}

/**
 * The bot's own deletion, at the foot of its profile: the button MCP's page wears as *Remove
 * server*, in this page's words, and the confirmation it opens in the words its kind settled. An
 * unlinked bot is left alone where this device holds no other bot to fall back on.
 */
export function DeleteBot({ profile, onDeleted }: { profile: Profile; onDeleted?: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const linked = Boolean(profile.hostId)
  // The rule is the device's own: an unlinked bot cannot be the last one, since removing it would
  // leave nothing to fall back on.
  const held = useLiveQuery(() => db.profiles.count(), [])
  const canDelete = (held ?? 0) > 1
  return (
    <>
      {/* Full width and centred, as the app's other last-resort removals are: the foot of a page is
          the page's own width, not a button's. */}
      <DestructiveButton
        className="w-full"
        onClick={() => setConfirming(true)}
        disabled={!linked && !canDelete}
      >
        Delete bot
      </DestructiveButton>
      <DeleteBotDialog
        profile={profile}
        open={confirming}
        onOpenChange={setConfirming}
        onDeleted={onDeleted}
      />
    </>
  )
}

/**
 * One page of a bot's settings: what its body is given — the bot, the sub-screen the address named
 * where the page holds one, the address its close returns to, and whether a pane sits beside it.
 */
type PageBody = {
  profile: Profile
  /** The page's own sub-screen: nothing where the address named none, or named another page's. */
  sub?: BotSub
  /** Where a screen's close returns to: the address the page itself is drawn at. */
  close: () => void
  /** Whether a pane sits beside this one, which is what decides a card over a screen. */
  large: boolean
  /** Where a page's own rows open theirs, where the page is drawn inside the profile's drawer. */
  onSub?: (name: string | undefined) => void
}

/**
 * The bot's own page: what it runs and how it connects, listed under `Advanced` since its profile
 * keeps only what a reader changes there — its face, its brain and its deletion.
 */
export function BotOwnPage({ profile }: { profile: Profile }) {
  const navigate = useNavigate()
  return (
    <BotCard profile={profile} onOpen={(id) => void navigate(botSubPath(profile.id, "bot", id))} />
  )
}

/**
 * The bot's own page: its edits drawn as the screen the route pushed, or as the card over the page
 * where there is a pane beside it.
 */
function botPage({ profile, sub, close, large }: PageBody) {
  // The page's own rows: what the bot runs and how it connects, each a screen of its own.
  if (!sub) return <BotOwnPage profile={profile} />
  if (!large) return <BotEditScreen profile={profile} sub={sub} close={close} />
  // From 1024px the bot's page is the pane beside this one, so the pane holds its edit alone.
  return (
    <EditCard title={sub.title} onClose={close}>
      <BotEditScreen profile={profile} sub={sub} close={close} />
    </EditCard>
  )
}

/**
 * The host tabs' pages: the segment each one stands at, and the config tab whose route it reads. The
 * two differ for two of them — `browser` is the profile's own sessions tab and `tts` is the
 * Dashboard's category — so a page carries both rather than guessing at one from the other.
 */
const HOST_TABS = {
  general: "general",
  terminal: "terminal",
  delegation: "delegation",
  "browser-settings": "browser",
  "text-to-speech": "tts",
  "speech-to-text": "stt",
  vault: "vault",
} as const satisfies Partial<Record<BotTab, ConfigTab>>

type HostPage = keyof typeof HOST_TABS

/**
 * A host tab's body: one page for every category, keyed by the bot and the page so a switched-to bot
 * starts its own read, and no page can be drawn by another page's screen.
 */
const hostTab = (page: HostPage) => {
  return ({ profile, sub, close }: PageBody) => (
    <GeneralPage
      key={`${profile.id}:${page}`}
      profile={profile}
      page={page}
      sub={sub}
      close={close}
    />
  )
}

/**
 * The screen each page draws, keyed on the page itself. `BotTab` is the pages `BOT_PAGES` names, so
 * a page added to that list fails the typecheck here until its body is written — there is no chain
 * to fall through. Every host tab is `hostTab`'s page; the pages the app draws itself are below it.
 */
const PAGE_BODIES: Record<BotTab, (page: PageBody) => ReactNode> = {
  bot: botPage,
  general: (page) =>
    // General's one detail — the chain it falls back on — is a screen of its own; every other sub it
    // holds is one of the host's keys, which the one body draws.
    page.sub?.kind === "detail" ? (
      <FallbacksPage profile={page.profile} />
    ) : (
      hostTab("general")(page)
    ),
  terminal: hostTab("terminal"),
  delegation: hostTab("delegation"),
  "browser-settings": hostTab("browser-settings"),
  "text-to-speech": hostTab("text-to-speech"),
  vault: hostTab("vault"),
  "llm-providers": ({ profile, sub }) => <LlmProvidersTab profile={profile} sub={sub} />,
  coding: ({ profile }) => <CodingTab profile={profile} />,
  "speech-to-text": hostTab("speech-to-text"),
  mcps: ({ profile, sub, onSub }) => <McpsTab profile={profile} sub={sub} onSub={onSub} />,
  agents: ({ profile, sub, close }) => (
    <BotAgentsTab key={`${profile.id}:agents`} profile={profile} sub={sub} close={close} />
  ),
  skills: ({ profile, sub, onSub }) => (
    <SkillsTab key={`${profile.id}:skills`} profile={profile} sub={sub} onSub={onSub} />
  ),
  "web-browser": ({ profile, sub, close, large }) => (
    <BrowserSettingsPage
      key={`${profile.id}:browser`}
      profile={profile}
      sub={sub}
      close={close}
      large={large}
    />
  ),
  notifications: ({ profile, sub, close, large }) => (
    <NtfyTab key={`${profile.id}:ntfy`} profile={profile} sub={sub} close={close} large={large} />
  ),
}

/**
 * One page of a bot's settings, or one of its sub-screens. A sub-screen is presented by the width:
 * below 1024px it is the screen itself, and from 1024px an edit rides over the page as a centred
 * card while a detail takes the page pane's place (ADR 0055).
 */
export function BotSettingsPage({
  profile,
  tab = "general",
  sub,
  onSub,
}: {
  profile: Profile
  tab?: BotTab
  sub?: BotSub
  /**
   * Where a page's own rows open their screens, where the page is drawn inside the profile's drawer
   * rather than as a screen of its own (ADR 0221) — MCP's servers and Skills' notes.
   */
  onSub?: (name: string | undefined) => void
}) {
  const answers = usePluginFeatureAnswers(profile, PAGE_FEATURES)
  const gate = gated(tab) ? answers[tab] : undefined
  const withheld = gate !== undefined && gate !== "yes"
  // AFK's Coding page is withheld while its switch is off, and answered as a page the host hasn't
  // got: the bot's own page takes the address rather than a page nothing draws (ADR 0254).
  const afk = useAfkShown()
  const afkOff = tab === "coding" && afk === false
  // Where a withheld page lands: the bot's own page, which is always there — a page gated on its own
  // availability cannot land on itself, and General is now one of those.
  const shown: BotTab = withheld || afkOff ? "bot" : tab
  const large = useLarge()
  const navigate = useNavigate()
  // Only the page on screen owns its sub: an address into a page this bot doesn't have draws the
  // page it fell back to, never the other page's edit — and never a write to a field it doesn't hold.
  const own = tab === shown ? sub : undefined

  // A URL into a page this bot doesn't have: the bot's own page takes its place, in the history
  // entry it was asked for, rather than the address reading MCP over a screen that isn't. Only an
  // answer of "no" sends anyone anywhere — a Host still reading keeps the address and draws the
  // bot's page meanwhile.
  useEffect(() => {
    if (gate === "no" || afkOff) void navigate(botPath(profile.id), { replace: true })
  }, [gate, afkOff, navigate, profile.id])

  // A sub of the bot's own page closes back onto that page's address, not onto a segment of its own.
  const close = useCallback(
    () => navigate(botTabPath(profile.id, shown), { replace: true }),
    [navigate, profile.id, shown],
  )

  // Nothing is drawn until the switch has been read: drawing the page would fire its host read, and
  // a redirect there would bounce a visit the device may answer with the page (`Gated`'s shape).
  if (tab === "coding" && !withheld && afk === undefined) return null
  return PAGE_BODIES[shown]({ profile, sub: own, close, large, onSub })
}

/**
 * One of the bot's own edits, wherever it is drawn: the screen the route pushed, or the card over the
 * bot's page where a pane sits beside it.
 */
export function BotEditScreen({
  profile,
  sub,
  close,
  surface,
}: {
  profile: Profile
  sub: BotSub
  close: () => void
  /** Where the form is drawn, where the caller knows better than the width: the profile's lane is a
   * screen at every width, since the profile itself already stands in one. */
  surface?: "screen" | "card"
}) {
  const large = useLarge()
  const edit = botEdit(sub.id)
  // A segment the router refused never reaches here; one the table doesn't name holds no field, so
  // no id can fall through to a write the page doesn't mean.
  if (!edit) return null
  return (
    <EditForm
      label={sub.label ?? sub.title}
      value={edit.read(profile)}
      placeholder={edit.placeholder}
      kind={edit.kind}
      // A page's own edit is the screen the route pushes; where a pane sits beside it, the card is
      // the surface and its close is the cancel.
      surface={surface ?? (large ? "card" : "screen")}
      onSave={async (value) => {
        await updateProfile(profile.id, edit.patch(value))
        close()
      }}
      onCancel={close}
    />
  )
}

/** One of the bot's own edits: the field it holds, and the one write it makes. */
type BotEdit = {
  read: (profile: Profile) => string
  placeholder: string
  kind: "text" | "url" | "secret"
  patch: (value: string) => Partial<Omit<Profile, "id">>
}

const BOT_EDITS = {
  "base-url": {
    read: (profile) => profile.baseUrl,
    placeholder: "http://localhost:8642/v1",
    kind: "url",
    patch: (value) => ({ baseUrl: value.trim() }),
  },
  "server-key": {
    read: (profile) => profile.apiKey,
    placeholder: "API_SERVER_KEY",
    kind: "secret",
    patch: (value) => ({ apiKey: value.trim() }),
  },
} satisfies Record<string, BotEdit>

function botEdit(id: string): BotEdit | undefined {
  return id in BOT_EDITS ? BOT_EDITS[id as keyof typeof BOT_EDITS] : undefined
}

/** What the page says of a key its host only opens when its process starts. */
const RESTART_NOTE = "Applies when this bot's Hermes restarts."

/**
 * The page's own read: the host's General (or Delegation) block, and the sentence where it came back
 * without one. `retry` asks the same read again where it threw; a host that answered without its
 * block keeps its sentence and gets no control, since an answer is an answer. `keep` takes the block
 * a write answers, because a write's answer is fresher than any read could be.
 */
function useGeneralSettings(profile: Profile, tab: ConfigTab) {
  const connection = connectionKey(profile)
  const route = CONFIG_ROUTES[tab].path
  const page = `${connection}/${tab}`
  const [block, setBlock] = useState<GeneralSettings>()
  const [problem, setProblem] = useState<string>()
  const [read, setRead] = useState("")
  const [fresh, setFresh] = useState("")
  const { attempt, landed, landedThrew, release, retry } = useReadAttempt(page)

  useEffect(() => {
    let cancelled = false
    let answered = false
    // The page opens on the last answer this host gave this device, and the fresh read replaces it;
    // until it lands the rows are drawn shut, so a stale value is never what a write starts from.
    // Only the first open seeds from that copy: a retry asks the host, and seeding again would
    // flicker the rows and strobe the sentence under them.
    setBlock(undefined)
    if (seedsFromCache(attempt))
      void cachedHost<GeneralSettings>(profile, route).then((held) => {
        if (!cancelled && !answered && held) setBlock(held)
      })
    void getConfigSettings(profile, tab, AbortSignal.timeout(READ_TIMEOUT_MS))
      .then((next) => {
        if (cancelled) return
        answered = true
        setRead(connection)
        setProblem(
          next ? undefined : `This host doesn't carry its ${CONFIG_ROUTES[tab].label} settings.`,
        )
        if (next) {
          setBlock(next)
          setFresh(page)
          void keepHost(profile, route, next)
        }
        landed()
      })
      .catch((error: unknown) => {
        if (cancelled) return
        // A read that failed is still an answer: the page stops loading and says what the host said.
        setRead(connection)
        setProblem(
          error instanceof Error
            ? error.message
            : `Couldn't read this bot's ${CONFIG_ROUTES[tab].label} settings.`,
        )
        landedThrew()
      })
    return () => {
      cancelled = true
      release(attempt)
    }
    // The connection is what the answer belongs to: another bot's read is not this page's, and no
    // other field of the profile moves what the host holds. `attempt` is the read asked again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, connection, tab, attempt])

  const keep = useCallback(
    (next: GeneralSettings) => {
      setBlock(next)
      setFresh(page)
      void keepHost(profile, route, next)
    },
    [profile, route, page],
  )

  return {
    block,
    problem,
    /**
     * Whether the block drawn is this device's copy rather than the host's own answer: nothing is
     * written from it until the host's answer lands.
     */
    stale: Boolean(block) && fresh !== page,
    /** Whether the page holds an answer to draw at all, this device's copy or the host's. */
    seeded: read === connection || Boolean(block),
    /** The block a write answered: it is the host's word, so it is drawn without a read. */
    keep,
    /** The same read, asked again — and nothing at all where the last one did not throw. */
    retry,
  }
}

/**
 * A host tab's page: the settings on this bot's own Hermes, as its Dashboard's Config tab of the same
 * name holds them. The rows are the host's own — keys, kinds and choices all arrive with the read, so
 * a key Hermes adds later is a row without an app release — and each is drawn as this app draws a
 * setting: a switch acts in place, a value opens its edit, a pick opens its sheet (ADR 0055). Nothing
 * is written until Save, and a reset hands the key back to the host's default. Two tabs lead with a
 * row this app owns — General with its model and the chain after it, Delegation with the subagent's
 * model — and no other tab draws a row of another's.
 *
 * The page is its own sub-screen surface: below 1024px an edit is the screen the route pushed, and
 * from 1024px it rides over the page as a centred card. A pick is neither — it opens where it is.
 */
function GeneralPage({
  profile,
  page: pageName = "general",
  sub,
  close,
}: {
  profile: Profile
  page?: HostPage
  sub?: BotSub
  close: () => void
}) {
  const large = useLarge()
  const navigate = useNavigate()
  const answers = usePluginFeatureAnswers(profile, GENERAL_ANSWERS)
  const tab = HOST_TABS[pageName]
  const general = pageName === "general"
  const delegation = pageName === "delegation"
  const info = useModelInfo(profile)
  const own = botModel(profile, info)
  const chain = useFallbackModels(general ? profile : null)
  const subagent = useDelegationModel(delegation ? profile : null)
  const settings = useGeneralSettings(profile, tab)
  const { block, problem, stale, seeded, keep, retry } = settings
  const [saving, setSaving] = useState<string>()
  const [pick, setPick] = useState<string>()

  // Every write answers the host's fresh block, so the row a person just changed is the row the
  // host now holds — and a refused write leaves the page as it was, with the host's sentence drawn
  // at the top of the page the row sits on.
  const refusal = useScreenRefusal()
  // The write itself, answering by throwing where the host refused. A row draws that answer on the
  // page it sits on, and a pushed edit's form draws it in its own notice: the form is the surface the
  // route pushed, so the words belong where the field is, not a screen above it.
  const send = useCallback(
    async (key: string, value: unknown) => {
      setSaving(key)
      try {
        const next = await setConfigSetting(
          profile,
          tab,
          key,
          value,
          AbortSignal.timeout(WRITE_TIMEOUT_MS),
        )
        // A host that answered without its block hasn't saved anything this page can draw: say so
        // rather than closing the form over the value it held before.
        if (!next) throw new AppWords("The host answered without its settings.")
        keep(next)
        // A key the composer's microphone hangs on moves the host's own answer about what it can
        // hear, so the next chat opens on the write rather than on an answer this device still holds.
        if (tab === "stt") noteHeardSetting(profile, key)
      } finally {
        setSaving(undefined)
      }
    },
    [profile, tab, keep],
  )
  /** A row that writes where it stands, its refusal drawn at the top of the page the row is on. */
  const write = useCallback(
    (key: string, value: unknown) => refusal.write("save that", () => send(key, value)),
    [refusal.write, send],
  )

  const groups = block ? generalGroups(block.fields) : []
  // An address into a key this host doesn't hold: the page goes back to itself rather than standing
  // on a screen that would draw nothing and write to a field it has no row for.
  const field = block && sub ? block.fields.find((one) => one.key === sub.id) : undefined
  const stray = Boolean(sub) && seeded && Boolean(block) && !stale && !field
  useEffect(() => {
    if (stray) close()
  }, [close, stray])

  if (sub) {
    const form =
      block && field && !stale ? (
        <FieldForm
          block={block}
          field={field}
          saving={saving === field.key}
          commit={send}
          subject={botSubject(profile.id, pageName, field.key)}
          onClose={close}
        />
      ) : problem ? (
        <Banner tone="warning" action={retry && <Retry onRetry={retry} />}>
          {problem}
        </Banner>
      ) : (
        <div className="flex items-center justify-center py-16" data-general-loading>
          <Spinner />
        </div>
      )
    if (!large) return form
    return (
      <>
        {cards()}
        <EditCard title={sub.title} onClose={close}>
          {form}
        </EditCard>
      </>
    )
  }

  return cards()

  /**
   * The page's cards: the bot's model and the chain it falls back on lead, then a caption per section
   * the host files its keys under with the rows it put there. The model and its chain are one
   * decision, so they sit together ahead of the host's own order (ADR 0104).
   */
  function cards() {
    if (!seeded)
      return (
        <div className="flex items-center justify-center py-16" data-general-loading>
          <Spinner />
        </div>
      )
    const [first, ...rest] = groups
    const lead = first?.section === "" ? first.rows : []
    const others = first?.section === "" ? rest : groups
    return (
      <div className="flex flex-col gap-4" {...{ [`data-bot-${tab}`]: true }}>
        {problem && (
          <Banner tone="warning" action={retry && <Retry onRetry={retry} />}>
            {problem}
          </Banner>
        )}
        <Group>
          {/* The row is the page's own lead row, drawn only over a page the host let this app read: a
              refused page says so in its banner and carries no row (#992). */}
          {delegation && subagent.supported && block && (
            <SubagentModelRow profile={profile} record={subagent} own={own} />
          )}
          {general && (
            <ValueRow
              title="Model"
              purpose="The host's main model, on every surface"
              value={own ? fullModel(own) : ""}
              onClick={() => setPick("model")}
              data-setting="model"
            />
          )}
          {general && answers.fallbacks === "yes" && chain.supported && (
            <ValueRow
              title="Fallback providers"
              purpose="The chain Hermes tries after the main model"
              value={
                chain.list.length ? plural(chain.list.length, "provider", "providers") : "None"
              }
              onClick={() => navigate(botSubPath(profile.id, "general", "fallback_providers"))}
              data-setting="fallback_providers"
            />
          )}
          {block && lead.map(row)}
        </Group>
        {others.map((group) => (
          <Fragment key={group.section || "page"}>
            {group.title && <Caption>{group.title}</Caption>}
            <Group>{group.rows.map(row)}</Group>
          </Fragment>
        ))}
        {picked()}
        {general && (
          <ModelPick
            open={pick === "model"}
            title="Model"
            profile={profile}
            choice={own}
            fallback={{ label: "Current Model", model: info?.model, provider: info?.provider }}
            onPick={(next) => void setDefaultModel(profile, next)}
            onClose={() => setPick(undefined)}
          />
        )}
      </div>
    )
  }

  /** One of the host's rows, wherever the card it belongs to is drawn. */
  function row(field: GeneralField) {
    if (!block) return null
    return (
      <GeneralRow
        key={field.key}
        block={block}
        field={field}
        disabled={Boolean(problem) || stale}
        saving={saving === field.key}
        onWrite={write}
        onPick={() => setPick(field.key)}
        onOpen={() => navigate(botSubPath(profile.id, pageName, field.key))}
      />
    )
  }

  /** The pick a row opened: its choices in the host's order, Automatic where the key can be cleared. */
  function picked() {
    const field = pick ? block?.fields.find((one) => one.key === pick) : undefined
    if (!block || !field) return null
    const held = String(effective(block, field.key) ?? "")
    return (
      <PickSurface
        open
        onOpenChange={(open) => !open && setPick(undefined)}
        title={fieldLabel(field.key)}
      >
        <PickList
          label={fieldLabel(field.key)}
          searchable={field.searchable}
          selected={held}
          options={(field.options ?? []).map((option) => ({
            id: option,
            label: option ? optionLabel(option) : "Host default",
          }))}
          onPick={(id) => {
            setPick(undefined)
            void write(field.key, id || null)
          }}
        />
        {field.restart && (
          <p className="mt-3 px-1 text-center text-sm text-muted-foreground">{RESTART_NOTE}</p>
        )}
      </PickSurface>
    )
  }
}

// Written on the model's own route, which checks the pick and sets provider and model together,
// so the raw `delegation.*` keys are never rows.
function SubagentModelRow({
  profile,
  record,
  own,
}: {
  profile: Profile
  record: ReturnType<typeof useDelegationModel>
  own: ReturnType<typeof botModel>
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <ValueRow
        title="Subagent model"
        purpose="The model every subagent runs on"
        value={record.pick ? fullModel(record.pick) : record.custom ? "Custom" : "Current Model"}
        disabled={record.saving}
        busy={record.saving}
        onClick={() => setOpen(true)}
        data-setting="subagent-model"
      />
      <ModelPick
        open={open}
        title="Subagent model"
        profile={profile}
        choice={record.pick}
        fallback={{ label: "Current Model", model: own?.model, provider: own?.provider }}
        onPick={(next) => record.save(next)}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

/** One of the host's rows, drawn by what it holds: a switch writes on its own, everything else opens. */
function GeneralRow({
  block,
  field,
  saving,
  disabled,
  onWrite,
  onPick,
  onOpen,
}: {
  block: GeneralSettings
  field: GeneralField
  saving: boolean
  disabled: boolean
  onWrite: (key: string, value: unknown) => Promise<boolean>
  onPick: () => void
  onOpen: () => void
}) {
  if (field.kind === "switch")
    return (
      <SwitchRow
        id={`general-${field.key}`}
        title={fieldLabel(field.key)}
        checked={rowOn(block, field.key)}
        disabled={disabled || saving}
        onCheckedChange={(next) => void onWrite(field.key, next)}
        data-setting={field.key}
      />
    )
  return (
    <ValueRow
      title={fieldLabel(field.key)}
      // A key whose value reads wrong on its own carries the host's sentence about it.
      purpose={field.note}
      value={generalRowValue(block, field)}
      muted={!explicitly(block, field.key)}
      busy={saving}
      disabled={disabled}
      onClick={() => (field.kind === "pick" ? onPick() : onOpen())}
      data-setting={field.key}
    />
  )
}

/**
 * One of the host's settings, typed in: its value, the host's default behind it as the placeholder,
 * and a reset where the file holds a value — which writes null, so the key leaves the file and the
 * host's default takes over. A number that isn't one, or a list's entry left empty, is refused here
 * before anything is written.
 */
function FieldForm({
  block,
  field,
  saving,
  commit,
  subject,
  onClose,
}: {
  block: GeneralSettings
  field: GeneralField
  saving: boolean
  commit: (key: string, value: unknown) => Promise<void>
  /** What the form is about, so a refusal about another bot's field is not drawn in this one. */
  subject: string
  onClose: () => void
}) {
  const large = useLarge()
  const fallback = block.defaults[field.key]
  return (
    <EditForm
      label={fieldLabel(field.key)}
      subject={subject}
      busy={saving}
      surface={large ? "card" : "screen"}
      value={draftOf(block, field)}
      kind={field.kind === "number" ? "number" : "text"}
      placeholder={field.kind === "list" ? "comma, separated" : String(fallback ?? "")}
      note={field.restart ? RESTART_NOTE : undefined}
      onSave={async (text) => {
        const parsed = draftValue(field, text)
        if (!parsed.ok) {
          throw new AppWords(
            field.kind === "number" ? "That isn't a number." : "Couldn't save that.",
          )
        }
        await commit(field.key, parsed.value)
        onClose()
      }}
      onReset={
        explicitly(block, field.key) ? () => commit(field.key, null).then(onClose) : undefined
      }
      onCancel={onClose}
    />
  )
}

/**
 * What a bot is, on its own page: its switches and the plugin its host runs, then what it looks like
 * and how it connects, then what sits on its Hermes. Every setting is a value that opens its edit or
 * its pick — no card holds a field (ADR 0055) — but the plugin is a fact the page reports, so its
 * row opens nothing (ADR 0143).
 */
export function BotRows({ profile, onOpen }: { profile: Profile; onOpen: (id: string) => void }) {
  const linked = Boolean(profile.hostId)
  // The version the bot's host runs, off the `info` read the page already makes for its gates.
  const plugin = usePluginVersion(profile)
  const reported = plugin && (plugin.version ?? "No plugin")
  // Whether this device hears the bot's changes as they happen, or asks for them on a timer.
  const status = useLiveStatus(profile)

  // What this device keeps follows the Host's own answer, never the copy it cached from an earlier
  // open (ADR 0132), and only when the version moved: the banner and the Settings menu's tag read
  // this field, so they say what the Host said rather than what this device remembered.
  useEffect(() => {
    if (!plugin?.fromHost) return
    // A host that answers without a plugin runs none, so no version is stored and the banner that
    // read one goes; a host whose version moved replaces it. Either way the field follows the host.
    const next = plugin.version ?? undefined
    if (next === profile.pluginVersion) return
    void db.profiles.update(profile.id, { pluginVersion: next })
  }, [profile.id, profile.pluginVersion, plugin])

  return (
    <>
      {/* A linked bot's server is not the reader's to see, so those rows are the unlinked bot's only:
          the subagent model lives on the Delegation page. */}
      {!linked && (
        <ValueRow
          title="API URL"
          value={profile.baseUrl}
          onClick={() => onOpen("base-url")}
          data-setting="base-url"
        />
      )}
      {!linked && (
        <ValueRow
          title="API key"
          value={profile.apiKey ? "••••••••" : ""}
          onClick={() => onOpen("server-key")}
          data-setting="server-key"
        />
      )}
      <ValueRow
        title="Plugin version"
        value={reported}
        muted={!plugin?.version}
        data-setting="plugin"
      />
      {/* How this device hears the bot's changes, under the plugin it hears them from: the plugin's
          version says whether its stream exists, and this says whether one is open. The status and the
          reason that explains it stand on one line — `Push (Stream open)` — so a reader who wants to
          know why reads it there rather than on a second line, and the line wears the colour the state
          earns: the accent for a stream open, the warning tone for one the bot has not got, and muted
          for a bot nothing is heard for. It reports, as the row above it does, so it opens nothing
          (ADR 0143). */}
      <ValueRow
        title="Connection"
        value={`${CONNECTION_LABELS[status].label} (${CONNECTION_LABELS[status].detail})`}
        tone={status === "connecting" || status === "unsupported" ? "warning" : undefined}
        muted={status === "off"}
        data-setting="connection"
      />
    </>
  )
}

/** The bot's own page, the rows of it drawn as a card of their own. */
export function BotCard({ profile, onOpen }: { profile: Profile; onOpen: (id: string) => void }) {
  return (
    <div data-bot-card>
      <Group>
        <BotRows profile={profile} onOpen={onOpen} />
      </Group>
    </div>
  )
}

/** The chain a bot's host tries after its main model: what the Fallback providers drill-in holds. */
function FallbacksPage({ profile }: { profile: Profile }) {
  const { list, saving, save } = useFallbackModels(profile)
  const refusal = useScreenRefusal()
  const info = useModelInfo(profile)
  const providers = info?.providers ?? []
  const [pick, setPick] = useState<number>()
  const cannotEdit = !providers.length || saving

  const write = (next: ModelChoice[]) => void refusal.write("save that", () => save(next))

  // Adding is the screen's own action, in its header: a row that added was a setting among settings,
  // and this screen holds a chain of picks, not a row to write.
  useHeaderAction(
    "add",
    <Button
      variant="outline"
      size="icon-lg"
      className="size-11 rounded-full"
      aria-label="Add fallback"
      // Hermes holds a chain of two: at the cap the header has nothing left to add.
      disabled={cannotEdit || list.length >= MAX_FALLBACKS}
      onClick={() => setPick(list.length)}
    >
      <PlusIcon />
    </Button>,
  )

  return (
    <div className="flex flex-col gap-4" data-fallbacks>
      {list.length ? (
        <Group>
          {list.map((fallback, index) => (
            <ValueRow
              key={index}
              title={`Fallback ${index + 1}`}
              value={fullModel(fallback)}
              onClick={() => setPick(index)}
              disabled={cannotEdit}
              busy={saving}
              data-fallback={index + 1}
              trailing={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-lg"
                  className="size-11 shrink-0"
                  aria-label={`Remove fallback ${index + 1}`}
                  disabled={saving}
                  onClick={() => write(list.filter((_, at) => at !== index))}
                >
                  <XIcon />
                </Button>
              }
            />
          ))}
        </Group>
      ) : (
        <p className="px-5 py-8 text-center text-sm text-muted-foreground">
          {cannotEdit && !providers.length
            ? "No fallbacks. This bot's Hermes hasn't reported the providers to pick one from."
            : "No fallbacks. Hermes tries the main model alone."}
        </p>
      )}

      <ModelPick
        open={pick !== undefined}
        title="Fallback provider"
        profile={profile}
        choice={pick === undefined ? undefined : list[pick]}
        fallback={{ label: "None" }}
        onPick={(next) => {
          if (pick === undefined) return
          if (next) {
            const kept = [...list]
            kept[pick] = next
            write(kept)
          } else if (pick < list.length) {
            write(list.filter((_, at) => at !== pick))
          }
        }}
        onClose={() => setPick(undefined)}
      />
    </div>
  )
}
