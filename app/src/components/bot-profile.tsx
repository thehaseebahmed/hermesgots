/**
 * A bot's profile: what the bot is, then the five things about it a reader comes here for — its
 * threads, the approvals it is waiting on, the browser it works in, what it has coming up, and
 * the files it is made of.
 *
 * The screen is a phone's, whatever the window: a face, its name and its state over one bar of five
 * icons, and one body under them. From 1024px it is drawn in the width a list lane has rather than
 * stretched across the pane — an identity is read in one column — and the chat opens it as a side
 * drawer instead of a screen (ADR 0219).
 */
import {
  BellOffIcon,
  CheckIcon,
  CircleAlertIcon,
  FingerprintIcon,
  HistoryIcon,
  MonitorIcon,
  PencilIcon,
  Rows3Icon,
  SettingsIcon,
  ShieldCheckIcon,
  UserIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Link, useNavigate } from "react-router"

import { BackButton } from "@/components/back-button"
import { Banner, Retry } from "@/components/banner"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import { Bot } from "@/components/bot"
import { BOTS, botIdOf } from "@/components/bots"
import { PickSurface } from "@/components/pick-surface"
import { RoutineRow } from "@/components/routine-row"
import { Caption, Group, Screen } from "@/components/settings-chrome"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { PAGE_BODY } from "@/lib/layout"
import {
  BotEditScreen,
  BotSettingsPage,
  CapabilityRows,
  DeleteBot,
} from "@/components/bot-settings"
import { ProfileBrain } from "@/components/bot-profile/brain"
import { BrowserTab } from "@/components/bot-profile/browser"
import { ProfileDictation, VocabularyScreen } from "@/components/bot-profile/dictation"
import { FILE_ICONS, FILE_IDS, FILE_TITLES, ProfileFileScreen } from "@/components/bot-profile/file-screen"
import { ProfileProviders, ProviderScreen } from "@/components/bot-profile/providers"
import { BotChatRow } from "@/components/chat/bot-chat-row"
import { botListActions } from "@/components/chat/bot-list-actions"
import { ChatHeader } from "@/components/chat/chat-header"
import { HEADER_MENU_BARE, HeaderMenu } from "@/components/header-menu"
import { GroupHeading, ItemRow, RowList } from "@/components/item-list"
import { botName } from "@/lib/bot-name"
import { useBotHost } from "@/lib/use-bot"
import {
  isDefaultProfile,
  PROFILE_FEATURES,
  profileBaseUrl,
  profileSlugOf,
} from "@/lib/bot-profiles"
import { botSubOf, botSubPath, botSubject } from "@/lib/bot-subs"
import { usePluginFeatureOn } from "@/lib/features"
import { useLiveStatus } from "@/lib/live"
import { useSpeech } from "@/lib/host-speech"
import { renameHostProfile } from "@/lib/hermes"
import { serverRoot } from "@/lib/host-url"
import { useLarge } from "@/lib/media"
import { useNav } from "@/lib/nav"
import { adoptRegistryBot } from "@/lib/registry"
import { quietly } from "@/lib/report"
import { holdsUnsavedChanges } from "@/lib/unsaved"
import { MIN_PLUGIN_VERSION } from "@/lib/plugin-version"
import { pluginOutdated } from "@/lib/version"
import { useProfileFilesRead } from "@/lib/profile-files"
import { tell } from "@/lib/tell"
import { spoken } from "@/lib/words"
import { updateProfile } from "@/lib/db"
import { setBotMuted } from "@/lib/push"
import { useBotRows } from "@/lib/chat-rows"
import { connectionKey } from "@/lib/connection"
import { useSessionRows, type SessionRow } from "@/lib/code"
import { keeps } from "@/lib/code-filter"
import { compareChatOrder, type BotListRow } from "@/lib/chat-list"
import { lastActivityAt } from "@/lib/session-work"
import { SessionItem } from "@/components/session-row"
import {
  botAdvancedPath,
  botPageOf,
  botProfileTabPath,
  type BotTab,
  type ProfileTab,
} from "@/lib/bot-tabs"
import type { BotSub } from "@/lib/bot-subs"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import type { Profile } from "@/lib/db"
import { presenceLine } from "@/lib/presence"
import { usePoll } from "@/lib/poll"
import { useReadPoint } from "@/lib/read-point"
import { askRoutine, useRoutineReads } from "@/lib/routine-reads"
import { routineGroups } from "@/lib/routine-groups"
import { standingOf } from "@/lib/routine-standing"
import { useSyncState } from "@/lib/sync"
import { reasonText, useAllLiveRuns, useWaitingSessions } from "@/lib/waiting"
import { useNow } from "@/lib/threads"
import { threadGroups } from "@/lib/thread-groups"
import { cn } from "@/lib/utils"

/**
 * What a press on the profile's own controls asks for: a tab of the bar, a sub-screen — with the item
 * it names where that sub-screen is a list's — or an address.
 */
type PressTarget = { tab?: ProfileTab; sub?: string; item?: string; to?: string }

/** One tab of the bar: the segment that opens it, what it is called, and the mark it wears. */
type Tab = { segment: ProfileTab; title: string; icon: LucideIcon }

/**
 * The capability page the profile's drawer is showing, and the screen standing over it — one of MCP's
 * servers or one of Skills' notes — since a page drawn over a chat cannot move the address its rows
 * would otherwise be (ADR 0221).
 */
export type BotPageOpen = { tab: BotTab; sub?: string }

/**
 * The five, in the order a reader walks them. The first is the bot's threads and is the
 * address a bot's profile is at, so a reader lands on what the bot is saying.
 */
const PROFILE_TAB_BAR: readonly Tab[] = [
  { segment: "threads", title: "Threads", icon: Rows3Icon },
  { segment: "approvals", title: "Approvals", icon: ShieldCheckIcon },
  { segment: "browser", title: "Browser", icon: MonitorIcon },
  { segment: "upcoming", title: "Upcoming", icon: HistoryIcon },
  { segment: "profile", title: "Profile", icon: FingerprintIcon },
]

/**
 * The one inset every tab's body stands on: the page's own 16px gutter on both sides, and 16px above,
 * so no tab starts flush under the bar and no tab's rows run to the screen's edge. The rows inside a
 * tab keep their own bleed (`ItemRow`'s) so their content lands on the same edge as the header's.
 */
const TAB_BODY = cn(PAGE_BODY, "pt-4")

/** How long a stream is given to open before the page reports its absence: a healthy one opens at once. */
const POLLING_SETTLE_MS = 3_000

/**
 * Whether this bot's changes arrive on a timer rather than as they happen. Only a stream that is being
 * opened, or one the plugin has not got, is a bot polling: `off` is a bot nothing is heard for at all
 * — turned off, with no key and address to call, or a device that is away — which is idle rather than
 * degraded. `connecting` is also what a healthy bot holds for the first moments of a page opening, so
 * the answer waits for the status to settle: a warning drawn from it alone would flash in and vanish
 * (ADR 0259).
 */
function usePolling(profile: Profile) {
  const status = useLiveStatus(profile)
  const polling = status === "connecting" || status === "unsupported"
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!polling) return
    const timer = window.setTimeout(() => setSettled(true), POLLING_SETTLE_MS)
    return () => {
      window.clearTimeout(timer)
      // The answer starts over with the next status: a stream that opens clears the warning, and one
      // that drops gets its own moment before the page says so.
      setSettled(false)
    }
  }, [polling, status])
  return polling && settled
}

/**
 * A bot's profile. `onClose` leaves a profile that is a screen of its own, by a back (ADR 0248).
 *
 * `page` is the capability page the profile's drawer is showing — its MCP servers or its skills —
 * drawn in the drawer's body under the page's own bar, back onto the profile (ADR 0221). `onPage` is
 * how that page is opened and closed; a profile that is a screen has no pages inside it, since a page
 * there is an address of its own.
 */
export function BotProfile({
  profile,
  tab: asked,
  sub,
  page,
  onTab,
  onSub,
  onPage,
  onClose,
  closes,
  className,
}: {
  profile: Profile
  tab?: ProfileTab
  /** The sub-screen the address named, where it named one this tab holds. */
  sub?: BotSub
  /** The capability page standing over the profile, where its drawer holds one, and its own screen. */
  page?: BotPageOpen
  /**
   * What a tab press does where the profile is a drawer: the chat is the screen, so the profile moves
   * between its own tabs without leaving it. Left off on a screen, where every tab is an address.
   */
  onTab?: (tab: ProfileTab) => void
  /** The drawer's own sub-screen, opened and closed without an address, for the same reason. */
  onSub?: (id: string | undefined) => void
  /** The drawer's own page: opened from a capability's row, closed back onto the profile. */
  onPage?: (page: BotPageOpen | undefined) => void
  onClose?: () => void
  /** Whether `onClose` shuts a drawer (its X) rather than stepping back off a screen (a back). */
  closes?: boolean
  className?: string
}) {
  const name = botName(profile)
  const host = useBotHost(profile.id)
  const tab = asked ?? "threads"
  // The provider form the address names, where it names one: below 1024px it takes the profile's
  // place, and from there it stands as a card over the tab (ADR 0256).
  const provider = sub?.id === "provider" && sub.item ? sub.item : undefined
  const navigate = useNavigate()
  const [picking, setPicking] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [nameDraft, setNameDraft] = useState("")
  const [savingName, setSavingName] = useState(false)
  const [renameError, setRenameError] = useState<string>()
  const nameInputRef = useRef<HTMLInputElement>(null)
  const canRename = usePluginFeatureOn(profile, PROFILE_FEATURES.rename)
  // What the bot's host hears on is the page's read, not its group's: a read that failed is said at
  // the top of the page beside the plugin's own alert, rather than halfway down it under the group's
  // caption. Only the Profile tab draws the two sections that read it — the providers this bot has
  // been given and the dictation group — so the other four ask the host nothing, and the two are
  // read whether or not this host advertises the switch that governs the second of them. A provider's
  // form draws those same providers, so it is handed this read rather than taking one of its own: the
  // page asks a host once, and opening a form and stepping back asks nothing (ADR 0259).
  const speech = useSpeech(tab === "profile" || provider !== undefined ? profile : null)
  const outdated = !profile.disabled && pluginOutdated(profile.pluginVersion)
  // Whether this device hears the bot's changes as they happen, or asks for them on a timer.
  const polling = usePolling(profile)

  const currentEditableName = isDefaultProfile(profile) ? profile.name : profileSlugOf(profile)

  const startRename = () => {
    setNameDraft(currentEditableName)
    setRenameError(undefined)
    setRenaming(true)
    requestAnimationFrame(() => {
      nameInputRef.current?.focus()
      nameInputRef.current?.select()
    })
  }

  const cancelRename = () => {
    if (savingName) return
    setRenaming(false)
    setRenameError(undefined)
  }

  const saveRename = async () => {
    const trimmed = nameDraft.trim()
    if (!trimmed || savingName) return
    if (trimmed === currentEditableName) {
      setRenaming(false)
      setRenameError(undefined)
      return
    }
    setSavingName(true)
    setRenameError(undefined)
    try {
      const slug = profileSlugOf(profile)
      const renamed = await renameHostProfile(profile, { name: slug, newName: trimmed })
      if (isDefaultProfile(profile)) {
        await updateProfile(profile.id, { name: renamed.display_name || trimmed })
      } else {
        const nextBaseUrl = renamed.base_url
          ? `${serverRoot(renamed.base_url)}/v1`
          : profileBaseUrl(profile.baseUrl, renamed.name)
        if (profile.hostId && renamed.bot_id && renamed.bot_id !== profile.id) {
          await adoptRegistryBot(renamed.bot_id, profile.id).catch(quietly("Adopting renamed bot"))
        }
        await updateProfile(profile.id, {
          name: renamed.name,
          baseUrl: nextBaseUrl,
          hermesProfile: renamed.name,
        })
      }
      tell.success("Renamed")
      setRenaming(false)
    } catch (err) {
      setRenameError(spoken(err, "Couldn't rename that profile."))
    } finally {
      setSavingName(false)
    }
  }
  // A press that would throw away what an editor holds asks first, whether it moves the address or
  // only the profile's own tab: the file is the bot's own words and nothing keeps a copy.
  const [asking, setAsking] = useState<PressTarget | null>(null)
  const settle = (target: PressTarget) => {
    setAsking(null)
    if (target.to) return navigate(target.to)
    if (target.tab !== undefined) {
      // A drawer moves its own tab; a screen moves the address the tab is.
      if (onTab) onTab(target.tab)
      else
        navigate(botProfileTabPath(profile.id, target.tab), {
          replace: true,
          state: { quiet: true },
        })
    }
    if (target.sub !== undefined) {
      if (onSub) onSub(target.item ? `${target.sub}/${target.item}` : target.sub || undefined)
      else
        navigate(botSubPath(profile.id, "bot", target.sub, target.item), {
          replace: true,
          state: { quiet: true },
        })
    }
  }
  /** A press on the profile's own controls: it acts, and asks first where an editor holds words. */
  const press = (target: PressTarget) => {
    if (holdsUnsavedChanges()) return setAsking(target)
    settle(target)
  }
  /** A press a link already knows how to make: it only has to be stopped where words would be lost. */
  const askFirst = (target: PressTarget) => {
    if (!holdsUnsavedChanges()) return false
    setAsking(target)
    return true
  }
  // A sub-screen's own close lands the tab it was opened from, in the sub-screen's place: the profile
  // is the screen, and what was over it is closed rather than stepped back from.
  const closeSub = () => {
    if (onSub) return onSub(undefined)
    navigate(botProfileTabPath(profile.id, tab), { replace: true, state: { quiet: true } })
  }
  const now = useNow()
  const large = useLarge()
  const { chatStores } = useSyncState()
  const state = presenceLine(profile, now, chatStores[profile.id]) ?? "Not seen yet"

  // A file is a screen of its own, its own bar and all: reading a markdown file is reading a
  // document, and the profile's face and tabs are not part of it.
  if (sub && sub.id in FILE_TITLES)
    return (
      <ProfileFileScreen profile={profile} file={sub.id} onClose={closeSub} onDeleted={closeSub} />
    )

  // The words its speech leans towards are a screen of their own too, opened from the profile's AI
  // Dictation group: a list is read and edited, not typed into a row.
  if (sub?.id === "vocabulary") return <VocabularyScreen profile={profile} onClose={closeSub} />

  // A provider's form: the key this bot holds for it and the address it dials, opened from the
  // profile's provider section and from the sheet that adds one (ADR 0256). From 1024px it is a card
  // over the profile, so the tab a reader pressed stays behind it; below it, the screen the address
  // pushes and the body it takes over.
  const overCard = provider !== undefined && large
  if (provider !== undefined && !large)
    return <ProviderScreen profile={profile} speech={speech} target={provider} onClose={closeSub} />
  // The tab draws as if nothing stood over it, since what does is a card over the body rather than a
  // sub-screen the body holds.
  const bodySub = overCard ? undefined : sub

  // A capability's page stands over the profile, in the drawer it was opened from: its own bar, its
  // own body, and no address of its own, since moving the address would take the chat behind it away
  // (ADR 0221).
  if (page && onPage) {
    const open = page.sub ? botSubOf(page.tab, page.sub) : undefined
    // The page's own back steps out of that screen first, then out of the page: the same two rungs the
    // settings screens walk, in the drawer instead of the pane (ADR 0221).
    const back = () => onPage(open ? { tab: page.tab } : undefined)
    return (
      <div
        data-bot-profile
        data-bot-profile-page={page.tab}
        className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto", className)}
      >
        <Screen
          title={open?.title ?? botPageOf(page.tab).title}
          subject={botSubject(profile.id, page.tab, open?.id)}
          leading={<BackButton label="Back" onClick={back} />}
        >
          <BotSettingsPage
            profile={profile}
            tab={page.tab}
            sub={open}
            onSub={(sub) => onPage({ tab: page.tab, sub })}
          />
        </Screen>
      </div>
    )
  }

  return (
    <div
      data-bot-profile
      data-bot-profile-tab={tab}
      className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto", className)}
    >
      <ChatHeader
        pinned
        title=""
        leading={
          onClose ? (
            closes ? (
              <BackButton label="Close" icon={<XIcon />} onClick={onClose} />
            ) : (
              <BackButton label="Back" onClick={onClose} />
            )
          ) : undefined
        }
        actions={
          <HeaderMenu label="Bot settings" className={HEADER_MENU_BARE}>
            <DropdownMenuItem
              data-profile-mute
              aria-pressed={Boolean(profile.muted)}
              onClick={() => void setBotMuted(profile.id, !profile.muted)}
            >
              <BellOffIcon />
              {profile.muted ? "Unmute notifications" : "Mute notifications"}
            </DropdownMenuItem>
            <DropdownMenuItem render={<Link to={botAdvancedPath(profile.id)} />}>
              <SettingsIcon />
              Advanced settings
            </DropdownMenuItem>
          </HeaderMenu>
        }
      />

      {/* The update a bot's plugin needs is the page's, not one tab's: it stands under the bar and over
          the face, so a reader who lands on any of the five tabs is told it before reading that tab. The
          bar's own foot is the only gap above it; the space below keeps it off the face. The words
          are short for a reason: a phone's banner column holds 300px, and a sentence that spends it
          wraps into two rows, so the update is asked for in the one line that fits.

          A speech read the host refused is said in the same slot, for the same reason: it is the
          page's answer about the bot, and the group that draws the settings is no place for it. */}
      {(outdated || polling || speech.readProblem) && (
        <div data-profile-alerts className={cn(PAGE_BODY, "flex flex-col gap-3 pb-4")}>
          {outdated && (
            <Banner tone="warning">
              {`Update this bot's plugin to ${MIN_PLUGIN_VERSION} or newer.`}
            </Banner>
          )}
          {/* What polling costs, under the update that would end it: a reader who meets a bot whose
              changes arrive on a timer is told why they lag, and the Connection row on Advanced says
              which of the three reasons it is (ADR 0259). */}
          {polling && (
            <Banner tone="warning">This bot is polling, so its changes may arrive late.</Banner>
          )}
          {speech.readProblem && (
            <Banner tone="error" action={speech.retry && <Retry onRetry={speech.retry} />}>
              {speech.readProblem}
            </Banner>
          )}
        </div>
      )}

      <div className={cn(PAGE_BODY, "flex flex-col items-center gap-1 pb-5")}>
        <button
          type="button"
          aria-label="Change image"
          data-profile-image
          className="relative rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setPicking(true)}
        >
          {/* The face keeps its size, with a ring of room around it so the circle reads as the
              bot's own rather than as the page's edge. */}
          <span className="flex size-28 items-center justify-center rounded-full bg-muted/60 p-2">
            <Bot id={profile.botId} label={name} className="size-24 rounded-full" />
          </span>
          <span className="absolute right-1 bottom-1 flex size-6 items-center justify-center rounded-full bg-card text-foreground ring-1 ring-foreground/10">
            <PencilIcon className="size-3" />
          </span>
        </button>
        {renaming ? (
          <form
            className="mt-2 flex max-w-full flex-col items-center gap-1"
            onSubmit={(event) => {
              event.preventDefault()
              void saveRename()
            }}
          >
            <div className="flex max-w-full items-center justify-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-lg"
                aria-label="Cancel rename"
                data-cancel-bot-name
                disabled={savingName}
                className="size-11 shrink-0 rounded-full text-muted-foreground"
                onClick={cancelRename}
              >
                <XIcon className="size-4" />
              </Button>
              <input
                ref={nameInputRef}
                value={nameDraft}
                onChange={(event) => setNameDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault()
                    cancelRename()
                  }
                }}
                aria-label="Bot name"
                data-edit-bot-name-input
                autoCapitalize={isDefaultProfile(profile) ? "sentences" : "none"}
                autoCorrect="off"
                spellCheck={false}
                disabled={savingName}
                size={Math.max(8, Math.min(24, nameDraft.length + 1))}
                className="min-w-0 max-w-56 border-0 border-b-2 border-foreground/30 bg-transparent pb-0.5 text-center text-2xl font-semibold tracking-tight outline-none transition-colors focus:border-primary"
              />
              <Button
                type="submit"
                variant="ghost"
                size="icon-lg"
                aria-label="Save name"
                data-save-bot-name
                disabled={!nameDraft.trim() || savingName}
                className="size-11 shrink-0 rounded-full text-primary"
              >
                {savingName ? <Spinner className="size-4" /> : <CheckIcon className="size-5" />}
              </Button>
            </div>
            {renameError && (
              <p role="alert" className="px-4 text-center text-xs text-destructive">
                {renameError}
              </p>
            )}
          </form>
        ) : (
          <div className="mt-2 flex items-center justify-center gap-1">
            {canRename && <span aria-hidden className="size-11 shrink-0" />}
            <h1 className="text-2xl font-semibold tracking-tight" data-bot-profile-name>
              {name}
            </h1>
            {canRename && (
              <Button
                type="button"
                variant="ghost"
                size="icon-lg"
                aria-label="Edit name"
                data-edit-bot-name
                className="size-11 shrink-0 rounded-full text-muted-foreground"
                onClick={startRename}
              >
                <PencilIcon className="size-4" />
              </Button>
            )}
          </div>
        )}
        <p className="text-sm text-muted-foreground" data-bot-profile-state>
          {host && (
            <>
              <span data-bot-profile-host>{host}</span>
              {" · "}
            </>
          )}
          {state}
        </p>
      </div>

      <div className={PAGE_BODY}>
        <nav
          aria-label={`${name}'s profile`}
          // The screen is a phone's whatever the window (ADR 0219): the bar is never wider than the 412px
          // a phone is drawn at — Material 3's, which the app's list lanes keep — and never wider than the
          // lane's own column, whose 16px gutters it keeps like the cards under it. Within that it
          // centres, so the five icons sit at one distance instead of spreading across the pane.
          className="mx-auto flex w-full max-w-103 items-center justify-between rounded-full bg-muted p-1.5"
        >
          {PROFILE_TAB_BAR.map((one) => {
            const Icon = one.icon
            const active = one.segment === tab
            const look = cn(
              "flex size-11 items-center justify-center rounded-full text-muted-foreground transition-colors",
              active && "bg-background text-foreground shadow-sm",
            )
            // In a drawer the tab is a press on the profile itself; on a screen it is an address, so a
            // reader can keep one, open it in a new tab, and land back on it.
            return onTab ? (
              <button
                key={one.segment}
                type="button"
                aria-current={active ? "page" : undefined}
                aria-label={one.title}
                data-profile-tab={one.segment}
                className={look}
                onClick={() => press({ tab: one.segment })}
              >
                <Icon className="size-5" />
              </button>
            ) : (
              <Link
                key={one.segment}
                to={botProfileTabPath(profile.id, one.segment)}
                replace
                state={{ quiet: true }}
                aria-current={active ? "page" : undefined}
                aria-label={one.title}
                data-profile-tab={one.segment}
                className={look}
                onClick={(event) => {
                  if (askFirst({ tab: one.segment })) event.preventDefault()
                }}
              >
                <Icon className="size-5" />
              </Link>
            )
          })}
        </nav>
      </div>

      <div className="flex flex-1 flex-col pb-[max(2rem,env(safe-area-inset-bottom))]">
        <PickSurface
          open={picking}
          onOpenChange={(open) => !open && setPicking(false)}
          title="Image"
        >
          {/* The pictures as pictures: two to a row on a phone, more where the sheet becomes the
              wider card, since picking a face is done by looking rather than by reading. */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {BOTS.map((bot) => {
              const chosen = bot.id === botIdOf(profile.botId)
              return (
                <button
                  key={bot.id}
                  type="button"
                  data-bot-image={bot.id}
                  aria-pressed={chosen}
                  className={cn(
                    "flex flex-col items-center gap-2 rounded-2xl px-2 py-3 outline-none",
                    "focus-visible:ring-2 focus-visible:ring-ring",
                    chosen ? "bg-muted ring-1 ring-foreground/10" : "hover:bg-muted/60",
                  )}
                  onClick={() => {
                    void updateProfile(profile.id, { botId: bot.id })
                    setPicking(false)
                  }}
                >
                  <Bot id={bot.id} className="size-16" />
                  <span className="text-sm">{bot.name}</span>
                </button>
              )
            })}
          </div>
        </PickSurface>
        <ConfirmDestructive
          open={asking !== null}
          title="Discard changes?"
          description="Your edits to this file are lost."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          onOpenChange={(open) => !open && setAsking(null)}
          onConfirm={async () => {
            if (asking) settle(asking)
          }}
        />
        {bodySub ? (
          <BotEditScreen profile={profile} sub={bodySub} close={closeSub} surface="screen" />
        ) : (
          <div className={cn(TAB_BODY, "flex min-h-0 flex-1 flex-col")}>
            <TabBody
              profile={profile}
              tab={tab}
              speech={speech}
              onSub={onSub}
              onPage={onPage}
              press={press}
              askFirst={askFirst}
            />
          </div>
        )}
      </div>
      {overCard && (
        <ProviderScreen profile={profile} speech={speech} target={provider} onClose={closeSub} />
      )}
    </div>
  )
}

/**
 * One tab's body. Each is a screen's worth of its own: the approvals a bot waits on, the browser it
 * works in, what it has coming up, and the files it is made of.
 */
function TabBody({
  profile,
  tab,
  speech,
  onSub,
  onPage,
  press,
  askFirst,
}: {
  profile: Profile
  tab: ProfileTab
  /** The page's own speech read, handed to the group that draws it (ADR 0255). */
  speech: ReturnType<typeof useSpeech>
  /** What a sub-screen press does where the profile is a drawer: opens it in place. */
  onSub?: (id: string | undefined) => void
  /** What a capability's press does in the drawer: the page, in the profile's own place. */
  onPage?: (page: BotPageOpen | undefined) => void
  press: (target: PressTarget) => void
  askFirst: (target: { tab?: ProfileTab; sub?: string }) => boolean
}) {
  if (tab === "threads") return <ThreadsTab profile={profile} />
  if (tab === "approvals") return <ApprovalsTab profile={profile} />
  if (tab === "upcoming") return <UpcomingTab profile={profile} />
  if (tab === "browser") return <BrowserTab profile={profile} />
  if (tab === "profile")
    return (
      <ProfileTab
        profile={profile}
        speech={speech}
        onSub={onSub}
        onPage={onPage}
        press={press}
        askFirst={askFirst}
      />
    )
  return null
}

/**
 * What the bot is made of: its soul, who it is there for, and what it remembers — three tiles, each
 * opening its file whole. The three stand whatever the host says, because a bot is made of its three
 * files whether or not its host answers for them; a host that refused the read is what a press says
 * in a toast, rather than a tile that vanished or a screen with nothing on it.
 */
function ProfileTab({
  profile,
  speech,
  onSub,
  onPage,
  press,
  askFirst,
}: {
  profile: Profile
  /**
   * The page's own speech read, the one both sections draw — the dictation settings and the
   * providers section at the end of the tab — and the page says what it refused (ADR 0255).
   */
  speech: ReturnType<typeof useSpeech>
  onSub?: (id: string | undefined) => void
  /** The drawer's own page: the capability rows open it in place rather than leaving the chat. */
  onPage?: (page: BotPageOpen | undefined) => void
  press: (target: PressTarget) => void
  askFirst: (target: { tab?: ProfileTab; sub?: string }) => boolean
}) {
  const { files, failed } = useProfileFilesRead(profile)
  const { root } = useNav()
  return (
    // The born of a settings page, so a caption and its card stand apart by the same gap here as
    // they do on every other page of the app (ADR 0166).
    <div data-profile-profile className="flex flex-col gap-4">
      <div data-profile-files className="grid grid-cols-2 gap-3">
        {FILE_IDS.map((id, place) => {
          const one = files?.find((file) => file.id === id)
          const Icon = FILE_ICONS[id] ?? UserIcon
          return (
            <ProfileFileLink
              key={id}
              profile={profile}
              file={id}
              place={place}
              refused={failed}
              onSub={onSub}
              press={press}
              askFirst={askFirst}
            >
              <Card
                size="sm"
                className="h-full min-h-32 justify-between transition-colors hover:bg-muted/60"
              >
                <p className="px-4 text-xs font-semibold tracking-widest uppercase">
                  {FILE_TITLES[id] ?? id}
                </p>
                <div className="flex items-end justify-between px-4 text-muted-foreground">
                  <span className="text-xs">
                    {failed
                      ? "Couldn't read"
                      : !files
                        ? "Reading…"
                        : one?.modified == null
                          ? "Not written yet"
                          : new Date(one.modified).toLocaleDateString()}
                  </span>
                  <Icon className="size-4" />
                </div>
              </Card>
            </ProfileFileLink>
          )
        })}
      </div>
      <ProfileBrain profile={profile} />
      {/* What it hears with, and the words it leans towards: the settings its host's `stt` tab
          cannot hold, since none of them is a `config.yaml` key (ADR 0234). */}
      <ProfileDictation
        profile={profile}
        speech={speech}
        onVocabulary={() => press({ sub: "vocabulary" })}
      />
      {/* What the bot reaches for: the servers it works with, and the skills it can load. */}
      <Caption>Capabilities</Caption>
      <Group>
        <CapabilityRows
          profile={profile}
          // Only the drawer opens a page in place: on a screen the row is the page's address, and a
          // press that could only do nothing is not a press.
          onOpen={onPage ? (tab) => onPage({ tab }) : undefined}
        />
      </Group>
      {/* The providers this bot has been given: last of the tab's own sections, above the way out,
          since the request puts them at the end (ADR 0256). */}
      <ProfileProviders
        profile={profile}
        speech={speech}
        onOpen={(target) => press({ sub: "provider", item: target })}
      />
      <DeleteBot profile={profile} onDeleted={() => root("/settings")} />
    </div>
  )
}

/**
 * What the bot has coming up: its enabled routines, each drawn as the row the Routines list draws,
 * under the head of how often it runs — Daily, Weekly, Monthly and Custom — and A to Z inside each
 * head. One read of its host when the tab opens and whenever the app comes back, which is the pace a
 * routine's own screen keeps when it holds no run in flight.
 *
 * No row wears the bot's face on its corner or says its name: every row here is that one bot's, and
 * the screen's own face and name are over them — the rule its Threads tab keeps.
 */
function UpcomingTab({ profile }: { profile: Profile }) {
  const { of } = useRoutineReads()
  const connection = connectionKey(profile)
  const read = of(profile.id, connection)
  usePoll(
    () => {
      void askRoutine(profile)
    },
    false,
    [profile.id, connection],
  )
  const now = useNow()
  const jobs = (read?.cron?.jobs ?? []).filter((job) => job.enabled)
  const groups = routineGroups(jobs)

  if (!jobs.length)
    return (
      <p
        data-profile-empty="upcoming"
        className="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground"
      >
        This bot has no routines yet.
      </p>
    )

  return (
    <div data-profile-upcoming className="flex flex-col gap-3">
      {groups.map((group) => (
        <section key={group.key} className="flex flex-col gap-2" aria-label={group.label}>
          <GroupHeading label={group.label} count={group.items.length} />
          <RowList>
            {group.items.map((job) => (
              <li key={job.id}>
                <RoutineRow
                  bot={profile}
                  job={job}
                  standing={standingOf(job, read?.cron?.runs[job.id])}
                  now={now}
                />
              </li>
            ))}
          </RowList>
        </section>
      ))}
    </div>
  )
}

/**
 * One file's tile, as a door: an address on a screen, and a press on the profile itself in a drawer,
 * where moving the address would leave the chat the drawer is over. A host that refused the read
 * still has a tile — the bot is made of its files whatever its host says — and its press says so in
 * a toast rather than opening a screen with nothing on it.
 */
function ProfileFileLink({
  profile,
  file,
  place,
  refused,
  onSub,
  press,
  askFirst,
  children,
}: {
  profile: Profile
  file: string
  place: number
  /** The host refused the read: the tile stands, and its press is a toast. */
  refused: boolean
  onSub?: (id: string | undefined) => void
  press: (target: PressTarget) => void
  askFirst: (target: { tab?: ProfileTab; sub?: string }) => boolean
  children: ReactNode
}) {
  // A third card takes the row under the pair rather than standing alone against its left edge,
  // which is a grid that reads as unfinished.
  const look = cn("block", place === 2 && "col-span-2")
  if (refused)
    return (
      <button
        type="button"
        data-profile-file-card={file}
        className={cn(look, "text-left")}
        onClick={() => tell.error("Couldn't read this bot's files from its host.")}
      >
        {children}
      </button>
    )
  if (onSub)
    return (
      <button
        type="button"
        data-profile-file-card={file}
        className={cn(look, "text-left")}
        onClick={() => press({ sub: file })}
      >
        {children}
      </button>
    )
  return (
    <Link
      to={botSubPath(profile.id, "bot", file)}
      data-profile-file-card={file}
      className={look}
      onClick={(event) => {
        if (!askFirst({ sub: file })) return
        event.preventDefault()
      }}
    >
      {children}
    </Link>
  )
}

/**
 * What the bot is waiting on the reader for: every chat and project session of it that holds an
 * approval or a question, said in the app's own words for the wait, and opening the chat it waits in.
 */
function ApprovalsTab({ profile }: { profile: Profile }) {
  const waits = useWaitingSessions().filter((one) => one.bot === profile.id)
  if (!waits.length)
    return (
      <p
        data-profile-empty="approvals"
        className="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground"
      >
        No approvals or questions are waiting.
      </p>
    )
  return (
    <RowList data-profile-approvals>
      {waits.map((one) => (
        <li key={one.sessionId}>
          <ItemRow
            icon={<CircleAlertIcon />}
            tone="warning"
            warn
            title={one.title}
            line={reasonText(one.reason)}
            link={{ to: `/c/${one.sessionId}` }}
          />
        </li>
      ))}
    </RowList>
  )
}

/**
 * A row of the tab: what it is — a chat or room, or a coding session — and the standing the tab
 * orders and groups it by. A session's clock is `lastActivityAt`, the one its Code row reads, so
 * the two kinds fall under one day's head by one rule.
 */
type ThreadRow = {
  id: string
  at: number
  latest?: number
  pinned: boolean
  pinnedAt?: number
  archived?: boolean
} & ({ kind: "chat"; row: BotListRow } | { kind: "session"; row: SessionRow })

/**
 * What the bot is saying and doing: its chats and rooms, and the coding sessions it is running,
 * newest first, grouped under the head of when they moved — Today, Yesterday, This Week, This Month,
 * then the month's or year's name — and each row the list's own: a chat's as every list draws it,
 * and a session's as Code draws it, so its state, its project and its dot read the same on both
 * screens. No row wears the bot's face on its corner: every row here is that one bot's, and its face
 * is the screen's own above them. A thread the reader archived is no row here; the bot's chat list is
 * where the Archived pill brings it back, and Code's own list is where a resolved or archived session
 * stands. Its **Main** is no row of it either: it is the bot's own conversation with its host, the
 * screen a bot opens on, never a thread beside it (ADR 0182, ADR 0229).
 */
function ThreadsTab({ profile }: { profile: Profile }) {
  const answer = useBotRows([profile.id], "all", { dropMain: true })
  const sessions = useSessionRows(undefined, { bot: profile.id })
  const readPoint = useReadPoint()
  const runs = useAllLiveRuns()
  const navigate = useNavigate()
  const now = useNow()
  if (!answer || !sessions) return null
  const chats: ThreadRow[] = answer.rows.map((row) => ({
    kind: "chat",
    row,
    id: row.id,
    at: row.at,
    latest: row.latest,
    pinned: row.pinned,
    pinnedAt: row.pinnedAt,
    archived: row.archived,
  }))
  // Only the sessions Code's All pill keeps: a resolved or archived one is put away, and Code's
  // own list is where it stands (ADR 0202).
  const running: ThreadRow[] = sessions.rows
    .filter((row) => keeps("all", row))
    .map((row) => {
      const at = lastActivityAt(row.c)
      return {
        kind: "session",
        row,
        id: row.c.id,
        at,
        latest: at,
        pinned: Boolean(row.c.pinned),
        // A pin's own clock is what the pinned band is ordered by, whichever kind of row it marks;
        // a pin written before the app kept one reads as the earliest, as every row's does.
        pinnedAt: row.c.pinnedAt,
        archived: row.c.archived,
      }
    })
  const threads = [...chats, ...running].sort((a, b) => compareChatOrder(a, b, "latest"))
  const groups = threadGroups(threads, now)
  const actions = botListActions(profile.id, navigate)

  // A tab with nothing left to draw — no threads at all, or every one of them archived — is the
  // empty state, not a blank column: `groups` is where the archived rows have already been dropped.
  if (!groups.length)
    return (
      <div
        data-profile-empty="threads"
        className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center"
      >
        <p className="text-sm text-muted-foreground">
          {`No threads with ${botName(profile)} yet.`}
        </p>
        <Button onClick={() => void actions.newChat(false)}>New thread</Button>
      </div>
    )

  return (
    <div data-profile-threads className="flex flex-col gap-1">
      {groups.map((group) => (
        <section key={group.label} className="flex flex-col gap-1" aria-label={group.label}>
          <GroupHeading label={group.label} count={group.items.length} />
          <RowList>
            {group.items.map((item) => (
              <li key={item.id}>
                {item.kind === "chat" ? (
                  <BotChatRow
                    row={item.row}
                    now={now}
                    readPoint={readPoint(item.id)}
                    live={item.row.session ? runs[item.row.session] : undefined}
                    face={false}
                    link={actions.press(item.row, false)}
                  />
                ) : (
                  <SessionItem
                    row={item.row}
                    showProject
                    now={now}
                    waiting={item.row.waiting}
                    readPoint={readPoint(item.id)}
                  />
                )}
              </li>
            ))}
          </RowList>
        </section>
      ))}
    </div>
  )
}
