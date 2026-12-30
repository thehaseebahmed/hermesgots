import { memo, useEffect, useId, useRef, useState } from "react"
import { useTheme } from "next-themes"
import { createPortal } from "react-dom"

import { CodeFrame, CodeSource } from "@/components/code-block"
import { Presence } from "@/components/presence"
import { Previewer } from "@/components/previewer"
import { paletteOf } from "@/lib/diagram-palette"
import { failureLine, NotLoaded } from "@/lib/mermaid-failure"
import { mermaidTheme } from "@/lib/mermaid-theme"

/**
 * A closed ```mermaid fence, drawn where the fence stood (ADR 0146's rule, drawn by app-next): the
 * code block's own frame, so the reader sees the label and the Copy code control they would have had,
 * with the picture in the body instead of the source.
 *
 * mermaid is asked for on an effect, never imported at the top: the fence's source is already drawn
 * and the drawing replaces it where it stands, so nothing is empty and nothing flashes. A chunk that
 * cannot be fetched takes the same path as a source that will not parse — the source, plus one quiet
 * line under it, and never a stack trace.
 */
export const Diagram = memo(function Diagram({ source }: { source: string }) {
  // The frame's own plate, not a wrapper around it: the palette reads the surface the drawing really
  // stands on.
  const frame = useRef<HTMLDivElement>(null)
  const dark = useTheme().resolvedTheme === "dark"
  const [drawing, setDrawing] = useState<Drawing>(WAITING)
  const [open, setOpen] = useState(false)
  // mermaid selects the svg it draws by the id it is handed, so the id has to be a plain DOM id —
  // some React versions answer `useId` with `:r0:`.
  const id = `mermaid-${useId().replace(/[^a-zA-Z0-9]/g, "")}`

  useEffect(() => {
    const element = frame.current
    if (!element) return
    let live = true
    draw({ element, id, source, dark, live: () => live }).then(
      (svg) => {
        if (live) setDrawing({ kind: "drawn", svg })
      },
      (error) => {
        if (live) setDrawing({ kind: "failed", line: failureLine(error) })
      },
    )
    return () => {
      live = false
    }
  }, [dark, id, source])

  return (
    <>
      <CodeFrame
        ref={frame}
        slot="diagram"
        surface="card"
        language="mermaid"
        code={source}
        className="my-1"
      >
        {drawing.kind === "drawn" ? (
          <button
            type="button"
            data-slot="diagram-drawing"
            aria-label="Open the diagram larger"
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => setOpen(true)}
            className="block w-full cursor-zoom-in appearance-none p-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <span
              className="block px-3 py-3 [&>svg]:mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:max-w-full"
              dangerouslySetInnerHTML={{ __html: drawing.svg }}
            />
          </button>
        ) : (
          // The source in the code face, at the measure a code block reads it at, so the drawing's
          // arrival moves nothing.
          <CodeSource surface="card">{source}</CodeSource>
        )}
        {drawing.kind === "failed" ? (
          <p data-slot="diagram-line" className="px-3 pb-2.5 text-xs text-muted-foreground">
            {drawing.line}
          </p>
        ) : null}
      </CodeFrame>
      {drawing.kind === "drawn" ? (
        <Presence>
          {open && (
            <DiagramPreview svg={drawing.svg} id={id} onClose={() => setOpen(false)} />
          )}
        </Presence>
      ) : null}
    </>
  )
})

/**
 * The drawing, larger, in the app's own Previewer: a sheet that leaves the top of the screen showing
 * on a phone, a panel at the right edge from 1024 px, with the drawing in the box a picture zooms in.
 * A one-file list, since a diagram is not a file the host serves and has nothing to step to.
 *
 * It is drawn into the page rather than where the reply stands: a reply's column is a positioned box
 * of its own, so a panel left inside it would size and sit against the column instead of the screen.
 * A screen's Previewer is drawn by the screen for the same reason.
 */
export function DiagramPreview({
  svg,
  id,
  onClose,
}: {
  /** The svg the frame drew, as mermaid answered it. */
  svg: string
  /** The id that svg was drawn under, so its copy is renamed. */
  id: string
  onClose: () => void
}) {
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-40">
      <Previewer
        files={[
          {
            key: `${id}-preview`,
            name: "Diagram",
            view: "diagram",
            line: "mermaid",
            svg: renamed(svg, id),
          },
        ]}
        index={0}
        onIndex={() => undefined}
        onClose={onClose}
      />
    </div>,
    document.body,
  )
}

/** mermaid removes an element by the id it was handed whenever it draws again, so the copy is renamed. */
const renamed = (svg: string, id: string) => svg.split(id).join(`${id}-preview`)

type Drawing =
  | { kind: "waiting" }
  | { kind: "drawn"; svg: string }
  | { kind: "failed"; line: string }

const WAITING: Drawing = { kind: "waiting" }

type Mermaid = typeof import("mermaid").default

let loading: Promise<Mermaid> | undefined
function load() {
  loading ??= import("mermaid").then(
    (module) => module.default,
    (error) => {
      // A failed fetch is asked for again by the next diagram, never answered from a cached rejection.
      loading = undefined
      throw new NotLoaded(error)
    },
  )
  return loading
}

/** The renders waiting their turn: mermaid keeps one global config, so two at once would share colours. */
let renderQueue: Promise<unknown> = Promise.resolve()
function serially<T>(work: () => Promise<T>): Promise<T> {
  const next = renderQueue.then(work, work)
  renderQueue = next.catch(() => undefined)
  return next
}

async function draw({
  element,
  id,
  source,
  dark,
  live,
}: {
  element: HTMLElement
  id: string
  source: string
  dark: boolean
  live: () => boolean
}) {
  const mermaid = await load()
  return serially(async () => {
    if (!live()) return ""
    mermaid.initialize({
      startOnLoad: false,
      theme: "base",
      darkMode: dark,
      themeVariables: mermaidTheme(paletteOf(element)),
      securityLevel: "strict",
      suppressErrorRendering: true,
    })
    const { svg } = await mermaid.render(id, source)
    return svg
  })
}
