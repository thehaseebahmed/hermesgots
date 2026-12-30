import { AlertCircleIcon, ClockIcon, RotateCcwIcon, Trash2Icon, XIcon } from "lucide-react"
import type { ComponentProps, ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { NOT_TAKEN } from "@/lib/format"
import { cn } from "@/lib/utils"

/**
 * What a message's state looks like wherever it is drawn: a mark and the reason in the accent colour
 * for something that failed, a muted mark and one word for something still on its way, and whatever
 * the reader can do about it on the line beneath, in the ordinary button colour rather than the
 * error's.
 *
 * The reason is the whole of the sentence — the host's own words where it refused, the app's where
 * nothing answered — because a word like "Failed" above a sentence that already says so makes the
 * reader read it twice. It belongs on the message's own line, not in a banner above the thread: one
 * message, one place to read about it.
 */
export type MessageStateKind = "queued" | "notSent" | "failed"

/** The whole sentence, for when whoever caused the state said nothing: still a reason, not a label. */
const FALLBACK: Record<MessageStateKind, string> = {
  queued: "Queued",
  notSent: NOT_TAKEN,
  failed: "Something went wrong.",
}

/**
 * One message's state: its mark and reason, then the controls, on a line of their own. The controls
 * are never drawn in the error's colour, so the fault is the loud part and the way out of it reads as
 * a button.
 */
export function MessageState({
  kind,
  reason,
  children,
  className,
  ...rest
}: {
  kind: MessageStateKind
  /** What happened, in the words of whoever said it; never a sentence the app made up. */
  reason?: string
  children?: ReactNode
} & ComponentProps<"div">) {
  const queued = kind === "queued"
  const Icon = queued ? ClockIcon : AlertCircleIcon
  return (
    <div
      {...rest}
      data-message-state={kind}
      className={cn("flex w-full min-w-0 flex-col gap-1", className)}
    >
      <div
        className={cn(
          "flex items-center gap-1.5 text-xs",
          queued ? "justify-end text-muted-foreground" : "text-destructive",
        )}
      >
        <Icon data-icon="inline-start" className="size-4 shrink-0" aria-hidden />
        <span data-message-state-text className="min-w-0">
          {reason || FALLBACK[kind]}
        </span>
      </div>
      {/* The controls read in the ordinary button colour, never the fault's, even where the screen
          around the state is drawn in the error colour. */}
      {children ? (
        <div className="flex flex-wrap items-center gap-1 text-foreground">
          {children}
        </div>
      ) : null}
    </div>
  )
}

/**
 * The one control a failed reply offers: ask the same request again. It sits beneath the reason, in
 * the ordinary button colour, so the fault stays the loud part of the message.
 */
export function MessageStateRetry({
  onClick,
  disabled,
}: {
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <Button
      data-retry
      variant="ghost"
      size="sm"
      className="-ml-2 min-h-11 gap-1.5 px-2 text-xs"
      disabled={disabled}
      onClick={onClick}
    >
      <RotateCcwIcon data-icon="inline-start" />
      Retry
    </Button>
  )
}

/**
 * The controls a held message offers: send it again, and take it back. Both are words, so a control
 * reads the same wherever it is offered — `Retry` for a send that failed, `Send now` for one the
 * paused queue is holding — and both sit under the reason, in the ordinary button colour.
 */
export function MessageStateActions({
  send,
  onSend,
  onRemove,
}: {
  /** The control that sends it, where one is offered: a paused queue's, or a failed send's. */
  send?: { label: string; icon?: ReactNode }
  onSend?: () => void
  onRemove?: () => void
}) {
  return (
    <>
      {send ? (
        <Button
          data-send-state
          variant="ghost"
          size="sm"
          className="-ml-2 min-h-11 gap-1.5 px-2 text-xs"
          onClick={onSend}
        >
          {send.icon}
          {send.label}
        </Button>
      ) : null}
      {onRemove ? (
        <Button
          data-remove-state
          variant="ghost"
          size="sm"
          className="min-h-11 gap-1.5 px-2 text-xs"
          aria-label="Remove message"
          onClick={onRemove}
        >
          <Trash2Icon data-icon="inline-start" />
          Remove
        </Button>
      ) : null}
    </>
  )
}

/**
 * Taking a queued message back is one press beside the message rather than a word under it: the
 * cross sits at the message's left, centred against the bubble, so the row reads as the message and
 * the one thing that can be done to it.
 */
export function MessageStateRemove({
  onClick,
  className,
}: {
  onClick: () => void
  className?: string
}) {
  return (
    <Button
      data-remove-state
      variant="ghost"
      size="icon"
      aria-label="Remove message"
      className={cn("size-8 shrink-0 text-muted-foreground", className)}
      onClick={onClick}
    >
      <XIcon className="size-4" />
    </Button>
  )
}
