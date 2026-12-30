/**
 * The page Android draws a home screen widget in (`LocalWidgetWeb.kt`, ADR 0315): loaded into a
 * WebView nobody sees, it draws one widget with the preview's own code and says when the picture can
 * be taken. It loads none of the app. The phone hands it the source over a message port only this
 * page holds, so the widget's sandboxed frame reaches neither the port nor the host's key.
 */
import { WIDGET_READY_MESSAGE } from "@/lib/canvas-bridge"
import type { CanvasMode } from "@/lib/canvas-document"
import { headFirst, widgetBridge, widgetPage } from "@/lib/widget-page"
import type { WidgetSize } from "@/lib/widget-sizes"
import { widgetSourceOf } from "@/lib/widget-snapshot"

interface Draw {
  type: "draw"
  id: string
  source: unknown
  mode: CanvasMode
  size: WidgetSize
  tokens: Record<string, string>
}
interface Answer {
  type: "answer"
  call: number
  ok: boolean
  value?: unknown
  error?: string
  code?: string
}

/** How long a page is left still after it loaded and its last read answered, as the host waits. */
const SETTLE_MS = 350
/** The longest a page may take to say it is ready, or to go still. */
const CEILING_MS = 10_000

const later = (ms: number) => new Promise<void>((done) => window.setTimeout(done, ms))

async function draw(job: Draw, ask: (shape: string, args: object) => Promise<unknown>) {
  const source = widgetSourceOf(job.source, job.id)
  const html = source && headFirst(source.html)
  if (!source || !html) throw new Error("This widget's page couldn't be read.")
  const page = await widgetPage(html, {
    key: job.id,
    version: source.version,
    mode: job.mode,
    tokens: job.tokens,
    size: job.size,
    native: true,
  })
  const frame = document.createElement("iframe")
  frame.setAttribute("sandbox", "allow-scripts")
  let asking = 0
  let quietSince = Infinity
  let loaded = false
  let said = false
  const asked = async (shape: string, args: object) => {
    asking++
    try {
      return await ask(shape, args)
    } finally {
      asking--
      quietSince = performance.now()
    }
  }
  const bridge = widgetBridge({
    source,
    frame: () => frame.contentWindow,
    ask: asked,
    tool: asked,
  })
  window.addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow) return
    if (event.data?.type === WIDGET_READY_MESSAGE) said = true
    else {
      quietSince = performance.now()
      bridge(event)
    }
  })
  frame.addEventListener("load", () => {
    loaded = true
    quietSince = performance.now()
  })
  frame.srcdoc = page
  document.body.replaceChildren(frame)
  const until = performance.now() + CEILING_MS
  while (!said && performance.now() < until) {
    if (loaded && asking === 0 && performance.now() - quietSince >= SETTLE_MS) break
    await later(25)
  }
}

window.addEventListener("message", (event) => {
  const port = event.ports[0]
  // The one message from outside a frame is the phone's own, which carries the port.
  if (!port || event.source === document.querySelector("iframe")?.contentWindow) return
  const waiting = new Map<number, (answer: Answer) => void>()
  let calls = 0
  const say = (message: object) => port.postMessage(JSON.stringify(message))
  const ask = (shape: string, args: object) =>
    new Promise<unknown>((resolve, reject) => {
      const call = ++calls
      waiting.set(call, (answer) => {
        if (answer.ok) resolve(answer.value)
        else
          reject(
            Object.assign(new Error(answer.error || "The host didn't answer."), {
              ...(answer.code ? { code: answer.code } : {}),
            }),
          )
      })
      say({ type: "call", call, shape, args })
    })
  port.onmessage = ({ data }) => {
    const message = JSON.parse(String(data)) as Draw | Answer
    if (message.type === "answer") {
      waiting.get(message.call)?.(message)
      waiting.delete(message.call)
      return
    }
    draw(message, ask).then(
      () => say({ type: "ready" }),
      (error: unknown) =>
        say({ type: "failed", error: error instanceof Error ? error.message : String(error) }),
    )
  }
})
