/**
 * A widget's own HTML in the opaque-origin Canvas sandbox. It is never a full page: writes and opens
 * are refused, and what it asks of the host is a narrow read or a tool the reader already allowed.
 */
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import { WIDGET_READY_MESSAGE } from "@/lib/canvas-bridge"
import type { CanvasMode } from "@/lib/canvas-document"
import { callCanvas } from "@/lib/canvas-host"
import type { WidgetSource } from "@/lib/widget-snapshot"
import type { WidgetSize } from "@/lib/widget-sizes"
import type { HostConnection } from "@/lib/plugin-info"
import { isNative } from "@/lib/platform"
import { headFirst, widgetBridge, widgetPage } from "@/lib/widget-page"
import { widgetPalette } from "@/lib/widget-palette"
import { DocumentFrame } from "./document-frame"

/**
 * The pages made in this session, by what they are made of, so a widget drawn again (Canvas opened
 * once more, a size it had before) skips compiling its classes and loading its libraries. A handful
 * is enough for a screen of tiles at two sizes in two modes.
 */
const made = new Map<string, string>()
const MADE_MAX = 48

function keep(key: string, page: string) {
  made.delete(key)
  made.set(key, page)
  if (made.size > MADE_MAX) made.delete(made.keys().next().value as string)
}

/** How long after its frame loads a widget that never says it is ready counts as drawn. */
const SETTLE_MS = 250

export function LocalWidgetFrame({
  source,
  host,
  size,
  mode,
  stale,
  onDrawn,
  onUndrawable,
}: {
  source: WidgetSource
  host: HostConnection
  size: WidgetSize
  mode: CanvasMode
  stale: boolean
  /** The page has drawn: its widget said it was ready, or its frame loaded and settled. */
  onDrawn?: () => void
  /** The page can't be drawn. */
  onUndrawable: () => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const undrawable = useEffectEvent(onUndrawable)
  const drawn = useEffectEvent(() => onDrawn?.())
  const native = isNative()
  const madeKey = `${host.baseUrl}\n${source.id}\n${source.version}\n${mode}\n${size}\n${native}\n${source.html.length}`
  // Held for as long as it is this page, so a later eviction can't blank a frame on screen.
  const ready = useMemo(() => made.get(madeKey), [madeKey])
  const [fresh, setFresh] = useState<{ key: string; page: string }>()
  const document = ready ?? (fresh?.key === madeKey ? fresh.page : undefined)
  useEffect(() => {
    let live = true
    const body = headFirst(source.html)
    if (!body) {
      undrawable()
      return
    }
    if (ready) return
    widgetPage(body, {
      key: `widget:${host.baseUrl}:${host.apiKey}:${source.id}`,
      version: source.version,
      mode,
      tokens: widgetPalette(mode),
      size,
      native,
    })
      .then((page) => {
        keep(madeKey, page)
        if (live) setFresh({ key: madeKey, page })
      })
      .catch(() => {
        if (live) undrawable()
      })
    return () => {
      live = false
    }
  }, [source, mode, size, host.baseUrl, host.apiKey, native, madeKey, ready])
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(settle.current), [])
  useEffect(() => {
    const ask = stale
      ? undefined
      : (shape: string, args: Record<string, unknown>) => callCanvas(host, source.id, shape, args)
    const hear = widgetBridge({
      source,
      frame: () => frame.current?.contentWindow ?? null,
      ask,
      tool: async (name, args) => {
        if (!ask) throw new Error("This widget needs its host.")
        return ask(name, args)
      },
    })
    const listen = (e: MessageEvent) => {
      if (e.source === frame.current?.contentWindow && e.data?.type === WIDGET_READY_MESSAGE) {
        clearTimeout(settle.current)
        drawn()
        return
      }
      hear(e)
    }
    window.addEventListener("message", listen)
    return () => window.removeEventListener("message", listen)
  }, [source, host, stale])
  return (
    <DocumentFrame
      ref={frame}
      title="Widget preview"
      tabIndex={-1}
      sandbox="allow-scripts"
      doc={document}
      className="pointer-events-none block size-full border-0"
      aria-hidden="true"
      onLoad={() => {
        clearTimeout(settle.current)
        settle.current = setTimeout(() => onDrawn?.(), SETTLE_MS)
      }}
    />
  )
}
