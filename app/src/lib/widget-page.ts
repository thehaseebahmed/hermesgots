/**
 * A widget's own HTML as a page the phone can draw, and the parent's half of its read-only bridge.
 * The app's preview (`local-widget-frame.tsx`) and the page Android draws a home screen widget in
 * (`src/widget/main.ts`) both use it, so the two are the same picture (ADR 0315).
 */
import { answerRead, bridgeHandler, type BridgeHostCall } from "@/lib/canvas-bridge"
import { canvasCss } from "@/lib/canvas-css"
import { canvasDocument, canvasLibraryPlan, type CanvasMode } from "@/lib/canvas-document"
import { loadLibraries, librarySource } from "@/lib/canvas-library-sources"
import { findHead } from "@/lib/sandboxed-document"
import { WIDGET_FONT_CSS } from "@/lib/widget-font"
import type { WidgetSize } from "@/lib/widget-sizes"
import { snapshotCopy, snapshotQuery, type WidgetSource } from "@/lib/widget-snapshot"

/** The most reads one drawing may make: a widget is a glance, and a loop is a drained battery. */
const CALLS_MAX = 30

const SAFE_ATTRIBUTE = /\s(?:lang|dir|class)=(?:"[^"<>]*"|'[^'<>]*'|[\w-]+)/gi

/**
 * The page from its head on, under a prefix of the app's own. The sandbox policy governs only what
 * follows it, so whatever a page wrote ahead of its head is dropped rather than run without one; the
 * root's language, direction and classes stay. Undefined for a page with no head, which the host's
 * scan refuses to keep.
 */
export function headFirst(html: string): string | undefined {
  const head = findHead(html)
  if (!head) return undefined
  const root = /<html\b[^>]*>/i.exec(html.slice(0, head.index))?.[0] ?? ""
  const kept = (root.match(SAFE_ATTRIBUTE) ?? []).join("")
  return `<!doctype html><html${kept}><head>${html.slice(head.index + head.length)}`
}

/** The document a widget's frame is given: the app's theme, font, classes and libraries inlined. */
export async function widgetPage(
  html: string,
  {
    key,
    version,
    mode,
    tokens,
    size,
    native,
  }: {
    /** What its compiled classes are kept under, with `version`. */
    key: string
    version: number
    mode: CanvasMode
    tokens: Record<string, string>
    size: WidgetSize
    native: boolean
  },
): Promise<string> {
  const [css, libraries] = await Promise.all([
    canvasCss(key, version, html),
    loadLibraries(canvasLibraryPlan(html), librarySource),
  ])
  return canvasDocument(html, {
    mode,
    tokens,
    css: WIDGET_FONT_CSS + css,
    libraries,
    foreign: true,
    native,
    widgetSize: size,
  })
}

/** A tool's name that would reach the canvas's own data or the bot's reads by another door. */
const RESERVED = /^(?:data|host)\./

/**
 * The parent's half of the bridge for a drawing: the canvas's data comes from the snapshot, what the
 * snapshot can't answer goes to the host through `ask`, and nothing is written, opened or asked of the
 * reader. A tool goes through `tool`; the host answers one only where the reader already allowed it.
 */
export function widgetBridge({
  source,
  frame,
  ask,
  tool,
}: {
  source: WidgetSource
  frame: () => Window | null
  /** A read of the host's; absent while it can't be reached. */
  ask?: (shape: string, args: Record<string, unknown>) => Promise<unknown>
  tool: (name: string, args: Record<string, unknown>) => Promise<unknown>
}): (event: MessageEvent) => void {
  const copy = snapshotCopy(source)
  let calls = 0
  const counted = () => {
    if (++calls > CALLS_MAX) throw new Error("Widget read limit reached.")
  }
  const call = async (one: BridgeHostCall) => {
    counted()
    if (one.method === "query") {
      try {
        return await snapshotQuery(source, one)
      } catch (error) {
        if (!ask) throw error
        const { collection, where, order, limit, offset } = one
        return ask("data.query", { collection, where, order, limit, offset })
      }
    }
    if (one.method === "tool") {
      if (RESERVED.test(one.tool)) throw new Error("A widget is read-only.")
      return tool(one.tool, one.args)
    }
    if (!ask) throw new Error("This widget needs its host.")
    return ask(one.shape, one.args)
  }
  return bridgeHandler({
    frame,
    read: async (one) => {
      counted()
      return answerRead(one, copy)
    },
    write: () => Promise.reject(new Error("A widget is read-only.")),
    call,
    consent: async () => false,
    open: () => {},
    mayOpen: () => false,
  })
}
