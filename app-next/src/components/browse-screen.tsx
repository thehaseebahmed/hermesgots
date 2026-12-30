/**
 * One of the bot's tabs in your own Chrome, over the whole app: one bar, then the page to every edge.
 * The bar says who is driving; a press on its middle, In-app browser, turns it into the address bar,
 * which a wide screen has room for all the time. While you hold the tab its page takes the size of the
 * room it has here, so a phone gets a site's phone layout.
 */
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowRightToLineIcon,
  CheckIcon,
  CornerDownLeftIcon,
  DeleteIcon,
  EllipsisIcon,
  HandIcon,
  KeyboardIcon,
  RotateCwIcon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react"
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react"

import {
  addressOf,
  clampView,
  dragView,
  fillView,
  fitView,
  lookAt,
  pointIn,
  siteOf,
  tabName,
  zoomView,
  type BrowseAction,
  type BrowseField,
  type BrowseFrame,
  type Size,
  type View,
} from "@/lib/browse"
import { cn } from "@/lib/utils"
import { FloatButton } from "./float-button"
import { OptionsMenu } from "./options-menu"
import { useOverlayLayer } from "./overlay"
import { Presence } from "./presence"
import { useDevice } from "./responsive"
import { SheetRow } from "./sheets"
import { Button } from "./ui/button"
import { Input } from "./ui/input"

type Act = (action: BrowseAction) => Promise<boolean>
type Point = { x: number; y: number }

const ROUND =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-accent disabled:opacity-50"

/** The bar's middle: In-app browser, or the page's address. */
const PILL = "flex h-12 min-w-0 flex-1 items-center rounded-full bg-muted"

/** How long a box is left to settle before the page is asked to follow it. */
const SETTLE_MS = 250

export function BrowseScreen({
  name,
  frame,
  gone,
  notice,
  field,
  busy,
  onHold,
  onAct,
  onShut,
  onClose,
}: {
  name: string
  /** Missing until the first picture lands. */
  frame?: BrowseFrame
  /** The tab was closed, here or in Chrome. */
  gone?: boolean
  /** What went wrong with the newest picture, over the last one that came. */
  notice?: ReactNode
  /** The field the last tap landed in. */
  field?: BrowseField
  /** A take-over or hand-back is on its way. */
  busy?: boolean
  onHold: (held: boolean) => void
  /** Answers whether the page took it. */
  onAct: Act
  /** Closes the tab itself. */
  onShut: () => void
  /** Leaves the screen, and the tab as it is. */
  onClose: () => void
}) {
  const roomy = useDevice() !== "phone"
  const [addressing, setAddressing] = useState(false)
  const [typing, setTyping] = useState(false)
  const [menu, setMenu] = useState(false)
  const more = useRef<HTMLButtonElement>(null)
  const open = gone ? undefined : frame
  const held = Boolean(open?.held)
  const waiting = open?.waiting
  const page: Size = { width: open?.width || 1280, height: open?.height || 800 }

  const [box, setBox] = useState<Size>()
  /** Where a finger left the picture, for a page of this width; without one it rests. */
  const [left, setLeft] = useState<{ view: View; width: number }>()
  /** The page's pixel last tapped, kept in sight when a keyboard takes half the screen. */
  const [touched, setTouched] = useState<Point>()
  const rest = box && (held ? fillView(box, page, touched) : fitView(box, page))
  const view = box && left?.width === page.width ? clampView(left.view, box, page) : rest
  const near = Boolean(view && rest && view.scale > rest.scale * 1.01)
  // Handing the page back ends what you were doing in it: the next take-over starts at rest.
  const [wasHeld, setWasHeld] = useState(held)
  if (wasHeld !== held) {
    setWasHeld(held)
    if (!held) {
      setTyping(false)
      setTouched(undefined)
      setLeft(undefined)
    }
  }
  const look = (next: View | undefined) => setLeft(next && { view: next, width: page.width })

  const reshape = (next: Size) => {
    if (box && view && near && touched) look(lookAt(view, touched, next, page))
    else setLeft(undefined)
    setBox(next)
  }
  const zoom = () => {
    if (!box || !rest) return
    const middle = { x: box.width / 2, y: box.height / 2 }
    look(near ? undefined : zoomView(rest, rest.scale * 2, middle, box, page))
  }

  const asked = useRef<Size>(undefined)
  const fit = useEffectEvent((size: Size) => {
    asked.current = size
    void onAct({ type: "fit", ...size })
  })
  useEffect(() => {
    if (!held) asked.current = undefined
    if (!held || !box) return
    const was = asked.current
    // A keyboard only covers the page's foot: the page keeps its size and is looked at through less.
    if (was && was.width === box.width && was.height >= box.height) return
    const timer = setTimeout(() => fit(box), was ? SETTLE_MS : 0)
    return () => clearTimeout(timer)
  }, [held, box])

  const act: Act = (action) => {
    if (action.type === "click") {
      setTyping(false)
      setTouched({ x: action.x, y: action.y })
    } else if (action.type !== "text" && action.type !== "key" && action.type !== "scroll")
      setTouched(undefined)
    return onAct(action)
  }
  const plainAddress = () => setAddressing(false)
  useOverlayLayer(addressing && !roomy, plainAddress)

  const address = open && (
    <AddressBar key={open.url} url={open.url} onAct={act} onDone={plainAddress} />
  )
  return (
    <section
      role="dialog"
      aria-label={open ? tabName(open) : "Your Chrome"}
      className="m-loaded absolute inset-0 z-20 flex flex-col bg-background pt-[var(--safe-top)] pb-[var(--safe-bottom)] text-foreground"
    >
      <header className="flex shrink-0 items-center gap-2 px-3 py-2">
        {addressing && !roomy && address ? (
          address
        ) : (
          <>
            <FloatButton aria-label="Close the browser" onClick={onClose}>
              <XIcon />
            </FloatButton>
            {roomy && address ? (
              address
            ) : open ? (
              <button
                type="button"
                aria-label="In-app browser, show the address"
                onClick={() => setAddressing(true)}
                className={cn(PILL, "justify-center px-2 hover:bg-accent")}
              >
                <span className="truncate text-sm">In-app browser</span>
              </button>
            ) : (
              <span className="flex-1" />
            )}
            {open && (
              <>
                <Button
                  className="h-11 shrink-0 bg-(--hub) px-3.5 text-[15px] font-semibold hover:bg-(--hub)/85"
                  disabled={busy}
                  onClick={() => onHold(!held)}
                >
                  {held ? "Hand back" : "Take over"}
                </Button>
                <FloatButton
                  ref={more}
                  aria-label="More for this tab"
                  aria-haspopup="menu"
                  onClick={() => setMenu((was) => !was)}
                >
                  <EllipsisIcon />
                </FloatButton>
              </>
            )}
          </>
        )}
      </header>
      {waiting && (
        <p className="m-0 flex shrink-0 items-start gap-2.5 bg-(--hub-soft) px-4 py-2.5 text-[15px] leading-5 font-medium">
          <HandIcon className="size-5 shrink-0 text-(--hub-fg)" aria-hidden />
          <span className="min-w-0 break-words">{waiting.message}</span>
        </p>
      )}
      {notice && !gone && <div className="shrink-0 px-3 py-2">{notice}</div>}
      {gone ? (
        <p className="m-auto px-6 text-center text-muted-foreground">That tab is closed.</p>
      ) : open ? (
        <PagePicture
          frame={open}
          page={page}
          box={box}
          view={view}
          near={near}
          onBox={reshape}
          onView={look}
          onTouch={plainAddress}
          onAct={held ? act : undefined}
        />
      ) : notice ? null : (
        <div role="status" data-skeleton="browse-page" className="m-skeleton flex min-h-0 flex-1">
          <span className="sr-only">Opening the tab…</span>
          <span aria-hidden className="m-skeleton-block flex-1" />
        </div>
      )}
      {held && (field || typing) && (
        <TypeBar key={field ? `${field.label}:${field.secret}` : ""} field={field} onAct={act} />
      )}
      <Presence>
        {menu && open && (
          <OptionsMenu
            label="More for this tab"
            title={tabName(open)}
            anchor={more}
            onClose={() => setMenu(false)}
          >
            <Rows
              onPick={() => setMenu(false)}
              rows={[
                waiting && !held
                  ? {
                      icon: CheckIcon,
                      title: "I’m done",
                      sub: `You did it in Chrome, so ${name} goes on`,
                      onClick: () => onHold(false),
                    }
                  : undefined,
                held
                  ? {
                      icon: KeyboardIcon,
                      title: "Type into the page",
                      onClick: () => setTyping(true),
                    }
                  : undefined,
                {
                  icon: near ? ZoomOutIcon : ZoomInIcon,
                  title: near ? "Show the whole page" : "Zoom in",
                  onClick: zoom,
                },
                // A tab of yours is taken back in Chrome, not closed from here.
                open.lent
                  ? undefined
                  : { icon: XIcon, title: "Close tab", danger: true, onClick: onShut },
              ]}
            />
          </OptionsMenu>
        )}
      </Presence>
    </section>
  )
}

type Row = Parameters<typeof SheetRow>[0] & { onClick: () => void }

function Rows({ rows, onPick }: { rows: (Row | undefined)[]; onPick: () => void }) {
  return rows.map(
    (row) =>
      row && (
        <SheetRow
          key={row.title}
          {...row}
          onClick={() => {
            onPick()
            row.onClick()
          }}
        />
      ),
  )
}

function AddressBar({
  url,
  onAct,
  onDone,
}: {
  url: string
  onAct: Act
  /** An address was opened, or Escape left it. */
  onDone: () => void
}) {
  const [draft, setDraft] = useState<string>()
  const address = addressOf(draft ?? "")
  const step = (type: "back" | "forward" | "reload", words: string, icon: ReactNode) => (
    <button type="button" aria-label={words} className={ROUND} onClick={() => void onAct({ type })}>
      {icon}
    </button>
  )
  return (
    <form
      className={cn(PILL, "px-0.5 focus-within:ring-2 focus-within:ring-ring")}
      onKeyDown={(event) => event.key === "Escape" && onDone()}
      onSubmit={(event) => {
        event.preventDefault()
        if (!address) return
        void onAct({ type: "go", url: address })
        setDraft(undefined)
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        onDone()
      }}
    >
      {step("back", "Go back a page", <ArrowLeftIcon className="size-5" />)}
      {step("forward", "Go forward a page", <ArrowRightIcon className="size-5" />)}
      <input
        aria-label="Address"
        placeholder="Web address"
        inputMode="url"
        enterKeyHint="go"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        value={draft ?? siteOf(url)}
        onFocus={(event) => {
          const input = event.currentTarget
          setDraft(url)
          requestAnimationFrame(() => input.select())
        }}
        onBlur={() => setDraft(undefined)}
        onChange={(event) => setDraft(event.target.value)}
        className="h-11 min-w-0 flex-1 truncate bg-transparent text-center text-base outline-none placeholder:text-muted-foreground"
      />
      {step("reload", "Reload the page", <RotateCwIcon className="size-5" />)}
    </form>
  )
}

/** What a finger that moved this little did is a tap. */
const TAP_PX = 8

function PagePicture({
  frame,
  page,
  box,
  view,
  near,
  onBox,
  onView,
  onTouch,
  onAct,
}: {
  frame: BrowseFrame
  page: Size
  box?: Size
  view?: View
  /** Closer than the picture rests, so a finger moves it before it moves anything else. */
  near: boolean
  onBox: (box: Size) => void
  onView: (view: View) => void
  onTouch: () => void
  /** Missing while the bot drives: the picture can be looked at closely, and not touched. */
  onAct?: Act
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [mark, setMark] = useState<Point & { at: number }>()
  const fingers = useRef(new Map<number, Point>())
  const moved = useRef(false)

  const measured = useEffectEvent((node: HTMLElement) => {
    const { clientWidth: width, clientHeight: height } = node
    // Nothing is measured while the screen is hidden.
    if (width && height && (width !== box?.width || height !== box.height)) onBox({ width, height })
  })
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    measured(node)
    const observer = new ResizeObserver(() => measured(node))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const at = (event: { clientX: number; clientY: number }) => {
    const edge = ref.current!.getBoundingClientRect()
    return { x: event.clientX - edge.left, y: event.clientY - edge.top }
  }
  const scroll = (where: Point, dy: number) => {
    const point = view && pointIn(view, where, page)
    if (onAct && point && Math.abs(dy) >= 1) void onAct({ type: "scroll", ...point, dy })
  }
  const wheel = useEffectEvent((event: WheelEvent) => {
    event.preventDefault()
    if (!box || !view) return
    const dragged = dragView(view, 0, -event.deltaY, box, page)
    if (dragged.view.y !== view.y) onView(dragged.view)
    scroll(at(event), dragged.scroll)
  })
  useEffect(() => {
    const node = ref.current
    if (!node) return
    // React listens passively for wheel, and the browser would zoom or bounce the app under this.
    const turned = (event: WheelEvent) => wheel(event)
    node.addEventListener("wheel", turned, { passive: false })
    return () => node.removeEventListener("wheel", turned)
  }, [])

  const down = (event: PointerEvent<HTMLDivElement>) => {
    onTouch()
    if (!fingers.current.size) moved.current = false
    fingers.current.set(event.pointerId, at(event))
    if (fingers.current.size > 1) moved.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const from = fingers.current.get(event.pointerId)
    if (!from || !box || !view) return
    const to = at(event)
    const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1]
    if (other) {
      const before = Math.hypot(from.x - other.x, from.y - other.y)
      const after = Math.hypot(to.x - other.x, to.y - other.y)
      const middle = { x: (to.x + other.x) / 2, y: (to.y + other.y) / 2 }
      if (before > 0) onView(zoomView(view, (view.scale * after) / before, middle, box, page))
    } else {
      if (!moved.current && Math.hypot(to.x - from.x, to.y - from.y) < TAP_PX) return
      moved.current = true
      const dragged = dragView(view, to.x - from.x, to.y - from.y, box, page)
      if (dragged.view.x !== view.x || dragged.view.y !== view.y) onView(dragged.view)
      scroll(to, dragged.scroll)
    }
    fingers.current.set(event.pointerId, to)
  }
  const up = (event: PointerEvent<HTMLDivElement>) => {
    if (!fingers.current.delete(event.pointerId) || moved.current || !onAct || !view) return
    const where = at(event)
    const point = pointIn(view, where, page)
    if (!point) return
    setMark({ ...where, at: event.timeStamp })
    void onAct({ type: "click", ...point })
  }
  return (
    <div
      ref={ref}
      role="img"
      aria-label={tabName(frame)}
      data-browse-page=""
      data-near={near || undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={(event) => fingers.current.delete(event.pointerId)}
      className="relative min-h-0 flex-1 touch-none overflow-hidden bg-muted select-none"
    >
      {view && frame.image && (
        <img
          src={frame.image}
          alt=""
          draggable={false}
          className="pointer-events-none absolute top-0 left-0 max-w-none origin-top-left"
          style={{
            width: page.width,
            height: page.height,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
          }}
        />
      )}
      {mark && (
        <span
          key={mark.at}
          aria-hidden
          onAnimationEnd={() => setMark(undefined)}
          style={{ left: mark.x - 16, top: mark.y - 16 }}
          className="pointer-events-none absolute size-8 animate-ping rounded-full bg-(--hub)/50 [animation-iteration-count:1] motion-reduce:hidden"
        />
      )}
    </div>
  )
}

/** Typing into the page: a line of words sent at once, and the keys a phone's keyboard hasn't got. */
function TypeBar({ field, onAct }: { field?: BrowseField; onAct: Act }) {
  const [text, setText] = useState("")
  const [sending, setSending] = useState(false)
  const label = field?.label || "Type into the page"
  const key = (name: "Tab" | "Backspace" | "Enter", words: string, icon: ReactNode) => (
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
          aria-label={label}
          placeholder={label}
          type={field?.secret ? "password" : "text"}
          // It shows because a tap landed in a field or typing was asked for, so the keyboard is next.
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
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
      {key("Backspace", "Delete a letter", <DeleteIcon className="size-5" />)}
      {key("Tab", "Next field", <ArrowRightToLineIcon className="size-5" />)}
      {key("Enter", "Press Enter", <CornerDownLeftIcon className="size-5" />)}
    </form>
  )
}
