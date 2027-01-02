/**
 * Roster opened in place from the sidebar's bot card, rather than as the big panel beside the
 * sidebar (desktop) or on the main coin (phone). Storybook only for now: the live app still opens
 * the old Roster.
 *
 * The card grows down into a panel that holds the card at its top, over the places, and stops at
 * about six rows. On the collapsed rail the panel opens beside the coin instead. It has no search,
 * at Haseeb's ask.
 *
 * The current bot's card wears no state ring (ADR 0305), as the live card and rail do; every
 * other bot keeps its status in the list, since that is the only place it shows.
 */
import { ChevronsUpDownIcon, ChevronUpIcon, PlusIcon } from "lucide-react"
import { useState, type CSSProperties, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { faceState, needYou, type Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { chatSeed } from "./chat-seed"
import { ChatLog } from "./chat-screen"
import { Composer } from "./composer"
import { WideColumn } from "./hub"
import { HubScope } from "./hub-scope"
import { PLACE_LINES, SIDE_GROUPS } from "./menu-data"
import type { PlaceId } from "./places"
import { DeviceProvider, type Device } from "./responsive"
import { RosterRow } from "./roster"
import { FLAT_MOST, rosterGroups, type RosterGroup } from "./roster-groups"
import { PlaceList, Rail, SearchGhost, SidebarFoot, SidebarFrame, ThreadGroups } from "./sidebar"
import { CountBadge } from "./status-marks"
import { usePlacesChrome } from "./use-places-chrome"

type RosterFrame = "sidebar" | "rail" | "phone"

interface BoardProps {
  frame: RosterFrame
  bots: Bot[]
  current?: Bot
  recent?: string[]
  open?: boolean
}

const SIZES: Record<RosterFrame, string> = {
  sidebar: "h-[800px] w-[1280px]",
  rail: "h-[800px] w-[1024px]",
  phone: "h-[844px] w-[390px]",
}
const DEVICE: Record<RosterFrame, Device> = { sidebar: "desktop", rail: "tablet", phone: "phone" }

/** One moment: the sidebar (or rail, or phone menu) over a chat, Roster open or shut. */
export function SidebarRosterBoard({
  frame,
  bots,
  current = bots[0],
  recent = ["scout", "courier", "atlas"],
  open: startOpen = true,
}: BoardProps) {
  const [open, setOpen] = useState(startOpen)
  const roster = {
    bots,
    current,
    recent: recent.filter((id) => id !== current.id),
    onClose: () => setOpen(false),
  }
  return (
    <DeviceProvider device={DEVICE[frame]}>
      <HubScope
        bot={current}
        className={cn("relative flex overflow-hidden bg-background text-foreground", SIZES[frame])}
      >
        {frame === "phone" ? (
          <PhoneMenu
            bot={current}
            bots={bots}
            open={open}
            onCard={() => setOpen(!open)}
            roster={open && <OverPanel {...roster} />}
          />
        ) : frame === "rail" ? (
          <RailFrame
            bot={current}
            open={open}
            onFace={() => setOpen(!open)}
            roster={open && <OverPanel {...roster} side />}
          />
        ) : (
          <SidebarFrameWith
            bot={current}
            bots={bots}
            open={open}
            onCard={() => setOpen(!open)}
            over={open ? <OverPanel {...roster} /> : undefined}
          />
        )}
        <ChatBehind bot={current} />
      </HubScope>
    </DeviceProvider>
  )
}

function ChatBehind({ bot }: { bot: Bot }) {
  return (
    <WideColumn dock={<Composer botName={bot.name} value="" />}>
      <ChatLog items={chatSeed("talk", bot.name).items} botName={bot.name} />
    </WideColumn>
  )
}

/** The bots other than this one that need you, as the card's badge counts them. */
const othersNeeding = (bots: Bot[], bot: Bot) => needYou(bots, bot.id).length

/**
 * The bot card, with no status of its own: the coin over the chat already shows it. The chevron
 * turns up while Roster is open, so the same card closes it.
 */
function QuietCard({
  bot,
  others = 0,
  open,
  onClick,
}: {
  bot: Bot
  others?: number
  open?: boolean
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={!!open}
      aria-label={`${bot.name}, ${bot.presence === "offline" ? "offline" : "online"}. ${others ? `${others} other ${others === 1 ? "bot needs you or has news" : "bots need you or have news"}. ` : ""}${open ? "Close the bot list" : "Switch bots"}`}
      onClick={onClick}
      className={cn(
        "flex h-14 w-full items-center gap-3 rounded-2xl px-2 text-left hover:bg-accent",
        open && "bg-accent",
      )}
    >
      <span className="relative">
        <CoinFace coin={bot} state={faceState(bot)} size={44} cue={false} />
        {!open && <CountBadge count={others} className="absolute -top-1 -right-1.5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{bot.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{bot.host}</span>
      </span>
      {open ? (
        <ChevronUpIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      ) : (
        <ChevronsUpDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      )}
    </button>
  )
}

function SidebarFrameWith({
  bot,
  bots,
  open,
  onCard,
  over,
}: {
  bot: Bot
  bots: Bot[]
  open: boolean
  onCard: () => void
  over?: ReactNode
}) {
  const [place, setPlace] = useState<PlaceId>("chat")
  const chrome = usePlacesChrome({
    current: place,
    lines: PLACE_LINES,
    onGo: setPlace,
    scope: bot.id,
  })
  return (
    <SidebarFrame>
      {/* While the panel is open its own card stands here, so this one is hidden from tabbing. */}
      <div inert={!!over}>
        <QuietCard bot={bot} others={othersNeeding(bots, bot)} open={open} onClick={onCard} />
      </div>
      <div className={cn("flex flex-col gap-3", over && "opacity-40")} inert={!!over}>
        <PlaceList {...chrome.list} onSearch={() => undefined} />
        <ThreadGroups groups={SIDE_GROUPS} />
      </div>
      {over && (
        <>
          <button
            type="button"
            aria-label="Close the bot list"
            tabIndex={-1}
            onClick={onCard}
            className="absolute inset-0 z-20 cursor-default"
          />
          {over}
        </>
      )}
    </SidebarFrame>
  )
}

function RailFrame({
  bot,
  open,
  onFace,
  roster,
}: {
  bot: Bot
  open: boolean
  onFace: () => void
  roster: ReactNode
}) {
  const [place, setPlace] = useState<PlaceId>("chat")
  const chrome = usePlacesChrome({
    current: place,
    lines: PLACE_LINES,
    onGo: setPlace,
    scope: bot.id,
  })
  return (
    <div className="relative z-30 h-full shrink-0">
      <Rail bot={bot} {...chrome.list} onSearch={() => undefined} onFace={onFace} faceOpen={open} />
      {roster && (
        <>
          <button
            type="button"
            aria-label="Close the bot list"
            tabIndex={-1}
            onClick={onFace}
            className="fixed inset-0 z-20 cursor-default"
          />
          {roster}
        </>
      )}
    </div>
  )
}

/** The phone's menu, drawn still and open, as the drawer shows it over the chat. */
function PhoneMenu({
  bot,
  bots,
  open,
  onCard,
  roster,
}: {
  bot: Bot
  bots: Bot[]
  open: boolean
  onCard: () => void
  roster: ReactNode
}) {
  return (
    <div className="absolute inset-0 z-30 flex">
      <div className="absolute inset-0 bg-black/32" />
      <aside
        aria-label="Menu"
        className="relative flex h-full w-[85%] max-w-80 flex-col bg-sidebar shadow-xl"
      >
        <div className="flex min-h-0 flex-1 [scrollbar-gutter:stable] flex-col gap-3 overflow-y-auto overscroll-contain p-3">
          <div className="flex items-start justify-end gap-1" inert={!!roster}>
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <QuietCard bot={bot} others={othersNeeding(bots, bot)} open={open} onClick={onCard} />
            </div>
            <SearchGhost className="my-1.5" onClick={() => undefined} />
          </div>
          <div className={cn(roster && "opacity-40")} inert={!!roster}>
            <ThreadGroups groups={SIDE_GROUPS} />
          </div>
        </div>
        <SidebarFoot />
        {roster && (
          <>
            <button
              type="button"
              aria-label="Close the bot list"
              tabIndex={-1}
              onClick={onCard}
              className="absolute inset-0 z-20 cursor-default"
            />
            {roster}
          </>
        )}
      </aside>
    </div>
  )
}

interface ListProps {
  bots: Bot[]
  current: Bot
  recent: string[]
  onClose: () => void
}

/** Roster's groups as rows, 2px apart, each bot with its own status. */
function Groups({ groups, flat }: { groups: RosterGroup[]; flat: boolean }) {
  // Rows follow the panel out 24ms apart, counted down the whole list, as Roster's do.
  const offsets = groups.map((_g, idx) =>
    groups.slice(0, idx).reduce((n, g) => n + g.bots.length, 0),
  )
  return groups.map((g, i) => (
    <section key={g.title ?? i} aria-label={g.title}>
      {g.title && (
        <h3
          className={cn(
            "px-2 pt-3 pb-1 text-xs font-semibold",
            g.urgent ? "text-info" : "text-muted-foreground",
          )}
        >
          {g.title}
        </h3>
      )}
      <ul className="flex flex-col gap-0.5">
        {g.bots.map((b, j) => (
          <li
            key={b.id}
            className="m-roster-row"
            style={{ "--i": Math.min(offsets[i] + j, 10) } as CSSProperties}
          >
            <RosterRow bot={b} withHost={flat} />
          </li>
        ))}
      </ul>
    </section>
  ))
}

function NewBot() {
  return (
    <button
      type="button"
      className="flex h-11 w-full items-center gap-3 rounded-2xl px-3 text-left text-sm font-medium whitespace-nowrap hover:bg-accent"
    >
      <PlusIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      New bot
    </button>
  )
}

/**
 * The card grown down into a panel: the card stays where it was, at the panel's top, and the bots
 * hang under it over the places. The panel stops at about six rows and the list scrolls inside it,
 * so it never covers the whole sidebar. Beside the rail (`side`) the coin stays put and the panel
 * opens next to it, 12px off the rail as its other peeks are, without a card of its own.
 */
function OverPanel({ bots, current, recent, onClose, side }: ListProps & { side?: boolean }) {
  const groups = rosterGroups(bots, current.id, recent)
  const flat = bots.length <= FLAT_MOST
  return (
    <div
      role="dialog"
      aria-label="Switch bots"
      className={cn(
        "m-roster absolute z-30 flex max-h-[min(440px,calc(100%-80px))] flex-col overflow-hidden rounded-3xl bg-popover text-popover-foreground shadow-xl ring-1 ring-border",
        side ? "top-2 left-[92px] w-80" : "inset-x-2 top-2",
      )}
    >
      {!side && (
        <div className="shrink-0 border-b border-border p-1">
          <QuietCard bot={current} others={othersNeeding(bots, current)} open onClick={onClose} />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1">
        {bots.length === 1 ? (
          <p className="px-3 pt-3 pb-2 text-[15px] leading-[1.45] text-muted-foreground">
            {current.name} is your only bot. New ones show up here.
          </p>
        ) : (
          <Groups groups={groups} flat={flat} />
        )}
      </div>
      <div className="shrink-0 border-t border-border p-1">
        <NewBot />
      </div>
    </div>
  )
}
