/**
 * The bot's tabs in your own Chrome, as the app lists them: the open tabs on its profile's Browser
 * tab, and the card a stuck bot leaves in the chat. Each takes what it draws and says what was
 * pressed; `browse-page.tsx` is where the host comes in, and `browse-screen.tsx` draws one tab.
 */
import {
  ExternalLinkIcon,
  GlobeIcon,
  HandIcon,
  Maximize2Icon,
  RadioIcon,
  XIcon,
} from "lucide-react"

import {
  BROWSE_URL,
  browseFix,
  browseLine,
  needsSetup,
  siteOf,
  tabName,
  type BrowseStatus,
  type BrowseTab,
} from "@/lib/browse"
import { panOf } from "@/lib/phone"
import { openLink } from "@/lib/open-link"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { SettingsRow, SettingsSection } from "./profile-parts"
import { Button } from "./ui/button"

/** The open tabs, the ones the bot is stuck in first, as its host lists them. */
export function OpenTabs({
  name,
  tabs,
  closing,
  onOpen,
  onClose,
}: {
  name: string
  tabs: BrowseTab[]
  /** The tab whose close is on its way. */
  closing?: number
  onOpen: (tab: BrowseTab) => void
  onClose: (tab: BrowseTab) => void
}) {
  if (!tabs.length)
    return (
      <SettingsSection title="Open tabs">
        <p className="px-4 py-5 text-muted-foreground">{name} has no tabs open in your Chrome.</p>
      </SettingsSection>
    )
  return (
    <SettingsSection title="Open tabs">
      {tabs.map((tab) => (
        <div key={tab.id} className="flex items-center gap-1 pr-2">
          <div className="min-w-0 flex-1">
            <SettingsRow
              icon={tab.waiting || tab.held ? HandIcon : GlobeIcon}
              accent={Boolean(tab.waiting)}
              title={tabName(tab)}
              value={tab.held ? "You’re using it" : tab.waiting?.message}
              sub={[siteOf(tab.url), tab.lent ? "Lent by you" : ""].filter(Boolean).join(" · ")}
              onClick={() => onOpen(tab)}
            />
          </div>
          {/* A tab of yours is taken back in Chrome, not closed from here. */}
          {!tab.lent && (
            <button
              type="button"
              aria-label={`Close ${tabName(tab)}`}
              disabled={closing === tab.id}
              onClick={() => onClose(tab)}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent disabled:opacity-50"
            >
              <XIcon className="size-5" />
            </button>
          )}
        </div>
      ))}
    </SettingsSection>
  )
}

/** How browse is on the bot's host, and, where it was never set up, the chat that sets it up. */
export function BrowseStatusCard({
  bot,
  title,
  status,
  onSetUp,
}: {
  bot: string
  title: string
  status: BrowseStatus
  /** Opens a new chat with the setup written in its box. */
  onSetUp: () => void
}) {
  return (
    <SettingsSection title={title}>
      <SettingsRow icon={RadioIcon} title={browseLine(status)} sub={browseFix(status)} />
      {needsSetup(status) && (
        <div className="px-4 py-3">
          <Button className="h-11 w-full bg-(--hub) hover:bg-(--hub)/85" onClick={onSetUp}>
            <span className="truncate">Ask {bot} to set up</span>
          </Button>
          <a
            href={BROWSE_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Learn more about browse"
            onClick={(event) => {
              event.preventDefault()
              openLink(BROWSE_URL)
            }}
            className="-mb-2 flex h-11 items-center justify-center gap-1.5 rounded-full text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            Learn more <ExternalLinkIcon className="size-4" aria-hidden />
          </a>
        </div>
      )}
    </SettingsSection>
  )
}

/** A panned phone's frame, height over width: a page's 16:10. */
const PAN_BOX = 10 / 16

/**
 * The tab of your Chrome the bot is at work in, drawn live under its work row in a small browser
 * frame: what it is on above the page, and below it the two ways in, taking the tab over and the full
 * screen. Once the work is over it says so for a beat, then folds up into the row (`leaving`).
 */
export function LiveTab({
  name,
  frame,
  live,
  leaving,
  busy,
  onOpen,
  onHold,
  pan,
}: {
  /** The bot's name, for what a reader hears the picture is. */
  name: string
  frame: {
    image: string
    width: number
    height: number
    title: string
    url: string
    held?: boolean
  }
  live: boolean
  leaving?: boolean
  /** A take-over or a hand-back is on its way. */
  busy?: boolean
  /** Opens the tab full screen. Missing once the tab is gone, with its controls. */
  onOpen?: () => void
  /** Takes the tab over, or hands it back. */
  onHold?: (held: boolean) => void
  /**
   * A phone's screen in a page's frame: the strip of it around where the bot last touched, `focus`
   * as fractions of the screen, marked; with no touch yet, its top.
   */
  pan?: { focus?: { x: number; y: number } }
}) {
  const page = tabName(frame)
  const site = siteOf(frame.url)
  const held = Boolean(frame.held)
  const focus = pan?.focus
  const picture = pan ? (
    <div className="relative aspect-[16/10] w-full overflow-hidden">
      <div
        className="absolute inset-x-0 top-0 motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-(--ease-emphasized-decelerate)"
        style={{
          aspectRatio: `${frame.width || 9} / ${frame.height || 19.5}`,
          transform: `translateY(-${panOf(focus?.y ?? 0, frame, PAN_BOX) * 100}%)`,
        }}
      >
        <img src={frame.image} alt="" draggable={false} className="block size-full" />
        {focus && (
          // The bot's cursor, DroidPod's arrow drawn as a hollow outline in the bot's colour with a
          // neon glow, its tip on the touch. The light theme's colour in both themes: it stands on the
          // phone's screen, not on the app. DroidPod is MIT licensed: plugin/phone_contract/LICENSE.
          <svg
            aria-hidden
            data-phone-touch=""
            viewBox="-3 -3 26 26"
            className="absolute size-8 -translate-x-[4px] -translate-y-[4px] overflow-visible text-(--hub-l,var(--hub)) [filter:drop-shadow(0_0_2px_currentColor)_drop-shadow(0_0_7px_currentColor)] motion-safe:transition-[left,top] motion-safe:duration-500 motion-safe:ease-(--ease-emphasized-decelerate)"
            style={{ left: `${focus.x * 100}%`, top: `${focus.y * 100}%` }}
          >
            <path
              d="M0 0 5.6 18.4 8.8 8.8 18.4 5.6Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>
    </div>
  ) : (
    <img
      src={frame.image}
      alt=""
      draggable={false}
      style={{ aspectRatio: `${frame.width || 16} / ${frame.height || 10}` }}
      className="block max-h-80 w-full object-cover object-top"
    />
  )
  return (
    <div
      data-browse-live={live ? "live" : "done"}
      data-leaving={leaving ? "" : undefined}
      inert={leaving ? true : undefined}
      className="browse-live w-full max-w-[520px] self-start"
    >
      <div className="browse-live-inner">
        {/* A border rather than a ring: the fold clips whatever is drawn outside the card. */}
        <figure
          aria-label={pan ? `${name} on its phone` : `${name} in ${page}`}
          className="m-0 flex flex-col overflow-hidden rounded-[20px] border border-border bg-card"
        >
          <header className="flex h-11 items-center gap-2 border-b border-border px-3.5">
            <span
              aria-hidden
              className={cn(
                "size-2 shrink-0 rounded-full",
                held
                  ? "bg-foreground"
                  : live
                    ? "bg-(--hub) motion-safe:animate-pulse"
                    : "bg-muted-foreground",
              )}
            />
            <span className="shrink-0 text-xs font-semibold">
              {held ? "You" : live ? "Live" : "Done"}
            </span>
            <span className="min-w-0 truncate text-[13px] text-muted-foreground">
              <span className="font-medium text-foreground">{page}</span>
              {site && site !== page ? ` · ${site}` : ""}
            </span>
          </header>
          {onOpen ? (
            <button
              type="button"
              aria-label={`Open ${pan ? "the phone" : page} full screen`}
              onClick={onOpen}
              className="block w-full bg-background"
            >
              {picture}
            </button>
          ) : (
            picture
          )}
          {onOpen && (
            <footer className="flex items-center gap-1 border-t border-border p-1.5">
              {onHold && (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => onHold(!held)}
                  className="h-11 gap-2 rounded-full px-3.5"
                >
                  <HandIcon aria-hidden className="size-4" />
                  {held ? "Hand back" : "Take over"}
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={onOpen}
                className="ml-auto h-11 gap-2 rounded-full px-3.5"
              >
                <Maximize2Icon aria-hidden className="size-4" />
                Full screen
              </Button>
            </footer>
          )}
        </figure>
      </div>
    </div>
  )
}

/** The card a bot leaves in the chat when only you can go on: what it needs, and the way to that tab. */
export function StuckCard({
  bot,
  message,
  onOpen,
}: {
  bot: Bot
  message: string
  /** Missing once the chat has moved on, when there is nothing left to do in the tab. */
  onOpen?: () => void
}) {
  return (
    <figure
      data-stuck-card=""
      aria-label={`${bot.name} needs you in Chrome: ${message}`}
      className={cn(
        "m-0 flex w-full max-w-[520px] flex-col gap-3 self-start rounded-[20px] bg-card px-3.5 pt-3 pb-3.5 ring-1 ring-border",
        !onOpen && "opacity-85",
      )}
    >
      <header className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
        <CoinFace coin={bot} size={20} /> {bot.name} {onOpen ? "needs" : "needed"} you in Chrome
      </header>
      <p className="m-0 text-[15px] leading-[21px] font-semibold break-words">{message}</p>
      {onOpen && (
        <Button className="h-11 self-start bg-(--hub) px-5 hover:bg-(--hub)/85" onClick={onOpen}>
          Open tab
        </Button>
      )}
    </figure>
  )
}
