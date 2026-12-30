/**
 * The header with no bar: three floating buttons over a fade, so content scrolls up under them and
 * never behind words. The menu on the left, the face in the middle, search on the right, and under
 * the face the compact status pill: its name while the bot is idle, or what it is doing while a
 * simple chat works, which opens the live activity. Whatever the face opens, Roster, hangs from
 * `children` under it, 12px clear of the pill; while Roster is open the pill folds up and away so
 * Roster sits 12px under the face. All of it stands 8px below the phone's status bar and camera
 * (`--safe-top`), never under them.
 */
import { MenuIcon, SearchIcon } from "lucide-react"
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"
import { PillAway } from "./activity-rail"
import type { Bot } from "./bots"
import { FaceButton } from "./face-button"
import { FloatButton } from "./float-button"
import { CountBadge } from "./status-marks"

interface FloatingHeaderProps {
  bot: Bot
  /** How many other bots wait on the reader, failed, or hold news, on the face's corner. */
  others: number
  /** This bot's threads and sessions waiting on the reader, on the menu button's corner. */
  waiting?: number
  /** Unread runs that ended elsewhere in this bot, counted with the waits on the menu button. */
  unread?: number
  open?: boolean
  holding?: boolean
  onMenu?: () => void
  onSearch?: () => void
  onFaceTap?: () => void
  onFaceHold?: () => void
  /** The status pill under the face: the bot's name while idle, or what it is doing now. */
  activity?: ReactNode
  /** Leaves out the search button, while search isn't built. */
  noSearch?: boolean
  /** Taps the face for Roster too, while the profile isn't built. */
  noProfile?: boolean
  children?: ReactNode
  className?: string
}

export function FloatingHeader({
  bot,
  others,
  waiting = 0,
  unread = 0,
  open,
  holding,
  onMenu,
  onSearch,
  onFaceTap,
  onFaceHold,
  activity,
  noSearch,
  noProfile,
  children,
  className,
}: FloatingHeaderProps) {
  return (
    <div className={cn("pointer-events-none absolute inset-x-0 top-0 z-20", className)}>
      <div
        aria-hidden
        className={cn(
          "absolute inset-x-0 top-0 bg-linear-to-b from-background via-background/85 to-transparent",
          activity ? "h-[calc(116px+var(--safe-top))]" : "h-[calc(92px+var(--safe-top))]",
        )}
      />
      <div className="pointer-events-auto relative mt-[calc(var(--safe-top)+8px)] flex items-start justify-between px-3">
        <span className="relative mt-1">
          <FloatButton
            aria-label={
              waiting + unread === 0
                ? "Menu"
                : waiting === 0
                  ? `Menu, ${unread} unread`
                  : unread === 0
                    ? `Menu, ${waiting} ${waiting === 1 ? "thread needs" : "threads need"} you`
                    : `Menu, ${waiting + unread} new`
            }
            onClick={onMenu}
          >
            <MenuIcon />
          </FloatButton>
          <CountBadge count={waiting + unread} className="pointer-events-none absolute -top-1 -right-1" />
        </span>
        <div className="flex flex-col items-center">
          <FaceButton
            bot={bot}
            others={others}
            open={open}
            holding={holding}
            onTap={onFaceTap}
            onHold={onFaceHold}
            noProfile={noProfile}
          />
          {activity && <PillAway away={Boolean(open)}>{activity}</PillAway>}
        </div>
        {noSearch ? (
          <span aria-hidden className="mt-1 size-12" />
        ) : (
          <FloatButton aria-label={`Search ${bot.name}`} onClick={onSearch} className="mt-1">
            <SearchIcon />
          </FloatButton>
        )}
      </div>
      {children && (
        <div
          className={cn(
            "pointer-events-auto absolute left-1/2 -translate-x-1/2 transition-[top] duration-[var(--dur-short4)] motion-reduce:transition-none",
            open
              ? "top-[calc(var(--safe-top)+90px)] ease-[var(--ease-emphasized-decelerate)]"
              : activity
                ? "top-[calc(var(--safe-top)+114px)] ease-[var(--ease-emphasized-accelerate)]"
                : "top-[calc(var(--safe-top)+90px)]",
          )}
        >
          {children}
        </div>
      )}
    </div>
  )
}
