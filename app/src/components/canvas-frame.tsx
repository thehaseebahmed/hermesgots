/**
 * A canvas's page, live: the version's document drawn in a locked-down frame with the app's theme
 * and its own classes compiled, and the bridge that answers its calls. Its data is read from the host
 * into memory as it opens, but for a collection too big or too heavy, read as the page asks
 * (`lib/canvas-copy.ts`); a write goes to the host; a host read or a tool waits on the reader's OK
 * where the host asks for one. A library the page asks for is loaded from
 * the app's own sources and inlined where the ask stood; a name this build doesn't carry is left
 * absent so the rest of the page still draws.
 */
import { useTheme } from "next-themes"
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react"

import {
  answerRead,
  bridgeHandler,
  foreignOpen,
  pointWatch,
  type BridgeHostCall,
} from "@/lib/canvas-bridge"
import { canvasCss } from "@/lib/canvas-css"
import { loadLibraries, librarySource } from "@/lib/canvas-library-sources"
import {
  canvasDocument,
  canvasLibraryPlan,
  readScroll,
  themeTokens,
  type CanvasLibrarySource,
  type CanvasMode,
} from "@/lib/canvas-document"
import { onlineCopy } from "@/lib/canvas-copy"
import { callCanvas, type HostPage } from "@/lib/canvas-host"
import { DocumentFrame } from "@/components/document-frame"
import { openLink } from "@/lib/open-link"
import { isNative } from "@/lib/platform"
import type { HostConnection } from "@/lib/plugin-info"
import type { CanvasPoint } from "@/lib/point-marker"
import { cn } from "@/lib/utils"

/** A tool's call runs on the host, which gives it 30 seconds; this outlasts that. */
const TOOL_MS = 45_000

/** The sources of a page that asked for no library: shared, so identity never redraws it. */
const NO_LIBRARIES: Record<string, CanvasLibrarySource> = {}

/** The app's theme as the page is given it: the mode and its tokens, read off the app's own root. */
function lookOf(mode: CanvasMode) {
  const styles = getComputedStyle(document.documentElement)
  return { mode, tokens: themeTokens((name) => styles.getPropertyValue(name)) }
}

/**
 * Where the reader had scrolled each canvas to, so a page drawn again (a new theme, its classes
 * compiled, a new version) opens where they were. A few canvases' places, newest last.
 */
const SCROLLED = new Map<string, number>()
const SCROLLS_KEPT = 12
function keepScroll(id: string, at: number) {
  SCROLLED.delete(id)
  SCROLLED.set(id, at)
  if (SCROLLED.size > SCROLLS_KEPT) SCROLLED.delete(SCROLLED.keys().next().value!)
}

export function CanvasFrame({
  host,
  page,
  pointing,
  onPoint,
  onConsent,
  onScroll,
  onDrawn,
  away,
  className,
}: {
  host: HostConnection
  page: HostPage
  /** A tap names an element instead of using it. */
  pointing: boolean
  onPoint: (point: CanvasPoint) => void
  /** Asks the reader whether the page may use one tool, and answers what they chose. */
  onConsent: (tool: string) => Promise<boolean>
  /** Where the page has scrolled to, as it reports it. */
  onScroll?: (at: number) => void
  /** The page has loaded in its frame, or can't be drawn at all. */
  onDrawn?: () => void
  /** Loading out of sight, so out of reach of a tap, Tab and a screen reader too. */
  away?: boolean
  className?: string
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const { id, version, html, foreign } = page
  const [css, setCss] = useState<{ key: string; css: string }>()
  const key = `${id}:${version}`
  useEffect(() => {
    if (!html) return
    let live = true
    canvasCss(id, version, html).then(
      (value) => live && setCss({ key, css: value }),
      // A page whose classes couldn't be compiled is still drawn, with its own styles.
      () => live && setCss({ key, css: "" }),
    )
    return () => {
      live = false
    }
  }, [id, version, html, key])
  const compiled = css?.key === key ? css.css : undefined

  // The libraries a page asks for, loaded once per version: a page asking for none fetches none.
  const plan = useMemo(() => (html ? canvasLibraryPlan(html) : []), [html])
  const libKey = `${key}:${plan.join(",")}`
  const [loaded, setLoaded] = useState<{
    key: string
    sources: Record<string, CanvasLibrarySource>
  }>()
  useEffect(() => {
    if (!plan.length) return
    let live = true
    void loadLibraries(plan, librarySource).then((sources) => {
      if (live) setLoaded({ key: libKey, sources })
    })
    return () => {
      live = false
    }
  }, [plan, libKey])
  const libraries =
    loaded?.key === libKey ? loaded.sources : plan.length === 0 ? NO_LIBRARIES : undefined

  // The tokens are read once the app has drawn its new theme, a frame after the switch.
  const { resolvedTheme } = useTheme()
  const mode: CanvasMode = resolvedTheme === "dark" ? "dark" : "light"
  const [look, setLook] = useState(() => lookOf(mode))
  useEffect(() => {
    const next = requestAnimationFrame(() =>
      setLook((was) => (was.mode === mode ? was : lookOf(mode))),
    )
    return () => cancelAnimationFrame(next)
  }, [mode])

  const drawn = useMemo(() => {
    if (!html || compiled === undefined || libraries === undefined) return undefined
    try {
      return canvasDocument(html, {
        ...look,
        css: compiled,
        libraries,
        foreign,
        native: isNative(),
        scroll: SCROLLED.get(id) ?? 0,
      })
    } catch {
      return null
    }
  }, [html, compiled, libraries, look, foreign, id])

  const consent = useRef(onConsent)
  const point = useRef(onPoint)
  const scrolled = useRef(onScroll)
  useEffect(() => {
    consent.current = onConsent
    point.current = onPoint
    scrolled.current = onScroll
  })
  const [ready, setReady] = useState(0)

  useEffect(() => {
    // The data, read once per page drawn: the screen keys this frame by version, so a new version
    // is a new frame and a fresh read.
    const copy = onlineCopy(host, id)
    const call = (c: BridgeHostCall) =>
      c.method === "read"
        ? callCanvas(host, id, c.shape, c.args)
        : c.method === "query"
          ? callCanvas(host, id, "data.query", {
              collection: c.collection,
              where: c.where,
              order: c.order,
              limit: c.limit,
              offset: c.offset,
            })
          : callCanvas(host, id, c.tool, c.args, { write: true, timeout: TOOL_MS })
    const hear = bridgeHandler({
      frame: () => frame.current?.contentWindow ?? null,
      read: (c) => answerRead(c, copy),
      write: (c) =>
        copy.write(
          c.method === "put"
            ? { method: "put", collection: c.collection, id: c.id, doc: c.doc }
            : { method: "remove", collection: c.collection, id: c.id },
        ),
      call,
      consent: (tool) => consent.current(tool),
      open: openLink,
      // A foreign page's link opens only from a tap in its own frame.
      mayOpen: foreign ? () => foreignOpen(frame.current) : () => true,
      point: (p) => point.current(p),
      ready: () => setReady((n) => n + 1),
    })
    const listen = (event: MessageEvent) => {
      const at = event.source === frame.current?.contentWindow ? readScroll(event.data) : null
      if (at === null) hear(event)
      else {
        keepScroll(id, at)
        scrolled.current?.(at)
      }
    }
    window.addEventListener("message", listen)
    return () => {
      window.removeEventListener("message", listen)
      copy.close()
    }
  }, [host, id, foreign])

  // Pointing is armed once the page's half is listening, and let go when it ends.
  useEffect(() => {
    frame.current?.contentWindow?.postMessage(pointWatch(pointing), "*")
  }, [pointing, ready])

  const told = useEffectEvent(() => onDrawn?.())
  useEffect(() => {
    if (drawn === null) told()
  }, [drawn])

  if (drawn === null)
    return (
      <p className="p-6 text-sm text-muted-foreground">
        This page can’t be drawn. Ask for a change to fix it.
      </p>
    )
  return (
    <DocumentFrame
      ref={frame}
      title={page.title}
      sandbox="allow-scripts"
      doc={drawn}
      className={cn("size-full min-h-0 bg-background", className)}
      onLoad={() => onDrawn?.()}
      inert={away}
      aria-hidden={away || undefined}
      data-canvas-frame
    />
  )
}

/** How long a new version may take to draw before it is shown however far it got. */
const SWAP_MS = 10_000

/**
 * A canvas's page that stays on screen through a new version: the version drawn now holds while the
 * next one loads out of sight, then gives way to it, so a new version never blanks the page.
 */
export function CanvasPage({
  page,
  pointing,
  onPoint,
  onScroll,
  className,
  ...rest
}: Parameters<typeof CanvasFrame>[0]) {
  const key = `${page.id}:${page.version}`
  const [last, setLast] = useState(page)
  /** The version still on screen while the newer one loads; only ever this canvas's own. */
  const [held, setHeld] = useState<HostPage>()
  if (`${last.id}:${last.version}` !== key) {
    setLast(page)
    const before = held ?? last
    setHeld(before.id === page.id ? before : undefined)
  }
  useEffect(() => {
    if (!held) return
    const late = window.setTimeout(() => setHeld(undefined), SWAP_MS)
    return () => window.clearTimeout(late)
  }, [held])
  // Keyed in one list, so the frame on screen is the same frame before, during and after a swap.
  return [held, page].flatMap((one) => {
    if (!one) return []
    const next = held !== undefined && one === page
    return [
      <CanvasFrame
        key={`${one.id}:${one.version}`}
        {...rest}
        page={one}
        pointing={next ? false : pointing}
        onPoint={onPoint}
        onScroll={next ? undefined : onScroll}
        onDrawn={next ? () => setHeld(undefined) : undefined}
        away={next}
        className={cn(className, next && "pointer-events-none absolute inset-0 opacity-0")}
      />,
    ]
  })
}
