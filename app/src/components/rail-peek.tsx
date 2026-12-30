import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"

import { PopoverContent } from "@/components/ui/popover"
import { HOLD_CALLOUT, useHold } from "@/lib/use-hold"
import { cn } from "@/lib/utils"

const PEEK_HOVER_MS = 350
const PEEK_CROSSING_MS = 150
const PEEK_GAP_PX = 12
/**
 * How long the card takes to arrive or to leave. `PEEK_MOTION_MS` repeats the class's own number
 * because Tailwind reads candidates as text from this file and cannot see a number interpolated
 * into a class name (`lib/motion.ts` writes its classes out for the same reason).
 */
const PEEK_MOTION_MS = 75
const PEEK_MOTION = "duration-75"

interface Group {
  edge: () => number
  /** This peek is the group's open card: the one another row's pointer takes the rail from. */
  opened: (close: () => void) => void
  closed: () => void
  /**
   * The pointer has arrived on a row from another of the group. The open card leaves now, so this
   * row's can arrive once it has gone; false when the group had no card open.
   */
  leaving: () => boolean
}

const RailPeekContext = createContext<Group | null>(null)

/**
 * The rail every `RailPeek` inside it stands beside: its right edge, measured when its box changes,
 * is where a peek is placed, and its peeks are one group, as a tooltip group is.
 */
export function RailPeekGroup({
  rail,
  children,
}: {
  rail: RefObject<HTMLElement | null>
  children: ReactNode
}) {
  const edge = useRef(0)
  const state = useRef<{ open: number; close?: () => void }>({ open: 0 })
  useEffect(() => {
    const element = rail.current
    if (!element) return
    const measure = () => (edge.current = element.getBoundingClientRect().right)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [rail])
  const group = useMemo<Group>(
    () => ({
      edge: () => edge.current,
      opened: (close) => {
        state.current.open += 1
        state.current.close = close
      },
      closed: () => {
        state.current.open = Math.max(0, state.current.open - 1)
        if (state.current.open === 0) state.current.close = undefined
      },
      leaving: () => {
        const close = state.current.close
        if (!close) return false
        close()
        return true
      },
    }),
    [],
  )
  return <RailPeekContext.Provider value={group}>{children}</RailPeekContext.Provider>
}

type OpenedBy = "hover" | "hold" | "focus"

/**
 * An icon rail item, shown as the row the open sidebar draws for it (`peek`), in a card beside the
 * rail: after a pointer rests on it, after a finger holds it, or while a keyboard's focus is on it.
 * The card's row is a link like the item, so a held item is opened by tapping its peek — the hold
 * that opened it never navigates (`lib/press-hold.ts`). Drawn inside a `RailPeekGroup`.
 *
 * A Popover rather than the app's `HoverCard`: a preview card opens on hover and focus alone, and a
 * tablet's rail has to answer a held finger with the same card, so the one surface takes all three
 * and the hover's dwell and grace are timed here. The popover is mounted on the item's first sign of
 * intent, so a rail of many rows holds one or two rather than one each.
 *
 * Only one card of the group is ever drawn: the pointer arriving on another row closes the open one
 * and waits out its leave animation before showing its own.
 */
export function RailPeek({ peek, children }: { peek: () => ReactNode; children: ReactNode }) {
  const group = useContext(RailPeekContext)
  if (!group) throw new Error("RailPeek is drawn inside a RailPeekGroup")
  const [armed, setArmed] = useState(false)
  const [openedBy, setOpenedBy] = useState<OpenedBy | null>(null)
  const anchor = useRef<HTMLSpanElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  // The state's twin for the timers, which run the closures of the render that armed them.
  const shown = useRef<OpenedBy | null>(null)

  const railEdge = useMemo(
    () => ({
      getBoundingClientRect: () => {
        const item = anchor.current!.getBoundingClientRect()
        return new DOMRect(group.edge(), item.top, 0, item.height)
      },
      get contextElement() {
        return anchor.current ?? undefined
      },
    }),
    [group],
  )

  const clear = () => window.clearTimeout(timer.current)
  const later = (run: () => void, ms: number) => {
    clear()
    timer.current = window.setTimeout(run, ms)
  }
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      if (shown.current !== null) group.closed()
    },
    [group],
  )

  const hide = () => {
    clear()
    if (shown.current === null) return
    shown.current = null
    group.closed()
    setOpenedBy(null)
  }
  const show = (by: OpenedBy) => {
    clear()
    if (shown.current === null) {
      // One card at a time, whichever way the card was opened: a card another row is showing leaves
      // first, and this row's arrives when it has — the pointer's own swap is timed by the caller.
      if (group.leaving()) {
        later(() => show(by), PEEK_MOTION_MS)
        return
      }
      // The group holds the one card it is showing, so the row the pointer leaves for this one can
      // close it rather than wait out its own crossing grace.
      group.opened(hide)
    }
    shown.current = by
    setArmed(true)
    setOpenedBy(by)
  }

  // A finger held on the row shows its card, and the press the hold ends in is swallowed by the
  // hook, so a held item is opened by tapping its peek and never by the hold that opened it.
  const hold = useHold(() => show("hold"), {
    onPress: (touch) => (touch ? setArmed(true) : hide()),
  })

  return (
    <>
      <span
        ref={anchor}
        className={cn("flex w-fit", HOLD_CALLOUT)}
        data-rail-peek=""
        {...hold}
        onPointerEnter={(event) => {
          if (event.pointerType !== "mouse") return
          setArmed(true)
          // A card another row opened has to go first: it leaves now, and this row's arrives once
          // it has, so two cards are never drawn at once. Only a rail the pointer arrives on from
          // outside waits the dwell.
          const leaving = group.leaving()
          later(() => show("hover"), leaving ? PEEK_MOTION_MS : PEEK_HOVER_MS)
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") later(hide, PEEK_CROSSING_MS)
        }}
        onFocus={(event) => {
          if (event.target.matches(":focus-visible")) show("focus")
        }}
        // A tap on a held peek's row moves the focus too, and closing then would take the row away
        // before its press lands: only the peek the keyboard opened goes with the focus.
        onBlur={(event) => {
          const into = popup.current?.contains(event.relatedTarget as Node | null)
          if (shown.current === "focus" && !into) hide()
        }}
      >
        {children}
      </span>
      {armed && (
        <PopoverPrimitive.Root
          open={openedBy !== null}
          onOpenChange={(next) => (next ? show("hover") : hide())}
          modal={false}
        >
          <PopoverContent
            ref={popup}
            anchor={railEdge}
            side="right"
            sideOffset={PEEK_GAP_PX}
            data-slot="rail-peek"
            initialFocus={false}
            finalFocus={false}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") clear()
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") later(hide, PEEK_CROSSING_MS)
            }}
            onClick={hide}
            // Its row's width, not one width for every row: a bot's name and state line make a wider
            // card than a feature's one word, and the popover's own `max-w-(--available-width)` is the
            // only ceiling. The row's own `truncate` cuts a name longer than the room it has.
            className={cn("w-max p-1", PEEK_MOTION)}
          >
            {peek()}
          </PopoverContent>
        </PopoverPrimitive.Root>
      )}
    </>
  )
}
