/** A live cloud transcription session on this bot's host. The same microphone is also recorded
 * by Take for its upload fallback. Only bounded sequential raw PCM frames reach the live route. */
import {
  cancelTake,
  finishLiveDictation,
  openLiveDictation,
  pushLiveDictation,
  type Connection,
} from "./api"
import { LOCAL_RATE, wavBytes } from "./local-audio"
import { MicPump } from "./mic-pump"
import { randomId } from "@/lib/utils"

const FRAME_SAMPLES = LOCAL_RATE / 4
const MAX_PENDING_FRAMES = 16
const MAX_SAMPLES = LOCAL_RATE * 60 * 15

export interface LiveCallbacks {
  provider: string
  onWords: (words: string[]) => void
  onLive: (active: boolean) => void
}

export class LiveTake {
  private id = `live-${randomId()}`
  private work: Promise<void> = Promise.resolve()
  private audio?: AudioContext
  private pump?: MicPump
  private chunks = new Float32Array(FRAME_SAMPLES * 3)
  private count = 0
  private queued = 0
  private frames = 0
  private samples = 0
  private failed = false
  private stopped = false
  private cancelled = false
  private release?: Promise<void>
  private opened = false

  private connection: Connection
  private callbacks: LiveCallbacks

  constructor(connection: Connection, callbacks: LiveCallbacks) {
    this.connection = connection
    this.callbacks = callbacks
  }

  async start(stream: MediaStream) {
    // Capture immediately, including speech before the remote session opens.
    try {
      const audio = new AudioContext()
      this.audio = audio
      this.startFrames()
      this.pump = new MicPump(audio, LOCAL_RATE, (part) => this.pushSamples(part))
      this.pump.connect(stream)
      void audio.resume().catch(() => this.fail())
    } catch {
      this.fail()
    }
  }

  /** Starts the same bounded live stream from PCM supplied by another capture (e.g. VAD). */
  startFrames() {
    this.work = openLiveDictation(this.connection, this.id, this.callbacks.provider).then(
      () => {
        if (!this.cancelled && !this.failed) {
          this.opened = true
          this.callbacks.onLive(true)
        }
      },
      () => this.fail(),
    )
  }
  pushSamples(part: Float32Array) {
    if (this.failed || this.stopped) return
    this.samples += part.length
    if (this.samples > MAX_SAMPLES) return this.fail()
    let offset = 0
    while (!this.failed && offset < part.length) {
      const size = this.queued >= 4 ? FRAME_SAMPLES * 3 : FRAME_SAMPLES
      if (this.count >= size) {
        this.frame(size)
        continue
      }
      const count = Math.min(size - this.count, part.length - offset)
      this.chunks.set(part.subarray(offset, offset + count), this.count)
      this.count += count
      offset += count
      if (this.count >= size) this.frame(size)
    }
  }

  private fail() {
    this.failed = true
    if (!this.cancelled) this.callbacks.onLive(false)
    this.closeCapture()
    // DELETE can precede a late start; the host tombstones this id. The fallback uses its own id.
    void this.drop()
  }

  private frame(size: number) {
    if (this.failed || this.cancelled) return
    if (this.queued >= MAX_PENDING_FRAMES) return this.fail()
    const pcm = new Blob([
      wavBytes(this.chunks.subarray(0, size)).subarray(44) as Uint8Array<ArrayBuffer>,
    ])
    this.chunks.copyWithin(0, size, this.count)
    this.count -= size
    const index = this.frames++
    this.queued++
    this.work = this.work
      .then(async () => {
        if (this.failed || this.cancelled) return
        const text = await pushLiveDictation(this.connection, this.id, index, pcm)
        if (!this.failed && !this.cancelled)
          this.callbacks.onWords(text.trim().split(/\s+/).filter(Boolean))
      })
      .catch(() => this.fail())
      .finally(() => {
        this.queued--
      })
  }

  private closeCapture() {
    this.pump?.disconnect()
    this.pump = undefined
    void this.audio?.close().catch(() => {})
    this.audio = undefined
  }

  private drop() {
    return (this.release ??= cancelTake(this.connection, this.id))
  }

  async finish() {
    this.stopped = true
    this.closeCapture()
    if (this.count) this.frame(this.count)
    await this.work
    if (!this.failed && !this.cancelled && this.opened) {
      try {
        const answer = await finishLiveDictation(this.connection, this.id, this.frames)
        if (!this.cancelled && answer.provider === this.callbacks.provider) return answer
      } catch {
        this.fail()
      }
    }
    await this.drop()
    return undefined
  }

  async cancel() {
    this.cancelled = true
    this.stopped = true
    this.closeCapture()
    this.count = 0
    // Release immediately, and wait for an opening/queued request to settle before the next take.
    await Promise.all([this.drop(), this.work])
  }
}
