import { CheckIcon } from "lucide-react"

import { BotCoin } from "@/components/bot-coin"
import { Spinner } from "@/components/ui/spinner"
import type { Face } from "@/lib/face"

/**
 * The art band of each setup step, as the onboarding board draws it: what the step does, shown
 * rather than said. Decorative, so all of it, the coins too, is hidden from screen readers; the
 * step's heading says what it shows.
 */

const HERMES: Face = {
  hue: 150,
  eyes: "pill",
  finish: "matte",
  lobes: 9,
  turn: 0.86,
  tone: "solid",
}
const SCOUT: Face = { hue: 290, eyes: "oval", finish: "chalk", lobes: 5, turn: 0.13, tone: "solid" }
const COURIER: Face = {
  hue: 25,
  eyes: "square",
  finish: "clay",
  lobes: 9,
  turn: 0.82,
  tone: "solid",
}

function Chip({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute flex items-center gap-1.5 rounded-full bg-background px-3 py-[7px] text-[13px] font-semibold whitespace-nowrap shadow-[0_6px_20px_oklch(0_0_0/0.08)] ${className}`}
    >
      {children}
    </span>
  )
}

/** Three coins floating, with what bots get up to. */
export function HelloArt() {
  return (
    <div className="setup-fade relative h-[300px] w-[340px]" aria-hidden="true">
      <div className="setup-float1 absolute top-16 left-28">
        <BotCoin face={HERMES} label="Hermes" size={116} still />
      </div>
      <div className="setup-float2 absolute top-[138px] left-[22px]">
        <BotCoin face={SCOUT} label="Scout" size={84} still />
      </div>
      <div className="setup-float3 absolute top-[150px] left-[236px]">
        <BotCoin face={COURIER} label="Courier" size={80} still />
      </div>
      <Chip className="setup-float2 top-6 left-0 text-info-ink">
        <span className="size-2 rounded-full bg-info" />
        Needs you
      </Chip>
      <Chip className="setup-float1 top-11 right-0 text-foreground/80">
        <Spinner className="size-[13px]" />
        Reading sources
      </Chip>
      <Chip className="setup-float3 bottom-0 left-24 text-success-ink">
        <CheckIcon className="size-[13px]" strokeWidth={3} />
        Pull request ready
      </Chip>
    </div>
  )
}

/** A terminal running the link, then the bots that joined. */
export function LinkArt({ bots }: { bots: { face: Face; name: string }[] }) {
  const linked = bots.length > 0
  return (
    <div className="setup-fade flex flex-col items-center gap-[22px]" aria-hidden="true">
      <div className="w-[320px] overflow-hidden rounded-[18px] bg-terminal shadow-[0_16px_48px_oklch(0_0_0/0.2)]">
        <div className="flex gap-1.5 px-3 py-2.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-[9px] rounded-full bg-terminal-foreground/30" />
          ))}
        </div>
        <div className="px-4 pt-1 pb-4 font-mono text-xs leading-[1.7] text-terminal-foreground">
          <div>
            <span className="text-terminal-prompt">$</span> hermes gots link
          </div>
          {linked ? (
            <div className="setup-fade text-terminal-prompt">
              ✓ Linked {bots.length} {bots.length === 1 ? "bot" : "bots"}
            </div>
          ) : (
            <div className="setup-pulse text-terminal-muted">▍</div>
          )}
        </div>
      </div>
      <div className="flex gap-3.5">
        {linked
          ? bots.slice(0, 4).map((bot, i) => (
              <span key={i} className="setup-pop" style={{ animationDelay: `${i * 140}ms` }}>
                <BotCoin face={bot.face} label={bot.name} size={64} still />
              </span>
            ))
          : [0, 1].map((i) => (
              <span
                key={i}
                className="setup-pulse size-16 rounded-full border-2 border-dashed border-primary/40"
              />
            ))}
      </div>
    </div>
  )
}

/** The bot as it will look, big, with its name under it. */
export function MeetArt({ face, name }: { face: Face; name: string }) {
  return (
    <div className="setup-pop flex flex-col items-center gap-3.5" aria-hidden="true">
      <BotCoin face={face} label={name} size={150} still />
      <span className="text-[22px] font-bold">{name}</span>
    </div>
  )
}
