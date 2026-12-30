import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import {
  ArrowLeftIcon,
  BotIcon,
  Globe,
  HandIcon,
  KeyboardIcon,
  MaximizeIcon,
  RotateCwIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react"

import { BackButton } from "@/components/back-button"
import { ChatHeader } from "@/components/chat/chat-header"
import { ControlFab } from "@/components/control-fab"
import { EmptyPane } from "@/components/empty-pane"
import { HeaderMenu } from "@/components/header-menu"
import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { Button } from "@/components/ui/button"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { botProfileTabPath } from "@/lib/bot-tabs"
import { pageAddress } from "@/lib/browser-address"
import { serverConfig } from "@/lib/connection"
import { db } from "@/lib/db"
import { usePluginBrowserReason, usePluginFeature, usePluginSettled } from "@/lib/features"
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import {
  holdBrowser,
  holdWebBridge,
  openBrowser,
  readBrowser,
  readChrome,
  sendBrowserInput,
  sendChromeInput,
  type BrowserAction,
  type BrowserInput,
  type HermesConfig,
  type BrowserField,
  type BrowserState,
} from "@/lib/hermes"
import { HEADER_BUTTON, PAGE_BODY } from "@/lib/layout"
import { useNav } from "@/lib/nav"
import { tell } from "@/lib/tell"
import { cn } from "@/lib/utils"

/** How often the page's address and holder are read while the screen is open. */
const POLL_MS = 1500
/** What the user's Chrome is asked about while it has nothing to draw: a sleeping computer is not hurried. */
const CHROME_IDLE_POLL_MS = 5000
/**
 * How often the frame is asked for again. The page is 16:9 at 720p, 3.4× the pixels a phone's frame
 * had, so 2.5 a second keeps roughly the bandwidth the smaller page cost at four.
 */
const FRAME_MS = 400
/**
 * The user's own Chrome is asked for each frame through its daemon, often over a tunnel, so it is
 * asked about half as often as the built-in browser's screencast is read.
 */
const CHROME_FRAME_MS = 800
/** A launch is the slow part of opening the screen, so it waits longer than a read does. */
const OPEN_TIMEOUT_MS = 30_000
/** How far in the reader can draw the page: four times its width, which is four times its text. */
const ZOOM_MAX = 4
/** How long the level rides beside the FAB after a zoom: long enough to read, short enough to clear. */
const ZOOM_SAY_MS = 3000
/** How far one press of the menu's zoom goes: half as far in again, so fit–4× is three presses. */
const ZOOM_STEP = 0.5

type Point = { x: number; y: number }

/**
 * What the pane says when the host answered without the feature, and when it never answered at all.
 * The second is not a refusal: a host that is away has said nothing about whether it can, and a
 * host that can't says why in its own words, on a line under the sentence.
 */
const NO_BROWSER = "This bot's host can't show a browser."
const NO_ANSWER = "This bot's host didn't answer whether it can show a browser."
const NO_CHROME = "This bot's host can't show your Chrome."
const NO_CHROME_PAGE = "The bot hasn't opened a page in your Chrome yet."

/**
 * Where the screen's page comes from: the bot's own browser, or the user's Chrome through WebBridge
 * (ADR 0244). The two answer the same shapes, so the screen is one for both. `group` is the tab
 * group a read of the user's Chrome named, which its input goes to.
 */
type Source = {
  feature: string
  frameMs: number
  open: (config: HermesConfig, signal: AbortSignal) => Promise<BrowserState>
  read: (config: HermesConfig, signal: AbortSignal) => Promise<BrowserState>
  input: (
    config: HermesConfig,
    group: string,
    action: BrowserAction,
    signal: AbortSignal,
  ) => Promise<BrowserInput>
  hold: (
    config: HermesConfig,
    control: "bot" | "human",
    signal: AbortSignal,
  ) => Promise<"bot" | "human">
}

const BUILT_IN: Source = {
  feature: "browser",
  frameMs: FRAME_MS,
  open: openBrowser,
  read: readBrowser,
  input: (config, _group, action, signal) => sendBrowserInput(config, action, signal),
  hold: holdBrowser,
}

function chromeSource(session: string): Source {
  const read = (config: HermesConfig, signal: AbortSignal) => readChrome(config, session, signal)
  return {
    feature: "webbridge_view",
    frameMs: CHROME_FRAME_MS,
    open: read,
    read,
    input: sendChromeInput,
    hold: holdWebBridge,
  }
}

/** Why nothing is drawn of the user's Chrome, from the host's code. */
const CHROME_WAITING: Record<string, string> = {
  no_task: NO_CHROME_PAGE,
  webbridge_off: "This bot doesn't use your Chrome.",
  daemon_down: "WebBridge isn't running on your computer.",
  unreachable: "Your computer isn't answering.",
  extension_not_connected: "Chrome isn't connected to WebBridge.",
}

const message = (error: unknown) =>
  error instanceof Error && error.message ? error.message : "The browser didn't answer."

/**
 * One bot's browser, on the phone: the page the bot is on, drawn from a frame, with an address, a
 * tap, a scroll, text and a key going back to the same browser. The address is the reader's own way
 * anywhere: without one the field that sends text types into the page, which on a page with nothing
 * focused does nothing at all. Taking over holds the browser — the bot's own browser tools are
 * refused until it is handed back — so two drivers never fight over one page.
 *
 * The bot rides the address (`?bot=`), since a browser is one bot's and the only way in is that bot's
 * Browser tab (ADR 0226): a page opened for the wrong bot would hold and drive somebody else's.
 */
export function BrowserPage({ botId, chrome = null }: { botId: string; chrome?: string | null }) {
  const { up } = useNav()
  const profile = useLiveQuery(() => db.profiles.get(botId), [botId])
  const config = serverConfig(profile)
  /** Whose page this is: the user's Chrome where the address names it (`chrome=`), else the bot's. */
  const mine = chrome !== null
  const source = useMemo(() => (chrome === null ? BUILT_IN : chromeSource(chrome)), [chrome])
  const answer = usePluginFeature(config, source.feature)
  /** The host's own words for why it can't, where it gave any (ADR 0225). */
  const why = usePluginBrowserReason(config)
  const supported = answer === "yes"
  /** Whether the host's read has ended at all: until it has, nobody has said it can't browse. */
  const settled = usePluginSettled(config)
  /** The bot's server as the app calls it, so the pane can say which host was asked. */
  const [page, setPage] = useState<BrowserState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [opening, setOpening] = useState(true)
  const [tick, setTick] = useState(0)
  /** The field a tap landed in, and the dialog it opened: the phone's one way to type into a page. */
  const [field, setField] = useState<BrowserField | null>(null)
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState("")
  /** The address in the field: the page's own, until the reader starts typing another. */
  const [where, setWhere] = useState("")
  const editing = useRef(false)
  /** Whether the last read of the user's Chrome failed, so the next that lands clears what it said. */
  const readFailed = useRef(false)
  const frameFailed = useRef(false)
  const picture = useRef<HTMLImageElement>(null)
  /** The card the page is drawn in: the box that pans and scrolls once the reader has zoomed in. */
  const scroller = useRef<HTMLDivElement>(null)
  /** Where the gesture began, and how far it has gone: a press that moves neither way is a tap. */
  const press = useRef<{
    pointers: Map<number, Point>
    start: Point
    dx: number
    dy: number
  } | null>(null)
  const pinch = useRef<{ gap: number; zoom: number } | null>(null)
  const pan = useRef<{ left: number; top: number } | null>(null)
  /**
   * How far the page is drawn in, from its own width (1) to four times it. The frame is always the
   * card's width, so a 1280px page on a phone is small enough to see whole and too small to read:
   * zoom is what a reader does instead of squinting, and 1 is *fit*, not the page's own pixels.
   */
  const [zoom, setZoom] = useState(1)
  /** The same number for the gesture handlers, which are not re-made on every frame of a pinch. */
  const zoomNow = useRef(1)
  /** Whether the level is riding beside the FAB: it says itself for a moment after each change. */
  const [showingZoom, setShowingZoom] = useState(false)
  const sayTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const bot = profile?.id
  /** Who holds the browser: the bot until the reader takes it over, and the page waits for them. */
  const took = page?.control === "human"
  /** The tab group the host drew last, which the user's Chrome sends its input to. */
  const group = page?.group ?? ""

  useEffect(() => {
    if (!bot || !supported) return
    let live = true
    const stop = new AbortController()
    setOpening(true)
    void source
      .open(config, AbortSignal.any([stop.signal, AbortSignal.timeout(OPEN_TIMEOUT_MS)]))
      .then((next) => {
        if (!live) return
        setPage(next)
        setError(null)
      })
      .catch((failed) => {
        if (live) setError(message(failed))
      })
      .finally(() => {
        if (live) setOpening(false)
      })
    return () => {
      live = false
      stop.abort()
    }
  }, [bot, supported, source]) // eslint-disable-line react-hooks/exhaustive-deps

  // The page's address and who holds it, while the screen is open and the app is in front. The
  // user's Chrome is asked slowly while it has nothing to draw, and a failed ask is said, not lost.
  const idle = mine && page?.alive === false
  useEffect(() => {
    if (!bot || !supported) return
    const timer = setInterval(
      () => {
        if (document.visibilityState !== "visible") return
        void source
          .read(config, AbortSignal.timeout(READ_TIMEOUT_MS))
          .then((next) => {
            setPage(next)
            if (readFailed.current) setError(null)
            readFailed.current = false
          })
          .catch((failed) => {
            if (!mine) return
            readFailed.current = true
            setError(message(failed))
          })
      },
      idle ? CHROME_IDLE_POLL_MS : POLL_MS,
    )
    return () => clearInterval(timer)
  }, [bot, supported, source, idle]) // eslint-disable-line react-hooks/exhaustive-deps

  // The frame itself: the same address again with a new stamp, so the browser fetches a new one.
  useEffect(() => {
    if (!page?.alive) return
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") setTick((count) => count + 1)
    }, source.frameMs)
    return () => clearInterval(timer)
  }, [page?.alive, source.frameMs])

  // Where the page has got to, unless the reader is typing an address of their own: the bot's own
  // navigation moves the field with it, and a half-typed address is never replaced under a thumb.
  useEffect(() => {
    if (!page?.url || editing.current) return
    setWhere(page.url)
  }, [page?.url])

  /** Opens the typing dialog, for the field a tap landed in or for the page at large. */
  const typeIntoField = (found: BrowserField | null) => {
    setField(found)
    setText("")
    setTyping(true)
  }

  const closeTyping = () => {
    setTyping(false)
    setField(null)
    setText("")
  }

  const send = useCallback(
    async (action: BrowserAction) => {
      try {
        const answer = await source.input(
          config,
          group,
          action,
          AbortSignal.timeout(READ_TIMEOUT_MS),
        )
        setPage(await source.read(config, AbortSignal.timeout(READ_TIMEOUT_MS)))
        setError(null)
        // A tap that landed in something text goes into is the phone's own way to type: the page
        // has focused the field, and what is missing is a keyboard this screen does not have.
        if (action.type === "click" && answer.focus) typeIntoField(answer.focus)
      } catch (failed) {
        setError(message(failed))
      }
    },
    [bot, source, group], // eslint-disable-line react-hooks/exhaustive-deps
  )

  /**
   * The page's own input — a thumb, a scroll, a word, a key — which waits while the bot is driving
   * (ADR 0228). A tap that reached the bot's page mid-turn would move a page the bot is reading and
   * send it somewhere its own work did not ask for, so the reader is asked to take the browser over
   * first: one press of the FAB, and the bot's own tools stand down for them. The bar's own
   * controls are not the page's: an address or a refresh is the reader's, whatever the bot is doing.
   */
  const pageInput = async (action: BrowserAction) => {
    if (!took) {
      tell.info("Take the browser over to use the page.")
      return
    }
    await send(action)
  }

  /** Sends what was typed, and the Return a form's own field often waits for, in that order. */
  const commitText = async (enter: boolean) => {
    const words = text
    closeTyping()
    await pageInput({ type: "text", text: words })
    if (enter) await pageInput({ type: "key", key: "Enter" })
  }

  const give = useCallback(
    async (control: "bot" | "human") => {
      try {
        const holder = await source.hold(config, control, AbortSignal.timeout(READ_TIMEOUT_MS))
        setPage((current) => (current ? { ...current, control: holder } : current))
        // The FAB says the mode once it has landed; the toast is what a thumb that covered the FAB
        // reads, and what tells the reader the bot's own tools are waiting (ADR 0228).
        tell.info(holder === "human" ? "You have control" : "The bot is in control")
      } catch (failed) {
        setError(message(failed))
      }
    },
    [bot, source], // eslint-disable-line react-hooks/exhaustive-deps
  )

  // The bar's control makes the step the platform's press would: back to the profile's tab, or that
  // tab in this page's place where nothing opened it.
  const close = () => up(botProfileTabPath(botId, "browser"))

  /** Where the page's pixels are inside the card, which is the picture's own box at any zoom. */
  const drawn = () => {
    const image = picture.current
    if (!image) return null
    const rect = image.getBoundingClientRect()
    return { left: rect.left, top: rect.top, w: rect.width, h: rect.height }
  }

  /**
   * Draws the page at `next` times fit, keeping whatever is under `focus` under it. Zoom is a change
   * of the picture's width, so a point in the page sits at `zoom` times its offset from the card's
   * left edge: the scroll that keeps it still is the same sum at the new zoom.
   */
  const zoomTo = useCallback((next: number, focus?: Point) => {
    const from = zoomNow.current
    const to = Math.min(ZOOM_MAX, Math.max(1, Math.round(next * 100) / 100))
    if (to === from) return
    const box = scroller.current
    const rect = box?.getBoundingClientRect()
    const at =
      focus ?? (rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null)
    const held =
      box && rect && at
        ? {
            x: (box.scrollLeft + (at.x - rect.left)) / from,
            y: (box.scrollTop + (at.y - rect.top)) / from,
          }
        : null
    zoomNow.current = to
    setZoom(to)
    // The level is said for a moment and then goes quiet, so the foot keeps one pill and not two.
    setShowingZoom(true)
    if (sayTimer.current) clearTimeout(sayTimer.current)
    sayTimer.current = setTimeout(() => setShowingZoom(false), ZOOM_SAY_MS)
    if (!box || !rect || !at || !held) return
    // The picture is laid out again after the render this sets, so the scroll lands with it.
    requestAnimationFrame(() => {
      box.scrollLeft = held.x * to - (at.x - rect.left)
      box.scrollTop = held.y * to - (at.y - rect.top)
    })
  }, [])

  /**
   * The same zoom from a trackpad's pinch or a mouse's wheel, which the browser reports as a wheel
   * with the modifier held. It has to be a native listener: React's own is passive, and a passive one
   * cannot stop the app's whole page from zooming instead.
   */
  const onWheelZoom = useCallback(
    (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      zoomTo(zoomNow.current * Math.exp(-event.deltaY / 300), {
        x: event.clientX,
        y: event.clientY,
      })
    },
    [zoomTo],
  )

  /** The card is drawn only once the host has a page, so its listener goes on when it mounts. */
  // A timer left behind by a screen the reader left is a render on an unmounted screen.
  useEffect(
    () => () => {
      if (sayTimer.current) clearTimeout(sayTimer.current)
    },
    [],
  )

  const attachScroller = useCallback(
    (node: HTMLDivElement | null) => {
      if (scroller.current) scroller.current.removeEventListener("wheel", onWheelZoom)
      scroller.current = node
      node?.addEventListener("wheel", onWheelZoom, { passive: false })
    },
    [onWheelZoom],
  )

  /** The gap between two fingers, which is the pinch's own measure of how far in the page is. */
  const gapOf = (two: Point[]) => Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y)

  /**
   * A press on the picture, as it moves. Two pointers pinch; one drags the view when the reader has
   * zoomed in (there is no wider page to pan over any more), and a press that moves neither way is a
   * tap on the page. A vertical drag at fit still scrolls the page itself, since the whole page is on
   * screen and the drag is meant for its content.
   */
  const onDown = (event: React.PointerEvent<HTMLImageElement>) => {
    const box = scroller.current
    const holding = press.current
    const pointers = holding?.pointers ?? new Map<number, Point>()
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    press.current = {
      pointers,
      // The first finger sets where the gesture began; a second one joins it rather than moving it.
      start: holding?.start ?? { x: event.clientX, y: event.clientY },
      dx: holding?.dx ?? 0,
      dy: holding?.dy ?? 0,
    }
    pan.current = box ? { left: box.scrollLeft, top: box.scrollTop } : null
    if (pointers.size === 2) {
      pinch.current = { gap: gapOf([...pointers.values()]), zoom: zoomNow.current }
      press.current.dx = 0
      press.current.dy = 0
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const onMove = (event: React.PointerEvent<HTMLImageElement>) => {
    const started = press.current
    if (!started) return
    started.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const pair = [...started.pointers.values()]
    if (pinch.current && pair.length >= 2) {
      const gap = gapOf(pair)
      if (pinch.current.gap > 0) {
        zoomTo(pinch.current.zoom * (gap / pinch.current.gap), {
          x: (pair[0].x + pair[1].x) / 2,
          y: (pair[0].y + pair[1].y) / 2,
        })
      }
      return
    }
    started.dx = started.start.x - event.clientX
    started.dy = started.start.y - event.clientY
    const box = scroller.current
    if (box && pan.current && zoomNow.current > 1) {
      // Dragged the way a map is, so the page follows the thumb rather than leaving the card.
      box.scrollLeft = pan.current.left + started.dx
      box.scrollTop = pan.current.top + started.dy
    }
  }

  const onUp = (event: React.PointerEvent<HTMLImageElement>) => {
    const started = press.current
    started?.pointers.delete(event.pointerId)
    if (!started) return
    if (pinch.current) {
      // A pinch is never a tap: the last finger to leave starts nothing, and the next press begins
      // a gesture of its own. Left in place, that finger would read as a press that moved nothing.
      pinch.current = null
      press.current = null
      pan.current = null
      return
    }
    press.current = null
    pan.current = null
    const { dx, dy } = started
    // A drag was a pan of the view, or the page's own scroll: neither is a tap.
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      if (zoomNow.current === 1 && Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) {
        void pageInput({ type: "scroll", dy: Math.round(dy) })
      }
      return
    }
    const area = drawn()
    if (!area) return
    const x = (event.clientX - area.left) / area.w
    const y = (event.clientY - area.top) / area.h
    if (x < 0 || x > 1 || y < 0 || y > 1) return
    void pageInput({
      type: "click",
      x: Math.round(x * 1000) / 1000,
      y: Math.round(y * 1000) / 1000,
    })
  }

  /** The holder switch, which stands on the page's foot and in the empty pane alike. */
  const holder = (
    <ControlFab
      state={took ? "human" : "bot"}
      icon={took ? HandIcon : BotIcon}
      description={
        took
          ? "You have control — give the browser back to the bot"
          : "The bot has control — take the browser over"
      }
      onPress={() => void give(took ? "bot" : "human")}
      className={page?.alive ? "relative right-auto bottom-auto" : undefined}
    />
  )
  const frame = page?.frame_url ? `${page.frame_url}&f=${tick}` : ""
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ChatHeader
        pinned
        wide
        title={page?.title || (mine ? "Your Chrome" : "Browser")}
        leading={<BackButton label="Back" onClick={close} />}
        middle={
          supported ? (
            /*
              The bar is a browser's: back, then the address with its refresh inside it, then the
              menu. What the address sends is a page to open, so it is the reader's way anywhere —
              typing into the page itself is the `…` menu's, and a tap on a field's.
            */
            <form
              data-browser-address
              className="mx-auto w-full max-w-[672px] min-w-0 flex-1"
              onSubmit={(event) => {
                event.preventDefault()
                const address = pageAddress(where)
                if (!address) {
                  setError(
                    "That isn't an address a browser opens. Try example.com or localhost:5173.",
                  )
                  return
                }
                setWhere(address)
                setError(null)
                void send({ type: "go", url: address })
              }}
            >
              <InputGroup className="h-12 rounded-full bg-input/30">
                <InputGroupInput
                  value={where}
                  onChange={(event) => setWhere(event.target.value)}
                  onFocus={() => {
                    editing.current = true
                  }}
                  onBlur={() => {
                    editing.current = false
                  }}
                  placeholder="example.com"
                  aria-label="Address"
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="h-12 px-4"
                />
                {/* The refresh a browser keeps at its bar's end, holding the page's address. */}
                <InputGroupAddon align="inline-end" className="pr-1">
                  <InputGroupButton
                    size="icon-sm"
                    className="size-11 rounded-full"
                    aria-label="Reload"
                    data-browser-reload
                    onClick={() => void send({ type: "reload" })}
                  >
                    <RotateCwIcon />
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            </form>
          ) : undefined
        }
        actions={
          supported ? (
            <HeaderMenu label="Browser options" variant="outline" className={HEADER_BUTTON}>
              <DropdownMenuItem
                data-browser-menu="back"
                onClick={() => void send({ type: "back" })}
              >
                <ArrowLeftIcon />
                Back a page
              </DropdownMenuItem>
              <DropdownMenuItem
                data-browser-menu="type"
                onClick={() => typeIntoField(null)}
              >
                <KeyboardIcon />
                Type into the page
              </DropdownMenuItem>
              <DropdownMenuItem
                data-browser-menu="zoom-in"
                onClick={() => zoomTo(zoomNow.current + ZOOM_STEP)}
              >
                <ZoomInIcon />
                Zoom in
              </DropdownMenuItem>
              <DropdownMenuItem
                data-browser-menu="zoom-out"
                onClick={() => zoomTo(zoomNow.current - ZOOM_STEP)}
              >
                <ZoomOutIcon />
                Zoom out
              </DropdownMenuItem>
              <DropdownMenuItem
                data-browser-menu="zoom-fit"
                onClick={() => zoomTo(1)}
              >
                <MaximizeIcon />
                Fit the page
              </DropdownMenuItem>
            </HeaderMenu>
          ) : undefined
        }
      />
      {answer === "unknown" && !settled ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : !supported ? (
        <EmptyPane icon={Globe} slot="browser-empty">
          {answer === "no" ? (mine ? NO_CHROME : NO_BROWSER) : NO_ANSWER}
          {answer === "no" && why && !mine ? (
            <span className="mt-1 block text-xs text-muted-foreground/80" data-browser-why>
              {why}
            </span>
          ) : null}
        </EmptyPane>
      ) : opening && !page ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : error && !page ? (
        <p className={cn(PAGE_BODY, "py-4 text-sm text-muted-foreground")}>{error}</p>
      ) : mine && page && !page.alive ? (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <EmptyPane icon={Globe} slot="browser-empty">
            {CHROME_WAITING[page.reason] ?? "Your Chrome didn't answer."}
          </EmptyPane>
          {holder}
        </div>
      ) : (
        <>
          {error ? (
            <p data-browser-error className="border-b px-3 py-2 text-xs text-muted-foreground">
              {error}
            </p>
          ) : null}
          {/*
            The page is always the card's width, so it is all on screen at any size — a 1280px page on
            a phone is a whole page and a small one, which is what zoom is for: pinch, or the
            modifier's wheel, draws it in up to four times, and the card pans over it while it is in.
            At fit a drag down still scrolls the page itself, since the whole page is on screen and
            the drag is meant for its content.

            The FAB stands on the frame's foot, out of the page's way: it says who is driving and is
            the one press that hands the browser over, so the screen's accent is where the thumb
            already is rather than in a row of controls the page has to make room for.
          */}
          <div className="relative flex min-h-0 flex-1 p-2">
            <div
              ref={attachScroller}
              data-browser-frame
              data-browser-zoom={zoom}
              className="flex min-h-0 flex-1 overflow-auto overscroll-contain rounded-lg border border-border bg-muted shadow-sm"
            >
              {frame ? (
                <img
                  ref={picture}
                  src={frame}
                  alt=""
                  draggable={false}
                  onPointerDown={onDown}
                  onPointerMove={onMove}
                  onPointerUp={onUp}
                  onPointerCancel={() => {
                    press.current = null
                    pinch.current = null
                    pan.current = null
                  }}
                  onError={() => {
                    // The built-in frame is fetched again at once; the user's Chrome has its own
                    // timer, and is said rather than hammered.
                    if (!mine) setTick((count) => count + 1)
                    else {
                      frameFailed.current = true
                      setError("Your Chrome didn't send a picture of the page.")
                    }
                  }}
                  onLoad={() => {
                    if (!frameFailed.current) return
                    frameFailed.current = false
                    setError(null)
                  }}
                  // `m-auto` is what centres a page with room to spare and still lets a drawn-in one
                  // reach its own left edge, which a centred flex row cannot do.
                  className="m-auto block max-w-none shrink-0 select-none"
                  style={{
                    width: `${zoom * 100}%`,
                    aspectRatio: `${page?.viewport.w} / ${page?.viewport.h}`,
                    // Never drawn past its own pixels: a page blown up to fill a wall is unreadable.
                    maxWidth: zoom === 1 ? page?.viewport.w : undefined,
                    touchAction: "none",
                  }}
                />
              ) : (
                <div className="flex h-full items-center justify-center">
                  <Spinner />
                </div>
              )}
            </div>
            {/*
              The holder and what the reader has done to the page share the frame's foot: the FAB is the
              one press that hands the browser over, and the level it is at rides beside it for a moment
              after each zoom rather than keeping a second pill on the page for good. The toast that says
              which way the switch went rises above both, or the reader could not press them again while
              the words were up.
            */}
            <div
              data-browser-foot
              data-toast-above
              className="absolute right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-10 flex items-center gap-2"
            >
              {showingZoom && zoom > 1 ? (
                <button
                  type="button"
                  data-browser-zoom-chip={Math.round(zoom * 100)}
                  aria-label={`Drawn in at ${Math.round(zoom * 100)} percent — fit the page again`}
                  onClick={() => zoomTo(1)}
                  className="h-14 rounded-full border border-border bg-background px-4 text-sm font-semibold tabular-nums shadow-lg"
                >
                  {Math.round(zoom * 100)}%
                </button>
              ) : null}
              {mine && took && !page?.fields ? (
                <ControlFab
                  state="keyboard"
                  icon={KeyboardIcon}
                  description="Type into the page"
                  onPress={() => typeIntoField(null)}
                  className="relative right-auto bottom-auto w-14 border border-border bg-background text-foreground hover:bg-muted"
                />
              ) : null}
              {holder}
            </div>
          </div>
        </>
      )}
      {/*
        The keyboard a phone does not have. A tap that landed in a field opens this on that field's
        name; the `…` menu opens it for the page at large, since a page can want text in a place this
        screen cannot see (a canvas, a frame inside the page). Typing goes to whatever the page has
        focused, which is the field the reader tapped.
      */}
      <Popup
        dialog
        open={typing}
        onOpenChange={(open) => {
          if (!open) closeTyping()
        }}
      >
        <PopupContent>
          <PopupHeader>
            <PopupTitle>
              {field?.label ? `Type into ${field.label}` : "Type into the page"}
            </PopupTitle>
          </PopupHeader>
          <form
            data-browser-typing
            className="flex flex-col gap-3 px-5"
            onSubmit={(event) => {
              event.preventDefault()
              if (!text.trim()) return
              void commitText(false)
            }}
          >
            <Field>
              <FieldLabel htmlFor="browser-text">Text</FieldLabel>
              {field?.multiline ? (
                <Textarea
                  id="browser-text"
                  autoFocus
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="The words the page takes"
                />
              ) : (
                <Input
                  id="browser-text"
                  className="h-11"
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="The words the page takes"
                />
              )}
            </Field>
            <div className="flex items-center justify-end gap-2">
              <Button type="button" variant="ghost" onClick={closeTyping}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={!text.trim()}
                aria-label="Send the text and press Enter"
                onClick={() => void commitText(true)}
              >
                Enter
              </Button>
              <Button type="submit" disabled={!text.trim()}>
                Send
              </Button>
            </div>
          </form>
        </PopupContent>
      </Popup>
    </div>
  )
}
