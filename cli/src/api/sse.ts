import { CountQueuingStrategy } from "node:stream/web"

/**
 * What a stream reads from: the events already written, whether the source has ended, and how to
 * take the next one. The run engine's `openEventStream` answers exactly this.
 */
export interface SseSource<T> {
  replay: T[]
  alreadyDone: boolean
  next: () => Promise<T | null>
}

export interface SseOptions<T> {
  /** One frame, without the blank line: the caller's writer decides how many `\n` separate frames. */
  format: (item: T) => string
  keepaliveMs: number
  /** True for the item after which the stream ends. */
  doneOn: (item: T) => boolean
  close: () => void
  /** Written after the last frame, for a client that reads a marker rather than a closed body. */
  finalFrame?: string
}

const HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  "X-Accel-Buffering": "no",
  Connection: "keep-alive",
}

/**
 * One server-sent-events response: the replay first, then the source's items until a terminal one,
 * with a keepalive while it waits. Every exit path closes the source exactly once.
 */
export function sseResponse<T>(
  request: Request,
  source: SseSource<T>,
  options: SseOptions<T>,
): Response {
  const encoder = new TextEncoder()
  const pendingReplay = [...source.replay]
  let closed = false
  let keepaliveTimer: ReturnType<typeof setInterval> | undefined
  let streamController: ReadableStreamDefaultController<Uint8Array> | undefined

  const cleanup = () => {
    if (closed) return
    closed = true
    if (keepaliveTimer) {
      clearInterval(keepaliveTimer)
      keepaliveTimer = undefined
    }
    options.close()
    try {
      if (options.finalFrame && streamController) {
        streamController.enqueue(encoder.encode(options.finalFrame))
      }
      streamController?.close()
    } catch {
      // Already closed or cancelled.
    }
  }

  const write = (controller: ReadableStreamDefaultController<Uint8Array>, item: T): boolean => {
    try {
      controller.enqueue(encoder.encode(options.format(item)))
      return true
    } catch {
      cleanup()
      return false
    }
  }

  const streamBody = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        streamController = controller
        request.signal.addEventListener("abort", cleanup, { once: true })
        if (!source.alreadyDone) {
          keepaliveTimer = setInterval(() => {
            if (closed || (controller.desiredSize ?? 0) <= 0) return
            try {
              controller.enqueue(encoder.encode(": keepalive\n\n"))
            } catch {
              cleanup()
            }
          }, options.keepaliveMs)
          keepaliveTimer.unref?.()
        }
      },
      async pull(controller) {
        if (closed) return
        if (pendingReplay.length > 0) {
          const item = pendingReplay.shift()!
          if (!write(controller, item)) return
          if (pendingReplay.length === 0 && source.alreadyDone) cleanup()
          return
        }
        if (source.alreadyDone) {
          cleanup()
          return
        }
        const item = await source.next()
        if (closed) return
        if (!item) {
          cleanup()
          return
        }
        if (!write(controller, item)) return
        if (options.doneOn(item)) cleanup()
      },
      cancel() {
        cleanup()
      },
    },
    new CountQueuingStrategy({ highWaterMark: 1 }),
  )

  return new Response(streamBody, { status: 200, headers: new Headers(HEADERS) })
}
