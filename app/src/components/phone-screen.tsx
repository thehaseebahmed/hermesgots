/**
 * A bot's phone over the whole app: one bar, what the bot needs, then the phone's screen, whole. The
 * bar says who is driving. While you hold the phone a tap, a hold or a swipe on the picture goes to
 * the phone, and Back, Home, Recents and typing stand under it. Apps the owner keeps from bots stay
 * blank here: More → Open in DroidPod opens its own Take Control for those.
 */
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronLeftIcon,
  CircleIcon,
  CornerDownLeftIcon,
  DeleteIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  HandIcon,
  KeyboardIcon,
  SquareIcon,
  UnlinkIcon,
  XIcon,
} from "lucide-react"
import { useRef, useState, type PointerEvent, type ReactNode } from "react"

import { blockedLine, pointOnPicture, type PhoneAction, type PhoneFrame } from "@/lib/phone"
import { cn } from "@/lib/utils"
import { FloatButton } from "./float-button"
import { OptionsMenu } from "./options-menu"
import { Presence } from "./presence"
import { SheetRow } from "./sheets"
import { Button } from "./ui/button"
import { Input } from "./ui/input"

type Act = (action: PhoneAction) => Promise<boolean>

const ROUND =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-accent disabled:opacity-50"

/** A finger that moved this little did a tap; held this long, a long press. */
const TAP_PX = 10
const LONG_MS = 500

export function PhoneScreen({
  name,
  frame,
  gone,
  notice,
  busy,
  onHold,
  onAct,
  onOwner,
  onUnpair,
  onClose,
}: {
  name: string
  /** Missing until the first picture lands. */
  frame?: PhoneFrame
  /** The phone was unpaired. */
  gone?: boolean
  /** What went wrong with the newest picture, over the last one that came. */
  notice?: ReactNode
  /** A take-over or hand-back is on its way. */
  busy?: boolean
  onHold: (held: boolean) => void
  /** Answers whether the phone took it. */
  onAct: Act
  /** Opens DroidPod's own Take Control. */
  onOwner: () => void
  onUnpair: () => void
  onClose: () => void
}) {
  const [menu, setMenu] = useState(false)
  const [typing, setTyping] = useState(false)
  const more = useRef<HTMLButtonElement>(null)
  const open = gone ? undefined : frame
  const held = Boolean(open?.held)
  const waiting = open?.waiting
  const blocked = blockedLine(open?.blocked)
  const nav = (action: "back" | "home" | "recents", words: string, icon: ReactNode) => (
    <button
      type="button"
      aria-label={words}
      className={ROUND}
      onClick={() => void onAct({ type: "nav", action })}
    >
      {icon}
    </button>
  )
  return (
    <section
      role="dialog"
      aria-label={`${name}’s phone`}
      className="m-loaded absolute inset-0 z-20 flex flex-col bg-background pt-[var(--safe-top)] pb-[var(--safe-bottom)] text-foreground"
    >
      <header className="flex shrink-0 items-center gap-2 px-3 py-2">
        <FloatButton aria-label="Close the phone" onClick={onClose}>
          <XIcon />
        </FloatButton>
        <span className="min-w-0 flex-1 truncate text-center text-[15px] font-semibold">
          {name}’s phone
        </span>
        {open && (
          <Button
            className="h-11 shrink-0 bg-(--hub) px-3.5 text-[15px] font-semibold hover:bg-(--hub)/85"
            disabled={busy}
            onClick={() => onHold(!held)}
          >
            {held ? "Hand back" : "Take over"}
          </Button>
        )}
        <FloatButton
          ref={more}
          aria-label="More for the phone"
          aria-haspopup="menu"
          onClick={() => setMenu((was) => !was)}
        >
          <EllipsisIcon />
        </FloatButton>
      </header>
      {waiting && (
        <p className="m-0 flex shrink-0 items-start gap-2.5 bg-(--hub-soft) px-4 py-2.5 text-[15px] leading-5 font-medium">
          <HandIcon className="size-5 shrink-0 text-(--hub-fg)" aria-hidden />
          <span className="min-w-0 break-words">{waiting.message}</span>
        </p>
      )}
      {notice && !gone && <div className="shrink-0 px-3 py-2">{notice}</div>}
      {blocked && !gone && (
        <p className="m-0 shrink-0 px-4 py-2 text-center text-sm text-muted-foreground">
          {blocked}
        </p>
      )}
      {gone ? (
        <p className="m-auto px-6 text-center text-muted-foreground">{name} has no phone paired.</p>
      ) : open?.image ? (
        <ScreenPicture frame={open} onAct={held ? onAct : undefined} />
      ) : notice ? null : (
        <div role="status" data-skeleton="phone" className="m-skeleton flex min-h-0 flex-1 p-4">
          <span className="sr-only">Opening the phone…</span>
          <span aria-hidden className="m-skeleton-block mx-auto aspect-[9/19] h-full rounded-3xl" />
        </div>
      )}
      {held && typing && <TypeBar onAct={onAct} />}
      {held && (
        <nav aria-label="Phone buttons" className="flex shrink-0 justify-center gap-6 px-3 py-1">
          {nav("back", "Back", <ChevronLeftIcon className="size-6" />)}
          {nav("home", "Home", <CircleIcon className="size-5" />)}
          {nav("recents", "Recent apps", <SquareIcon className="size-5" />)}
          <button
            type="button"
            aria-label="Type on the phone"
            aria-pressed={typing}
            className={cn(ROUND, typing && "bg-accent")}
            onClick={() => setTyping((was) => !was)}
          >
            <KeyboardIcon className="size-5" />
          </button>
        </nav>
      )}
      <Presence>
        {menu && (
          <OptionsMenu
            label="More for the phone"
            title={`${name}’s phone`}
            anchor={more}
            onClose={() => setMenu(false)}
          >
            {waiting && !held && (
              <SheetRow
                icon={CheckIcon}
                title="I’m done"
                sub={`You did it on the phone, so ${name} goes on`}
                onClick={() => {
                  setMenu(false)
                  onHold(false)
                }}
              />
            )}
            <SheetRow
              icon={ExternalLinkIcon}
              title="Open in DroidPod"
              sub="For apps kept from bots"
              onClick={() => {
                setMenu(false)
                onOwner()
              }}
            />
            <SheetRow
              icon={UnlinkIcon}
              title="Unpair the phone"
              danger
              onClick={() => {
                setMenu(false)
                onUnpair()
              }}
            />
          </OptionsMenu>
        )}
      </Presence>
    </section>
  )
}

function ScreenPicture({ frame, onAct }: { frame: PhoneFrame; onAct?: Act }) {
  const ref = useRef<HTMLDivElement>(null)
  const down = useRef<{ x: number; y: number; at: number; id: number }>(undefined)
  const [mark, setMark] = useState<{ x: number; y: number; at: number }>()
  const picture = { width: frame.width || 360, height: frame.height || 780 }

  const at = (event: PointerEvent) => {
    const edge = ref.current!.getBoundingClientRect()
    return { x: event.clientX - edge.left, y: event.clientY - edge.top }
  }
  const box = () => ({ width: ref.current!.clientWidth, height: ref.current!.clientHeight })
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (!onAct || down.current) return
    event.currentTarget.setPointerCapture(event.pointerId)
    down.current = { ...at(event), at: Date.now(), id: event.pointerId }
  }
  const end = (event: PointerEvent<HTMLDivElement>) => {
    const from = down.current
    if (!onAct || !from || from.id !== event.pointerId) return
    down.current = undefined
    const to = at(event)
    const start = pointOnPicture(from, box(), picture)
    if (!start) return
    const far = Math.hypot(to.x - from.x, to.y - from.y) > TAP_PX
    if (far) {
      const stop = pointOnPicture(to, box(), picture) ?? start
      void onAct({ type: "swipe", ...start, to_x: stop.x, to_y: stop.y })
    } else {
      setMark({ ...from, at: Date.now() })
      void onAct({ type: Date.now() - from.at >= LONG_MS ? "long_tap" : "tap", ...start })
    }
  }
  return (
    <div
      ref={ref}
      role={onAct ? "application" : undefined}
      aria-label={onAct ? "The phone’s screen. Tap, hold or swipe." : "The phone’s screen"}
      onPointerDown={start}
      onPointerUp={end}
      onPointerCancel={() => (down.current = undefined)}
      className={cn("relative min-h-0 flex-1 select-none", onAct && "touch-none")}
    >
      <img
        src={frame.image}
        alt=""
        draggable={false}
        className="absolute inset-0 size-full object-contain"
      />
      {mark && (
        <span
          key={mark.at}
          aria-hidden
          className="pointer-events-none absolute size-10 -translate-1/2 animate-ping rounded-full bg-(--hub)/40"
          style={{ left: mark.x, top: mark.y }}
        />
      )}
    </div>
  )
}

function TypeBar({ onAct }: { onAct: Act }) {
  const [text, setText] = useState("")
  const [sending, setSending] = useState(false)
  const key = (name: "enter" | "backspace", words: string, icon: ReactNode) => (
    <button
      type="button"
      aria-label={words}
      title={words}
      className={ROUND}
      onClick={() => void onAct({ type: "key", key: name })}
    >
      {icon}
    </button>
  )
  return (
    <form
      className="flex shrink-0 items-center gap-1 px-3 py-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!text || sending) return
        setSending(true)
        void onAct({ type: "text", text }).then((took) => {
          setSending(false)
          if (took) setText("")
        })
      }}
    >
      <div className="relative min-w-0 flex-1">
        <Input
          aria-label="Type into the field"
          placeholder="Type into the field"
          autoFocus
          autoComplete="off"
          maxLength={4000}
          enterKeyHint="send"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="h-11 pr-12"
        />
        <button
          type="submit"
          aria-label="Type it"
          disabled={!text || sending}
          className="absolute top-0 right-0 inline-flex size-11 items-center justify-center rounded-full text-(--hub-fg) disabled:text-muted-foreground disabled:opacity-50"
        >
          <ArrowRightIcon className="size-5" />
        </button>
      </div>
      {key("backspace", "Delete a letter", <DeleteIcon className="size-5" />)}
      {key("enter", "Press Enter", <CornerDownLeftIcon className="size-5" />)}
    </form>
  )
}
