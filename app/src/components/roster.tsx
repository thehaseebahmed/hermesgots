/**
 * Roster: every bot, grown out of the face. The bot you were in last comes first, the bots that need
 * you have their own group, and past seven bots each computer is a heading with search on top. No
 * search ends in a dead end: a miss offers to make a bot with that name, and a lone bot is told it is
 * the only one, so the gesture is learnt before it matters.
 */
import { Dialog } from "@base-ui/react/dialog"
import { PlusIcon } from "lucide-react"
import { useState, type CSSProperties, type ReactNode } from "react"

import { SearchField } from "@/components/search-field"
import { cn } from "@/lib/utils"
import { BOTS, faceState, PRESENCE_WORDS, type Bot } from "./bots"
import { HUB_CLASS, hubStyle } from "./coin"
import { CoinFace } from "./coin-face"
import { FactTag } from "./fact-tag"
import { useOverlayOpen } from "./overlay"
import { FLAT_MOST, rosterGroups } from "./roster-groups"

interface RosterProps {
  bots: Bot[]
  current: Bot
  /** Bot ids, most recent first: the first is the bot you were in before this one. */
  recent: string[]
  query?: string
  onQueryChange?: (query: string) => void
  onPick?: (bot: Bot) => void
  /** Opens a new bot, named after the search when it found nothing. */
  onNew?: (name?: string) => void
  onManage?: () => void
  /** Leaves out Manage, while it isn't built. */
  noManage?: boolean
  /** Leaves out the notch pointing at the face, when Roster opens beside the sidebar. */
  noArrow?: boolean
  /** The row under a sliding finger, lit before the finger lets go. */
  sliding?: string
  /** Future: no host speaks for several bots yet. */
  superAgent?: boolean
  className?: string
  onClose?: () => void
}

export function Roster({
  bots,
  current,
  recent,
  query = "",
  onQueryChange,
  onPick,
  onNew,
  onManage,
  noManage,
  noArrow,
  sliding,
  superAgent,
  className,
  onClose,
}: RosterProps) {
  const groups = rosterGroups(bots, current.id, recent, query)
  const flat = bots.length <= FLAT_MOST
  const alone = bots.length === 1
  const noMatch = !!query.trim() && groups.length === 0
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const { open, closing, onOpenChange } = useOverlayOpen(onClose)
  // Rows follow the panel out of the face 24ms apart, counted down the whole list.
  const groupOffsets = groups.reduce<number[]>((acc, _g, idx) => {
    acc.push(idx === 0 ? 0 : acc[idx - 1] + groups[idx - 1].bots.length)
    return acc
  }, [])
  return (
    <div ref={setHost} data-closing={closing || undefined} className="contents">
      <Dialog.Root open={open} modal={false} onOpenChange={onOpenChange}>
        <Dialog.Portal container={host} keepMounted className="contents">
          <Dialog.Popup
            aria-label="Switch bots"
            className={cn(
              "m-roster relative w-[342px] max-w-[calc(100vw-24px)] rounded-3xl bg-popover text-popover-foreground shadow-xl ring-1 ring-border outline-none",
              HUB_CLASS,
              className,
            )}
            style={hubStyle(current.face.hue)}
          >
            {!noArrow && (
              <svg
                data-roster-notch
                aria-hidden
                viewBox="0 0 12 10"
                className="pointer-events-none absolute -top-[9px] left-1/2 h-[10px] w-3 -translate-x-1/2 overflow-visible"
              >
                <path
                  d="M1 9 L6 1 L11 9"
                  fill="var(--popover)"
                  stroke="var(--border)"
                  strokeWidth="1"
                />
              </svg>
            )}
            <div className="flex max-h-[650px] flex-col overflow-hidden rounded-3xl">
        {bots.length > FLAT_MOST && (
          <div className="mx-3 mt-2">
            <SearchField
              value={query}
              onChange={(q) => onQueryChange?.(q)}
              label="Search bots or hosts"
            />
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-2 pb-2">
          {superAgent && !query && (
            <div className="mb-1 flex min-h-14 items-center gap-3 rounded-2xl bg-muted/60 px-2 py-2">
              <CoinFace coin={BOTS[0]} members={bots.slice(0, 4)} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">Super agent</span>
                <span className="block text-xs text-muted-foreground">
                  Speaks for all {bots.length} bots
                </span>
              </span>
              <FactTag fact="future" />
            </div>
          )}
          {alone ? (
            <p className="px-3 pt-1.5 pb-2.5 text-[15px] leading-[1.45] text-muted-foreground">
              {current.name} is your only bot. New ones show up here.
            </p>
          ) : groups.length === 0 ? (
            <p className="px-3 pt-4 pb-2 text-[15px] leading-[1.4] text-muted-foreground">
              No bots or hosts match “{query}”
            </p>
          ) : (
            groups.map((g, i) => (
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
                <ul>
                  {g.bots.map((b, j) => (
                    <li
                      key={b.id}
                      className="m-roster-row"
                      style={{ "--i": Math.min(groupOffsets[i] + j, 10) } as CSSProperties}
                    >
                      <RosterRow bot={b} withHost={flat} lit={b.id === sliding} onPick={onPick} />
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
        <div className="flex gap-2 border-t border-border p-2">
          <button
            type="button"
            data-new-bot
            onClick={() => onNew?.(noMatch ? query : undefined)}
            className="inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-muted px-3 text-sm font-medium whitespace-nowrap hover:bg-accent"
          >
            <PlusIcon aria-hidden className="size-4 shrink-0" />
            <span className="truncate">{noMatch ? `New bot called ${query}` : "New bot"}</span>
          </button>
          {!noManage && (
            <button
              type="button"
              onClick={onManage}
              className="inline-flex h-11 shrink-0 items-center justify-center rounded-full px-4 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
            >
              Manage
            </button>
          )}
        </div>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}

/**
 * What a held finger does next, in a pill near the bottom of the screen and outside Roster, so the
 * panel keeps its size while the finger slides and lets go.
 */
export function RosterHint({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      aria-live="polite"
      className="m-fade pointer-events-none absolute inset-x-0 bottom-[calc(40px+var(--safe-bottom))] z-40 mx-auto w-max max-w-[calc(100vw-32px)] truncate rounded-full bg-foreground px-4 py-2.5 text-center text-sm text-background shadow-lg"
    >
      {children}
    </p>
  )
}

/** One bot: its face, its name, then its state, and its computer while the list is short. */
export function RosterRow({
  bot,
  withHost,
  lit,
  onPick,
}: {
  bot: Bot
  withHost?: boolean
  lit?: boolean
  onPick?: (bot: Bot) => void
}) {
  const away = bot.presence === "offline"
  const words = bot.status ?? PRESENCE_WORDS[bot.presence]
  return (
    <button
      type="button"
      data-bot-id={bot.id}
      onClick={() => onPick?.(bot)}
      className={cn(
        "flex min-h-14 w-full items-center gap-3 rounded-2xl px-2 text-left transition-transform hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none",
        lit && "scale-[1.02] bg-accent",
      )}
    >
      <span className={cn(away && "opacity-60")}>
        <CoinFace coin={bot} state={faceState(bot)} size={40} />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate font-semibold", away && "text-muted-foreground")}>
          {bot.name}
        </span>
        <span
          className={cn(
            "block truncate text-xs",
            bot.presence === "waiting" || bot.news
              ? "text-info"
              : bot.presence === "stuck"
                ? "text-destructive-ink"
                : "text-muted-foreground",
          )}
        >
          {words}
          {withHost && ` · ${bot.host}`}
        </span>
      </span>
    </button>
  )
}
