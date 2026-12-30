/**
 * Dictation into the composer on the phone: when Local Transcription is on in Settings and a model
 * is ready, the mic records 16 kHz mono PCM, cuts it into pieces and has the phone's LocalStt
 * plugin transcribe each piece. A piece ends at the 20 s window or after a short pause, so words
 * are heard and streamed into the composer while the reader is still talking. The joined words
 * then go through the phone's Smart cleanup once, when it is chosen and Developer's Smart Cleanup
 * switch is on. The words reach the box the same way a hosted take's do, and a failed piece is
 * asked for again on Retry.
 */
import { bubbleState, bubbleAvailable } from "@/lib/bubble"
import { isDesktop } from "@/lib/desktop"
import { holdLocal, liveHoldBridge } from "@/lib/desktop-dictation"
import { getSettings } from "@/lib/device-settings"
import { smartCleanupShown } from "@/lib/developer-settings"
import { chosenCleanup, chosenModelId, localModel } from "@/lib/local-model"
import { liveLocalModelBridge, type LocalModelBridge } from "@/lib/local-model-bridge"

import {
  base64Of,
  joinSamples,
  LOCAL_RATE,
  PieceCutter,
  resample,
  resamplerFor,
  wavBytes,
  type Resampler,
} from "./local-audio"
import { readLevels } from "./mic-levels"
import { NO_TAKE, type TakeResult } from "./take"

interface Piece {
  samples: Float32Array
  text?: string
}

/** What a finishing local take is doing: hearing the tail, or running the Smart cleanup model. */
export type LocalTakeStage = "writing" | "cleaning"

/**
 * Whether Settings' Local Transcription switch is on for this device: the phone's Bubble keeps it,
 * and the Mac's Hold to dictate card, which also answers for its composer.
 */
export async function localTranscriptionOn(): Promise<boolean> {
  if (isDesktop()) {
    const models = await liveLocalModelBridge.state()
    const settings = await liveHoldBridge.settings().catch(() => undefined)
    return holdLocal(settings, models)
  }
  const state = await bubbleState()
  if (bubbleAvailable() && !state) throw new Error("Couldn’t read transcription settings.")
  return state?.localTranscription === true
}

/**
 * What the composer's mic should do for this take: stay on the host, or use the phone's model and
 * the sentence to say when it can't (no model chosen, or no plugin on this device).
 */
export async function localTakeSetup(
  bridge: LocalModelBridge = liveLocalModelBridge,
  switchedOn: () => Promise<boolean> = localTranscriptionOn,
): Promise<{ local: boolean; problem?: string }> {
  try {
    if (!(await switchedOn())) return { local: false }
    if (!bridge.available())
      return { local: true, problem: "Local transcription isn’t available here." }
    const state = await bridge.state()
    if (!chosenModelId(state)) return { local: true, problem: "Choose a transcription model first." }
    return { local: true }
  } catch {
    return { local: true, problem: "Couldn’t read transcription settings." }
  }
}

export class LocalTake {
  private readonly bridge: LocalModelBridge
  private readonly onLevels?: (levels: number[]) => void
  private stream?: MediaStream
  private context?: AudioContext
  private source?: MediaStreamAudioSourceNode
  private processor?: ScriptProcessorNode
  private resampler?: Resampler
  private pieces: Piece[] = []
  private readonly cutter = new PieceCutter()
  private stopMeter?: () => void
  private work: Promise<void> = Promise.resolve()
  private stopped = false
  private cancelled = false
  /** The words last handed to `onWords`, so an unchanged join is not sent twice. */
  private lastWords = ""
  /** The words heard so far, in order, each time a piece comes back. */
  private readonly onWords?: (words: string[]) => void
  /** What `finish` is doing: writing down the heard words, then cleaning them with the Smart model. */
  private readonly onStage?: (stage: LocalTakeStage) => void

  constructor(
    bridge: LocalModelBridge,
    onLevels?: (levels: number[]) => void,
    onWords?: (words: string[]) => void,
    onStage?: (stage: LocalTakeStage) => void,
  ) {
    this.bridge = bridge
    this.onLevels = onLevels
    this.onWords = onWords
    this.onStage = onStage
  }

  /** Asks for the mic and starts listening; throws when the mic can't be had. */
  async start() {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
    if (this.stopped || this.cancelled) {
      for (const track of stream.getTracks()) track.stop()
      return
    }
    this.stream = stream
    let audio: AudioContext | undefined
    try {
      try {
        audio = new AudioContext({ sampleRate: LOCAL_RATE })
      } catch {
        audio = new AudioContext()
      }
      this.context = audio
      await audio.resume().catch(() => {})
      if (this.stopped || this.cancelled) {
        await this.stopCapture()
        return
      }
      this.resampler = resamplerFor(audio.sampleRate)
      const source = audio.createMediaStreamSource(this.stream)
      const processor = audio.createScriptProcessor(4096, 1, 1)
      processor.onaudioprocess = (event) => this.take(event.inputBuffer.getChannelData(0))
      source.connect(processor)
      processor.connect(audio.destination)
      this.source = source
      this.processor = processor
      // Read apart from the chunks, which come four times a second: too few for bars to follow a voice.
      this.stopMeter = readLevels(audio, source, this.onLevels)
    } catch (error) {
      // Nothing is listening yet: the stream and the context must not outlive the failed start.
      await this.stopCapture()
      throw error
    }
  }

  /** One chunk of the mic: resampled to 16 kHz and cut into pieces (`PieceCutter`). */
  private take(chunk: Float32Array) {
    if (this.stopped || this.cancelled || !this.resampler) return
    const samples = resample(chunk, this.resampler)
    if (!samples.length) return
    this.add(this.cutter.push(samples))
  }

  /** Starts transcribing the finished pieces in the background, one after the other. */
  private add(finished: Float32Array[]) {
    for (const samples of finished) {
      const piece: Piece = { samples }
      this.pieces.push(piece)
      this.work = this.work.then(() => this.ask(piece).catch(() => {}))
    }
  }

  /** Everything recorded so far, as the model hears it. */
  audio(): Float32Array {
    return joinSamples(this.pieces.map((piece) => piece.samples))
  }

  private async ask(piece: Piece) {
    if (piece.text !== undefined || this.cancelled) return
    const answer = await this.bridge.transcribe(base64Of(wavBytes(piece.samples)))
    if (this.cancelled) return
    piece.text = typeof answer?.text === "string" ? answer.text : ""
    this.emit()
  }

  /** Hands the pieces heard so far to the reader as words, as soon as each piece comes back. */
  private emit() {
    if (!this.onWords) return
    const words = this.pieces.flatMap((piece) =>
      (piece.text ?? "").trim().split(/\s+/).filter(Boolean),
    )
    const joined = words.join(" ")
    if (joined === this.lastWords) return
    this.lastWords = joined
    this.onWords(words)
  }

  private async stopCapture() {
    this.stopMeter?.()
    if (this.processor) this.processor.onaudioprocess = null
    this.processor?.disconnect()
    this.source?.disconnect()
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    this.stream = undefined
    void this.context?.close().catch(() => {})
    this.processor = undefined
    this.source = undefined
    this.context = undefined
    this.stopped = true
  }

  /**
   * Stops and answers the words with what its History row says about them: the words heard, how long
   * the audio ran, and whether the Smart model answered (so a reply that changed nothing still says
   * who cleaned the take). A failed cleanup costs the take no words. A piece that failed is asked for
   * again here — that is Retry.
   */
  async finish(): Promise<TakeResult> {
    if (this.cancelled) return NO_TAKE
    this.onStage?.("writing")
    if (!this.stopped) {
      await this.stopCapture()
      this.add(this.cutter.flush())
    }
    await this.work
    if (this.cancelled) return NO_TAKE
    for (const piece of this.pieces) {
      if (piece.text !== undefined) continue
      await this.ask(piece)
    }
    if (this.cancelled) return NO_TAKE
    this.emit()
    const heard = this.pieces
      .map((piece) => (piece.text ?? "").trim())
      .filter(Boolean)
      .join(" ")
    if (!heard) return NO_TAKE
    const ms = Math.round(
      (this.pieces.reduce((sum, piece) => sum + piece.samples.length, 0) / LOCAL_RATE) * 1000,
    )
    let smart = false
    let model: string | undefined
    try {
      const settings = await getSettings()
      const state = await this.bridge.state()
      // Smart cleanup runs only when the Smart switch is shown, its mode is chosen and the model
      // is ready: the same rule the phone's plugin applies before it loads that model.
      smart = chosenCleanup(state, smartCleanupShown(settings)) === "smart"
      model = localModel(chosenModelId(state) ?? undefined)?.title
    } catch {
      // A settings or model read that fails leaves the words as heard rather than losing the take.
    }
    if (this.cancelled) return NO_TAKE
    const heardRow = {
      heard,
      ms,
      provider: "Local",
      // Nothing has answered yet: a reply below is what turns this into cleanup having run.
      smart: false,
      ...(model ? { model } : {}),
    }
    if (!smart) return { text: heard, ...heardRow }
    this.onStage?.("cleaning")
    try {
      const answer = await this.bridge.clean(heard)
      if (this.cancelled) return NO_TAKE
      const cleaned = typeof answer?.text === "string" ? answer.text : ""
      return {
        text: cleaned || heard,
        ...heardRow,
        // The phone's model answered: cleanup ran, even where its reply is the words it was given.
        smart: answer?.smart === true,
      }
    } catch {
      return this.cancelled ? NO_TAKE : { text: heard, ...heardRow }
    }
  }

  /** Stops and drops the take: no piece already queued reaches the phone's model. */
  async cancel() {
    this.cancelled = true
    await this.stopCapture()
    this.cutter.clear()
    this.pieces = []
    // The device model may still have one request in flight. Never overlap it with a new take.
    await this.work
    if (this.lastWords) {
      this.lastWords = ""
      this.onWords?.([])
    }
  }
}
