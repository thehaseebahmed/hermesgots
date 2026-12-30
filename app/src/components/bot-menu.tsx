/** Every bot as a list to pick from: the last ones picked here, then the rest by host. */
import { cn } from "@/lib/utils"
import { BOTS, type Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { RECENT } from "./lineup-seed"

/** Who a new thread can go to: the three last picked here, then every bot by host. */
export function BotMenu({
  current,
  onPick,
  label = "Start with",
  only,
  bare,
  offOf,
  bots = BOTS,
  recent = RECENT,
}: {
  /** Inside a sheet, which is its card already. */
  bare?: boolean
  current?: Bot
  onPick?: (bot: Bot) => void
  label?: string
  /** Narrows the list, as a project with two bots does. */
  only?: Bot[]
  /** Why a bot can't be picked here, said in place of its host. */
  offOf?: (bot: Bot) => string | undefined
  /** Every bot, and the ones picked last: the sample ones on a board. */
  bots?: Bot[]
  recent?: Bot[]
}) {
  const hosts = only
    ? [{ host: "", bots: only }]
    : [...new Set(bots.map((b) => b.host))].map((host) => ({
        host,
        bots: bots.filter((b) => b.host === host && !recent.includes(b)),
      })).filter((h) => h.bots.length > 0)
  const row = (b: Bot) => {
    const off = offOf?.(b)
    return (
      <button
        key={b.id}
        type="button"
        role="option"
        aria-selected={b.id === current?.id}
        aria-disabled={off ? true : undefined}
        onClick={() => !off && onPick?.(b)}
        className={cn(
          "flex min-h-12 w-full items-center gap-3 rounded-2xl px-2 text-left hover:bg-accent",
          b.id === current?.id && "bg-accent",
          off && "opacity-50",
        )}
      >
        <CoinFace coin={b} size={32} cue={false} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{b.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{off ?? b.host}</span>
        </span>
      </button>
    )
  }
  return (
    <div
      role="listbox"
      aria-label={label}
      className={cn(
        "overflow-hidden",
        !bare && "rounded-3xl bg-popover shadow-lg ring-1 ring-border",
      )}
    >
      <div className={cn("flex flex-col overflow-y-auto", bare ? "-mx-1.5" : "max-h-80 p-1.5")}>
        <p className="px-2 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">
          {only ? label : "Recent"}
        </p>
        {!only && recent.map(row)}
        {hosts.map((h) => (
          <div key={h.host} className="flex flex-col">
            {h.host && (
              <p className="px-2 pt-3 pb-1.5 text-xs font-medium text-muted-foreground">{h.host}</p>
            )}
            {h.bots.map(row)}
          </div>
        ))}
      </div>
    </div>
  )
}
