/**
 * A place's start on a phone. Its main screen rests the box as one row (`StartBox`'s `launcher`),
 * and the row opens the place's start page: the blank new-thread page's own parts, Back over the
 * bot's coin and greeting, with the place's full box at the foot. In a bot's hub that page is the
 * place's `/new` address, so the box glides in and the coin flies into what the start opens; Lineup,
 * which has no such address, draws the same page over its list.
 */
import { Dialog } from "@base-ui/react/dialog"
import { useRef, useState, useEffect, type ReactNode } from "react"
import { useWide } from "@/lib/media"
import { afterPageMoves, morphBox } from "@/lib/motion"
import { overlayClosingStill } from "@/lib/overlay-back"
import type { Bot } from "./bots"
import { HubScope } from "./hub-scope"
import { InSlot, type Slots } from "./lineup-gather"
import { OverlayFrameContext, useOverlayLayer } from "./overlay"
import { endButton, type LaunchIntent, type PlaceLauncher } from "./compact-composer-launcher"
import { PlaceHome } from "./place-weather"
import { StartEmpty } from "./start-empty"
import { StartBack } from "./thread-bar"

/**
 * Does in the full box what the resting row was pressed for: + opens what the box's + opens, and the
 * end control is pressed, so Record records and a mic talks. A submit (Send, Start research, Ask) is
 * never pressed for you: the words field takes focus, and the start goes when you press it there.
 * Answers whether it did anything.
 */
function landedOn(box: HTMLElement | null, asked: LaunchIntent) {
  if (!box || asked === "focus" || asked === "page") return false
  // The full box's end control is picked by the rule the row showed its own by.
  const pick =
    asked === "plus"
      ? box.querySelector<HTMLButtonElement>("[data-start-lead] button")
      : endButton(box.querySelector("[data-start-end]"))
  if (
    !pick ||
    pick.disabled ||
    pick.hidden ||
    pick.getAttribute("aria-disabled") === "true" ||
    pick.type === "submit"
  )
    return false
  pick.click()
  return true
}

/** The hub's own start page for a place: the row opens it, and while it shows the place draws it. */
export interface PlaceStartRoute {
  /** The place's `/new` address is the page. */
  starting: boolean
  open: () => void
}

/** What a bot's hub hands a place for its start page. */
export interface PlaceStartOptions {
  /** The place's `/new` start page is showing. */
  starting?: boolean
  /** Opens the place's start page from the resting row. */
  onStartPage?: () => void
  /** Opens what the start page just made, the coin flying into that page's header. */
  onMade?: (id: string) => void
  /** Leaves the start page for the list, where what it began shows while it lands. */
  onStarted?: () => void
}

/**
 * The hub's start options as they stand now. A start resolves after its request, by when the reader
 * may have left the start page, so it reads this rather than the options its handler was made with.
 */
// oxlint-disable-next-line react/only-export-components
export function useLiveStart<T extends PlaceStartOptions>(options: T) {
  const live = useRef(options)
  useEffect(() => {
    live.current = options
  })
  return live
}

/** The route a place's writer takes from its hub options; none in Lineup. */
// oxlint-disable-next-line react/only-export-components
export const placeRoute = ({ starting, onStartPage }: PlaceStartOptions) =>
  onStartPage ? { starting: Boolean(starting), open: onStartPage } : undefined

export interface PlaceWriterOptions {
  /** The place's main screen shows its start box: the row rests there below 768 px. */
  enabled: boolean
  scope: string
  title: string
  bot?: Bot
  /** Puts the cursor in the words field once the start page has landed; on by default. */
  focus?: boolean
  /** Keeps a start page already open though `enabled` drops: a recording begun in its full box. */
  hold?: boolean
  route?: PlaceStartRoute
}

// oxlint-disable-next-line react/only-export-components
export function usePlaceWriter(options: PlaceWriterOptions) {
  const { enabled, scope, title, bot, route } = options
  const wide = useWide()
  const starting = Boolean(route?.starting)
  const [opened, setOpened] = useState<string>()
  const held = Boolean(options.hold) && opened === scope
  const compact = (enabled || held) && !wide && !starting
  const [portal, setPortal] = useState<HTMLDivElement | null>(null)
  /** The full box's frame: a callback ref, since a page drawn in a dialog mounts after it opens. */
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const done = useRef(false)
  const opener = useRef<HTMLButtonElement>(null)
  const focus = useRef(options.focus)
  useEffect(() => {
    focus.current = options.focus
  }, [options.focus])
  const showing = !route && compact && opened === scope
  if (opened !== undefined && (route || !compact || opened !== scope)) {
    setOpened(undefined)
  }
  /** What the row was pressed for, done in the full box once its page has landed. */
  const intent = useRef<LaunchIntent | undefined>(undefined)
  const open = (asked: LaunchIntent = "focus") => {
    intent.current = asked
    if (route) return route.open()
    morphBox(() => setOpened(scope))
  }
  const close = () => {
    // A start whose send flies the coin into the page it opens closes the dialog inside that
    // transition, so its own box morph would skip the coin's view transition.
    if (overlayClosingStill()) setOpened(undefined)
    else morphBox(() => setOpened(undefined))
    afterPageMoves(() => opener.current?.focus({ preventScroll: true }))
  }
  useOverlayLayer(showing, close)
  const landed = starting || (showing && Boolean(portal))
  useEffect(() => {
    if (!landed) {
      done.current = false
      return
    }
    if (!frame || done.current) return
    return afterPageMoves(() => {
      done.current = true
      const asked = intent.current
      intent.current = undefined
      if (asked === "page" || (asked && landedOn(frame, asked))) return
      if (focus.current === false) return
      frame.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true })
    })
  }, [landed, frame])
  const launcher: PlaceLauncher | undefined =
    compact && !showing ? { label: `Open ${title} composer`, onOpen: open, opener } : undefined
  return {
    showing,
    starting,
    launcher,
    open,
    close,
    present(box: ReactNode, over: ReactNode, body?: ReactNode) {
      const home = enabled && !starting && !showing
      const dock = box && (
        <PlaceHome place={home ? `${title}:${scope}` : undefined}>{box}</PlaceHome>
      )
      if (starting)
        return {
          dock: dock ? (
            <div ref={setFrame} className="contents">
              {dock}
            </div>
          ) : (
            dock
          ),
          over,
          body: bot ? <StartEmpty bot={bot} /> : body,
        }
      if (!showing) return { dock, over, body }
      const content = (
        <div ref={setFrame} className="flex h-full flex-col">
          <StartBack phone backTo={title} onBack={close} />
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4">
            {bot ? (
              <StartEmpty bot={bot} />
            ) : (
              <div className="flex flex-1 items-center justify-center text-center">
                <h1 className="text-xl font-semibold">{title}</h1>
              </div>
            )}
          </div>
          <div className="shrink-0 pb-[max(0.5rem,var(--safe-bottom))]">{dock}</div>
          {over}
        </div>
      )
      return {
        dock: undefined,
        body,
        over: (
          <div ref={setPortal} className="contents">
            {portal && (
              <Dialog.Root
                open
                modal
                onOpenChange={(next) => {
                  if (!next) close()
                }}
              >
                <Dialog.Portal container={portal} className="contents">
                  <Dialog.Popup
                    aria-label={`${title} composer`}
                    aria-modal="true"
                    initialFocus={false}
                    finalFocus={false}
                    className="fixed inset-0 z-30 overflow-hidden bg-background text-foreground outline-none"
                  >
                    <OverlayFrameContext.Provider value={portal}>
                      {bot ? (
                        <HubScope bot={bot} className="h-full">
                          {content}
                        </HubScope>
                      ) : (
                        content
                      )}
                    </OverlayFrameContext.Provider>
                  </Dialog.Popup>
                </Dialog.Portal>
              </Dialog.Root>
            )}
          </div>
        ),
      }
    },
  }
}

/** Lineup's places: the start box, given the row's `launcher`, in the hub's dock and layer. */
export function PlaceWriterSlots({
  slots,
  dock,
  over,
  ...options
}: PlaceWriterOptions & {
  slots: Slots
  dock: (launcher: PlaceLauncher | undefined) => ReactNode
  over: ReactNode
}) {
  const writer = usePlaceWriter(options)
  const parts = writer.present(dock(writer.launcher), over)
  return (
    <>
      <InSlot slot={slots.dock}>{parts.dock}</InSlot>
      <InSlot slot={slots.over}>{parts.over}</InSlot>
    </>
  )
}
