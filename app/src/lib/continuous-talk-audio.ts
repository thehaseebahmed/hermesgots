/** Continuous capture with local turn detection. Silence never opens a provider session.
 * The short pre-roll preserves the first syllable; only the chosen profile's existing STT receives audio.
 */
import {
  cancelTake,
  confirmTake,
  readDictation,
  uploadPiece,
  type Connection,
  type DictationReady,
} from "@/chat-next/api"
import { LOCAL_RATE, wavBytes } from "@/chat-next/local-audio"
import { LiveTake } from "@/chat-next/live-take"
import { MicPump, meterLevel, pcmRms } from "@/chat-next/mic-pump"
import { randomId } from "./utils"

const PRE = LOCAL_RATE * 0.3
const MIN = LOCAL_RATE * 0.25
const SILENCE = LOCAL_RATE * 0.8
const MAX = LOCAL_RATE * 28

export interface BoundaryCallbacks {
  begin(): void
  samples(part: Float32Array): void
  end(): void
  cancel(): void
  level(rms: number): void
}

/** Pure sample-count VAD, independent of browser timing and the selected speech provider. */
export class VoiceBoundary {
  private pre = new Float32Array()
  private quiet = 0
  private count = 0
  private voiced = 0
  private hits = 0
  private active = false
  private noise = 0.006
  private callbacks: BoundaryCallbacks
  constructor(callbacks: BoundaryCallbacks) {
    this.callbacks = callbacks
  }
  push(part: Float32Array) {
    if (!part.length) return
    const rms = pcmRms(part)
    this.callbacks.level(meterLevel(rms))
    const loud = rms > Math.max(0.018, this.noise * 3)
    if (!this.active) {
      this.hits = loud ? this.hits + part.length : 0
      if (!loud) this.noise = Math.min(0.025, this.noise * 0.98 + rms * 0.02)
      const held = new Float32Array(Math.min(PRE, this.pre.length + part.length))
      const keep = Math.max(0, held.length - part.length)
      if (keep) held.set(this.pre.subarray(this.pre.length - keep), 0)
      held.set(part.subarray(Math.max(0, part.length - held.length)), keep)
      this.pre = held
      if (this.hits >= LOCAL_RATE * 0.09) {
        this.active = true
        this.count = held.length
        this.voiced = this.hits
        this.quiet = 0
        this.callbacks.begin()
        this.callbacks.samples(held)
        this.pre = new Float32Array()
      }
      return
    }
    this.count += part.length
    this.quiet = loud ? 0 : this.quiet + part.length
    if (loud) this.voiced += part.length
    this.callbacks.samples(part)
    if (this.quiet >= SILENCE || this.count >= MAX) {
      const enough = this.voiced >= MIN
      this.active = false
      this.hits = this.count = this.voiced = this.quiet = 0
      if (enough) this.callbacks.end()
      else this.callbacks.cancel()
    }
  }
  reset() {
    if (this.active) this.callbacks.cancel()
    this.active = false
    this.pre = new Float32Array()
    this.hits = this.count = this.voiced = this.quiet = 0
  }
}

/** An utterance begins streaming only after speech was detected, and keeps raw audio for same-provider fallback. */
export class PcmUtterance {
  private id = `talk-stt-${randomId()}`
  private parts: Float32Array[] = []
  private live?: LiveTake
  private closed = false
  private finished = false
  private connection: Connection
  private ready: DictationReady
  constructor(
    connection: Connection,
    ready: DictationReady,
    partial: (text: string) => void,
    useLive: boolean,
  ) {
    this.connection = connection
    this.ready = ready
    if (useLive && ready.live) {
      this.live = new LiveTake(connection, {
        provider: ready.live.provider,
        onWords: (words) => partial(words.join(" ")),
        onLive: () => {},
      })
      this.live.startFrames()
    }
  }
  push(part: Float32Array) {
    if (this.closed || this.finished) return
    this.parts.push(part)
    this.live?.pushSamples(part)
  }
  async finish(): Promise<string> {
    this.finished = true
    const answer = await this.live?.finish()
    if (this.closed) return ""
    if (answer) return answer.heard?.trim() || answer.text.trim()
    if (this.closed) return ""
    const current = await readDictation(this.connection)
    if (!current.ready || current.provider !== this.ready.provider)
      throw new Error("The speech-to-text provider changed. Start another call.")
    const count = this.parts.reduce((n, p) => n + p.length, 0)
    if (!count) return ""
    const samples = new Float32Array(count)
    let offset = 0
    for (const part of this.parts) {
      samples.set(part, offset)
      offset += part.length
    }
    const fallback = `talk-batch-${randomId()}`
    this.id = fallback
    try {
      await uploadPiece(
        this.connection,
        fallback,
        0,
        new Blob([wavBytes(samples) as Uint8Array<ArrayBuffer>], { type: "audio/wav" }),
        (count / LOCAL_RATE) * 1000,
      )
      if (this.closed) return ""
      const result = await confirmTake(this.connection, fallback, 1, this.ready.waitMs)
      if ("missing" in result) throw new Error("The recording did not reach your bot.")
      return this.closed ? "" : result.heard?.trim() || result.text.trim()
    } finally {
      if (this.closed) await cancelTake(this.connection, fallback)
    }
  }
  async cancel() {
    this.closed = true
    this.parts = []
    await Promise.all([cancelTake(this.connection, this.id), this.live?.cancel()])
  }
}

/** One microphone stream while a conversation runs; no repeated OS permission prompt. */
export class ContinuousCapture {
  private pump?: MicPump
  private context?: AudioContext
  private boundary: VoiceBoundary
  private muted = false
  private stream: MediaStream
  constructor(stream: MediaStream, callbacks: BoundaryCallbacks) {
    this.stream = stream
    this.boundary = new VoiceBoundary(callbacks)
  }
  async start() {
    const context = new AudioContext()
    this.context = context
    this.pump = new MicPump(context, LOCAL_RATE, (part) => {
      if (!this.muted) this.boundary.push(part)
    })
    this.pump.connect(this.stream)
    await context.resume()
  }
  mute(muted: boolean) {
    this.muted = muted
    this.boundary.reset()
    if (muted) this.pump?.disconnect()
  }
  async replaceInput(stream: MediaStream) {
    this.stream = stream
    this.pump?.connect(stream)
    await this.context?.resume()
  }
  close() {
    this.boundary.reset()
    this.pump?.disconnect()
    void this.context?.close().catch(() => {})
    this.stream.getTracks().forEach((t) => t.stop())
  }
}
