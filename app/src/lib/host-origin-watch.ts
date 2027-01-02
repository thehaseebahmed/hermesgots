/**
 * One watch per host origin for readers that fall back to polling: groups watched bots by origin,
 * ticks them one at a time in background slots or in one host batch read, and paces each origin
 * from the host's work state.
 */
import type { Profile } from "@/lib/db"
import { SAFETY_MS } from "@/lib/freshness"
import { BACKGROUND_LIMIT } from "@/lib/host-budget"
import {
  frameWakes,
  hostWorkState,
  onHostFrame,
  subscribeHostStream,
  type HostFrame,
} from "@/lib/host-stream"
import { hostOriginUrl } from "@/lib/host-url"
import { onWake } from "@/lib/wake"

export interface OriginWatch {
  host: string
  bots: Set<string>
  timer?: ReturnType<typeof setTimeout>
  waitTimer?: ReturnType<typeof setTimeout>
  fallback: boolean
  pending: boolean
  frames: Map<string, () => void>
  busy: boolean
  cursor: number
}

/** A host's `/info` answers in a moment; if it doesn't, per-bot polling starts rather than waiting. */
const STATE_WAIT_MS = 250

export interface OriginWatchConfig {
  /** How soon the origin ticks again while the host stream is not open. */
  pollMs: number
  /** Change-frame kinds that wake one bot's reader. */
  frameKinds: readonly string[]
  /** Whether a bot is still watched and known, so a tick may read it. */
  readable: (botId: string) => boolean
  /** Reads one bot; "skipped" means the budget refused it, so it goes first on the next tick. */
  readBot: (botId: string, background: boolean) => Promise<"done" | "skipped">
  /** Reads every bot on one origin in one host batch read. */
  readBatch: (origin: OriginWatch, defaultBot: Profile) => Promise<void>
  /** Wakes one bot's reader from a matching frame. */
  wakeOnFrame: (botId: string, frame: HostFrame) => void
  /** Kicks every ready origin when the page returns to view. */
  kickOnWake?: boolean
}

export interface OriginWatches {
  attachBot: (bot: Pick<Profile, "id" | "baseUrl">) => OriginWatch
  detachBot: (botId: string) => void
  originOf: (host: string) => OriginWatch | undefined
  kick: (origin: OriginWatch) => void
  refresh: (origin: OriginWatch) => void
}

export function createOriginWatches(config: OriginWatchConfig): OriginWatches {
  const origins = new Map<string, OriginWatch>()

  function schedule(origin: OriginWatch, delay: number) {
    clearTimeout(origin.timer)
    origin.timer = setTimeout(() => {
      origin.timer = undefined
      void tick(origin)
    }, delay)
  }

  async function readPerBot(origin: OriginWatch, background: boolean) {
    const ids = [...origin.bots].filter(config.readable)
    if (!ids.length) return
    // Rotate through the bots in two background slots at a time, so every bot is read across ticks
    // without exceeding the budget, and a skipped bot goes first on the next tick.
    let next = origin.cursor % ids.length
    let skipped = false
    let left = ids.length
    const take = () => {
      if (skipped || left <= 0) return undefined
      for (let step = 0; step < ids.length; step++) {
        const at = (next + step) % ids.length
        const id = ids[at]
        if (!config.readable(id)) continue
        next = (at + 1) % ids.length
        left -= 1
        return id
      }
      return undefined
    }
    const worker = async () => {
      for (;;) {
        const id = take()
        if (id === undefined) return
        const outcome = await config.readBot(id, background)
        if (outcome === "skipped") {
          skipped = true
          origin.cursor = ids.indexOf(id)
          return
        }
        origin.cursor = next
      }
    }
    await Promise.all(Array.from({ length: Math.min(BACKGROUND_LIMIT, ids.length) }, worker))
  }

  async function tick(origin: OriginWatch) {
    if (origins.get(origin.host) !== origin) return
    let state = hostWorkState(origin.host)
    if (!state.ready) {
      if (!origin.fallback) {
        if (origin.waitTimer === undefined)
          origin.waitTimer = setTimeout(() => {
            origin.waitTimer = undefined
            origin.fallback = true
            void tick(origin)
          }, STATE_WAIT_MS)
        return
      }
      state = { ready: true, stream: false, batch: false }
    } else {
      clearTimeout(origin.waitTimer)
      origin.waitTimer = undefined
      origin.fallback = false
    }
    if (origin.busy) return
    origin.busy = true
    try {
      if (document.visibilityState === "visible") {
        if (!state.stream && state.batch && state.defaultBot)
          await config.readBatch(origin, state.defaultBot)
        else await readPerBot(origin, true)
      }
    } finally {
      origin.busy = false
    }
    if (origins.get(origin.host) !== origin) return
    if (origin.pending) {
      origin.pending = false
      void tick(origin)
      return
    }
    const next = hostWorkState(origin.host)
    schedule(origin, next.stream ? SAFETY_MS : config.pollMs)
  }

  function kick(origin: OriginWatch) {
    clearTimeout(origin.timer)
    origin.timer = undefined
    if (origin.busy) {
      origin.pending = true
      return
    }
    void tick(origin)
  }

  let hearingHost = false
  let stopHost: (() => void) | undefined

  const onHostChange = () => {
    for (const origin of [...origins.values()]) {
      const state = hostWorkState(origin.host)
      if (!state.ready) continue
      if (origin.timer === undefined) {
        void tick(origin)
        continue
      }
      schedule(origin, state.stream ? SAFETY_MS : config.pollMs)
    }
  }

  function syncHostListener() {
    const wanted = origins.size > 0
    if (wanted === hearingHost) return
    hearingHost = wanted
    if (wanted) {
      stopHost = subscribeHostStream(onHostChange)
      return
    }
    stopHost?.()
    stopHost = undefined
  }

  function attachBot(bot: Pick<Profile, "id" | "baseUrl">): OriginWatch {
    const host = hostOriginUrl(bot.baseUrl)
    let origin = origins.get(host)
    if (!origin) {
      origin = {
        host,
        bots: new Set(),
        frames: new Map(),
        busy: false,
        fallback: false,
        pending: false,
        cursor: 0,
      }
      origins.set(host, origin)
    }
    if (origin.bots.has(bot.id)) return origin
    origin.bots.add(bot.id)
    origin.frames.set(
      bot.id,
      onHostFrame(bot.id, (frame) => {
        if (!frameWakes(frame, config.frameKinds)) return
        config.wakeOnFrame(bot.id, frame)
      }),
    )
    syncHostListener()
    return origin
  }

  function detachBot(botId: string) {
    for (const origin of [...origins.values()]) {
      if (!origin.bots.delete(botId)) continue
      origin.frames.get(botId)?.()
      origin.frames.delete(botId)
      if (origin.bots.size > 0) return
      clearTimeout(origin.timer)
      clearTimeout(origin.waitTimer)
      origins.delete(origin.host)
      syncHostListener()
      return
    }
  }

  function refresh(origin: OriginWatch) {
    if (origin.timer !== undefined)
      schedule(origin, hostWorkState(origin.host).stream ? SAFETY_MS : config.pollMs)
  }

  if (config.kickOnWake)
    onWake(() => {
      for (const origin of [...origins.values()]) {
        if (hostWorkState(origin.host).ready) kick(origin)
      }
    })

  return {
    attachBot,
    detachBot,
    originOf: (host) => origins.get(host),
    kick,
    refresh,
  }
}
