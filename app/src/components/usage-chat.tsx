/**
 * Usage inside a chat: a ring in the composer for the account the chat runs on, the card it opens,
 * and a note on the box's edge once that account is low or out. The ring is always there and always
 * quiet; only the note asks for a look. Where the provider reports no usage the ring is blank, and
 * fills with the chat's context instead.
 */
import { XIcon } from "lucide-react"
import type { CSSProperties, Ref, RefObject } from "react"

import { numberWords } from "@/lib/format"
import {
  accountStanding,
  calledOf,
  leftOf,
  tankWindow,
  whenWords,
  type ChatNotice,
  type ChatRun,
} from "@/lib/provider-usage"
import { cn } from "@/lib/utils"
import { ProviderMark } from "./provider-marks"
import { useDevice } from "./responsive"
import { AnchorDialog, BottomSheet, SheetHead } from "./sheets"
import { AccountLimits, WindowLine } from "./usage-parts"

/** How much of the ring is drawn, in what ink, and what it says. */
function ringOf(run?: ChatRun, context?: ChatContext) {
  if (run) {
    const window = tankWindow(run.on)
    const left = window && leftOf(window)
    return {
      share: left,
      standing: accountStanding(run.on),
      says: `${calledOf(run.on)}${left === undefined ? "" : `, ${left}% left`}`,
    }
  }
  if (!context) return { says: "this chat" }
  const used = Math.min(100, Math.max(1, Math.round((context.used / context.size) * 100)))
  return { share: used, says: `this chat’s context, ${used}% used` }
}

/**
 * The provider the chat runs on, ringed by what is left of it. With no account it has no mark, and
 * the ring is how much of the chat's context is used.
 */
export function UsageRing({
  ref,
  run,
  context,
  open,
  onOpen,
}: {
  ref?: Ref<HTMLButtonElement>
  run?: ChatRun
  context?: ChatContext
  open?: boolean
  onOpen?: () => void
}) {
  const { share, standing, says } = ringOf(run, context)
  return (
    <button
      ref={ref}
      type="button"
      aria-label={`Usage: ${says}`}
      aria-haspopup="dialog"
      data-popup-swap=""
      aria-expanded={open}
      onClick={onOpen}
      className={cn(
        "relative inline-flex size-11 shrink-0 items-center justify-center rounded-full",
        open ? "bg-accent" : "hover:bg-accent",
      )}
    >
      <svg aria-hidden viewBox="0 0 28 28" className="absolute size-7 -rotate-90">
        <circle
          cx={14}
          cy={14}
          r={12}
          fill="none"
          strokeWidth={2}
          className={standing === "out" ? "stroke-destructive" : "stroke-foreground/10"}
        />
        {share !== undefined && share > 0 && (
          <circle
            cx={14}
            cy={14}
            r={12}
            fill="none"
            strokeWidth={2}
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray={`${share} 100`}
            className={standing === "low" ? "stroke-warning" : "stroke-foreground/45"}
          />
        )}
      </svg>
      {run && <ProviderMark slug={run.on.provider} name={run.on.name} className="size-3.5" />}
    </button>
  )
}

const DOT: Record<ChatNotice["kind"], string> = {
  low: "bg-warning",
  out: "bg-destructive",
  moved: "bg-muted-foreground",
}

/** The note on the box's edge. Its words open the card, and it goes when dismissed. */
export function UsageNote({
  notice,
  onOpen,
  onDismiss,
}: {
  notice: ChatNotice
  onOpen: () => void
  onDismiss: () => void
}) {
  return (
    <div
      role="status"
      className="flex h-11 max-w-full items-center gap-1 self-center rounded-full bg-muted pl-3.5 text-[13px] font-medium"
    >
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[notice.kind])} />
      <button type="button" onClick={onOpen} className="h-11 min-w-0 truncate px-1 tabular-nums">
        {notice.text}
      </button>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onDismiss}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
      >
        <XIcon aria-hidden className="size-4" />
      </button>
    </div>
  )
}

export interface ChatContext {
  model: string
  used: number
  size: number
}

const thousands = (tokens: number) => `${numberWords(Math.round(tokens / 1000))}k`

/** The account's part of the card: its limits, and its fallback if it has one. */
function RunLimits({ run, now }: { run: ChatRun; now: number }) {
  const { own, on, fallback, until } = run
  const moved = on !== own
  return (
    <>
      {moved && (
        <p className="text-sm text-muted-foreground">
          {calledOf(own)} is out{until ? ` until ${whenWords(until, now)}` : ""}. This chat runs on
          its fallback model until then.
        </p>
      )}
      <AccountLimits account={on} now={now} showBots={false} />
      {fallback && !moved && (
        <p className="flex justify-between gap-3 border-t border-border pt-4 text-sm">
          <span className="font-medium">Fallback</span>
          <span className="text-muted-foreground">{calledOf(fallback)}</span>
        </p>
      )}
    </>
  )
}

/** What this chat runs on: how full the chat is, then its account where that reports usage. */
export function ChatUsageCard({
  run,
  context,
  now,
  anchor,
  onClose,
}: {
  run?: ChatRun
  context?: ChatContext
  now: number
  /** The ring, which the card stands over on a wider screen. */
  anchor: RefObject<HTMLElement | null>
  onClose: () => void
}) {
  const phone = useDevice() === "phone"
  const body = (
    <>
      <SheetHead title="Usage" sub={context?.model} onClose={onClose} />
      <div className="flex flex-col gap-5 px-1 pt-2 pb-1">
        {context && (
          <ul style={{ "--tint": "var(--foreground)" } as CSSProperties}>
            <WindowLine
              window={{
                label: "This chat’s context",
                usedPercent: (context.used / context.size) * 100,
                detail: `${thousands(context.size - context.used)} of ${thousands(context.size)} tokens left`,
              }}
              now={now}
            />
          </ul>
        )}
        {run && <RunLimits run={run} now={now} />}
        {!run && !context && <p className="text-sm text-muted-foreground">No usage to show yet.</p>}
      </div>
    </>
  )
  return phone ? (
    <BottomSheet label="Usage" onClose={onClose}>
      {body}
    </BottomSheet>
  ) : (
    <AnchorDialog label="Usage" anchor={anchor} onClose={onClose}>
      {body}
    </AnchorDialog>
  )
}
