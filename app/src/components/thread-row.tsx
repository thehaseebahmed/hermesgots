/**
 * One thread in a bot's list. Its picture says its kind: a bubble for a chat, a code mark for a
 * session, both members' faces for a room. A spinner ring while it works, a blue alert while it waits
 * on you, red where its checks failed, a green tick when a session is ready. The line under the title
 * is the thread's last line, or while it waits the app's own wait text or its project and reason.
 */
import { BellOffIcon, CheckIcon, PinIcon, TriangleAlertIcon } from "lucide-react"
import { useRef } from "react"

import { Spinner } from "@/components/ui/spinner"
import { codeLine } from "@/lib/session-work"
import { cn } from "@/lib/utils"
import { botById, type Bot } from "./bots"
import { PICKED, useSelectionScope } from "./selection"
import { useHold } from "./use-hold"
import { CoinFace } from "./coin-face"
import { KIND_ICON, type Thread } from "./threads-data"

interface ThreadRowProps {
  thread: Thread
  selecting?: boolean
  picked?: boolean
  onOpen?: (thread: Thread) => void
  /** A hold (450 ms), a right-click or the menu key: starts selecting with this row. */
  onHold?: (thread: Thread) => void
  /** Whose thread it is, where the row's own `bot` doesn't say. */
  bot?: Bot
  /** The row's key in the selection drawn above it (`SelectionScope`), in place of the three above. */
  pickKey?: string
}

const KIND_WORD = { chat: "Chat", room: "Room", session: "Coding session" }

export function ThreadRow(props: ThreadRowProps) {
  const { thread: t, bot = t.bot, pickKey } = props
  const scope = useSelectionScope()
  const sel = pickKey !== undefined ? scope : undefined
  const selecting = sel ? sel.selecting : props.selecting
  const picked = sel ? sel.has(pickKey!) : props.picked
  const onHold = sel ? () => sel.hold(pickKey!) : props.onHold
  const onOpen = sel?.selecting ? () => sel.toggle(pickKey!) : props.onOpen
  // The finger that held is still down: the click its lift makes is no tap. A right-click or the menu
  // key makes no click, so only a finger's hold sets this, and every new press starts clear.
  const held = useRef(false)
  const hold = useHold(
    onHold &&
      ((by) => {
        held.current = by === "touch"
        onHold(t)
      }),
  )
  const waiting = t.state === "waiting"
  const need = waiting ? t.need : undefined
  const line = need ? codeLine(need.project, need.words) : waiting && t.reason ? t.reason : t.line
  const label = `${bot && bot.name !== t.title ? `${bot.name}’s ` : ""}${KIND_WORD[t.kind]}, ${t.title}. ${line}.${t.unread ? " Unread." : ""}${onHold ? " Hold to select." : ""}`
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selecting ? !!picked : undefined}
      data-sound={selecting ? "check" : undefined}
      data-pick={onHold ? "" : undefined}
      {...hold}
      onPointerDown={(e) => {
        held.current = false
        hold.onPointerDown?.(e)
      }}
      onClick={() => {
        if (held.current) {
          held.current = false
          return
        }
        onOpen?.(t)
      }}
      className={cn(
        "flex min-h-16 w-full items-center gap-3 rounded-[18px] px-2 py-2 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        picked && PICKED,
      )}
    >
      {bot ? (
        <span aria-hidden className="relative inline-flex size-11 shrink-0">
          <CoinFace
            coin={bot}
            size={44}
            state={bot.presence === "offline" ? "offline" : undefined}
          />
          <Cue thread={t} />
        </span>
      ) : (
        <Picture thread={t} />
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className={cn("truncate", t.unread ? "font-semibold" : "font-medium")}>
            {t.title}
          </span>
          {t.muted && (
            <BellOffIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          {t.pinned && <PinIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
        </span>
        <span
          className={cn(
            "flex min-w-0 items-center gap-1.5 text-sm",
            waiting && !need ? "font-medium text-info-ink" : "text-muted-foreground",
          )}
        >
          {need ? (
            <span data-code-line="line" className="flex min-w-0 items-baseline" title={line}>
              <span
                className={cn(
                  "truncate font-mono text-xs",
                  need.failed ? "min-w-0" : "max-w-1/2 shrink-0",
                )}
              >
                {need.project}
              </span>
              <span className="shrink-0 whitespace-pre"> - </span>
              <span
                className={need.failed ? "shrink-0 text-destructive-ink" : "truncate text-info-ink"}
              >
                {need.words}
              </span>
            </span>
          ) : (
            <span className="truncate">{line}</span>
          )}
        </span>
        {(t.project || t.pr) && (
          <span className="block truncate text-xs text-muted-foreground">
            {[t.project, t.pr].filter(Boolean).join(" · ")}
          </span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1.5 self-start pt-1">
        <span className="text-xs text-muted-foreground">{t.when}</span>
        {t.unread && <span aria-hidden className="size-2 rounded-full bg-info" />}
      </span>
    </button>
  )
}

function Picture({ thread: t }: { thread: Thread }) {
  const faces = t.faces ?? (t.faces === undefined ? t.members?.map(botById) : undefined)
  if (t.kind === "room" && faces && faces.length >= 2) {
    const [a, b] = faces
    return (
      <span aria-hidden className="relative size-11 shrink-0">
        <CoinFace coin={a} size={30} className="absolute top-0 left-0" />
        <CoinFace
          coin={b}
          size={30}
          className="absolute right-0 bottom-0 rounded-full ring-2 ring-background"
        />
        <Cue thread={t} />
      </span>
    )
  }
  const Icon = KIND_ICON[t.kind]
  return (
    <span
      aria-hidden
      className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-2xl bg-muted text-muted-foreground"
    >
      <Icon className="size-5" />
      <Cue thread={t} />
    </span>
  )
}

function Cue({ thread: t }: { thread: Thread }) {
  if (t.state === "working")
    return (
      <span className="absolute -right-1 -bottom-1 inline-flex size-5 items-center justify-center rounded-full bg-background ring-2 ring-background">
        <Spinner aria-label="Working" className="text-(--hub)" />
      </span>
    )
  if (t.state === "waiting")
    return (
      <span
        className={cn(
          "absolute -right-1 -bottom-1 inline-flex size-5 items-center justify-center rounded-full text-background ring-2 ring-background",
          t.need?.failed ? "bg-destructive" : "bg-info",
        )}
      >
        <TriangleAlertIcon className="size-3" />
      </span>
    )
  if (t.state === "ready")
    return (
      <span className="absolute -right-1 -bottom-1 inline-flex size-5 items-center justify-center rounded-full bg-success text-background ring-2 ring-background">
        <CheckIcon className="size-3" />
      </span>
    )
  return null
}
