/**
 * Dictation into the composer: the mic records a take, cut into pieces of up to 25 seconds (each a
 * file of its own, so the host can hear it as it arrives), and stopping it confirms the take. The
 * host hears the pieces and answers the words only at the confirm (the plugin's `dictation`).
 */
import {
  cancelTake,
  confirmTake,
  HostSaid,
  uploadPiece,
  warmDictation,
  readDictation,
  type ConfirmedTake,
  type Connection,
} from "./api"
import { prefersReducedMotion } from "@/lib/media"
import { randomId } from "@/lib/utils"
import { readLevels } from "./mic-levels"
import { LiveTake, type LiveCallbacks } from "./live-take"

/** A piece's longest run: today's app's own cap. */
const PIECE_MS = 25_000

/** The recording formats tried, best first. */
export const RECORD_TYPES = [
  "audio/webm;codecs=opus",
  "audio/ogg;codecs=opus",
  "audio/mp4",
  "audio/webm",
]

/** Whether this device can record at all. */
export const canRecord = () =>
  typeof MediaRecorder === "function" && Boolean(globalThis.navigator?.mediaDevices?.getUserMedia)

/** The mic every take and call opens; a call on a phone names which of its devices to use. */
export function openMicrophone(deviceId?: string) {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(deviceId && { deviceId: { exact: deviceId } }),
    },
  })
}

/** Why the mic couldn't be had, in today's app's words. */
export function micError(error: unknown) {
  const name = error instanceof DOMException ? error.name : ""
  if (name === "NotAllowedError" || name === "SecurityError") return "Microphone access is blocked."
  if (name === "NotFoundError") return "No microphone found."
  if (name === "NotReadableError") return "The microphone is in use by another app."
  return "Couldn’t start the microphone."
}

/**
 * What a finished take hands the composer: the words that land, and what its History row says about
 * them. A take heard on the phone knows the words its model heard and whether the Smart model
 * answered; a hosted take has only what its host's Confirm answers.
 */
export interface TakeResult {
  /** The words that land in the box. */
  text: string
  /** The words heard before Smart cleanup; empty for a hosted take, which never answers them. */
  heard: string
  /** How long the take's audio ran. */
  ms: number
  /** "Local" where the phone's own model heard the take; absent when a host heard it. */
  provider?: string
  /** The model that heard it, where the phone's own model did. */
  model?: string
  /** Whether the phone's Smart model answered this take: cleanup ran, even if it changed nothing. */
  smart?: boolean
  /** The level the host tidied the take at, where a host heard it. */
  level?: string
  /** Whether that cleanup changed the words. */
  cleaned?: boolean
}

/** A take that heard nothing answers no words. */
export const NO_TAKE: TakeResult = { text: "", heard: "", ms: 0 }

export class Take {
  private readonly id = `take-${randomId()}`
  private stream?: MediaStream
  private recorder?: MediaRecorder
  private cut?: ReturnType<typeof setTimeout>
  private pieces: { clip: Blob; ms: number }[] = []
  private uploads: Promise<boolean>[] = []
  /** The first sentence the host gave for a piece it refused, kept to say why the take failed. */
  private refused?: HostSaid
  private started = 0
  private stopping = false
  private cancelled = false
  private live?: LiveTake
  private liveResult?: ConfirmedTake
  private uploadsStarted = false
  private readonly connection: Connection

  /** How long the host says a confirm may take, from its `info`. */
  private readonly waitMs?: number
  /** The meter: how loud the last `BARS` readings were, 0 to 1, newest last. */
  private readonly onLevels?: (levels: number[]) => void
  private audio?: AudioContext
  private stopMeter?: () => void

  private readonly liveCallbacks?: LiveCallbacks

  constructor(
    connection: Connection,
    waitMs?: number,
    onLevels?: (levels: number[]) => void,
    liveCallbacks?: LiveCallbacks,
  ) {
    this.liveCallbacks = liveCallbacks
    this.connection = connection
    this.waitMs = waitMs
    this.onLevels = onLevels
  }

  /** Asks for the mic and starts recording; throws when the mic can't be had. */
  async start() {
    const stream = await openMicrophone()
    if (this.stopping) {
      for (const track of stream.getTracks()) track.stop()
      return
    }
    this.stream = stream
    if (this.liveCallbacks) {
      this.live = new LiveTake(this.connection, this.liveCallbacks)
      void this.live.start(stream)
    } else {
      this.uploadsStarted = true
      void warmDictation(this.connection)
    }
    this.next()
    this.measure()
  }

  /** Reads the mic's loudness for the bars; without a meter the take records all the same. */
  private measure() {
    const stream = this.stream
    if (!stream || !this.onLevels || prefersReducedMotion()) return
    try {
      const audio = new AudioContext()
      void audio.resume().catch(() => {})
      this.audio = audio
      this.stopMeter = readLevels(audio, audio.createMediaStreamSource(stream), this.onLevels)
    } catch {
      // No meter: the bars stay flat.
    }
  }

  private next() {
    const stream = this.stream
    if (!stream) return
    const mimeType = RECORD_TYPES.find((type) => MediaRecorder.isTypeSupported?.(type))
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
    const chunks: Blob[] = []
    recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data)
    recorder.onstop = () => {
      const ms = Date.now() - this.started
      if (chunks.length && !this.cancelled) {
        const clip = new Blob(chunks, { type: recorder.mimeType || chunks[0].type })
        const index = this.pieces.push({ clip, ms }) - 1
        if (this.uploadsStarted) this.uploads.push(this.send(index))
      }
      if (!this.stopping) this.next()
    }
    this.recorder = recorder
    this.started = Date.now()
    recorder.start()
    this.cut = setTimeout(() => recorder.state === "recording" && recorder.stop(), PIECE_MS)
  }

  private send(index: number) {
    const { clip, ms } = this.pieces[index]
    return uploadPiece(this.connection, this.id, index, clip, ms).then(
      () => true,
      (error: unknown) => {
        if (error instanceof HostSaid) this.refused ??= error
        return false
      },
    )
  }

  private async end() {
    this.stopping = true
    clearTimeout(this.cut)
    this.stopMeter?.()
    void this.audio?.close().catch(() => {})
    this.audio = undefined
    const recorder = this.recorder
    if (recorder && recorder.state !== "inactive") {
      await new Promise<void>((done) => {
        recorder.addEventListener("stop", () => done(), { once: true })
        recorder.stop()
      })
    }
    for (const track of this.stream?.getTracks() ?? []) track.stop()
  }

  /**
   * Stops and answers the words, with what its History row says about them; throws with the host's
   * own sentence where it gives one. Called again after a failure, it asks the host once more for the
   * same pieces: that is Retry.
   */
  async finish(): Promise<TakeResult> {
    await this.end()
    if (this.cancelled) return NO_TAKE
    if (this.live && !this.uploadsStarted) {
      this.liveResult ??= await this.live.finish()
      if (this.cancelled) return NO_TAKE
      if (this.liveResult) return this.result(this.liveResult)
      // A stream failure must not silently send audio to a newly configured vendor.
      const now = await readDictation(this.connection)
      if (now.provider !== this.liveCallbacks?.provider)
        throw new Error("The speech-to-text provider changed. Try a new recording.")
      this.uploadsStarted = true
      this.uploads = this.pieces.map((_, index) => this.send(index))
    }
    await Promise.all(this.uploads)
    if (this.cancelled || !this.pieces.length) return NO_TAKE
    let answer = await confirmTake(this.connection, this.id, this.pieces.length, this.waitMs)
    if ("missing" in answer) {
      // Sent once more, as the host asks, with each piece's own length; a second miss fails the take.
      await Promise.all(
        answer.missing.flatMap((index) => (this.pieces[index] ? [this.send(index)] : [])),
      )
      answer = await confirmTake(this.connection, this.id, this.pieces.length, this.waitMs)
      if ("missing" in answer)
        throw this.refused ?? new Error("Some of what you said didn’t reach the host.")
    }
    return this.result(answer)
  }

  private result(answer: ConfirmedTake): TakeResult {
    return {
      text: answer.text.trim(),
      // The host answers the words it heard beside the ones it landed, so a take heard elsewhere is
      // a row as complete as one heard here. A host from before those fields carries none of them.
      heard: answer.heard ?? "",
      ms: answer.ms ?? this.pieces.reduce((sum, piece) => sum + piece.ms, 0),
      ...(answer.provider ? { provider: answer.provider } : {}),
      ...(answer.model ? { model: answer.model } : {}),
      ...(answer.level ? { level: answer.level } : {}),
      ...(typeof answer.cleaned === "boolean" ? { cleaned: answer.cleaned } : {}),
    }
  }

  /** Stops and drops the take, on this device and the host. */
  async cancel() {
    this.cancelled = true
    await this.end()
    // An onstop handler must never upload a cancelled take, and an upload already in flight
    // must finish before the DELETE. The next take waits for this release.
    await Promise.all([this.live?.cancel(), Promise.all(this.uploads)])
    if (this.uploadsStarted) await cancelTake(this.connection, this.id)
  }
}
