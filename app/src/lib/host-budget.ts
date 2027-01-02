/**
 * The app's per-origin request budget (ADR 0370).
 *
 * One host origin gets one stream slot and three ordinary slots, with at most two of the ordinary
 * slots held by background requests. The presence probe goes ahead of every queued read, ordinary
 * foreground reads go before background reads, and a background read with no free slot is skipped
 * until its next tick. A slot is held until the response body ends.
 */

/** How many host change streams one origin may have open. */
const STREAM_LIMIT = 1
/** How many ordinary requests one origin may have open, stream excluded. */
const ORDINARY_LIMIT = 3
/** How many of those ordinary slots background polls may hold. */
export const BACKGROUND_LIMIT = 2

/** A background read that found no free slot: its hook tries again on its next tick. */
export class BudgetSkipped extends Error {
  constructor() {
    super("The host's request budget has no slot free for a background read.")
    this.name = "BudgetSkipped"
  }
}

export interface BudgetRequest {
  background?: boolean
  probe?: boolean
  stream?: boolean
  signal?: AbortSignal
}

interface Waiter {
  kind: "stream" | "ordinary"
  background: boolean
  priority: number
  signal?: AbortSignal
  sequence: number
  grant: (release: () => void) => void
  reject: (error: unknown) => void
  onAbort?: () => void
}

interface OriginBudget {
  streams: number
  ordinary: number
  background: number
  waiters: Waiter[]
}

const budgets = new Map<string, OriginBudget>()
let sequence = 0

function budgetFor(origin: string): OriginBudget {
  let held = budgets.get(origin)
  if (!held) {
    held = { streams: 0, ordinary: 0, background: 0, waiters: [] }
    budgets.set(origin, held)
  }
  return held
}

function abortReason(signal: AbortSignal) {
  if (signal.reason !== undefined) return signal.reason
  return new DOMException("This operation was aborted.", "AbortError")
}

function releaser(budget: OriginBudget, kind: "stream" | "ordinary", background: boolean) {
  let released = false
  return () => {
    if (released) return
    released = true
    if (kind === "stream") budget.streams -= 1
    else {
      budget.ordinary -= 1
      if (background) budget.background -= 1
    }
    pump(budget)
  }
}

function waitFor(
  budget: OriginBudget,
  kind: "stream" | "ordinary",
  background: boolean,
  priority: number,
  signal?: AbortSignal,
): Promise<() => void> {
  return new Promise((resolve, reject) => {
    const waiter: Waiter = {
      kind,
      background,
      priority,
      sequence: sequence++,
      ...(signal ? { signal } : {}),
      grant: (release) => resolve(release),
      reject,
    }
    if (signal) {
      waiter.onAbort = () => {
        const at = budget.waiters.indexOf(waiter)
        if (at >= 0) budget.waiters.splice(at, 1)
        reject(abortReason(signal))
      }
      signal.addEventListener("abort", waiter.onAbort, { once: true })
    }
    budget.waiters.push(waiter)
  })
}

function takeWaiter(budget: OriginBudget, waiter: Waiter) {
  const at = budget.waiters.indexOf(waiter)
  if (at >= 0) budget.waiters.splice(at, 1)
  if (waiter.signal && waiter.onAbort) waiter.signal.removeEventListener("abort", waiter.onAbort)
}

function pump(budget: OriginBudget) {
  while (budget.streams < STREAM_LIMIT) {
    const waiter = budget.waiters.find((one) => one.kind === "stream")
    if (!waiter) break
    takeWaiter(budget, waiter)
    budget.streams += 1
    waiter.grant(releaser(budget, "stream", false))
  }
  for (;;) {
    if (budget.ordinary >= ORDINARY_LIMIT) return
    let next: Waiter | undefined
    for (const waiter of budget.waiters) {
      if (waiter.kind !== "ordinary") continue
      if (waiter.background && budget.background >= BACKGROUND_LIMIT) continue
      if (
        !next ||
        waiter.priority < next.priority ||
        (waiter.priority === next.priority && waiter.sequence < next.sequence)
      )
        next = waiter
    }
    if (!next) return
    takeWaiter(budget, next)
    budget.ordinary += 1
    if (next.background) budget.background += 1
    next.grant(releaser(budget, "ordinary", next.background))
  }
}

/**
 * Takes one slot in the origin's budget. A foreground read waits for a slot; a background read
 * rejects at once with `BudgetSkipped` when no slot is free. The returned function releases the
 * slot and must be called when the response body ends.
 */
export function acquireSlot(origin: string, request: BudgetRequest): Promise<() => void> {
  const budget = budgetFor(origin)
  const signal = request.signal
  if (signal?.aborted) return Promise.reject(abortReason(signal))
  if (request.stream) {
    if (budget.streams < STREAM_LIMIT) {
      budget.streams += 1
      return Promise.resolve(releaser(budget, "stream", false))
    }
    return waitFor(budget, "stream", false, 0, signal)
  }
  if (request.background) {
    if (budget.ordinary < ORDINARY_LIMIT && budget.background < BACKGROUND_LIMIT) {
      budget.ordinary += 1
      budget.background += 1
      return Promise.resolve(releaser(budget, "ordinary", true))
    }
    return Promise.reject(new BudgetSkipped())
  }
  const priority = request.probe ? 0 : 1
  if (budget.ordinary < ORDINARY_LIMIT) {
    budget.ordinary += 1
    return Promise.resolve(releaser(budget, "ordinary", false))
  }
  return waitFor(budget, "ordinary", false, priority, signal)
}

/**
 * Wraps a response so its slot is held until the body ends or is cancelled. An event stream keeps
 * its slot until the stream ends; any other body is drained alongside its caller, so a caller that
 * ignores a small answer still lets the slot go once the body has arrived, and cancelling the
 * returned body cancels the source and releases the slot at once.
 */
export function holdSlot(response: Response, release: () => void): Response {
  const body = response.body
  if (!body || response.status === 204 || response.status === 205 || response.status === 304) {
    release()
    return response
  }
  const type = response.headers.get("content-type")?.toLowerCase() ?? ""
  if (type.includes("text/event-stream")) return holdStreaming(response, body, release)
  return holdBody(response, body, release)
}

function holdBody(response: Response, body: ReadableStream<Uint8Array>, release: () => void) {
  const reader = body.getReader()
  let ended = false
  let cancelled = false
  const end = () => {
    if (ended) return
    ended = true
    release()
  }
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      void (async () => {
        try {
          for (;;) {
            const read = await reader.read()
            if (cancelled) return
            if (read.done) {
              end()
              controller.close()
              return
            }
            controller.enqueue(read.value)
          }
        } catch (error) {
          if (cancelled) return
          end()
          controller.error(error)
        }
      })()
    },
    async cancel(reason) {
      cancelled = true
      end()
      try {
        await reader.cancel(reason)
      } catch {
        // The body was already closed.
      }
    },
  })
  return withBody(response, stream)
}

function withBody(response: Response, body: ReadableStream<Uint8Array>): Response {
  const held = new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
  Object.defineProperty(held, "url", { value: response.url })
  return held
}

function holdStreaming(response: Response, body: ReadableStream<Uint8Array>, release: () => void) {
  const reader = body.getReader()
  let ended = false
  const end = () => {
    if (ended) return
    ended = true
    release()
  }
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const read = await reader.read()
        if (read.done) {
          end()
          controller.close()
          return
        }
        controller.enqueue(read.value)
      } catch (error) {
        end()
        controller.error(error)
      }
    },
    async cancel(reason) {
      end()
      try {
        await reader.cancel(reason)
      } catch {
        // The body was already closed.
      }
    },
  })
  return withBody(response, stream)
}
